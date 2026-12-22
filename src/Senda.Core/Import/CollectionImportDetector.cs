using System.Text.Json;

namespace Senda.Core.Import;

public static class CollectionImportDetector
{
    public static ImportPreviewResult Import(string rawContent, ImportFormat requestedFormat = ImportFormat.Auto)
    {
        if (string.IsNullOrWhiteSpace(rawContent))
        {
            return ImportPreviewResult.Failure("Import content is empty.");
        }

        string trimmed = rawContent.TrimStart();
        if (!trimmed.StartsWith('{') && !trimmed.StartsWith('['))
        {
            if (LooksLikeYaml(trimmed))
            {
                return ImportPreviewResult.Failure(
                    "YAML content detected. Only OpenAPI 3.x JSON and Postman v2.0/v2.1 JSON are supported in this version.");
            }

            return ImportPreviewResult.Failure("Import content must be valid JSON.");
        }

        JsonDocument doc;
        try
        {
            doc = JsonDocument.Parse(trimmed, new JsonDocumentOptions
            {
                CommentHandling = JsonCommentHandling.Skip,
                AllowTrailingCommas = true
            });
        }
        catch (JsonException ex)
        {
            return ImportPreviewResult.Failure($"Invalid JSON: {ex.Message}");
        }

        using (doc)
        {
            JsonElement root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object)
            {
                return ImportPreviewResult.Failure("Root JSON element must be an object.");
            }

            ImportFormat resolved = requestedFormat == ImportFormat.Auto
                ? DetectFormat(root)
                : requestedFormat;

            return resolved switch
            {
                ImportFormat.PostmanV21 => PostmanCollectionImporter.Import(root),
                ImportFormat.OpenApi3Json => OpenApiImporter.Import(root),
                _ => ImportPreviewResult.Failure(
                    "Unrecognized import format. Expected a Postman v2.0/v2.1 collection/environment JSON or an OpenAPI 3.0/3.1 JSON document.")
            };
        }
    }

    public static ImportFormat DetectFormat(JsonElement root)
    {
        if (root.TryGetProperty("openapi", out JsonElement openapiEl) &&
            openapiEl.ValueKind == JsonValueKind.String &&
            (openapiEl.GetString()?.StartsWith("3.", StringComparison.Ordinal) ?? false))
        {
            return ImportFormat.OpenApi3Json;
        }

        if (root.TryGetProperty("info", out JsonElement infoEl) && infoEl.ValueKind == JsonValueKind.Object)
        {
            if (infoEl.TryGetProperty("schema", out JsonElement schemaEl) &&
                schemaEl.ValueKind == JsonValueKind.String &&
                (schemaEl.GetString()?.Contains("postman", StringComparison.OrdinalIgnoreCase) ?? false))
            {
                return ImportFormat.PostmanV21;
            }
        }

        if (root.TryGetProperty("item", out JsonElement itemEl) && itemEl.ValueKind == JsonValueKind.Array)
        {
            return ImportFormat.PostmanV21;
        }

        if (root.TryGetProperty("_postman_variable_scope", out _) ||
            (root.TryGetProperty("values", out JsonElement valuesEl) && valuesEl.ValueKind == JsonValueKind.Array))
        {
            return ImportFormat.PostmanV21;
        }

        if (root.TryGetProperty("paths", out JsonElement pathsEl) && pathsEl.ValueKind == JsonValueKind.Object)
        {
            return ImportFormat.OpenApi3Json;
        }

        return ImportFormat.Auto;
    }

    private static bool LooksLikeYaml(string text)
    {
        return text.StartsWith("openapi:", StringComparison.OrdinalIgnoreCase) ||
               text.StartsWith("swagger:", StringComparison.OrdinalIgnoreCase) ||
               text.StartsWith("---", StringComparison.Ordinal) ||
               text.Contains("\npaths:", StringComparison.OrdinalIgnoreCase);
    }
}
