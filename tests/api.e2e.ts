import { beforeEach, describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { OWNER, reset, setClock } from './helpers';

// API tests: no browser, no model. They check the money rules and permissions the UI relies on.
describe('api', { tags: ['api'] }, () => {
  beforeEach(async ({ app }) => {
    await reset(app);
  });

  type Base = { baseUrl: string | undefined };
  const call = async (app: Base, path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) => {
    const res = await fetch(new URL(path, app.baseUrl), {
      method: init.method ?? 'GET',
      headers: { ...(init.body ? { 'content-type': 'application/json' } : {}), ...(init.cookie ? { cookie: init.cookie } : {}) },
      body: init.body ? JSON.stringify(init.body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : null, cookie: res.headers.get('set-cookie')?.split(';')[0] };
  };
  const login = async (app: Base, who = OWNER) => (await call(app, '/api/auth/login', { method: 'POST', body: who })).cookie!;
  const draft = (over: Record<string, unknown> = {}) => ({
    clientId: 1, issueDate: '2026-10-12', dueDate: '2026-10-26', taxRate: 10, discountType: 'none', discountValue: 0,
    items: [{ description: 'Widget', qty: 1, unitPrice: 100 }], ...over,
  });

  test('the dashboard, invoices and clients all require sign-in', async ({ app }) => {
    for (const path of ['/api/dashboard', '/api/invoices', '/api/invoices/1', '/api/clients']) {
      expect((await call(app, path)).status).toBe(401);
    }
    expect((await call(app, '/api/invoices', { method: 'POST', body: draft() })).status).toBe(401);
  });

  test('totals are computed from cents: quantity, discount, then tax', async ({ app }) => {
    const cookie = await login(app);
    // 3 x 19.99 = 59.97; 15% off = 8.9955 -> 9.00; 50.97 taxed at 8.25% = 4.205 -> 4.21; total 55.18
    const { status, json } = await call(app, '/api/invoices', {
      method: 'POST', cookie,
      body: draft({ taxRate: 8.25, discountType: 'percent', discountValue: 15, items: [{ description: 'Widget', qty: 3, unitPrice: 19.99 }] }),
    });
    expect(status).toBe(201);
    expect(json.invoice).toMatchObject({ number: 'INV-0005', status: 'draft', subtotal: 5997, discount: 900, tax: 421, total: 5518, balance: 5518 });
  });

  test('a fixed discount cannot exceed the subtotal', async ({ app }) => {
    const cookie = await login(app);
    const r = await call(app, '/api/invoices', { method: 'POST', cookie, body: draft({ discountType: 'fixed', discountValue: 500 }) });
    expect(r.status).toBe(400);
    expect(r.json.error).toBe('Discount cannot exceed the subtotal.');
  });

  test('only drafts can be edited, sent or deleted; sent invoices are locked', async ({ app }) => {
    const cookie = await login(app);
    expect((await call(app, '/api/invoices/3', { method: 'PATCH', cookie, body: draft() })).status).toBe(409); // sent
    expect((await call(app, '/api/invoices/3/send', { method: 'POST', cookie })).status).toBe(409);
    expect((await call(app, '/api/invoices/3', { method: 'DELETE', cookie })).status).toBe(409);

    expect((await call(app, '/api/invoices/4', { method: 'PATCH', cookie, body: draft() })).status).toBe(200); // draft
    expect((await call(app, '/api/invoices/4/send', { method: 'POST', cookie })).status).toBe(200);
    expect((await call(app, '/api/invoices/4', { method: 'DELETE', cookie })).status).toBe(409); // sent now
  });

  test('a zero-total invoice cannot be sent', async ({ app }) => {
    const cookie = await login(app);
    const { json } = await call(app, '/api/invoices', { method: 'POST', cookie, body: draft({ items: [{ description: 'Gift', qty: 1, unitPrice: 0 }] }) });
    const r = await call(app, `/api/invoices/${json.invoice.id}/send`, { method: 'POST', cookie });
    expect(r.status).toBe(409);
  });

  test('payments: only on sent invoices, never above the balance, status follows the money', async ({ app }) => {
    const cookie = await login(app);
    const pay = (id: number, amount: number) => call(app, `/api/invoices/${id}/payments`, { method: 'POST', cookie, body: { amount, method: 'Cash' } });

    expect((await pay(4, 10)).status).toBe(409); // draft
    expect((await pay(1, 10)).status).toBe(409); // already paid
    expect((await pay(3, 726.01)).status).toBe(400); // one cent too much
    const part = await pay(3, 26);
    expect(part.json.invoice).toMatchObject({ status: 'partial', paid: 2600, balance: 70000 });
    const rest = await pay(3, 700);
    expect(rest.json.invoice).toMatchObject({ status: 'paid', balance: 0 });
  });

  test('a payment on one invoice never shows up on another', async ({ app }) => {
    const cookie = await login(app);
    await call(app, '/api/invoices/3/payments', { method: 'POST', cookie, body: { amount: 100 } });
    for (const id of [1, 2, 4]) {
      const { payments } = (await call(app, `/api/invoices/${id}`, { cookie })).json.invoice;
      expect(payments.map((p: { cents: number }) => p.cents)).not.toContain(10000);
    }
    expect((await call(app, '/api/invoices/4', { cookie })).json.invoice.payments).toHaveLength(0);
    expect((await call(app, '/api/dashboard', { cookie })).json.paidThisMonth).toBe(110000); // 1,000 + 100, once
  });

  test('an invoice with payments cannot be voided', async ({ app }) => {
    const cookie = await login(app);
    expect((await call(app, '/api/invoices/2/void', { method: 'POST', cookie })).status).toBe(409);
    expect((await call(app, '/api/invoices/3/void', { method: 'POST', cookie })).json.invoice.status).toBe('void');
  });

  test('"overdue" is derived from the due date and the clock, not stored', async ({ app }) => {
    const cookie = await login(app);
    const status = async () => (await call(app, '/api/invoices/3', { cookie })).json.invoice.status;
    expect(await status()).toBe('sent'); // due 21 Oct, today is 12 Oct
    await setClock(app, '2026-10-21');
    expect(await status()).toBe('sent'); // due today is not late yet
    await setClock(app, '2026-10-22');
    expect(await status()).toBe('overdue');
  });

  test('another business\'s invoices are invisible and untouchable', async ({ app }) => {
    const other = await call(app, '/api/auth/signup', { method: 'POST', body: { name: 'Kofi', business: 'Boateng Carpentry', email: 'kofi@example.com', password: 'sawdust-2026' } });
    const cookie = other.cookie!;
    expect((await call(app, '/api/invoices', { cookie })).json.invoices).toHaveLength(0);
    expect((await call(app, '/api/invoices/2', { cookie })).status).toBe(404);
    expect((await call(app, '/api/invoices/2/payments', { method: 'POST', cookie, body: { amount: 1 } })).status).toBe(404);
    expect((await call(app, '/api/clients/1', { method: 'DELETE', cookie })).status).toBe(404);
    // and cannot bill the owner's clients
    expect((await call(app, '/api/invoices', { method: 'POST', cookie, body: draft() })).json.error).toBe('Choose a client.');
  });

  test('the public pay endpoint hides internals and enforces the card rules', async ({ app }) => {
    const view = await call(app, '/api/portal/tok-sent-0003');
    expect(view.status).toBe(200);
    expect(view.json.invoice).not.toHaveProperty('token');
    expect(view.json.invoice).not.toHaveProperty('events');
    expect((await call(app, '/api/portal/tok-draft-0004')).status).toBe(404);

    const pay = (card: string) => call(app, '/api/portal/tok-sent-0003/pay', { method: 'POST', body: { card, expiry: '12/30', cvc: '123' } });
    expect((await pay('4242 4242 4242 4241')).status).toBe(400); // fails the Luhn check
    expect((await pay('4000 0000 0000 0002')).status).toBe(402); // declined
    expect((await pay('4242 4242 4242 4242')).json.invoice.status).toBe('paid');
    expect((await pay('4242 4242 4242 4242')).status).toBe(409); // cannot pay twice
  });
});
