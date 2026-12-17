using Senda.Persistence.Documents;
using Senda.Persistence.Serialization;

namespace Senda.Persistence.Tests.Serialization;

public sealed class DeterministicJsonSerializerTests
{
    private readonly DeterministicJsonSerializer _serializer = new();

    [Fact]
    public void Serialize_ShouldBeByteIdenticalUseTwoSpacesLfAndRelaxedEscaping()
    {
        var doc = new RequestDocument
        {
            Id = "req-1",
            Name = "Buscar Ação & Status",
            Method = "GET",
            UrlTemplate = "https://api.senda.dev/search?q=a+b&tag=<ok>",
            Headers =
            [
                new KeyValueEntryDocument { Key = "Accept", Value = "application/json" }
            ]
        };

        string first = _serializer.Serialize(doc);
        string second = _serializer.Serialize(doc);

        Assert.Equal(first, second);
        Assert.DoesNotContain("\r\n", first, StringComparison.Ordinal);
        Assert.EndsWith("\n", first, StringComparison.Ordinal);
        Assert.False(first.EndsWith("\n\n", StringComparison.Ordinal));
        Assert.Contains("\n  \"id\": \"req-1\",\n", first, StringComparison.Ordinal);
        Assert.Contains("a+b&tag=<ok>", first, StringComparison.Ordinal);
        Assert.Contains("Buscar Ação & Status", first, StringComparison.Ordinal);

        byte[] bytes = DeterministicJsonSerializer.Utf8NoBom.GetBytes(first);
        Assert.False(bytes.Length >= 3 && bytes[0] == 0xEF && bytes[1] == 0xBB && bytes[2] == 0xBF);
    }

    [Fact]
    public void Deserialize_ShouldAcceptCommentsTrailingCommasAndCaseInsensitiveKeys()
    {
        const string json = """
        {
          // user-edited comment
          "SchemaVersion": 1,
          "ID": "env-1",
          "name": "Production",
        }
        """;

        EnvironmentDocument? doc = _serializer.Deserialize<EnvironmentDocument>(json);

        Assert.NotNull(doc);
        Assert.Equal(1, doc.SchemaVersion);
        Assert.Equal("env-1", doc.Id);
        Assert.Equal("Production", doc.Name);
    }
}
