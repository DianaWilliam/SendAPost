using System.Globalization;
using Senda.Core.Domain;
using Senda.Runner.Models;

namespace Senda.Runner.Load;

public sealed class LoadMetricsCollector
{
    public const int MaxRecentErrors = 50;

    private readonly Lock _sync = new();
    private readonly LatencyHistogram _globalLatency = new();
    private readonly LatencyHistogram _globalTtfb = new();
    private readonly LatencyHistogram _windowLatency = new();
    private readonly Dictionary<int, long> _statusCodes = [];
    private readonly StepAccumulator[] _steps;
    private readonly IReadOnlyList<LoadThresholdDefinition> _thresholds;
    private readonly List<LoadTimeSeriesPoint> _timeSeries = [];
    private readonly Queue<LoadErrorSample> _recentErrors = new(MaxRecentErrors);

    private long _totalRequests;
    private long _passedRequests;
    private long _failedRequests;
    private long _totalIterations;
    private long _droppedIterations;
    private long _totalAssertions;
    private long _passedAssertions;
    private long _failedAssertions;
    private long _totalBytes;
    private int _peakVus;
    private double _peakRps;

    private long _windowRequests;
    private long _windowErrors;
    private long _windowBytes;
    private long _windowDropped;

    public LoadMetricsCollector(
        IReadOnlyList<RunnerStepDefinition> steps,
        IReadOnlyList<LoadThresholdDefinition> thresholds)
    {
        ArgumentNullException.ThrowIfNull(steps);
        ArgumentNullException.ThrowIfNull(thresholds);

        _steps = new StepAccumulator[steps.Count];
        for (int i = 0; i < steps.Count; i++)
        {
            RunnerStepDefinition step = steps[i];
            _steps[i] = new StepAccumulator(
                step.StepIndex,
                step.Request.Id,
                step.Request.Name,
                step.Request.Method);
        }

        _thresholds = thresholds;
    }

    public void RecordStepExecution(
        int stepArrayIndex,
        bool passed,
        int? statusCode,
        double totalDurationMs,
        double ttfbMs,
        long bytesReceived,
        int totalAssertions,
        int passedAssertions,
        int failedAssertions,
        string? failureKind,
        string? errorMessage,
        string? resolvedUrl,
        DateTimeOffset timestampUtc)
    {
        lock (_sync)
        {
            _totalRequests++;
            _windowRequests++;

            if (passed)
            {
                _passedRequests++;
            }
            else
            {
                _failedRequests++;
                _windowErrors++;
            }

            if (bytesReceived > 0)
            {
                _totalBytes += bytesReceived;
                _windowBytes += bytesReceived;
            }

            _totalAssertions += totalAssertions;
            _passedAssertions += passedAssertions;
            _failedAssertions += failedAssertions;

            _globalLatency.Record(totalDurationMs);
            _windowLatency.Record(totalDurationMs);
            if (ttfbMs > 0)
            {
                _globalTtfb.Record(ttfbMs);
            }

            if (statusCode.HasValue)
            {
                _statusCodes.TryGetValue(statusCode.Value, out long count);
                _statusCodes[statusCode.Value] = count + 1;
            }

            StepAccumulator step = _steps[stepArrayIndex];
            step.Record(passed, statusCode, totalDurationMs, ttfbMs, bytesReceived, totalAssertions, passedAssertions, failedAssertions);

            if (!passed)
            {
                if (_recentErrors.Count >= MaxRecentErrors)
                {
                    _recentErrors.Dequeue();
                }

                string kind = string.IsNullOrWhiteSpace(failureKind)
                    ? (statusCode.HasValue ? $"HTTP {statusCode.Value}" : "AssertionFailed")
                    : failureKind;
                string message = string.IsNullOrWhiteSpace(errorMessage)
                    ? (statusCode.HasValue ? $"Request failed with status {statusCode.Value}" : "Step failed")
                    : errorMessage;

                _recentErrors.Enqueue(new LoadErrorSample(
                    timestampUtc,
                    step.StepIndex,
                    step.RequestName,
                    statusCode,
                    kind,
                    message,
                    resolvedUrl));
            }
        }
    }

