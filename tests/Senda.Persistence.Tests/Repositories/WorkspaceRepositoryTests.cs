using Senda.Core.Domain;
using Senda.Core.Variables;
using Senda.Persistence.Documents;
using Senda.Persistence.FileSystem;
using Senda.Persistence.Repositories;

namespace Senda.Persistence.Tests.Repositories;

public sealed class WorkspaceRepositoryTests
{
    [Fact]
    public async Task InitializeAsync_ShouldCreateCanonicalLayoutAndIdempotentGitIgnore()
    {
        using var temp = new TempDirectory();
        await File.WriteAllTextAsync(Path.Combine(temp.FullPath, ".gitignore"), "node_modules/\n");

        var repository = new WorkspaceRepository();
        WorkspaceSnapshot snapshot = await repository.InitializeAsync(temp.FullPath, "Senda API");

        Assert.Equal("Senda API", snapshot.Config.Name);
        Assert.True(Directory.Exists(Path.Combine(temp.FullPath, SchemaConstants.EnvironmentsDirectoryName)));
        Assert.True(Directory.Exists(Path.Combine(temp.FullPath, SchemaConstants.CollectionsDirectoryName)));
        Assert.True(File.Exists(Path.Combine(temp.FullPath, SchemaConstants.WorkspaceFileName)));

        string gitIgnore = await File.ReadAllTextAsync(Path.Combine(temp.FullPath, ".gitignore"));
        Assert.Equal("node_modules/\n.senda.local/\n", gitIgnore);
    }

    [Fact]
    public async Task SaveAndLoad_ShouldRoundTripAllRequestBodiesAndTransportProfile()
    {
        using var temp = new TempDirectory();
        var repository = new WorkspaceRepository();
        await repository.InitializeAsync(temp.FullPath, "RoundTrip");

        RequestDefinition[] requests =
        [
            new RequestDefinition
            {
                Id = "req-none",
                Name = "Ping",
                Method = "GET",
                UrlTemplate = "{{baseUrl}}/ping",
                Body = HttpRequestBody.None
            },
            new RequestDefinition
            {
                Id = "req-raw",
                Name = "Raw Text",
                Method = "POST",
                UrlTemplate = "{{baseUrl}}/raw",
                Body = new RawTextBody("hello", "text/plain")
            },
            new RequestDefinition
            {
                Id = "req-json",
                Name = "Create User",
                Method = "POST",
                UrlTemplate = "{{baseUrl}}/users",
                QueryParams = [new KeyValueEntry("expand", "roles", Enabled: false, Description: "Optional")],
                Headers = [new KeyValueEntry("Authorization", "Bearer {{token}}")],
                Body = new JsonBody("{\"name\":\"Alice\"}"),
                Transport = new TransportProfile
                {
                    VerifySsl = false,
                    FollowRedirects = false,
                    MaxRedirects = 3,
                    Timeout = TimeSpan.FromSeconds(12),
                    ProxyUri = new Uri("http://127.0.0.1:8888"),
                    UseCookies = true
                }
            },
            new RequestDefinition
            {
                Id = "req-form",
                Name = "Login Form",
                Method = "POST",
                UrlTemplate = "{{baseUrl}}/login",
                Body = new FormUrlEncodedBody([new KeyValueEntry("grant_type", "password")])
            },
            new RequestDefinition
            {
                Id = "req-multipart",
                Name = "Upload Avatar",
                Method = "POST",
                UrlTemplate = "{{baseUrl}}/avatar",
                Body = new MultipartFormDataBody(
                [
                    new MultipartTextField("title", "avatar"),
                    new MultipartFileField("file", @"assets\avatar.png", "avatar.png", Enabled: true, ContentType: "image/png")
                ])
            }
        ];

        foreach (RequestDefinition req in requests)
        {
            await repository.SaveRequestAsync(temp.FullPath, req, folderRelativePath: "auth");
        }

        WorkspaceLoadResult loaded = await repository.LoadAsync(temp.FullPath);

        Assert.True(loaded.IsSuccess);
        Assert.False(loaded.HasWarnings);
        Assert.NotNull(loaded.Snapshot);
        Assert.Equal(5, loaded.Snapshot.Requests.Count);

        RequestDefinition jsonReq = loaded.Snapshot.Requests.Single(r => r.Value.Id == "req-json").Value;
        Assert.Equal("{\"name\":\"Alice\"}", Assert.IsType<JsonBody>(jsonReq.Body).Content);
        Assert.NotNull(jsonReq.Transport);
        Assert.False(jsonReq.Transport.VerifySsl);
        Assert.False(jsonReq.Transport.FollowRedirects);
        Assert.Equal(3, jsonReq.Transport.MaxRedirects);
        Assert.Equal(TimeSpan.FromSeconds(12), jsonReq.Transport.Timeout);
        Assert.Equal(new Uri("http://127.0.0.1:8888"), jsonReq.Transport.ProxyUri);
        Assert.True(jsonReq.Transport.UseCookies);

        RequestDefinition multipartReq = loaded.Snapshot.Requests.Single(r => r.Value.Id == "req-multipart").Value;
        MultipartFormDataBody multipartBody = Assert.IsType<MultipartFormDataBody>(multipartReq.Body);
        MultipartFileField filePart = Assert.IsType<MultipartFileField>(multipartBody.Fields[1]);
        Assert.Equal("assets/avatar.png", filePart.FilePath);
    }

