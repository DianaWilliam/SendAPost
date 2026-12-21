using System.Text.Json;
using Senda.Core.Domain;
using Senda.Persistence.Documents;
using Senda.Persistence.FileSystem;
using Senda.Persistence.Serialization;

namespace Senda.Persistence.Repositories;

public interface IWorkspaceRepository
{
    Task<WorkspaceSnapshot> InitializeAsync(
        string rootPath,
        string workspaceName,
        CancellationToken cancellationToken = default);

    Task<WorkspaceLoadResult> LoadAsync(
        string rootPath,
        CancellationToken cancellationToken = default);

    Task SaveWorkspaceConfigAsync(
        string rootPath,
        WorkspaceConfig config,
        CancellationToken cancellationToken = default);

    Task<string> SaveEnvironmentAsync(
        string rootPath,
        EnvironmentDefinition environment,
        string? existingRelativePath = null,
        CancellationToken cancellationToken = default);

    Task DeleteEnvironmentAsync(
        string rootPath,
        string relativePath,
        string? environmentId = null,
        CancellationToken cancellationToken = default);

    Task<string> SaveRequestAsync(
        string rootPath,
        RequestDefinition request,
        string? folderRelativePath = null,
        string? existingRelativePath = null,
        CancellationToken cancellationToken = default);

    Task DeleteRequestAsync(
        string rootPath,
        string relativePath,
        CancellationToken cancellationToken = default);

    Task<string> MoveOrRenameRequestAsync(
        string rootPath,
        string currentRelativePath,
        string? targetFolderRelativePath,
        string newFileBaseName,
        CancellationToken cancellationToken = default);

    Task<string> SaveFolderAsync(
        string rootPath,
        FolderDefinition folder,
        CancellationToken cancellationToken = default);

    Task<string> SaveLoadScenarioAsync(
        string rootPath,
        LoadScenarioDefinition scenario,
        string? existingRelativePath = null,
        CancellationToken cancellationToken = default);

    Task DeleteLoadScenarioAsync(
        string rootPath,
        string relativePath,
        CancellationToken cancellationToken = default);
}

public sealed class WorkspaceRepository : IWorkspaceRepository, IDisposable
{
    private static readonly int[] RetryDelaysMs = [25, 50, 100];

    private readonly IDeterministicJsonSerializer _serializer;
    private readonly IAtomicFileWriter _fileWriter;
    private readonly ISecretStore _secretStore;
    private readonly ISelfWriteTracker? _selfWriteTracker;
    private readonly bool _ownsSecretStore;
    private bool _disposed;

    public WorkspaceRepository(
        IDeterministicJsonSerializer? serializer = null,
        IAtomicFileWriter? fileWriter = null,
        ISecretStore? secretStore = null,
        ISelfWriteTracker? selfWriteTracker = null)
    {
        _selfWriteTracker = selfWriteTracker;
        _serializer = serializer ?? new DeterministicJsonSerializer();
        _fileWriter = fileWriter ?? new AtomicFileWriter(selfWriteTracker);
        _ownsSecretStore = secretStore is null;
        _secretStore = secretStore ?? new SecretStore(_serializer, _fileWriter);
    }

    public async Task<WorkspaceSnapshot> InitializeAsync(
        string rootPath,
        string workspaceName,
        CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(_disposed, this);
        ArgumentException.ThrowIfNullOrWhiteSpace(rootPath);
        ArgumentException.ThrowIfNullOrWhiteSpace(workspaceName);

        string normalizedRoot = Path.GetFullPath(rootPath);
        string workspaceFilePath = PathGuard.ResolveSafePath(normalizedRoot, SchemaConstants.WorkspaceFileName);
        if (File.Exists(workspaceFilePath))
        {
            throw new InvalidOperationException($"Workspace already exists at '{normalizedRoot}'.");
        }

        Directory.CreateDirectory(normalizedRoot);
        Directory.CreateDirectory(Path.Combine(normalizedRoot, SchemaConstants.EnvironmentsDirectoryName));
        Directory.CreateDirectory(Path.Combine(normalizedRoot, SchemaConstants.CollectionsDirectoryName));

        await EnsureGitIgnoreAsync(normalizedRoot, cancellationToken).ConfigureAwait(false);

        var config = new WorkspaceConfig
        {
            Id = Guid.NewGuid().ToString("D"),
            Name = workspaceName.Trim()
        };

        await SaveWorkspaceConfigAsync(normalizedRoot, config, cancellationToken).ConfigureAwait(false);

        return new WorkspaceSnapshot
        {
            RootPath = normalizedRoot,
            Config = config
        };
    }

