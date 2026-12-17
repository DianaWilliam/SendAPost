import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sendaClient } from '../ipc/client';
import { IpcErrorCodes, RpcClientError, type InspectResponseResultDto } from '../ipc/types';
import { useResponseInspectionStore } from '../state/responseInspectionStore';
import {
  buildCellJsonPath,
  buildQuickJsonPathExamples,
  isValidVariableKey,
  suggestVariableKey,
} from './responseInspection';

describe('responseInspection helpers', () => {
  it('builds cell JSONPath for nested properties, bracket notation, and primitive arrays', () => {
    expect(buildCellJsonPath('$.data[0]', '.user.email')).toBe('$.data[0].user.email');
    expect(buildCellJsonPath('$.data[1]', "['first-name']")).toBe("$.data[1]['first-name']");
    expect(buildCellJsonPath('$[2]', '')).toBe('$[2]');
  });

  it('suggests sanitized variable keys from JSONPath expressions', () => {
    expect(suggestVariableKey('$.data[0].access_token')).toBe('access_token');
    expect(suggestVariableKey("$.users[1]['user-email']")).toBe('user-email');
    expect(suggestVariableKey('$[2]')).toBe('item_2');
    expect(suggestVariableKey('$', 'Total Count')).toBe('Total_Count');
    expect(suggestVariableKey('$')).toBe('extracted_value');
  });

  it('validates variable keys properly', () => {
    expect(isValidVariableKey('auth_token')).toBe(true);
    expect(isValidVariableKey('user.id-1')).toBe(true);
    expect(isValidVariableKey('')).toBe(false);
    expect(isValidVariableKey('   ')).toBe(false);
    expect(isValidVariableKey('has space')).toBe(false);
    expect(isValidVariableKey('{{nested}}')).toBe(false);
  });

  it('builds quick JSONPath examples based on inspection metadata', () => {
    const inspection: InspectResponseResultDto = {
      responseId: 'res-1',
      isValidJson: true,
      bodyTruncated: false,
      rootKind: 'object',
      errorMessage: null,
      defaultTablePath: '$.data',
      tableCandidates: [
        { path: '$.data', kind: 'objectArray', rowCount: 3, estimatedColumns: 5 },
      ],
    };

    expect(buildQuickJsonPathExamples(inspection)).toEqual([
      '$',
      '$.data',
      '$.data[0]',
      '$.data[*]',
    ]);
  });
});

describe('responseInspectionStore', () => {
  beforeEach(() => {
    useResponseInspectionStore.getState().clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('deduplicates concurrent inspect calls and serves cached entry afterward', async () => {
    let resolveInspect!: (value: InspectResponseResultDto) => void;
    const inspectSpy = vi.spyOn(sendaClient.response, 'inspect').mockImplementation(
      () =>
        new Promise<InspectResponseResultDto>((resolve) => {
          resolveInspect = resolve;
        }),
    );

    const p1 = useResponseInspectionStore.getState().ensureInspected('res-1');
    const p2 = useResponseInspectionStore.getState().ensureInspected('res-1');

    expect(inspectSpy).toHaveBeenCalledTimes(1);

    const dto: InspectResponseResultDto = {
      responseId: 'res-1',
      isValidJson: true,
      bodyTruncated: false,
      rootKind: 'array',
      errorMessage: null,
      defaultTablePath: '$',
      tableCandidates: [{ path: '$', kind: 'objectArray', rowCount: 2, estimatedColumns: 2 }],
    };
    resolveInspect(dto);

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toEqual(dto);
    expect(r2).toEqual(dto);

    const r3 = await useResponseInspectionStore.getState().ensureInspected('res-1');
    expect(r3).toEqual(dto);
    expect(inspectSpy).toHaveBeenCalledTimes(1);
  });

  it('marks entry as expired when backend returns NOT_FOUND', async () => {
    vi.spyOn(sendaClient.response, 'inspect').mockRejectedValue(
      new RpcClientError(IpcErrorCodes.NotFound, "Response 'res-gone' was not found."),
    );

    const result = await useResponseInspectionStore.getState().ensureInspected('res-gone');
    expect(result).toBeNull();

    const entry = useResponseInspectionStore.getState().entries['res-gone'];
    expect(entry?.expired).toBe(true);
    expect(entry?.error).toContain('expired');
  });
});
