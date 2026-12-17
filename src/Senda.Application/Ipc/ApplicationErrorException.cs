namespace Senda.Application.Ipc;

public static class IpcErrorCodes
{
    public const string ParseError = "PARSE_ERROR";
    public const string InvalidRequest = "INVALID_REQUEST";
    public const string MethodNotFound = "METHOD_NOT_FOUND";
    public const string InvalidParams = "INVALID_PARAMS";
    public const string WorkspaceNotOpen = "WORKSPACE_NOT_OPEN";
    public const string NotFound = "NOT_FOUND";
    public const string Conflict = "CONFLICT";
    public const string NotSupported = "NOT_SUPPORTED";
    public const string InternalError = "INTERNAL_ERROR";
}

public sealed class ApplicationErrorException : Exception
{
    public ApplicationErrorException()
        : base("An application error occurred.")
    {
        Code = IpcErrorCodes.InternalError;
    }

    public ApplicationErrorException(string message)
        : base(message)
    {
        Code = IpcErrorCodes.InternalError;
    }

    public ApplicationErrorException(string message, Exception innerException)
        : base(message, innerException)
    {
        Code = IpcErrorCodes.InternalError;
    }

    public ApplicationErrorException(
        string code,
        string message,
        object? details = null,
        Exception? innerException = null)
        : base(message, innerException)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(code);
        Code = code;
        Details = details;
    }

    public string Code { get; }
    public object? Details { get; }
}
