using Senda.Application.Contracts;
using Senda.Application.State;
using Senda.Core.Domain;
using Senda.Core.Variables;

namespace Senda.Application.Services;

public interface IVariableInspectionService
{
    InspectVariablesResultDto Inspect(string? environmentIdOverride = null);
}

public sealed class VariableInspectionService : IVariableInspectionService
{
    private readonly IWorkspaceSession _session;
    private readonly IVariableResolver _variableResolver;

    public VariableInspectionService(
        IWorkspaceSession session,
        IVariableResolver variableResolver)
    {
        ArgumentNullException.ThrowIfNull(session);
        ArgumentNullException.ThrowIfNull(variableResolver);

        _session = session;
        _variableResolver = variableResolver;
    }

    public InspectVariablesResultDto Inspect(string? environmentIdOverride = null)
    {
        WorkspaceScopeSnapshot snapshot = _session.CaptureScopeSnapshot(environmentIdOverride);
        VariableScopeChain scopes = snapshot.ScopeChain;
        string? effectiveEnvId = snapshot.EffectiveEnvironmentId;

        var variablesByKey = new SortedDictionary<string, List<LayerSnapshot>>(StringComparer.Ordinal);

        CollectDefinitions(variablesByKey, VariableLayer.Global, snapshot.GlobalConfig.Variables);

        if (snapshot.Workspace is not null)
        {
            CollectDefinitions(variablesByKey, VariableLayer.Workspace, snapshot.Workspace.Config.Variables);

            if (snapshot.EffectiveEnvironment is not null)
            {
                CollectDefinitions(variablesByKey, VariableLayer.Environment, snapshot.EffectiveEnvironment.Variables);
            }
        }

        if (snapshot.RuntimeVariables.Count > 0)
        {
            foreach (KeyValuePair<string, VariableValue> pair in snapshot.RuntimeVariables)
            {
                AddOrReplaceLayerEntry(
                    variablesByKey,
                    pair.Key,
                    new LayerSnapshot(VariableLayer.Runtime, pair.Value.Value, pair.Value.IsSecret));
            }
        }

        var inspected = new List<InspectedVariableDto>(variablesByKey.Count);
        foreach (KeyValuePair<string, List<LayerSnapshot>> pair in variablesByKey)
        {
            List<LayerSnapshot> layers = pair.Value;
            LayerSnapshot effective = layers[^1];

            (bool effectiveIsSecret, string previewValue) = ComputeEffectivePreview(effective, scopes);

            VariableLayerEntryDto[] layerDtos = layers
                .Select(l => new VariableLayerEntryDto(
                    l.Layer.ToString(),
                    l.IsSecret,
                    l.IsSecret ? "***" : l.RawValue))
                .ToArray();

            inspected.Add(new InspectedVariableDto(
                pair.Key,
                effective.Layer.ToString(),
                effectiveIsSecret,
                previewValue,
                layerDtos));
        }

        return new InspectVariablesResultDto(effectiveEnvId, inspected);
    }

    private (bool IsSecret, string Preview) ComputeEffectivePreview(
        LayerSnapshot effective,
        VariableScopeChain scopes)
    {
        if (effective.IsSecret)
        {
            return (true, "***");
        }

        if (!effective.RawValue.Contains("{{", StringComparison.Ordinal))
        {
            return (false, effective.RawValue);
        }

        VariableResolutionResult resolution = _variableResolver.Resolve(effective.RawValue, scopes);
        bool touchesSecret = resolution.Report.ResolvedVariables.Any(v => v.IsSecret);

        return touchesSecret
            ? (true, "***")
            : (false, resolution.Value);
    }

    private static void CollectDefinitions(
        SortedDictionary<string, List<LayerSnapshot>> target,
        VariableLayer layer,
        IReadOnlyList<VariableDefinition> definitions)
    {
        foreach (VariableDefinition definition in definitions)
        {
            if (!definition.Enabled || string.IsNullOrEmpty(definition.Key))
            {
                continue;
            }

            AddOrReplaceLayerEntry(
                target,
                definition.Key,
                new LayerSnapshot(layer, definition.Value, definition.IsSecret));
        }
    }

    private static void AddOrReplaceLayerEntry(
        SortedDictionary<string, List<LayerSnapshot>> target,
        string key,
        LayerSnapshot snapshot)
    {
        if (!target.TryGetValue(key, out List<LayerSnapshot>? entries))
        {
            entries = [];
            target[key] = entries;
        }

        int existingIndex = entries.FindIndex(e => e.Layer == snapshot.Layer);
        if (existingIndex >= 0)
        {
            entries[existingIndex] = snapshot;
        }
        else
        {
            entries.Add(snapshot);
        }
    }

    private sealed record LayerSnapshot(
        VariableLayer Layer,
        string RawValue,
        bool IsSecret);
}
