using System.Diagnostics.CodeAnalysis;
using System.Reflection;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using Senda.Application.Contracts;
using Senda.Application.Execution;
using Senda.Application.Ipc;
using Senda.Application.Ipc.Modules;
using Senda.Application.Services;
using Senda.Application.State;

namespace Senda.Application.Tests.Ipc;

public sealed partial class IpcContractSyncTests
{
    [Fact]
    public void RegisteredMethods_ShouldMatchTypeScriptRpcMethodMapOneToOne()
    {
        string repoRoot = FindRepositoryRoot();
        string typesPath = Path.Combine(repoRoot, "src", "Senda.Ui", "src", "ipc", "types.ts");
        Assert.True(File.Exists(typesPath), $"Could not locate '{typesPath}'.");

        string tsContent = File.ReadAllText(typesPath);
        HashSet<string> tsMethods = ParseRpcMethodMapKeys(tsContent);
        Assert.NotEmpty(tsMethods);

        IIpcHandlerModule[] modules =
        [
            new WorkspaceIpcModule(CreateProxy<IWorkspaceService>()),
            new ExecutionIpcModule(
                CreateProxy<IWorkspaceService>(),
                CreateProxy<IRequestExecutionService>(),
                CreateProxy<IVariableInspectionService>(),
                CreateProxy<IResponseInspectionService>(),
                CreateProxy<IWorkspaceSession>()),
            new RunnerIpcModule(CreateProxy<IRunnerService>()),
            new LoadTestIpcModule(CreateProxy<ILoadTestService>()),
            new TerminalIpcModule(CreateProxy<ITerminalService>())
        ];

        var dispatcher = new IpcDispatcher(modules);
        var csharpMethods = new HashSet<string>(dispatcher.RegisteredMethods, StringComparer.Ordinal);

        string[] missingInTs = csharpMethods.Except(tsMethods, StringComparer.Ordinal).Order(StringComparer.Ordinal).ToArray();
        string[] orphanInTs = tsMethods.Except(csharpMethods, StringComparer.Ordinal).Order(StringComparer.Ordinal).ToArray();

        Assert.True(
            missingInTs.Length == 0 && orphanInTs.Length == 0,
            $"IPC method drift detected.\nMissing in TS RpcMethodMap: [{string.Join(", ", missingInTs)}]\nOrphan in TS RpcMethodMap: [{string.Join(", ", orphanInTs)}]");
    }

    [Fact]
    public void PushEventNames_ShouldMatchTypeScriptAndBeReferencedByServices()
    {
        string repoRoot = FindRepositoryRoot();
        string typesPath = Path.Combine(repoRoot, "src", "Senda.Ui", "src", "ipc", "types.ts");
        string tsContent = File.ReadAllText(typesPath);

        Dictionary<string, string> csharpEvents = typeof(IpcEventNames)
            .GetFields(BindingFlags.Public | BindingFlags.Static | BindingFlags.FlattenHierarchy)
            .Where(f => f.IsLiteral && !f.IsInitOnly && f.FieldType == typeof(string))
            .ToDictionary(f => f.Name, f => (string)f.GetRawConstantValue()!, StringComparer.Ordinal);

        Assert.NotEmpty(csharpEvents);

        HashSet<string> tsEventValues = ParseIpcEventNamesValues(tsContent);
        var csharpEventValues = new HashSet<string>(csharpEvents.Values, StringComparer.Ordinal);

        string[] missingInTs = csharpEventValues.Except(tsEventValues, StringComparer.Ordinal).Order(StringComparer.Ordinal).ToArray();
        string[] orphanInTs = tsEventValues.Except(csharpEventValues, StringComparer.Ordinal).Order(StringComparer.Ordinal).ToArray();

        Assert.True(
            missingInTs.Length == 0 && orphanInTs.Length == 0,
            $"IPC event drift detected.\nMissing in TS IpcEventNames: [{string.Join(", ", missingInTs)}]\nOrphan in TS IpcEventNames: [{string.Join(", ", orphanInTs)}]");

        string appSourceDir = Path.Combine(repoRoot, "src", "Senda.Application");
        string desktopSourceDir = Path.Combine(repoRoot, "src", "Senda.Desktop");
        string allCsSources = string.Join(
            "\n",
            Directory.EnumerateFiles(appSourceDir, "*.cs", SearchOption.AllDirectories)
                .Concat(Directory.EnumerateFiles(desktopSourceDir, "*.cs", SearchOption.AllDirectories))
                .Select(File.ReadAllText));

        foreach ((string fieldName, string eventValue) in csharpEvents)
        {
            Assert.True(
                allCsSources.Contains($"IpcEventNames.{fieldName}", StringComparison.Ordinal),
                $"Push event constant 'IpcEventNames.{fieldName}' ('{eventValue}') is not referenced anywhere in Senda.Application or Senda.Desktop.");
        }
    }

