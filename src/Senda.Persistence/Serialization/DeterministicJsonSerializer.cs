using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace Senda.Persistence.Serialization;

public interface IDeterministicJsonSerializer
{
    string Serialize<T>(T value);
    T? Deserialize<T>(string json);
}

public sealed class DeterministicJsonSerializer : IDeterministicJsonSerializer
{
    public static Encoding Utf8NoBom { get; } = new UTF8Encoding(encoderShouldEmitUTF8Identifier: false);

    private static readonly JsonSerializerOptions WriteOptions = new()
    {
        WriteIndented = true,
        IndentSize = 2,
        IndentCharacter = ' ',
        NewLine = "\n",
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping
    };

    private static readonly JsonSerializerOptions ReadOptions = new()
    {
        PropertyNameCaseInsensitive = true,
        ReadCommentHandling = JsonCommentHandling.Skip,
        AllowTrailingCommas = true
    };

    public string Serialize<T>(T value)
    {
        string raw = JsonSerializer.Serialize(value, WriteOptions);
        string normalized = raw.Replace("\r\n", "\n", StringComparison.Ordinal);

        return normalized.EndsWith('\n')
            ? normalized
            : string.Concat(normalized, "\n");
    }

    public T? Deserialize<T>(string json)
    {
        ArgumentNullException.ThrowIfNull(json);
        return JsonSerializer.Deserialize<T>(json, ReadOptions);
    }
}
