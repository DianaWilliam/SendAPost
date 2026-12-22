import { createBackendBridge, type IBackendBridge, type InvokeOptions } from './bridge';
import {
  IpcEventNames,
  type ApplyImportParams,
  type CancelExecutionParams,
  type CancelLoadTestParams,
  type CancelRunParams,
  type CancelTerminalCommandParams,
  type DeleteEnvironmentParams,
  type DeleteHttpHistoryParams,
  type DeleteLoadHistoryEntryParams,
  type DeleteLoadScenarioParams,
  type DeleteRequestParams,
  type ExecuteRequestParams,
  type ExecuteTerminalCommandParams,
  type ExportCurlParams,
  type ExportLoadReportParams,
  type ExportRunReportParams,
  type ExtractToRuntimeParams,
  type GetHttpHistoryParams,
  type GetLoadTestSnapshotParams,
  type GetResponseBodyParams,
  type GetRunSnapshotParams,
  type ImportCurlParams,
  type InitializeWorkspaceParams,
  type InspectResponseParams,
  type InspectVariablesParams,
  type ListHttpHistoryParams,
  type LoadTestCompletedEventDto,
  type LoadTestTickEventDto,
  type MoveOrRenameRequestParams,
  type OpenInExplorerParams,
  type OpenWorkspaceParams,
  type PickDataFileParams,
  type PickDirectoryParams,
  type PreviewDataFileParams,
  type PreviewImportParams,
  type PreviewResolveParams,
  type ProjectTableParams,
  type QueryJsonPathParams,
  type RemoveRecentWorkspaceParams,
  type RemoveRuntimeVariableParams,
  type RevealSecretParams,
  type RunnerBatchEventDto,
  type RunnerCompletedEventDto,
  type SaveAppSettingsParams,
  type SaveEnvironmentParams,
  type SaveFolderParams,
  type SaveGlobalConfigParams,
  type SaveLoadScenarioParams,
  type SaveRequestParams,
  type SaveWorkspaceConfigParams,
  type SetActiveEnvironmentParams,
  type SetRuntimeVariableParams,
  type StartLoadTestParams,
  type StartRunParams,
  type TerminalCompletedEventDto,
  type TerminalOutputEventDto,
  type WorkspaceChangedEventDto,
} from './types';

export class SendaClient {
  private readonly bridge: IBackendBridge;

  constructor(bridge: IBackendBridge) {
    this.bridge = bridge;
  }

  get mode(): 'photino' | 'mock' {
    return this.bridge.mode;
  }

  readonly app = {
    getBootstrap: () => this.bridge.invoke('app.getBootstrap'),
  };

  readonly global = {
    saveConfig: (params: SaveGlobalConfigParams) => this.bridge.invoke('global.saveConfig', params),
  };

  readonly workspace = {
    pickDirectory: (params?: PickDirectoryParams) =>
      this.bridge.invoke('workspace.pickDirectory', params),
    init: (params: InitializeWorkspaceParams) => this.bridge.invoke('workspace.init', params),
    open: (params: OpenWorkspaceParams) => this.bridge.invoke('workspace.open', params),
    getSnapshot: () => this.bridge.invoke('workspace.getSnapshot'),
    close: () => this.bridge.invoke('workspace.close'),
    saveConfig: (params: SaveWorkspaceConfigParams) =>
      this.bridge.invoke('workspace.saveConfig', params),
    removeRecent: (params: RemoveRecentWorkspaceParams) =>
      this.bridge.invoke('workspace.removeRecent', params),
    clearRecent: () => this.bridge.invoke('workspace.clearRecent'),
    openInExplorer: (params?: OpenInExplorerParams) =>
      this.bridge.invoke('workspace.openInExplorer', params),
    previewImport: (params: PreviewImportParams) =>
      this.bridge.invoke('workspace.previewImport', params),
    applyImport: (params: ApplyImportParams) =>
      this.bridge.invoke('workspace.applyImport', params),
  };

  readonly history = {
    list: (params?: ListHttpHistoryParams) => this.bridge.invoke('history.list', params),
    get: (params: GetHttpHistoryParams) => this.bridge.invoke('history.get', params),
    delete: (params: DeleteHttpHistoryParams) => this.bridge.invoke('history.delete', params),
    clear: () => this.bridge.invoke('history.clear'),
  };

  readonly settings = {
    save: (params: SaveAppSettingsParams) => this.bridge.invoke('settings.save', params),
  };

  readonly environment = {
    save: (params: SaveEnvironmentParams) => this.bridge.invoke('environment.save', params),
    delete: (params: DeleteEnvironmentParams) => this.bridge.invoke('environment.delete', params),
    setActive: (params: SetActiveEnvironmentParams) =>
      this.bridge.invoke('environment.setActive', params),
  };

  readonly request = {
    save: (params: SaveRequestParams) => this.bridge.invoke('request.save', params),
    delete: (params: DeleteRequestParams) => this.bridge.invoke('request.delete', params),
    moveOrRename: (params: MoveOrRenameRequestParams) =>
      this.bridge.invoke('request.moveOrRename', params),
    previewResolve: (params: PreviewResolveParams) =>
      this.bridge.invoke('request.previewResolve', params),
    execute: (params: ExecuteRequestParams, options?: InvokeOptions) =>
      this.bridge.invoke('request.execute', params, options),
    cancel: (params: CancelExecutionParams) => this.bridge.invoke('request.cancel', params),
    importCurl: (params: ImportCurlParams) => this.bridge.invoke('request.importCurl', params),
    exportCurl: (params: ExportCurlParams) => this.bridge.invoke('request.exportCurl', params),
  };

