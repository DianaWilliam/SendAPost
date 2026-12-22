import { expect, test } from '@playwright/test';

test.describe('Collection Runner & Load Test', () => {
  test('executes collection in Runner and runs a 1s Fixed VUs scenario in Load Test', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByRole('button', { name: /List Users/ })).toBeVisible();

    // 1. Collection Runner
    await page.getByRole('button', { name: 'Runner', exact: true }).click();
    await page.getByRole('button', { name: 'Add All' }).click();
    await expect(page.getByText('Steps (3)')).toBeVisible();

    await page.getByRole('button', { name: 'Run Collection' }).click();
    await expect(page.getByText('3 / 3 steps (100%)')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('completed', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Export JSON' })).toBeEnabled();

    // 2. Load Test (1s Fixed VUs)
    await page.getByRole('button', { name: 'Load Test', exact: true }).click();
    await page.getByLabel('Select request to add').selectOption('req-health');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.getByText('Scenario Steps (1)')).toBeVisible();

    await page.getByLabel('Duration (s)').fill('1');
    await page.getByRole('button', { name: 'Start Load Test' }).click();

    await expect(page.getByText('completed', { exact: true })).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('Total Requests')).toBeVisible();
    await expect(page.getByText('RPS (Avg)')).toBeVisible();
    await expect(page.getByText('Latency p95')).toBeVisible();
    await expect(page.getByRole('cell', { name: /Get Health/ })).toBeVisible();
  });
});
