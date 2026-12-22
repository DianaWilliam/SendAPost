using Senda.Core.Domain;

namespace Senda.Core.Variables;

public sealed record EffectiveAuthResult(
    AuthDefinition Auth,
    string Source);

public static class AuthInheritanceResolver
{
    /// <summary>
    /// Resolves the effective auth definition for a request walking:
    /// Request -> parent folder (closest to root) -> WorkspaceConfig.
    /// <see cref="AuthType.Inherit"/> (or null on request/folder) continues walking upward.
    /// <see cref="AuthType.None"/> stops inheritance and yields no auth.
    /// </summary>
    public static EffectiveAuthResult Resolve(
        WorkspaceConfig? workspace,
        IReadOnlyList<FolderDefinition>? ancestorFolders,
        RequestDefinition request)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (request.Auth is not null && request.Auth.Type != AuthType.Inherit)
        {
            return new EffectiveAuthResult(
                request.Auth,
                request.Auth.Type == AuthType.None ? "None" : "Request");
        }

        if (ancestorFolders is not null)
        {
            // ancestorFolders are ordered from root to immediate parent; walk backwards.
            for (int i = ancestorFolders.Count - 1; i >= 0; i--)
            {
                FolderDefinition folder = ancestorFolders[i];
                if (folder.Auth is not null && folder.Auth.Type != AuthType.Inherit)
                {
                    if (folder.Auth.Type == AuthType.None)
                    {
                        return new EffectiveAuthResult(AuthDefinition.None, "None");
                    }

                    return new EffectiveAuthResult(folder.Auth, $"Folder:{folder.RelativePath}");
                }
            }
        }

        if (workspace?.Auth is not null &&
            workspace.Auth.Type != AuthType.Inherit &&
            workspace.Auth.Type != AuthType.None)
        {
            return new EffectiveAuthResult(workspace.Auth, "Workspace");
        }

        return new EffectiveAuthResult(AuthDefinition.None, "None");
    }

    /// <summary>
    /// Resolves the ancestor folder chain (ordered from root to immediate parent) for a request relative path.
    /// </summary>
    public static IReadOnlyList<FolderDefinition> GetAncestorFolders(
        WorkspaceSnapshot? workspace,
        string? requestRelativePath)
    {
        if (workspace is null || string.IsNullOrWhiteSpace(requestRelativePath) || workspace.Folders.Count == 0)
        {
            return [];
        }

        string normalized = requestRelativePath.Replace('\\', '/').TrimStart('/');
        int lastSlash = normalized.LastIndexOf('/');
        if (lastSlash <= 0)
        {
            return [];
        }

        string dirPath = normalized[..lastSlash];
        string[] segments = dirPath.Split('/', StringSplitOptions.RemoveEmptyEntries);
        if (segments.Length == 0)
        {
            return [];
        }

        var folderByPath = new Dictionary<string, FolderDefinition>(StringComparer.OrdinalIgnoreCase);
        foreach (PersistedItem<FolderDefinition> item in workspace.Folders)
        {
            string key = item.Value.RelativePath.Replace('\\', '/').Trim('/');
            folderByPath[key] = item.Value;
        }

        var result = new List<FolderDefinition>(segments.Length);
        string current = string.Empty;
        for (int i = 0; i < segments.Length; i++)
        {
            current = i == 0 ? segments[i] : $"{current}/{segments[i]}";
            if (folderByPath.TryGetValue(current, out FolderDefinition? folder))
            {
                result.Add(folder);
            }
        }

        return result;
    }
}
