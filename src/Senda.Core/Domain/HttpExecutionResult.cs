using Senda.Core.Errors;

namespace Senda.Core.Domain;

public abstract record HttpExecutionResult
{
    private protected HttpExecutionResult()
    {
    }
}

public sealed record HttpExecutionSuccess(
    HttpResponseSnapshot Response) : HttpExecutionResult;

public sealed record HttpExecutionFailure(
    TransportFailure Failure,
    DateTimeOffset StartedAtUtc,
    TimeSpan Elapsed) : HttpExecutionResult;
