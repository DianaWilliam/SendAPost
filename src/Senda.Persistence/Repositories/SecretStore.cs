using System.Collections.ObjectModel;
using Senda.Persistence.Documents;
using Senda.Persistence.FileSystem;
using Senda.Persistence.Serialization;

namespace Senda.Persistence.Repositories;

public sealed record WorkspaceSecrets(
    IReadOnlyDictionary<string, string> WorkspaceVariables,
    IReadOnlyDictionary<string, IReadOnlyDictionary<string, string>> EnvironmentVariables)
{
    public static WorkspaceSecrets Empty { get; } = new(
        ReadOnlyDictionary<string, string>.Empty,
        ReadOnlyDictionary<string, IReadOnlyDictionary<string, string>>.Empty);
}

public interface ISecretStore
{
    Task<WorkspaceSecrets> LoadWorkspaceSecretsAsync(
        string rootPath,
        CancellationToken cancellationToken = default);

    Task SaveWorkspaceSecretsAsync(
        string rootPath,
        WorkspaceSecrets secrets,
        CancellationToken cancellationToken = default);

    Task SaveWorkspaceScopeSecretsAsync(
        string rootPath,
        IReadOnlyDictionary<string, string> variables,
        CancellationToken cancellationToken = default);

    Task SaveEnvironmentScopeSecretsAsync(
        string rootPath,
        string environmentId,
        IReadOnlyDictionary<string, string> variables,
        CancellationToken cancellationToken = default);

    Task RemoveEnvironmentScopeSecretsAsync(
        string rootPath,
        string environmentId,
        CancellationToken cancellationToken = default);
}

public sealed class SecretStore : ISecretStore, IDisposable
{
    private readonly IDeterministicJsonSerializer _serializer;
    private readonly IAtomicFileWriter _fileWriter;
    private readonly ISecretProtector _secretProtector;
    private readonly SemaphoreSlim _gate = new(1, 1);

    public SecretStore(
        IDeterministicJsonSerializer? serializer = null,
        IAtomicFileWriter? fileWriter = null,
        ISecretProtector? secretProtector = null)
    {
        _serializer = serializer ?? new DeterministicJsonSerializer();
        _fileWriter = fileWriter ?? new AtomicFileWriter();
        _secretProtector = secretProtector ?? new PlatformSecretProtector();
    }

