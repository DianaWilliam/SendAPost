using Senda.Cli.Reporting;
using Senda.Core.Domain;
using Senda.Core.Http;
using Senda.Core.Inspection;
using Senda.Core.Variables;
using Senda.Persistence.Repositories;
using Senda.Runner.Data;
using Senda.Runner.Evaluation;
using Senda.Runner.Execution;
using Senda.Runner.Load;
using Senda.Runner.Models;

namespace Senda.Cli;

public static class Program
{
    private const string Version = "3.0.0";

    public static async Task<int> Main(string[] args)
    {
        if (!CliArgsParser.TryParse(args, out CliOptions? options, out string? error) || options is null)
        {
            await Console.Error.WriteLineAsync($"Error: {error}").ConfigureAwait(false);
            await Console.Error.WriteLineAsync("Run 'senda --help' for usage.").ConfigureAwait(false);
            return 2;
        }

        switch (options.Command)
        {
            case CliCommandKind.Help:
                PrintHelp();
                return 0;

            case CliCommandKind.Version:
                Console.WriteLine($"senda {Version}");
                return 0;

            case CliCommandKind.Run:
                return await ExecuteRunAsync(options).ConfigureAwait(false);

            case CliCommandKind.Load:
                return await ExecuteLoadAsync(options).ConfigureAwait(false);

            default:
                return 2;
        }
    }

    private static async Task<int> ExecuteRunAsync(CliOptions options)
    {
        if (!Directory.Exists(options.WorkspacePath))
        {
            await Console.Error.WriteLineAsync($"Workspace directory not found: '{options.WorkspacePath}'.").ConfigureAwait(false);
            return 2;
        }

        using var secretStore = new SecretStore();
        var repository = new WorkspaceRepository(secretStore: secretStore);
        WorkspaceLoadResult loadResult = await repository.LoadAsync(options.WorkspacePath!).ConfigureAwait(false);
        WorkspaceSnapshot? snapshot = loadResult.Snapshot;
        if (snapshot is null)
        {
            await Console.Error.WriteLineAsync($"Failed to load workspace from '{options.WorkspacePath}'.").ConfigureAwait(false);
            return 2;
        }

        EnvironmentDefinition? selectedEnv = FindEnvironment(snapshot, options.EnvironmentName, out string? envError);
        if (envError is not null)
        {
            await Console.Error.WriteLineAsync(envError).ConfigureAwait(false);
            return 2;
        }

        List<PersistedItem<RequestDefinition>> selectedRequests = FilterRequests(snapshot, options.Folders, options.Requests);
        if (selectedRequests.Count == 0)
        {
            await Console.Error.WriteLineAsync("No matching requests found to run.").ConfigureAwait(false);
            return 2;
        }

        IReadOnlyList<DataFileRow>? dataRows = null;
        if (!string.IsNullOrWhiteSpace(options.DataFilePath))
        {
            if (!File.Exists(options.DataFilePath))
            {
                await Console.Error.WriteLineAsync($"Data file not found: '{options.DataFilePath}'.").ConfigureAwait(false);
                return 2;
            }

            var reader = new JsonDataFileReader();
            DataFileLoadResult dataResult = await reader.LoadAsync(options.DataFilePath).ConfigureAwait(false);
            dataRows = dataResult.Rows;
        }

        VariableScopeChain baseScopes = BuildScopeChain(snapshot, selectedEnv, options.Variables);
        var steps = selectedRequests
            .Select((item, idx) =>
            {
                IReadOnlyList<FolderDefinition> ancestors = AuthInheritanceResolver.GetAncestorFolders(snapshot, item.RelativePath);
                EffectiveAuthResult effectiveAuth = AuthInheritanceResolver.Resolve(snapshot.Config, ancestors, item.Value);
                return new RunnerStepDefinition
                {
                    StepIndex = idx,
                    Request = item.Value,
                    EffectiveAuth = effectiveAuth.Auth
                };
            })
            .ToArray();

        using var pool = new HttpTransportPool();
        using var oauth2 = new OAuth2TokenService(pool);
        var varResolver = new VariableResolver();
        var reqResolver = new RequestResolver(varResolver);
        var httpExecutor = new HttpExecutor(pool);
        var jsonPath = new JsonPathEvaluator();
        var runner = new CollectionRunner(reqResolver, httpExecutor, new AssertionEvaluator(jsonPath), new RuntimeExtractor(jsonPath), varResolver, oauth2);

        var plan = new RunPlan
        {
            RunId = Guid.NewGuid().ToString("N"),
            Steps = steps,
            BaseScopeChain = baseScopes,
            DataRows = dataRows,
            DefaultTransport = snapshot.Config.DefaultTransport ?? TransportProfile.Default,
            Options = new RunOptions
            {
                Iterations = options.Iterations,
                DelayBetweenRequestsMs = options.DelayMs,
                FailurePolicy = options.Bail ? FailurePolicy.StopRunOnFailure : FailurePolicy.ContinueAll
            }
        };

        var outcomes = new List<StepExecutionOutcome>();
        RunnerSummary? summary = null;
        await foreach (RunnerEvent evt in runner.RunAsync(plan).ConfigureAwait(false))
        {
            switch (evt)
            {
                case StepCompletedEvent stepEvt:
                    outcomes.Add(stepEvt.Outcome);
                    break;
                case RunCompletedEvent completedEvt:
                    summary = completedEvt.Summary;
                    break;
            }
        }

        if (summary is null)
        {
            await Console.Error.WriteLineAsync("Run did not produce a completion summary.").ConfigureAwait(false);
            return 1;
        }

        var report = new CliRunReport(snapshot.Config.Name, selectedEnv?.Name, summary, outcomes);
        string formatted = ReportFormatters.FormatRun(report, options.Format);

        if (!string.IsNullOrWhiteSpace(options.OutputPath))
        {
            string? dir = Path.GetDirectoryName(Path.GetFullPath(options.OutputPath));
            if (!string.IsNullOrWhiteSpace(dir))
            {
                Directory.CreateDirectory(dir);
            }

            await File.WriteAllTextAsync(options.OutputPath, formatted).ConfigureAwait(false);
            Console.WriteLine(ReportFormatters.FormatRunConsole(report));
        }
        else
        {
            Console.WriteLine(formatted);
        }

        bool hasHttpError = outcomes.Any(o => o.StatusCode is >= 400);
        bool passed = !hasHttpError && summary.FailedSteps == 0 && summary.FailedAssertions == 0 && summary.CanceledSteps == 0;
        return passed ? 0 : 1;
    }

