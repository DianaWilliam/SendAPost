using System.Diagnostics.CodeAnalysis;
using Senda.Application.Caching;
using Senda.Application.Contracts;
using Senda.Application.Ipc;
using Senda.Application.State;
using Senda.Core.Curl;
using Senda.Core.Domain;
using Senda.Core.Errors;
using Senda.Core.Http;
using Senda.Core.Variables;
using Senda.Persistence.FileSystem;

namespace Senda.Application.Execution;

public interface IRequestExecutionService
{
    PreviewResolveResultDto PreviewResolve(PreviewResolveParams request);

    Task<ExecuteRequestResultDto> ExecuteAsync(
        ExecuteRequestParams request,
        CancellationToken cancellationToken = default);

    CancelExecutionResultDto Cancel(CancelExecutionParams request);

    GetResponseBodyResultDto GetResponseBody(GetResponseBodyParams query);

    ImportCurlResultDto ImportCurl(ImportCurlParams request);

    ExportCurlResultDto ExportCurl(ExportCurlParams request);
}

public sealed class RequestExecutionService : IRequestExecutionService
{
    private const int DefaultMaxInlineBodyBytes = 1024 * 1024;
    private const int DefaultBodyChunkSize = 256 * 1024;
    private const int BinaryProbeMaxBytes = 8192;

    private readonly IWorkspaceSession _session;
    private readonly IRequestResolver _requestResolver;
    private readonly IHttpExecutor _httpExecutor;
    private readonly IResponseStore _responseStore;
    private readonly IExecutionTracker _executionTracker;
    private readonly ICurlImporter _curlImporter;
    private readonly ICurlExporter _curlExporter;
    private readonly int _maxInlineBodyBytes;

    public RequestExecutionService(
        IWorkspaceSession session,
        IRequestResolver requestResolver,
        IHttpExecutor httpExecutor,
        IResponseStore responseStore,
        IExecutionTracker executionTracker,
        int maxInlineBodyBytes = DefaultMaxInlineBodyBytes,
        ICurlImporter? curlImporter = null,
        ICurlExporter? curlExporter = null)
    {
        ArgumentNullException.ThrowIfNull(session);
        ArgumentNullException.ThrowIfNull(requestResolver);
        ArgumentNullException.ThrowIfNull(httpExecutor);
        ArgumentNullException.ThrowIfNull(responseStore);
        ArgumentNullException.ThrowIfNull(executionTracker);
        ArgumentOutOfRangeException.ThrowIfLessThan(maxInlineBodyBytes, 1);

        _session = session;
        _requestResolver = requestResolver;
        _httpExecutor = httpExecutor;
        _responseStore = responseStore;
        _executionTracker = executionTracker;
        _maxInlineBodyBytes = maxInlineBodyBytes;
        _curlImporter = curlImporter ?? new CurlImporter();
        _curlExporter = curlExporter ?? new CurlExporter();
    }

    public PreviewResolveResultDto PreviewResolve(PreviewResolveParams request)
    {
        ArgumentNullException.ThrowIfNull(request);
        ArgumentNullException.ThrowIfNull(request.Request);

        RequestDefinition definition = ContractMapper.ToDomain(request.Request);
        VariableScopeChain scopes = _session.BuildScopeChain(request.EnvironmentId);
        VariableScopeChain effectiveScopes = request.RevealSecrets ? scopes : scopes.WithMaskedSecrets();
        RequestResolutionResult resolution = _requestResolver.Resolve(definition, effectiveScopes);
        bool hasMaskedSecrets = !request.RevealSecrets &&
            resolution.Report.ResolvedVariables.Any(v => v.IsSecret);

        return resolution switch
        {
            RequestResolutionSuccess success => new PreviewResolveResultDto(
                true,
                success.Request.Method,
                success.Request.Url.AbsoluteUri,
                success.Request.Headers
                    .Select(h => new KeyValueEntryDto(h.Key, h.Value))
                    .ToArray(),
                null,
                ContractMapper.ToDto(success.Report),
                hasMaskedSecrets),

            RequestResolutionFailure failure => new PreviewResolveResultDto(
                false,
                null,
                failure.ResolvedUrlAttempt,
                [],
                failure.ErrorMessage,
                ContractMapper.ToDto(failure.Report),
                hasMaskedSecrets),

            _ => throw new InvalidOperationException($"Unexpected resolution result: '{resolution.GetType().Name}'.")
        };
    }