    public async Task<WorkspaceSecrets> LoadWorkspaceSecretsAsync(
        string rootPath,
        CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(rootPath);

        string secretsPath = GetSecretsFilePath(rootPath);
        await _gate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            return await ReadInternalAsync(secretsPath, cancellationToken).ConfigureAwait(false);
        }
        finally
        {
            _gate.Release();
        }
    }

    public async Task SaveWorkspaceSecretsAsync(
        string rootPath,
        WorkspaceSecrets secrets,
        CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(rootPath);
        ArgumentNullException.ThrowIfNull(secrets);

        string secretsPath = GetSecretsFilePath(rootPath);
        await _gate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            await WriteInternalAsync(secretsPath, secrets, cancellationToken).ConfigureAwait(false);
        }
        finally
        {
            _gate.Release();
        }
    }

    public async Task SaveWorkspaceScopeSecretsAsync(
        string rootPath,
        IReadOnlyDictionary<string, string> variables,
        CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(rootPath);
        ArgumentNullException.ThrowIfNull(variables);

        string secretsPath = GetSecretsFilePath(rootPath);
        await _gate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            WorkspaceSecrets existing = await ReadInternalAsync(secretsPath, cancellationToken).ConfigureAwait(false);
            var updated = existing with
            {
                WorkspaceVariables = SortDictionary(variables)
            };

            await WriteInternalAsync(secretsPath, updated, cancellationToken).ConfigureAwait(false);
        }
        finally
        {
            _gate.Release();
        }
    }

    public async Task SaveEnvironmentScopeSecretsAsync(
        string rootPath,
        string environmentId,
        IReadOnlyDictionary<string, string> variables,
        CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(rootPath);
        ArgumentException.ThrowIfNullOrWhiteSpace(environmentId);
        ArgumentNullException.ThrowIfNull(variables);

        string secretsPath = GetSecretsFilePath(rootPath);
        await _gate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            WorkspaceSecrets existing = await ReadInternalAsync(secretsPath, cancellationToken).ConfigureAwait(false);
            var environments = CloneEnvironments(existing.EnvironmentVariables);

            if (variables.Count == 0)
            {
                environments.Remove(environmentId);
            }
            else
            {
                environments[environmentId] = SortDictionary(variables);
            }

            var updated = existing with { EnvironmentVariables = environments };
            await WriteInternalAsync(secretsPath, updated, cancellationToken).ConfigureAwait(false);
        }
        finally
        {
            _gate.Release();
        }
    }

    public async Task RemoveEnvironmentScopeSecretsAsync(
        string rootPath,
        string environmentId,
        CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(rootPath);
        ArgumentException.ThrowIfNullOrWhiteSpace(environmentId);

        string secretsPath = GetSecretsFilePath(rootPath);
        if (!File.Exists(secretsPath))
        {
            return;
        }

        await _gate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            WorkspaceSecrets existing = await ReadInternalAsync(secretsPath, cancellationToken).ConfigureAwait(false);
            if (!existing.EnvironmentVariables.ContainsKey(environmentId))
            {
                return;
            }

            var environments = CloneEnvironments(existing.EnvironmentVariables);
            environments.Remove(environmentId);

            var updated = existing with { EnvironmentVariables = environments };
            await WriteInternalAsync(secretsPath, updated, cancellationToken).ConfigureAwait(false);
        }
        finally
        {
            _gate.Release();
        }
    }

    public void Dispose()
    {
        _gate.Dispose();
    }

    private async Task<WorkspaceSecrets> ReadInternalAsync(string secretsPath, CancellationToken cancellationToken)
    {
        if (!File.Exists(secretsPath))
        {
            return WorkspaceSecrets.Empty;
        }

        string json = await File.ReadAllTextAsync(secretsPath, DeterministicJsonSerializer.Utf8NoBom, cancellationToken)
            .ConfigureAwait(false);

        WorkspaceSecretsDocument? doc = _serializer.Deserialize<WorkspaceSecretsDocument>(json);
        if (doc is null)
        {
            return WorkspaceSecrets.Empty;
        }

        if (doc.SchemaVersion < 1 || doc.SchemaVersion > SchemaConstants.CurrentSchemaVersion)
        {
            throw new UnsupportedSchemaVersionException(doc.SchemaVersion, SchemaConstants.CurrentSchemaVersion);
        }

        IReadOnlyDictionary<string, string> workspaceVars = doc.Workspace is null
            ? ReadOnlyDictionary<string, string>.Empty
            : UnprotectDictionary(doc.Workspace);

        var envVars = new SortedDictionary<string, IReadOnlyDictionary<string, string>>(StringComparer.Ordinal);
        if (doc.Environments is not null)
        {
            foreach (KeyValuePair<string, IReadOnlyDictionary<string, string>> entry in doc.Environments)
            {
                if (entry.Value is not null)
                {
                    envVars[entry.Key] = UnprotectDictionary(entry.Value);
                }
            }
        }

        return new WorkspaceSecrets(workspaceVars, envVars);
    }

    private async Task WriteInternalAsync(
        string secretsPath,
        WorkspaceSecrets secrets,
        CancellationToken cancellationToken)
    {
        var sortedEnvironments = new SortedDictionary<string, IReadOnlyDictionary<string, string>>(StringComparer.Ordinal);
        foreach (KeyValuePair<string, IReadOnlyDictionary<string, string>> entry in secrets.EnvironmentVariables)
        {
            if (entry.Value.Count > 0)
            {
                sortedEnvironments[entry.Key] = ProtectDictionary(entry.Value);
            }
        }

        var doc = new WorkspaceSecretsDocument
        {
            SchemaVersion = SchemaConstants.CurrentSchemaVersion,
            Workspace = ProtectDictionary(secrets.WorkspaceVariables),
            Environments = sortedEnvironments
        };

        string json = _serializer.Serialize(doc);
        await _fileWriter
            .WriteAllTextAsync(secretsPath, json, restrictPermissions: true, cancellationToken)
            .ConfigureAwait(false);
    }

    private static string GetSecretsFilePath(string rootPath)
    {
        return PathGuard.ResolveSafePath(
            rootPath,
            $"{SchemaConstants.LocalDirectoryName}/{SchemaConstants.SecretsFileName}");
    }

    private static SortedDictionary<string, IReadOnlyDictionary<string, string>> CloneEnvironments(
        IReadOnlyDictionary<string, IReadOnlyDictionary<string, string>> source)
    {
        var copy = new SortedDictionary<string, IReadOnlyDictionary<string, string>>(StringComparer.Ordinal);
        foreach (KeyValuePair<string, IReadOnlyDictionary<string, string>> entry in source)
        {
            copy[entry.Key] = SortDictionary(entry.Value);
        }

        return copy;
    }

    private static SortedDictionary<string, string> SortDictionary(IReadOnlyDictionary<string, string> source)
    {
        var sorted = new SortedDictionary<string, string>(StringComparer.Ordinal);
        foreach (KeyValuePair<string, string> entry in source)
        {
            sorted[entry.Key] = entry.Value;
        }

        return sorted;
    }

    private SortedDictionary<string, string> ProtectDictionary(IReadOnlyDictionary<string, string> source)
    {
        var sorted = new SortedDictionary<string, string>(StringComparer.Ordinal);
        foreach (KeyValuePair<string, string> entry in source)
        {
            sorted[entry.Key] = _secretProtector.Protect(entry.Value);
        }

        return sorted;
    }

    private SortedDictionary<string, string> UnprotectDictionary(IReadOnlyDictionary<string, string> source)
    {
        var sorted = new SortedDictionary<string, string>(StringComparer.Ordinal);
        foreach (KeyValuePair<string, string> entry in source)
        {
            sorted[entry.Key] = _secretProtector.Unprotect(entry.Value);
        }

        return sorted;
    }
}