    [Fact]
    public async Task SaveAndLoad_ShouldIsolateSecretsFromGitTrackedFilesAndHydrateScopeChain()
    {
        using var temp = new TempDirectory();
        var repository = new WorkspaceRepository();
        WorkspaceSnapshot init = await repository.InitializeAsync(temp.FullPath, "Secrets WS");

        WorkspaceConfig updatedConfig = init.Config with
        {
            Variables =
            [
                new VariableDefinition("baseUrl", "https://api.senda.dev"),
                new VariableDefinition("wsSecret", "ws-top-secret-value", IsSecret: true)
            ]
        };
        await repository.SaveWorkspaceConfigAsync(temp.FullPath, updatedConfig);

        var env = new EnvironmentDefinition
        {
            Id = "env-prod",
            Name = "Production",
            Variables =
            [
                new VariableDefinition("zetaPublic", "public-value"),
                new VariableDefinition("zKey", "secret-z", IsSecret: true),
                new VariableDefinition("aKey", "secret-a", IsSecret: true),
                new VariableDefinition("disabledSecret", "ignored", IsSecret: true, Enabled: false)
            ]
        };
        string envRelativePath = await repository.SaveEnvironmentAsync(temp.FullPath, env);

        string rawWorkspaceJson = await File.ReadAllTextAsync(Path.Combine(temp.FullPath, SchemaConstants.WorkspaceFileName));
        string rawEnvJson = await File.ReadAllTextAsync(Path.Combine(temp.FullPath, envRelativePath));
        string rawSecretsJson = await File.ReadAllTextAsync(
            Path.Combine(temp.FullPath, SchemaConstants.LocalDirectoryName, SchemaConstants.SecretsFileName));

        Assert.DoesNotContain("ws-top-secret-value", rawWorkspaceJson, StringComparison.Ordinal);
        Assert.DoesNotContain("secret-a", rawEnvJson, StringComparison.Ordinal);
        Assert.DoesNotContain("secret-z", rawEnvJson, StringComparison.Ordinal);
        if (OperatingSystem.IsWindows())
        {
            Assert.Contains(PlatformSecretProtector.DpapiV1Prefix, rawSecretsJson, StringComparison.Ordinal);
            Assert.DoesNotContain("ws-top-secret-value", rawSecretsJson, StringComparison.Ordinal);
            Assert.DoesNotContain("secret-a", rawSecretsJson, StringComparison.Ordinal);
        }
        else
        {
            Assert.Contains("ws-top-secret-value", rawSecretsJson, StringComparison.Ordinal);
            Assert.Contains("secret-a", rawSecretsJson, StringComparison.Ordinal);
        }

        int aIndex = rawSecretsJson.IndexOf("\"aKey\"", StringComparison.Ordinal);
        int zIndex = rawSecretsJson.IndexOf("\"zKey\"", StringComparison.Ordinal);
        Assert.True(aIndex >= 0 && zIndex > aIndex);

        WorkspaceLoadResult loaded = await repository.LoadAsync(temp.FullPath);
        Assert.NotNull(loaded.Snapshot);

        WorkspaceConfig loadedConfig = loaded.Snapshot.Config;
        Assert.Equal("ws-top-secret-value", loadedConfig.Variables.Single(v => v.Key == "wsSecret").Value);

        EnvironmentDefinition loadedEnv = Assert.Single(loaded.Snapshot.Environments).Value;
        Assert.Equal("secret-a", loadedEnv.Variables.Single(v => v.Key == "aKey").Value);

        VariableScopeChain chain = VariableScopeChain.Empty
            .WithLayer(VariableLayer.Workspace, loadedConfig.Variables)
            .WithLayer(VariableLayer.Environment, loadedEnv.Variables);

        Assert.True(chain.TryResolve("aKey", out ResolvedScopeEntry? resolvedSecret));
        Assert.NotNull(resolvedSecret);
        Assert.True(resolvedSecret.IsSecret);
        Assert.Equal("secret-a", resolvedSecret.Value);
        Assert.False(chain.TryResolve("disabledSecret", out _));
    }

