// Ledgerline backend: zero-dependency Node server (JSON API + static files + JSON-file persistence).
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { randomBytes, scrypt as _scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const scrypt = promisify(_scrypt);
const here = dirname(fileURLToPath(import.meta.url));
const PUBLIC = join(here, 'public');
const DATA_FILE = join(here, 'data', 'db.json');
const PORT = Number(process.env.PORT ?? 4175);
const SYMBOLS = { USD: '$', GHS: 'GH₵', EUR: '€' };
const METHODS = ['Bank transfer', 'Cash', 'Mobile money', 'Card'];
const DECLINED_CARD = '4000000000000002';

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const bad = (m) => new HttpError(400, m);

/* ---------------- clock (tests can freeze "today") ---------------- */
let clock = null;
const today = () => clock ?? new Date().toISOString().slice(0, 10);
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(new Date(s + 'T00:00:00Z').getTime());
const fmt = (cents, cur = 'USD') => `${SYMBOLS[cur] ?? '$'}${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const emailOk = (s) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s);

/* ---------------- passwords ---------------- */
async function hash(pw, salt = randomBytes(16).toString('hex')) { return `${salt}:${(await scrypt(pw, salt, 32)).toString('hex')}`; }
async function verify(pw, stored) { const [salt, key] = stored.split(':'); return timingSafeEqual(await scrypt(pw, salt, 32), Buffer.from(key, 'hex')); }

/* ---------------- seed ---------------- */
async function seed() {
  const T = today();
  const ev = (d, text) => ({ at: d + 'T09:00:00.000Z', text });
  const line = (description, qty, price) => ({ description, qty, unitCents: Math.round(price * 100) });
  // A fresh object per invoice: sharing one `payments` array would make a payment on one invoice appear on all.
  const base = () => ({ discountType: 'none', discountValue: 0, taxRate: 10, notes: '', payments: [], viewed: false });
  const inv = (id, clientId, token, extra) => ({ id, number: `INV-${String(id).padStart(4, '0')}`, userId: 1, clientId, token, status: 'sent', ...base(), ...extra });
  return {
    seq: { user: 1, client: 3, invoice: 4, payment: 3 },
    users: [{
      id: 1, name: 'Efua Adjei', email: 'owner@ledgerline.app', pass: await hash('ledger123'),
      business: 'Adjei Design Studio', currency: 'USD', taxRate: 10, termsDays: 14,
    }],
    clients: [
      { id: 1, userId: 1, name: 'Kumasi Coffee Roasters', email: 'accounts@kumasicoffee.test', address: 'Adum, Kumasi' },
      { id: 2, userId: 1, name: 'Osei Architects', email: 'billing@osei-arch.test', address: 'East Legon, Accra' },
      { id: 3, userId: 1, name: 'Greenfield School', email: 'bursar@greenfield.test', address: 'Tema, Greater Accra' },
    ],
    invoices: [
      inv(1, 1, 'tok-paid-0001', {
        issueDate: addDays(T, -40), dueDate: addDays(T, -26),
        items: [line('Logo design', 1, 1200), line('Brand guidelines', 1, 800)],
        payments: [{ id: 1, cents: 2200_00, method: 'Bank transfer', date: addDays(T, -20), note: '', by: 'owner' }],
        events: [ev(addDays(T, -40), 'Invoice created'), ev(addDays(T, -40), 'Invoice sent to accounts@kumasicoffee.test'), ev(addDays(T, -20), 'Payment of $2,200.00 recorded')],
      }),
      inv(2, 2, 'tok-overdue-0002', {
        issueDate: addDays(T, -30), dueDate: addDays(T, -16),
        items: [line('Website design (hours)', 40, 75), line('Hosting setup', 1, 150)],
        payments: [{ id: 2, cents: 1000_00, method: 'Mobile money', date: addDays(T, -10), note: 'Deposit', by: 'owner' }],
        events: [ev(addDays(T, -30), 'Invoice created'), ev(addDays(T, -30), 'Invoice sent to billing@osei-arch.test'), ev(addDays(T, -10), 'Payment of $1,000.00 recorded')],
      }),
      inv(3, 3, 'tok-sent-0003', {
        issueDate: addDays(T, -5), dueDate: addDays(T, 9),
        items: [line('Poster series', 3, 220)],
        events: [ev(addDays(T, -5), 'Invoice created'), ev(addDays(T, -5), 'Invoice sent to bursar@greenfield.test')],
      }),
      inv(4, 1, 'tok-draft-0004', {
        status: 'draft', issueDate: T, dueDate: addDays(T, 14),
        items: [line('Packaging concept', 1, 950)],
        events: [ev(T, 'Invoice created')],
      }),
    ],
  };
}

let db;
const sessions = new Map();
async function save() { await mkdir(dirname(DATA_FILE), { recursive: true }); await writeFile(DATA_FILE, JSON.stringify(db, null, 2)); }
async function load() { try { db = JSON.parse(await readFile(DATA_FILE, 'utf8')); } catch { db = await seed(); await save(); } }

/* ---------------- money rules (the server is the authority) ---------------- */
function compute(inv, user) {
  const lines = inv.items.map((i) => Math.round(i.qty * i.unitCents));
  const subtotal = lines.reduce((a, b) => a + b, 0);
  const discount = inv.discountType === 'percent' ? Math.round((subtotal * inv.discountValue) / 100)
    : inv.discountType === 'fixed' ? Math.min(Math.round(inv.discountValue * 100), subtotal) : 0;
  const tax = Math.round(((subtotal - discount) * inv.taxRate) / 100);
  const total = subtotal - discount + tax;
  const paid = inv.payments.reduce((s, p) => s + p.cents, 0);
  const balance = total - paid;
  let status;
  if (inv.status === 'draft' || inv.status === 'void') status = inv.status;
  else if (balance <= 0) status = 'paid';
  else if (inv.dueDate < today()) status = 'overdue';
  else status = paid > 0 ? 'partial' : 'sent';
  return { lines, subtotal, discount, tax, total, paid, balance, displayStatus: status };
}
const payable = (c) => ['sent', 'partial', 'overdue'].includes(c.displayStatus);

/* ---------------- helpers ---------------- */
const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, business: u.business, currency: u.currency, taxRate: u.taxRate, termsDays: u.termsDays });
const clientOf = (inv) => db.clients.find((c) => c.id === inv.clientId);
const owner = (inv) => db.users.find((u) => u.id === inv.userId);
const log = (inv, text) => inv.events.push({ at: new Date().toISOString(), text });

function invoiceOut(inv, withToken = true) {
  const c = compute(inv), client = clientOf(inv);
  return {
    id: inv.id, number: inv.number, status: c.displayStatus, clientId: inv.clientId, clientName: client?.name ?? 'Unknown client',
    clientEmail: client?.email ?? '', issueDate: inv.issueDate, dueDate: inv.dueDate, discountType: inv.discountType, discountValue: inv.discountValue,
    taxRate: inv.taxRate, notes: inv.notes, ...(withToken ? { token: inv.token } : {}),
    items: inv.items.map((i, n) => ({ ...i, lineTotal: c.lines[n] })),
    subtotal: c.subtotal, discount: c.discount, tax: c.tax, total: c.total, paid: c.paid, balance: c.balance,
    payments: inv.payments, events: inv.events, viewed: inv.viewed,
  };
}

function need(ctx) { if (!ctx.user) throw new HttpError(401, 'Please sign in.'); return ctx.user; }
function mine(ctx, id) {
  const u = need(ctx);
  const inv = db.invoices.find((i) => i.id === Number(id) && i.userId === u.id);
  if (!inv) throw new HttpError(404, 'Invoice not found.');
  return inv;
}
function startSession(res, userId) {
  const token = randomBytes(24).toString('hex'); sessions.set(token, userId);
  res.setHeader('Set-Cookie', `sid=${token}; HttpOnly; Path=/; SameSite=Lax`);
}

function invoiceFields(b, user, partial) {
  const client = db.clients.find((c) => c.id === Number(b.clientId) && c.userId === user.id);
  if (!client) throw bad('Choose a client.');
  if (!isDate(b.issueDate)) throw bad('Enter an issue date.');
  if (!isDate(b.dueDate)) throw bad('Enter a due date.');
  if (b.dueDate < b.issueDate) throw bad('Due date cannot be before the issue date.');
  if (!Array.isArray(b.items) || b.items.length === 0) throw bad('Add at least one line item.');
  const items = b.items.map((i) => {
    const description = String(i.description ?? '').trim();
    const qty = Number(i.qty), price = Number(i.unitPrice);
    if (!description) throw bad('Each line needs a description.');
    if (!Number.isFinite(qty) || qty <= 0) throw bad('Quantity must be greater than 0.');
    if (!Number.isFinite(price) || price < 0) throw bad('Unit price cannot be negative.');
    return { description: description.slice(0, 120), qty, unitCents: Math.round(price * 100) };
  });
  const taxRate = b.taxRate === '' || b.taxRate == null ? 0 : Number(b.taxRate);
  if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) throw bad('Tax rate must be between 0 and 100.');
  const discountType = ['none', 'percent', 'fixed'].includes(b.discountType) ? b.discountType : 'none';
  const discountValue = discountType === 'none' ? 0 : Number(b.discountValue || 0);
  if (!Number.isFinite(discountValue) || discountValue < 0) throw bad('Discount cannot be negative.');
  if (discountType === 'percent' && discountValue > 100) throw bad('Discount cannot exceed 100%.');
  const fields = { clientId: client.id, issueDate: b.issueDate, dueDate: b.dueDate, items, taxRate, discountType, discountValue, notes: String(b.notes ?? '').slice(0, 500) };
  const sub = items.reduce((s, i) => s + Math.round(i.qty * i.unitCents), 0);
  if (discountType === 'fixed' && Math.round(discountValue * 100) > sub) throw bad('Discount cannot exceed the subtotal.');
  return fields;
}

/* ---------------- routes ---------------- */
const routes = [];
const route = (method, pattern, handler) => routes.push({ method, re: new RegExp(`^${pattern}$`), handler });

route('GET', '/api/me', (ctx) => ({ user: ctx.user ? publicUser(ctx.user) : null, today: today() }));

route('POST', '/api/auth/signup', async (ctx) => {
  const b = ctx.body, name = String(b.name ?? '').trim(), business = String(b.business ?? '').trim();
  const email = String(b.email ?? '').trim().toLowerCase(), password = String(b.password ?? '');
  if (!name) throw bad('Your name is required.');
  if (!business) throw bad('Business name is required.');
  if (!emailOk(email)) throw bad('Enter a valid email address.');
  if (password.length < 8) throw bad('Password must be at least 8 characters.');
  if (db.users.some((u) => u.email === email)) throw new HttpError(409, 'An account with that email already exists.');
  const user = { id: ++db.seq.user, name, email, pass: await hash(password), business, currency: 'USD', taxRate: 0, termsDays: 14 };
  db.users.push(user); await save(); startSession(ctx.res, user.id);
  return { user: publicUser(user) };
});
route('POST', '/api/auth/login', async (ctx) => {
  const email = String(ctx.body.email ?? '').trim().toLowerCase(), user = db.users.find((u) => u.email === email);
  if (!user || !(await verify(String(ctx.body.password ?? ''), user.pass))) throw new HttpError(401, 'Invalid email or password.');
  startSession(ctx.res, user.id); return { user: publicUser(user) };
});
route('POST', '/api/auth/logout', (ctx) => {
  if (ctx.token) sessions.delete(ctx.token);
  ctx.res.setHeader('Set-Cookie', 'sid=; HttpOnly; Path=/; Max-Age=0'); return null;
});

route('PATCH', '/api/settings', async (ctx) => {
  const u = need(ctx), b = ctx.body;
  const business = String(b.business ?? '').trim();
  const taxRate = Number(b.taxRate), termsDays = Number(b.termsDays);
  if (!business) throw bad('Business name is required.');
  if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) throw bad('Tax rate must be between 0 and 100.');
  if (!Number.isInteger(termsDays) || termsDays < 0 || termsDays > 90) throw bad('Payment terms must be between 0 and 90 days.');
  if (!SYMBOLS[b.currency]) throw bad('Choose a supported currency.');
  Object.assign(u, { business, taxRate, termsDays, currency: b.currency }); await save();
  return { user: publicUser(u) };
});

/* clients */
const clientOut = (c, user) => {
  const invs = db.invoices.filter((i) => i.clientId === c.id && i.status !== 'draft' && i.status !== 'void').map((i) => compute(i));
  return { ...c, invoiceCount: db.invoices.filter((i) => i.clientId === c.id).length,
    billed: invs.reduce((s, x) => s + x.total, 0), outstanding: invs.reduce((s, x) => s + Math.max(x.balance, 0), 0) };
};
function clientFields(b, user, selfId) {
  const name = String(b.name ?? '').trim(), email = String(b.email ?? '').trim().toLowerCase();
  if (!name) throw bad('Client name is required.');
  if (!emailOk(email)) throw bad('Enter a valid email address.');
  if (db.clients.some((c) => c.userId === user.id && c.id !== selfId && c.email === email)) throw new HttpError(409, 'You already have a client with that email.');
  return { name: name.slice(0, 80), email, address: String(b.address ?? '').trim().slice(0, 120) };
}
route('GET', '/api/clients', (ctx) => { const u = need(ctx); return { clients: db.clients.filter((c) => c.userId === u.id).map((c) => clientOut(c, u)) }; });
route('POST', '/api/clients', async (ctx) => {
  const u = need(ctx), c = { id: ++db.seq.client, userId: u.id, ...clientFields(ctx.body, u) };
  db.clients.push(c); await save(); ctx.status = 201; return { client: clientOut(c, u) };
});
route('PATCH', '/api/clients/(\\d+)', async (ctx) => {
  const u = need(ctx), c = db.clients.find((x) => x.id === Number(ctx.params[0]) && x.userId === u.id);
  if (!c) throw new HttpError(404, 'Client not found.');
  Object.assign(c, clientFields(ctx.body, u, c.id)); await save(); return { client: clientOut(c, u) };
});
route('DELETE', '/api/clients/(\\d+)', async (ctx) => {
  const u = need(ctx), i = db.clients.findIndex((x) => x.id === Number(ctx.params[0]) && x.userId === u.id);
  if (i < 0) throw new HttpError(404, 'Client not found.');
  if (db.invoices.some((v) => v.clientId === db.clients[i].id)) throw new HttpError(409, 'This client has invoices and cannot be deleted.');
  db.clients.splice(i, 1); await save(); return null;
});

/* invoices */
route('GET', '/api/invoices', (ctx) => {
  const u = need(ctx), q = String(ctx.query.get('q') ?? '').trim().toLowerCase(), status = ctx.query.get('status');
  let list = db.invoices.filter((i) => i.userId === u.id).map((i) => invoiceOut(i));
  if (status && status !== 'all') list = list.filter((i) => i.status === status);
  if (q) list = list.filter((i) => `${i.number} ${i.clientName}`.toLowerCase().includes(q));
  return { invoices: list.sort((a, b) => b.id - a.id) };
});
route('GET', '/api/invoices/(\\d+)', (ctx) => ({ invoice: invoiceOut(mine(ctx, ctx.params[0])) }));

route('POST', '/api/invoices', async (ctx) => {
  const u = need(ctx), f = invoiceFields(ctx.body, u);
  const id = ++db.seq.invoice, n = db.invoices.filter((i) => i.userId === u.id).length + 1;
  const inv = { id, number: `INV-${String(n).padStart(4, '0')}`, userId: u.id, token: randomBytes(9).toString('hex'), status: 'draft', payments: [], viewed: false, events: [], ...f };
  log(inv, 'Invoice created'); db.invoices.push(inv); await save(); ctx.status = 201;
  return { invoice: invoiceOut(inv) };
});
route('PATCH', '/api/invoices/(\\d+)', async (ctx) => {
  const inv = mine(ctx, ctx.params[0]);
  if (inv.status !== 'draft') throw new HttpError(409, 'Only drafts can be edited.');
  Object.assign(inv, invoiceFields(ctx.body, ctx.user)); log(inv, 'Draft updated'); await save();
  return { invoice: invoiceOut(inv) };
});
route('POST', '/api/invoices/(\\d+)/send', async (ctx) => {
  const inv = mine(ctx, ctx.params[0]);
  if (inv.status !== 'draft') throw new HttpError(409, 'Only drafts can be sent.');
  if (compute(inv).total <= 0) throw new HttpError(409, 'An invoice with a zero total cannot be sent.');
  inv.status = 'sent'; log(inv, `Invoice sent to ${clientOf(inv).email}`); await save();
  return { invoice: invoiceOut(inv) };
});
route('POST', '/api/invoices/(\\d+)/payments', async (ctx) => {
  const inv = mine(ctx, ctx.params[0]), c = compute(inv), cur = ctx.user.currency;
  if (!payable(c)) throw new HttpError(409, 'Only sent invoices with a balance can receive payments.');
  const cents = Math.round(Number(ctx.body.amount) * 100);
  if (!Number.isFinite(cents) || cents <= 0) throw bad('Enter an amount greater than 0.');
  if (cents > c.balance) throw bad(`Payment cannot exceed the balance due of ${fmt(c.balance, cur)}.`);
  const method = METHODS.includes(ctx.body.method) ? ctx.body.method : 'Bank transfer';
  const date = isDate(ctx.body.date) ? ctx.body.date : today();
  inv.payments.push({ id: ++db.seq.payment, cents, method, date, note: String(ctx.body.note ?? '').slice(0, 120), by: 'owner' });
  log(inv, `Payment of ${fmt(cents, cur)} recorded (${method})`); await save();
  return { invoice: invoiceOut(inv) };
});
route('POST', '/api/invoices/(\\d+)/remind', async (ctx) => {
  const inv = mine(ctx, ctx.params[0]), c = compute(inv);
  if (c.displayStatus !== 'overdue') throw new HttpError(409, 'Reminders can only be sent for overdue invoices.');
  log(inv, `Reminder sent to ${clientOf(inv).email}`); await save();
  return { invoice: invoiceOut(inv) };
});
route('POST', '/api/invoices/(\\d+)/void', async (ctx) => {
  const inv = mine(ctx, ctx.params[0]);
  if (inv.status === 'void') throw new HttpError(409, 'This invoice is already void.');
  if (inv.payments.length) throw new HttpError(409, 'Invoices with payments cannot be voided.');
  inv.status = 'void'; log(inv, 'Invoice voided'); await save();
  return { invoice: invoiceOut(inv) };
});
route('DELETE', '/api/invoices/(\\d+)', async (ctx) => {
  const inv = mine(ctx, ctx.params[0]);
  if (inv.status !== 'draft') throw new HttpError(409, 'Only drafts can be deleted. Void the invoice instead.');
  db.invoices.splice(db.invoices.indexOf(inv), 1); await save(); return null;
});

/* dashboard */
route('GET', '/api/dashboard', (ctx) => {
  const u = need(ctx), mineInv = db.invoices.filter((i) => i.userId === u.id);
  const comp = mineInv.map((i) => ({ i, c: compute(i) }));
  const open = comp.filter(({ c }) => payable(c));
  const month = today().slice(0, 7);
  const counts = { draft: 0, sent: 0, partial: 0, overdue: 0, paid: 0, void: 0 };
  comp.forEach(({ c }) => { counts[c.displayStatus]++; });
  return {
    outstanding: open.reduce((s, { c }) => s + c.balance, 0),
    overdue: open.filter(({ c }) => c.displayStatus === 'overdue').reduce((s, { c }) => s + c.balance, 0),
    paidThisMonth: mineInv.flatMap((i) => i.payments).filter((p) => p.date.startsWith(month)).reduce((s, p) => s + p.cents, 0),
    counts, recent: mineInv.map((i) => invoiceOut(i)).sort((a, b) => b.id - a.id).slice(0, 5), today: today(),
  };
});

/* client portal: no account needed, the unguessable link is the credential */
function portalInvoice(token) {
  const inv = db.invoices.find((i) => i.token === token);
  if (!inv || inv.status === 'draft') throw new HttpError(404, 'This invoice is not available.');
  return inv;
}
const portalOut = (inv) => {
  const o = invoiceOut(inv, false), u = owner(inv);
  return { ...o, business: u.business, currency: u.currency, clientEmail: undefined, events: undefined, viewed: undefined };
};
route('GET', '/api/portal/([\\w-]+)', async (ctx) => {
  const inv = portalInvoice(ctx.params[0]);
  if (!inv.viewed) { inv.viewed = true; log(inv, 'Viewed by client'); await save(); }
  return { invoice: portalOut(inv) };
});
route('POST', '/api/portal/([\\w-]+)/pay', async (ctx) => {
  const inv = portalInvoice(ctx.params[0]), c = compute(inv), cur = owner(inv).currency, b = ctx.body;
  if (c.displayStatus === 'paid') throw new HttpError(409, 'This invoice has already been paid.');
  if (!payable(c)) throw new HttpError(409, 'This invoice cannot be paid online.');
  const cents = b.amount === undefined || b.amount === '' ? c.balance : Math.round(Number(b.amount) * 100);
  if (!Number.isFinite(cents) || cents <= 0) throw bad('Enter an amount greater than 0.');
  if (cents > c.balance) throw bad(`Payment cannot exceed the balance due of ${fmt(c.balance, cur)}.`);
  const num = String(b.card ?? '').replace(/[\s-]/g, '');
  if (!/^\d{13,19}$/.test(num) || !luhn(num)) throw bad('Enter a valid card number.');
  const m = String(b.expiry ?? '').match(/^(\d{2})\/(\d{2})$/);
  if (!m || +m[1] < 1 || +m[1] > 12) throw bad('Enter a valid expiry date (MM/YY).');
  if (`20${m[2]}-${m[1]}` < today().slice(0, 7)) throw bad('This card has expired.');
  if (!/^\d{3,4}$/.test(String(b.cvc ?? ''))) throw bad('Enter a valid security code.');
  if (num === DECLINED_CARD) throw new HttpError(402, 'Your card was declined.');
  inv.payments.push({ id: ++db.seq.payment, cents, method: 'Card', date: today(), note: `Card ending ${num.slice(-4)}`, by: 'client' });
  log(inv, `Client paid ${fmt(cents, cur)} by card ending ${num.slice(-4)}`); await save();
  return { invoice: portalOut(inv) };
});
function luhn(n) {
  let sum = 0, alt = false;
  for (let i = n.length - 1; i >= 0; i--) { let d = +n[i]; if (alt) { d *= 2; if (d > 9) d -= 9; } sum += d; alt = !alt; }
  return sum % 10 === 0;
}

/* test support: disabled when NODE_ENV=production */
if (process.env.NODE_ENV !== 'production') {
  route('POST', '/api/test/reset', async () => { clock = '2026-10-12'; db = await seed(); sessions.clear(); await save(); return null; });
  route('POST', '/api/test/clock', (ctx) => {
    if (ctx.body.date !== null && !isDate(ctx.body.date)) throw bad('Invalid date.');
    clock = ctx.body.date; return { today: today() };
  });
}

/* ---------------- server ---------------- */
const STATIC = { '/app.js': ['app.js', 'text/javascript; charset=utf-8'], '/styles.css': ['styles.css', 'text/css; charset=utf-8'] };
const readBody = (req) => new Promise((resolve, reject) => {
  let raw = '';
  req.on('data', (c) => { raw += c; if (raw.length > 1e6) reject(new HttpError(413, 'Request too large.')); });
  req.on('end', () => { if (!raw) return resolve({}); try { resolve(JSON.parse(raw)); } catch { reject(bad('Invalid JSON.')); } });
});
function sendJson(res, status, data) {
  if (data === null || data === undefined) { res.writeHead(status === 200 ? 204 : status); return res.end(); }
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(data));
}

await load();

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) {
      const cookie = Object.fromEntries((req.headers.cookie ?? '').split(/;\s*/).filter(Boolean).map((p) => p.split('=')));
      const token = cookie.sid, user = token && sessions.has(token) ? db.users.find((u) => u.id === sessions.get(token)) : null;
      for (const r of routes) {
        const m = r.method === req.method && url.pathname.match(r.re);
        if (!m) continue;
        const ctx = { req, res, user, token, query: url.searchParams, params: m.slice(1), status: 200, body: ['POST', 'PATCH'].includes(req.method) ? await readBody(req) : {} };
        const out = await r.handler(ctx); // read ctx.status only after the handler has run (it may set 201)
        return sendJson(res, ctx.status, out);
      }
      throw new HttpError(404, 'Not found.');
    }
    const [name, type] = STATIC[url.pathname] ?? ['index.html', 'text/html; charset=utf-8'];
    res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
    res.end(await readFile(join(PUBLIC, name)));
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    if (status === 500) console.error(err);
    sendJson(res, status, { error: status === 500 ? 'Something went wrong.' : err.message });
  }
}).listen(PORT, process.env.HOST ?? '0.0.0.0', () => console.log(`Ledgerline on http://127.0.0.1:${PORT}`));
