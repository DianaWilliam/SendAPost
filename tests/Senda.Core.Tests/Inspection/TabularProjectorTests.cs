using System.Text.Json;
using Senda.Core.Inspection;

namespace Senda.Core.Tests.Inspection;

public sealed class TabularProjectorTests
{
    private readonly TabularProjector _projector = new(new JsonPathEvaluator());

    [Fact]
    public void Project_ShouldProjectRootHeterogeneousArrayInAppearanceOrder()
    {
        const string json = """
        [
          { "id": 1, "name": "Alice" },
          { "id": 2, "role": "admin", "active": true },
          { "id": 3, "name": null }
        ]
        """;

        using JsonDocument doc = JsonDocument.Parse(json);
        ResponseJsonStructure structure = _projector.AnalyzeStructure(doc.RootElement);

        Assert.True(structure.IsValidJson);
        Assert.Equal(JsonValueCategory.Array, structure.RootKind);
        Assert.Equal("$", structure.DefaultTablePath);
        Assert.Single(structure.TableCandidates);
        Assert.Equal(TabularSourceKinds.ObjectArray, structure.TableCandidates[0].Kind);
        Assert.Equal(3, structure.TableCandidates[0].RowCount);

        TabularProjectionResult result = _projector.Project(doc.RootElement);
        Assert.True(result.IsSuccess);
        TabularProjection projection = result.Projection!;

        Assert.Equal(["id", "name", "role", "active"], projection.Columns.Select(c => c.Label));
        Assert.Equal(3, projection.Rows.Count);
        Assert.Equal("$[1]", projection.Rows[1].RowJsonPath);
        Assert.Equal(TabularCell.Empty, projection.Rows[1].Cells[1]);
        Assert.Equal("admin", projection.Rows[1].Cells[2].DisplayValue);
        Assert.Equal(true, projection.Rows[1].Cells[3].SortBool);
        Assert.Equal("null", projection.Rows[2].Cells[1].DisplayValue);
        Assert.Equal(JsonValueCategory.Null, projection.Rows[2].Cells[1].Kind);
    }

    [Fact]
    public void AnalyzeStructure_ShouldPreferDataWrapperOverMetadata()
    {
        const string json = """
        {
          "meta": { "page": 1, "warnings": ["w1"] },
          "data": [
            { "id": 10, "email": "a@senda.dev" },
            { "id": 20, "email": "b@senda.dev" }
          ]
        }
        """;

        using JsonDocument doc = JsonDocument.Parse(json);
        ResponseJsonStructure structure = _projector.AnalyzeStructure(doc.RootElement);

        Assert.Equal("$.data", structure.DefaultTablePath);
        Assert.Contains(structure.TableCandidates, c => c.Path == "$.data" && c.Kind == TabularSourceKinds.ObjectArray && c.RowCount == 2);
        Assert.Contains(structure.TableCandidates, c => c.Path == "$.meta.warnings" && c.Kind == TabularSourceKinds.PrimitiveArray);
        Assert.Contains(structure.TableCandidates, c => c.Path == "$" && c.Kind == TabularSourceKinds.SingleObject);
    }

    [Fact]
    public void Project_ShouldRespectMaxFlattenDepthAndAvoidArrayRowExplosion()
    {
        const string json = """
        [
          {
            "id": 1,
            "user": {
              "name": "Ana",
              "address": {
                "city": "Sao Paulo",
                "geo": { "lat": -23.5 }
              }
            },
            "roles": ["admin", "owner"]
          }
        ]
        """;

        using JsonDocument doc = JsonDocument.Parse(json);

        TabularProjection depth0 = _projector.Project(doc.RootElement, new TabularProjectionOptions { MaxFlattenDepth = 0 }).Projection!;
        Assert.Equal(["id", "user", "roles"], depth0.Columns.Select(c => c.Label));
        Assert.Equal("{2 keys}", depth0.Rows[0].Cells[1].DisplayValue);
        Assert.Equal(JsonValueCategory.Object, depth0.Rows[0].Cells[1].Kind);
        Assert.NotNull(depth0.Rows[0].Cells[1].RawJson);
        Assert.Equal("[2 items]", depth0.Rows[0].Cells[2].DisplayValue);

        TabularProjection depth1 = _projector.Project(doc.RootElement, new TabularProjectionOptions { MaxFlattenDepth = 1 }).Projection!;
        Assert.Equal(["id", "user.name", "user.address", "roles"], depth1.Columns.Select(c => c.Label));
        Assert.Single(depth1.Rows);

        TabularProjection depth2 = _projector.Project(doc.RootElement, new TabularProjectionOptions { MaxFlattenDepth = 2 }).Projection!;
        Assert.Equal(["id", "user.name", "user.address.city", "user.address.geo", "roles"], depth2.Columns.Select(c => c.Label));
        Assert.Equal("Sao Paulo", depth2.Rows[0].Cells[2].DisplayValue);
        Assert.Equal("{1 key}", depth2.Rows[0].Cells[3].DisplayValue);
    }

