import { beforeEach, describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { reset, signIn } from './helpers';

describe('settings', { tags: ['settings'] }, () => {
  beforeEach(async ({ app, screen }) => {
    await reset(app);
    await signIn(app, screen);
    await app.open('/settings');
  });

  test('changing the currency changes every amount in the app', async ({ app, screen }) => {
    await screen.getByLabel('Currency').selectOption('GHS (GH₵)');
    await screen.getByRole('button', 'Save settings').tap();
    await expect(screen.getByText('Settings saved.')).toBeVisible();

    await app.open('/');
    await expect(screen.getByTestId('stat-outstanding')).toHaveText('GH₵3,191.00');
    await app.open('/invoices/2');
    await expect(screen.getByTestId('balance')).toHaveText('GH₵2,465.00');
    await app.open('/pay/tok-overdue-0002'); // the client sees the owner's currency too
    await expect(screen.getByTestId('balance')).toHaveText('GH₵2,465.00');
  });

  test('default tax rate and payment terms prefill new invoices', async ({ app, screen }) => {
    await screen.getByLabel('Default tax rate (%)').fill('5');
    await screen.getByLabel('Payment terms (days)').fill('30');
    await screen.getByRole('button', 'Save settings').tap();
    await expect(screen.getByText('Settings saved.')).toBeVisible();

    await app.open('/invoices/new');
    await expect(screen.getByLabel('Tax rate (%)')).toHaveValue('5');
    await expect(screen.getByLabel('Due date')).toHaveValue('2026-11-11'); // 12 Oct + 30 days
  });

  test('invalid settings are explained', async ({ screen }) => {
    const alert = screen.getByRole('alert');
    await screen.getByLabel('Business name').fill('');
    await screen.getByRole('button', 'Save settings').tap();
    await expect(alert).toHaveText('Business name is required.');
    await screen.getByLabel('Business name').fill('Adjei Design Studio');
    await screen.getByLabel('Default tax rate (%)').fill('150');
    await screen.getByRole('button', 'Save settings').tap();
    await expect(alert).toHaveText('Tax rate must be between 0 and 100.');
    await screen.getByLabel('Default tax rate (%)').fill('10');
    await screen.getByLabel('Payment terms (days)').fill('100');
    await screen.getByRole('button', 'Save settings').tap();
    await expect(alert).toHaveText('Payment terms must be between 0 and 90 days.');
  });
});