    [Fact]
    public void PublicContracts_ShouldHaveUniqueCamelCaseJsonPropertyNames()
    {
        Assembly contractsAssembly = typeof(BootstrapDto).Assembly;
        Type[] dtoTypes = contractsAssembly
            .GetExportedTypes()
            .Where(t => t.Namespace == "Senda.Application.Contracts" &&
                        !t.IsEnum &&
                        !t.IsInterface &&
                        !t.IsAbstract)
            .OrderBy(t => t.FullName, StringComparer.Ordinal)
            .ToArray();

        Assert.NotEmpty(dtoTypes);

        var violations = new List<string>();
        foreach (Type type in dtoTypes)
        {
            var seenNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            PropertyInfo[] properties = type.GetProperties(BindingFlags.Public | BindingFlags.Instance);

            foreach (PropertyInfo prop in properties)
            {
                if (prop.GetCustomAttribute<JsonIgnoreAttribute>() is { Condition: JsonIgnoreCondition.Always })
                {
                    continue;
                }

                string jsonName = prop.GetCustomAttribute<JsonPropertyNameAttribute>()?.Name
                    ?? IpcJsonSerialization.Options.PropertyNamingPolicy!.ConvertName(prop.Name);

                if (!seenNames.Add(jsonName))
                {
                    violations.Add($"{type.Name}.{prop.Name} collides on JSON name '{jsonName}'");
                }
            }
        }

        Assert.True(
            violations.Count == 0,
            $"Duplicate case-insensitive camelCase JSON properties found:\n{string.Join("\n", violations)}");
    }

    private static string FindRepositoryRoot()
    {
        var current = new DirectoryInfo(AppContext.BaseDirectory);
        while (current is not null)
        {
            if (File.Exists(Path.Combine(current.FullName, "Senda.slnx")))
            {
                return current.FullName;
            }

            current = current.Parent;
        }

        throw new DirectoryNotFoundException($"Could not locate Senda.slnx starting from '{AppContext.BaseDirectory}'.");
    }

    private static HashSet<string> ParseRpcMethodMapKeys(string tsContent)
    {
        Match blockMatch = RpcMethodMapRegex().Match(tsContent);
        Assert.True(blockMatch.Success, "Could not find 'export interface RpcMethodMap' block in types.ts.");

        string block = ExtractBraceBlock(tsContent, blockMatch.Index + blockMatch.Length - 1);
        var keys = new HashSet<string>(StringComparer.Ordinal);
        foreach (Match match in MethodKeyRegex().Matches(block))
        {
            keys.Add(match.Groups[1].Value);
        }

        return keys;
    }

    private static HashSet<string> ParseIpcEventNamesValues(string tsContent)
    {
        Match blockMatch = IpcEventNamesRegex().Match(tsContent);
        Assert.True(blockMatch.Success, "Could not find 'export const IpcEventNames' block in types.ts.");

        string block = ExtractBraceBlock(tsContent, blockMatch.Index + blockMatch.Length - 1);
        var values = new HashSet<string>(StringComparer.Ordinal);
        foreach (Match match in EventValueRegex().Matches(block))
        {
            values.Add(match.Groups[1].Value);
        }

        return values;
    }

    private static string ExtractBraceBlock(string text, int openBraceIndex)
    {
        int depth = 0;
        for (int i = openBraceIndex; i < text.Length; i++)
        {
            if (text[i] == '{')
            {
                depth++;
            }
            else if (text[i] == '}')
            {
                depth--;
                if (depth == 0)
                {
                    return text.Substring(openBraceIndex + 1, i - openBraceIndex - 1);
                }
            }
        }

        throw new FormatException("Unbalanced braces while parsing TypeScript contract block.");
    }

    private static T CreateProxy<T>() where T : class
        => DispatchProxy.Create<T, NoOpProxy>();

    [SuppressMessage("Performance", "CA1852:Seal internal types", Justification = "DispatchProxy requires a non-sealed base class to generate a runtime proxy subtype.")]
    private class NoOpProxy : DispatchProxy
    {
        protected override object? Invoke(MethodInfo? targetMethod, object?[]? args)
            => throw new NotSupportedException($"Unexpected call to '{targetMethod?.Name}' during contract discovery.");
    }

    [GeneratedRegex(@"export\s+interface\s+RpcMethodMap\s*\{", RegexOptions.CultureInvariant)]
    private static partial Regex RpcMethodMapRegex();

    [GeneratedRegex(@"^\s*'([^']+)'\s*:\s*\{", RegexOptions.Multiline | RegexOptions.CultureInvariant)]
    private static partial Regex MethodKeyRegex();

    [GeneratedRegex(@"export\s+const\s+IpcEventNames\s*=\s*\{", RegexOptions.CultureInvariant)]
    private static partial Regex IpcEventNamesRegex();

    [GeneratedRegex(@":\s*'([^']+)'", RegexOptions.CultureInvariant)]
    private static partial Regex EventValueRegex();
}
