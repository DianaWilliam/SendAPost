using Senda.Desktop.Bridge;
using Senda.Desktop.Host;

namespace Senda.Desktop.Tests;

public sealed class DesktopHostOptionsTests
{
    [Fact]
    public void FromEnvironmentAndArgs_DefaultsToAppSchemeAndRelativeWwwRoot()
    {
        using var tempDir = new TempDirectory();

        DesktopHostOptions options = DesktopHostOptions.FromEnvironmentAndArgs(
            [],
            baseDirectory: tempDir.FullPath,
            getEnvironmentVariable: _ => null);

        Assert.Null(options.DevServerUrl);
        Assert.Equal(StaticAssetSchemeHandler.DefaultStartUri, options.StartUri);
        Assert.Equal(Path.GetFullPath(Path.Combine(tempDir.FullPath, "wwwroot")), options.WwwRootPath);
        Assert.Null(options.GlobalConfigDirectory);
    }

    [Fact]
    public void FromEnvironmentAndArgs_PrefersCliDevUrlOverEnvironmentVariable()
    {
        using var tempDir = new TempDirectory();
        var env = new Dictionary<string, string?>
        {
            [DesktopHostOptions.DevUrlEnvironmentVariable] = "http://localhost:4173"
        };

        DesktopHostOptions options = DesktopHostOptions.FromEnvironmentAndArgs(
            ["--dev-url=http://localhost:5173"],
            baseDirectory: tempDir.FullPath,
            getEnvironmentVariable: key => env.GetValueOrDefault(key));

        Assert.Equal("http://localhost:5173", options.DevServerUrl);
        Assert.Equal(new Uri("http://localhost:5173"), options.StartUri);
    }

    [Theory]
    [InlineData("not-a-uri")]
    [InlineData("ftp://localhost:5173")]
    [InlineData("file:///C:/index.html")]
    [InlineData("https://example.com")]
    [InlineData("http://192.168.1.10:5173")]
    public void FromEnvironmentAndArgs_ThrowsArgumentException_ForInvalidDevUrl(string badUrl)
    {
        Assert.Throws<ArgumentException>(() =>
            DesktopHostOptions.FromEnvironmentAndArgs(
                [$"--dev-url={badUrl}"],
                getEnvironmentVariable: _ => null));
    }

    [Theory]
    [InlineData("http://localhost:5173")]
    [InlineData("http://127.0.0.1:5173")]
    public void FromEnvironmentAndArgs_AcceptsLoopbackDevUrl(string devUrl)
    {
        DesktopHostOptions options = DesktopHostOptions.FromEnvironmentAndArgs(
            [$"--dev-url={devUrl}"],
            getEnvironmentVariable: _ => null);

        Assert.Equal(devUrl, options.DevServerUrl);
        Assert.Equal(new Uri(devUrl), options.StartUri);
    }

    [Theory]
    [InlineData("1", true)]
    [InlineData("true", true)]
    [InlineData("0", false)]
    [InlineData("false", false)]
    public void FromEnvironmentAndArgs_RespectsDevToolsEnvironmentFlag(string rawFlag, bool expected)
    {
        var env = new Dictionary<string, string?>
        {
            [DesktopHostOptions.DevToolsEnvironmentVariable] = rawFlag
        };

        DesktopHostOptions options = DesktopHostOptions.FromEnvironmentAndArgs(
            [],
            getEnvironmentVariable: key => env.GetValueOrDefault(key));

        Assert.Equal(expected, options.EnableDevTools);
    }
}