    [Fact]
    public void Project_ShouldDistinguishDottedLiteralKeyFromNestedObject()
    {
        const string json = """
        [
          {
            "a.b": "literal",
            "a": { "b": "nested" }
          }
        ]
        """;

        using JsonDocument doc = JsonDocument.Parse(json);
        TabularProjection projection = _projector.Project(doc.RootElement).Projection!;

        Assert.Equal(2, projection.Columns.Count);
        Assert.Equal("['a.b']", projection.Columns[0].Key);
        Assert.Equal("['a.b']", projection.Columns[0].RelativeJsonPath);
        Assert.Equal(".a.b", projection.Columns[1].Key);
        Assert.Equal(".a.b", projection.Columns[1].RelativeJsonPath);
        Assert.Equal("literal", projection.Rows[0].Cells[0].DisplayValue);
        Assert.Equal("nested", projection.Rows[0].Cells[1].DisplayValue);
    }

    [Fact]
    public void Project_ShouldSupportCustomJsonPathSourceSingleObjectAndPrimitiveArray()
    {
        const string nestedOrdersJson = """
        {
          "orders": [
            { "id": 100, "items": [{ "sku": "A1", "qty": 2 }, { "sku": "B2", "qty": 5 }] },
            { "id": 101, "items": [{ "sku": "C3", "qty": 1 }] }
          ]
        }
        """;

        using (JsonDocument doc = JsonDocument.Parse(nestedOrdersJson))
        {
            TabularProjectionResult customResult = _projector.Project(
                doc.RootElement,
                new TabularProjectionOptions { SourcePath = "$.orders[*].items[*]" });

            Assert.True(customResult.IsSuccess);
            TabularProjection projection = customResult.Projection!;
            Assert.Equal(3, projection.Rows.Count);
            Assert.Equal("$.orders[0].items[1]", projection.Rows[1].RowJsonPath);
            Assert.Equal("$.orders[1].items[0]", projection.Rows[2].RowJsonPath);
            Assert.Equal("B2", projection.Rows[1].Cells[0].DisplayValue);
        }

        const string singleObjJson = """{ "service": "senda", "healthy": true }""";
        using (JsonDocument singleDoc = JsonDocument.Parse(singleObjJson))
        {
            TabularProjection singleProj = _projector.Project(singleDoc.RootElement).Projection!;
            Assert.Single(singleProj.Rows);
            Assert.Equal("$", singleProj.Rows[0].RowJsonPath);
            Assert.Equal(["service", "healthy"], singleProj.Columns.Select(c => c.Label));
        }

        const string primitiveArrayJson = """["alpha", "beta", "gamma"]""";
        using (JsonDocument primDoc = JsonDocument.Parse(primitiveArrayJson))
        {
            TabularProjection primProj = _projector.Project(primDoc.RootElement).Projection!;
            Assert.Single(primProj.Columns);
            Assert.Equal("$value", primProj.Columns[0].Key);
            Assert.Equal(string.Empty, primProj.Columns[0].RelativeJsonPath);
            Assert.Equal(["alpha", "beta", "gamma"], primProj.Rows.Select(r => r.Cells[0].DisplayValue));
        }
    }
}
