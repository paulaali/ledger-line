// Ledgerline frontend: a dependency-free SPA with history-API routing.
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SYMBOLS = { USD: '$', GHS: 'GH₵', EUR: '€' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const STATUS_LABEL = { draft: 'Draft', sent: 'Sent', partial: 'Partially paid', overdue: 'Overdue', paid: 'Paid', void: 'Void' };
const METHODS = ['Bank transfer', 'Cash', 'Mobile money', 'Card'];

const money = (c, cur = state.user?.currency ?? 'USD') =>
  (c < 0 ? '-' : '') + (SYMBOLS[cur] ?? '$') + (Math.abs(c) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fdate = (iso) => { const [y, m, d] = iso.split('-').map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const pill = (s) => `<span class="pill s-${s}" data-testid="invoice-status">${STATUS_LABEL[s]}</span>`;
const setTitle = (t) => { document.title = `${t} · Ledgerline`; };

const state = { user: null, today: '', filter: { status: 'all', q: '' }, confirm: null, editingClient: null, invId: null };

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) { const e = new Error(data?.error || 'Something went wrong.'); e.status = res.status; throw e; }
  return data;
}

let toastTimer;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.classList.remove('show'); t.textContent = ''; }, 4000);
}
function navigate(path, replace = false) { history[replace ? 'replaceState' : 'pushState'](null, '', path); return route(); }

/* ---------- shell ---------- */
function renderChrome(path) {
  const guestPage = path === '/login' || path === '/signup' || path.startsWith('/pay/');
  document.body.dataset.layout = state.user && !guestPage ? 'app' : 'bare';
  if (!state.user) return;
  const link = (href, label, on) => `<a href="${href}" data-link${on ? ' aria-current="page"' : ''}>${label}</a>`;
  $('#nav').innerHTML = link('/', 'Dashboard', path === '/') + link('/invoices', 'Invoices', path.startsWith('/invoices'))
    + link('/clients', 'Clients', path === '/clients') + link('/settings', 'Settings', path === '/settings');
  $('#who').innerHTML = `<div><strong>${esc(state.user.business)}</strong><span class="muted">${esc(state.user.name)}</span></div><button class="btn ghost sm" type="button" data-act="signout">Sign out</button>`;
}

/* ---------- router ---------- */
async function route() {
  const path = location.pathname.replace(/\/+$/, '') || '/';
  state.confirm = null;
  renderChrome(path);
  const view = $('#view');
  let m;
  try {
    if (path === '/login') return loginPage(view);
    if (path === '/signup') return signupPage(view);
    if ((m = path.match(/^\/pay\/([\w-]+)$/))) return await portalPage(view, m[1]);
    if (!state.user) return navigate('/login?next=' + encodeURIComponent(location.pathname + location.search), true);
    if (path === '/') return await dashboardPage(view);
    if (path === '/invoices') return await invoicesPage(view);
    if (path === '/invoices/new') return await editorPage(view, null);
    if ((m = path.match(/^\/invoices\/(\d+)$/))) return await detailPage(view, m[1]);
    if ((m = path.match(/^\/invoices\/(\d+)\/edit$/))) return await editorPage(view, m[1]);
    if (path === '/clients') return await clientsPage(view);
    if (path === '/settings') return settingsPage(view);
    setTitle('Not found');
    view.innerHTML = '<div class="auth"><h1>Page not found</h1><p class="sub">That page does not exist.</p><a class="btn" href="/" data-link>Back to the dashboard</a></div>';
  } catch (e) {
    if (e.status === 401) { state.user = null; return navigate('/login', true); }
    if (e.status === 404) { setTitle('Not found'); view.innerHTML = `<div class="auth"><h1>Not found</h1><p class="sub">${esc(e.message)}</p><a class="btn" href="/invoices" data-link>Back to invoices</a></div>`; return; }
    view.innerHTML = `<div class="card msg err" role="alert">${esc(e.message)}</div>`;
  }
}

