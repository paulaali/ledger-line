import { beforeEach, describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { INV, openInvoice, reset, signIn } from './helpers';

describe('invoices', { tags: ['invoices'] }, () => {
  beforeEach(async ({ app, screen }) => {
    await reset(app);
    await signIn(app, screen);
  });

  test('the list filters by status and searches by client or number', async ({ app, screen }) => {
    await app.open('/invoices');
    const rows = screen.getByTestId('invoice-row');
    await expect(rows).toHaveCount(4);

    await screen.getByRole('tab', 'Draft').tap();
    await expect(rows).toHaveCount(1);
    await screen.getByRole('tab', 'Overdue').tap();
    await expect(rows).toContainText('INV-0002');
    await screen.getByRole('tab', 'Partially paid').tap();
    await expect(screen.getByText('No invoices found.')).toBeVisible();

    await screen.getByRole('tab', 'All').tap();
    await screen.getByLabel('Search invoices').fill('osei');
    await expect(rows).toHaveCount(1);
    await screen.getByLabel('Search invoices').fill('INV-0003');
    await expect(rows).toContainText('Greenfield School');
  });

  test('create an invoice with two lines, a discount and tax, then send it', async ({ app, screen }) => {
    await app.open('/invoices/new');
    await screen.getByLabel('Client').selectOption('Greenfield School');
    await screen.getByLabel('Description 1').fill('Workshop facilitation');
    await screen.getByLabel('Quantity 1').fill('2');
    await screen.getByLabel('Unit price 1').fill('150');
    await expect(screen.getByTestId('total')).toHaveText('$330.00'); // 300 + 10% default tax

    await screen.getByRole('button', 'Add line').tap();
    await screen.getByLabel('Description 2').fill('Printed materials');
    await screen.getByLabel('Unit price 2').fill('45');
    await screen.getByLabel('Discount', { exact: true }).selectOption('Percent (%)');
    await screen.getByLabel('Discount value').fill('10');
    // 345.00 - 34.50 = 310.50; tax 31.05; total 341.55
    await expect(screen.getByTestId('subtotal')).toHaveText('$345.00');
    await expect(screen.getByTestId('discount')).toHaveText('-$34.50');
    await expect(screen.getByTestId('tax')).toHaveText('$31.05');
    await expect(screen.getByTestId('total')).toHaveText('$341.55');

    await screen.getByRole('button', 'Save draft').tap();
    await expect(screen.getByTestId('invoice-number')).toHaveText('INV-0005');
    await expect(screen.getByTestId('invoice-status')).toHaveText('Draft');
    await expect(screen.getByTestId('line-item')).toHaveCount(2);
    await expect(screen.getByTestId('total')).toHaveText('$341.55');
    await expect(screen.getByTestId('doc-due')).toHaveText('26 Oct 2026'); // issue date + 14-day terms
    await expect(screen.getByTestId('balance')).toHaveCount(0); // nothing is owed on a draft

    await screen.getByRole('button', 'Send invoice').tap();
    await expect(screen.getByTestId('invoice-status')).toHaveText('Sent');
    await expect(screen.getByTestId('balance')).toHaveText('$341.55');
    await expect(screen.getByTestId('event-row').first()).toContainText('Invoice sent to bursar@greenfield.test');
  });

  test('"Save and send" creates and sends in one step', async ({ app, screen }) => {
    await app.open('/invoices/new');
    await screen.getByLabel('Client').selectOption('Kumasi Coffee Roasters');
    await screen.getByLabel('Description 1').fill('Menu redesign');
    await screen.getByLabel('Unit price 1').fill('500');
    await screen.getByRole('button', 'Save and send').tap();
    await expect(screen.getByTestId('invoice-status')).toHaveText('Sent');
    await expect(screen.getByTestId('balance')).toHaveText('$550.00');
  });

  test('the editor explains every kind of mistake', async ({ app, screen }) => {
    await app.open('/invoices/new');
    const alert = screen.getByRole('alert');
    const save = () => screen.getByRole('button', 'Save draft').tap();

    await save();
    await expect(alert).toHaveText('Choose a client.');
    await screen.getByLabel('Client').selectOption('Osei Architects');
    await screen.getByLabel('Due date').fill('2026-10-01');
    await save();
    await expect(alert).toHaveText('Due date cannot be before the issue date.');
    await screen.getByLabel('Due date').fill('2026-10-30');
    await save();
    await expect(alert).toHaveText('Each line needs a description.');
    await screen.getByLabel('Description 1').fill('Consulting');
    await screen.getByLabel('Quantity 1').fill('0');
    await save();
    await expect(alert).toHaveText('Quantity must be greater than 0.');
    await screen.getByLabel('Quantity 1').fill('1');
    await screen.getByLabel('Unit price 1').fill('-5');
    await save();
    await expect(alert).toHaveText('Unit price cannot be negative.');
    await screen.getByLabel('Unit price 1').fill('100');
    await screen.getByLabel('Tax rate (%)').fill('150');
    await save();
    await expect(alert).toHaveText('Tax rate must be between 0 and 100.');
    await screen.getByLabel('Tax rate (%)').fill('10');
    await screen.getByLabel('Discount', { exact: true }).selectOption('Percent (%)');
    await screen.getByLabel('Discount value').fill('120');
    await save();
    await expect(alert).toHaveText('Discount cannot exceed 100%.');
  });

  test('a draft can be edited, but a sent invoice is locked', async ({ app, screen, browser }) => {
    await openInvoice(app, INV.draft);
    await screen.getByRole('link', 'Edit draft').tap();
    await screen.getByLabel('Quantity 1').fill('2');
    await expect(screen.getByTestId('total')).toHaveText('$2,090.00'); // 2 x 950 + 10% tax
    await screen.getByRole('button', 'Save draft').tap();
    await expect(screen.getByTestId('total')).toHaveText('$2,090.00');

    await app.open(`/invoices/${INV.sent}/edit`);
    await expect(browser).toHaveURL(`/invoices/${INV.sent}`);
    await expect(screen.getByRole('link', 'Edit draft')).toHaveCount(0);
  });

  test('deleting a draft asks first and removes it', async ({ app, screen, browser }) => {
    await openInvoice(app, INV.draft);
    await screen.getByRole('button', 'Delete draft').tap();
    await screen.getByRole('button', 'Keep draft').tap();
    await expect(screen.getByTestId('invoice-status')).toHaveText('Draft');

    await screen.getByRole('button', 'Delete draft').tap();
    await screen.getByRole('button', 'Yes, delete draft').tap();
    await expect(browser).toHaveURL('/invoices');
    await expect(screen.getByTestId('invoice-row')).toHaveCount(3);
  });

  test('an unpaid invoice can be voided, one with payments cannot', async ({ app, screen }) => {
    await openInvoice(app, INV.overdue);
    await expect(screen.getByRole('button', 'Void invoice')).toHaveCount(0); // it has a $1,000 deposit

    await openInvoice(app, INV.sent);
    await screen.getByRole('button', 'Void invoice').tap();
    await screen.getByRole('button', 'Yes, void invoice').tap();
    await expect(screen.getByTestId('invoice-status')).toHaveText('Void');
    await expect(screen.getByText('No actions available for this invoice.')).toBeVisible();
    await expect(screen.getByRole('button', 'Record payment')).toHaveCount(0);

    await app.open('/');
    await expect(screen.getByTestId('stat-outstanding')).toHaveText('$2,465.00'); // void invoices are not owed
  });
});
