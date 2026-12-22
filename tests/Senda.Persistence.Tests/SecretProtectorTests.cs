using Senda.Persistence.Documents;
using Senda.Persistence.FileSystem;
using Senda.Persistence.Repositories;
using Senda.Persistence.Serialization;
using Xunit;

namespace Senda.Persistence.Tests;

public sealed class SecretProtectorTests
{
    [Fact]
    public void PlatformSecretProtector_RoundTrip_PreservesPlaintext()
    {
        var protector = new PlatformSecretProtector();
        const string secret = "sk-live-super-secret-value-12345";

        string protectedValue = protector.Protect(secret);

        if (OperatingSystem.IsWindows())
        {
            Assert.True(protector.IsProtected(protectedValue));
            Assert.StartsWith(PlatformSecretProtector.DpapiV1Prefix, protectedValue, StringComparison.Ordinal);
            Assert.NotEqual(secret, protectedValue);
        }
        else
        {
            Assert.False(protector.IsProtected(protectedValue));
            Assert.Equal(secret, protectedValue);
        }

        string unprotected = protector.Unprotect(protectedValue);
        Assert.Equal(secret, unprotected);
    }

    [Fact]
    public void PlatformSecretProtector_Unprotect_LegacyPlaintext_ReturnsAsIs()
    {
        var protector = new PlatformSecretProtector();
        const string legacyValue = "legacy-plain-token";

        Assert.False(protector.IsProtected(legacyValue));
        Assert.Equal(legacyValue, protector.Unprotect(legacyValue));
    }

    [Fact]
    public void PlatformSecretProtector_Unprotect_UnsupportedPrefix_ThrowsSecretUnprotectException()
    {
        var protector = new PlatformSecretProtector();

        Assert.Throws<SecretUnprotectException>(() => protector.Unprotect("enc:unknown:v1:abc"));
    }

    [Fact]
    public void PlatformSecretProtector_Unprotect_CorruptedDpapiPayload_ThrowsSecretUnprotectException()
    {
        var protector = new PlatformSecretProtector();

        Assert.Throws<SecretUnprotectException>(() => protector.Unprotect("enc:dpapi:v1:!!!not-base64!!!"));
    }

    [Fact]
    public async Task SecretStore_RoundTrip_WithCustomProtector_ProtectsOnDiskAndUnprotectsOnLoad()
    {
        using var temp = new TempDirectory();
        var protector = new FakePrefixSecretProtector();
        using var store = new SecretStore(secretProtector: protector);

        var secrets = new WorkspaceSecrets(
            new Dictionary<string, string> { ["API_KEY"] = "my-secret" },
            new Dictionary<string, IReadOnlyDictionary<string, string>>
            {
                ["env-dev"] = new Dictionary<string, string> { ["TOKEN"] = "dev-token" }
            });

        await store.SaveWorkspaceSecretsAsync(temp.FullPath, secrets);

        string secretsPath = Path.Combine(
            temp.FullPath,
            SchemaConstants.LocalDirectoryName,
            SchemaConstants.SecretsFileName);
        string rawJson = await File.ReadAllTextAsync(secretsPath);

        Assert.Contains("enc:fake:my-secret", rawJson, StringComparison.Ordinal);
        Assert.Contains("enc:fake:dev-token", rawJson, StringComparison.Ordinal);
        Assert.DoesNotContain("\"my-secret\"", rawJson, StringComparison.Ordinal);
        Assert.DoesNotContain("\"dev-token\"", rawJson, StringComparison.Ordinal);

        WorkspaceSecrets loaded = await store.LoadWorkspaceSecretsAsync(temp.FullPath);
        Assert.Equal("my-secret", loaded.WorkspaceVariables["API_KEY"]);
        Assert.Equal("dev-token", loaded.EnvironmentVariables["env-dev"]["TOKEN"]);
    }