/* ---------- auth ---------- */
const nextPath = () => { const n = new URLSearchParams(location.search).get('next'); return n && n.startsWith('/') && !n.startsWith('//') ? n : '/'; };
function authPage(view, { title, sub, fields, button, alt, onSubmit }) {
  setTitle(title);
  view.innerHTML = `<div class="auth"><a class="brand" href="/" data-link><span class="mark" aria-hidden="true"></span>Ledgerline</a>
    <h1>${title}</h1><p class="sub">${sub}</p>
    <form id="auth-form" novalidate>${fields}<button class="btn block" type="submit">${button}</button><p id="auth-error" class="msg err" role="alert"></p></form>
    <p class="hint">${alt}</p></div>`;
  $('#auth-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const err = $('#auth-error'), btn = $('#auth-form button'); err.textContent = ''; btn.disabled = true;
    try { await onSubmit(); } catch (e) { err.textContent = e.message; btn.disabled = false; }
  });
}
function loginPage(view) {
  authPage(view, {
    title: 'Sign in', sub: 'Welcome back.', button: 'Sign in',
    fields: '<div class="field"><label for="email">Email</label><input id="email" type="email" autocomplete="username"></div><div class="field"><label for="password">Password</label><input id="password" type="password" autocomplete="current-password"></div>',
    alt: 'New to Ledgerline? <a href="/signup" data-link>Create an account</a><br><br>Demo: owner@ledgerline.app / ledger123',
    async onSubmit() {
      const { user } = await api('/api/auth/login', { method: 'POST', body: { email: $('#email').value, password: $('#password').value } });
      state.user = user; toast(`Welcome back, ${user.name.split(' ')[0]}.`); await navigate(nextPath(), true);
    },
  });
}
function signupPage(view) {
  authPage(view, {
    title: 'Create your account', sub: 'Invoice clients and get paid, in minutes.', button: 'Create account',
    fields: ['name|Your name|name', 'business|Business name|organization', 'email|Email|email', 'password|Password|new-password']
      .map((f) => { const [id, label, ac] = f.split('|'); return `<div class="field"><label for="${id}">${label}</label><input id="${id}" autocomplete="${ac}"${id === 'password' ? ' type="password"' : ''}></div>`; }).join(''),
    alt: 'Already have an account? <a href="/login" data-link>Sign in</a>',
    async onSubmit() {
      const body = Object.fromEntries(['name', 'business', 'email', 'password'].map((k) => [k, $('#' + k).value]));
      const { user } = await api('/api/auth/signup', { method: 'POST', body });
      state.user = user; toast(`Welcome, ${user.name.split(' ')[0]}!`); await navigate('/', true);
    },
  });
}

/* ---------- shared invoice markup ---------- */
function invoiceTable(list, rowId = 'invoice-row') {
  if (!list.length) return '<div class="card empty">No invoices found.</div>';
  return `<div class="table-wrap"><table><thead><tr><th>Invoice</th><th>Client</th><th>Issued</th><th>Due</th><th class="r">Total</th><th class="r">Balance</th><th>Status</th></tr></thead><tbody>
    ${list.map((i) => `<tr data-testid="${rowId}"><td><a href="/invoices/${i.id}" data-link>${i.number}</a></td><td>${esc(i.clientName)}</td><td>${fdate(i.issueDate)}</td><td>${fdate(i.dueDate)}</td>
      <td class="r">${money(i.total)}</td><td class="r">${money(i.balance)}</td><td>${pill(i.status)}</td></tr>`).join('')}</tbody></table></div>`;
}

function docHtml(inv, business, m) {
  const row = (label, value, testid, cls = '') => `<div class="${cls}"><span>${label}</span><span${testid ? ` data-testid="${testid}"` : ''}>${value}</span></div>`;
  return `
    <div class="top"><div><div class="biz">${esc(business)}</div><small>Invoice</small></div>
      <div style="text-align:right"><h1 data-testid="invoice-number">${inv.number}</h1>${pill(inv.status)}</div></div>
    <div class="top"><div><small>Billed to</small><strong data-testid="doc-client">${esc(inv.clientName)}</strong></div>
      <div><small>Issued</small>${fdate(inv.issueDate)}</div><div><small>Due</small><span data-testid="doc-due">${fdate(inv.dueDate)}</span></div></div>
    <table><thead><tr><th>Description</th><th class="r">Qty</th><th class="r">Unit price</th><th class="r">Amount</th></tr></thead><tbody>
      ${inv.items.map((i) => `<tr data-testid="line-item"><td>${esc(i.description)}</td><td class="r">${+i.qty}</td><td class="r">${m(i.unitCents)}</td><td class="r">${m(i.lineTotal)}</td></tr>`).join('')}</tbody></table>
    <div class="sum">
      ${row('Subtotal', m(inv.subtotal), 'subtotal')}
      ${inv.discount ? row(inv.discountType === 'percent' ? `Discount (${+inv.discountValue}%)` : 'Discount', '-' + m(inv.discount), 'discount') : ''}
      ${row(`Tax (${+inv.taxRate}%)`, m(inv.tax), 'tax')}
      ${row('Total', m(inv.total), 'total', 'grand')}
      ${inv.paid ? row('Paid', '-' + m(inv.paid), 'paid') : ''}
      ${inv.status !== 'draft' ? row('Balance due', m(inv.balance), 'balance', 'due') : ''}
    </div>
    ${inv.notes ? `<p style="margin-top:22px"><small>Notes</small>${esc(inv.notes)}</p>` : ''}`;
}

