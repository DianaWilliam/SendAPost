import { expect, test } from '@playwright/test';

test.describe('HTTP History, Settings & Live i18n Switching', () => {
  test('records masked HTTP history, reopens entry in tab, and switches language pt-BR <-> en live', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByRole('button', { name: /List Users/ })).toBeVisible();

    // Send a request with secret Authorization header
    await page.getByRole('button', { name: /List Users/ }).click();
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.getByText('200 OK')).toBeVisible({ timeout: 10_000 });

    // Open HTTP History panel and verify masked entry
    await page.getByRole('button', { name: 'HTTP History' }).click();
    const historyDialog = page.getByRole('dialog', { name: 'HTTP History (Masked)' });
    await expect(historyDialog).toBeVisible();

    await historyDialog.getByText('List Users').first().click();
    await expect(historyDialog.getByText('Authorization: ***')).toBeVisible();
    await expect(historyDialog.getByText('mock-dev-secret-token')).toHaveCount(0);

    // Reopen entry in an ephemeral tab
    await historyDialog.getByRole('button', { name: 'Open in tab' }).click();
    await expect(historyDialog).toBeHidden();
    await expect(page.getByText('Unsaved draft (in memory)')).toBeVisible();
    await expect(page.getByLabel('Request URL')).toContainText(
      'https://api.dev.senda.local/v1/users',
    );

    // Open Settings and switch language to Português (Brasil)
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    const settingsDialog = page.getByRole('dialog', { name: 'Settings' });
    await expect(settingsDialog).toBeVisible();

    await settingsDialog.getByRole('button', { name: 'General & Workspaces' }).click();
    await settingsDialog.getByLabel('Language').selectOption('pt-BR');

    await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR');
    const ptSettingsDialog = page.getByRole('dialog', { name: 'Configurações' });
    await expect(ptSettingsDialog).toBeVisible();
    await expect(ptSettingsDialog.getByText('Geral e Workspaces').first()).toBeVisible();

    // Close Settings and verify translated UI across layout
    await ptSettingsDialog.getByRole('button', { name: 'Fechar configurações' }).click();
    await expect(page.getByRole('button', { name: 'Enviar', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Histórico HTTP' })).toBeVisible();

    // Switch back to English
    await page.getByRole('button', { name: 'Configurações', exact: true }).click();
    await expect(ptSettingsDialog).toBeVisible();
    await ptSettingsDialog.getByRole('button', { name: 'Geral e Workspaces' }).click();
    await ptSettingsDialog.getByLabel('Idioma').selectOption('en');

    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
    await page.getByRole('button', { name: 'Close settings' }).click();
    await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeVisible();
  });
});