    public void RecordIterationCompleted()
    {
        lock (_sync)
        {
            _totalIterations++;
        }
    }

    public void RecordDroppedIteration()
    {
        lock (_sync)
        {
            _droppedIterations++;
            _windowDropped++;
        }
    }

    public void ObserveActiveVus(int activeVus)
    {
        lock (_sync)
        {
            if (activeVus > _peakVus)
            {
                _peakVus = activeVus;
            }
        }
    }

    public (LoadTimeSeriesPoint Point, LoadTestLiveSnapshot Snapshot) FlushTick(
        int elapsedSeconds,
        int activeVus,
        int targetVus,
        double totalElapsedSeconds,
        double windowDurationSeconds,
        DateTimeOffset timestampUtc)
    {
        double safeWindow = windowDurationSeconds > 0.05 ? windowDurationSeconds : 1.0;
        double safeTotalElapsed = totalElapsedSeconds > 0.05 ? totalElapsedSeconds : safeWindow;

        lock (_sync)
        {
            if (activeVus > _peakVus)
            {
                _peakVus = activeVus;
            }

            LatencyPercentiles winPct = _windowLatency.BuildPercentiles();
            double rps = _windowRequests / safeWindow;
            double errorsPerSec = _windowErrors / safeWindow;
            double bytesPerSec = _windowBytes / safeWindow;
            double droppedPerSec = _windowDropped / safeWindow;

            if (rps > _peakRps)
            {
                _peakRps = rps;
            }

            var point = new LoadTimeSeriesPoint
            {
                ElapsedSeconds = elapsedSeconds,
                TimestampUtc = timestampUtc,
                ActiveVus = activeVus,
                TargetVus = targetVus,
                RequestsPerSec = rps,
                ErrorsPerSec = errorsPerSec,
                BytesPerSec = bytesPerSec,
                LatencyP50Ms = winPct.P50Ms,
                LatencyP95Ms = winPct.P95Ms,
                LatencyP99Ms = winPct.P99Ms,
                LatencyAvgMs = winPct.AvgMs,
                DroppedIterationsPerSec = droppedPerSec
            };

            _timeSeries.Add(point);

            _windowRequests = 0;
            _windowErrors = 0;
            _windowBytes = 0;
            _windowDropped = 0;
            _windowLatency.Reset();

            LoadTestLiveSnapshot snapshot = BuildLiveSnapshotUnlocked(safeTotalElapsed);
            return (point, snapshot);
        }
    }

    public LoadTestSummary BuildFinalSummary(
        string runId,
        RunStatus status,
        DateTimeOffset startedAtUtc,
        DateTimeOffset finishedAtUtc,
        double totalDurationMs,
        string? errorMessage)
    {
        double totalSeconds = totalDurationMs > 0 ? totalDurationMs / 1000.0 : 0.001;

        lock (_sync)
        {
            LatencyPercentiles pct = _globalLatency.BuildPercentiles();
            double errorRatePct = _totalRequests == 0 ? 0 : (_failedRequests * 100.0) / _totalRequests;
            double checksPassRatePct = _totalAssertions == 0 ? 100.0 : (_passedAssertions * 100.0) / _totalAssertions;
            double avgRps = _totalRequests / totalSeconds;
            double throughput = _totalBytes / totalSeconds;
            double effectivePeakRps = Math.Max(_peakRps, avgRps);

            LoadStepMetrics[] stepMetrics = BuildStepMetricsUnlocked(totalSeconds);
            LoadThresholdResult[] thresholdResults = EvaluateThresholdsUnlocked(
                pct,
                errorRatePct,
                avgRps,
                checksPassRatePct,
                stepMetrics);

            bool? allPassed = thresholdResults.Length == 0
                ? null
                : thresholdResults.All(static t => t.Passed);

            return new LoadTestSummary
            {
                RunId = runId,
                Status = status,
                StartedAtUtc = startedAtUtc,
                FinishedAtUtc = finishedAtUtc,
                TotalDurationMs = totalDurationMs,
                PeakVus = _peakVus,
                TotalIterations = _totalIterations,
                DroppedIterations = _droppedIterations,
                TotalRequests = _totalRequests,
                PassedRequests = _passedRequests,
                FailedRequests = _failedRequests,
                ErrorRatePct = errorRatePct,
                TotalAssertions = _totalAssertions,
                PassedAssertions = _passedAssertions,
                FailedAssertions = _failedAssertions,
                ChecksPassRatePct = checksPassRatePct,
                AvgRps = avgRps,
                PeakRps = effectivePeakRps,
                TotalBytesReceived = _totalBytes,
                ThroughputBytesPerSec = throughput,
                MinMs = pct.MinMs,
                AvgMs = pct.AvgMs,
                P50Ms = pct.P50Ms,
                P90Ms = pct.P90Ms,
                P95Ms = pct.P95Ms,
                P99Ms = pct.P99Ms,
                MaxMs = pct.MaxMs,
                AvgTtfbMs = _globalTtfb.AvgMs,
                StatusCodes = new Dictionary<int, long>(_statusCodes),
                Steps = stepMetrics,
                Thresholds = thresholdResults,
                AllThresholdsPassed = allPassed,
                TimeSeries = _timeSeries.ToArray(),
                RecentErrors = _recentErrors.Reverse().ToArray(),
                ErrorMessage = errorMessage
            };
        }
    }