    [Fact]
    public async Task LoadAsync_ShouldIsolateCorruptFutureSchemaAndDuplicateIdDiagnostics()
    {
        using var temp = new TempDirectory();
        var repository = new WorkspaceRepository();
        await repository.InitializeAsync(temp.FullPath, "Resilient WS");

        await repository.SaveRequestAsync(
            temp.FullPath,
            new RequestDefinition { Id = "req-1", Name = "Valid One", UrlTemplate = "https://a.test" });

        await repository.SaveRequestAsync(
            temp.FullPath,
            new RequestDefinition { Id = "req-1", Name = "Duplicate Id", UrlTemplate = "https://dup.test" });

        string brokenPath = Path.Combine(temp.FullPath, SchemaConstants.CollectionsDirectoryName, "broken.request.json");
        await File.WriteAllTextAsync(brokenPath, "{ invalid json");

        string futurePath = Path.Combine(temp.FullPath, SchemaConstants.CollectionsDirectoryName, "future.request.json");
        await File.WriteAllTextAsync(
            futurePath,
            """
            {
              "schemaVersion": 999,
              "id": "req-future",
              "name": "Future",
              "urlTemplate": "https://future.test"
            }
            """);

        WorkspaceLoadResult result = await repository.LoadAsync(temp.FullPath);

        Assert.True(result.IsSuccess);
        Assert.NotNull(result.Snapshot);
        PersistedItem<RequestDefinition> valid = Assert.Single(result.Snapshot.Requests);
        Assert.Equal("req-1", valid.Value.Id);
        Assert.Equal("Duplicate Id", valid.Value.Name);

        Assert.Contains(result.Diagnostics, d => d.Kind == PersistenceDiagnosticKind.InvalidJson);
        Assert.Contains(result.Diagnostics, d => d.Kind == PersistenceDiagnosticKind.UnsupportedSchemaVersion);
        Assert.Contains(result.Diagnostics, d => d.Kind == PersistenceDiagnosticKind.DuplicateId);
    }

