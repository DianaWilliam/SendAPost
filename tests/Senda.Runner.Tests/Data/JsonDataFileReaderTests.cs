using System.Text;
using Senda.Runner.Data;
using Senda.Runner.Models;

namespace Senda.Runner.Tests.Data;

public sealed class JsonDataFileReaderTests
{
    [Fact]
    public async Task LoadAsync_ParsesBomCommentsTrailingCommasAndFlattensWithoutShadowing()
    {
        string tempFile = Path.Combine(Path.GetTempPath(), $"senda-data-{Guid.NewGuid():N}.json");
        try
        {
            const string json = """
            [
              // first row
              {
                "id": 1,
                "active": true,
                "empty": null,
                "user.email": "explicit@senda.dev",
                "user": {
                  "email": "nested@senda.dev",
                  "role": "admin",
                },
                "tags": ["a", "b"],
              },
              {
                "id": 2,
                "active": false,
                "user": { "role": "guest" }
              }
            ]
            """;

            byte[] utf8Bom = [0xEF, 0xBB, 0xBF];
            byte[] payload = [.. utf8Bom, .. Encoding.UTF8.GetBytes(json)];
            await File.WriteAllBytesAsync(tempFile, payload);

            var reader = new JsonDataFileReader();
            DataFileLoadResult result = await reader.LoadAsync(tempFile);

            Assert.Equal(2, result.Rows.Count);
            Assert.Contains("id", result.Columns);
            Assert.Contains("user.email", result.Columns);
            Assert.Contains("user.role", result.Columns);

            var row0 = result.Rows[0].Variables;
            Assert.Equal("1", row0["id"].Value);
            Assert.Equal("true", row0["active"].Value);
            Assert.Equal(string.Empty, row0["empty"].Value);
            Assert.Equal("explicit@senda.dev", row0["user.email"].Value);
            Assert.Equal("admin", row0["user.role"].Value);
            Assert.Equal("[\"a\", \"b\"]", row0["tags"].Value);

            Assert.Equal("guest", result.Rows[1].Variables["user.role"].Value);
        }
        finally
        {
            File.Delete(tempFile);
        }
    }

    [Fact]
    public async Task LoadAsync_RejectsNonArrayRootAndNonObjectElement()
    {
        string objFile = Path.Combine(Path.GetTempPath(), $"senda-obj-{Guid.NewGuid():N}.json");
        string badRowFile = Path.Combine(Path.GetTempPath(), $"senda-row-{Guid.NewGuid():N}.json");
        try
        {
            await File.WriteAllTextAsync(objFile, """{"id":1}""");
            await File.WriteAllTextAsync(badRowFile, """[{"id":1}, "not-an-object"]""");

            var reader = new JsonDataFileReader();
            await Assert.ThrowsAsync<FormatException>(() => reader.LoadAsync(objFile));

            FormatException rowEx = await Assert.ThrowsAsync<FormatException>(() => reader.LoadAsync(badRowFile));
            Assert.Contains("Row 1", rowEx.Message, StringComparison.Ordinal);
        }
        finally
        {
            File.Delete(objFile);
            File.Delete(badRowFile);
        }
    }

    [Fact]
    public async Task LoadAsync_RejectsFileExceedingMaxSize()
    {
        string tempFile = Path.Combine(Path.GetTempPath(), $"senda-big-{Guid.NewGuid():N}.json");
        try
        {
            await File.WriteAllTextAsync(tempFile, """[{"text":"12345678901234567890"}]""");
            var reader = new JsonDataFileReader(maxFileSizeBytes: 10);

            await Assert.ThrowsAsync<InvalidDataException>(() => reader.LoadAsync(tempFile));
        }
        finally
        {
            File.Delete(tempFile);
        }
    }

    [Fact]
    public async Task PreviewAsync_LimitsRowsAndTruncatesLongValues()
    {
        string tempFile = Path.Combine(Path.GetTempPath(), $"senda-prev-{Guid.NewGuid():N}.json");
        try
        {
            string longValue = new('x', 260);
            string json = $$"""
            [
              {"name":"first","payload":"{{longValue}}"},
              {"name":"second","payload":"ok"},
              {"name":"third","payload":"ok"}
            ]
            """;
            await File.WriteAllTextAsync(tempFile, json);

            var reader = new JsonDataFileReader();
            DataFilePreview preview = await reader.PreviewAsync(tempFile, maxPreviewRows: 2);

            Assert.Equal(3, preview.TotalRows);
            Assert.Equal(2, preview.SampleRows.Count);
            Assert.EndsWith("...", preview.SampleRows[0]["payload"], StringComparison.Ordinal);
            Assert.True(preview.SampleRows[0]["payload"].Length <= 203);
        }
        finally
        {
            File.Delete(tempFile);
        }
    }
}