    private static async Task<int> ExecuteLoadAsync(CliOptions options)
    {
        if (!Directory.Exists(options.WorkspacePath))
        {
            await Console.Error.WriteLineAsync($"Workspace directory not found: '{options.WorkspacePath}'.").ConfigureAwait(false);
            return 2;
        }

        using var secretStore = new SecretStore();
        var repository = new WorkspaceRepository(secretStore: secretStore);
        WorkspaceLoadResult loadResult = await repository.LoadAsync(options.WorkspacePath!).ConfigureAwait(false);
        WorkspaceSnapshot? snapshot = loadResult.Snapshot;
        if (snapshot is null)
        {
            await Console.Error.WriteLineAsync($"Failed to load workspace from '{options.WorkspacePath}'.").ConfigureAwait(false);
            return 2;
        }

        LoadScenarioDefinition? scenario = FindScenario(snapshot, options.Scenario!);
        if (scenario is null)
        {
            await Console.Error.WriteLineAsync($"Load scenario not found: '{options.Scenario}'.").ConfigureAwait(false);
            return 2;
        }

        string? envLookup = options.EnvironmentName ?? scenario.EnvironmentId;
        EnvironmentDefinition? selectedEnv = FindEnvironment(snapshot, envLookup, out string? envError);
        if (envError is not null && !string.IsNullOrWhiteSpace(options.EnvironmentName))
        {
            await Console.Error.WriteLineAsync(envError).ConfigureAwait(false);
            return 2;
        }

        var reqById = snapshot.Requests.ToDictionary(r => r.Value.Id, r => r, StringComparer.Ordinal);
        var steps = new List<RunnerStepDefinition>();
        for (int i = 0; i < scenario.Steps.Count; i++)
        {
            LoadScenarioStepDefinition stepDef = scenario.Steps[i];
            if (!reqById.TryGetValue(stepDef.RequestId, out PersistedItem<RequestDefinition>? reqItem))
            {
                await Console.Error.WriteLineAsync($"Scenario step references missing request ID '{stepDef.RequestId}'.").ConfigureAwait(false);
                return 2;
            }

            IReadOnlyList<FolderDefinition> ancestors = AuthInheritanceResolver.GetAncestorFolders(snapshot, reqItem.RelativePath);
            EffectiveAuthResult effectiveAuth = AuthInheritanceResolver.Resolve(snapshot.Config, ancestors, reqItem.Value);

            steps.Add(new RunnerStepDefinition
            {
                StepIndex = i,
                Request = reqItem.Value,
                TransportOverride = stepDef.TransportOverride,
                EffectiveAuth = effectiveAuth.Auth,
                Assertions = stepDef.Assertions
                    .Select(a => new AssertionRule
                    {
                        Name = a.Name,
                        Kind = Enum.TryParse(a.Kind, ignoreCase: true, out AssertionKind parsedKind) ? parsedKind : AssertionKind.StatusCodeEquals,
                        Target = a.Target,
                        ExpectedValue = a.ExpectedValue,
                        ExpectedInt = a.ExpectedInt,
                        MinInt = a.MinInt,
                        MaxInt = a.MaxInt,
                        MaxDurationMs = a.MaxDurationMs,
                        IgnoreCase = a.IgnoreCase
                    })
                    .ToArray(),
                Extractions = stepDef.Extractions
                    .Select(e => new ExtractionRule(e.JsonPath, e.VariableKey, e.IsSecret, e.FailIfMissing))
                    .ToArray()
            });
        }

        if (steps.Count == 0)
        {
            await Console.Error.WriteLineAsync($"Load scenario '{scenario.Name}' has no steps.").ConfigureAwait(false);
            return 2;
        }

        VariableScopeChain baseScopes = BuildScopeChain(snapshot, selectedEnv, options.Variables);
        using var oauthPool = new HttpTransportPool();
        using var oauth2 = new OAuth2TokenService(oauthPool);
        var varResolver = new VariableResolver();
        var jsonPath = new JsonPathEvaluator();
        var engine = new LoadTestEngine(
            new RequestResolver(varResolver),
            new AssertionEvaluator(jsonPath),
            new RuntimeExtractor(jsonPath),
            variableResolver: varResolver,
            oauth2TokenService: oauth2);

        var plan = new LoadTestPlan
        {
            RunId = Guid.NewGuid().ToString("N"),
            ScenarioName = scenario.Name,
            Profile = scenario.Profile,
            Steps = steps,
            BaseScopeChain = baseScopes,
            DefaultTransport = snapshot.Config.DefaultTransport ?? TransportProfile.Default,
            ThinkTimeMs = scenario.ThinkTimeMs,
            IterationDelayMs = scenario.IterationDelayMs,
            CookiesPerVu = scenario.CookiesPerVu,
            Thresholds = scenario.Thresholds
        };

        LoadTestSummary? summary = null;
        await foreach (LoadTestEvent evt in engine.RunAsync(plan).ConfigureAwait(false))
        {
            if (evt is LoadTestCompletedEvent completed)
            {
                summary = completed.Summary;
            }
        }

        if (summary is null)
        {
            await Console.Error.WriteLineAsync("Load test did not produce a completion summary.").ConfigureAwait(false);
            return 1;
        }

        var report = new CliLoadReport(snapshot.Config.Name, scenario.Name, selectedEnv?.Name, summary);
        string formatted = ReportFormatters.FormatLoad(report, options.Format);

        if (!string.IsNullOrWhiteSpace(options.OutputPath))
        {
            string? dir = Path.GetDirectoryName(Path.GetFullPath(options.OutputPath));
            if (!string.IsNullOrWhiteSpace(dir))
            {
                Directory.CreateDirectory(dir);
            }

            await File.WriteAllTextAsync(options.OutputPath, formatted).ConfigureAwait(false);
            Console.WriteLine(ReportFormatters.FormatLoadConsole(report));
        }
        else
        {
            Console.WriteLine(formatted);
        }

        bool thresholdsPassed = summary.AllThresholdsPassed ?? (summary.FailedRequests == 0);
        bool passed = thresholdsPassed && summary.FailedRequests == 0;
        return passed ? 0 : 1;
    }

