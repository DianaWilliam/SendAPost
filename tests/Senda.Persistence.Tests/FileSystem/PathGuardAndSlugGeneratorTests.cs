using Senda.Persistence.FileSystem;

namespace Senda.Persistence.Tests.FileSystem;

public sealed class PathGuardAndSlugGeneratorTests
{
    [Theory]
    [InlineData("../outside.json")]
    [InlineData("collections/../../outside.json")]
    [InlineData("./workspace.senda.json")]
    [InlineData("/etc/passwd")]
    [InlineData("\\windows\\system32")]
    public void ResolveSafePath_ShouldRejectTraversalAndRootedPaths(string unsafeRelativePath)
    {
        using var temp = new TempDirectory();

        Assert.Throws<UnauthorizedAccessException>(() =>
            PathGuard.ResolveSafePath(temp.FullPath, unsafeRelativePath));
    }

    [Fact]
    public void NormalizeRelativePath_ShouldConvertToPosixSeparators()
    {
        string normalized = PathGuard.NormalizeRelativePath(@"collections\users\list.request.json");

        Assert.Equal("collections/users/list.request.json", normalized);
    }

    [Theory]
    [InlineData("GET /users/:id?active=true", "get-users-id-active-true")]
    [InlineData("Criar Usuário Ação", "criar-usuario-acao")]
    [InlineData("CON", "con-item")]
    [InlineData("LPT1", "lpt1-item")]
    [InlineData("???", "item")]
    public void GenerateSlug_ShouldSanitizeAccentsInvalidCharsAndWindowsReservedNames(
        string input,
        string expected)
    {
        string slug = SlugGenerator.GenerateSlug(input);

        Assert.Equal(expected, slug);
    }

    [Fact]
    public void ResolveUniqueFileName_ShouldAppendNumericSuffixOnCollision()
    {
        using var temp = new TempDirectory();

        File.WriteAllText(Path.Combine(temp.FullPath, "get-users.request.json"), "{}");
        File.WriteAllText(Path.Combine(temp.FullPath, "get-users-2.request.json"), "{}");

        string candidate = SlugGenerator.ResolveUniqueFileName(
            temp.FullPath,
            "Get Users",
            ".request.json");

        Assert.Equal("get-users-3.request.json", candidate);
    }
}