    public async Task<ExecuteRequestResultDto> ExecuteAsync(
        ExecuteRequestParams request,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(request);
        ArgumentNullException.ThrowIfNull(request.Request);

        string executionId = string.IsNullOrWhiteSpace(request.ExecutionId)
            ? Guid.NewGuid().ToString("N")
            : request.ExecutionId.Trim();

        RequestDefinition definition = ContractMapper.ToDomain(request.Request);
        TransportProfile profile = ResolveTransportProfile(definition, request.TransportOverride);
        VariableScopeChain scopes = _session.BuildScopeChain(request.EnvironmentId);

        RequestResolutionResult resolution = _requestResolver.Resolve(definition, scopes);
        VariableResolutionReportDto reportDto = ContractMapper.ToDto(resolution.Report);

        if (resolution is RequestResolutionFailure failure)
        {
            return new ExecuteRequestResultDto
            {
                ExecutionId = executionId,
                Outcome = "resolutionFailure",
                ResolutionError = failure.ErrorMessage,
                ResolvedUrlAttempt = failure.ResolvedUrlAttempt,
                ResolutionReport = reportDto
            };
        }

        var resolvedSuccess = (RequestResolutionSuccess)resolution;
        ResolvedHttpRequest resolvedRequest;

        try
        {
            resolvedRequest = ResolveWorkspaceMultipartPaths(resolvedSuccess.Request);
        }
        catch (Exception ex) when (ex is UnauthorizedAccessException or ArgumentException)
        {
            return new ExecuteRequestResultDto
            {
                ExecutionId = executionId,
                Outcome = "transportFailure",
                Failure = new TransportFailureDto(
                    TransportFailureKind.InvalidRequest.ToString(),
                    ex.Message,
                    null),
                ResolutionReport = reportDto
            };
        }

        using CancellationTokenSource linkedCts = _executionTracker.Register(executionId, cancellationToken);
        try
        {
            HttpExecutionResult executionResult = await _httpExecutor
                .ExecuteAsync(resolvedRequest, profile, linkedCts.Token)
                .ConfigureAwait(false);

            return executionResult switch
            {
                HttpExecutionSuccess success => BuildSuccessResult(executionId, success.Response, reportDto),
                HttpExecutionFailure transportFailure => new ExecuteRequestResultDto
                {
                    ExecutionId = executionId,
                    Outcome = "transportFailure",
                    Failure = new TransportFailureDto(
                        transportFailure.Failure.Kind.ToString(),
                        transportFailure.Failure.Message,
                        transportFailure.Failure.Detail),
                    ResolutionReport = reportDto
                },
                _ => throw new InvalidOperationException(
                    $"Unexpected HTTP execution result: '{executionResult.GetType().Name}'.")
            };
        }
        finally
        {
            _executionTracker.Complete(executionId, linkedCts);
        }
    }