    public async Task<WorkspaceLoadResult> LoadAsync(
        string rootPath,
        CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(_disposed, this);
        ArgumentException.ThrowIfNullOrWhiteSpace(rootPath);

        string normalizedRoot = Path.GetFullPath(rootPath);
        var diagnostics = new List<PersistenceDiagnostic>();

        WorkspaceSecrets secrets = await LoadSecretsSafeAsync(normalizedRoot, diagnostics, cancellationToken)
            .ConfigureAwait(false);

        WorkspaceConfig? config = await LoadWorkspaceConfigSafeAsync(
                normalizedRoot,
                secrets.WorkspaceVariables,
                diagnostics,
                cancellationToken)
            .ConfigureAwait(false);

        if (config is null)
        {
            return new WorkspaceLoadResult(null, diagnostics);
        }

        List<PersistedItem<EnvironmentDefinition>> environments = await LoadEnvironmentsAsync(
                normalizedRoot,
                secrets,
                diagnostics,
                cancellationToken)
            .ConfigureAwait(false);

        (List<PersistedItem<FolderDefinition>> folders, List<PersistedItem<RequestDefinition>> requests) =
            await LoadCollectionsAsync(normalizedRoot, diagnostics, cancellationToken).ConfigureAwait(false);

        List<PersistedItem<LoadScenarioDefinition>> loadScenarios =
            await LoadScenariosAsync(normalizedRoot, diagnostics, cancellationToken).ConfigureAwait(false);

        var snapshot = new WorkspaceSnapshot
        {
            RootPath = normalizedRoot,
            Config = config,
            Environments = environments,
            Folders = folders,
            Requests = requests,
            LoadScenarios = loadScenarios
        };

        return new WorkspaceLoadResult(snapshot, diagnostics);
    }

    public async Task SaveWorkspaceConfigAsync(
        string rootPath,
        WorkspaceConfig config,
        CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(_disposed, this);
        ArgumentException.ThrowIfNullOrWhiteSpace(rootPath);
        ArgumentNullException.ThrowIfNull(config);

        SortedDictionary<string, string> extractedSecrets = DocumentMapper.ExtractSecrets(config.Variables);
        await _secretStore
            .SaveWorkspaceScopeSecretsAsync(rootPath, extractedSecrets, cancellationToken)
            .ConfigureAwait(false);

        WorkspaceDocument document = DocumentMapper.ToDocument(config);
        string json = _serializer.Serialize(document);
        string targetPath = PathGuard.ResolveSafePath(rootPath, SchemaConstants.WorkspaceFileName);

        await _fileWriter
            .WriteAllTextAsync(targetPath, json, restrictPermissions: false, cancellationToken)
            .ConfigureAwait(false);
    }

    public async Task<string> SaveEnvironmentAsync(
        string rootPath,
        EnvironmentDefinition environment,
        string? existingRelativePath = null,
        CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(_disposed, this);
        ArgumentException.ThrowIfNullOrWhiteSpace(rootPath);
        ArgumentNullException.ThrowIfNull(environment);

        string targetPath;
        if (!string.IsNullOrWhiteSpace(existingRelativePath))
        {
            string scopedPath = ValidateScopedRelativePath(
                existingRelativePath,
                SchemaConstants.EnvironmentsDirectoryName,
                SchemaConstants.EnvironmentFileExtension);
            targetPath = PathGuard.ResolveSafePath(rootPath, scopedPath);
        }
        else
        {
            string envDir = PathGuard.ResolveSafePath(rootPath, SchemaConstants.EnvironmentsDirectoryName);
            Directory.CreateDirectory(envDir);
            string fileName = SlugGenerator.ResolveUniqueFileName(
                envDir,
                environment.Name,
                SchemaConstants.EnvironmentFileExtension);
            targetPath = Path.Combine(envDir, fileName);
        }

        SortedDictionary<string, string> extractedSecrets = DocumentMapper.ExtractSecrets(environment.Variables);
        await _secretStore
            .SaveEnvironmentScopeSecretsAsync(rootPath, environment.Id, extractedSecrets, cancellationToken)
            .ConfigureAwait(false);

        EnvironmentDocument document = DocumentMapper.ToDocument(environment);
        string json = _serializer.Serialize(document);
        await _fileWriter
            .WriteAllTextAsync(targetPath, json, restrictPermissions: false, cancellationToken)
            .ConfigureAwait(false);

        return PathGuard.ToRelativePosixPath(rootPath, targetPath);
    }

