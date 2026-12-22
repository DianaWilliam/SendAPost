using System.Diagnostics.CodeAnalysis;
using Senda.Application.Caching;
using Senda.Application.Contracts;
using Senda.Application.Ipc;
using Senda.Application.Services;
using Senda.Application.State;
using Senda.Core.Curl;
using Senda.Core.Domain;
using Senda.Core.Errors;
using Senda.Core.Http;
using Senda.Core.Variables;
using Senda.Persistence.Repositories;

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

    Task<ListHttpHistoryResultDto> ListHistoryAsync(
        ListHttpHistoryParams query,
        CancellationToken cancellationToken = default);

    Task<HttpHistoryEntryDto?> GetHistoryEntryAsync(
        GetHttpHistoryParams query,
        CancellationToken cancellationToken = default);

    Task<DeleteHttpHistoryResultDto> DeleteHistoryEntryAsync(
        DeleteHttpHistoryParams request,
        CancellationToken cancellationToken = default);

    Task<ClearHttpHistoryResultDto> ClearHistoryAsync(
        CancellationToken cancellationToken = default);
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
    private readonly IVariableResolver _variableResolver;
    private readonly IOAuth2TokenService? _oauth2TokenService;
    private readonly IHttpHistoryStore? _httpHistoryStore;
    private readonly int _maxInlineBodyBytes;

    public RequestExecutionService(
        IWorkspaceSession session,
        IRequestResolver requestResolver,
        IHttpExecutor httpExecutor,
        IResponseStore responseStore,
        IExecutionTracker executionTracker,
        int maxInlineBodyBytes = DefaultMaxInlineBodyBytes,
        ICurlImporter? curlImporter = null,
        ICurlExporter? curlExporter = null,
        IVariableResolver? variableResolver = null,
        IOAuth2TokenService? oauth2TokenService = null,
        IHttpHistoryStore? httpHistoryStore = null)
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
        _variableResolver = variableResolver ?? new VariableResolver();
        _oauth2TokenService = oauth2TokenService;
        _httpHistoryStore = httpHistoryStore;
    }

    public PreviewResolveResultDto PreviewResolve(PreviewResolveParams request)
    {
        ArgumentNullException.ThrowIfNull(request);
        ArgumentNullException.ThrowIfNull(request.Request);

        RequestDefinition definition = ContractMapper.ToDomain(request.Request);
        VariableScopeChain scopes = _session.BuildScopeChain(request.EnvironmentId);
        VariableScopeChain requestScoped = definition.Variables.Count > 0
            ? scopes.WithLayer(VariableLayer.Request, definition.Variables)
            : scopes;
        VariableScopeChain effectiveScopes = request.RevealSecrets ? scopes : scopes.WithMaskedSecrets();
        RequestResolutionResult resolution = _requestResolver.Resolve(definition, effectiveScopes);
        EffectiveAuthResult effectiveAuth = ResolveEffectiveAuth(definition);

        var combinedReports = new List<VariableResolutionReport> { resolution.Report };
        bool hasMaskedSecrets = !request.RevealSecrets &&
            resolution.Report.ResolvedVariables.Any(v => v.IsSecret);

        if (resolution is RequestResolutionSuccess success)
        {
            var headers = new List<KeyValuePair<string, string>>(success.Request.Headers);
            Uri url = success.Request.Url;

            AuthApplicationResult authResult = AuthApplier.ApplyForPreview(
                effectiveAuth.Auth,
                headers,
                [],
                requestScoped,
                _variableResolver,
                maskSecrets: !request.RevealSecrets);

            if (authResult.Report.ResolvedVariables.Count > 0 || authResult.Report.HasWarnings)
            {
                combinedReports.Add(authResult.Report);
            }

            if (authResult.HasMaskedSecrets)
            {
                hasMaskedSecrets = true;
            }

            if (authResult.HeadersToAdd.Count > 0)
            {
                headers.AddRange(authResult.HeadersToAdd);
            }

            if (authResult.QueryParamsToAdd.Count > 0)
            {
                url = AuthApplier.AppendQueryParams(url, authResult.QueryParamsToAdd);
            }

            VariableResolutionReport merged = combinedReports.Count == 1
                ? combinedReports[0]
                : VariableResolutionReport.Merge(combinedReports);

            return new PreviewResolveResultDto(
                true,
                success.Request.Method,
                url.AbsoluteUri,
                headers.Select(h => new KeyValueEntryDto(h.Key, h.Value)).ToArray(),
                null,
                ContractMapper.ToDto(merged),
                hasMaskedSecrets,
                effectiveAuth.Source);
        }

        var failure = (RequestResolutionFailure)resolution;
        return new PreviewResolveResultDto(
            false,
            null,
            failure.ResolvedUrlAttempt,
            [],
            failure.ErrorMessage,
            ContractMapper.ToDto(failure.Report),
            hasMaskedSecrets,
            effectiveAuth.Source);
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
        ResolvedHttpRequest resolvedRequest = resolvedSuccess.Request;

        using CancellationTokenSource linkedCts = _executionTracker.Register(executionId, cancellationToken);
        try
        {
            EffectiveAuthResult effectiveAuth = ResolveEffectiveAuth(definition);
            if (effectiveAuth.Auth.Type is not (AuthType.None or AuthType.Inherit))
            {
                VariableScopeChain authScope = definition.Variables.Count > 0
                    ? scopes.WithLayer(VariableLayer.Request, definition.Variables)
                    : scopes;

                try
                {
                    AuthApplicationResult authResult = await AuthApplier
                        .ApplyForExecutionAsync(
                            effectiveAuth.Auth,
                            resolvedRequest.Headers,
                            [],
                            authScope,
                            _variableResolver,
                            _oauth2TokenService,
                            profile,
                            linkedCts.Token)
                        .ConfigureAwait(false);

                    if (authResult.HeadersToAdd.Count > 0 || authResult.QueryParamsToAdd.Count > 0)
                    {
                        var nextHeaders = resolvedRequest.Headers.Count > 0
                            ? new List<KeyValuePair<string, string>>(resolvedRequest.Headers)
                            : [];
                        nextHeaders.AddRange(authResult.HeadersToAdd);
                        Uri nextUrl = AuthApplier.AppendQueryParams(resolvedRequest.Url, authResult.QueryParamsToAdd);
                        resolvedRequest = resolvedRequest with { Headers = nextHeaders, Url = nextUrl };
                    }
                }
                catch (Exception ex) when (ex is not OperationCanceledException)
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
            }

            try
            {
                resolvedRequest = ResolveWorkspaceMultipartPaths(resolvedRequest);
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

            HttpExecutionResult executionResult = await _httpExecutor
                .ExecuteAsync(resolvedRequest, profile, linkedCts.Token)
                .ConfigureAwait(false);

            await TryRecordHistoryAsync(
                definition,
                request.EnvironmentId,
                scopes,
                effectiveAuth.Auth,
                executionResult,
                CancellationToken.None).ConfigureAwait(false);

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

        EffectiveAuthResult effectiveAuth = ResolveEffectiveAuth(definition);
        CurlExportResult exported = _curlExporter.Export(
            definition,
            scopes,
            new CurlExportOptions(mode, format, request.RevealSecrets, effectiveAuth.Auth));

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

    public async Task<ListHttpHistoryResultDto> ListHistoryAsync(
        ListHttpHistoryParams query,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(query);
        WorkspaceSnapshot? workspace = _session.CurrentWorkspace;
        if (workspace is null || _httpHistoryStore is null)
        {
            return new ListHttpHistoryResultDto([]);
        }

        IReadOnlyList<HttpHistoryEntry> entries = await _httpHistoryStore
            .LoadAsync(workspace.RootPath, cancellationToken)
            .ConfigureAwait(false);

        IEnumerable<HttpHistoryEntry> filtered = entries;
        if (!string.IsNullOrWhiteSpace(query.Method))
        {
            string method = query.Method.Trim().ToUpperInvariant();
            filtered = filtered.Where(e => string.Equals(e.Method, method, StringComparison.OrdinalIgnoreCase));
        }

        if (query.StatusGroup is >= 1 and <= 5)
        {
            int min = query.StatusGroup.Value * 100;
            int max = min + 99;
            filtered = filtered.Where(e => e.StatusCode is int code && code >= min && code <= max);
        }

        if (!string.IsNullOrWhiteSpace(query.Search))
        {
            string term = query.Search.Trim();
            filtered = filtered.Where(e =>
                e.RequestName.Contains(term, StringComparison.OrdinalIgnoreCase) ||
                e.ResolvedUrl.Contains(term, StringComparison.OrdinalIgnoreCase) ||
                e.Method.Contains(term, StringComparison.OrdinalIgnoreCase));
        }

        int limit = Math.Clamp(query.Limit, 1, 1000);
        return new ListHttpHistoryResultDto(
            filtered.Take(limit).Select(ToHistoryDto).ToArray());
    }

    public async Task<HttpHistoryEntryDto?> GetHistoryEntryAsync(
        GetHttpHistoryParams query,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(query);
        WorkspaceSnapshot? workspace = _session.CurrentWorkspace;
        if (workspace is null || _httpHistoryStore is null || string.IsNullOrWhiteSpace(query.Id))
        {
            return null;
        }

        HttpHistoryEntry? entry = await _httpHistoryStore
            .GetAsync(workspace.RootPath, query.Id.Trim(), cancellationToken)
            .ConfigureAwait(false);

        return entry is null ? null : ToHistoryDto(entry);
    }

    public async Task<DeleteHttpHistoryResultDto> DeleteHistoryEntryAsync(
        DeleteHttpHistoryParams request,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(request);
        WorkspaceSnapshot? workspace = _session.CurrentWorkspace;
        if (workspace is null || _httpHistoryStore is null || string.IsNullOrWhiteSpace(request.Id))
        {
            return new DeleteHttpHistoryResultDto(false);
        }

        bool deleted = await _httpHistoryStore
            .DeleteAsync(workspace.RootPath, request.Id.Trim(), cancellationToken)
            .ConfigureAwait(false);

        return new DeleteHttpHistoryResultDto(deleted);
    }

    public async Task<ClearHttpHistoryResultDto> ClearHistoryAsync(CancellationToken cancellationToken = default)
    {
        WorkspaceSnapshot? workspace = _session.CurrentWorkspace;
        if (workspace is null || _httpHistoryStore is null)
        {
            return new ClearHttpHistoryResultDto(false);
        }

        await _httpHistoryStore.ClearAsync(workspace.RootPath, cancellationToken).ConfigureAwait(false);
        return new ClearHttpHistoryResultDto(true);
    }

    [SuppressMessage("Design", "CA1031:Do not catch general exception types", Justification = "History persistence failure must never break request execution.")]
    private async Task TryRecordHistoryAsync(
        RequestDefinition definition,
        string? environmentId,
        VariableScopeChain rawScopes,
        AuthDefinition effectiveAuth,
        HttpExecutionResult executionResult,
        CancellationToken cancellationToken)
    {
        WorkspaceSnapshot? workspace = _session.CurrentWorkspace;
        if (workspace is null || _httpHistoryStore is null)
        {
            return;
        }

        try
        {
            VariableScopeChain maskedScopes = rawScopes.WithMaskedSecrets(HttpHistoryRedactor.MaskValue);
            RequestResolutionResult maskedResolution = _requestResolver.Resolve(definition, maskedScopes);

            string resolvedUrl = definition.UrlTemplate;
            var maskedHeaders = new List<KeyValuePair<string, string>>();
            string? requestBodyPreview = null;

            if (maskedResolution is RequestResolutionSuccess maskedSuccess)
            {
                resolvedUrl = maskedSuccess.Request.Url.AbsoluteUri;
                maskedHeaders.AddRange(maskedSuccess.Request.Headers);
                requestBodyPreview = HttpHistoryRedactor.FormatRequestBodyPreview(maskedSuccess.Request.Body);

                AuthApplicationResult maskedAuth = AuthApplier.ApplyForPreview(
                    effectiveAuth,
                    maskedHeaders,
                    [],
                    rawScopes,
                    _variableResolver,
                    maskSecrets: true);

                if (maskedAuth.HeadersToAdd.Count > 0)
                {
                    maskedHeaders.AddRange(maskedAuth.HeadersToAdd);
                }

                if (maskedAuth.QueryParamsToAdd.Count > 0)
                {
                    Uri nextUri = AuthApplier.AppendQueryParams(maskedSuccess.Request.Url, maskedAuth.QueryParamsToAdd);
                    resolvedUrl = nextUri.AbsoluteUri;
                }
            }
            else if (maskedResolution is RequestResolutionFailure maskedFailure && maskedFailure.ResolvedUrlAttempt is not null)
            {
                resolvedUrl = maskedFailure.ResolvedUrlAttempt;
            }

            string? envName = null;
            if (!string.IsNullOrWhiteSpace(environmentId))
            {
                envName = workspace.Environments
                    .FirstOrDefault(e => string.Equals(e.Value.Id, environmentId, StringComparison.Ordinal))
                    ?.Value.Name;
            }

            HttpHistoryEntry entry = executionResult switch
            {
                HttpExecutionSuccess success => new HttpHistoryEntry
                {
                    Id = Guid.NewGuid().ToString("N"),
                    TimestampUtc = success.Response.Metrics.StartedAtUtc,
                    RequestId = definition.Id,
                    RequestName = definition.Name,
                    EnvironmentName = envName,
                    Method = definition.Method.Trim().ToUpperInvariant(),
                    ResolvedUrl = resolvedUrl,
                    StatusCode = success.Response.StatusCode,
                    StatusReason = success.Response.ReasonPhrase,
                    DurationMs = success.Response.Metrics.TotalDuration.TotalMilliseconds,
                    ResponseBytes = success.Response.Metrics.BodySizeBytes,
                    MaskedRequestHeaders = HttpHistoryRedactor.RedactHeaders(maskedHeaders),
                    RequestBodyPreview = requestBodyPreview,
                    ResponseHeaders = HttpHistoryRedactor.RedactHeaders(success.Response.Headers),
                    ResponseBodyPreview = IsBinaryResponse(success.Response)
                        ? null
                        : HttpHistoryRedactor.TruncatePreview(
                            success.Response.DecodeBodyAsText(),
                            HttpHistoryRedactor.MaxResponseBodyPreviewChars)
                },
                HttpExecutionFailure failure => new HttpHistoryEntry
                {
                    Id = Guid.NewGuid().ToString("N"),
                    TimestampUtc = failure.StartedAtUtc,
                    RequestId = definition.Id,
                    RequestName = definition.Name,
                    EnvironmentName = envName,
                    Method = definition.Method.Trim().ToUpperInvariant(),
                    ResolvedUrl = resolvedUrl,
                    DurationMs = failure.Elapsed.TotalMilliseconds,
                    ResponseBytes = 0,
                    ErrorMessage = failure.Failure.Message,
                    MaskedRequestHeaders = HttpHistoryRedactor.RedactHeaders(maskedHeaders),
                    RequestBodyPreview = requestBodyPreview
                },
                _ => throw new InvalidOperationException("Unexpected execution result.")
            };

            await _httpHistoryStore
                .AppendAsync(workspace.RootPath, entry, HttpHistoryStore.DefaultMaxEntries, cancellationToken)
                .ConfigureAwait(false);
        }
        catch
        {
            // Never fail the HTTP execution if writing local history fails.
        }
    }

    private static HttpHistoryEntryDto ToHistoryDto(HttpHistoryEntry e) => new()
    {
        Id = e.Id,
        TimestampUtc = e.TimestampUtc,
        RequestId = e.RequestId,
        RequestName = e.RequestName,
        EnvironmentName = e.EnvironmentName,
        Method = e.Method,
        ResolvedUrl = e.ResolvedUrl,
        StatusCode = e.StatusCode,
        StatusReason = e.StatusReason,
        DurationMs = e.DurationMs,
        ResponseBytes = e.ResponseBytes,
        ErrorMessage = e.ErrorMessage,
        MaskedRequestHeaders = e.MaskedRequestHeaders.Select(h => new KeyValueEntryDto(h.Key, h.Value)).ToArray(),
        RequestBodyPreview = e.RequestBodyPreview,
        ResponseHeaders = e.ResponseHeaders.Select(h => new KeyValueEntryDto(h.Key, h.Value)).ToArray(),
        ResponseBodyPreview = e.ResponseBodyPreview
    };

    private EffectiveAuthResult ResolveEffectiveAuth(RequestDefinition definition)
    {
        WorkspaceSnapshot? workspace = _session.CurrentWorkspace;
        if (workspace is null)
        {
            return AuthInheritanceResolver.Resolve(null, null, definition);
        }

        PersistedItem<RequestDefinition>? persisted = workspace.Requests.FirstOrDefault(
            r => string.Equals(r.Value.Id, definition.Id, StringComparison.Ordinal));
        IReadOnlyList<FolderDefinition> ancestors = persisted is null
            ? []
            : AuthInheritanceResolver.GetAncestorFolders(workspace, persisted.RelativePath);

        return AuthInheritanceResolver.Resolve(workspace.Config, ancestors, definition);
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
        WorkspaceSnapshot? workspace = _session.CurrentWorkspace;
        if (workspace is null)
        {
            return resolvedRequest;
        }

        return WorkspaceMultipartPathResolver.Resolve(resolvedRequest, workspace.RootPath);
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
