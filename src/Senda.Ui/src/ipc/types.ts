export const IpcErrorCodes = {
  ParseError: 'PARSE_ERROR',
  InvalidRequest: 'INVALID_REQUEST',
  MethodNotFound: 'METHOD_NOT_FOUND',
  InvalidParams: 'INVALID_PARAMS',
  WorkspaceNotOpen: 'WORKSPACE_NOT_OPEN',
  NotFound: 'NOT_FOUND',
  Conflict: 'CONFLICT',
  NotSupported: 'NOT_SUPPORTED',
  InternalError: 'INTERNAL_ERROR',
  Canceled: 'CANCELED',
  Timeout: 'TIMEOUT',
  TransportError: 'TRANSPORT_ERROR',
} as const;

export type IpcErrorCode = (typeof IpcErrorCodes)[keyof typeof IpcErrorCodes] | (string & {});

export const IpcEventNames = {
  WorkspaceChanged: 'workspace.changed',
  RunnerBatch: 'runner.batch',
  RunnerCompleted: 'runner.completed',
  TerminalOutput: 'terminal.output',
  TerminalCompleted: 'terminal.completed',
} as const;

export type IpcEventName = (typeof IpcEventNames)[keyof typeof IpcEventNames];

export interface IpcRequest<TParams = unknown> {
  id?: string | null;
  method: string;
  params?: TParams;
}

export interface IpcError {
  code: string;
  message: string;
  details?: unknown;
}

export interface IpcResponse<TResult = unknown> {
  id?: string | null;
  result?: TResult;
  error?: IpcError;
}

export interface IpcNotification<TPayload = unknown> {
  event: string;
  payload?: TPayload;
}

export class RpcClientError extends Error {
  readonly code: string;
  readonly details?: unknown;

  constructor(code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'RpcClientError';
    this.code = code;
    this.details = details;
  }
}

export interface VariableItemDto {
  key: string;
  value: string | null;
  isSecret?: boolean;
  hasValue?: boolean;
  enabled?: boolean;
  description?: string | null;
}

export interface KeyValueEntryDto {
  key: string;
  value: string;
  enabled?: boolean;
  description?: string | null;
}

export interface TransportProfileDto {
  verifySsl?: boolean;
  followRedirects?: boolean;
  maxRedirects?: number;
  timeoutMs?: number;
  proxyUri?: string | null;
  useCookies?: boolean;
}

export type MultipartFieldKind = 'text' | 'file';

export interface MultipartFieldDto {
  kind: MultipartFieldKind | (string & {});
  name: string;
  value?: string | null;
  filePath?: string | null;
  fileName?: string | null;
  enabled?: boolean;
  contentType?: string | null;
}

export type RequestBodyType = 'none' | 'raw' | 'json' | 'formUrlEncoded' | 'multipart';

export interface RequestBodyDto {
  type?: RequestBodyType | (string & {});
  content?: string | null;
  contentType?: string | null;
  fields?: KeyValueEntryDto[] | null;
  parts?: MultipartFieldDto[] | null;
}

export interface RequestDto {
  id: string;
  name: string;
  method?: string;
  urlTemplate: string;
  queryParams?: KeyValueEntryDto[];
  headers?: KeyValueEntryDto[];
  body?: RequestBodyDto;
  transport?: TransportProfileDto | null;
}

export interface PersistedRequestDto {
  relativePath: string;
  request: RequestDto;
}

export interface EnvironmentDto {
  id: string;
  name: string;
  variables: VariableItemDto[];
}

export interface PersistedEnvironmentDto {
  relativePath: string;
  environment: EnvironmentDto;
}

export interface FolderDto {
  id: string;
  name: string;
  relativePath: string;
  itemOrder: string[];
}

export interface PersistedFolderDto {
  relativePath: string;
  folder: FolderDto;
}

export interface WorkspaceConfigDto {
  id: string;
  name: string;
  defaultTransport?: TransportProfileDto | null;
  variables: VariableItemDto[];
}

export interface DiagnosticDto {
  relativePath: string;
  kind: string;
  message: string;
}

export interface WorkspaceSnapshotDto {
  rootPath: string;
  config: WorkspaceConfigDto;
  activeEnvironmentId?: string | null;
  environments: PersistedEnvironmentDto[];
  folders: PersistedFolderDto[];
  requests: PersistedRequestDto[];
  diagnostics: DiagnosticDto[];
}