/* ---------- dashboard ---------- */
async function dashboardPage(view) {
  setTitle('Dashboard');
  const d = await api('/api/dashboard'); state.today = d.today;
  view.innerHTML = `
    <div class="head"><div><h1>Dashboard</h1><p>${esc(state.user.business)} · as of ${fdate(d.today)}</p></div><a class="btn" href="/invoices/new" data-link>New invoice</a></div>
    <div class="stats">
      <div class="stat primary"><span class="k">Outstanding</span><span class="v" data-testid="stat-outstanding">${money(d.outstanding)}</span></div>
      <div class="stat ${d.overdue ? 'warn' : ''}"><span class="k">Overdue</span><span class="v" data-testid="stat-overdue">${money(d.overdue)}</span></div>
      <div class="stat"><span class="k">Paid this month</span><span class="v" data-testid="stat-paid">${money(d.paidThisMonth)}</span></div></div>
    <div class="chips">${['draft', 'sent', 'partial', 'overdue', 'paid'].map((s) => `<a class="chip s-${s}" href="/invoices?status=${s}" data-link>${STATUS_LABEL[s]}<b data-testid="count-${s}">${d.counts[s]}</b></a>`).join('')}</div>
    <h2 style="margin-bottom:10px">Recent invoices</h2>${invoiceTable(d.recent, 'recent-row')}`;
}

/* ---------- invoice list ---------- */
const STATUS_TABS = [['all', 'All'], ['draft', 'Draft'], ['sent', 'Sent'], ['partial', 'Partially paid'], ['overdue', 'Overdue'], ['paid', 'Paid'], ['void', 'Void']];
let tableSeq = 0, searchTimer;
async function invoicesPage(view) {
  setTitle('Invoices');
  const p = new URLSearchParams(location.search);
  state.filter = { status: p.get('status') || 'all', q: p.get('q') || '' };
  view.innerHTML = `
    <div class="head"><h1>Invoices</h1><a class="btn" href="/invoices/new" data-link>New invoice</a></div>
    <div class="toolbar"><div role="tablist" aria-label="Invoice status" id="status-tabs"></div>
      <div class="search"><label for="q">Search invoices</label><input id="q" type="search" placeholder="Number or client" autocomplete="off" value="${esc(state.filter.q)}"></div></div>
    <div id="inv-table"></div>`;
  drawStatusTabs(); await loadInvoiceTable();
}
function drawStatusTabs() {
  $('#status-tabs').innerHTML = STATUS_TABS.map(([v, l]) => `<button type="button" role="tab" data-act="status-tab" data-status="${v}" aria-selected="${state.filter.status === v}">${l}</button>`).join('');
}
async function loadInvoiceTable() {
  const seq = ++tableSeq, { status, q } = state.filter;
  const { invoices } = await api(`/api/invoices?status=${encodeURIComponent(status)}&q=${encodeURIComponent(q)}`);
  if (seq !== tableSeq || !$('#inv-table')) return;
  $('#inv-table').innerHTML = invoiceTable(invoices);
  const qs = new URLSearchParams(); if (status !== 'all') qs.set('status', status); if (q) qs.set('q', q);
  history.replaceState(null, '', '/invoices' + (qs.size ? '?' + qs : ''));
}

