using Senda.Core.Domain;
using Senda.Core.Variables;

namespace Senda.Core.Tests.Variables;

public sealed class RequestResolverTests
{
    private readonly RequestResolver _resolver = new();

    [Fact]
    public void Resolve_ShouldIgnoreDisabledEntriesPreserveDuplicatesAndEscapeQueryParams()
    {
        var scopes = VariableScopeChain.Empty
            .WithLayer(VariableLayer.Environment, new Dictionary<string, VariableValue>
            {
                ["host"] = new("https://api.example.com"),
                ["filter"] = new("a&admin=true")
            });

        var definition = new RequestDefinition
        {
            Id = "req-1",
            Name = "List Users",
            Method = "get",
            UrlTemplate = "{{host}}/users#section",
            QueryParams =
            [
                new KeyValueEntry("tag", "one"),
                new KeyValueEntry("tag", "{{filter}}"),
                new KeyValueEntry("ignored", "nope", Enabled: false)
            ],
            Headers =
            [
                new KeyValueEntry("X-Custom", "1"),
                new KeyValueEntry("X-Custom", "2"),
                new KeyValueEntry("X-Off", "off", Enabled: false)
            ],
            Body = new JsonBody("{\"q\":\"{{filter}}\"}")
        };

        ResolvedHttpRequest resolved = _resolver.Resolve(definition, scopes);

        Assert.Equal("GET", resolved.Method);
        Assert.Equal("https://api.example.com/users?tag=one&tag=a%26admin%3Dtrue#section", resolved.Url.AbsoluteUri);
        Assert.Equal(2, resolved.Headers.Count);
        Assert.Equal("{\"q\":\"a&admin=true\"}", Assert.IsType<JsonBody>(resolved.Body).Content);
        Assert.Equal("{{host}}/users#section", definition.UrlTemplate); // Imutabilidade preservada
    }
}