export interface RecentWorkspaceDto {
  name: string;
  rootPath: string;
  lastOpenedAtUtc: string;
}

export interface GlobalConfigDto {
  variables: VariableItemDto[];
  recentWorkspaces: RecentWorkspaceDto[];
  lastActiveWorkspacePath?: string | null;
}

export interface BootstrapDto {
  platform: string;
  globalConfig: GlobalConfigDto;
  activeWorkspace?: WorkspaceSnapshotDto | null;
  startupWarning?: string | null;
}

export interface InitializeWorkspaceParams {
  rootPath: string;
  workspaceName: string;
}

export interface OpenWorkspaceParams {
  rootPath: string;
}

export interface SaveWorkspaceConfigParams {
  config: WorkspaceConfigDto;
}

export interface SaveEnvironmentParams {
  environment: EnvironmentDto;
  existingRelativePath?: string | null;
}

export interface DeleteEnvironmentParams {
  relativePath: string;
  environmentId?: string | null;
}

export interface SetActiveEnvironmentParams {
  environmentId: string | null;
}

export interface SaveRequestParams {
  request: RequestDto;
  folderRelativePath?: string | null;
  existingRelativePath?: string | null;
}

export interface DeleteRequestParams {
  relativePath: string;
}

export interface MoveOrRenameRequestParams {
  currentRelativePath: string;
  targetFolderRelativePath?: string | null;
  newFileBaseName: string;
}

export interface SaveFolderParams {
  folder: FolderDto;
}

export interface SaveGlobalConfigParams {
  config: GlobalConfigDto;
  replaceRecentWorkspaces?: boolean;
}

export type SecretScope = 'global' | 'workspace' | 'environment';

export interface RevealSecretParams {
  scope: SecretScope | (string & {});
  key: string;
  environmentId?: string | null;
}

export interface RevealSecretResultDto {
  value: string | null;
}

export interface PickDirectoryParams {
  title?: string | null;
  defaultPath?: string | null;
}

export interface PickDirectoryResultDto {
  selectedPath: string | null;
}

export interface SaveItemResultDto {
  relativePath: string;
  snapshot: WorkspaceSnapshotDto;
}

export interface DeleteItemResultDto {
  deleted: boolean;
  snapshot: WorkspaceSnapshotDto;
}

export interface CloseWorkspaceResultDto {
  closed: boolean;
}

export interface SetActiveEnvironmentResultDto {
  activeEnvironmentId: string | null;
}

export interface WorkspaceChangedEventDto {
  rootPath: string;
  requiresFullReload: boolean;
  changedPaths: string[];
  snapshot: WorkspaceSnapshotDto;
}

export interface ExecuteRequestParams {
  request: RequestDto;
  executionId?: string | null;
  environmentId?: string | null;
  transportOverride?: TransportProfileDto | null;
}

export interface CancelExecutionParams {
  executionId: string;
}

export interface CancelExecutionResultDto {
  canceled: boolean;
}

export interface PreviewResolveParams {
  request: RequestDto;
  environmentId?: string | null;
}

export interface ResolvedVariableInfoDto {
  key: string;
  sourceLayer: string;
  isSecret: boolean;
  preview: string | null;
}

export interface VariableResolutionReportDto {
  resolvedVariables: ResolvedVariableInfoDto[];
  unresolvedVariables: string[];
  cyclicVariables: string[];
  maxDepthExceededVariables: string[];
  hasWarnings: boolean;
}

export interface PreviewResolveResultDto {
  isSuccess: boolean;
  method: string | null;
  resolvedUrl: string | null;
  resolvedHeaders: KeyValueEntryDto[];
  errorMessage: string | null;
  resolutionReport: VariableResolutionReportDto;
}

export interface ResponseMetricsDto {
  startedAtUtc: string;
  timeToFirstByteMs: number;
  totalDurationMs: number;
  bodySizeBytes: number;
  headersSizeBytes: number;
}

export interface ResponseSummaryDto {
  responseId: string;
  statusCode: number;
  reasonPhrase: string;
  httpVersion: string;
  headers: KeyValueEntryDto[];
  contentType?: string | null;
  mediaType?: string | null;
  charset?: string | null;
  isBinary: boolean;
  bodyTruncated: boolean;
  bodyOmitted: boolean;
  bodyText?: string | null;
  metrics: ResponseMetricsDto;
}

