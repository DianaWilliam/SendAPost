using Senda.Core.Domain;
using Senda.Core.Import;

namespace Senda.Core.Tests.Import;

public sealed class OpenApiImporterTests
{
    [Fact]
    public void Import_OpenApi3Json_ShouldResolveRefsSecuritySchemesAndGenerateExampleBody()
    {
        const string json = """
        {
          "openapi": "3.0.3",
          "info": { "title": "Petstore" },
          "servers": [{ "url": "https://petstore.example.test/v1/" }],
          "security": [{ "bearerAuth": [] }],
          "paths": {
            "/pets/{petId}": {
              "post": {
                "summary": "Update pet",
                "tags": ["Pets"],
                "parameters": [
                  { "name": "petId", "in": "path", "required": true, "schema": { "type": "string", "example": "p-1" } }
                ],
                "requestBody": {
                  "content": {
                    "application/json": {
                      "schema": { "$ref": "#/components/schemas/Pet" }
                    }
                  }
                }
              }
            }
          },
          "components": {
            "securitySchemes": {
              "bearerAuth": { "type": "http", "scheme": "bearer" }
            },
            "schemas": {
              "Pet": {
                "type": "object",
                "properties": {
                  "name": { "type": "string", "example": "Fido" },
                  "age": { "type": "integer" }
                }
              }
            }
          }
        }
        """;

        ImportPreviewResult result = CollectionImportDetector.Import(json, ImportFormat.Auto);
        Assert.True(result.IsSuccess);
        Assert.Equal(ImportFormat.OpenApi3Json, result.DetectedFormat);
        Assert.Single(result.Folders);
        Assert.Equal("Pets", result.Folders[0].Name);
        Assert.Single(result.Requests);
        RequestDefinition req = result.Requests[0].Request;
        Assert.Equal("POST", req.Method);
        Assert.Equal("{{baseUrl}}/pets/:petId", req.UrlTemplate);
        Assert.Equal(AuthType.Bearer, req.Auth?.Type);
        JsonBody body = Assert.IsType<JsonBody>(req.Body);
        Assert.Contains("Fido", body.Content, StringComparison.Ordinal);
        Assert.Single(result.Variables);
        Assert.Equal("baseUrl", result.Variables[0].Key);
    }

    [Fact]
    public void Import_YamlContent_ShouldReturnFriendlyError()
    {
        const string yaml = """
        openapi: 3.0.3
        info:
          title: Petstore
        paths: {}
        """;

        ImportPreviewResult result = CollectionImportDetector.Import(yaml);
        Assert.False(result.IsSuccess);
        Assert.Contains("YAML", result.ErrorMessage, StringComparison.OrdinalIgnoreCase);
    }
}
