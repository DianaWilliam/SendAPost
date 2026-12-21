import { describe, expect, it } from 'vitest';
import { MockBackendBridge } from './mockBridge';
import {
  IpcEventNames,
  type RunnerBatchEventDto,
  type RunnerCompletedEventDto,
} from './types';

describe('MockBackendBridge runner flow', () => {
  it('supports pickDataFile, preview, streaming batch/completed, masked snapshot, and export', async () => {
    const bridge = new MockBackendBridge();
    const batches: RunnerBatchEventDto[] = [];
    let completed: RunnerCompletedEventDto | null = null;
    let resolveCompleted!: () => void;
    const completedPromise = new Promise<void>((resolve) => {
      resolveCompleted = resolve;
    });

    bridge.subscribe(IpcEventNames.RunnerBatch, (event) => {
      batches.push(event);
    });
    bridge.subscribe(IpcEventNames.RunnerCompleted, (event) => {
      completed = event;
      resolveCompleted();
    });

    const picked = await bridge.invoke('runner.pickDataFile', undefined);
    expect(picked.selectedPath).toBe('/mock/data/users.json');

    const preview = await bridge.invoke('runner.previewDataFile', {
      filePath: picked.selectedPath!,
      maxRows: 10,
    });
    expect(preview.totalRows).toBe(3);
    expect(preview.columns).toContain('userId');

    const started = await bridge.invoke('runner.start', {
      dataFilePath: preview.filePath,
      steps: [
        {
          requestId: 'req-health',
          assertions: [{ kind: 'statusCodeEquals', expectedInt: 200 }],
          extractions: [{ jsonPath: '$.token', variableKey: 'authToken', isSecret: true }],
        },
      ],
    });
    expect(started.totalIterations).toBe(3);
    expect(started.totalSteps).toBe(3);

    await completedPromise;

    expect(batches.length).toBeGreaterThanOrEqual(1);
    expect(completed!.status).toBe('completed');
    expect(completed!.summary.passedSteps).toBe(3);

    const snapshot = await bridge.invoke('runner.getRunSnapshot', { runId: started.runId });
    expect(snapshot.totalOutcomes).toBe(3);
    expect(snapshot.outcomes[0].extractions[0].valuePreview).toBe('***');

    const exported = await bridge.invoke('runner.exportReport', {
      runId: started.runId,
      format: 'csv',
    });
    expect(exported.exported).toBe(true);
    expect(exported.format).toBe('csv');

    bridge.dispose();
  });
});
