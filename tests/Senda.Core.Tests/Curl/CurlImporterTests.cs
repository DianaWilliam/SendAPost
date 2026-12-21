using Senda.Core.Curl;
using Senda.Core.Domain;

namespace Senda.Core.Tests.Curl;

public sealed class CurlImporterTests
{
    private readonly CurlImporter _importer = new();

    [Fact]
    public void Import_ShouldParseSimpleGetAndExtractQueryParams()
    {
        CurlImportResult result = _importer.Import("curl 'https://api.example.com/v1/pokemon?limit=20&offset=40'");

        Assert.True(result.IsSuccess);
        Assert.NotNull(result.Request);
        Assert.Equal("GET", result.Request.Method);
        Assert.Equal("https://api.example.com/v1/pokemon", result.Request.UrlTemplate);
        Assert.Equal(2, result.Request.QueryParams.Count);
        Assert.Equal("limit", result.Request.QueryParams[0].Key);
        Assert.Equal("20", result.Request.QueryParams[0].Value);
        Assert.Equal("offset", result.Request.QueryParams[1].Key);
        Assert.Equal("40", result.Request.QueryParams[1].Value);
        Assert.IsType<NoneBody>(result.Request.Body);
    }

    [Fact]
    public void Import_ShouldParseMultilineBashPostJsonWithHeaders()
    {
        const string cmd = """
            curl -X POST 'https://api.example.com/users' \
              -H 'Content-Type: application/json' \
              -H 'Authorization: Bearer {{token}}' \
              --data-raw '{"name":"Ada","role":"admin"}'
            """;

        CurlImportResult result = _importer.Import(cmd);

        Assert.True(result.IsSuccess);
        Assert.NotNull(result.Request);
        Assert.Equal("POST", result.Request.Method);
        Assert.Equal("https://api.example.com/users", result.Request.UrlTemplate);
        Assert.Equal(2, result.Request.Headers.Count);
        Assert.Equal("Bearer {{token}}", result.Request.Headers[1].Value);

        JsonBody jsonBody = Assert.IsType<JsonBody>(result.Request.Body);
        Assert.Contains("\"name\": \"Ada\"", jsonBody.Content, StringComparison.Ordinal);
    }

    [Fact]
    public void Import_ShouldParsePowerShellAndCmdLineContinuations()
    {
        const string psCmd = "curl.exe -X PUT `\n  -H \"Accept: application/json\" `\n  \"https://api.example.com/items/1\"";
        CurlImportResult psResult = _importer.Import(psCmd);

        Assert.True(psResult.IsSuccess);
        Assert.Equal("PUT", psResult.Request!.Method);
        Assert.Equal("https://api.example.com/items/1", psResult.Request.UrlTemplate);
        Assert.Single(psResult.Request.Headers);

        const string cmdSyntax = "curl ^\n  -X DELETE ^\n  \"https://api.example.com/items/1\"";
        CurlImportResult cmdResult = _importer.Import(cmdSyntax);

        Assert.True(cmdResult.IsSuccess);
        Assert.Equal("DELETE", cmdResult.Request!.Method);
    }

    [Fact]
    public void Import_ShouldSupportBasicAuthGetDataMultipartAndTransportFlags()
    {
        const string basicCmd = "curl -u 'alice:secret' -k -L -G -d 'q=pikachu' https://pokeapi.co/api/v2/search";
        CurlImportResult basicRes = _importer.Import(basicCmd);

        Assert.True(basicRes.IsSuccess);
        RequestDefinition req = basicRes.Request!;
        Assert.Equal("GET", req.Method);
        Assert.Contains(req.Headers, h => h.Key == "Authorization" && h.Value.StartsWith("Basic ", StringComparison.Ordinal));
        Assert.Single(req.QueryParams);
        Assert.Equal("q", req.QueryParams[0].Key);
        Assert.Equal("pikachu", req.QueryParams[0].Value);
        Assert.NotNull(req.Transport);
        Assert.False(req.Transport.VerifySsl);
        Assert.True(req.Transport.FollowRedirects);

        const string multipartCmd = "curl -F 'title=hello' -F 'avatar=@./me.png;type=image/png' https://api.example.com/upload";
        CurlImportResult mpRes = _importer.Import(multipartCmd);

        Assert.True(mpRes.IsSuccess);
        MultipartFormDataBody mp = Assert.IsType<MultipartFormDataBody>(mpRes.Request!.Body);
        Assert.Equal(2, mp.Fields.Count);
        MultipartTextField textField = Assert.IsType<MultipartTextField>(mp.Fields[0]);
        Assert.Equal("title", textField.Name);
        Assert.Equal("hello", textField.Value);
        MultipartFileField fileField = Assert.IsType<MultipartFileField>(mp.Fields[1]);
        Assert.Equal("avatar", fileField.Name);
        Assert.Equal("./me.png", fileField.FilePath);
        Assert.Equal("image/png", fileField.ContentType);
    }

    [Fact]
    public void Import_ShouldParseDataUrlEncodeAsFormBodyAndInferPost()
    {
        CurlImportResult result = _importer.Import("curl --data-urlencode 'grant_type=client_credentials' --data-urlencode 'scope=read' https://auth.example.com/token");

        Assert.True(result.IsSuccess);
        Assert.Equal("POST", result.Request!.Method);
        FormUrlEncodedBody form = Assert.IsType<FormUrlEncodedBody>(result.Request.Body);
        Assert.Equal(2, form.Fields.Count);
        Assert.Equal("grant_type", form.Fields[0].Key);
        Assert.Equal("client_credentials", form.Fields[0].Value);
    }

    [Fact]
    public void Import_ShouldReturnFailureForEmptyOrMissingUrl()
    {
        Assert.False(_importer.Import("   ").IsSuccess);
        Assert.False(_importer.Import("curl -X GET").IsSuccess);
    }

    [Fact]
    public void Import_ShouldPreserveTemplateVariablesInUrl()
    {
        CurlImportResult result = _importer.Import("curl '{{baseUrl}}/pokemon/{{id}}?lang={{lang}}'");

        Assert.True(result.IsSuccess);
        Assert.Equal("{{baseUrl}}/pokemon/{{id}}", result.Request!.UrlTemplate);
        Assert.Single(result.Request.QueryParams);
        Assert.Equal("{{lang}}", result.Request.QueryParams[0].Value);
    }
}
