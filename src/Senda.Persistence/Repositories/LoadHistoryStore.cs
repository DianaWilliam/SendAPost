using System.Collections.Concurrent;
using System.Diagnostics.CodeAnalysis;
using System.Text.Json;
using Senda.Core.Domain;
using Senda.Persistence.Documents;
using Senda.Persistence.FileSystem;
using Senda.Persistence.Serialization;

namespace Senda.Persistence.Repositories;

public interface ILoadHistoryStore : IDisposable
{
    Task<IReadOnlyList<LoadHistoryEntry>> LoadAsync(
        string workspaceRootPath,
        CancellationToken cancellationToken = default);

    Task<IReadOnlyList<LoadHistoryEntry>> AppendAsync(
        string workspaceRootPath,
        LoadHistoryEntry entry,
        CancellationToken cancellationToken = default);

    Task<IReadOnlyList<LoadHistoryEntry>> AppendAsync(
        string workspaceRootPath,
        LoadHistoryEntry entry,
        int maxEntries,
        CancellationToken cancellationToken = default) =>
        AppendAsync(workspaceRootPath, entry, cancellationToken);

    Task<bool> DeleteAsync(
        string workspaceRootPath,
        string entryId,
        CancellationToken cancellationToken = default);

    Task ClearAsync(
        string workspaceRootPath,
        CancellationToken cancellationToken = default);
}

public sealed class LoadHistoryStore : ILoadHistoryStore
{
    public const int MaxEntries = 50;

    private readonly IDeterministicJsonSerializer _serializer;
    private readonly IAtomicFileWriter _fileWriter;
    private readonly ConcurrentDictionary<string, SemaphoreSlim> _locks = new(PathGuard.PathComparer);
    private int _disposed;

    public LoadHistoryStore(
        IDeterministicJsonSerializer? serializer = null,
        IAtomicFileWriter? fileWriter = null)
    {
        _serializer = serializer ?? new DeterministicJsonSerializer();
        _fileWriter = fileWriter ?? new AtomicFileWriter();
    }

