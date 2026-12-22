using System.Text.Json;

namespace Senda.Application.Ipc;

public interface IIpcHandlerModule
{
    void RegisterHandlers(IpcHandlerRegistry registry);
}

public sealed class IpcHandlerRegistry
{
    private readonly Dictionary<string, Func<JsonElement?, CancellationToken, Task<object?>>> _handlers =
        new(StringComparer.Ordinal);

    public IpcHandlerRegistry Register(
        string method,
        Func<CancellationToken, Task<object?>> handler)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(method);
        ArgumentNullException.ThrowIfNull(handler);

        AddHandler(method, (_, ct) => handler(ct));
        return this;
    }

    public IpcHandlerRegistry RegisterSync(
        string method,
        Func<object?> handler)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(method);
        ArgumentNullException.ThrowIfNull(handler);

        AddHandler(method, (_, _) => Task.FromResult(handler()));
        return this;
    }

    public IpcHandlerRegistry Register<TParams>(
        string method,
        Func<TParams, CancellationToken, Task<object?>> handler)
        where TParams : class
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(method);
        ArgumentNullException.ThrowIfNull(handler);

        AddHandler(method, (p, ct) => handler(DeserializeRequired<TParams>(p), ct));
        return this;
    }

    public IpcHandlerRegistry RegisterSync<TParams>(
        string method,
        Func<TParams, object?> handler)
        where TParams : class
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(method);
        ArgumentNullException.ThrowIfNull(handler);

        AddHandler(method, (p, _) => Task.FromResult(handler(DeserializeRequired<TParams>(p))));
        return this;
    }

    public IpcHandlerRegistry RegisterOptional<TParams>(
        string method,
        Func<TParams> fallbackFactory,
        Func<TParams, CancellationToken, Task<object?>> handler)
        where TParams : class
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(method);
        ArgumentNullException.ThrowIfNull(fallbackFactory);
        ArgumentNullException.ThrowIfNull(handler);

        AddHandler(method, (p, ct) => handler(DeserializeOptional(p, fallbackFactory()), ct));
        return this;
    }

    public IpcHandlerRegistry RegisterOptionalSync<TParams>(
        string method,
        Func<TParams> fallbackFactory,
        Func<TParams, object?> handler)
        where TParams : class
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(method);
        ArgumentNullException.ThrowIfNull(fallbackFactory);
        ArgumentNullException.ThrowIfNull(handler);

        AddHandler(method, (p, _) => Task.FromResult(handler(DeserializeOptional(p, fallbackFactory()))));
        return this;
    }

    public Dictionary<string, Func<JsonElement?, CancellationToken, Task<object?>>> Build()
        => new(_handlers, StringComparer.Ordinal);

    private void AddHandler(
        string method,
        Func<JsonElement?, CancellationToken, Task<object?>> handler)
    {
        if (!_handlers.TryAdd(method, handler))
        {
            throw new InvalidOperationException($"IPC handler for method '{method}' is already registered.");
        }
    }

    private static T DeserializeRequired<T>(JsonElement? paramsElement)
        where T : class
    {
        if (paramsElement is null ||
            paramsElement.Value.ValueKind is JsonValueKind.Null or JsonValueKind.Undefined)
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.InvalidParams,
                $"Missing required parameters for '{typeof(T).Name}'.");
        }

        T? value = paramsElement.Value.Deserialize<T>(IpcJsonSerialization.Options);
        if (value is null)
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.InvalidParams,
                $"Invalid parameters for '{typeof(T).Name}'.");
        }

        return value;
    }

    private static T DeserializeOptional<T>(JsonElement? paramsElement, T fallback)
        where T : class
    {
        if (paramsElement is null ||
            paramsElement.Value.ValueKind is JsonValueKind.Null or JsonValueKind.Undefined)
        {
            return fallback;
        }

        T? value = paramsElement.Value.Deserialize<T>(IpcJsonSerialization.Options);
        return value ?? fallback;
    }
}
