using System.Text.RegularExpressions;
using Senda.Core.Domain;

namespace Senda.Core.Variables;

public sealed record VariableResolutionResult(
    string Value,
    VariableResolutionReport Report);

public interface IVariableResolver
{
    VariableResolutionResult Resolve(string template, VariableScopeChain scopes);
}

public sealed partial class VariableResolver : IVariableResolver
{
    private const int DefaultMaxDepth = 10;
    private readonly int _maxDepth;

    public VariableResolver(int maxDepth = DefaultMaxDepth)
    {
        ArgumentOutOfRangeException.ThrowIfLessThan(maxDepth, 1);
        _maxDepth = maxDepth;
    }

    [GeneratedRegex(@"\{\{\s*([^{}]+?)\s*\}\}")]
    private static partial Regex VariableTokenRegex();

    public VariableResolutionResult Resolve(string template, VariableScopeChain scopes)
    {
        ArgumentNullException.ThrowIfNull(template);
        ArgumentNullException.ThrowIfNull(scopes);

        var accumulator = new ResolutionAccumulator();
        string resolved = ResolveInternal(template, scopes, new HashSet<string>(StringComparer.Ordinal), 0, accumulator);

        return new VariableResolutionResult(resolved, accumulator.BuildReport());
    }

    internal string ResolveWithAccumulator(
        string template,
        VariableScopeChain scopes,
        ResolutionAccumulator accumulator)
    {
        return ResolveInternal(template, scopes, new HashSet<string>(StringComparer.Ordinal), 0, accumulator);
    }

    private string ResolveInternal(
        string template,
        VariableScopeChain scopes,
        HashSet<string> activeStack,
        int depth,
        ResolutionAccumulator accumulator)
    {
        if (string.IsNullOrEmpty(template) || !template.Contains("{{", StringComparison.Ordinal))
        {
            return template;
        }

        return VariableTokenRegex().Replace(template, match =>
        {
            string key = match.Groups[1].Value;

            if (!scopes.TryResolve(key, out ResolvedScopeEntry? entry) || entry is null)
            {
                accumulator.AddUnresolved(key);
                return match.Value;
            }

            if (depth >= _maxDepth || !activeStack.Add(key))
            {
                accumulator.AddCyclic(key);
                return match.Value;
            }

            try
            {
                string nestedValue = ResolveInternal(entry.Value, scopes, activeStack, depth + 1, accumulator);
                accumulator.AddResolved(entry, nestedValue);
                return nestedValue;
            }
            finally
            {
                activeStack.Remove(key);
            }
        });
    }

    internal sealed class ResolutionAccumulator
    {
        private readonly Dictionary<string, ResolvedVariableInfo> _resolved = new(StringComparer.Ordinal);
        private readonly HashSet<string> _unresolved = new(StringComparer.Ordinal);
        private readonly HashSet<string> _cyclic = new(StringComparer.Ordinal);

        public void AddResolved(ResolvedScopeEntry entry, string finalValue)
        {
            string? preview = entry.IsSecret ? "***" : finalValue;
            _resolved[entry.Key] = new ResolvedVariableInfo(
                entry.Key,
                entry.Layer,
                entry.IsSecret,
                preview);
        }

        public void AddUnresolved(string key) => _unresolved.Add(key);

        public void AddCyclic(string key) => _cyclic.Add(key);

        public VariableResolutionReport BuildReport()
        {
            return new VariableResolutionReport
            {
                ResolvedVariables = [.. _resolved.Values],
                UnresolvedVariables = [.. _unresolved],
                CyclicVariables = [.. _cyclic]
            };
        }
    }
}