    private static EnvironmentDefinition? FindEnvironment(
        WorkspaceSnapshot snapshot,
        string? nameOrId,
        out string? error)
    {
        error = null;
        if (string.IsNullOrWhiteSpace(nameOrId))
        {
            return null;
        }

        PersistedItem<EnvironmentDefinition>? found = snapshot.Environments.FirstOrDefault(e =>
            string.Equals(e.Value.Id, nameOrId, StringComparison.OrdinalIgnoreCase) ||
            string.Equals(e.Value.Name, nameOrId, StringComparison.OrdinalIgnoreCase));

        if (found is null)
        {
            error = $"Environment '{nameOrId}' not found in workspace '{snapshot.Config.Name}'.";
            return null;
        }

        return found.Value;
    }

    private static LoadScenarioDefinition? FindScenario(WorkspaceSnapshot snapshot, string idOrNameOrPath)
    {
        string normalized = idOrNameOrPath.Replace('\\', '/');
        return snapshot.LoadScenarios.FirstOrDefault(s =>
            string.Equals(s.Value.Id, idOrNameOrPath, StringComparison.OrdinalIgnoreCase) ||
            string.Equals(s.Value.Name, idOrNameOrPath, StringComparison.OrdinalIgnoreCase) ||
            string.Equals(s.RelativePath.Replace('\\', '/'), normalized, StringComparison.OrdinalIgnoreCase))?.Value;
    }