export interface TransportFailureDto {
  kind: string;
  message: string;
  detail?: string | null;
}

export type ExecutionOutcome = 'success' | 'resolutionFailure' | 'transportFailure';

export interface ExecuteRequestResultDto {
  executionId: string;
  outcome: ExecutionOutcome | (string & {});
  response?: ResponseSummaryDto | null;
  failure?: TransportFailureDto | null;
  resolutionError?: string | null;
  resolvedUrlAttempt?: string | null;
  resolutionReport: VariableResolutionReportDto;
}

export type CurlExportMode = 'resolved' | 'template';
export type CurlShellFormat = 'bash' | 'powershell';

export interface ImportCurlParams {
  curlCommand: string;
}

export interface ImportCurlResultDto {
  isSuccess: boolean;
  request: RequestDto | null;
  warnings: string[];
  errorMessage: string | null;
}

export interface ExportCurlParams {
  request: RequestDto;
  environmentId?: string | null;
  mode?: CurlExportMode;
  format?: CurlShellFormat;
  revealSecrets?: boolean;
}

export interface ExportCurlResultDto {
  command: string;
  resolutionReport: VariableResolutionReportDto;
  warnings: string[];
}

export interface GetResponseBodyParams {
  responseId: string;
  offset?: number;
  maxLength?: number | null;
}

export interface GetResponseBodyResultDto {
  responseId: string;
  isBinary: boolean;
  totalBytes: number;
  totalLength: number;
  offset: number;
  returnedLength: number;
  hasMore: boolean;
  textContent?: string | null;
  base64Content?: string | null;
}

export interface InspectVariablesParams {
  environmentId?: string | null;
}

export interface VariableLayerEntryDto {
  layer: string;
  isSecret: boolean;
  previewValue: string;
}

export interface InspectedVariableDto {
  key: string;
  effectiveLayer: string;
  isSecret: boolean;
  previewValue: string;
  layers: VariableLayerEntryDto[];
}

export interface InspectVariablesResultDto {
  activeEnvironmentId: string | null;
  variables: InspectedVariableDto[];
}

export interface SetRuntimeVariableParams {
  key: string;
  value: string;
  isSecret?: boolean;
}

export interface SetRuntimeVariableResultDto {
  updated: boolean;
}

export interface RemoveRuntimeVariableParams {
  key: string;
}

export interface RemoveRuntimeVariableResultDto {
  removed: boolean;
}

export interface ClearRuntimeVariablesResultDto {
  cleared: boolean;
}

export type JsonValueKind = 'object' | 'array' | 'string' | 'number' | 'boolean' | 'null' | (string & {});

export type TabularSourceKind = 'objectArray' | 'primitiveArray' | 'singleObject' | (string & {});

export interface InspectResponseParams {
  responseId: string;
}

export interface TabularSourceCandidateDto {
  path: string;
  kind: TabularSourceKind;
  rowCount: number;
  estimatedColumns: number;
}

export interface InspectResponseResultDto {
  responseId: string;
  isValidJson: boolean;
  bodyTruncated: boolean;
  rootKind: JsonValueKind | null;
  errorMessage: string | null;
  defaultTablePath: string | null;
  tableCandidates: TabularSourceCandidateDto[];
}

export interface QueryJsonPathParams {
  responseId: string;
  expression: string;
  maxMatches?: number;
}

export interface JsonPathMatchDto {
  normalizedPath: string;
  kind: JsonValueKind;
  displayValue: string;
  rawJson: string;
}

export interface QueryJsonPathResultDto {
  responseId: string;
  expression: string;
  isSuccess: boolean;
  errorMessage: string | null;
  errorPosition: number | null;
  totalMatches: number;
  truncated: boolean;
  matches: JsonPathMatchDto[];
}

export interface ProjectTableParams {
  responseId: string;
  sourcePath?: string | null;
  maxFlattenDepth?: number;
  search?: string | null;
  sortColumnKey?: string | null;
  sortDirection?: 'asc' | 'desc' | (string & {});
  offset?: number;
  limit?: number;
}

export interface TabularColumnDto {
  key: string;
  label: string;
  relativeJsonPath: string;
  dominantKind: JsonValueKind;
}

export interface TabularCellDto {
  kind: JsonValueKind;
  displayValue: string;
  rawJson: string | null;
}

export interface TabularRowDto {
  rowIndex: number;
  rowJsonPath: string;
  cells: TabularCellDto[];
}

