using Senda.Core.Variables;

namespace Senda.Core.Tests.Variables;

public sealed class PathParamParserTests
{
    [Fact]
    public void ExtractNames_IgnoresSchemePortQueryAndFragment()
    {
        IReadOnlyList<string> names = PathParamParser.ExtractNames(
            "https://localhost:8080/api/:version/pokemon/:id/detail/:id?filter=:ignored#:frag");

        Assert.Equal(["version", "id"], names);
    }

    [Fact]
    public void ExtractNames_SupportsLeadingTemplateBaseUrl()
    {
        IReadOnlyList<string> names = PathParamParser.ExtractNames("{{baseUrl}}/pokemon/:id");

        Assert.Equal(["id"], names);
    }

    [Fact]
    public void ExtractNames_ReturnsEmpty_WhenOnlyPortPresent()
    {
        IReadOnlyList<string> names = PathParamParser.ExtractNames("http://localhost:5000");

        Assert.Empty(names);
    }

    [Fact]
    public void Substitute_ReplacesAndUrlEncodesPathParams_AndReportsMissing()
    {
        var values = new Dictionary<string, string>(StringComparer.Ordinal)
        {
            ["name"] = "mr mime/galar"
        };

        string result = PathParamParser.Substitute(
            "https://api.example.com/pokemon/:name/forms/:formId?q=:ignored",
            values,
            out IReadOnlyList<string> missing);

        Assert.Equal("https://api.example.com/pokemon/mr%20mime%2Fgalar/forms/:formId?q=:ignored", result);
        Assert.Equal(["formId"], missing);
    }
}
