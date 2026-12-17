namespace Senda.Application.Contracts;

public sealed record InspectVariablesParams(string? EnvironmentId = null);

public sealed record VariableLayerEntryDto(
    string Layer,
    bool IsSecret,
    string PreviewValue);

public sealed record InspectedVariableDto(
    string Key,
    string EffectiveLayer,
    bool IsSecret,
    string PreviewValue,
    IReadOnlyList<VariableLayerEntryDto> Layers);

public sealed record InspectVariablesResultDto(
    string? ActiveEnvironmentId,
    IReadOnlyList<InspectedVariableDto> Variables);

public sealed record SetRuntimeVariableParams(
    string Key,
    string Value,
    bool IsSecret = false);

public sealed record SetRuntimeVariableResultDto(bool Updated);

public sealed record RemoveRuntimeVariableParams(string Key);

public sealed record RemoveRuntimeVariableResultDto(bool Removed);

public sealed record ClearRuntimeVariablesResultDto(bool Cleared);