  readonly folder = {
    save: (params: SaveFolderParams) => this.bridge.invoke('folder.save', params),
  };

  readonly response = {
    getBody: (params: GetResponseBodyParams) => this.bridge.invoke('response.getBody', params),
    inspect: (params: InspectResponseParams) => this.bridge.invoke('response.inspect', params),
    queryJsonPath: (params: QueryJsonPathParams) =>
      this.bridge.invoke('response.queryJsonPath', params),
    projectTable: (params: ProjectTableParams) =>
      this.bridge.invoke('response.projectTable', params),
    extractToRuntime: (params: ExtractToRuntimeParams) =>
      this.bridge.invoke('response.extractToRuntime', params),
  };

  readonly runner = {
    pickDataFile: (params?: PickDataFileParams) =>
      this.bridge.invoke('runner.pickDataFile', params),
    previewDataFile: (params: PreviewDataFileParams) =>
      this.bridge.invoke('runner.previewDataFile', params),
    start: (params: StartRunParams) => this.bridge.invoke('runner.start', params),
    cancel: (params: CancelRunParams) => this.bridge.invoke('runner.cancel', params),
    getRunSnapshot: (params: GetRunSnapshotParams) =>
      this.bridge.invoke('runner.getRunSnapshot', params),
    exportReport: (params: ExportRunReportParams) =>
      this.bridge.invoke('runner.exportReport', params),
  };

  readonly variables = {
    inspect: (params?: InspectVariablesParams) => this.bridge.invoke('variables.inspect', params),
    setRuntime: (params: SetRuntimeVariableParams) =>
      this.bridge.invoke('variables.setRuntime', params),
    removeRuntime: (params: RemoveRuntimeVariableParams) =>
      this.bridge.invoke('variables.removeRuntime', params),
    clearRuntime: () => this.bridge.invoke('variables.clearRuntime'),
  };

  readonly secrets = {
    reveal: (params: RevealSecretParams) => this.bridge.invoke('secrets.reveal', params),
  };

  readonly terminal = {
    execute: (params: ExecuteTerminalCommandParams) =>
      this.bridge.invoke('terminal.execute', params),
    cancel: (params: CancelTerminalCommandParams) =>
      this.bridge.invoke('terminal.cancel', params),
    getGitStatus: () => this.bridge.invoke('terminal.getGitStatus'),
  };

  readonly loadTest = {
    start: (params: StartLoadTestParams) => this.bridge.invoke('loadTest.start', params),
    cancel: (params: CancelLoadTestParams) => this.bridge.invoke('loadTest.cancel', params),
    getSnapshot: (params: GetLoadTestSnapshotParams) =>
      this.bridge.invoke('loadTest.getSnapshot', params),
    exportReport: (params: ExportLoadReportParams) =>
      this.bridge.invoke('loadTest.exportReport', params),
    saveScenario: (params: SaveLoadScenarioParams) =>
      this.bridge.invoke('loadTest.saveScenario', params),
    deleteScenario: (params: DeleteLoadScenarioParams) =>
      this.bridge.invoke('loadTest.deleteScenario', params),
    getHistory: () => this.bridge.invoke('loadTest.getHistory'),
    deleteHistoryEntry: (params: DeleteLoadHistoryEntryParams) =>
      this.bridge.invoke('loadTest.deleteHistoryEntry', params),
    clearHistory: () => this.bridge.invoke('loadTest.clearHistory'),
  };

  subscribeWorkspaceChanged(listener: (event: WorkspaceChangedEventDto) => void): () => void {
    return this.bridge.subscribe(IpcEventNames.WorkspaceChanged, listener);
  }

  subscribeRunnerBatch(listener: (event: RunnerBatchEventDto) => void): () => void {
    return this.bridge.subscribe(IpcEventNames.RunnerBatch, listener);
  }

  subscribeRunnerCompleted(listener: (event: RunnerCompletedEventDto) => void): () => void {
    return this.bridge.subscribe(IpcEventNames.RunnerCompleted, listener);
  }

  subscribeLoadTestTick(listener: (event: LoadTestTickEventDto) => void): () => void {
    return this.bridge.subscribe(IpcEventNames.LoadTestTick, listener);
  }

  subscribeLoadTestCompleted(listener: (event: LoadTestCompletedEventDto) => void): () => void {
    return this.bridge.subscribe(IpcEventNames.LoadTestCompleted, listener);
  }

  subscribeTerminalOutput(listener: (event: TerminalOutputEventDto) => void): () => void {
    return this.bridge.subscribe(IpcEventNames.TerminalOutput, listener);
  }

  subscribeTerminalCompleted(listener: (event: TerminalCompletedEventDto) => void): () => void {
    return this.bridge.subscribe(IpcEventNames.TerminalCompleted, listener);
  }

  dispose(): void {
    this.bridge.dispose();
  }
}

export const sendaClient = new SendaClient(createBackendBridge());