    public CancelExecutionResultDto Cancel(CancelExecutionParams request)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (string.IsNullOrWhiteSpace(request.ExecutionId))
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Execution 'executionId' is required.");
        }

        bool canceled = _executionTracker.TryCancel(request.ExecutionId);
        return new CancelExecutionResultDto(canceled);
    }

    public GetResponseBodyResultDto GetResponseBody(GetResponseBodyParams query)
    {
        ArgumentNullException.ThrowIfNull(query);

        if (string.IsNullOrWhiteSpace(query.ResponseId))
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Response 'responseId' is required.");
        }

        if (query.Offset < 0)
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Parameter 'offset' cannot be negative.");
        }

        int maxLength = query.MaxLength ?? DefaultBodyChunkSize;
        if (maxLength <= 0)
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Parameter 'maxLength' must be greater than zero.");
        }

        if (!_responseStore.TryGet(query.ResponseId, out HttpResponseSnapshot? snapshot) || snapshot is null)
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.NotFound,
                $"Response '{query.ResponseId}' was not found or was evicted from cache.");
        }

        bool isBinary = IsBinaryResponse(snapshot);
        if (isBinary)
        {
            int totalBytes = snapshot.Body.Length;
            if (query.Offset >= totalBytes)
            {
                return new GetResponseBodyResultDto(
                    query.ResponseId,
                    true,
                    totalBytes,
                    totalBytes,
                    query.Offset,
                    0,
                    false,
                    null,
                    string.Empty);
            }

            int sliceLength = Math.Min(maxLength, totalBytes - query.Offset);
            ReadOnlySpan<byte> slice = snapshot.Body.Span.Slice(query.Offset, sliceLength);
            bool hasMore = query.Offset + sliceLength < totalBytes;

            return new GetResponseBodyResultDto(
                query.ResponseId,
                true,
                totalBytes,
                totalBytes,
                query.Offset,
                sliceLength,
                hasMore,
                null,
                Convert.ToBase64String(slice));
        }

        string text = snapshot.DecodeBodyAsText();
        if (query.Offset >= text.Length)
        {
            return new GetResponseBodyResultDto(
                query.ResponseId,
                false,
                snapshot.Body.Length,
                text.Length,
                query.Offset,
                0,
                false,
                string.Empty,
                null);
        }

        int textSliceLength = Math.Min(maxLength, text.Length - query.Offset);
        string textSlice = text.Substring(query.Offset, textSliceLength);
        bool textHasMore = query.Offset + textSliceLength < text.Length;

        return new GetResponseBodyResultDto(
            query.ResponseId,
            false,
            snapshot.Body.Length,
            text.Length,
            query.Offset,
            textSliceLength,
            textHasMore,
            textSlice,
            null);
    }

    public ImportCurlResultDto ImportCurl(ImportCurlParams request)
    {
        ArgumentNullException.ThrowIfNull(request);

        CurlImportResult result = _curlImporter.Import(request.CurlCommand ?? string.Empty);
        if (!result.IsSuccess || result.Request is null)
        {
            return new ImportCurlResultDto(
                false,
                null,
                result.Warnings,
                result.ErrorMessage ?? "Failed to import cURL command.");
        }

        RequestDefinition withFreshId = result.Request with { Id = Guid.NewGuid().ToString() };
        return new ImportCurlResultDto(
            true,
            ContractMapper.ToDto(withFreshId),
            result.Warnings,
            null);
    }

    public ExportCurlResultDto ExportCurl(ExportCurlParams request)
    {
        ArgumentNullException.ThrowIfNull(request);
        ArgumentNullException.ThrowIfNull(request.Request);

        RequestDefinition definition = ContractMapper.ToDomain(request.Request);
        VariableScopeChain scopes = _session.BuildScopeChain(request.EnvironmentId);

        CurlExportMode mode = string.Equals(request.Mode, "template", StringComparison.OrdinalIgnoreCase)
            ? CurlExportMode.Template
            : CurlExportMode.Resolved;
        CurlShellFormat format = string.Equals(request.Format, "powershell", StringComparison.OrdinalIgnoreCase)
            ? CurlShellFormat.PowerShell
            : CurlShellFormat.Bash;

        CurlExportResult exported = _curlExporter.Export(
            definition,
            scopes,
            new CurlExportOptions(mode, format, request.RevealSecrets));

        return new ExportCurlResultDto(
            exported.Command,
            ContractMapper.ToDto(exported.ResolutionReport),
            exported.Warnings);
    }

    private ExecuteRequestResultDto BuildSuccessResult(
        string executionId,
        HttpResponseSnapshot snapshot,
        VariableResolutionReportDto reportDto)
    {
        string responseId = _responseStore.Store(snapshot);
        bool isBinary = IsBinaryResponse(snapshot);
        bool bodyOmitted = isBinary || snapshot.Body.Length > _maxInlineBodyBytes;
        string? bodyText = bodyOmitted ? null : snapshot.DecodeBodyAsText();

        var summary = new ResponseSummaryDto
        {
            ResponseId = responseId,
            StatusCode = snapshot.StatusCode,
            ReasonPhrase = snapshot.ReasonPhrase,
            HttpVersion = snapshot.HttpVersion.ToString(),
            Headers = snapshot.Headers.Select(h => new KeyValueEntryDto(h.Key, h.Value)).ToArray(),
            ContentType = snapshot.ContentType,
            MediaType = snapshot.MediaType,
            Charset = snapshot.Charset,
            IsBinary = isBinary,
            BodyTruncated = snapshot.BodyTruncated,
            BodyOmitted = bodyOmitted,
            BodyText = bodyText,
            Metrics = new ResponseMetricsDto(
                snapshot.Metrics.StartedAtUtc,
                snapshot.Metrics.TimeToFirstByte.TotalMilliseconds,
                snapshot.Metrics.TotalDuration.TotalMilliseconds,
                snapshot.Metrics.BodySizeBytes,
                snapshot.Metrics.HeadersSizeBytes)
        };

        return new ExecuteRequestResultDto
        {
            ExecutionId = executionId,
            Outcome = "success",
            Response = summary,
            ResolutionReport = reportDto
        };
    }

    private TransportProfile ResolveTransportProfile(
        RequestDefinition definition,
        TransportProfileDto? transportOverride)
    {
        if (transportOverride is not null)
        {
            return ContractMapper.ToDomain(transportOverride);
        }

        if (definition.Transport is not null)
        {
            return definition.Transport;
        }

        WorkspaceSnapshot? workspace = _session.CurrentWorkspace;
        if (workspace?.Config.DefaultTransport is not null)
        {
            return workspace.Config.DefaultTransport;
        }

        return TransportProfile.Default;
    }

    private ResolvedHttpRequest ResolveWorkspaceMultipartPaths(ResolvedHttpRequest resolvedRequest)
    {
        if (resolvedRequest.Body is not MultipartFormDataBody multipart)
        {
            return resolvedRequest;
        }

        WorkspaceSnapshot? workspace = _session.CurrentWorkspace;
        if (workspace is null)
        {
            return resolvedRequest;
        }

        bool changed = false;
        var resolvedFields = new MultipartField[multipart.Fields.Count];

        for (int i = 0; i < multipart.Fields.Count; i++)
        {
            MultipartField field = multipart.Fields[i];
            if (field is MultipartFileField fileField &&
                !string.IsNullOrWhiteSpace(fileField.FilePath) &&
                !Path.IsPathRooted(fileField.FilePath))
            {
                string safePath = PathGuard.ResolveSafePath(workspace.RootPath, fileField.FilePath);
                resolvedFields[i] = fileField with { FilePath = safePath };
                changed = true;
            }
            else
            {
                resolvedFields[i] = field;
            }
        }

        return changed
            ? resolvedRequest with { Body = new MultipartFormDataBody(resolvedFields) }
            : resolvedRequest;
    }

    [SuppressMessage("Globalization", "CA1308:Normalize strings to uppercase", Justification = "MediaType MIME comparisons are lowercase.")]
    private static bool IsBinaryResponse(HttpResponseSnapshot snapshot)
    {
        if (snapshot.Body.IsEmpty)
        {
            return false;
        }

        if (!string.IsNullOrWhiteSpace(snapshot.MediaType))
        {
            string mediaType = snapshot.MediaType.Trim().ToLowerInvariant();
            if (mediaType.StartsWith("text/", StringComparison.Ordinal) ||
                mediaType is "application/json" or "application/xml" or "application/xhtml+xml"
                    or "application/javascript" or "application/ecmascript"
                    or "application/x-www-form-urlencoded" ||
                mediaType.EndsWith("+json", StringComparison.Ordinal) ||
                mediaType.EndsWith("+xml", StringComparison.Ordinal))
            {
                return false;
            }

            if (mediaType.StartsWith("image/", StringComparison.Ordinal) ||
                mediaType.StartsWith("audio/", StringComparison.Ordinal) ||
                mediaType.StartsWith("video/", StringComparison.Ordinal) ||
                mediaType.StartsWith("font/", StringComparison.Ordinal) ||
                mediaType is "application/octet-stream" or "application/pdf"
                    or "application/zip" or "application/gzip" or "application/wasm")
            {
                return true;
            }
        }

        int probeLength = Math.Min(BinaryProbeMaxBytes, snapshot.Body.Length);
        return snapshot.Body.Span[..probeLength].Contains((byte)0);
    }
}
