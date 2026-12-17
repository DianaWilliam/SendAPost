using System.Globalization;
using System.Text;

namespace Senda.Persistence.FileSystem;

public static class SlugGenerator
{
    private const int MaxSlugLength = 80;

    private static readonly HashSet<string> WindowsReservedNames = new(StringComparer.OrdinalIgnoreCase)
    {
        "CON", "PRN", "AUX", "NUL",
        "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9",
        "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9"
    };

    public static string GenerateSlug(string input, string fallback = "item")
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(fallback);

        if (string.IsNullOrWhiteSpace(input))
        {
            return fallback;
        }

        string decomposed = input.Normalize(NormalizationForm.FormD);
        var builder = new StringBuilder(decomposed.Length);
        bool previousDash = false;

        foreach (char ch in decomposed)
        {
            if (CharUnicodeInfo.GetUnicodeCategory(ch) == UnicodeCategory.NonSpacingMark)
            {
                continue;
            }

            char lower = char.ToLowerInvariant(ch);
            if ((lower is >= 'a' and <= 'z') || (lower is >= '0' and <= '9'))
            {
                builder.Append(lower);
                previousDash = false;
            }
            else if (!previousDash && builder.Length > 0)
            {
                builder.Append('-');
                previousDash = true;
            }
        }

        string slug = builder.ToString().Trim('-');
        if (slug.Length > MaxSlugLength)
        {
            slug = slug[..MaxSlugLength].TrimEnd('-');
        }

        if (string.IsNullOrEmpty(slug))
        {
            slug = fallback;
        }

        if (WindowsReservedNames.Contains(slug))
        {
            slug = string.Concat(slug, "-item");
        }

        return slug;
    }

    public static string ResolveUniqueFileName(
        string directoryPath,
        string baseName,
        string extensionWithDot)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(directoryPath);
        ArgumentException.ThrowIfNullOrWhiteSpace(extensionWithDot);

        string slug = GenerateSlug(baseName);
        string candidate = string.Concat(slug, extensionWithDot);
        int suffix = 2;

        while (File.Exists(Path.Combine(directoryPath, candidate)))
        {
            candidate = $"{slug}-{suffix}{extensionWithDot}";
            suffix++;
        }

        return candidate;
    }
}
