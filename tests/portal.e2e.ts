import { beforeEach, describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import type { Screen } from 'e2e';
import { INV, openInvoice, reset, signIn, signOut } from './helpers';

// The client side of an invoice: no account, just the public link the owner shares.
describe('client payment page', { tags: ['portal'] }, () => {
  const SENT = '/pay/tok-sent-0003'; // INV-0003, $726.00

  beforeEach(async ({ app }) => {
    await reset(app);
  });

  const payWith = async (screen: Screen, card: string, expiry = '12/30', cvc = '123') => {
    await screen.getByLabel('Card number').fill(card);
    await screen.getByLabel('Expiry (MM/YY)').fill(expiry);
    await screen.getByLabel('CVC').fill(cvc);
    await screen.getByRole('button', 'Pay now').tap();
  };

  test('a client opens the link without an account and the owner can see it was viewed', async ({ app, screen }) => {
    await app.open(SENT);
    await expect(screen.getByTestId('invoice-number')).toHaveText('INV-0003');
    await expect(screen.getByText('Adjei Design Studio')).toBeVisible();
    await expect(screen.getByTestId('doc-client')).toHaveText('Greenfield School');
    await expect(screen.getByTestId('balance')).toHaveText('$726.00');
    await expect(screen.getByRole('link', 'Dashboard')).toHaveCount(0); // no app chrome for a client

    await signIn(app, screen);
    await openInvoice(app, INV.sent);
    await expect(screen.getByTestId('event-row').first()).toContainText('Viewed by client');
  });

  test('paying in full by card settles the invoice for both sides', async ({ app, screen }) => {
    await app.open(SENT);
    await payWith(screen, '4242 4242 4242 4242');
    await expect(screen.getByText('Payment received. Thank you!')).toBeVisible();
    await expect(screen.getByTestId('invoice-status')).toHaveText('Paid');
    await expect(screen.getByTestId('balance')).toHaveText('$0.00');
    await expect(screen.getByRole('button', 'Pay now')).toHaveCount(0);

    await signIn(app, screen);
    await openInvoice(app, INV.sent);
    await expect(screen.getByTestId('invoice-status')).toHaveText('Paid');
    await expect(screen.getByTestId('payment-row')).toContainText('Card ending 4242');
    await app.open('/');
    await expect(screen.getByTestId('stat-outstanding')).toHaveText('$2,465.00');
    await expect(screen.getByTestId('stat-paid')).toHaveText('$1,726.00');
  });

  test('a client can pay part of the balance', async ({ app, screen }) => {
    await app.open(SENT);
    await screen.getByLabel('Amount to pay').fill('200');
    await payWith(screen, '4242424242424242');
    await expect(screen.getByTestId('invoice-status')).toHaveText('Partially paid');
    await expect(screen.getByTestId('balance')).toHaveText('$526.00');
    await expect(screen.getByRole('button', 'Pay now')).toBeVisible(); // still payable
  });

  test('card problems are explained and nothing is charged', async ({ app, screen }) => {
    await app.open(SENT);
    const alert = screen.getByRole('alert');

    await payWith(screen, '1234');
    await expect(alert).toHaveText('Enter a valid card number.');
    await payWith(screen, '4242 4242 4242 4242', '13/30');
    await expect(alert).toHaveText('Enter a valid expiry date (MM/YY).');
    await payWith(screen, '4242 4242 4242 4242', '01/20');
    await expect(alert).toHaveText('This card has expired.');
    await payWith(screen, '4242 4242 4242 4242', '12/30', 'ab');
    await expect(alert).toHaveText('Enter a valid security code.');
    await payWith(screen, '4000 0000 0000 0002');
    await expect(alert).toHaveText('Your card was declined.');

    await screen.getByLabel('Amount to pay').fill('9999');
    await payWith(screen, '4242 4242 4242 4242');
    await expect(alert).toHaveText('Payment cannot exceed the balance due of $726.00.');

    await app.open(SENT);
    await expect(screen.getByTestId('balance')).toHaveText('$726.00'); // still owed in full
  });

  test('drafts and unknown links are not available', async ({ app, screen }) => {
    await app.open('/pay/tok-draft-0004');
    await expect(screen.getByRole('heading', 'Invoice unavailable')).toBeVisible();
    await app.open('/pay/not-a-real-token');
    await expect(screen.getByRole('heading', 'Invoice unavailable')).toBeVisible();
  });

  test('a paid invoice says so and offers no payment form', async ({ app, screen }) => {
    await app.open('/pay/tok-paid-0001');
    await expect(screen.getByText('This invoice has been paid in full. Thank you!')).toBeVisible();
    await expect(screen.getByRole('button', 'Pay now')).toHaveCount(0);
  });

  test('a voided invoice cannot be paid', async ({ app, screen }) => {
    await signIn(app, screen);
    await openInvoice(app, INV.sent);
    await screen.getByRole('button', 'Void invoice').tap();
    await screen.getByRole('button', 'Yes, void invoice').tap();
    await expect(screen.getByTestId('invoice-status')).toHaveText('Void');
    await signOut(screen);

    await app.open(SENT);
    await expect(screen.getByText('This invoice has been voided.')).toBeVisible();
    await expect(screen.getByRole('button', 'Pay now')).toHaveCount(0);
  });
});
