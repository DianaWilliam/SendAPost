import { describe, expect, it } from 'vitest';
import { MockBackendBridge } from './mockBridge';

describe('MockBackendBridge response inspection handlers', () => {
  it('inspects, projects, queries, and extracts variables into Runtime layer', async () => {
    const bridge = new MockBackendBridge();
    const boot = await bridge.invoke('app.getBootstrap');
    const firstRequest = boot.activeWorkspace?.requests[1]?.request;
    expect(firstRequest).toBeDefined();

    const execResult = await bridge.invoke('request.execute', {
      request: firstRequest!,
      environmentId: boot.activeWorkspace?.activeEnvironmentId ?? null,
    });
    expect(execResult.outcome).toBe('success');
    const responseId = execResult.response!.responseId;

    // 1. Inspect structure
    const inspection = await bridge.invoke('response.inspect', { responseId });
    expect(inspection.isValidJson).toBe(true);
    expect(inspection.defaultTablePath).toBe('$.data');
    expect(inspection.tableCandidates.some((c) => c.path === '$.data' && c.rowCount === 3)).toBe(
      true,
    );

    // 2. Project table with search, sorting, and pagination
    const projectedAll = await bridge.invoke('response.projectTable', {
      responseId,
      sourcePath: '$.data',
      maxFlattenDepth: 2,
      sortColumnKey: '.id',
      sortDirection: 'desc',
      offset: 0,
      limit: 2,
    });
    expect(projectedAll.totalRows).toBe(3);
    expect(projectedAll.hasMore).toBe(true);
    expect(projectedAll.rows[0].rowIndex).toBe(2);
    expect(projectedAll.columns.some((c) => c.key === '.profile.department')).toBe(true);

    const projectedFiltered = await bridge.invoke('response.projectTable', {
      responseId,
      sourcePath: '$.data',
      search: 'hopper',
    });
    expect(projectedFiltered.filteredRows).toBe(1);
    expect(projectedFiltered.rows[0].rowJsonPath).toBe('$.data[1]');

    // 3. Query JSONPath (valid + invalid)
    const queryOk = await bridge.invoke('response.queryJsonPath', {
      responseId,
      expression: '$.data[*].name',
    });
    expect(queryOk.isSuccess).toBe(true);
    expect(queryOk.totalMatches).toBe(3);
    expect(queryOk.matches[0].normalizedPath).toBe('$.data[0].name');
    expect(queryOk.matches[0].displayValue).toBe('Ada Lovelace');

    const queryBad = await bridge.invoke('response.queryJsonPath', {
      responseId,
      expression: 'data[0]',
    });
    expect(queryBad.isSuccess).toBe(false);
    expect(queryBad.errorPosition).toBe(0);

    // 4. Extract normal + secret to Runtime and verify via variables.inspect
    const extractPublic = await bridge.invoke('response.extractToRuntime', {
      responseId,
      jsonPath: '$.data[0].name',
      variableKey: 'lead_name',
      isSecret: false,
    });
    expect(extractPublic.variableKey).toBe('lead_name');
    expect(extractPublic.valuePreview).toBe('Ada Lovelace');
    expect(extractPublic.isSecret).toBe(false);

    const extractSecret = await bridge.invoke('response.extractToRuntime', {
      responseId,
      jsonPath: '$.data[1].role',
      variableKey: 'secret_role',
      isSecret: true,
    });
    expect(extractSecret.valuePreview).toBe('***');
    expect(extractSecret.isSecret).toBe(true);

    const inspectedVars = await bridge.invoke('variables.inspect', {
      environmentId: boot.activeWorkspace?.activeEnvironmentId ?? null,
    });
    const leadVar = inspectedVars.variables.find((v) => v.key === 'lead_name');
    const secretVar = inspectedVars.variables.find((v) => v.key === 'secret_role');
    expect(leadVar?.effectiveLayer).toBe('Runtime');
    expect(leadVar?.previewValue).toBe('Ada Lovelace');
    expect(secretVar?.effectiveLayer).toBe('Runtime');
    expect(secretVar?.isSecret).toBe(true);
    expect(secretVar?.previewValue).toBe('••••••');
  });
});