    [Fact]
    public async Task SecretStore_ReadsLegacyPlaintextFile_AndRewritesProtected()
    {
        using var temp = new TempDirectory();
        string localDir = Path.Combine(temp.FullPath, SchemaConstants.LocalDirectoryName);
        Directory.CreateDirectory(localDir);
        string secretsPath = Path.Combine(localDir, SchemaConstants.SecretsFileName);

        var serializer = new DeterministicJsonSerializer();
        var legacyDoc = new WorkspaceSecretsDocument
        {
            SchemaVersion = SchemaConstants.CurrentSchemaVersion,
            Workspace = new Dictionary<string, string> { ["LEGACY_KEY"] = "plain-value" },
            Environments = new Dictionary<string, IReadOnlyDictionary<string, string>>()
        };
        await File.WriteAllTextAsync(secretsPath, serializer.Serialize(legacyDoc));

        var protector = new FakePrefixSecretProtector();
        using var store = new SecretStore(serializer: serializer, secretProtector: protector);

        WorkspaceSecrets loaded = await store.LoadWorkspaceSecretsAsync(temp.FullPath);
        Assert.Equal("plain-value", loaded.WorkspaceVariables["LEGACY_KEY"]);

        await store.SaveWorkspaceSecretsAsync(temp.FullPath, loaded);
        string rewrittenJson = await File.ReadAllTextAsync(secretsPath);
        Assert.Contains("enc:fake:plain-value", rewrittenJson, StringComparison.Ordinal);
    }

    [Fact]
    public async Task SecretStore_DefaultProtector_HandlesLegacyPlaintext_AndResavesSafely()
    {
        using var temp = new TempDirectory();
        string localDir = Path.Combine(temp.FullPath, SchemaConstants.LocalDirectoryName);
        Directory.CreateDirectory(localDir);
        string secretsPath = Path.Combine(localDir, SchemaConstants.SecretsFileName);

        var serializer = new DeterministicJsonSerializer();
        var legacyDoc = new WorkspaceSecretsDocument
        {
            SchemaVersion = SchemaConstants.CurrentSchemaVersion,
            Workspace = new Dictionary<string, string> { ["TOKEN"] = "legacy-secret-123" },
            Environments = new Dictionary<string, IReadOnlyDictionary<string, string>>()
        };
        await File.WriteAllTextAsync(secretsPath, serializer.Serialize(legacyDoc));

        using var store = new SecretStore(serializer: serializer);
        WorkspaceSecrets loaded = await store.LoadWorkspaceSecretsAsync(temp.FullPath);
        Assert.Equal("legacy-secret-123", loaded.WorkspaceVariables["TOKEN"]);

        await store.SaveWorkspaceSecretsAsync(temp.FullPath, loaded);
        string rewrittenJson = await File.ReadAllTextAsync(secretsPath);

        if (OperatingSystem.IsWindows())
        {
            Assert.Contains(PlatformSecretProtector.DpapiV1Prefix, rewrittenJson, StringComparison.Ordinal);
            Assert.DoesNotContain("legacy-secret-123", rewrittenJson, StringComparison.Ordinal);
        }
        else
        {
            Assert.Contains("legacy-secret-123", rewrittenJson, StringComparison.Ordinal);
        }

        WorkspaceSecrets reloaded = await store.LoadWorkspaceSecretsAsync(temp.FullPath);
        Assert.Equal("legacy-secret-123", reloaded.WorkspaceVariables["TOKEN"]);
    }

    private sealed class FakePrefixSecretProtector : ISecretProtector
    {
        private const string Prefix = "enc:fake:";

        public bool IsProtected(string storedValue) =>
            !string.IsNullOrEmpty(storedValue) && storedValue.StartsWith("enc:", StringComparison.Ordinal);

        public string Protect(string plaintext) => Prefix + plaintext;

        public string Unprotect(string storedValue)
        {
            if (!IsProtected(storedValue))
            {
                return storedValue;
            }

            if (storedValue.StartsWith(Prefix, StringComparison.Ordinal))
            {
                return storedValue[Prefix.Length..];
            }

            throw new SecretUnprotectException("Unsupported fake prefix.");
        }
    }
}
