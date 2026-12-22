namespace Senda.Persistence.Documents;

public sealed record RequestDocument
{
    public int SchemaVersion { get; init; } = SchemaConstants.CurrentSchemaVersion;
    public string Id { get; init; } = string.Empty;
    public string Name { get; init; } = string.Empty;
    public string Method { get; init; } = "GET";
    public string UrlTemplate { get; init; } = string.Empty;
    public IReadOnlyList<KeyValueEntryDocument>? PathParams { get; init; }
    public IReadOnlyList<KeyValueEntryDocument>? QueryParams { get; init; }
    public IReadOnlyList<KeyValueEntryDocument>? Headers { get; init; }
    public IReadOnlyList<VariableEntryDocument>? Variables { get; init; }
    public RequestBodyDocument? Body { get; init; }
    public TransportProfileDocument? Transport { get; init; }
    public AuthDocument? Auth { get; init; }
}
