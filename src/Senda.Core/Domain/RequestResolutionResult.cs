namespace Senda.Core.Domain;

public abstract record RequestResolutionResult
{
    private protected RequestResolutionResult()
    {
    }

    public abstract VariableResolutionReport Report { get; }
}

public sealed record RequestResolutionSuccess(
    ResolvedHttpRequest Request) : RequestResolutionResult
{
    public override VariableResolutionReport Report => Request.ResolutionReport;
}

public sealed record RequestResolutionFailure(
    string ErrorMessage,
    string? ResolvedUrlAttempt,
    VariableResolutionReport ResolutionReport) : RequestResolutionResult
{
    public override VariableResolutionReport Report => ResolutionReport;
}