export interface ProjectTableResultDto {
  responseId: string;
  sourcePath: string;
  maxFlattenDepth: number;
  totalRows: number;
  filteredRows: number;
  offset: number;
  limit: number;
  hasMore: boolean;
  truncatedRows: boolean;
  truncatedColumns: boolean;
  columns: TabularColumnDto[];
  rows: TabularRowDto[];
}

export interface ExtractToRuntimeParams {
  responseId: string;
  jsonPath: string;
  variableKey: string;
  isSecret?: boolean;
  matchIndex?: number;
}

export interface ExtractToRuntimeResultDto {
  variableKey: string;
  extractedPath: string;
  valueKind: JsonValueKind;
  valuePreview: string;
  isSecret: boolean;
}

export type RunnerAssertionKind =
  | 'statusCodeEquals'
  | 'statusCodeRange'
  | 'maxDurationMs'
  | 'headerExists'
  | 'headerEquals'
  | 'bodyContains'
  | 'jsonPathExists'
  | 'jsonPathEquals'
  | 'jsonPathContains';

export type RunnerFailurePolicy =
  | 'continueAll'
  | 'stopIterationOnFailure'
  | 'stopRunOnFailure';

export type RunnerStepStatus = 'passed' | 'failed' | 'skipped' | 'canceled';
export type RunnerRunStatus = 'running' | 'completed' | 'canceled' | 'failed';

export interface PickDataFileParams {
  title?: string | null;
  defaultPath?: string | null;
}

export interface PickDataFileResultDto {
  selectedPath: string | null;
}

export interface PreviewDataFileParams {
  filePath: string;
  maxRows?: number | null;
}

export interface PreviewDataFileResultDto {
  filePath: string;
  totalRows: number;
  columns: string[];
  sampleRows: Array<Record<string, string>>;
}

export interface RunnerAssertionRuleDto {
  name?: string | null;
  kind: RunnerAssertionKind | (string & {});
  target?: string | null;
  expectedValue?: string | null;
  expectedInt?: number | null;
  minInt?: number | null;
  maxInt?: number | null;
  maxDurationMs?: number | null;
  ignoreCase?: boolean;
}

export interface RunnerExtractionRuleDto {
  jsonPath: string;
  variableKey: string;
  isSecret?: boolean;
  failIfMissing?: boolean;
}

export interface RunnerStepInputDto {
  requestId?: string | null;
  request?: RequestDto | null;
  transportOverride?: TransportProfileDto | null;
  assertions?: RunnerAssertionRuleDto[] | null;
  extractions?: RunnerExtractionRuleDto[] | null;
}

export interface StartRunParams {
  requestIds?: string[] | null;
  steps?: RunnerStepInputDto[] | null;
  environmentId?: string | null;
  dataFilePath?: string | null;
  iterations?: number | null;
  maxConcurrency?: number | null;
  delayBetweenRequestsMs?: number | null;
  failurePolicy?: RunnerFailurePolicy | (string & {}) | null;
  includeSessionRuntime?: boolean;
  captureResponseSnippet?: boolean;
}

export interface StartRunResultDto {
  runId: string;
  totalIterations: number;
  totalSteps: number;
}

export interface CancelRunParams {
  runId: string;
}

export interface CancelRunResultDto {
  canceled: boolean;
}

export interface GetRunSnapshotParams {
  runId: string;
  offset?: number;
  limit?: number | null;
}

export interface RunnerAssertionResultDto {
  label: string;
  kind: string;
  passed: boolean;
  expected?: string | null;
  actual?: string | null;
  errorMessage?: string | null;
}

export interface RunnerExtractionResultDto {
  variableKey: string;
  jsonPath: string;
  succeeded: boolean;
  isSecret: boolean;
  valuePreview?: string | null;
  errorMessage?: string | null;
}

export interface RunnerStepOutcomeDto {
  iterationIndex: number;
  stepIndex: number;
  requestId: string;
  requestName: string;
  method: string;
  resolvedUrl?: string | null;
  status: RunnerStepStatus | (string & {});
  statusCode?: number | null;
  reasonPhrase?: string | null;
  startedAtUtc: string;
  timeToFirstByteMs: number;
  totalDurationMs: number;
  bodySizeBytes: number;
  headersSizeBytes: number;
  failureKind?: string | null;
  errorMessage?: string | null;
  assertions: RunnerAssertionResultDto[];
  extractions: RunnerExtractionResultDto[];
  responseSnippet?: string | null;
  unresolvedVariables: string[];
}

