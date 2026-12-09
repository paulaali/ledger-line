import { beforeEach, describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { reset, setClock, signIn } from './helpers';

describe('dashboard', { tags: ['dashboard'] }, () => {
  beforeEach(async ({ app, screen }) => {
    await reset(app);
    await signIn(app, screen);
  });

  test('shows what is owed, what is late and what came in this month', async ({ screen }) => {
    await expect(screen.getByTestId('stat-outstanding')).toHaveText('$3,191.00'); // 2,465.00 + 726.00
    await expect(screen.getByTestId('stat-overdue')).toHaveText('$2,465.00');
    await expect(screen.getByTestId('stat-paid')).toHaveText('$1,000.00');
    await expect(screen.getByTestId('count-draft')).toHaveText('1');
    await expect(screen.getByTestId('count-sent')).toHaveText('1');
    await expect(screen.getByTestId('count-partial')).toHaveText('0');
    await expect(screen.getByTestId('count-overdue')).toHaveText('1');
    await expect(screen.getByTestId('count-paid')).toHaveText('1');
    await expect(screen.getByTestId('recent-row')).toHaveCount(4);
  });

  test('a status chip opens the invoice list already filtered', async ({ screen, browser }) => {
    await screen.getByRole('link', /^Overdue/).tap();
    await expect(browser).toHaveURL(/status=overdue/);
    await expect(screen.getByTestId('invoice-row')).toHaveCount(1);
    await expect(screen.getByTestId('invoice-row')).toContainText('INV-0002');
  });

  test('time moves the numbers: an invoice that falls due becomes overdue', async ({ app, screen }) => {
    await setClock(app, '2026-10-25'); // INV-0003 was due 21 Oct
    await app.open('/');
    await expect(screen.getByText('as of 25 Oct 2026', { exact: false })).toBeVisible();
    await expect(screen.getByTestId('stat-overdue')).toHaveText('$3,191.00');
    await expect(screen.getByTestId('count-overdue')).toHaveText('2');
    await expect(screen.getByTestId('count-sent')).toHaveText('0');
    await expect(screen.getByTestId('stat-paid')).toHaveText('$1,000.00'); // still October

    await setClock(app, '2026-11-02');
    await app.open('/');
    await expect(screen.getByTestId('stat-paid')).toHaveText('$0.00'); // a new month starts at zero
    await expect(screen.getByTestId('stat-outstanding')).toHaveText('$3,191.00');
  });
});