    public async Task DeleteEnvironmentAsync(
        string rootPath,
        string relativePath,
        string? environmentId = null,
        CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(_disposed, this);
        ArgumentException.ThrowIfNullOrWhiteSpace(rootPath);
        ArgumentException.ThrowIfNullOrWhiteSpace(relativePath);

        string scopedPath = ValidateScopedRelativePath(
            relativePath,
            SchemaConstants.EnvironmentsDirectoryName,
            SchemaConstants.EnvironmentFileExtension);
        string fullPath = PathGuard.ResolveSafePath(rootPath, scopedPath);

        string? resolvedEnvironmentId = environmentId;
        if (File.Exists(fullPath))
        {
            if (string.IsNullOrWhiteSpace(resolvedEnvironmentId))
            {
                resolvedEnvironmentId = await TryExtractEnvironmentIdAsync(fullPath, cancellationToken)
                    .ConfigureAwait(false);
            }

            _selfWriteTracker?.RecordWrite(fullPath);
            await DeleteWithRetryAsync(fullPath, cancellationToken).ConfigureAwait(false);
        }

        if (!string.IsNullOrWhiteSpace(resolvedEnvironmentId))
        {
            await _secretStore
                .RemoveEnvironmentScopeSecretsAsync(rootPath, resolvedEnvironmentId, cancellationToken)
                .ConfigureAwait(false);
        }
    }

    public async Task<string> SaveRequestAsync(
        string rootPath,
        RequestDefinition request,
        string? folderRelativePath = null,
        string? existingRelativePath = null,
        CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(_disposed, this);
        ArgumentException.ThrowIfNullOrWhiteSpace(rootPath);
        ArgumentNullException.ThrowIfNull(request);

        string targetPath;
        if (!string.IsNullOrWhiteSpace(existingRelativePath))
        {
            string scopedPath = ValidateScopedRelativePath(
                existingRelativePath,
                SchemaConstants.CollectionsDirectoryName,
                SchemaConstants.RequestFileExtension);
            targetPath = PathGuard.ResolveSafePath(rootPath, scopedPath);
        }
        else
        {
            string targetDir = ResolveCollectionFolderDirectory(rootPath, folderRelativePath);
            Directory.CreateDirectory(targetDir);
            string fileName = SlugGenerator.ResolveUniqueFileName(
                targetDir,
                request.Name,
                SchemaConstants.RequestFileExtension);
            targetPath = Path.Combine(targetDir, fileName);
        }

        RequestDocument document = DocumentMapper.ToDocument(request);
        string json = _serializer.Serialize(document);

        await _fileWriter
            .WriteAllTextAsync(targetPath, json, restrictPermissions: false, cancellationToken)
            .ConfigureAwait(false);

        return PathGuard.ToRelativePosixPath(rootPath, targetPath);
    }

    public async Task DeleteRequestAsync(
        string rootPath,
        string relativePath,
        CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(_disposed, this);
        ArgumentException.ThrowIfNullOrWhiteSpace(rootPath);
        ArgumentException.ThrowIfNullOrWhiteSpace(relativePath);
        cancellationToken.ThrowIfCancellationRequested();

        string scopedPath = ValidateScopedRelativePath(
            relativePath,
            SchemaConstants.CollectionsDirectoryName,
            SchemaConstants.RequestFileExtension);
        string fullPath = PathGuard.ResolveSafePath(rootPath, scopedPath);

        if (File.Exists(fullPath))
        {
            _selfWriteTracker?.RecordWrite(fullPath);
            await DeleteWithRetryAsync(fullPath, cancellationToken).ConfigureAwait(false);
        }
    }

