using System.Collections.ObjectModel;
using Senda.Core.Domain;
using Senda.Persistence.Documents;
using Senda.Persistence.FileSystem;
using Senda.Persistence.Serialization;

namespace Senda.Persistence.Repositories;

public interface IGlobalConfigStore
{
    Task<GlobalConfig> LoadAsync(CancellationToken cancellationToken = default);
    Task SaveAsync(GlobalConfig config, CancellationToken cancellationToken = default);
}

public sealed class GlobalConfigStore : IGlobalConfigStore, IDisposable
{
    private readonly IDeterministicJsonSerializer _serializer;
    private readonly IAtomicFileWriter _fileWriter;
    private readonly string _baseDirectory;
    private readonly SemaphoreSlim _gate = new(1, 1);
    private bool _disposed;

    public GlobalConfigStore(
        IDeterministicJsonSerializer? serializer = null,
        IAtomicFileWriter? fileWriter = null,
        string? baseDirectory = null)
    {
        _serializer = serializer ?? new DeterministicJsonSerializer();
        _fileWriter = fileWriter ?? new AtomicFileWriter();
        _baseDirectory = string.IsNullOrWhiteSpace(baseDirectory)
            ? AppPaths.GetDefaultAppConfigDirectory()
            : Path.GetFullPath(baseDirectory);
    }

    public async Task<GlobalConfig> LoadAsync(CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(_disposed, this);

        await _gate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            string configPath = Path.Combine(_baseDirectory, SchemaConstants.GlobalConfigFileName);
            if (!File.Exists(configPath))
            {
                return GlobalConfig.Empty;
            }

            string configJson = await File
                .ReadAllTextAsync(configPath, DeterministicJsonSerializer.Utf8NoBom, cancellationToken)
                .ConfigureAwait(false);

            GlobalConfigDocument? doc = _serializer.Deserialize<GlobalConfigDocument>(configJson);
            if (doc is null)
            {
                return GlobalConfig.Empty;
            }

            if (doc.SchemaVersion < 1 || doc.SchemaVersion > SchemaConstants.CurrentSchemaVersion)
            {
                throw new FormatException(
                    $"Unsupported global config schemaVersion {doc.SchemaVersion}. Expected <= {SchemaConstants.CurrentSchemaVersion}.");
            }

            IReadOnlyDictionary<string, string> secrets = await LoadGlobalSecretsAsync(cancellationToken)
                .ConfigureAwait(false);

            return DocumentMapper.ToDomain(doc, secrets);
        }
        finally
        {
            _gate.Release();
        }
    }

    public async Task SaveAsync(GlobalConfig config, CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(_disposed, this);
        ArgumentNullException.ThrowIfNull(config);

        await _gate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            Directory.CreateDirectory(_baseDirectory);

            SortedDictionary<string, string> extractedSecrets = DocumentMapper.ExtractSecrets(config.Variables);
            var secretsDoc = new GlobalSecretsDocument
            {
                SchemaVersion = SchemaConstants.CurrentSchemaVersion,
                Variables = extractedSecrets
            };

            string secretsPath = Path.Combine(_baseDirectory, SchemaConstants.GlobalSecretsFileName);
            string secretsJson = _serializer.Serialize(secretsDoc);
            await _fileWriter
                .WriteAllTextAsync(secretsPath, secretsJson, restrictPermissions: true, cancellationToken)
                .ConfigureAwait(false);

            GlobalConfigDocument configDoc = DocumentMapper.ToDocument(config);
            string configPath = Path.Combine(_baseDirectory, SchemaConstants.GlobalConfigFileName);
            string configJson = _serializer.Serialize(configDoc);
            await _fileWriter
                .WriteAllTextAsync(configPath, configJson, restrictPermissions: false, cancellationToken)
                .ConfigureAwait(false);
        }
        finally
        {
            _gate.Release();
        }
    }

    public void Dispose()
    {
        if (_disposed)
        {
            return;
        }

        _disposed = true;
        _gate.Dispose();
    }

    private async Task<IReadOnlyDictionary<string, string>> LoadGlobalSecretsAsync(CancellationToken cancellationToken)
    {
        string secretsPath = Path.Combine(_baseDirectory, SchemaConstants.GlobalSecretsFileName);
        if (!File.Exists(secretsPath))
        {
            return ReadOnlyDictionary<string, string>.Empty;
        }

        string json = await File
            .ReadAllTextAsync(secretsPath, DeterministicJsonSerializer.Utf8NoBom, cancellationToken)
            .ConfigureAwait(false);

        GlobalSecretsDocument? doc = _serializer.Deserialize<GlobalSecretsDocument>(json);
        if (doc is null || doc.Variables is null)
        {
            return ReadOnlyDictionary<string, string>.Empty;
        }

        if (doc.SchemaVersion < 1 || doc.SchemaVersion > SchemaConstants.CurrentSchemaVersion)
        {
            throw new FormatException(
                $"Unsupported global secrets schemaVersion {doc.SchemaVersion}. Expected <= {SchemaConstants.CurrentSchemaVersion}.");
        }

        return doc.Variables;
    }
}
