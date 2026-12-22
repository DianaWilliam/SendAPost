import type { StateCreator } from 'zustand';
import type {
  EnvironmentDto,
  GlobalConfigDto,
  InspectVariablesResultDto,
  SaveItemResultDto,
  SecretScope,
  VariableItemDto,
  WorkspaceChangedEventDto,
  WorkspaceConfigDto,
  WorkspaceSnapshotDto,
} from '../../ipc/types';

export interface SaveRequestOptions {
  folderRelativePath?: string | null;
  nameOverride?: string;
  skipFolderPrompt?: boolean;
}

export interface WorkspaceCoreState {
  platform: string;
  bridgeMode: 'photino' | 'mock';
  globalConfig: GlobalConfigDto | null;
  workspace: WorkspaceSnapshotDto | null;
  inspectedVariables: InspectVariablesResultDto | null;
  selectedRequestPath: string | null;
  isBootstrapping: boolean;
  isLoadingWorkspace: boolean;
  isSaving: boolean;
  errorMessage: string | null;
}

export interface WorkspaceLifecycleSlice {
  bootstrap: () => Promise<void>;
  pickDirectory: (title?: string, defaultPath?: string) => Promise<string | null>;
  openWorkspace: (rootPath: string) => Promise<void>;
  initializeWorkspace: (rootPath: string, workspaceName: string) => Promise<void>;
  closeWorkspace: () => Promise<void>;
  removeRecentWorkspace: (rootPath: string) => Promise<void>;
  clearRecentWorkspaces: () => Promise<void>;
  openWorkspaceInExplorer: (rootPath?: string | null) => Promise<void>;
  applyWorkspaceChanged: (event: WorkspaceChangedEventDto) => Promise<void>;
  reloadActiveRequestFromExternal: () => void;
}

export interface RequestCrudSlice {
  selectRequest: (relativePath: string) => void;
  selectRequestById: (requestId: string) => void;
  createRequest: (folderRelativePath?: string | null, name?: string) => Promise<void>;
  duplicateRequest: (relativePath: string) => Promise<void>;
  importCurlCommand: (
    curlCommand: string,
    mode?: 'newTab' | 'replaceActiveIfEmpty',
  ) => Promise<{ ok: boolean; errorMessage?: string; warnings?: string[] }>;
  createFolder: (parentFolderRelativePath: string | null, folderName: string) => Promise<void>;
  saveActiveRequest: () => Promise<void>;
  saveRequestById: (requestId: string, options?: SaveRequestOptions) => Promise<boolean>;
  saveAllDirtyRequests: () => Promise<boolean>;
  closeTabAndSync: (requestId: string, mode?: 'request' | 'discard' | 'save') => Promise<void>;
  closeBatchTabsAndSync: (mode: 'others' | 'saved' | 'all', keepRequestId?: string) => void;
  deleteRequest: (relativePath: string) => Promise<void>;
  moveRequest: (
    currentRelativePath: string,
    targetFolderRelativePath: string | null,
  ) => Promise<void>;
  renameRequest: (
    currentRelativePath: string,
    newName: string,
    targetFolderRelativePath?: string | null,
  ) => Promise<void>;
}

export interface VariablesSlice {
  setActiveEnvironment: (environmentId: string | null) => Promise<void>;
  refreshVariables: (environmentIdOverride?: string | null) => Promise<void>;
  saveGlobalConfig: (variables: VariableItemDto[]) => Promise<boolean>;
  saveWorkspaceConfig: (config: WorkspaceConfigDto) => Promise<boolean>;
  saveEnvironment: (
    environment: EnvironmentDto,
    existingRelativePath?: string | null,
  ) => Promise<SaveItemResultDto | null>;
  deleteEnvironment: (relativePath: string, environmentId?: string | null) => Promise<boolean>;
  setRuntimeVariable: (key: string, value: string, isSecret?: boolean) => Promise<boolean>;
  removeRuntimeVariable: (key: string) => Promise<boolean>;
  clearRuntimeVariables: () => Promise<boolean>;
  revealSecret: (
    scope: SecretScope,
    key: string,
    environmentId?: string | null,
  ) => Promise<string | null>;
}

export type WorkspaceState = WorkspaceCoreState &
  WorkspaceLifecycleSlice &
  RequestCrudSlice &
  VariablesSlice;

export type WorkspaceSliceCreator<TSlice> = StateCreator<WorkspaceState, [], [], TSlice>;