    public async Task<string> MoveOrRenameRequestAsync(
        string rootPath,
        string currentRelativePath,
        string? targetFolderRelativePath,
        string newFileBaseName,
        CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(_disposed, this);
        ArgumentException.ThrowIfNullOrWhiteSpace(rootPath);
        ArgumentException.ThrowIfNullOrWhiteSpace(currentRelativePath);
        ArgumentException.ThrowIfNullOrWhiteSpace(newFileBaseName);
        cancellationToken.ThrowIfCancellationRequested();

        string scopedPath = ValidateScopedRelativePath(
            currentRelativePath,
            SchemaConstants.CollectionsDirectoryName,
            SchemaConstants.RequestFileExtension);
        string sourcePath = PathGuard.ResolveSafePath(rootPath, scopedPath);
        if (!File.Exists(sourcePath))
        {
            throw new FileNotFoundException($"Request file not found: '{currentRelativePath}'.", sourcePath);
        }

        string targetDir = ResolveCollectionFolderDirectory(rootPath, targetFolderRelativePath);
        Directory.CreateDirectory(targetDir);

        string slug = SlugGenerator.GenerateSlug(newFileBaseName);
        string desiredPath = Path.Combine(targetDir, string.Concat(slug, SchemaConstants.RequestFileExtension));
        if (string.Equals(Path.GetFullPath(sourcePath), Path.GetFullPath(desiredPath), PathGuard.PathComparison))
        {
            return PathGuard.ToRelativePosixPath(rootPath, sourcePath);
        }

        string fileName = SlugGenerator.ResolveUniqueFileName(
            targetDir,
            newFileBaseName,
            SchemaConstants.RequestFileExtension);
        string destinationPath = Path.Combine(targetDir, fileName);

        _selfWriteTracker?.RecordWrite(sourcePath);
        _selfWriteTracker?.RecordWrite(destinationPath);
        await MoveWithRetryAsync(sourcePath, destinationPath, cancellationToken).ConfigureAwait(false);

        return PathGuard.ToRelativePosixPath(rootPath, destinationPath);
    }

    public async Task<string> SaveFolderAsync(
        string rootPath,
        FolderDefinition folder,
        CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(_disposed, this);
        ArgumentException.ThrowIfNullOrWhiteSpace(rootPath);
        ArgumentNullException.ThrowIfNull(folder);

        string targetDir = ResolveCollectionFolderDirectory(rootPath, folder.RelativePath);
        Directory.CreateDirectory(targetDir);

        string targetPath = Path.Combine(targetDir, SchemaConstants.FolderMetadataFileName);
        FolderDocument document = DocumentMapper.ToDocument(folder);
        string json = _serializer.Serialize(document);

        await _fileWriter
            .WriteAllTextAsync(targetPath, json, restrictPermissions: false, cancellationToken)
            .ConfigureAwait(false);

        return PathGuard.ToRelativePosixPath(rootPath, targetPath);
    }

    public async Task<string> SaveLoadScenarioAsync(
        string rootPath,
        LoadScenarioDefinition scenario,
        string? existingRelativePath = null,
        CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(_disposed, this);
        ArgumentException.ThrowIfNullOrWhiteSpace(rootPath);
        ArgumentNullException.ThrowIfNull(scenario);

        string targetPath;
        if (!string.IsNullOrWhiteSpace(existingRelativePath))
        {
            string scopedPath = ValidateScopedRelativePath(
                existingRelativePath,
                SchemaConstants.LoadTestsDirectoryName,
                SchemaConstants.LoadScenarioFileExtension);
            targetPath = PathGuard.ResolveSafePath(rootPath, scopedPath);
        }
        else
        {
            string loadDir = PathGuard.ResolveSafePath(rootPath, SchemaConstants.LoadTestsDirectoryName);
            Directory.CreateDirectory(loadDir);
            string fileName = SlugGenerator.ResolveUniqueFileName(
                loadDir,
                scenario.Name,
                SchemaConstants.LoadScenarioFileExtension);
            targetPath = Path.Combine(loadDir, fileName);
        }

        LoadScenarioDocument document = DocumentMapper.ToDocument(scenario);
        string json = _serializer.Serialize(document);
        await _fileWriter
            .WriteAllTextAsync(targetPath, json, restrictPermissions: false, cancellationToken)
            .ConfigureAwait(false);

        return PathGuard.ToRelativePosixPath(rootPath, targetPath);
    }

    public async Task DeleteLoadScenarioAsync(
        string rootPath,
        string relativePath,
        CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(_disposed, this);
        ArgumentException.ThrowIfNullOrWhiteSpace(rootPath);
        ArgumentException.ThrowIfNullOrWhiteSpace(relativePath);
        cancellationToken.ThrowIfCancellationRequested();

        string scopedPath = ValidateScopedRelativePath(
            relativePath,
            SchemaConstants.LoadTestsDirectoryName,
            SchemaConstants.LoadScenarioFileExtension);
        string fullPath = PathGuard.ResolveSafePath(rootPath, scopedPath);

        if (File.Exists(fullPath))
        {
            _selfWriteTracker?.RecordWrite(fullPath);
            await DeleteWithRetryAsync(fullPath, cancellationToken).ConfigureAwait(false);
        }
    }

