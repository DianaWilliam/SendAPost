namespace Senda.Runner.Load;

public readonly record struct LatencyPercentiles(
    long Count,
    double MinMs,
    double AvgMs,
    double P50Ms,
    double P90Ms,
    double P95Ms,
    double P99Ms,
    double MaxMs);

/// <summary>
/// Allocation-free log-linear latency histogram with fixed memory (~20 KB).
/// Segments:
/// [0, 10) ms       -> 100 buckets (0.1 ms)
/// [10, 100) ms     -> 180 buckets (0.5 ms)
/// [100, 1000) ms   -> 900 buckets (1.0 ms)
/// [1000, 10000) ms -> 900 buckets (10.0 ms)
/// [10000, 120000)  -> 440 buckets (250.0 ms)
/// [120000, inf)    -> 1 overflow bucket
/// </summary>
public sealed class LatencyHistogram
{
    private const int Seg0Buckets = 100;
    private const int Seg1Buckets = 180;
    private const int Seg2Buckets = 900;
    private const int Seg3Buckets = 900;
    private const int Seg4Buckets = 440;

    private const int Seg1Offset = Seg0Buckets;
    private const int Seg2Offset = Seg1Offset + Seg1Buckets;
    private const int Seg3Offset = Seg2Offset + Seg2Buckets;
    private const int Seg4Offset = Seg3Offset + Seg3Buckets;
    private const int OverflowIndex = Seg4Offset + Seg4Buckets;
    public const int TotalBuckets = OverflowIndex + 1;

    private readonly long[] _buckets = new long[TotalBuckets];
    private long _count;
    private double _min = double.PositiveInfinity;
    private double _max;
    private double _sum;

    public long Count => _count;
    public double MinMs => _count == 0 ? 0 : _min;
    public double MaxMs => _count == 0 ? 0 : _max;
    public double AvgMs => _count == 0 ? 0 : _sum / _count;

    public void Record(double valueMs)
    {
        if (double.IsNaN(valueMs) || double.IsInfinity(valueMs))
        {
            return;
        }

        double clamped = valueMs < 0 ? 0 : valueMs;
        int index = GetBucketIndex(clamped);
        _buckets[index]++;
        _count++;
        _sum += clamped;

        if (clamped < _min)
        {
            _min = clamped;
        }

        if (clamped > _max)
        {
            _max = clamped;
        }
    }

    public double GetPercentile(double percentile)
    {
        if (_count == 0)
        {
            return 0;
        }

        double p = Math.Clamp(percentile, 0, 1);
        if (p <= 0)
        {
            return _min;
        }

        if (p >= 1)
        {
            return _max;
        }

        long targetRank = Math.Clamp((long)Math.Ceiling(p * _count), 1, _count);
        long cumulative = 0;

        for (int i = 0; i < TotalBuckets; i++)
        {
            long bucketCount = _buckets[i];
            if (bucketCount == 0)
            {
                continue;
            }

            cumulative += bucketCount;
            if (cumulative >= targetRank)
            {
                if (i == OverflowIndex)
                {
                    return _max;
                }

                double upperBound = GetBucketUpperBound(i);
                return Math.Clamp(upperBound, _min, _max);
            }
        }

        return _max;
    }

    public LatencyPercentiles BuildPercentiles()
    {
        if (_count == 0)
        {
            return new LatencyPercentiles(0, 0, 0, 0, 0, 0, 0, 0);
        }

        return new LatencyPercentiles(
            _count,
            _min,
            _sum / _count,
            GetPercentile(0.50),
            GetPercentile(0.90),
            GetPercentile(0.95),
            GetPercentile(0.99),
            _max);
    }

    public void Merge(LatencyHistogram other)
    {
        ArgumentNullException.ThrowIfNull(other);

        if (other._count == 0)
        {
            return;
        }

        for (int i = 0; i < TotalBuckets; i++)
        {
            _buckets[i] += other._buckets[i];
        }

        _count += other._count;
        _sum += other._sum;

        if (other._min < _min)
        {
            _min = other._min;
        }

        if (other._max > _max)
        {
            _max = other._max;
        }
    }

    public void Reset()
    {
        Array.Clear(_buckets, 0, _buckets.Length);
        _count = 0;
        _min = double.PositiveInfinity;
        _max = 0;
        _sum = 0;
    }

    private static int GetBucketIndex(double valueMs)
    {
        if (valueMs < 10.0)
        {
            return Math.Min(Seg0Buckets - 1, (int)(valueMs / 0.1));
        }

        if (valueMs < 100.0)
        {
            return Seg1Offset + Math.Min(Seg1Buckets - 1, (int)((valueMs - 10.0) / 0.5));
        }

        if (valueMs < 1_000.0)
        {
            return Seg2Offset + Math.Min(Seg2Buckets - 1, (int)(valueMs - 100.0));
        }

        if (valueMs < 10_000.0)
        {
            return Seg3Offset + Math.Min(Seg3Buckets - 1, (int)((valueMs - 1_000.0) / 10.0));
        }

        if (valueMs < 120_000.0)
        {
            return Seg4Offset + Math.Min(Seg4Buckets - 1, (int)((valueMs - 10_000.0) / 250.0));
        }

        return OverflowIndex;
    }

    private static double GetBucketUpperBound(int index)
    {
        if (index < Seg1Offset)
        {
            return (index + 1) * 0.1;
        }

        if (index < Seg2Offset)
        {
            return 10.0 + ((index - Seg1Offset + 1) * 0.5);
        }

        if (index < Seg3Offset)
        {
            return 100.0 + (index - Seg2Offset + 1);
        }

        if (index < Seg4Offset)
        {
            return 1_000.0 + ((index - Seg3Offset + 1) * 10.0);
        }

        return 10_000.0 + ((index - Seg4Offset + 1) * 250.0);
    }
}
