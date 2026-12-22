using System.Text.RegularExpressions;
using Senda.Core.Domain;

namespace Senda.Core.Variables;

public sealed record VariableResolutionResult(
    string Value,
    VariableResolutionReport Report);

public interface IVariableResolver
{
    VariableResolutionResult Resolve(string input, VariableScopeChain scopes);
}

public sealed partial class VariableResolver : IVariableResolver
{
    private const int DefaultMaxDepth = 10;
    private readonly int _maxDepth;
    private readonly IDynamicVariableProvider _dynamicVariableProvider;

    public VariableResolver(
        int maxDepth = DefaultMaxDepth,
        IDynamicVariableProvider? dynamicVariableProvider = null)
    {
        ArgumentOutOfRangeException.ThrowIfLessThan(maxDepth, 1);
        _maxDepth = maxDepth;
        _dynamicVariableProvider = dynamicVariableProvider ?? new SystemDynamicVariableProvider();
    }

    [GeneratedRegex(@"\{\{\s*([^{}]+?)\s*\}\}")]
    private static partial Regex VariableTokenRegex();

    public VariableResolutionResult Resolve(string input, VariableScopeChain scopes)
    {
        ArgumentNullException.ThrowIfNull(input);
        ArgumentNullException.ThrowIfNull(scopes);

        var accumulator = new ResolutionAccumulator();
        (string resolved, _) = ResolveInternal(input, scopes, new HashSet<string>(StringComparer.Ordinal), 0, accumulator);

        return new VariableResolutionResult(resolved, accumulator.BuildReport());
    }

    private (string Value, bool ContainsSecret) ResolveInternal(
        string template,
        VariableScopeChain scopes,
        HashSet<string> activeStack,
        int depth,
        ResolutionAccumulator accumulator)
    {
        if (string.IsNullOrEmpty(template) || !template.Contains("{{", StringComparison.Ordinal))
        {
            return (template, false);
        }

        bool anySecret = false;

        string resolvedText = VariableTokenRegex().Replace(template, match =>
        {
            string key = match.Groups[1].Value;

            if (key.StartsWith('$'))
            {
                if (_dynamicVariableProvider.TryResolve(key, out string dynamicValue))
                {
                    accumulator.AddDynamicResolved(key, dynamicValue);
                    return dynamicValue;
                }

                accumulator.AddUnresolved(key);
                return match.Value;
            }

            if (!scopes.TryResolve(key, out ResolvedScopeEntry? entry) || entry is null)
            {
                accumulator.AddUnresolved(key);
                return match.Value;
            }

            if (activeStack.Contains(key))
            {
                accumulator.AddCyclic(key);
                return match.Value;
            }

            if (depth >= _maxDepth)
            {
                accumulator.AddMaxDepthExceeded(key);
                return match.Value;
            }

            activeStack.Add(key);

            try
            {
                (string nestedValue, bool nestedContainsSecret) = ResolveInternal(
                    entry.Value,
                    scopes,
                    activeStack,
                    depth + 1,
                    accumulator);

                bool effectiveIsSecret = entry.IsSecret || nestedContainsSecret;
                if (effectiveIsSecret)
                {
                    anySecret = true;
                }

                accumulator.AddResolved(entry, nestedValue, effectiveIsSecret);
                return nestedValue;
            }
            finally
            {
                activeStack.Remove(key);
            }
        });

        return (resolvedText, anySecret);
    }

    private sealed class ResolutionAccumulator
    {
        private readonly Dictionary<string, ResolvedVariableInfo> _resolved = new(StringComparer.Ordinal);
        private readonly HashSet<string> _unresolved = new(StringComparer.Ordinal);
        private readonly HashSet<string> _cyclic = new(StringComparer.Ordinal);
        private readonly HashSet<string> _maxDepthExceeded = new(StringComparer.Ordinal);

        public void AddResolved(ResolvedScopeEntry entry, string finalValue, bool isSecret)
        {
            bool effectiveIsSecret = isSecret;
            if (_resolved.TryGetValue(entry.Key, out ResolvedVariableInfo? existing) && existing.IsSecret)
            {
                effectiveIsSecret = true;
            }

            string? preview = effectiveIsSecret ? "***" : finalValue;
            _resolved[entry.Key] = new ResolvedVariableInfo(
                entry.Key,
                entry.Layer,
                effectiveIsSecret,
                preview);
        }

        public void AddDynamicResolved(string key, string value)
        {
            _resolved[key] = new ResolvedVariableInfo(
                key,
                VariableLayer.Runtime,
                IsSecret: false,
                ResolvedValuePreview: value,
                IsDynamic: true);
        }

        public void AddUnresolved(string key) => _unresolved.Add(key);

        public void AddCyclic(string key) => _cyclic.Add(key);

        public void AddMaxDepthExceeded(string key) => _maxDepthExceeded.Add(key);

        public VariableResolutionReport BuildReport()
        {
            return new VariableResolutionReport
            {
                ResolvedVariables = [.. _resolved.Values],
                UnresolvedVariables = [.. _unresolved],
                CyclicVariables = [.. _cyclic],
                MaxDepthExceededVariables = [.. _maxDepthExceeded]
            };
        }
    }
}