    public void Dispose()
    {
        if (_disposed)
        {
            return;
        }

        _disposed = true;
        if (_ownsSecretStore)
        {
            (_secretStore as IDisposable)?.Dispose();
        }
    }

    private async Task EnsureGitIgnoreAsync(string normalizedRoot, CancellationToken cancellationToken)
    {
        string gitIgnorePath = PathGuard.ResolveSafePath(normalizedRoot, SchemaConstants.GitIgnoreFileName);
        if (!File.Exists(gitIgnorePath))
        {
            await _fileWriter
                .WriteAllTextAsync(
                    gitIgnorePath,
                    string.Concat(SchemaConstants.LocalGitIgnoreEntry, "\n"),
                    restrictPermissions: false,
                    cancellationToken)
                .ConfigureAwait(false);
            return;
        }

        string existingContent = await File
            .ReadAllTextAsync(gitIgnorePath, DeterministicJsonSerializer.Utf8NoBom, cancellationToken)
            .ConfigureAwait(false);

        string normalizedContent = existingContent.Replace("\r\n", "\n", StringComparison.Ordinal);
        string[] lines = normalizedContent.Split('\n');

        foreach (string line in lines)
        {
            string trimmed = line.Trim();
            if (string.Equals(trimmed, SchemaConstants.LocalGitIgnoreEntry, StringComparison.Ordinal) ||
                string.Equals(trimmed, SchemaConstants.LocalDirectoryName, StringComparison.Ordinal))
            {
                return;
            }
        }

        string updated = normalizedContent.Length == 0
            ? string.Concat(SchemaConstants.LocalGitIgnoreEntry, "\n")
            : normalizedContent.EndsWith('\n')
                ? string.Concat(normalizedContent, SchemaConstants.LocalGitIgnoreEntry, "\n")
                : string.Concat(normalizedContent, "\n", SchemaConstants.LocalGitIgnoreEntry, "\n");

        await _fileWriter
            .WriteAllTextAsync(gitIgnorePath, updated, restrictPermissions: false, cancellationToken)
            .ConfigureAwait(false);
    }

    private async Task<WorkspaceSecrets> LoadSecretsSafeAsync(
        string normalizedRoot,
        List<PersistenceDiagnostic> diagnostics,
        CancellationToken cancellationToken)
    {
        string secretsRelativePath = $"{SchemaConstants.LocalDirectoryName}/{SchemaConstants.SecretsFileName}";
        try
        {
            return await _secretStore.LoadWorkspaceSecretsAsync(normalizedRoot, cancellationToken).ConfigureAwait(false);
        }
        catch (JsonException ex)
        {
            diagnostics.Add(new PersistenceDiagnostic(secretsRelativePath, PersistenceDiagnosticKind.InvalidJson, ex.Message));
            return WorkspaceSecrets.Empty;
        }
        catch (UnsupportedSchemaVersionException ex)
        {
            diagnostics.Add(new PersistenceDiagnostic(
                secretsRelativePath,
                PersistenceDiagnosticKind.UnsupportedSchemaVersion,
                ex.Message));
            return WorkspaceSecrets.Empty;
        }
        catch (FormatException ex)
        {
            diagnostics.Add(new PersistenceDiagnostic(secretsRelativePath, PersistenceDiagnosticKind.InvalidDocument, ex.Message));
            return WorkspaceSecrets.Empty;
        }
        catch (IOException ex)
        {
            diagnostics.Add(new PersistenceDiagnostic(secretsRelativePath, PersistenceDiagnosticKind.IoError, ex.Message));
            return WorkspaceSecrets.Empty;
        }
    }

