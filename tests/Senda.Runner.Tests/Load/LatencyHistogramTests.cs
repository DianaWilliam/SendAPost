using Senda.Runner.Load;

namespace Senda.Runner.Tests.Load;

public sealed class LatencyHistogramTests
{
    [Fact]
    public void Record_50000Samples_ProducesAccuratePercentiles()
    {
        var histogram = new LatencyHistogram();
        for (int i = 1; i <= 50_000; i++)
        {
            double valueMs = i / 50.0; // 0.02..1000 ms linear distribution
            histogram.Record(valueMs);
        }

        LatencyPercentiles pct = histogram.BuildPercentiles();
        Assert.Equal(50_000, pct.Count);
        Assert.InRange(pct.MinMs, 0.01, 0.03);
        Assert.InRange(pct.MaxMs, 999.9, 1000.1);
        Assert.InRange(pct.AvgMs, 495, 505);
        Assert.InRange(pct.P50Ms, 495, 505);
        Assert.InRange(pct.P90Ms, 895, 905);
        Assert.InRange(pct.P95Ms, 945, 955);
        Assert.InRange(pct.P99Ms, 985, 995);
    }

    [Fact]
    public void Merge_AndReset_WorkCorrectly()
    {
        var a = new LatencyHistogram();
        var b = new LatencyHistogram();

        a.Record(5);
        a.Record(15);
        b.Record(250);
        b.Record(150_000); // overflow bucket

        a.Merge(b);
        Assert.Equal(4, a.Count);
        Assert.Equal(5, a.MinMs);
        Assert.Equal(150_000, a.MaxMs);
        Assert.Equal(150_000, a.GetPercentile(0.99));

        a.Reset();
        Assert.Equal(0, a.Count);
        Assert.Equal(0, a.GetPercentile(0.95));
    }
}
