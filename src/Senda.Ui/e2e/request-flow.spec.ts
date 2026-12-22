import { expect, test } from '@playwright/test';

test.describe('Request Flow, Variable Resolution & Response Views', () => {
  test('edits URL/headers with dynamic and secret vars, previews with reveal toggle, sends and inspects response views', async ({
    page,
  }) => {
    await page.goto('/');

    // Seed workspace loads automatically in mock mode
    await expect(page.getByText('Demo API Workspace')).toBeVisible();
    await expect(page.getByRole('button', { name: /List Users/ })).toBeVisible();

    // Create a new request from the sidebar
    await page.getByRole('button', { name: 'New', exact: true }).click();

    const urlEditor = page.getByLabel('Request URL');
    await expect(urlEditor).toBeVisible();
    await urlEditor.click();
    await urlEditor.fill('{{baseUrl}}/{{apiVersion}}/users?traceId={{$guid}}');

    // Add Authorization header referencing secret {{apiToken}}
    await page.getByRole('button', { name: /^Headers/ }).click();
    await page.getByRole('button', { name: 'Add Row' }).click();

    const headerKeyInput = page.getByLabel('Header row 1');
    await headerKeyInput.fill('Authorization');
    await headerKeyInput.press('Escape');

    const headerValueInput = page.getByLabel('Value row 1');
    await headerValueInput.click();
    await headerValueInput.fill('Bearer {{apiToken}}');

    // Preview resolution with masked secret by default
    await page.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(page.getByText('Resolved Request Preview')).toBeVisible();
    await expect(
      page.getByText(/https:\/\/api\.dev\.senda\.local\/v1\/users\?traceId=[0-9a-f-]{36}/i),
    ).toBeVisible();
    await expect(page.getByText('Authorization: Bearer ***')).toBeVisible();

    // Toggle "Reveal secrets"
    await page.getByRole('button', { name: 'Reveal secrets' }).click();
    await expect(page.getByText('Authorization: Bearer mock-dev-secret-token')).toBeVisible();
    await page.getByRole('button', { name: 'Hide secrets' }).click();
    await expect(page.getByText('Authorization: Bearer ***')).toBeVisible();

    // Send request and inspect response views
    await page.getByRole('button', { name: 'Send', exact: true }).click();

    await expect(page.getByText('200 OK')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByLabel('Response Body')).toContainText('Ada Lovelace');

    // Inspect Headers tab in ResponsePane
    await page
      .getByRole('button', { name: /^Headers \(\d+\)/ })
      .last()
      .click();
    await expect(page.getByText('x-senda-mock')).toBeVisible();
    await expect(page.getByText('application/json; charset=utf-8')).toBeVisible();

    // Inspect Table view
    await page.getByRole('button', { name: /^Table/ }).click();
    await expect(page.getByText('Grace Hopper')).toBeVisible();
    await expect(page.getByText('Compiler Lead')).toBeVisible();
  });
});