    private async Task<WorkspaceConfig?> LoadWorkspaceConfigSafeAsync(
        string normalizedRoot,
        IReadOnlyDictionary<string, string> workspaceSecrets,
        List<PersistenceDiagnostic> diagnostics,
        CancellationToken cancellationToken)
    {
        string relativePath = SchemaConstants.WorkspaceFileName;
        string workspaceFilePath = PathGuard.ResolveSafePath(normalizedRoot, relativePath);

        if (!File.Exists(workspaceFilePath))
        {
            diagnostics.Add(new PersistenceDiagnostic(
                relativePath,
                PersistenceDiagnosticKind.IoError,
                $"Workspace configuration file '{relativePath}' was not found."));
            return null;
        }

        WorkspaceDocument? document = await TryReadDocumentAsync<WorkspaceDocument>(
                workspaceFilePath,
                relativePath,
                static d => d.SchemaVersion,
                "Workspace configuration document is empty.",
                diagnostics,
                cancellationToken)
            .ConfigureAwait(false);

        if (document is null)
        {
            return null;
        }

        try
        {
            return DocumentMapper.ToDomain(document, workspaceSecrets);
        }
        catch (FormatException ex)
        {
            diagnostics.Add(new PersistenceDiagnostic(relativePath, PersistenceDiagnosticKind.InvalidDocument, ex.Message));
            return null;
        }
    }

    private async Task<List<PersistedItem<EnvironmentDefinition>>> LoadEnvironmentsAsync(
        string normalizedRoot,
        WorkspaceSecrets secrets,
        List<PersistenceDiagnostic> diagnostics,
        CancellationToken cancellationToken)
    {
        var result = new List<PersistedItem<EnvironmentDefinition>>();
        string envDir = Path.Combine(normalizedRoot, SchemaConstants.EnvironmentsDirectoryName);
        if (!Directory.Exists(envDir))
        {
            return result;
        }

        string[] files = Directory
            .GetFiles(envDir, $"*{SchemaConstants.EnvironmentFileExtension}", SearchOption.TopDirectoryOnly)
            .OrderBy(static p => p, StringComparer.Ordinal)
            .ToArray();

        var seenIds = new HashSet<string>(StringComparer.Ordinal);

        foreach (string filePath in files)
        {
            string relativePath = PathGuard.ToRelativePosixPath(normalizedRoot, filePath);
            EnvironmentDocument? doc = await TryReadDocumentAsync<EnvironmentDocument>(
                    filePath,
                    relativePath,
                    static d => d.SchemaVersion,
                    "Environment document is empty.",
                    diagnostics,
                    cancellationToken)
                .ConfigureAwait(false);

            if (doc is null)
            {
                continue;
            }

            try
            {
                secrets.EnvironmentVariables.TryGetValue(doc.Id, out IReadOnlyDictionary<string, string>? envSecrets);
                EnvironmentDefinition domain = DocumentMapper.ToDomain(doc, envSecrets);

                if (!seenIds.Add(domain.Id))
                {
                    diagnostics.Add(new PersistenceDiagnostic(
                        relativePath,
                        PersistenceDiagnosticKind.DuplicateId,
                        $"Duplicate environment id '{domain.Id}'."));
                    continue;
                }

                result.Add(new PersistedItem<EnvironmentDefinition>(relativePath, domain));
            }
            catch (FormatException ex)
            {
                diagnostics.Add(new PersistenceDiagnostic(relativePath, PersistenceDiagnosticKind.InvalidDocument, ex.Message));
            }
        }

        return result;
    }

    private async Task<List<PersistedItem<LoadScenarioDefinition>>> LoadScenariosAsync(
        string normalizedRoot,
        List<PersistenceDiagnostic> diagnostics,
        CancellationToken cancellationToken)
    {
        var result = new List<PersistedItem<LoadScenarioDefinition>>();
        string loadDir = Path.Combine(normalizedRoot, SchemaConstants.LoadTestsDirectoryName);
        if (!Directory.Exists(loadDir))
        {
            return result;
        }

        string[] files = Directory
            .GetFiles(loadDir, $"*{SchemaConstants.LoadScenarioFileExtension}", SearchOption.TopDirectoryOnly)
            .OrderBy(static p => p, StringComparer.Ordinal)
            .ToArray();

        var seenIds = new HashSet<string>(StringComparer.Ordinal);

        foreach (string filePath in files)
        {
            string relativePath = PathGuard.ToRelativePosixPath(normalizedRoot, filePath);
            LoadScenarioDocument? doc = await TryReadDocumentAsync<LoadScenarioDocument>(
                    filePath,
                    relativePath,
                    static d => d.SchemaVersion,
                    "Load scenario document is empty.",
                    diagnostics,
                    cancellationToken)
                .ConfigureAwait(false);

            if (doc is null)
            {
                continue;
            }

            try
            {
                LoadScenarioDefinition domain = DocumentMapper.ToDomain(doc);
                if (!seenIds.Add(domain.Id))
                {
                    diagnostics.Add(new PersistenceDiagnostic(
                        relativePath,
                        PersistenceDiagnosticKind.DuplicateId,
                        $"Duplicate load scenario id '{domain.Id}'."));
                    continue;
                }

                result.Add(new PersistedItem<LoadScenarioDefinition>(relativePath, domain));
            }
            catch (FormatException ex)
            {
                diagnostics.Add(new PersistenceDiagnostic(relativePath, PersistenceDiagnosticKind.InvalidDocument, ex.Message));
            }
        }

        return result;
    }

