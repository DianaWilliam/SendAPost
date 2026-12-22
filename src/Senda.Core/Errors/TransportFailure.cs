namespace Senda.Core.Errors;

public enum TransportFailureKind
{
    DnsError,
    ConnectionRefused,
    TlsError,
    NetworkError,
    Timeout,
    Canceled,
    InvalidRequest,
    Unknown
}

public sealed record TransportFailure(
    TransportFailureKind Kind,
    string Message,
    string? Detail = null);
