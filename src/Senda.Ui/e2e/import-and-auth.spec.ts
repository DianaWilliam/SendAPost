import { expect, test } from '@playwright/test';

const SAMPLE_POSTMAN_COLLECTION = JSON.stringify(
  {
    info: {
      name: 'Orders API',
      schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    },
    variable: [{ key: 'ordersBaseUrl', value: 'https://orders.senda.local' }],
    item: [
      {
        name: 'Orders',
        item: [
          {
            name: 'Get Orders',
            request: {
              method: 'GET',
              url: '{{ordersBaseUrl}}/v1/orders',
            },
          },
          {
            name: 'Create Order',
            request: {
              method: 'POST',
              url: '{{ordersBaseUrl}}/v1/orders',
              body: {
                mode: 'raw',
                raw: '{"sku":"abc-1"}',
                options: { raw: { language: 'json' } },
              },
            },
          },
        ],
      },
    ],
  },
  null,
  2,
);

test.describe('Import (cURL & Collection) and Auth Configuration', () => {
  test('imports cURL, imports Postman collection (preview -> apply), and persists Bearer Auth on request', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByRole('button', { name: /List Users/ })).toBeVisible();

    // 1. Import cURL command
    await page.getByRole('button', { name: 'Import cURL' }).click();
    const curlDialog = page.getByRole('dialog', { name: 'Import cURL' });
    await expect(curlDialog).toBeVisible();

    await curlDialog
      .locator('textarea')
      .fill(
        "curl -X POST 'https://api.example.com/v1/checkout' -H 'Content-Type: application/json' -d '{\"total\":42}'",
      );

    await expect(curlDialog.getByText('https://api.example.com/v1/checkout')).toBeVisible();
    await curlDialog.getByRole('button', { name: 'Import Request' }).click();
    await expect(curlDialog).toBeHidden();
    await expect(page.getByLabel('Request URL')).toContainText(
      'https://api.example.com/v1/checkout',
    );

    // 2. Import Collection (preview -> apply)
    await page.getByRole('button', { name: 'Import Collection' }).click();
    const importDialog = page.getByRole('dialog', {
      name: 'Import Collection (Postman v2.1 / OpenAPI 3.x JSON)',
    });
    await expect(importDialog).toBeVisible();

    await importDialog
      .getByPlaceholder('Paste Postman v2.1 or OpenAPI 3.x JSON here...')
      .fill(SAMPLE_POSTMAN_COLLECTION);
    await importDialog.getByRole('button', { name: 'Preview', exact: true }).click();

    await expect(importDialog.getByText('Orders API (PostmanV21)')).toBeVisible();
    await expect(importDialog.getByText('1 folders • 2 requests • 1 variables')).toBeVisible();

    await importDialog.getByRole('button', { name: 'Import', exact: true }).click();
    await expect(importDialog).toBeHidden();

    await expect(page.getByRole('button', { name: /Get Orders/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Create Order/ })).toBeVisible();

    // 3. Configure Auth tab (Bearer Token) on imported request and verify state persistence
    const sidebar = page.getByRole('complementary');
    await sidebar.getByRole('button', { name: /Get Orders/ }).click();
    await page.getByRole('button', { name: /^Auth/ }).last().click();

    const authTypeSelect = page
      .locator('select')
      .filter({ has: page.locator('option[value="bearer"]') });
    await authTypeSelect.selectOption('bearer');

    const bearerTokenInput = page.getByLabel('Bearer token');
    await bearerTokenInput.click();
    await bearerTokenInput.fill('{{apiToken}}');

    await page.getByRole('button', { name: 'Save', exact: true }).click();

    // Switch away and back to verify persistence in workspace state
    await sidebar.getByRole('button', { name: /List Users/ }).click();
    await sidebar.getByRole('button', { name: /Get Orders/ }).click();
    await page.getByRole('button', { name: /^Auth/ }).last().click();

    await expect(authTypeSelect).toHaveValue('bearer');
    await expect(page.getByLabel('Bearer token')).toContainText('{{apiToken}}');

    // Verify Preview reflects Bearer Auth masking & reveal
    await page.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(page.getByText('Authorization: Bearer ***')).toBeVisible();
    await page.getByRole('button', { name: 'Reveal secrets' }).click();
    await expect(page.getByText('Authorization: Bearer mock-dev-secret-token')).toBeVisible();
  });
});