    private async Task<(List<PersistedItem<FolderDefinition>> Folders, List<PersistedItem<RequestDefinition>> Requests)> LoadCollectionsAsync(
        string normalizedRoot,
        List<PersistenceDiagnostic> diagnostics,
        CancellationToken cancellationToken)
    {
        var folders = new List<PersistedItem<FolderDefinition>>();
        var requests = new List<PersistedItem<RequestDefinition>>();

        string collectionsDir = Path.Combine(normalizedRoot, SchemaConstants.CollectionsDirectoryName);
        if (!Directory.Exists(collectionsDir))
        {
            return (folders, requests);
        }

        var seenIds = new HashSet<string>(StringComparer.Ordinal);

        string[] folderFiles = Directory
            .GetFiles(collectionsDir, SchemaConstants.FolderMetadataFileName, SearchOption.AllDirectories)
            .OrderBy(static p => p, StringComparer.Ordinal)
            .ToArray();

        foreach (string folderFile in folderFiles)
        {
            string relativePath = PathGuard.ToRelativePosixPath(normalizedRoot, folderFile);
            FolderDocument? doc = await TryReadDocumentAsync<FolderDocument>(
                    folderFile,
                    relativePath,
                    static d => d.SchemaVersion,
                    "Folder metadata document is empty.",
                    diagnostics,
                    cancellationToken)
                .ConfigureAwait(false);

            if (doc is null)
            {
                continue;
            }

            try
            {
                string? folderDir = Path.GetDirectoryName(folderFile);
                string folderRelativeToCollections = folderDir is null ||
                    string.Equals(Path.GetFullPath(folderDir), Path.GetFullPath(collectionsDir), PathGuard.PathComparison)
                    ? string.Empty
                    : PathGuard.ToRelativePosixPath(collectionsDir, folderDir);

                FolderDefinition domain = DocumentMapper.ToDomain(doc, folderRelativeToCollections);
                if (!seenIds.Add(domain.Id))
                {
                    diagnostics.Add(new PersistenceDiagnostic(
                        relativePath,
                        PersistenceDiagnosticKind.DuplicateId,
                        $"Duplicate item id '{domain.Id}'."));
                    continue;
                }

                folders.Add(new PersistedItem<FolderDefinition>(relativePath, domain));
            }
            catch (FormatException ex)
            {
                diagnostics.Add(new PersistenceDiagnostic(relativePath, PersistenceDiagnosticKind.InvalidDocument, ex.Message));
            }
        }

        string[] requestFiles = Directory
            .GetFiles(collectionsDir, $"*{SchemaConstants.RequestFileExtension}", SearchOption.AllDirectories)
            .OrderBy(static p => p, StringComparer.Ordinal)
            .ToArray();

        foreach (string requestFile in requestFiles)
        {
            string relativePath = PathGuard.ToRelativePosixPath(normalizedRoot, requestFile);
            RequestDocument? doc = await TryReadDocumentAsync<RequestDocument>(
                    requestFile,
                    relativePath,
                    static d => d.SchemaVersion,
                    "Request document is empty.",
                    diagnostics,
                    cancellationToken)
                .ConfigureAwait(false);

            if (doc is null)
            {
                continue;
            }

            try
            {
                RequestDefinition domain = DocumentMapper.ToDomain(doc);
                if (!seenIds.Add(domain.Id))
                {
                    diagnostics.Add(new PersistenceDiagnostic(
                        relativePath,
                        PersistenceDiagnosticKind.DuplicateId,
                        $"Duplicate item id '{domain.Id}'."));
                    continue;
                }

                requests.Add(new PersistedItem<RequestDefinition>(relativePath, domain));
            }
            catch (FormatException ex)
            {
                diagnostics.Add(new PersistenceDiagnostic(relativePath, PersistenceDiagnosticKind.InvalidDocument, ex.Message));
            }
        }

        return (folders, requests);
    }