    private LoadTestLiveSnapshot BuildLiveSnapshotUnlocked(double elapsedSeconds)
    {
        LatencyPercentiles pct = _globalLatency.BuildPercentiles();
        double errorRatePct = _totalRequests == 0 ? 0 : (_failedRequests * 100.0) / _totalRequests;
        double checksPassRatePct = _totalAssertions == 0 ? 100.0 : (_passedAssertions * 100.0) / _totalAssertions;
        double avgRps = _totalRequests / elapsedSeconds;
        double throughput = _totalBytes / elapsedSeconds;

        LoadStepMetrics[] stepMetrics = BuildStepMetricsUnlocked(elapsedSeconds);
        LoadThresholdResult[] thresholds = EvaluateThresholdsUnlocked(
            pct,
            errorRatePct,
            avgRps,
            checksPassRatePct,
            stepMetrics);

        return new LoadTestLiveSnapshot
        {
            TotalRequests = _totalRequests,
            TotalIterations = _totalIterations,
            DroppedIterations = _droppedIterations,
            PassedRequests = _passedRequests,
            FailedRequests = _failedRequests,
            ErrorRatePct = errorRatePct,
            TotalAssertions = _totalAssertions,
            PassedAssertions = _passedAssertions,
            FailedAssertions = _failedAssertions,
            ChecksPassRatePct = checksPassRatePct,
            AvgRps = avgRps,
            PeakRps = Math.Max(_peakRps, avgRps),
            TotalBytesReceived = _totalBytes,
            ThroughputBytesPerSec = throughput,
            MinMs = pct.MinMs,
            AvgMs = pct.AvgMs,
            P50Ms = pct.P50Ms,
            P90Ms = pct.P90Ms,
            P95Ms = pct.P95Ms,
            P99Ms = pct.P99Ms,
            MaxMs = pct.MaxMs,
            AvgTtfbMs = _globalTtfb.AvgMs,
            PeakVus = _peakVus,
            StatusCodes = new Dictionary<int, long>(_statusCodes),
            Steps = stepMetrics,
            Thresholds = thresholds,
            RecentErrors = _recentErrors.Reverse().ToArray()
        };
    }

    private LoadStepMetrics[] BuildStepMetricsUnlocked(double elapsedSeconds)
    {
        var result = new LoadStepMetrics[_steps.Length];
        for (int i = 0; i < _steps.Length; i++)
        {
            result[i] = _steps[i].BuildMetrics(elapsedSeconds);
        }

        return result;
    }

