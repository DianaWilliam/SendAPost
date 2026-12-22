using Senda.Core.Domain;
using Senda.Core.Import;

namespace Senda.Core.Tests.Import;

public sealed class PostmanCollectionImporterTests
{
    [Fact]
    public void Import_PostmanV21Collection_ShouldParseFoldersRequestsAuthBodyAndVariables()
    {
        const string json = """
        {
          "info": {
            "name": "Sample API",
            "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"
          },
          "variable": [
            { "key": "baseUrl", "value": "https://api.example.test" },
            { "key": "apiToken", "value": "secret-val", "type": "secret" }
          ],
          "item": [
            {
              "name": "Users",
              "auth": {
                "type": "bearer",
                "bearer": [{ "key": "token", "value": "{{apiToken}}" }]
              },
              "item": [
                {
                  "name": "Create User",
                  "request": {
                    "method": "POST",
                    "header": [{ "key": "Content-Type", "value": "application/json" }],
                    "url": {
                      "raw": "{{baseUrl}}/users/:id?dryRun=true",
                      "query": [{ "key": "dryRun", "value": "true" }],
                      "variable": [{ "key": "id", "value": "42" }]
                    },
                    "body": {
                      "mode": "raw",
                      "raw": "{\"name\":\"Alice\"}",
                      "options": { "raw": { "language": "json" } }
                    }
                  }
                }
              ]
            }
          ]
        }
        """;

        ImportPreviewResult result = CollectionImportDetector.Import(json, ImportFormat.Auto);
        Assert.True(result.IsSuccess);
        Assert.Equal(ImportFormat.PostmanV21, result.DetectedFormat);
        Assert.Equal("Sample API", result.SourceName);
        Assert.Single(result.Folders);
        Assert.Equal(AuthType.Bearer, result.Folders[0].Auth?.Type);
        Assert.Single(result.Requests);
        Assert.Equal("POST", result.Requests[0].Request.Method);
        Assert.Equal("{{baseUrl}}/users/:id", result.Requests[0].Request.UrlTemplate);
        Assert.Single(result.Requests[0].Request.QueryParams);
        Assert.Single(result.Requests[0].Request.PathParams);
        Assert.IsType<JsonBody>(result.Requests[0].Request.Body);
        Assert.Equal(2, result.Variables.Count);
        Assert.True(result.Variables[1].IsSecret);
    }

    [Fact]
    public void Import_PostmanEnvironment_ShouldMapSecretsAndEnabledFlags()
    {
        const string json = """
        {
          "name": "Dev Env",
          "_postman_variable_scope": "environment",
          "values": [
            { "key": "host", "value": "localhost", "enabled": true, "type": "default" },
            { "key": "token", "value": "abc", "enabled": false, "type": "secret" }
          ]
        }
        """;

        ImportPreviewResult result = CollectionImportDetector.Import(json);
        Assert.True(result.IsSuccess);
        Assert.NotNull(result.Environment);
        Assert.Equal("Dev Env", result.Environment!.Name);
        Assert.Equal(2, result.Environment.Variables.Count);
        Assert.True(result.Environment.Variables[0].Enabled);
        Assert.False(result.Environment.Variables[1].Enabled);
        Assert.True(result.Environment.Variables[1].IsSecret);
    }
}
