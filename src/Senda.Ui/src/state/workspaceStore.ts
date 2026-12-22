import { create } from 'zustand';
import { sendaClient } from '../ipc/client';
import { createRequestCrudSlice } from './workspace/requestCrudSlice';
import type { SaveRequestOptions, WorkspaceState } from './workspace/types';
import { createVariablesSlice } from './workspace/variablesSlice';
import {
  createWorkspaceLifecycleSlice,
  resetWorkspaceBootstrapGuardForTests,
} from './workspace/workspaceLifecycleSlice';

export { resetWorkspaceBootstrapGuardForTests };
export type { SaveRequestOptions };

export const useWorkspaceStore = create<WorkspaceState>((...args) => ({
  platform: 'unknown',
  bridgeMode: sendaClient.mode,
  globalConfig: null,
  workspace: null,
  inspectedVariables: null,
  selectedRequestPath: null,
  isBootstrapping: true,
  isLoadingWorkspace: false,
  isSaving: false,
  errorMessage: null,

  ...createWorkspaceLifecycleSlice(...args),
  ...createRequestCrudSlice(...args),
  ...createVariablesSlice(...args),
}));
