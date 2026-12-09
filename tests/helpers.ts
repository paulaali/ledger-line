import { expect } from 'e2e';
import type { App, Screen } from 'e2e';

export const OWNER = { email: 'owner@ledgerline.app', password: 'ledger123' };

/** Restore the seed data (frozen clock: 12 Oct 2026, owner account, 3 clients, 4 invoices). */
export async function reset(app: App) {
  const res = await fetch(new URL('/api/test/reset', app.baseUrl), { method: 'POST' });
  if (!res.ok) throw new Error(`reset failed: ${res.status}`);
}

/** Move the server's "today" (an ISO date), or pass null to use the real date. */
export async function setClock(app: App, date: string | null) {
  const res = await fetch(new URL('/api/test/clock', app.baseUrl), {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ date }),
  });
  if (!res.ok) throw new Error(`clock failed: ${res.status}`);
}

/** Submit the login form without waiting for the result (use for failure cases). */
export async function submitLogin(app: App, screen: Screen, who: { email: string; password: string }) {
  await app.open('/login');
  await screen.getByLabel('Email').fill(who.email);
  await screen.getByLabel('Password').fill(who.password);
  await screen.getByRole('button', 'Sign in').tap();
}

/** Sign in and wait until the session exists, so a following app.open() cannot race it. */
export async function signIn(app: App, screen: Screen, who = OWNER) {
  await submitLogin(app, screen, who);
  await expect(screen.getByRole('button', 'Sign out')).toBeVisible();
}

export async function signOut(screen: Screen) {
  await screen.getByRole('button', 'Sign out').tap();
  await expect(screen.getByRole('heading', 'Sign in')).toBeVisible();
}

/** Seed invoice ids: 1 paid, 2 overdue (balance $2,465.00), 3 sent ($726.00), 4 draft. A new invoice is 5. */
export const INV = { paid: 1, overdue: 2, sent: 3, draft: 4 } as const;
export const openInvoice = (app: App, id: number) => app.open(`/invoices/${id}`);

export async function recordPayment(screen: Screen, amount: string, method?: string) {
  await screen.getByLabel('Amount').fill(amount);
  if (method) await screen.getByLabel('Method').selectOption(method);
  await screen.getByRole('button', 'Record payment').tap();
}
