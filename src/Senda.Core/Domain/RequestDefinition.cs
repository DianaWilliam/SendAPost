namespace Senda.Core.Domain;

public sealed record RequestDefinition
{
    public required string Id { get; init; }
    public required string Name { get; init; }
    public string Method { get; init; } = "GET";
    public required string UrlTemplate { get; init; }
    public IReadOnlyList<KeyValueEntry> PathParams { get; init; } = [];
    public IReadOnlyList<KeyValueEntry> QueryParams { get; init; } = [];
    public IReadOnlyList<KeyValueEntry> Headers { get; init; } = [];
    public IReadOnlyList<VariableDefinition> Variables { get; init; } = [];
    public HttpRequestBody Body { get; init; } = HttpRequestBody.None;
    public TransportProfile? Transport { get; init; }
    public AuthDefinition? Auth { get; init; }
}