    private async Task<TDoc?> TryReadDocumentAsync<TDoc>(
        string fullPath,
        string relativePath,
        Func<TDoc, int> getSchemaVersion,
        string emptyMessage,
        List<PersistenceDiagnostic> diagnostics,
        CancellationToken cancellationToken)
        where TDoc : class
    {
        try
        {
            string json = await File
                .ReadAllTextAsync(fullPath, DeterministicJsonSerializer.Utf8NoBom, cancellationToken)
                .ConfigureAwait(false);

            TDoc? document = _serializer.Deserialize<TDoc>(json);
            if (document is null)
            {
                diagnostics.Add(new PersistenceDiagnostic(
                    relativePath,
                    PersistenceDiagnosticKind.InvalidDocument,
                    emptyMessage));
                return null;
            }

            int schemaVersion = getSchemaVersion(document);
            if (schemaVersion < 1 || schemaVersion > SchemaConstants.CurrentSchemaVersion)
            {
                diagnostics.Add(new PersistenceDiagnostic(
                    relativePath,
                    PersistenceDiagnosticKind.UnsupportedSchemaVersion,
                    $"Unsupported schemaVersion {schemaVersion}."));
                return null;
            }

            return document;
        }
        catch (JsonException ex)
        {
            diagnostics.Add(new PersistenceDiagnostic(relativePath, PersistenceDiagnosticKind.InvalidJson, ex.Message));
            return null;
        }
        catch (IOException ex)
        {
            diagnostics.Add(new PersistenceDiagnostic(relativePath, PersistenceDiagnosticKind.IoError, ex.Message));
            return null;
        }
    }

    private async Task<string?> TryExtractEnvironmentIdAsync(string fullPath, CancellationToken cancellationToken)
    {
        try
        {
            string json = await File
                .ReadAllTextAsync(fullPath, DeterministicJsonSerializer.Utf8NoBom, cancellationToken)
                .ConfigureAwait(false);
            EnvironmentDocument? doc = _serializer.Deserialize<EnvironmentDocument>(json);
            return string.IsNullOrWhiteSpace(doc?.Id) ? null : doc.Id;
        }
        catch (JsonException)
        {
            return null;
        }
        catch (IOException)
        {
            return null;
        }
    }

    private static string ValidateScopedRelativePath(
        string relativePath,
        string expectedDirectory,
        string expectedExtension)
    {
        string normalized = PathGuard.NormalizeRelativePath(relativePath);
        string requiredPrefix = string.Concat(expectedDirectory, "/");

        if (!normalized.StartsWith(requiredPrefix, PathGuard.PathComparison) ||
            !normalized.EndsWith(expectedExtension, StringComparison.OrdinalIgnoreCase))
        {
            throw new ArgumentException(
                $"Relative path '{relativePath}' must be inside '{expectedDirectory}/' and end with '{expectedExtension}'.",
                nameof(relativePath));
        }

        return normalized;
    }

    private static async Task MoveWithRetryAsync(
        string sourcePath,
        string destinationPath,
        CancellationToken cancellationToken)
    {
        for (int attempt = 0; ; attempt++)
        {
            try
            {
                File.Move(sourcePath, destinationPath);
                return;
            }
            catch (Exception ex) when (
                (ex is IOException || ex is UnauthorizedAccessException) &&
                attempt < RetryDelaysMs.Length)
            {
                await Task.Delay(RetryDelaysMs[attempt], cancellationToken).ConfigureAwait(false);
            }
        }
    }

    private static async Task DeleteWithRetryAsync(
        string fullPath,
        CancellationToken cancellationToken)
    {
        for (int attempt = 0; ; attempt++)
        {
            try
            {
                File.Delete(fullPath);
                return;
            }
            catch (Exception ex) when (
                (ex is IOException || ex is UnauthorizedAccessException) &&
                attempt < RetryDelaysMs.Length)
            {
                await Task.Delay(RetryDelaysMs[attempt], cancellationToken).ConfigureAwait(false);
            }
        }
    }

    private static string ResolveCollectionFolderDirectory(string rootPath, string? folderRelativePath)
    {
        if (string.IsNullOrWhiteSpace(folderRelativePath))
        {
            return PathGuard.ResolveSafePath(rootPath, SchemaConstants.CollectionsDirectoryName);
        }

        string normalizedFolder = PathGuard.NormalizeRelativePath(folderRelativePath);
        return PathGuard.ResolveSafePath(
            rootPath,
            $"{SchemaConstants.CollectionsDirectoryName}/{normalizedFolder}");
    }
}