export interface RunnerProgressDto {
  completedSteps: number;
  totalSteps: number;
  passedSteps: number;
  failedSteps: number;
  skippedSteps: number;
  canceledSteps: number;
  completedIterations: number;
  totalIterations: number;
  elapsedMs: number;
}

export interface RunnerEventItemDto {
  type: 'iterationStarted' | 'stepCompleted' | 'iterationCompleted' | (string & {});
  timestampUtc: string;
  iterationIndex: number;
  iterationPassed?: boolean | null;
  iterationDurationMs?: number | null;
  outcome?: RunnerStepOutcomeDto | null;
}

export interface RunnerSummaryDto {
  runId: string;
  status: RunnerRunStatus | (string & {});
  startedAtUtc: string;
  finishedAtUtc: string;
  totalDurationMs: number;
  totalIterations: number;
  completedIterations: number;
  passedIterations: number;
  failedIterations: number;
  totalSteps: number;
  completedSteps: number;
  passedSteps: number;
  failedSteps: number;
  skippedSteps: number;
  canceledSteps: number;
  totalAssertions: number;
  passedAssertions: number;
  failedAssertions: number;
  minStepDurationMs: number;
  avgStepDurationMs: number;
  p95StepDurationMs: number;
  maxStepDurationMs: number;
  errorMessage?: string | null;
}

export interface RunnerBatchEventDto {
  runId: string;
  events: RunnerEventItemDto[];
  progress: RunnerProgressDto;
}

export interface RunnerCompletedEventDto {
  runId: string;
  status: RunnerRunStatus | (string & {});
  summary: RunnerSummaryDto;
  error?: string | null;
}

export interface GetRunSnapshotResultDto {
  runId: string;
  status: RunnerRunStatus | (string & {});
  progress: RunnerProgressDto;
  summary?: RunnerSummaryDto | null;
  totalOutcomes: number;
  outcomesTruncated: boolean;
  offset: number;
  limit: number;
  outcomes: RunnerStepOutcomeDto[];
}

export interface ExportRunReportParams {
  runId: string;
  format?: 'json' | 'csv' | (string & {}) | null;
  outputPath?: string | null;
}

export interface ExportRunReportResultDto {
  exported: boolean;
  filePath?: string | null;
  format: string;
}

export interface ExecuteTerminalCommandParams {
  command: string;
  timeoutMs?: number | null;
}

export interface ExecuteTerminalCommandResultDto {
  commandId: string;
  workingDirectory: string;
  shell: string;
}

export interface CancelTerminalCommandParams {
  commandId: string;
}

export interface CancelTerminalCommandResultDto {
  canceled: boolean;
}

export type TerminalStreamKind = 'stdout' | 'stderr';

export interface TerminalOutputLineDto {
  stream: TerminalStreamKind | (string & {});
  text: string;
  timestampUtc: string;
}

export interface TerminalOutputEventDto {
  commandId: string;
  lines: TerminalOutputLineDto[];
  truncated?: boolean;
}

export interface TerminalCompletedEventDto {
  commandId: string;
  exitCode: number | null;
  canceled: boolean;
  timedOut: boolean;
  durationMs: number;
  errorMessage?: string | null;
}

export interface GitStatusResultDto {
  isGitRepository: boolean;
  branch: string | null;
  ahead: number;
  behind: number;
  stagedCount: number;
  unstagedCount: number;
  untrackedCount: number;
  isDetached: boolean;
}

