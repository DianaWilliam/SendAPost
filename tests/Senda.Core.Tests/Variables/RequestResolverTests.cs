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

        RequestResolutionResult result = _resolver.Resolve(definition, scopes);

        RequestResolutionSuccess success = Assert.IsType<RequestResolutionSuccess>(result);
        Assert.Equal("GET", success.Request.Method);
        Assert.Equal("https://api.example.com/users?tag=one&tag=a%26admin%3Dtrue#section", success.Request.Url.AbsoluteUri);
        Assert.Equal(2, success.Request.Headers.Count);
        Assert.Equal("{\"q\":\"a&admin=true\"}", Assert.IsType<JsonBody>(success.Request.Body).Content);
        Assert.Equal("{{host}}/users#section", definition.UrlTemplate);
    }

    [Fact]
    public void Resolve_ShouldReturnFailureAndPreserveReportWhenUrlIsInvalid()
    {
        var scopes = VariableScopeChain.Empty
            .WithLayer(VariableLayer.Environment, new Dictionary<string, VariableValue>
            {
                ["token"] = new("abc", IsSecret: true)
            });

        var definition = new RequestDefinition
        {
            Id = "req-invalid-url",
            Name = "Incomplete URL",
            Method = "GET",
            UrlTemplate = "{{baseUrl}}/users",
            Headers = [new KeyValueEntry("Authorization", "Bearer {{token}}")]
        };

        RequestResolutionResult result = _resolver.Resolve(definition, scopes);

        RequestResolutionFailure failure = Assert.IsType<RequestResolutionFailure>(result);
        Assert.Equal("{{baseUrl}}/users", failure.ResolvedUrlAttempt);
        Assert.Contains("baseUrl", failure.Report.UnresolvedVariables);
        ResolvedVariableInfo tokenInfo = Assert.Single(failure.Report.ResolvedVariables);
        Assert.Equal("***", tokenInfo.ResolvedValuePreview);
    }

    [Theory]
    [InlineData("https://api.example.com/users?", "tag", "one", "https://api.example.com/users?tag=one")]
    [InlineData("https://api.example.com/users?a=1&", "b", "2", "https://api.example.com/users?a=1&b=2")]
    public void Resolve_ShouldHandleTrailingQuerySeparatorsWithoutDuplicates(
        string urlTemplate,
        string key,
        string value,
        string expectedUrl)
    {
        var definition = new RequestDefinition
        {
            Id = "req-qp",
            Name = "Query Separators",
            UrlTemplate = urlTemplate,
            QueryParams = [new KeyValueEntry(key, value)]
        };

        RequestResolutionResult result = _resolver.Resolve(definition, VariableScopeChain.Empty);

        RequestResolutionSuccess success = Assert.IsType<RequestResolutionSuccess>(result);
        Assert.Equal(expectedUrl, success.Request.Url.AbsoluteUri);
    }

    [Fact]
    public void Resolve_ShouldInterpolateRawTextFormAndMultipartBodies()
    {
        var scopes = VariableScopeChain.Empty
            .WithLayer(VariableLayer.Environment, new Dictionary<string, VariableValue>
            {
                ["ct"] = new("application/xml"),
                ["val"] = new("hello"),
                ["dir"] = new("/tmp/uploads"),
                ["ext"] = new("png")
            });

        var rawDef = new RequestDefinition
        {
            Id = "raw",
            Name = "Raw",
            Method = "POST",
            UrlTemplate = "https://api.example.com/raw",
            Body = new RawTextBody("<msg>{{val}}</msg>", "{{ct}}")
        };

        var formDef = new RequestDefinition
        {
            Id = "form",
            Name = "Form",
            Method = "POST",
            UrlTemplate = "https://api.example.com/form",
            Body = new FormUrlEncodedBody(
            [
                new KeyValueEntry("greeting", "{{val}}"),
                new KeyValueEntry("skip", "ignored", Enabled: false)
            ])
        };

        var multipartDef = new RequestDefinition
        {
            Id = "mp",
            Name = "Multipart",
            Method = "POST",
            UrlTemplate = "https://api.example.com/upload",
            Body = new MultipartFormDataBody(
            [
                new MultipartTextField("field_{{val}}", "{{val}}", Enabled: true, ContentType: "{{ct}}"),
                new MultipartFileField("file_{{val}}", "{{dir}}/avatar.{{ext}}", "pic.{{ext}}", Enabled: true, ContentType: "image/{{ext}}"),
                new MultipartTextField("disabled", "nope", Enabled: false)
            ])
        };

        RawTextBody rawBody = Assert.IsType<RawTextBody>(
            Assert.IsType<RequestResolutionSuccess>(_resolver.Resolve(rawDef, scopes)).Request.Body);
        Assert.Equal("<msg>hello</msg>", rawBody.Content);
        Assert.Equal("application/xml", rawBody.ContentType);

        FormUrlEncodedBody formBody = Assert.IsType<FormUrlEncodedBody>(
            Assert.IsType<RequestResolutionSuccess>(_resolver.Resolve(formDef, scopes)).Request.Body);
        KeyValueEntry formEntry = Assert.Single(formBody.Fields);
        Assert.Equal("greeting", formEntry.Key);
        Assert.Equal("hello", formEntry.Value);

        MultipartFormDataBody mpBody = Assert.IsType<MultipartFormDataBody>(
            Assert.IsType<RequestResolutionSuccess>(_resolver.Resolve(multipartDef, scopes)).Request.Body);
        Assert.Equal(2, mpBody.Fields.Count);

        MultipartTextField textField = Assert.IsType<MultipartTextField>(mpBody.Fields[0]);
        Assert.Equal("field_hello", textField.Name);
        Assert.Equal("hello", textField.Value);
        Assert.Equal("application/xml", textField.ContentType);

        MultipartFileField fileField = Assert.IsType<MultipartFileField>(mpBody.Fields[1]);
        Assert.Equal("file_hello", fileField.Name);
        Assert.Equal("/tmp/uploads/avatar.png", fileField.FilePath);
        Assert.Equal("pic.png", fileField.FileName);
        Assert.Equal("image/png", fileField.ContentType);
    }

    [Fact]
    public void Resolve_ShouldWorkWithCustomIVariableResolverImplementation()
    {
        var resolver = new RequestResolver(new UpperCaseStubVariableResolver());
        var definition = new RequestDefinition
        {
            Id = "req-stub",
            Name = "Stub",
            UrlTemplate = "https://api.example.com/{{path}}"
        };

        RequestResolutionResult result = resolver.Resolve(definition, VariableScopeChain.Empty);

        RequestResolutionSuccess success = Assert.IsType<RequestResolutionSuccess>(result);
        Assert.Equal("https://api.example.com/CUSTOM", success.Request.Url.AbsoluteUri);
    }

    private sealed class UpperCaseStubVariableResolver : IVariableResolver
    {
        public VariableResolutionResult Resolve(string template, VariableScopeChain scopes)
        {
            string value = template.Replace("{{path}}", "CUSTOM", StringComparison.Ordinal);
            return new VariableResolutionResult(value, VariableResolutionReport.Empty);
        }
    }
}