/* ---------- invoice editor ---------- */
let ed;
const calc = (p) => {
  const lines = p.items.map((i) => Math.round((+i.qty || 0) * Math.round((+i.unitPrice || 0) * 100)));
  const subtotal = lines.reduce((a, b) => a + b, 0), v = +p.discountValue || 0;
  const discount = p.discountType === 'percent' ? Math.round((subtotal * v) / 100) : p.discountType === 'fixed' ? Math.min(Math.round(v * 100), subtotal) : 0;
  const tax = Math.round(((subtotal - discount) * (+p.taxRate || 0)) / 100);
  return { lines, subtotal, discount, tax, total: subtotal - discount + tax };
};
function readPayload() {
  return {
    clientId: $('#f-client').value, issueDate: $('#f-issue').value, dueDate: $('#f-due').value, items: ed.lines.map((l) => ({ ...l })),
    taxRate: $('#f-tax').value, discountType: $('#f-dtype').value, discountValue: $('#f-dval').value, notes: $('#f-notes').value,
  };
}
function drawLines() {
  $('#lines').innerHTML = ed.lines.map((l, i) => `
    <div class="line-row" data-testid="line-row">
      <input aria-label="Description ${i + 1}" data-line="${i}" data-k="description" value="${esc(l.description)}" placeholder="What did you deliver?">
      <input aria-label="Quantity ${i + 1}" data-line="${i}" data-k="qty" inputmode="decimal" value="${esc(l.qty)}">
      <input aria-label="Unit price ${i + 1}" data-line="${i}" data-k="unitPrice" inputmode="decimal" value="${esc(l.unitPrice)}" placeholder="0.00">
      <output class="money" data-line-total="${i}"></output>
      <button type="button" class="iconbtn" data-act="remove-line" data-i="${i}" aria-label="Remove line ${i + 1}" ${ed.lines.length === 1 ? 'disabled' : ''}>&times;</button>
    </div>`).join('');
  drawPreview();
}
function drawPreview() {
  const c = calc(readPayload()), cur = state.user.currency;
  c.lines.forEach((t, i) => { const o = document.querySelector(`[data-line-total="${i}"]`); if (o) o.textContent = money(t, cur); });
  $('#preview').innerHTML = `<div><span>Subtotal</span><span data-testid="subtotal">${money(c.subtotal)}</span></div>
    ${c.discount ? `<div><span>Discount</span><span data-testid="discount">-${money(c.discount)}</span></div>` : ''}
    <div><span>Tax</span><span data-testid="tax">${money(c.tax)}</span></div>
    <div class="grand"><span>Total</span><span data-testid="total">${money(c.total)}</span></div>`;
}
async function editorPage(view, id) {
  const { clients } = await api('/api/clients');
  let inv = null;
  if (id) {
    inv = (await api('/api/invoices/' + id)).invoice;
    if (inv.status !== 'draft') { toast('Only drafts can be edited.'); return navigate('/invoices/' + id, true); }
  }
  setTitle(inv ? `Edit ${inv.number}` : 'New invoice');
  if (!clients.length) {
    view.innerHTML = '<div class="head"><h1>New invoice</h1></div><div class="card"><p>Add a client before creating your first invoice.</p><a class="btn" href="/clients" data-link>Add a client</a></div>';
    return;
  }
  const issue = inv?.issueDate ?? state.today, due = inv?.dueDate ?? addDays(issue, state.user.termsDays);
  ed = { id: inv?.id ?? null, dueTouched: !!inv, lines: inv ? inv.items.map((i) => ({ description: i.description, qty: String(i.qty), unitPrice: String(i.unitCents / 100) })) : [{ description: '', qty: '1', unitPrice: '' }] };
  view.innerHTML = `
    <div class="head"><div><h1>${inv ? `Edit ${inv.number}` : 'New invoice'}</h1><p>Drafts can be changed until you send them.</p></div></div>
    <form id="inv-form" class="card" novalidate>
      <div class="grid2">
        <div class="field"><label for="f-client">Client</label><select id="f-client"><option value="">Choose a client…</option>${clients.map((c) => `<option value="${c.id}"${inv?.clientId === c.id ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
        <div class="field"><label for="f-issue">Issue date</label><input id="f-issue" type="date" value="${issue}"></div>
        <div class="field"><label for="f-due">Due date</label><input id="f-due" type="date" value="${due}"></div>
      </div>
      <div class="lbl">Line items</div>
      <div class="line-head"><span>Description</span><span>Qty</span><span>Unit price</span><span style="text-align:right">Amount</span><span></span></div>
      <div class="lines" id="lines"></div>
      <button type="button" class="btn ghost sm" data-act="add-line" style="margin-top:10px">Add line</button>
      <div class="editor-foot">
        <div><div class="grid2">
            <div class="field"><label for="f-tax">Tax rate (%)</label><input id="f-tax" inputmode="decimal" value="${inv ? +inv.taxRate : +state.user.taxRate}"></div>
            <div class="field"><label for="f-dtype">Discount</label><select id="f-dtype">${[['none', 'None'], ['percent', 'Percent (%)'], ['fixed', 'Fixed amount']].map(([v, l]) => `<option value="${v}"${inv?.discountType === v ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
            <div class="field"><label for="f-dval">Discount value</label><input id="f-dval" inputmode="decimal" value="${inv && inv.discountValue ? inv.discountValue : ''}"></div></div>
          <div class="field"><label for="f-notes">Notes</label><textarea id="f-notes" rows="3" maxlength="500" placeholder="Payment details, thank-you note…">${esc(inv?.notes ?? '')}</textarea></div></div>
        <div class="sum" id="preview"></div>
      </div>
      <p id="form-error" class="msg err" role="alert"></p>
      <div class="actions"><button class="btn" type="submit">Save draft</button><button class="btn ghost" type="button" data-act="save-send">Save and send</button>
        <a class="btn ghost" href="${inv ? '/invoices/' + inv.id : '/invoices'}" data-link>Cancel</a></div>
    </form>`;
  drawLines();
}
async function saveInvoice(send) {
  const err = $('#form-error'); err.textContent = '';
  try {
    const body = readPayload();
    const { invoice } = ed.id ? await api('/api/invoices/' + ed.id, { method: 'PATCH', body }) : await api('/api/invoices', { method: 'POST', body });
    ed.id = invoice.id;
    if (send) { await api(`/api/invoices/${invoice.id}/send`, { method: 'POST' }); toast(`${invoice.number} sent to ${invoice.clientEmail}.`); } else toast('Draft saved.');
    await navigate('/invoices/' + invoice.id);
  } catch (e) { err.textContent = e.message; }
}

/* ---------- invoice detail ---------- */
async function detailPage(view, id) {
  state.invId = id;
  const { invoice: inv } = await api('/api/invoices/' + id);
  setTitle(inv.number);
  const payable = ['sent', 'partial', 'overdue'].includes(inv.status), cf = state.confirm;
  const confirmBox = cf ? `<div class="confirm" role="alertdialog" aria-label="Confirm ${cf}"><p>${cf === 'void' ? 'Void this invoice? This cannot be undone.' : 'Delete this draft? This cannot be undone.'}</p>
      <div class="actions"><button class="btn danger sm" type="button" data-act="do-${cf}">${cf === 'void' ? 'Yes, void invoice' : 'Yes, delete draft'}</button><button class="btn ghost sm" type="button" data-act="cancel-confirm">${cf === 'void' ? 'Keep invoice' : 'Keep draft'}</button></div></div>` : '';
  const actions = [
    inv.status === 'draft' ? `<a class="btn" href="/invoices/${inv.id}/edit" data-link>Edit draft</a><button class="btn" type="button" data-act="send">Send invoice</button><button class="btn danger" type="button" data-act="ask-delete">Delete draft</button>` : '',
    inv.status === 'overdue' ? '<button class="btn ghost" type="button" data-act="remind">Send reminder</button>' : '',
    inv.status !== 'void' && inv.status !== 'draft' && !inv.payments.length ? '<button class="btn danger" type="button" data-act="ask-void">Void invoice</button>' : '',
  ].join('');
  view.innerHTML = `
    <div class="head"><a class="muted" href="/invoices" data-link>&larr; All invoices</a></div>
    <div class="detail">
      <article class="paper">${docHtml(inv, state.user.business, money)}</article>
      <div class="rail">
        <section class="card"><h2>Actions</h2>${actions ? `<div class="actions">${actions}</div>` : '<p class="muted" style="margin:0">No actions available for this invoice.</p>'}${confirmBox ? `<div style="margin-top:12px">${confirmBox}</div>` : ''}</section>
        ${payable ? `<form class="card" id="record-form" novalidate><h2>Record a payment</h2>
          <div class="field"><label for="p-amount">Amount</label><input id="p-amount" inputmode="decimal" value="${(inv.balance / 100).toFixed(2)}"></div>
          <div class="grid2"><div class="field"><label for="p-method">Method</label><select id="p-method">${METHODS.map((x) => `<option>${x}</option>`).join('')}</select></div>
            <div class="field"><label for="p-date">Date received</label><input id="p-date" type="date" value="${state.today}"></div></div>
          <div class="field"><label for="p-note">Note</label><input id="p-note" maxlength="120"></div>
          <p id="pay-error" class="msg err" role="alert"></p><button class="btn block" type="submit">Record payment</button></form>` : ''}
        ${inv.payments.length ? `<section class="card"><h2>Payments</h2><ul class="list">${inv.payments.map((p) => `<li data-testid="payment-row"><span>${fdate(p.date)}<small>${esc(p.method)}${p.note ? ' · ' + esc(p.note) : ''}</small></span><strong class="money">${money(p.cents)}</strong></li>`).join('')}</ul></section>` : ''}
        ${inv.status !== 'draft' && inv.status !== 'void' ? `<section class="card"><h2>Client payment link</h2><div class="linkbox"><input id="plink" aria-label="Payment link" readonly value="${location.origin}/pay/${inv.token}"><a class="btn ghost sm" href="/pay/${inv.token}" data-link>Open client view</a></div></section>` : ''}
        <section class="card"><h2>Activity</h2><ul class="list">${[...inv.events].reverse().map((e) => `<li data-testid="event-row"><span>${esc(e.text)}</span><small class="muted">${fdate(e.at.slice(0, 10))}</small></li>`).join('')}</ul></section>
      </div>
    </div>`;
}
const refreshDetail = () => detailPage($('#view'), state.invId);

/* ---------- clients ---------- */
async function clientsPage(view) {
  setTitle('Clients');
  const { clients } = await api('/api/clients');
  const e = clients.find((c) => c.id === state.editingClient);
  view.innerHTML = `
    <div class="head"><h1>Clients</h1></div>
    <form id="client-form" class="card" novalidate style="margin-bottom:20px"><h2 style="margin-bottom:12px">${e ? 'Edit client' : 'Add a client'}</h2>
      <div class="grid2"><div class="field"><label for="c-name">Name</label><input id="c-name" value="${esc(e?.name)}"></div>
        <div class="field"><label for="c-email">Email</label><input id="c-email" type="email" value="${esc(e?.email)}"></div>
        <div class="field"><label for="c-addr">Address</label><input id="c-addr" value="${esc(e?.address)}"></div></div>
      <p id="client-error" class="msg err" role="alert"></p>
      <div class="actions"><button class="btn" type="submit">${e ? 'Save client' : 'Add client'}</button>${e ? '<button class="btn ghost" type="button" data-act="cancel-edit-client">Cancel</button>' : ''}</div></form>
    ${clients.length ? `<div class="table-wrap"><table><thead><tr><th>Client</th><th class="r">Invoices</th><th class="r">Billed</th><th class="r">Outstanding</th><th></th></tr></thead><tbody>
      ${clients.map((c) => `<tr data-testid="client-row"><td><strong>${esc(c.name)}</strong><br><span class="muted">${esc(c.email)}</span></td><td class="r">${c.invoiceCount}</td><td class="r">${money(c.billed)}</td><td class="r">${money(c.outstanding)}</td>
        <td class="r"><div class="actions" style="justify-content:flex-end"><button class="btn ghost sm" type="button" data-act="edit-client" data-id="${c.id}" aria-label="Edit ${esc(c.name)}">Edit</button>
        <button class="btn danger sm" type="button" data-act="delete-client" data-id="${c.id}" aria-label="Delete ${esc(c.name)}">Delete</button></div></td></tr>`).join('')}</tbody></table></div>` : '<div class="card empty">No clients yet. Add your first one above.</div>'}`;
}

/* ---------- settings ---------- */
function settingsPage(view) {
  setTitle('Settings'); const u = state.user;
  view.innerHTML = `
    <div class="head"><div><h1>Settings</h1><p>Defaults used for new invoices.</p></div></div>
    <form id="settings-form" class="card" style="max-width:560px" novalidate>
      <div class="field"><label for="s-biz">Business name</label><input id="s-biz" value="${esc(u.business)}"></div>
      <div class="grid2"><div class="field"><label for="s-tax">Default tax rate (%)</label><input id="s-tax" inputmode="decimal" value="${+u.taxRate}"></div>
        <div class="field"><label for="s-terms">Payment terms (days)</label><input id="s-terms" inputmode="numeric" value="${u.termsDays}"></div></div>
      <div class="field"><label for="s-cur">Currency</label><select id="s-cur">${Object.keys(SYMBOLS).map((c) => `<option value="${c}"${u.currency === c ? ' selected' : ''}>${c} (${SYMBOLS[c]})</option>`).join('')}</select></div>
      <p id="settings-error" class="msg err" role="alert"></p><button class="btn" type="submit">Save settings</button></form>`;
}

/* ---------- public payment page ---------- */
async function portalPage(view, token) {
  document.body.dataset.layout = 'bare';
  let inv;
  try { inv = (await api('/api/portal/' + token)).invoice; }
  catch (e) { setTitle('Invoice unavailable'); view.innerHTML = `<div class="auth"><h1>Invoice unavailable</h1><p class="sub">${esc(e.message)}</p></div>`; return; }
  drawPortal(view, token, inv, null);
}
function drawPortal(view, token, inv, banner) {
  const m = (c) => money(c, inv.currency), payable = ['sent', 'partial', 'overdue'].includes(inv.status);
  setTitle(`Invoice ${inv.number} from ${inv.business}`);
  view.innerHTML = `
    ${banner ? `<div class="banner" role="status">${banner}</div>` : ''}
    <article class="paper">${docHtml(inv, inv.business, m)}</article>
    ${inv.status === 'paid' && !banner ? '<div class="banner" style="margin-top:16px">This invoice has been paid in full. Thank you!</div>' : ''}
    ${inv.status === 'void' ? '<div class="banner" style="margin-top:16px">This invoice has been voided.</div>' : ''}
    ${payable ? `<form id="pay-form" class="card pay-card" novalidate data-token="${token}"><h2 style="margin-bottom:12px">Pay this invoice</h2>
      <div class="field"><label for="pf-amount">Amount to pay</label><input id="pf-amount" inputmode="decimal" value="${(inv.balance / 100).toFixed(2)}"></div>
      <div class="field"><label for="pf-card">Card number</label><input id="pf-card" inputmode="numeric" autocomplete="cc-number" placeholder="4242 4242 4242 4242"></div>
      <div class="grid2"><div class="field"><label for="pf-exp">Expiry (MM/YY)</label><input id="pf-exp" autocomplete="cc-exp" placeholder="MM/YY"></div>
        <div class="field"><label for="pf-cvc">CVC</label><input id="pf-cvc" inputmode="numeric" autocomplete="cc-csc"></div></div>
      <p id="pay-error" class="msg err" role="alert"></p><button class="btn block" type="submit">Pay now</button>
      <p class="hint">Demo cards: 4242 4242 4242 4242 succeeds; 4000 0000 0000 0002 is declined.</p></form>` : ''}
    <p class="portal-foot">Powered by Ledgerline</p>`;
}

/* ---------- events ---------- */
document.addEventListener('click', async (ev) => {
  const link = ev.target.closest('a[data-link]');
  if (link && !ev.metaKey && !ev.ctrlKey) { ev.preventDefault(); return navigate(link.getAttribute('href')); }
  const el = ev.target.closest('[data-act]');
  if (!el) return;
  const id = Number(el.dataset.id), post = (p, body) => api(p, { method: 'POST', body });
  try {
    switch (el.dataset.act) {
      case 'signout': await post('/api/auth/logout'); state.user = null; toast('Signed out.'); await navigate('/login'); break;
      case 'status-tab': state.filter.status = el.dataset.status; drawStatusTabs(); await loadInvoiceTable(); break;
      case 'add-line': ed.lines.push({ description: '', qty: '1', unitPrice: '' }); drawLines(); $(`[aria-label="Description ${ed.lines.length}"]`).focus(); break;
      case 'remove-line': ed.lines.splice(Number(el.dataset.i), 1); drawLines(); break;
      case 'save-send': await saveInvoice(true); break;
      case 'send': { const { invoice } = await post(`/api/invoices/${state.invId}/send`); toast(`${invoice.number} sent to ${invoice.clientEmail}.`); await refreshDetail(); break; }
      case 'remind': await post(`/api/invoices/${state.invId}/remind`); toast('Reminder sent.'); await refreshDetail(); break;
      case 'ask-void': state.confirm = 'void'; await refreshDetail(); break;
      case 'ask-delete': state.confirm = 'delete'; await refreshDetail(); break;
      case 'cancel-confirm': state.confirm = null; await refreshDetail(); break;
      case 'do-void': await post(`/api/invoices/${state.invId}/void`); state.confirm = null; toast('Invoice voided.'); await refreshDetail(); break;
      case 'do-delete': await api(`/api/invoices/${state.invId}`, { method: 'DELETE' }); toast('Draft deleted.'); await navigate('/invoices'); break;
      case 'edit-client': state.editingClient = id; await clientsPage($('#view')); $('#c-name').focus(); break;
      case 'cancel-edit-client': state.editingClient = null; await clientsPage($('#view')); break;
      case 'delete-client': await api(`/api/clients/${id}`, { method: 'DELETE' }); toast('Client deleted.'); await clientsPage($('#view')); break;
    }
  } catch (e) { toast(e.message); if (state.invId && $('#record-form')) await refreshDetail().catch(() => {}); }
});

document.addEventListener('input', (ev) => {
  const t = ev.target;
  if (t.dataset?.line !== undefined) { ed.lines[+t.dataset.line][t.dataset.k] = t.value; return drawPreview(); }
  if (t.id === 'f-due') ed.dueTouched = true;
  if (t.id === 'f-issue' && !ed.dueTouched && /^\d{4}-\d{2}-\d{2}$/.test(t.value)) $('#f-due').value = addDays(t.value, state.user.termsDays);
  if (t.id?.startsWith('f-')) drawPreview();
  if (t.id === 'q') { clearTimeout(searchTimer); searchTimer = setTimeout(() => { state.filter.q = t.value; loadInvoiceTable(); }, 150); }
});
document.addEventListener('change', (ev) => { if (ev.target.id?.startsWith('f-')) drawPreview(); });

document.addEventListener('submit', async (ev) => {
  const f = ev.target; ev.preventDefault();
  const fail = (sel, e) => { const n = $(sel); if (n) n.textContent = e.message; };
  if (f.id === 'inv-form') return saveInvoice(false);
  if (f.id === 'record-form') {
    try {
      await api(`/api/invoices/${state.invId}/payments`, { method: 'POST', body: { amount: $('#p-amount').value, method: $('#p-method').value, date: $('#p-date').value, note: $('#p-note').value } });
      toast('Payment recorded.'); await refreshDetail();
    } catch (e) { fail('#pay-error', e); }
  }
  if (f.id === 'pay-form') {
    const btn = f.querySelector('button[type="submit"]'); btn.disabled = true; $('#pay-error').textContent = '';
    try {
      const { invoice } = await api(`/api/portal/${f.dataset.token}/pay`, { method: 'POST', body: { amount: $('#pf-amount').value, card: $('#pf-card').value, expiry: $('#pf-exp').value, cvc: $('#pf-cvc').value } });
      drawPortal($('#view'), f.dataset.token, invoice, 'Payment received. Thank you!');
    } catch (e) { fail('#pay-error', e); btn.disabled = false; }
  }
  if (f.id === 'client-form') {
    const body = { name: $('#c-name').value, email: $('#c-email').value, address: $('#c-addr').value };
    try {
      if (state.editingClient) { await api('/api/clients/' + state.editingClient, { method: 'PATCH', body }); toast('Client saved.'); state.editingClient = null; }
      else { await api('/api/clients', { method: 'POST', body }); toast(`Added ${body.name.trim()}.`); }
      await clientsPage($('#view'));
    } catch (e) { fail('#client-error', e); }
  }
  if (f.id === 'settings-form') {
    try {
      const { user } = await api('/api/settings', { method: 'PATCH', body: { business: $('#s-biz').value, taxRate: $('#s-tax').value, termsDays: $('#s-terms').value, currency: $('#s-cur').value } });
      state.user = user; renderChrome('/settings'); toast('Settings saved.');
    } catch (e) { fail('#settings-error', e); }
  }
});
window.addEventListener('popstate', route);

/* ---------- boot ---------- */
(async () => {
  try { const me = await api('/api/me'); state.user = me.user; state.today = me.today; } catch { state.user = null; }
  await route();
})();
