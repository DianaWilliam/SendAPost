using Senda.Core.Domain;
using Senda.Persistence.Documents;
using Senda.Persistence.Serialization;

namespace Senda.Persistence.Tests;

public sealed class AuthPersistenceTests
{
    [Fact]
    public void LegacyDocumentsWithoutAuth_ShouldDeserializeCleanly()
    {
        var serializer = new DeterministicJsonSerializer();

        string legacyWorkspace = """{"schemaVersion":1,"id":"ws-1","name":"Legacy"}""";
        WorkspaceDocument? wsDoc = serializer.Deserialize<WorkspaceDocument>(legacyWorkspace);
        Assert.NotNull(wsDoc);
        WorkspaceConfig ws = DocumentMapper.ToDomain(wsDoc!, null);
        Assert.Null(ws.Auth);

        string legacyFolder = """{"schemaVersion":1,"id":"f-1","name":"Users"}""";
        FolderDocument? fDoc = serializer.Deserialize<FolderDocument>(legacyFolder);
        Assert.NotNull(fDoc);
        FolderDefinition folder = DocumentMapper.ToDomain(fDoc!, "collections/users");
        Assert.Null(folder.Auth);

        string legacyRequest = """{"schemaVersion":1,"id":"r-1","name":"Get","method":"GET","urlTemplate":"https://example.test"}""";
        RequestDocument? rDoc = serializer.Deserialize<RequestDocument>(legacyRequest);
        Assert.NotNull(rDoc);
        RequestDefinition req = DocumentMapper.ToDomain(rDoc!);
        Assert.Null(req.Auth);
    }

    [Fact]
    public void RequestWithNullOrInheritAuth_ShouldOmitAuthPropertyWhenSerialized()
    {
        var serializer = new DeterministicJsonSerializer();
        var req = new RequestDefinition
        {
            Id = "r-1",
            Name = "Get",
            UrlTemplate = "https://example.test",
            Auth = AuthDefinition.Inherit
        };

        RequestDocument doc = DocumentMapper.ToDocument(req);
        Assert.Null(doc.Auth);

        string json = serializer.Serialize(doc);
        Assert.DoesNotContain("\"auth\"", json, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void AuthRoundTrip_ShouldPreserveAllModes()
    {
        var serializer = new DeterministicJsonSerializer();
        AuthDefinition[] samples =
        [
            AuthDefinition.None,
            new AuthDefinition { Type = AuthType.Bearer, Token = "{{token}}", Prefix = "Token" },
            AuthDefinition.CreateBasic("alice", "{{pass}}"),
            new AuthDefinition { Type = AuthType.ApiKey, Key = "X-Key", Value = "{{key}}", Placement = ApiKeyPlacement.Query },
            new AuthDefinition
            {
                Type = AuthType.OAuth2ClientCredentials,
                TokenUrl = "https://auth.test/token",
                ClientId = "cid",
                ClientSecret = "{{secret}}",
                Scope = "read",
                Audience = "api",
                ClientAuthMode = OAuth2ClientAuthMode.BasicHeader
            }
        ];

        foreach (AuthDefinition auth in samples)
        {
            var req = new RequestDefinition
            {
                Id = "r-1",
                Name = "AuthTest",
                UrlTemplate = "https://example.test",
                Auth = auth
            };

            string json = serializer.Serialize(DocumentMapper.ToDocument(req));
            RequestDocument? loaded = serializer.Deserialize<RequestDocument>(json);
            Assert.NotNull(loaded);
            RequestDefinition roundTripped = DocumentMapper.ToDomain(loaded!);
            Assert.NotNull(roundTripped.Auth);
            Assert.Equal(auth.Type, roundTripped.Auth!.Type);
            Assert.Equal(auth.Token, roundTripped.Auth.Token);
            Assert.Equal(auth.Username, roundTripped.Auth.Username);
            Assert.Equal(auth.Password, roundTripped.Auth.Password);
            Assert.Equal(auth.Key, roundTripped.Auth.Key);
            Assert.Equal(auth.Value, roundTripped.Auth.Value);
            Assert.Equal(auth.Placement, roundTripped.Auth.Placement);
            Assert.Equal(auth.TokenUrl, roundTripped.Auth.TokenUrl);
            Assert.Equal(auth.ClientId, roundTripped.Auth.ClientId);
            Assert.Equal(auth.ClientSecret, roundTripped.Auth.ClientSecret);
            Assert.Equal(auth.Scope, roundTripped.Auth.Scope);
            Assert.Equal(auth.Audience, roundTripped.Auth.Audience);
            Assert.Equal(auth.ClientAuthMode, roundTripped.Auth.ClientAuthMode);
        }
    }
}
