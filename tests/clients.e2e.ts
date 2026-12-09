import { beforeEach, describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { reset, signIn } from './helpers';

describe('clients', { tags: ['clients'] }, () => {
  beforeEach(async ({ app, screen }) => {
    await reset(app);
    await signIn(app, screen);
    await app.open('/clients');
  });

  test('each client shows what they have been billed and what they still owe', async ({ screen }) => {
    const rows = screen.getByTestId('client-row');
    await expect(rows).toHaveCount(3);
    await expect(rows.filter({ hasText: 'Osei Architects' })).toContainText('$3,465.00');
    await expect(rows.filter({ hasText: 'Osei Architects' })).toContainText('$2,465.00');
    await expect(rows.filter({ hasText: 'Greenfield School' })).toContainText('$726.00');
    await expect(rows.filter({ hasText: 'Kumasi Coffee Roasters' })).toContainText('$2,200.00'); // drafts are not "billed"
  });

  test('adding a client validates the form and rejects duplicates', async ({ screen }) => {
    const alert = screen.getByRole('alert');
    await screen.getByRole('button', 'Add client').tap();
    await expect(alert).toHaveText('Client name is required.');
    await screen.getByLabel('Name').fill('Volta Foods');
    await screen.getByLabel('Email').fill('nope');
    await screen.getByRole('button', 'Add client').tap();
    await expect(alert).toHaveText('Enter a valid email address.');
    await screen.getByLabel('Email').fill('billing@osei-arch.test');
    await screen.getByRole('button', 'Add client').tap();
    await expect(alert).toHaveText('You already have a client with that email.');

    await screen.getByLabel('Email').fill('accounts@voltafoods.test');
    await screen.getByRole('button', 'Add client').tap();
    await expect(screen.getByTestId('client-row')).toHaveCount(4);
  });

  test('a client can be edited', async ({ screen }) => {
    await screen.getByRole('button', 'Edit Osei Architects').tap();
    await expect(screen.getByRole('heading', 'Edit client')).toBeVisible();
    await expect(screen.getByLabel('Name')).toHaveValue('Osei Architects');
    await screen.getByLabel('Name').fill('Osei & Partners Architects');
    await screen.getByRole('button', 'Save client').tap();
    await expect(screen.getByText('Osei & Partners Architects')).toBeVisible();
    await expect(screen.getByRole('heading', 'Add a client')).toBeVisible();
  });

  test('a client with invoices cannot be deleted; one without can', async ({ screen }) => {
    await screen.getByRole('button', 'Delete Osei Architects').tap();
    await expect(screen.getByText('This client has invoices and cannot be deleted.')).toBeVisible();
    await expect(screen.getByTestId('client-row')).toHaveCount(3);

    await screen.getByLabel('Name').fill('Volta Foods');
    await screen.getByLabel('Email').fill('accounts@voltafoods.test');
    await screen.getByRole('button', 'Add client').tap();
    await expect(screen.getByTestId('client-row')).toHaveCount(4);
    await screen.getByRole('button', 'Delete Volta Foods').tap();
    await expect(screen.getByTestId('client-row')).toHaveCount(3);
  });

  test('a new client is immediately available on a new invoice', async ({ app, screen }) => {
    await screen.getByLabel('Name').fill('Volta Foods');
    await screen.getByLabel('Email').fill('accounts@voltafoods.test');
    await screen.getByRole('button', 'Add client').tap();
    await expect(screen.getByTestId('client-row')).toHaveCount(4);

    await app.open('/invoices/new');
    await screen.getByLabel('Client').selectOption('Volta Foods');
    await expect(screen.getByLabel('Client')).toHaveValue('4');
  });
});