    private static List<PersistedItem<RequestDefinition>> FilterRequests(
        WorkspaceSnapshot snapshot,
        IReadOnlyList<string> folders,
        IReadOnlyList<string> requests)
    {
        IEnumerable<PersistedItem<RequestDefinition>> query = snapshot.Requests;

        if (folders.Count > 0)
        {
            query = query.Where(r => folders.Any(f =>
            {
                string norm = f.Replace('\\', '/').Trim('/');
                string rel = r.RelativePath.Replace('\\', '/');
                return rel.StartsWith(norm + "/", StringComparison.OrdinalIgnoreCase) ||
                       rel.StartsWith("collections/" + norm + "/", StringComparison.OrdinalIgnoreCase);
            }));
        }

        if (requests.Count > 0)
        {
            query = query.Where(r => requests.Any(target =>
                string.Equals(r.Value.Id, target, StringComparison.OrdinalIgnoreCase) ||
                string.Equals(r.Value.Name, target, StringComparison.OrdinalIgnoreCase) ||
                string.Equals(r.RelativePath.Replace('\\', '/'), target.Replace('\\', '/'), StringComparison.OrdinalIgnoreCase)));
        }

        return query.ToList();
    }

    private static VariableScopeChain BuildScopeChain(
        WorkspaceSnapshot snapshot,
        EnvironmentDefinition? environment,
        IReadOnlyDictionary<string, string> overrides)
    {
        VariableScopeChain chain = VariableScopeChain.Empty;
        if (snapshot.Config.Variables.Count > 0)
        {
            chain = chain.WithLayer(VariableLayer.Workspace, snapshot.Config.Variables);
        }

        if (environment is not null && environment.Variables.Count > 0)
        {
            chain = chain.WithLayer(VariableLayer.Environment, environment.Variables);
        }

        if (overrides.Count > 0)
        {
            var dict = overrides.ToDictionary(
                static kv => kv.Key,
                static kv => new VariableValue(kv.Value, IsSecret: false),
                StringComparer.Ordinal);
            chain = chain.WithLayer(VariableLayer.Runtime, dict);
        }

        return chain;
    }

    private static void PrintHelp()
    {
        Console.WriteLine("""
            senda — Headless SendAPost CLI for CI/CD

            Usage:
              senda run <workspacePath> [options]
              senda load <workspacePath> --scenario <idOrNameOrPath> [options]
              senda --help
              senda --version

            Run options:
              --env <name>                  Environment name or ID
              --folder <relativePath>       Filter by folder (repeatable)
              --request <idOrPath>          Filter by request ID, name, or path (repeatable)
              --data <jsonFile>             JSON data file for data-driven iterations
              --iterations <n>              Number of iterations (default: 1)
              --delay-ms <n>                Delay between requests in ms (default: 0)
              --bail                        Stop run on first failure
              --var <key=value>             Override variable (repeatable)
              --format <fmt>                console | json | junit | markdown
              --output <filePath>           Write formatted report to file
              --no-color                    Disable ANSI colors

            Load options:
              --scenario <idOrNameOrPath>   Required load scenario (*.load.json)
              --env <name>                  Environment name or ID
              --var <key=value>             Override variable (repeatable)
              --format <fmt>                console | json | junit | markdown
              --output <filePath>           Write formatted report to file
              --no-color                    Disable ANSI colors

            Exit codes:
              0  All executions, assertions, and thresholds passed
              1  At least one assertion, threshold, or HTTP call failed
              2  Invalid arguments, missing workspace/scenario, or validation error
            """);
    }
}