    [Fact]
    public async Task SaveRequest_ShouldKeepExistingPathOnNameChangeAndSupportExplicitMoveAndFolderOrder()
    {
        using var temp = new TempDirectory();
        var repository = new WorkspaceRepository();
        await repository.InitializeAsync(temp.FullPath, "Move & Order");

        var original = new RequestDefinition
        {
            Id = "req-1",
            Name = "Initial Name",
            UrlTemplate = "https://api.test/v1"
        };

        string path1 = await repository.SaveRequestAsync(temp.FullPath, original, folderRelativePath: "users");
        string path2 = await repository.SaveRequestAsync(
            temp.FullPath,
            original with { Name = "Updated Title" },
            existingRelativePath: path1);

        Assert.Equal(path1, path2);

        string movedPath = await repository.MoveOrRenameRequestAsync(
            temp.FullPath,
            path2,
            targetFolderRelativePath: "admin/users",
            newFileBaseName: "Admin List Users");

        Assert.Equal("collections/admin/users/admin-list-users.request.json", movedPath);
        Assert.False(File.Exists(Path.Combine(temp.FullPath, path2)));
        Assert.True(File.Exists(Path.Combine(temp.FullPath, movedPath)));

        var folder = new FolderDefinition
        {
            Id = "folder-admin",
            Name = "Admin Users",
            RelativePath = "admin/users",
            ItemOrder = ["req-1"]
        };
        string folderPath = await repository.SaveFolderAsync(temp.FullPath, folder);
        Assert.Equal("collections/admin/users/_folder.json", folderPath);

        WorkspaceLoadResult loaded = await repository.LoadAsync(temp.FullPath);
        Assert.NotNull(loaded.Snapshot);
        PersistedItem<FolderDefinition> loadedFolder = Assert.Single(loaded.Snapshot.Folders);
        Assert.Equal("admin/users", loadedFolder.Value.RelativePath);
        Assert.Equal(["req-1"], loadedFolder.Value.ItemOrder);
    }

    [Fact]
    public async Task InitializeAsync_WhenWorkspaceAlreadyExists_ShouldThrowAndPreserveExistingConfig()
    {
        using var temp = new TempDirectory();
        using var repository = new WorkspaceRepository();
        WorkspaceSnapshot initial = await repository.InitializeAsync(temp.FullPath, "Original WS");

        await repository.SaveWorkspaceConfigAsync(
            temp.FullPath,
            initial.Config with
            {
                Variables = [new VariableDefinition("baseUrl", "https://original.test")]
            });

        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            repository.InitializeAsync(temp.FullPath, "Overwrite Attempt"));

