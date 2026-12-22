using Senda.Core.Domain;

namespace Senda.Core.Variables;

public sealed record VariableValue(
    string Value,
    bool IsSecret = false);

public sealed record ResolvedScopeEntry(
    string Key,
    string Value,
    VariableLayer Layer,
    bool IsSecret);

public sealed class VariableScopeChain
{
    private const int LayerCount = 6;
    private readonly IReadOnlyDictionary<string, VariableValue>?[] _layers;

    public static VariableScopeChain Empty { get; } = new(new IReadOnlyDictionary<string, VariableValue>?[LayerCount]);

    private VariableScopeChain(IReadOnlyDictionary<string, VariableValue>?[] layers)
    {
        _layers = layers;
    }

    public VariableScopeChain WithLayer(
        VariableLayer layer,
        IReadOnlyDictionary<string, VariableValue> values)
    {
        ArgumentNullException.ThrowIfNull(values);

        var copy = (IReadOnlyDictionary<string, VariableValue>?[])_layers.Clone();
        copy[(int)layer] = new Dictionary<string, VariableValue>(values, StringComparer.Ordinal);
        return new VariableScopeChain(copy);
    }

    public VariableScopeChain WithLayer(
        VariableLayer layer,
        IReadOnlyList<VariableDefinition> definitions)
    {
        ArgumentNullException.ThrowIfNull(definitions);

        var values = new Dictionary<string, VariableValue>(StringComparer.Ordinal);
        foreach (VariableDefinition definition in definitions)
        {
            if (!definition.Enabled || string.IsNullOrEmpty(definition.Key))
            {
                continue;
            }

            values[definition.Key] = new VariableValue(definition.Value, definition.IsSecret);
        }

        return WithLayer(layer, values);
    }

    public bool TryResolve(string key, out ResolvedScopeEntry? entry)
    {
        for (int i = LayerCount - 1; i >= 0; i--)
        {
            var layerDict = _layers[i];
            if (layerDict is not null && layerDict.TryGetValue(key, out VariableValue? value))
            {
                entry = new ResolvedScopeEntry(
                    key,
                    value.Value,
                    (VariableLayer)i,
                    value.IsSecret);
                return true;
            }
        }

        entry = null;
        return false;
    }

    public VariableScopeChain WithMaskedSecrets(string mask = "***")
    {
        ArgumentNullException.ThrowIfNull(mask);

        var copy = new IReadOnlyDictionary<string, VariableValue>?[LayerCount];

        for (int i = 0; i < LayerCount; i++)
        {
            var layerDict = _layers[i];
            if (layerDict is null)
            {
                continue;
            }

            var masked = new Dictionary<string, VariableValue>(layerDict.Count, StringComparer.Ordinal);
            foreach (KeyValuePair<string, VariableValue> pair in layerDict)
            {
                masked[pair.Key] = pair.Value.IsSecret
                    ? new VariableValue(mask, IsSecret: true)
                    : pair.Value;
            }

            copy[i] = masked;
        }

        return new VariableScopeChain(copy);
    }
}