    public async Task<IReadOnlyList<LoadHistoryEntry>> LoadAsync(
        string workspaceRootPath,
        CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(Volatile.Read(ref _disposed) != 0, this);
        ArgumentException.ThrowIfNullOrWhiteSpace(workspaceRootPath);

        string normalizedRoot = Path.GetFullPath(workspaceRootPath);
        SemaphoreSlim gate = GetLock(normalizedRoot);
        await gate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            return await LoadUnlockedAsync(normalizedRoot, cancellationToken).ConfigureAwait(false);
        }
        finally
        {
            gate.Release();
        }
    }

    public Task<IReadOnlyList<LoadHistoryEntry>> AppendAsync(
        string workspaceRootPath,
        LoadHistoryEntry entry,
        CancellationToken cancellationToken = default)
    {
        return AppendAsync(workspaceRootPath, entry, MaxEntries, cancellationToken);
    }

    public async Task<IReadOnlyList<LoadHistoryEntry>> AppendAsync(
        string workspaceRootPath,
        LoadHistoryEntry entry,
        int maxEntries,
        CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(Volatile.Read(ref _disposed) != 0, this);
        ArgumentException.ThrowIfNullOrWhiteSpace(workspaceRootPath);
        ArgumentNullException.ThrowIfNull(entry);

        int effectiveMaxEntries = Math.Clamp(maxEntries, 10, 200);
        string normalizedRoot = Path.GetFullPath(workspaceRootPath);
        SemaphoreSlim gate = GetLock(normalizedRoot);
        await gate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            List<LoadHistoryEntry> current = await LoadUnlockedAsync(normalizedRoot, cancellationToken)
                .ConfigureAwait(false);

            current.RemoveAll(e => string.Equals(e.Id, entry.Id, StringComparison.Ordinal));
            current.Insert(0, entry);

            if (current.Count > effectiveMaxEntries)
            {
                current.RemoveRange(effectiveMaxEntries, current.Count - effectiveMaxEntries);
            }

            await SaveUnlockedAsync(normalizedRoot, current, cancellationToken).ConfigureAwait(false);
            return current;
        }
        finally
        {
            gate.Release();
        }
    }

    public async Task<bool> DeleteAsync(
        string workspaceRootPath,
        string entryId,
        CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(Volatile.Read(ref _disposed) != 0, this);
        ArgumentException.ThrowIfNullOrWhiteSpace(workspaceRootPath);
        ArgumentException.ThrowIfNullOrWhiteSpace(entryId);

        string normalizedRoot = Path.GetFullPath(workspaceRootPath);
        SemaphoreSlim gate = GetLock(normalizedRoot);
        await gate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            List<LoadHistoryEntry> current = await LoadUnlockedAsync(normalizedRoot, cancellationToken)
                .ConfigureAwait(false);

            int removed = current.RemoveAll(e => string.Equals(e.Id, entryId.Trim(), StringComparison.Ordinal));
            if (removed == 0)
            {
                return false;
            }

            await SaveUnlockedAsync(normalizedRoot, current, cancellationToken).ConfigureAwait(false);
            return true;
        }
        finally
        {
            gate.Release();
        }
    }

    public async Task ClearAsync(
        string workspaceRootPath,
        CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(Volatile.Read(ref _disposed) != 0, this);
        ArgumentException.ThrowIfNullOrWhiteSpace(workspaceRootPath);

        string normalizedRoot = Path.GetFullPath(workspaceRootPath);
        SemaphoreSlim gate = GetLock(normalizedRoot);
        await gate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            string filePath = GetHistoryFilePath(normalizedRoot);
            if (File.Exists(filePath))
            {
                await SaveUnlockedAsync(normalizedRoot, [], cancellationToken).ConfigureAwait(false);
            }
        }
        finally
        {
            gate.Release();
        }
    }

    public void Dispose()
    {
        if (Interlocked.Exchange(ref _disposed, 1) != 0)
        {
            return;
        }

        foreach (SemaphoreSlim gate in _locks.Values)
        {
            gate.Dispose();
        }

        _locks.Clear();
    }

    private SemaphoreSlim GetLock(string normalizedRoot)
        => _locks.GetOrAdd(normalizedRoot, static _ => new SemaphoreSlim(1, 1));

    private static string GetHistoryFilePath(string normalizedRoot)
    {
        string relative = $"{SchemaConstants.LocalDirectoryName}/{SchemaConstants.LoadHistoryFileName}";
        return PathGuard.ResolveSafePath(normalizedRoot, relative);
    }

    [SuppressMessage("Design", "CA1031:Do not catch general exception types", Justification = "Corrupted local load history must degrade gracefully to an empty list.")]
    private async Task<List<LoadHistoryEntry>> LoadUnlockedAsync(
        string normalizedRoot,
        CancellationToken cancellationToken)
    {
        string filePath = GetHistoryFilePath(normalizedRoot);
        if (!File.Exists(filePath))
        {
            return [];
        }

        try
        {
            string json = await File
                .ReadAllTextAsync(filePath, DeterministicJsonSerializer.Utf8NoBom, cancellationToken)
                .ConfigureAwait(false);

            if (string.IsNullOrWhiteSpace(json))
            {
                return [];
            }

            LoadHistoryDocument? document = _serializer.Deserialize<LoadHistoryDocument>(json);
            if (document?.Entries is null || document.Entries.Count == 0)
            {
                return [];
            }

            return document.Entries
                .OrderByDescending(static e => e.StartedAtUtc)
                .Take(MaxEntries)
                .ToList();
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            throw;
        }
        catch (JsonException)
        {
            return [];
        }
        catch (Exception)
        {
            return [];
        }
    }

    private async Task SaveUnlockedAsync(
        string normalizedRoot,
        IReadOnlyList<LoadHistoryEntry> entries,
        CancellationToken cancellationToken)
    {
        string filePath = GetHistoryFilePath(normalizedRoot);
        string? directory = Path.GetDirectoryName(filePath);
        if (!string.IsNullOrWhiteSpace(directory))
        {
            Directory.CreateDirectory(directory);
        }

        var document = new LoadHistoryDocument
        {
            SchemaVersion = SchemaConstants.CurrentSchemaVersion,
            Entries = entries
        };

        string json = _serializer.Serialize(document);
        await _fileWriter
            .WriteAllTextAsync(filePath, json, restrictPermissions: false, cancellationToken)
            .ConfigureAwait(false);
    }

    private sealed record LoadHistoryDocument
    {
        public int SchemaVersion { get; init; } = SchemaConstants.CurrentSchemaVersion;
        public IReadOnlyList<LoadHistoryEntry> Entries { get; init; } = [];
    }
}
