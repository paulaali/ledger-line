import { beforeEach, describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { INV, openInvoice, recordPayment, reset, signIn } from './helpers';

describe('recording payments', { tags: ['payments'] }, () => {
  beforeEach(async ({ app, screen }) => {
    await reset(app);
    await signIn(app, screen);
  });

  test('a part payment, then the rest, takes an invoice from sent to paid', async ({ app, screen }) => {
    await openInvoice(app, INV.sent); // $726.00
    await recordPayment(screen, '300', 'Cash');
    await expect(screen.getByTestId('invoice-status')).toHaveText('Partially paid');
    await expect(screen.getByTestId('balance')).toHaveText('$426.00');
    await expect(screen.getByTestId('payment-row')).toHaveCount(1);

    await expect(screen.getByLabel('Amount')).toHaveValue('426.00'); // the form offers the remaining balance
    await screen.getByRole('button', 'Record payment').tap();
    await expect(screen.getByTestId('invoice-status')).toHaveText('Paid');
    await expect(screen.getByTestId('balance')).toHaveText('$0.00');
    await expect(screen.getByTestId('payment-row')).toHaveCount(2);
    await expect(screen.getByRole('heading', 'Record a payment')).toHaveCount(0);
  });

  test('bad amounts are refused', async ({ app, screen }) => {
    await openInvoice(app, INV.sent);
    await recordPayment(screen, '5000');
    await expect(screen.getByRole('alert')).toHaveText('Payment cannot exceed the balance due of $726.00.');
    await recordPayment(screen, '0');
    await expect(screen.getByRole('alert')).toHaveText('Enter an amount greater than 0.');
    await expect(screen.getByTestId('invoice-status')).toHaveText('Sent');
  });

  test('paying off an overdue invoice updates the whole dashboard', async ({ app, screen }) => {
    await openInvoice(app, INV.overdue);
    await expect(screen.getByTestId('invoice-status')).toHaveText('Overdue');
    await expect(screen.getByTestId('balance')).toHaveText('$2,465.00');
    await screen.getByRole('button', 'Record payment').tap();
    await expect(screen.getByTestId('invoice-status')).toHaveText('Paid');

    await app.open('/');
    await expect(screen.getByTestId('stat-overdue')).toHaveText('$0.00');
    await expect(screen.getByTestId('stat-outstanding')).toHaveText('$726.00');
    await expect(screen.getByTestId('stat-paid')).toHaveText('$3,465.00'); // $1,000 earlier + $2,465 today
    await expect(screen.getByTestId('count-paid')).toHaveText('2');
  });

  test('a payment dated last month does not count as paid this month', async ({ app, screen }) => {
    await openInvoice(app, INV.sent);
    await screen.getByLabel('Date received').fill('2026-09-15');
    await recordPayment(screen, '100');
    await expect(screen.getByTestId('payment-row')).toContainText('15 Sep 2026');

    await app.open('/');
    await expect(screen.getByTestId('stat-paid')).toHaveText('$1,000.00'); // unchanged
    await expect(screen.getByTestId('stat-outstanding')).toHaveText('$3,091.00'); // 3,191 - 100
  });

  test('reminders exist only for overdue invoices', async ({ app, screen }) => {
    await openInvoice(app, INV.overdue);
    await screen.getByRole('button', 'Send reminder').tap();
    await expect(screen.getByTestId('event-row').first()).toContainText('Reminder sent to billing@osei-arch.test');

    await openInvoice(app, INV.sent);
    await expect(screen.getByRole('button', 'Send reminder')).toHaveCount(0);
  });

  test('a draft cannot take payments', async ({ app, screen }) => {
    await openInvoice(app, INV.draft);
    await expect(screen.getByRole('heading', 'Record a payment')).toHaveCount(0);
    await expect(screen.getByRole('button', 'Send invoice')).toBeVisible();
  });
});
