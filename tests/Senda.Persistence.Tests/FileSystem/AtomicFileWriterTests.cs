using Senda.Persistence.FileSystem;

namespace Senda.Persistence.Tests.FileSystem;

public sealed class AtomicFileWriterTests
{
    [Fact]
    public async Task WriteAllTextAsync_ShouldWriteUtf8NoBomLeaveNoTempFilesAndRecordSelfWrite()
    {
        using var temp = new TempDirectory();
        var tracker = new SelfWriteTracker();
        var writer = new AtomicFileWriter(tracker);
        string targetPath = Path.Combine(temp.FullPath, "nested", "sample.json");

        await writer.WriteAllTextAsync(targetPath, "{\"ok\":true}\n");
        await writer.WriteAllTextAsync(targetPath, "{\"ok\":false}\n");

        byte[] raw = await File.ReadAllBytesAsync(targetPath);
        Assert.False(raw.Length >= 3 && raw[0] == 0xEF && raw[1] == 0xBB && raw[2] == 0xBF);
        Assert.Equal("{\"ok\":false}\n", System.Text.Encoding.UTF8.GetString(raw));
        Assert.True(tracker.IsRecentSelfWrite(targetPath));

        string[] residualTempFiles = Directory.GetFiles(
            Path.GetDirectoryName(targetPath)!,
            "*.tmp",
            SearchOption.AllDirectories);
        Assert.Empty(residualTempFiles);
    }
}