export interface RpcMethodMap {
  'app.getBootstrap': {
    params: undefined | Record<string, never>;
    result: BootstrapDto;
  };
  'global.saveConfig': {
    params: SaveGlobalConfigParams;
    result: GlobalConfigDto;
  };
  'workspace.pickDirectory': {
    params: PickDirectoryParams | undefined;
    result: PickDirectoryResultDto;
  };
  'workspace.init': {
    params: InitializeWorkspaceParams;
    result: WorkspaceSnapshotDto;
  };
  'workspace.open': {
    params: OpenWorkspaceParams;
    result: WorkspaceSnapshotDto;
  };
  'workspace.getSnapshot': {
    params: undefined | Record<string, never>;
    result: WorkspaceSnapshotDto | null;
  };
  'workspace.close': {
    params: undefined | Record<string, never>;
    result: CloseWorkspaceResultDto;
  };
  'workspace.saveConfig': {
    params: SaveWorkspaceConfigParams;
    result: WorkspaceSnapshotDto;
  };
  'environment.save': {
    params: SaveEnvironmentParams;
    result: SaveItemResultDto;
  };
  'environment.delete': {
    params: DeleteEnvironmentParams;
    result: DeleteItemResultDto;
  };
  'environment.setActive': {
    params: SetActiveEnvironmentParams;
    result: SetActiveEnvironmentResultDto;
  };
  'request.save': {
    params: SaveRequestParams;
    result: SaveItemResultDto;
  };
  'request.delete': {
    params: DeleteRequestParams;
    result: DeleteItemResultDto;
  };
  'request.moveOrRename': {
    params: MoveOrRenameRequestParams;
    result: SaveItemResultDto;
  };
  'request.previewResolve': {
    params: PreviewResolveParams;
    result: PreviewResolveResultDto;
  };
  'request.execute': {
    params: ExecuteRequestParams;
    result: ExecuteRequestResultDto;
  };
  'request.cancel': {
    params: CancelExecutionParams;
    result: CancelExecutionResultDto;
  };
  'request.importCurl': {
    params: ImportCurlParams;
    result: ImportCurlResultDto;
  };
  'request.exportCurl': {
    params: ExportCurlParams;
    result: ExportCurlResultDto;
  };
  'folder.save': {
    params: SaveFolderParams;
    result: SaveItemResultDto;
  };
  'response.getBody': {
    params: GetResponseBodyParams;
    result: GetResponseBodyResultDto;
  };
  'response.inspect': {
    params: InspectResponseParams;
    result: InspectResponseResultDto;
  };
  'response.queryJsonPath': {
    params: QueryJsonPathParams;
    result: QueryJsonPathResultDto;
  };
  'response.projectTable': {
    params: ProjectTableParams;
    result: ProjectTableResultDto;
  };
  'response.extractToRuntime': {
    params: ExtractToRuntimeParams;
    result: ExtractToRuntimeResultDto;
  };
  'runner.pickDataFile': {
    params: PickDataFileParams | undefined;
    result: PickDataFileResultDto;
  };
  'runner.previewDataFile': {
    params: PreviewDataFileParams;
    result: PreviewDataFileResultDto;
  };
  'runner.start': {
    params: StartRunParams;
    result: StartRunResultDto;
  };
  'runner.cancel': {
    params: CancelRunParams;
    result: CancelRunResultDto;
  };
  'runner.getRunSnapshot': {
    params: GetRunSnapshotParams;
    result: GetRunSnapshotResultDto;
  };
  'runner.exportReport': {
    params: ExportRunReportParams;
    result: ExportRunReportResultDto;
  };
  'variables.inspect': {
    params: InspectVariablesParams | undefined;
    result: InspectVariablesResultDto;
  };
  'variables.setRuntime': {
    params: SetRuntimeVariableParams;
    result: SetRuntimeVariableResultDto;
  };
  'variables.removeRuntime': {
    params: RemoveRuntimeVariableParams;
    result: RemoveRuntimeVariableResultDto;
  };
  'variables.clearRuntime': {
    params: undefined | Record<string, never>;
    result: ClearRuntimeVariablesResultDto;
  };
  'secrets.reveal': {
    params: RevealSecretParams;
    result: RevealSecretResultDto;
  };
  'terminal.execute': {
    params: ExecuteTerminalCommandParams;
    result: ExecuteTerminalCommandResultDto;
  };
  'terminal.cancel': {
    params: CancelTerminalCommandParams;
    result: CancelTerminalCommandResultDto;
  };
  'terminal.getGitStatus': {
    params: undefined | Record<string, never>;
    result: GitStatusResultDto;
  };
}

export type RpcMethod = keyof RpcMethodMap;

export interface IpcEventMap {
  [IpcEventNames.WorkspaceChanged]: WorkspaceChangedEventDto;
  [IpcEventNames.RunnerBatch]: RunnerBatchEventDto;
  [IpcEventNames.RunnerCompleted]: RunnerCompletedEventDto;
  [IpcEventNames.TerminalOutput]: TerminalOutputEventDto;
  [IpcEventNames.TerminalCompleted]: TerminalCompletedEventDto;
}
