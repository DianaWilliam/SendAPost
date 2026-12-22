using System.Globalization;
using System.Text.RegularExpressions;

namespace Senda.Core.Variables;

public sealed record DynamicVariableDescriptor(
    string Token,
    string Label,
    string Description,
    string Example);

public interface IDynamicVariableProvider
{
    IReadOnlyList<DynamicVariableDescriptor> Descriptors { get; }

    bool TryResolve(string token, out string value);
}

public sealed partial class SystemDynamicVariableProvider : IDynamicVariableProvider
{
    private const int DefaultRandomIntMin = 0;
    private const int DefaultRandomIntMax = 1000;
    private const int DefaultRandomHexLength = 16;
    private const int MinRandomHexLength = 1;
    private const int MaxRandomHexLength = 128;

    private static readonly DynamicVariableDescriptor[] BuiltInDescriptors =
    [
        new("$guid", "{{$guid}}", "Random lowercase GUID (v4)", "550e8400-e29b-41d4-a716-446655440000"),
        new("$uuid", "{{$uuid}}", "Random lowercase UUID (v4)", "550e8400-e29b-41d4-a716-446655440000"),
        new("$timestamp", "{{$timestamp}}", "Current Unix epoch in seconds", "1734876983"),
        new("$timestampMs", "{{$timestampMs}}", "Current Unix epoch in milliseconds", "1734876983123"),
        new("$isoTimestamp", "{{$isoTimestamp}}", "Current UTC timestamp in ISO-8601 (O) format", "2026-12-22T14:16:23.0000000+00:00"),
        new("$randomInt", "{{$randomInt}}", "Random integer in [0, 1000] or $randomInt(min,max)", "427"),
        new("$randomHex", "{{$randomHex}}", "Random lowercase hex string (16 chars) or $randomHex(length)", "a3f90c12d84b7e01"),
        new("$randomEmail", "{{$randomEmail}}", "Random synthetic email address", "user-a3f90c12@example.test"),
        new("$randomBool", "{{$randomBool}}", "Random boolean literal (true or false)", "true")
    ];

    private readonly TimeProvider _timeProvider;
    private readonly Func<Random> _randomFactory;

    public SystemDynamicVariableProvider(
        TimeProvider? timeProvider = null,
        Func<Random>? randomFactory = null)
    {
        _timeProvider = timeProvider ?? TimeProvider.System;
        _randomFactory = randomFactory ?? (static () => Random.Shared);
    }

    public IReadOnlyList<DynamicVariableDescriptor> Descriptors => BuiltInDescriptors;

    [GeneratedRegex(@"^\$randomInt\(\s*(-?\d+)\s*,\s*(-?\d+)\s*\)$", RegexOptions.CultureInvariant)]
    private static partial Regex RandomIntArgsRegex();

    [GeneratedRegex(@"^\$randomHex\(\s*(-?\d+)\s*\)$", RegexOptions.CultureInvariant)]
    private static partial Regex RandomHexArgsRegex();

    public bool TryResolve(string token, out string value)
    {
        value = string.Empty;

        if (string.IsNullOrWhiteSpace(token) || token[0] != '$')
        {
            return false;
        }

        string trimmed = token.Trim();

        switch (trimmed)
        {
            case "$guid":
            case "$uuid":
                value = Guid.NewGuid().ToString("D");
                return true;

            case "$timestamp":
                value = _timeProvider.GetUtcNow().ToUnixTimeSeconds().ToString(CultureInfo.InvariantCulture);
                return true;

            case "$timestampMs":
                value = _timeProvider.GetUtcNow().ToUnixTimeMilliseconds().ToString(CultureInfo.InvariantCulture);
                return true;

            case "$isoTimestamp":
                value = _timeProvider.GetUtcNow().ToUniversalTime().ToString("O", CultureInfo.InvariantCulture);
                return true;

            case "$randomInt":
                value = NextRandomInt(DefaultRandomIntMin, DefaultRandomIntMax).ToString(CultureInfo.InvariantCulture);
                return true;

            case "$randomHex":
                value = NextRandomHex(DefaultRandomHexLength);
                return true;

            case "$randomEmail":
                value = $"user-{NextRandomHex(8)}@example.test";
                return true;

            case "$randomBool":
                value = _randomFactory().Next(2) == 1 ? "true" : "false";
                return true;
        }

        Match intMatch = RandomIntArgsRegex().Match(trimmed);
        if (intMatch.Success)
        {
            if (int.TryParse(intMatch.Groups[1].Value, NumberStyles.Integer, CultureInfo.InvariantCulture, out int min) &&
                int.TryParse(intMatch.Groups[2].Value, NumberStyles.Integer, CultureInfo.InvariantCulture, out int max))
            {
                if (min > max)
                {
                    (min, max) = (max, min);
                }

                value = NextRandomInt(min, max).ToString(CultureInfo.InvariantCulture);
                return true;
            }

            return false;
        }

        Match hexMatch = RandomHexArgsRegex().Match(trimmed);
        if (hexMatch.Success)
        {
            if (int.TryParse(hexMatch.Groups[1].Value, NumberStyles.Integer, CultureInfo.InvariantCulture, out int length))
            {
                int clamped = Math.Clamp(length, MinRandomHexLength, MaxRandomHexLength);
                value = NextRandomHex(clamped);
                return true;
            }

            return false;
        }

        return false;
    }

    private int NextRandomInt(int minInclusive, int maxInclusive)
    {
        Random rng = _randomFactory();
        if (maxInclusive == int.MaxValue)
        {
            long upper = (long)maxInclusive + 1;
            return (int)rng.NextInt64(minInclusive, upper);
        }

        return rng.Next(minInclusive, maxInclusive + 1);
    }

    private string NextRandomHex(int length)
    {
        Random rng = _randomFactory();
        int byteCount = (length + 1) / 2;
        Span<byte> buffer = stackalloc byte[byteCount];
        rng.NextBytes(buffer);
        string hex = Convert.ToHexStringLower(buffer);
        return hex.Length == length ? hex : hex[..length];
    }
}