        WorkspaceLoadResult loaded = await repository.LoadAsync(temp.FullPath);
        Assert.True(loaded.IsSuccess);
        Assert.NotNull(loaded.Snapshot);
        Assert.Equal("Original WS", loaded.Snapshot.Config.Name);
        Assert.Equal("https://original.test", loaded.Snapshot.Config.Variables.Single(v => v.Key == "baseUrl").Value);
    }

    [Fact]
    public async Task MoveOrRenameRequestAsync_WhenNewNameMatchesSameSlugInSameFolder_ShouldKeepSamePath()
    {
        using var temp = new TempDirectory();
        using var repository = new WorkspaceRepository();
        await repository.InitializeAsync(temp.FullPath, "Same Slug");

        var request = new RequestDefinition
        {
            Id = "req-1",
            Name = "Get Users",
            UrlTemplate = "https://api.test/users"
        };

        string savedPath = await repository.SaveRequestAsync(temp.FullPath, request, folderRelativePath: "users");
        string renamedPath = await repository.MoveOrRenameRequestAsync(
            temp.FullPath,
            savedPath,
            targetFolderRelativePath: "users",
            newFileBaseName: "Get Users!");

        Assert.Equal(savedPath, renamedPath);
        Assert.True(File.Exists(Path.Combine(temp.FullPath, savedPath)));
        Assert.False(File.Exists(Path.Combine(temp.FullPath, "collections", "users", "get-users-2.request.json")));
    }

    [Fact]
    public async Task DeleteEnvironmentAsync_WhenEnvironmentIdOmitted_ShouldDeleteFileAndRemoveScopedSecrets()
    {
        using var temp = new TempDirectory();
        using var repository = new WorkspaceRepository();
        using var secretStore = new SecretStore();
        await repository.InitializeAsync(temp.FullPath, "Delete Env");

        var env = new EnvironmentDefinition
        {
            Id = "env-staging",
            Name = "Staging",
            Variables =
            [
                new VariableDefinition("apiKey", "staging-secret", IsSecret: true)
            ]
        };

        string envRelativePath = await repository.SaveEnvironmentAsync(temp.FullPath, env);

        await repository.DeleteEnvironmentAsync(temp.FullPath, envRelativePath);

        Assert.False(File.Exists(Path.Combine(temp.FullPath, envRelativePath)));
        WorkspaceSecrets secrets = await secretStore.LoadWorkspaceSecretsAsync(temp.FullPath);
        Assert.False(secrets.EnvironmentVariables.ContainsKey("env-staging"));
    }

    [Fact]
    public async Task SaveRequestAsync_WithExistingPathOutsideCollections_ShouldThrowArgumentException()
    {
        using var temp = new TempDirectory();
        using var repository = new WorkspaceRepository();
        await repository.InitializeAsync(temp.FullPath, "Scope Boundary");

        var request = new RequestDefinition
        {
            Id = "req-1",
            Name = "Sample",
            UrlTemplate = "https://api.test"
        };

        await Assert.ThrowsAsync<ArgumentException>(() =>
            repository.SaveRequestAsync(temp.FullPath, request, existingRelativePath: SchemaConstants.WorkspaceFileName));
    }

    [Fact]
    public async Task LoadAsync_WhenSecretsFileIsCorruptOrFutureSchema_ShouldLoadWithCorrespondingDiagnostics()
    {
        using var temp = new TempDirectory();
        using var repository = new WorkspaceRepository();
        await repository.InitializeAsync(temp.FullPath, "Secrets Diagnostics");

        string localDir = Path.Combine(temp.FullPath, SchemaConstants.LocalDirectoryName);
        Directory.CreateDirectory(localDir);
        string secretsPath = Path.Combine(localDir, SchemaConstants.SecretsFileName);

        await File.WriteAllTextAsync(secretsPath, "{ invalid json");
        WorkspaceLoadResult corruptResult = await repository.LoadAsync(temp.FullPath);

        Assert.True(corruptResult.IsSuccess);
        Assert.Contains(
            corruptResult.Diagnostics,
            d => d.RelativePath == ".senda.local/secrets.json" && d.Kind == PersistenceDiagnosticKind.InvalidJson);

        await File.WriteAllTextAsync(secretsPath, "{\"schemaVersion\":999,\"workspace\":{}}");
        WorkspaceLoadResult futureResult = await repository.LoadAsync(temp.FullPath);

        Assert.True(futureResult.IsSuccess);
        Assert.Contains(
            futureResult.Diagnostics,
            d => d.RelativePath == ".senda.local/secrets.json" &&
                 d.Kind == PersistenceDiagnosticKind.UnsupportedSchemaVersion);
    }

    [Fact]
    public void ExtractSecrets_WithDuplicateKeys_ShouldPreferEnabledSecretOverDisabled()
    {
        VariableDefinition[] variables =
        [
            new("token", "disabled-first", IsSecret: true, Enabled: false),
            new("token", "enabled-second", IsSecret: true, Enabled: true),
            new("token", "disabled-third", IsSecret: true, Enabled: false),
            new("onlyDisabled", "disabled-only", IsSecret: true, Enabled: false)
        ];

        SortedDictionary<string, string> secrets = DocumentMapper.ExtractSecrets(variables);

        Assert.Equal("enabled-second", secrets["token"]);
        Assert.Equal("disabled-only", secrets["onlyDisabled"]);
    }
}
