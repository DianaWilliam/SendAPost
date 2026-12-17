namespace Senda.Persistence.FileSystem;

public static class PathGuard
{
    private static readonly char[] DirectorySeparators =
    [
        Path.DirectorySeparatorChar,
        Path.AltDirectorySeparatorChar
    ];

    internal static StringComparison PathComparison => OperatingSystem.IsLinux()
        ? StringComparison.Ordinal
        : StringComparison.OrdinalIgnoreCase;

    internal static StringComparer PathComparer => OperatingSystem.IsLinux()
        ? StringComparer.Ordinal
        : StringComparer.OrdinalIgnoreCase;

    public static string NormalizeRelativePath(string relativePath)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(relativePath);

        if (Path.IsPathRooted(relativePath) ||
            relativePath.StartsWith('/') ||
            relativePath.StartsWith('\\'))
        {
            throw new UnauthorizedAccessException($"Path must be relative to workspace root: '{relativePath}'.");
        }

        string normalized = relativePath.Replace('\\', '/');
        string[] segments = normalized.Split('/');

        foreach (string segment in segments)
        {
            if (string.IsNullOrEmpty(segment) ||
                string.Equals(segment, ".", StringComparison.Ordinal) ||
                string.Equals(segment, "..", StringComparison.Ordinal))
            {
                throw new UnauthorizedAccessException($"Invalid relative path segment in '{relativePath}'.");
            }
        }

        return string.Join('/', segments);
    }

    public static string ResolveSafePath(string rootPath, string relativePath)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(rootPath);

        string fullRoot = NormalizeRootPath(rootPath);
        string normalizedRelative = NormalizeRelativePath(relativePath);
        string osRelative = normalizedRelative.Replace('/', Path.DirectorySeparatorChar);
        string fullTarget = Path.GetFullPath(Path.Combine(fullRoot, osRelative));

        EnsureWithinRoot(fullRoot, fullTarget, relativePath);
        return fullTarget;
    }

    public static string ResolveSafeDirectoryPath(string rootPath, string? relativePath)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(rootPath);

        if (string.IsNullOrWhiteSpace(relativePath))
        {
            return NormalizeRootPath(rootPath);
        }

        return ResolveSafePath(rootPath, relativePath);
    }

    public static string ToRelativePosixPath(string rootPath, string fullPath)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(rootPath);
        ArgumentException.ThrowIfNullOrWhiteSpace(fullPath);

        string fullRoot = NormalizeRootPath(rootPath);
        string normalizedFullPath = Path.GetFullPath(fullPath);

        EnsureWithinRoot(fullRoot, normalizedFullPath, fullPath);

        string relative = Path.GetRelativePath(fullRoot, normalizedFullPath).Replace('\\', '/');
        if (string.Equals(relative, "..", StringComparison.Ordinal) ||
            relative.StartsWith("../", StringComparison.Ordinal) ||
            Path.IsPathRooted(relative))
        {
            throw new UnauthorizedAccessException($"Path escapes workspace root: '{fullPath}'.");
        }

        return relative;
    }

    private static string NormalizeRootPath(string rootPath)
    {
        return Path.GetFullPath(rootPath).TrimEnd(DirectorySeparators);
    }

    private static void EnsureWithinRoot(string fullRoot, string fullTarget, string originalInput)
    {
        string rootWithSeparator = string.Concat(fullRoot, Path.DirectorySeparatorChar);
        if (!fullTarget.StartsWith(rootWithSeparator, PathComparison))
        {
            throw new UnauthorizedAccessException($"Path escapes workspace root: '{originalInput}'.");
        }
    }
}