    private LoadThresholdResult[] EvaluateThresholdsUnlocked(
        LatencyPercentiles globalPct,
        double globalErrorRatePct,
        double globalAvgRps,
        double globalChecksPassRatePct,
        IReadOnlyList<LoadStepMetrics> stepMetrics)
    {
        if (_thresholds.Count == 0)
        {
            return [];
        }

        var results = new LoadThresholdResult[_thresholds.Count];
        for (int i = 0; i < _thresholds.Count; i++)
        {
            LoadThresholdDefinition rule = _thresholds[i];
            double actual = ResolveThresholdMetric(
                rule,
                globalPct,
                globalErrorRatePct,
                globalAvgRps,
                globalChecksPassRatePct,
                stepMetrics,
                out bool hasSample);

            bool passed = hasSample && CompareThreshold(actual, rule.Operator, rule.Threshold);
            string label = !string.IsNullOrWhiteSpace(rule.Label)
                ? rule.Label
                : BuildDefaultThresholdLabel(rule);

            results[i] = new LoadThresholdResult(
                rule.Id,
                label,
                rule.Metric,
                rule.Operator,
                rule.Threshold,
                actual,
                rule.StepIndex,
                passed);
        }

        return results;
    }

    private double ResolveThresholdMetric(
        LoadThresholdDefinition rule,
        LatencyPercentiles globalPct,
        double globalErrorRatePct,
        double globalAvgRps,
        double globalChecksPassRatePct,
        IReadOnlyList<LoadStepMetrics> stepMetrics,
        out bool hasSample)
    {
        if (rule.StepIndex.HasValue)
        {
            LoadStepMetrics? step = stepMetrics.FirstOrDefault(s => s.StepIndex == rule.StepIndex.Value);
            if (step is null || step.TotalRequests == 0)
            {
                hasSample = false;
                return 0;
            }

            hasSample = true;
            return rule.Metric switch
            {
                LoadThresholdMetric.LatencyP50Ms => step.P50Ms,
                LoadThresholdMetric.LatencyP90Ms => step.P90Ms,
                LoadThresholdMetric.LatencyP95Ms => step.P95Ms,
                LoadThresholdMetric.LatencyP99Ms => step.P99Ms,
                LoadThresholdMetric.LatencyAvgMs => step.AvgMs,
                LoadThresholdMetric.LatencyMaxMs => step.MaxMs,
                LoadThresholdMetric.ErrorRatePct => step.ErrorRatePct,
                LoadThresholdMetric.RpsAvg => step.AvgRps,
                LoadThresholdMetric.ChecksPassRatePct => _steps
                    .FirstOrDefault(a => a.StepIndex == rule.StepIndex.Value)?.ChecksPassRatePct ?? 100.0,
                _ => 0
            };
        }

        hasSample = _totalRequests > 0 || rule.Metric == LoadThresholdMetric.ChecksPassRatePct;
        return rule.Metric switch
        {
            LoadThresholdMetric.LatencyP50Ms => globalPct.P50Ms,
            LoadThresholdMetric.LatencyP90Ms => globalPct.P90Ms,
            LoadThresholdMetric.LatencyP95Ms => globalPct.P95Ms,
            LoadThresholdMetric.LatencyP99Ms => globalPct.P99Ms,
            LoadThresholdMetric.LatencyAvgMs => globalPct.AvgMs,
            LoadThresholdMetric.LatencyMaxMs => globalPct.MaxMs,
            LoadThresholdMetric.ErrorRatePct => globalErrorRatePct,
            LoadThresholdMetric.RpsAvg => globalAvgRps,
            LoadThresholdMetric.ChecksPassRatePct => globalChecksPassRatePct,
            _ => 0
        };
    }

    private static bool CompareThreshold(double actual, LoadThresholdOperator op, double threshold)
    {
        return op switch
        {
            LoadThresholdOperator.LessThan => actual < threshold,
            LoadThresholdOperator.LessThanOrEqual => actual <= threshold,
            LoadThresholdOperator.GreaterThan => actual > threshold,
            LoadThresholdOperator.GreaterThanOrEqual => actual >= threshold,
            _ => false
        };
    }

