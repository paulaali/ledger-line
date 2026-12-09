import { beforeEach, describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { OWNER, reset, signIn, signOut, submitLogin } from './helpers';

describe('accounts and access', { tags: ['auth'] }, () => {
  beforeEach(async ({ app }) => {
    await reset(app);
  });

  test('sign-up rejects bad input one problem at a time', async ({ app, screen }) => {
    await app.open('/signup');
    const alert = screen.getByRole('alert');
    const submit = () => screen.getByRole('button', 'Create account').tap();

    await submit();
    await expect(alert).toHaveText('Your name is required.');
    await screen.getByLabel('Your name').fill('Kofi Boateng');
    await submit();
    await expect(alert).toHaveText('Business name is required.');
    await screen.getByLabel('Business name').fill('Boateng Carpentry');
    await screen.getByLabel('Email').fill('not-an-email');
    await submit();
    await expect(alert).toHaveText('Enter a valid email address.');
    await screen.getByLabel('Email').fill('kofi@example.com');
    await screen.getByLabel('Password').fill('short');
    await submit();
    await expect(alert).toHaveText('Password must be at least 8 characters.');
    await screen.getByLabel('Email').fill(OWNER.email);
    await screen.getByLabel('Password').fill('long-enough-1');
    await submit();
    await expect(alert).toHaveText('An account with that email already exists.');
  });

  test('a new business signs up and starts with an empty dashboard', async ({ app, screen }) => {
    await app.open('/signup');
    await screen.getByLabel('Your name').fill('Kofi Boateng');
    await screen.getByLabel('Business name').fill('Boateng Carpentry');
    await screen.getByLabel('Email').fill('kofi@example.com');
    await screen.getByLabel('Password').fill('sawdust-2026');
    await screen.getByRole('button', 'Create account').tap();

    await expect(screen.getByRole('heading', 'Dashboard')).toBeVisible();
    await expect(screen.getByText('Boateng Carpentry', { exact: false }).first()).toBeVisible();
    await expect(screen.getByTestId('stat-outstanding')).toHaveText('$0.00');
    await expect(screen.getByText('No invoices found.')).toBeVisible();

    await signOut(screen);
    await signIn(app, screen, { email: 'kofi@example.com', password: 'sawdust-2026' });
    await expect(screen.getByRole('heading', 'Dashboard')).toBeVisible();
  });

  test('a wrong password is refused', async ({ app, screen }) => {
    await submitLogin(app, screen, { email: OWNER.email, password: 'wrong-password' });
    await expect(screen.getByRole('alert')).toHaveText('Invalid email or password.');
    await expect(screen.getByRole('button', 'Sign out')).toHaveCount(0);
  });

  test('guests are sent to sign in and then back to the page they wanted', async ({ app, screen, browser }) => {
    await app.open('/invoices');
    await expect(browser).toHaveURL(/\/login/);
    await screen.getByLabel('Email').fill(OWNER.email);
    await screen.getByLabel('Password').fill(OWNER.password);
    await screen.getByRole('button', 'Sign in').tap();
    await expect(screen.getByRole('heading', 'Invoices')).toBeVisible();
    await expect(browser).toHaveURL('/invoices');
  });

  test('one business can never see another business\'s data', async ({ app, screen }) => {
    await app.open('/signup');
    await screen.getByLabel('Your name').fill('Kofi Boateng');
    await screen.getByLabel('Business name').fill('Boateng Carpentry');
    await screen.getByLabel('Email').fill('kofi@example.com');
    await screen.getByLabel('Password').fill('sawdust-2026');
    await screen.getByRole('button', 'Create account').tap();
    await expect(screen.getByRole('heading', 'Dashboard')).toBeVisible();

    await app.open('/invoices/2');
    await expect(screen.getByRole('heading', 'Not found')).toBeVisible();
    await app.open('/clients');
    await expect(screen.getByText('No clients yet. Add your first one above.')).toBeVisible();
    await expect(screen.getByText('Osei Architects')).toHaveCount(0);
  });
});
