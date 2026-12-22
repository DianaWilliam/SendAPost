using Senda.Application.Contracts;
using Senda.Application.Services;

namespace Senda.Application.Ipc.Modules;

public sealed class TerminalIpcModule : IIpcHandlerModule
{
    private readonly ITerminalService? _terminalService;

    public TerminalIpcModule(ITerminalService? terminalService)
    {
        _terminalService = terminalService;
    }

    public void RegisterHandlers(IpcHandlerRegistry registry)
    {
        ArgumentNullException.ThrowIfNull(registry);

        registry.Register<ExecuteTerminalCommandParams>("terminal.execute", async (p, ct) =>
            await RequireTerminalService().ExecuteAsync(p, ct).ConfigureAwait(false));

        registry.RegisterSync<CancelTerminalCommandParams>("terminal.cancel", p =>
            RequireTerminalService().Cancel(p));

        registry.Register("terminal.getGitStatus", async ct =>
            await RequireTerminalService().GetGitStatusAsync(ct).ConfigureAwait(false));
    }

    private ITerminalService RequireTerminalService()
    {
        if (_terminalService is null)
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.NotSupported,
                "Terminal service is not configured.");
        }

        return _terminalService;
    }
}
