import { beforeEach, describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { INV, openInvoice, reset, signIn } from './helpers';

// Platform capabilities beyond plain clicking: visual comparison, screen sizes,
// network mocking and waiting on real requests. No AI model is used.
describe('platform capabilities', { tags: ['capabilities'] }, () => {
  beforeEach(async ({ app, screen }) => {
    await reset(app);
    await signIn(app, screen);
  });

  test('visual: the dashboard looks the same as its stored screenshot', async ({ app, screen }) => {
    await app.open('/');
    await expect(screen.getByRole('heading', 'Dashboard')).toBeVisible();
    await expect(screen).toHaveScreenshot('dashboard.png');
  });

  test('visual: one element (the Outstanding tile) matches its stored screenshot', async ({ app, screen }) => {
    await app.open('/');
    await expect(screen.getByTestId('stat-outstanding')).toHaveText('$3,191.00');
    await expect(screen.getByTestId('stat-outstanding')).toHaveScreenshot('outstanding.png');
  });

  test('screen size: the dashboard fits a phone without sideways scrolling', async ({ app, screen, browser }) => {
    await browser.setViewport({ width: 390, height: 844 });
    await app.open('/');
    await expect(screen.getByRole('heading', 'Dashboard')).toBeVisible();
    const width = await browser.evaluate(() => ({ page: document.documentElement.scrollWidth, screen: window.innerWidth }));
    expect(width.page).toBeLessThanOrEqual(width.screen); // fails if anything is wider than the phone
  });

  test('screen size: the invoice list fits a phone without sideways scrolling', async ({ app, screen, browser }) => {
    await browser.setViewport({ width: 390, height: 844 });
    await app.open('/invoices');
    await expect(screen.getByTestId('invoice-row')).toHaveCount(4);
    const width = await browser.evaluate(() => ({ page: document.documentElement.scrollWidth, screen: window.innerWidth }));
    expect(width.page).toBeLessThanOrEqual(width.screen); // fails if anything is wider than the phone
  });

  test('network mocking: an empty server answer shows the empty state', async ({ app, screen, browser }) => {
    await browser.route('**/api/invoices?**', async (route) => {
      await route.fulfill({ json: { invoices: [] } });
    });
    await app.open('/invoices');
    await expect(screen.getByText('No invoices found.')).toBeVisible();
  });

  test('network mocking: a failing server is handled without a blank page', async ({ app, screen, browser }) => {
    await browser.route('**/api/dashboard', async (route) => {
      await route.fulfill({ status: 500, json: { error: 'Something went wrong.' } });
    });
    await app.open('/');
    await expect(screen.getByText('Something went wrong.').first()).toBeVisible();
  });

  test('network waiting: sending a draft makes one real request that succeeds', async ({ app, screen, browser }) => {
    await openInvoice(app, INV.draft);
    const [response] = await Promise.all([
      browser.waitForResponse('**/api/invoices/*/send'),
      screen.getByRole('button', 'Send invoice').tap(),
    ]);
    expect(response.status).toBe(200);
    await expect(screen.getByTestId('invoice-status')).toHaveText('Sent');
  });

  test('browser state: signing out clears the session cookie', async ({ app, screen, browser }) => {
    await app.open('/');
    await screen.getByRole('button', 'Sign out').tap();
    await expect(screen.getByRole('heading', 'Sign in')).toBeVisible();
    const names = (await browser.cookies()).map((c) => c.name);
    expect(names).not.toContain('sid');
  });
});