    private static string BuildDefaultThresholdLabel(LoadThresholdDefinition rule)
    {
        string metricName = rule.Metric switch
        {
            LoadThresholdMetric.LatencyP50Ms => "p50 latency",
            LoadThresholdMetric.LatencyP90Ms => "p90 latency",
            LoadThresholdMetric.LatencyP95Ms => "p95 latency",
            LoadThresholdMetric.LatencyP99Ms => "p99 latency",
            LoadThresholdMetric.LatencyAvgMs => "avg latency",
            LoadThresholdMetric.LatencyMaxMs => "max latency",
            LoadThresholdMetric.ErrorRatePct => "error rate",
            LoadThresholdMetric.RpsAvg => "avg RPS",
            LoadThresholdMetric.ChecksPassRatePct => "checks pass rate",
            _ => rule.Metric.ToString()
        };

        string op = rule.Operator switch
        {
            LoadThresholdOperator.LessThan => "<",
            LoadThresholdOperator.LessThanOrEqual => "<=",
            LoadThresholdOperator.GreaterThan => ">",
            LoadThresholdOperator.GreaterThanOrEqual => ">=",
            _ => "?"
        };

        string unit = rule.Metric switch
        {
            LoadThresholdMetric.ErrorRatePct or LoadThresholdMetric.ChecksPassRatePct => "%",
            LoadThresholdMetric.RpsAvg => " req/s",
            _ => " ms"
        };

        string scope = rule.StepIndex.HasValue ? $"[Step {rule.StepIndex.Value + 1}] " : string.Empty;
        return string.Create(CultureInfo.InvariantCulture, $"{scope}{metricName} {op} {rule.Threshold:0.##}{unit}");
    }

    private sealed class StepAccumulator(int stepIndex, string requestId, string requestName, string method)
    {
        private readonly LatencyHistogram _latency = new();
        private readonly LatencyHistogram _ttfb = new();
        private readonly Dictionary<int, long> _statusCodes = [];
        private readonly string _requestName = requestName;
        private readonly string _requestId = requestId;
        private readonly string _method = method;

        private long _total;
        private long _passed;
        private long _failed;
        private long _totalBytes;
        private long _totalAssertions;
        private long _passedAssertions;

        public int StepIndex { get; } = stepIndex;
        public string RequestName => _requestName;
        public double ChecksPassRatePct => _totalAssertions == 0 ? 100.0 : (_passedAssertions * 100.0) / _totalAssertions;

        public void Record(
            bool passed,
            int? statusCode,
            double totalDurationMs,
            double ttfbMs,
            long bytesReceived,
            int totalAssertions,
            int passedAssertions,
            int failedAssertions)
        {
            _total++;
            if (passed)
            {
                _passed++;
            }
            else
            {
                _failed++;
            }

            if (bytesReceived > 0)
            {
                _totalBytes += bytesReceived;
            }

            _totalAssertions += totalAssertions;
            _passedAssertions += passedAssertions;
            _ = failedAssertions;

            _latency.Record(totalDurationMs);
            if (ttfbMs > 0)
            {
                _ttfb.Record(ttfbMs);
            }

            if (statusCode.HasValue)
            {
                _statusCodes.TryGetValue(statusCode.Value, out long count);
                _statusCodes[statusCode.Value] = count + 1;
            }
        }

        public LoadStepMetrics BuildMetrics(double elapsedSeconds)
        {
            LatencyPercentiles pct = _latency.BuildPercentiles();
            double safeElapsed = elapsedSeconds > 0.05 ? elapsedSeconds : 1.0;

            return new LoadStepMetrics
            {
                StepIndex = StepIndex,
                RequestId = _requestId,
                RequestName = _requestName,
                Method = _method,
                TotalRequests = _total,
                PassedRequests = _passed,
                FailedRequests = _failed,
                ErrorRatePct = _total == 0 ? 0 : (_failed * 100.0) / _total,
                AvgRps = _total / safeElapsed,
                MinMs = pct.MinMs,
                AvgMs = pct.AvgMs,
                P50Ms = pct.P50Ms,
                P90Ms = pct.P90Ms,
                P95Ms = pct.P95Ms,
                P99Ms = pct.P99Ms,
                MaxMs = pct.MaxMs,
                AvgTtfbMs = _ttfb.AvgMs,
                TotalBytes = _totalBytes,
                StatusCodes = new Dictionary<int, long>(_statusCodes)
            };
        }
    }
}
