using Senda.Application.Contracts;
using Senda.Application.Ipc;
using Senda.Core.Domain;
using Senda.Persistence.Repositories;
using Senda.Runner.Models;

namespace Senda.Application.Services;

public static class RunnerStepRuleParser
{
    public static AssertionRule[] ParseAssertions(IReadOnlyList<RunnerAssertionRuleDto>? dtos, int stepIndex)
    {
        if (dtos is null || dtos.Count == 0)
        {
            return [];
        }

        var rules = new AssertionRule[dtos.Count];
        for (int i = 0; i < dtos.Count; i++)
        {
            RunnerAssertionRuleDto dto = dtos[i]
                ?? throw new ApplicationErrorException(
                    IpcErrorCodes.InvalidParams,
                    $"Assertion at step {stepIndex}, index {i} cannot be null.");

            if (!Enum.TryParse(dto.Kind, ignoreCase: true, out AssertionKind kind) ||
                !Enum.IsDefined(kind))
            {
                throw new ApplicationErrorException(
                    IpcErrorCodes.InvalidParams,
                    $"Invalid assertion kind '{dto.Kind}' at step {stepIndex}, index {i}.");
            }

            rules[i] = new AssertionRule
            {
                Name = dto.Name,
                Kind = kind,
                Target = dto.Target,
                ExpectedValue = dto.ExpectedValue,
                ExpectedInt = dto.ExpectedInt,
                MinInt = dto.MinInt,
                MaxInt = dto.MaxInt,
                MaxDurationMs = dto.MaxDurationMs,
                IgnoreCase = dto.IgnoreCase
            };
        }

        return rules;
    }

    public static ExtractionRule[] ParseExtractions(IReadOnlyList<RunnerExtractionRuleDto>? dtos, int stepIndex)
    {
        if (dtos is null || dtos.Count == 0)
        {
            return [];
        }

        var rules = new ExtractionRule[dtos.Count];
        for (int i = 0; i < dtos.Count; i++)
        {
            RunnerExtractionRuleDto dto = dtos[i]
                ?? throw new ApplicationErrorException(
                    IpcErrorCodes.InvalidParams,
                    $"Extraction at step {stepIndex}, index {i} cannot be null.");

            if (string.IsNullOrWhiteSpace(dto.JsonPath) || string.IsNullOrWhiteSpace(dto.VariableKey))
            {
                throw new ApplicationErrorException(
                    IpcErrorCodes.InvalidParams,
                    $"Extraction at step {stepIndex}, index {i} requires both 'jsonPath' and 'variableKey'.");
            }

            rules[i] = new ExtractionRule(
                dto.JsonPath.Trim(),
                dto.VariableKey.Trim(),
                dto.IsSecret,
                dto.FailIfMissing);
        }

        return rules;
    }

    public static RequestDefinition FindRequestOrThrow(WorkspaceSnapshot workspace, string requestId)
    {
        ArgumentNullException.ThrowIfNull(workspace);

        if (string.IsNullOrWhiteSpace(requestId))
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Request ID cannot be empty.");
        }

        PersistedItem<RequestDefinition>? found = workspace.Requests
            .FirstOrDefault(r => string.Equals(r.Value.Id, requestId.Trim(), StringComparison.Ordinal));

        if (found is null)
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.NotFound,
                $"Request '{requestId}' was not found in the active workspace.");
        }

        return found.Value;
    }

    public static string ToStatusName(RunStatus status) => status switch
    {
        RunStatus.Completed => "completed",
        RunStatus.Canceled => "canceled",
        RunStatus.Failed => "failed",
        _ => "failed"
    };
}
