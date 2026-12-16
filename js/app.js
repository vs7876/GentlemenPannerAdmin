import { CONFIG } from './config.js';
import { postAdmin, isScriptUrl } from './api.js';
import {
  escapeHtml,
  formatDate,
  formatGrams,
  formatInr,
  formatMobile,
  formatMonth,
  formatTime,
  pendingFor,
  pendingLong,
  parseAmount,
  todayIso,
} from './format.js';
import {
  activeStats,
  businessStats,
  deliveryPlan,
  doneStats,
  paneerTotals,
  expensesToCsv,
  filterOrders,
  ordersToCsv,
  presetMatching,
  rangeForPreset,
  sortExpenses,
  sortForView,
  summarize,
  normalizeExpense,
  normalizeOrder,
} from './report.js';

const URL_KEY = 'gentlemen-paneer-admin-url';
const PIN_KEY = 'gentlemen-paneer-admin-pin';
const REFRESH_MS = 5 * 60 * 1000;
const SHORT = {
  elysian: 'Elysian',
  nottinghill: 'Notting Hill',
  sparkle: 'Sparkle',
};
const SOCIETY_TONES = new Set(Object.keys(SHORT));
const PAYERS = ['Taruna Bhatia', 'Gaurav Bhatia', 'Vandana Singh', 'Gautam Singh'];

const state = {
  forceSetup: false,
  savedUrl: '',
  pin: sessionGet(PIN_KEY),
  unlocked: false,
  loading: false,
  refreshing: false,
  tab: 'orders',
  society: 'all',
  view: 'active',
  query: '',
  preset: 'month',
  today: todayIso(),
  from: '',
  to: '',
  societies: [],
  orders: [],
  expenses: [],
  loadedAt: null,
  busyKey: '',
  savingExpense: false,
  pendingDelete: '',
};

const month = rangeForPreset('month', state.today) || { from: state.today, to: state.today };
state.from = month.from;
state.to = month.to;

let refreshTimer = 0;

const app = document.querySelector('#app');
app.addEventListener('click', onClick);
app.addEventListener('submit', onSubmit);
app.addEventListener('input', onInput);
try {
  boot();
  window.__gpReady = true;
} catch (error) {
  window.__gpReady = true;
  app.innerHTML = `
    <section class="shell narrow">
      <p class="eyebrow">Admin</p>
      <h1>Gentlemen Paneer</h1>
      <p class="error">${escapeHtml(error && error.message ? error.message : 'This page did not start.')}</p>
    </section>
  `;
}

function boot() {
  if (currentUrl() && pinAccepted(state.pin)) {
    unlock();
    return;
  }
  if (state.pin) {
    state.pin = '';
    sessionRemove(PIN_KEY);
  }
  render();
}

function render() {
  state.today = todayIso();
  if (!currentUrl()) {
    app.innerHTML = setupTemplate();
    return;
  }
  if (!state.unlocked) {
    app.innerHTML = pinTemplate();
    return;
  }
  app.innerHTML = mainTemplate();
  renderControls();
  renderResults();
}

function renderControls() {
  const el = document.querySelector('#controls');
  if (!el) return;
  if (state.tab === 'orders') el.innerHTML = orderControls();
  if (state.tab === 'expenses') el.innerHTML = expenseControls();
  if (state.tab === 'reports') el.innerHTML = reportControls();
  if (state.tab === 'stats') el.innerHTML = statsControls();
}

function renderResults() {
  const warnings = document.querySelector('#warnings');
  if (warnings) warnings.innerHTML = warningsHtml();
  const results = document.querySelector('#results');
  if (!results) return;
  if (state.loading && !state.loadedAt) {
    results.innerHTML = loadingHtml();
    paintLoadProgress(loadStartedAt ? loadFraction() : 0.08);
    return;
  }
  if (state.tab === 'orders') results.innerHTML = orderResults();
  if (state.tab === 'expenses') results.innerHTML = expenseResults();
  if (state.tab === 'reports') results.innerHTML = reportResults();
  if (state.tab === 'stats') results.innerHTML = statsResults();
}

function onClick(event) {
  const button = event.target.closest('[data-action]');
  if (!button || button.disabled || !app.contains(button)) return;
  const action = button.dataset.action;
  if (action === 'change-url') {
    stopAutoRefresh();
    stopLoadProgress();
    storageRemove(URL_KEY);
    state.savedUrl = '';
    state.forceSetup = true;
    state.unlocked = false;
    state.pin = '';
    sessionRemove(PIN_KEY);
    render();
    return;
  }
  if (action === 'lock') {
    stopAutoRefresh();
    stopLoadProgress();
    state.unlocked = false;
    state.pin = '';
    state.orders = [];
    state.expenses = [];
    state.loadedAt = null;
    state.pendingDelete = '';
    sessionRemove(PIN_KEY);
    render();
    return;
  }
  if (action === 'tab' && button.dataset.tab !== state.tab) {
    state.tab = button.dataset.tab;
    state.pendingDelete = '';
    render();
    return;
  }
  if (action === 'refresh') {
    refresh();
    return;
  }
  if (action === 'society') {
    state.society = button.dataset.value;
    renderControls();
    renderResults();
    return;
  }
  if (action === 'view') {
    state.view = button.dataset.value;
    renderControls();
    renderResults();
    return;
  }
  if (action === 'preset') {
    const range = rangeForPreset(button.dataset.value, state.today);
    if (!range) return;
    state.preset = button.dataset.value;
    state.from = range.from;
    state.to = range.to;
    const from = document.querySelector('#from');
    const to = document.querySelector('#to');
    if (from) from.value = state.from;
    if (to) to.value = state.to;
    paintChips('[data-action="preset"]', state.preset);
    renderResults();
    return;
  }
  if (action === 'toggle-delivered') {
    toggleOrder(button, 'delivered');
    return;
  }
  if (action === 'toggle-paid') {
    toggleOrder(button, 'paymentConfirmed');
    return;
  }
  if (action === 'ask-delete') {
    state.pendingDelete = button.dataset.id;
    renderResults();
    return;
  }
  if (action === 'cancel-delete') {
    state.pendingDelete = '';
    renderResults();
    return;
  }
  if (action === 'confirm-delete') {
    removeExpense(button.dataset.id);
    return;
  }
  if (action === 'download-orders' || action === 'download-expenses') downloadReport(action);
}

function onSubmit(event) {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  event.preventDefault();
  if (form.id === 'setup-form') saveSetup(form);
  if (form.id === 'pin-form') savePin(form);
  if (form.id === 'expense-form') saveExpense(form);
}

function onInput(event) {
  const target = event.target;
  if (target.id === 'search') {
    state.query = target.value;
    renderResults();
    return;
  }
  if (target.id === 'from' || target.id === 'to') {
    const from = document.querySelector('#from');
    const to = document.querySelector('#to');
    state.from = from ? from.value : '';
    state.to = to ? to.value : '';
    state.preset = presetMatching(state.from, state.to, state.today);
    paintChips('[data-action="preset"]', state.preset);
    renderResults();
  }
}

function saveSetup(form) {
  const url = form.elements.url.value.trim();
  if (!isScriptUrl(url)) {
    showFormError('Paste the web app URL that ends in /exec.');
    return;
  }
  state.savedUrl = url;
  storageSet(URL_KEY, url);
  state.forceSetup = false;
  render();
}

function savePin(form) {
  const pin = form.elements.pin.value.trim();
  if (!configuredPin()) {
    showFormError('Set the PIN in js/config.js, then reload this page.');
    return;
  }
  if (!pinAccepted(pin)) {
    showFormError('That PIN is not correct.');
    return;
  }
  state.pin = pin;
  unlock();
}

async function unlock() {
  if (state.loading) return;
  if (!pinAccepted(state.pin)) {
    state.unlocked = false;
    sessionRemove(PIN_KEY);
    showFormError(configuredPin() ? 'That PIN is not correct.' : 'Set the PIN in js/config.js, then reload this page.');
    return;
  }
  state.unlocked = true;
  state.loading = true;
  state.loadedAt = null;
  sessionSet(PIN_KEY, state.pin);
  startAutoRefresh();
  render();
  beginLoadProgress();
  let loaded = false;
  try {
    await loadData();
    loaded = true;
  } catch (error) {
    toast(error.message);
  } finally {
    state.loading = false;
    if (loaded) await completeLoadProgress();
    else stopLoadProgress();
    if (state.unlocked) renderResults();
  }
}

let loadFrame = 0;
let loadStartedAt = 0;

function loadingHtml() {
  return `
    <section class="load" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="8" aria-label="Fetching orders">
      <p>Fetching orders</p>
      <div class="track"><span id="load-bar"></span></div>
      <p class="load-meta"><strong id="load-percent">8%</strong> from the three societies</p>
      <div class="load-pills">
        <span class="pill society-elysian">Elysian</span>
        <span class="pill society-nottinghill">Notting Hill</span>
        <span class="pill society-sparkle">Sparkle</span>
      </div>
    </section>
  `;
}

function beginLoadProgress() {
  loadStartedAt = performance.now();
  stopLoadProgress();
  const tick = () => {
    paintLoadProgress(loadFraction());
    loadFrame = window.requestAnimationFrame(tick);
  };
  paintLoadProgress(0.08);
  loadFrame = window.requestAnimationFrame(tick);
}

function loadFraction() {
  const seconds = (performance.now() - loadStartedAt) / 1000;
  return Math.max(0.08, Math.min(0.92, 1 - Math.exp(-seconds / 5)));
}

function paintLoadProgress(fraction) {
  const value = Math.round(fraction * 100);
  const bar = document.querySelector('#load-bar');
  const percent = document.querySelector('#load-percent');
  const region = document.querySelector('.load');
  if (bar) bar.style.width = `${value}%`;
  if (percent) percent.textContent = `${value}%`;
  if (region) region.setAttribute('aria-valuenow', String(value));
}

function stopLoadProgress() {
  window.cancelAnimationFrame(loadFrame);
  loadFrame = 0;
}

function completeLoadProgress() {
  stopLoadProgress();
  if (!document.querySelector('#load-bar')) return Promise.resolve();
  paintLoadProgress(1);
  return new Promise((resolve) => {
    window.setTimeout(resolve, 420);
  });
}

function configuredPin() {
  const pin = String(CONFIG.pin || '').trim();
  if (pin.length < 4 || pin === 'CHANGE-ME') return '';
  return pin;
}

function pinAccepted(pin) {
  const expected = configuredPin();
  return Boolean(expected) && String(pin || '').trim() === expected;
}

async function refresh(options = {}) {
  const quiet = options.quiet === true;
  if (!state.unlocked || state.refreshing || state.loading) return;
  if (quiet && (state.busyKey || state.savingExpense || document.visibilityState === 'hidden')) return;
  state.refreshing = true;
  const button = document.querySelector('#refresh');
  if (!quiet && button) button.textContent = 'Refreshing…';
  try {
    await loadData();
    if (state.tab === 'reports' || state.tab === 'stats') {
      syncPresetRange();
      const from = document.querySelector('#from');
      const to = document.querySelector('#to');
      if (from && document.activeElement !== from) from.value = state.from;
      if (to && document.activeElement !== to) to.value = state.to;
      paintChips('[data-action="preset"]', state.preset);
    }
    renderResults();
    if (!quiet) toast('');
  } catch (error) {
    if (!quiet) toast(error.message);
  } finally {
    state.refreshing = false;
    const again = document.querySelector('#refresh');
    if (!quiet && again) again.textContent = 'Refresh';
  }
}

function startAutoRefresh() {
  stopAutoRefresh();
  refreshTimer = window.setInterval(() => refresh({ quiet: true }), REFRESH_MS);
  document.addEventListener('visibilitychange', refreshWhenVisible);
}

function stopAutoRefresh() {
  window.clearInterval(refreshTimer);
  refreshTimer = 0;
  document.removeEventListener('visibilitychange', refreshWhenVisible);
}

function refreshWhenVisible() {
  if (document.visibilityState === 'visible') refresh({ quiet: true });
}

async function loadData() {
  const data = await postAdmin(currentUrl(), { action: 'load', pin: state.pin });
  if (!state.unlocked) return;
  state.societies = Array.isArray(data.societies) ? data.societies : [];
  state.orders = (data.orders || []).map(normalizeOrder);
  state.expenses = (data.expenses || []).map(normalizeExpense);
  state.loadedAt = new Date();
  state.today = todayIso();
  if (state.society !== 'all' && !state.societies.some((society) => society.key === state.society)) {
    state.society = 'all';
  }
}

async function toggleOrder(button, field) {
  const societyKey = button.dataset.society;
  const orderId = button.dataset.order;
  const order = state.orders.find((item) => item.societyKey === societyKey && item.orderId === orderId);
  const busyKey = `${societyKey}:${orderId}`;
  if (!order || state.busyKey) return;
  const delivered = field === 'delivered' ? !order.delivered : order.delivered;
  const paymentConfirmed = field === 'paymentConfirmed' ? !order.paymentConfirmed : order.paymentConfirmed;
  state.busyKey = busyKey;
  renderResults();
  try {
    const result = await postAdmin(currentUrl(), {
      action: 'updateOrder',
      pin: state.pin,
      societyKey,
      orderId,
      delivered,
      paymentConfirmed,
    });
    order.delivered = result.delivered === true;
    order.paymentConfirmed = result.paymentConfirmed === true;
    order.statusUpdatedAt = result.statusUpdatedAt || order.statusUpdatedAt;
  } catch (error) {
    toast(error.message);
  } finally {
    state.busyKey = '';
    renderResults();
  }
}

async function saveExpense(form) {
  if (state.savingExpense) return;
  const date = fieldValue(form, 'date');
  const item = fieldValue(form, 'item').trim();
  const paidBy = fieldValue(form, 'paidBy').trim();
  const note = fieldValue(form, 'note').trim();
  const amount = parseAmount(fieldValue(form, 'amount'));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    showFormError('Choose the date of this expense.');
    return;
  }
  if (item.length < 2) {
    showFormError('Enter the item.');
    return;
  }
  if (!PAYERS.includes(paidBy)) {
    showFormError('Choose who paid.');
    return;
  }
  if (amount == null) {
    showFormError('Enter an amount up to ₹1,00,00,000.');
    return;
  }
  showFormError('');
  state.savingExpense = true;
  const button = document.querySelector('#expense-submit');
  if (button) button.disabled = true;
  try {
    const result = await postAdmin(currentUrl(), {
      action: 'addExpense',
      pin: state.pin,
      date,
      item,
      amount,
      paidBy,
      note,
    });
    state.expenses.push(normalizeExpense(result.expense));
    setField(form, 'item', '');
    setField(form, 'amount', '');
    setField(form, 'note', '');
    form.querySelector('[name="item"]').focus();
    renderResults();
  } catch (error) {
    showFormError(error.message);
  } finally {
    state.savingExpense = false;
    if (button) button.disabled = false;
  }
}

async function removeExpense(id) {
  const rowButton = document.querySelector(`[data-action="confirm-delete"][data-id="${CSS.escape(id)}"]`);
  if (rowButton) rowButton.disabled = true;
  try {
    await postAdmin(currentUrl(), { action: 'deleteExpense', pin: state.pin, id });
    state.expenses = state.expenses.filter((expense) => expense.id !== id);
    state.pendingDelete = '';
    renderResults();
  } catch (error) {
    toast(error.message);
    if (rowButton) rowButton.disabled = false;
  }
}

function downloadReport(action) {
  const report = summarize(state.orders, state.expenses, state.from, state.to);
  if (!report) {
    toast('Choose an end date on or after the start date.');
    return;
  }
  if (action === 'download-orders') {
    download(`paneer-orders-${report.from}-to-${report.to}.csv`, ordersToCsv(report.orders));
    return;
  }
  download(`paneer-expenses-${report.from}-to-${report.to}.csv`, expensesToCsv(report.expenses));
}

function download(filename, csv) {
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function setupTemplate() {
  return `
    <section class="shell narrow">
      <p class="eyebrow">Admin</p>
      <h1>Gentlemen Paneer</h1>
      <p class="lead">Paste the Google web app link for the admin sheet. Orders, payments, and expenses then stay in sync on your phone and laptop.</p>
      <form id="setup-form" class="stack">
        <label>Web app URL
          <input name="url" type="url" inputmode="url" placeholder="https://script.google.com/macros/s/.../exec" autocomplete="off" required>
        </label>
        <p id="form-error" class="error" hidden></p>
        <button type="submit">Save link</button>
      </form>
      <details>
        <summary>How to create the admin sheet</summary>
        <ol>
          <li>Create a new Google Sheet named Gentlemen Paneer Admin. Use the same Google account that owns the three order sheets.</li>
          <li>Choose Extensions, then Apps Script. Replace the sample with <code>google-apps-script/Code.gs</code> from this project and save.</li>
          <li>Choose the <code>setup</code> function and press Run. Allow access to your spreadsheets.</li>
          <li>On the Societies tab, paste each order sheet link, or the long ID between <code>/d/</code> and <code>/edit</code>.</li>
          <li>On the Settings tab, replace CHANGE-ME with a private PIN of at least 4 characters.</li>
          <li>Choose Deploy, then New deployment, then Web app. Execute as Me, and let anyone open it. Copy the URL that ends in <code>/exec</code>.</li>
        </ol>
      </details>
    </section>
  `;
}

function pinTemplate() {
  return `
    <section class="shell narrow">
      <p class="eyebrow">Admin</p>
      <h1>Gentlemen Paneer</h1>
      <p class="lead">Enter the admin PIN.</p>
      <form id="pin-form" class="stack">
        <label>PIN
          <input name="pin" type="password" autocomplete="current-password" minlength="4" required>
        </label>
        <p id="form-error" class="error" hidden></p>
        <button type="submit" id="pin-submit">Open</button>
      </form>
      <button type="button" class="text" data-action="change-url">Change sheet link</button>
    </section>
  `;
}

function mainTemplate() {
  return `
    <div class="shell has-nav">
      <div class="top">
        <div class="brand-row">
          <div class="brand">
            <p class="eyebrow">Admin</p>
            <h1>Gentlemen Paneer</h1>
          </div>
          <div class="top-actions">
            <button type="button" class="text" data-action="refresh" id="refresh">Refresh</button>
            <button type="button" class="text" data-action="lock">Lock</button>
          </div>
        </div>
        <nav class="tabs" aria-label="Sections">
          ${tabButton('orders', 'Orders')}
          ${tabButton('expenses', 'Expenses')}
          ${tabButton('reports', 'Reports')}
          ${tabButton('stats', 'Stats')}
        </nav>
      </div>
      <div id="warnings"></div>
      <div id="controls"></div>
      <div id="results"></div>
    </div>
  `;
}

function tabButton(tab, label) {
  return `<button type="button" data-action="tab" data-tab="${tab}" class="${state.tab === tab ? 'is-on' : ''}">${label}</button>`;
}

function orderControls() {
  return `
    <div class="chips">${chip('society', 'all', 'All', state.society === 'all')}${state.societies.map((society) => chip('society', society.key, shortName(society), state.society === society.key)).join('')}</div>
    <div class="chips">
      ${chip('view', 'active', 'Active', state.view === 'active')}
      ${chip('view', 'done', 'Done', state.view === 'done')}
      ${chip('view', 'pending', 'Pending payment', state.view === 'pending')}
      ${chip('view', 'all', 'All orders', state.view === 'all')}
    </div>
    <label class="search">Search
      <input id="search" type="search" value="${escapeHtml(state.query)}" placeholder="Name, flat, mobile, order" autocomplete="off">
    </label>
  `;
}

function expenseControls() {
  return `
    <form id="expense-form" class="expense-form card">
      <label>Date <input name="date" type="date" required value="${state.today}"></label>
      <label>Item <input name="item" required maxlength="80" placeholder="Milk, packets, transport" autocomplete="off"></label>
      <label>Amount <input name="amount" inputmode="decimal" required placeholder="0" autocomplete="off"></label>
      <label>Who paid
        <select name="paidBy" required>
          <option value="">Choose</option>
          ${PAYERS.map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join('')}
        </select>
      </label>
      <label>Note <input name="note" maxlength="200" placeholder="Optional" autocomplete="off"></label>
      <button type="submit" id="expense-submit">Add expense</button>
    </form>
    <p id="form-error" class="error" hidden></p>
  `;
}

function reportControls() {
  return `${dateControls()}
    <div class="downloads">
      <button type="button" class="text" data-action="download-orders">Download orders</button>
      <button type="button" class="text" data-action="download-expenses">Download expenses</button>
    </div>
  `;
}

function statsControls() {
  return dateControls();
}

function dateControls() {
  syncPresetRange();
  return `
    <div class="chips">
      ${chip('preset', 'today', 'Today', state.preset === 'today')}
      ${chip('preset', 'month', 'This month', state.preset === 'month')}
      ${chip('preset', 'lastMonth', 'Last month', state.preset === 'lastMonth')}
      ${chip('preset', 'days7', 'Last 7 days', state.preset === 'days7')}
    </div>
    <div class="dates">
      <label>From <input id="from" type="date" value="${state.from}"></label>
      <label>To <input id="to" type="date" value="${state.to}"></label>
    </div>
  `;
}

function orderResults() {
  const view = state.view === 'done' ? 'completed' : state.view === 'pending' ? 'unpaid' : state.view;
  const stats = activeStats(filterOrders(state.orders, {
    societyKey: state.society,
    view: 'all',
    query: state.query,
  }));
  const shown = sortForView(filterOrders(state.orders, {
    societyKey: state.society,
    view,
    query: state.query,
  }));
  const visible = shown.slice(0, 200);
  const more = shown.length > visible.length
    ? `<p class="muted">Showing 200 of ${shown.length}. Search to narrow the list.</p>`
    : '';
  const paneer = paneerTotals(shown);
  const done = state.view === 'done';
  const pending = state.view === 'pending';
  const hint = pending
    ? `Delivered orders that are not marked paid. ${escapeHtml(refreshedLine())}`
    : `Tap Delivered or Paid. Tap again if you marked it by mistake. ${escapeHtml(refreshedLine())}`;
  return `
    <section class="stats ink">
      ${pending ? pendingHeadline(shown) : done ? doneHeadline(shown) : `
        <article><span>Active</span><strong>${stats.active}</strong></article>
        <article><span>To deliver</span><strong>${stats.toDeliver}</strong></article>
        <article><span>To collect</span><strong>${escapeHtml(formatInr(stats.toCollect))}</strong></article>
      `}
    </section>
    ${pending ? '' : `
      <section class="stats types ink" aria-label="Paneer ordered">
        ${paneer.map((row) => `
          <article>
            <span>${escapeHtml(row.type)}</span>
            <div class="qty">
              <p><small>Delivered</small><strong>${escapeHtml(formatGrams(row.deliveredGrams))}</strong></p>
              ${done
                ? `<p><small>Collected</small><strong>${escapeHtml(formatInr(row.amount))}</strong></p>`
                : `<p><small>Pending</small><strong>${escapeHtml(formatGrams(row.pendingGrams))}</strong></p>`}
            </div>
          </article>
        `).join('')}
      </section>
    `}
    ${done || pending ? '' : deliveryPlanHtml(shown)}
    <p class="muted">${hint}</p>
    ${visible.length ? `<div class="cards">${visible.map((order) => pending ? paymentCard(order) : orderCard(order)).join('')}</div>${more}` : `<p class="empty">${escapeHtml(emptyOrders())}</p>`}
  `;
}

function deliveryPlanHtml(orders) {
  const plan = deliveryPlan(orders);
  if (!plan.length) return '';
  return `
    <section class="plan" aria-label="Quantity to deliver">
      <h2>To deliver by date</h2>
      <div class="plan-dates">
        ${plan.map((day) => `
          <article class="plan-date">
            <div class="plan-top">
              <h3>${escapeHtml(formatDate(day.date) || 'No delivery date')}</h3>
              ${day.date && day.date < state.today ? '<span class="pill warn">Overdue</span>' : ''}
            </div>
            <div class="qty">
              ${day.types.map((row) => `
                <p><small>${escapeHtml(row.type)}</small><strong>${escapeHtml(formatGrams(row.grams))}</strong></p>
              `).join('')}
            </div>
            <div class="plan-slots">
              ${day.slots.map((slot) => `
                <section class="plan-slot">
                  <h4>${escapeHtml(formatTime(slot.time) || 'No slot')}</h4>
                  <div class="qty">
                    ${slot.types.map((row) => `
                      <p><small>${escapeHtml(row.type)}</small><strong>${escapeHtml(formatGrams(row.grams))}</strong></p>
                    `).join('')}
                  </div>
                  <ul class="plan-societies">
                    ${slot.societies.map((society) => `
                      <li>
                        <span class="pill${societyTone(society.key)}">${escapeHtml(shortName(society))}</span>
                        <span>${society.types.map((row) => `${escapeHtml(row.type)} ${escapeHtml(formatGrams(row.grams))}`).join(' · ')}</span>
                      </li>
                    `).join('')}
                  </ul>
                </section>
              `).join('')}
            </div>
          </article>
        `).join('')}
      </div>
    </section>
  `;
}

function doneHeadline(orders) {
  const stats = doneStats(orders);
  return `
    <article><span>Done</span><strong>${stats.done}</strong></article>
    <article><span>Delivered</span><strong>${escapeHtml(formatGrams(stats.deliveredGrams))}</strong></article>
    <article><span>Collected</span><strong>${escapeHtml(formatInr(stats.collected))}</strong></article>
  `;
}

function expenseResults() {
  const expenses = sortExpenses(state.expenses);
  if (!expenses.length) return '<h2>Recorded</h2><p class="empty">No expenses yet.</p>';
  return `<h2>Recorded</h2><ul class="expenses">${expenses.map(expenseItem).join('')}</ul>`;
}

function pnlClass(value) {
  if (value > 0) return 'up';
  if (value < 0) return 'down';
  return '';
}

function formatPnlPercent(value) {
  if (value == null || !Number.isFinite(value)) return '—';
  const rounded = Math.round(value * 10) / 10;
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  return `${text}%`;
}

function reportResults() {
  const report = summarize(state.orders, state.expenses, state.from, state.to);
  if (!report) return '<p class="empty">Choose an end date on or after the start date.</p>';
  const series = report.series.filter((row) => row.income || row.spend || row.toCollect);
  return `
    <p class="muted">${escapeHtml(formatDate(report.from))} to ${escapeHtml(formatDate(report.to))}. Collected is orders you marked paid, counted on the delivery date.</p>
    <section class="stats report">
      <article><span>Collected</span><strong>${escapeHtml(formatInr(report.income))}</strong><small>${report.incomeCount} orders</small></article>
      <article><span>Spent</span><strong>${escapeHtml(formatInr(report.spend))}</strong><small>${report.spendCount} expenses</small></article>
      <article class="pnl"><span>PNL</span><strong class="${pnlClass(report.balance)}">${escapeHtml(formatInr(report.balance))}</strong><small>Collected minus spent</small></article>
      <article class="pnl"><span>PNL %</span><strong class="${pnlClass(report.margin)}">${escapeHtml(formatPnlPercent(report.margin))}</strong><small>PNL divided by collected</small></article>
    </section>
    <article class="due">
      <span>Still to collect in this range</span>
      <strong>${escapeHtml(formatInr(report.toCollect))}</strong>
      <small>${report.toCollectCount} orders not marked paid</small>
    </article>
    <div class="split">
      <section>
        <h2>Collected by society</h2>
        ${moneyList(report.bySociety.map((row) => [row.name, row.income, `${row.count} orders`]))}
      </section>
      <section>
        <h2>Spent by person</h2>
        ${moneyList(report.byPayer.map((row) => [row.name, row.spend, `${row.count} expenses`]))}
      </section>
    </div>
    <section>
      <h2>${report.grain === 'month' ? 'By month' : 'By date'}</h2>
      ${series.length ? `<ul class="rows">${series.map((row) => seriesItem(row, report.grain)).join('')}</ul>` : '<p class="empty">Nothing recorded in this range.</p>'}
    </section>
  `;
}

function statsResults() {
  const stats = businessStats(state.orders, state.from, state.to);
  if (!stats) return '<p class="empty">Choose an end date on or after the start date.</p>';
  const orderLine = stats.orders
    ? `${stats.orders} orders. Average order ${formatGrams(stats.avgOrderGrams)} · ${formatInr(stats.avgOrderAmount)}.`
    : 'No orders with a delivery date in this range.';
  return `
    <p class="muted">${escapeHtml(formatDate(stats.from))} to ${escapeHtml(formatDate(stats.to))}. Sales follow the delivery date and include orders not marked paid yet. Averages use every day in the range. ${escapeHtml(orderLine)}</p>
    <section class="stats ink report" aria-label="Daily and weekend sales">
      <article><span>Avg quantity / day</span><strong>${escapeHtml(formatGrams(stats.avgGramsPerDay || 0))}</strong><small>${escapeHtml(formatGrams(stats.grams))} over ${stats.rangeDays} days</small></article>
      <article><span>Avg sales / day</span><strong>${escapeHtml(formatInr(stats.avgSalesPerDay || 0))}</strong><small>${escapeHtml(formatInr(stats.amount))} over ${stats.rangeDays} days</small></article>
      <article><span>Weekday sales</span><strong>${escapeHtml(formatInr(stats.weekday.amount))}</strong><small>${escapeHtml(paceNote('weekdays', stats.weekday))}</small></article>
      <article><span>Weekend sales</span><strong>${escapeHtml(formatInr(stats.weekend.amount))}</strong><small>${escapeHtml(paceNote('weekend days', stats.weekend))}</small></article>
    </section>
    <section>
      <h2>By day</h2>
      <ul class="rows">${stats.byWeekday.map((row) => weekdayItem(row, row.label === stats.peakLabel)).join('')}</ul>
    </section>
    ${stats.byPaneer.length ? `
      <section class="stats types ink" aria-label="Paneer">
        ${stats.byPaneer.map((row) => `
          <article>
            <span>${escapeHtml(row.type)}</span>
            <div class="qty">
              <p><small>Quantity</small><strong>${escapeHtml(formatGrams(row.grams))}</strong></p>
              <p><small>Sales</small><strong>${escapeHtml(formatInr(row.amount))}</strong></p>
            </div>
          </article>
        `).join('')}
      </section>
    ` : ''}
    <section>
      <h2>By society</h2>
      ${salesList(stats.bySociety.map((row) => [shortName(row), `${row.orders} orders · ${formatGrams(row.grams)}`, row.amount]))}
    </section>
    <section>
      <h2>By slot</h2>
      ${salesList(stats.bySlot.map((row) => [formatTime(row.time) || 'No slot', `${row.orders} orders · ${formatGrams(row.grams)}`, row.amount]))}
    </section>
  `;
}

function paceNote(kind, bucket) {
  if (!bucket.days) return `No ${kind} in this range`;
  const average = bucket.avgSalesPerDay == null ? '—' : formatInr(bucket.avgSalesPerDay);
  const days = bucket.days === 1 ? `1 ${kind.replace(/s$/, '')}` : `${bucket.days} ${kind}`;
  return `Avg ${average} across ${days} · ${formatGrams(bucket.grams)}`;
}

function weekdayItem(row, peak) {
  const days = row.days === 1 ? '1 day' : `${row.days} days`;
  return `
    <li>
      <span>${escapeHtml(row.label)}${peak ? ' <span class="pill">Busiest</span>' : ''}<small>${escapeHtml(days)} · ${row.orders} orders · ${escapeHtml(formatGrams(row.grams))}</small></span>
      <strong>${escapeHtml(formatInr(row.amount))}</strong>
    </li>
  `;
}

function salesList(rows) {
  if (!rows.length) return '<p class="empty">Nothing in this range.</p>';
  return `<ul class="rows">${rows.map(([label, hint, amount]) => `
    <li>
      <span>${escapeHtml(label)}<small>${escapeHtml(hint)}</small></span>
      <strong>${escapeHtml(formatInr(amount))}</strong>
    </li>
  `).join('')}</ul>`;
}

function pendingHeadline(orders) {
  const amount = orders.reduce((total, order) => total + (Number(order.amount) || 0), 0);
  const grams = orders.reduce((total, order) => total + (Number(order.grams) || 0), 0);
  return `
    <article><span>Pending</span><strong>${orders.length}</strong></article>
    <article><span>Delivered</span><strong>${escapeHtml(formatGrams(grams))}</strong></article>
    <article><span>To collect</span><strong>${escapeHtml(formatInr(amount))}</strong></article>
  `;
}

function paymentCard(order) {
  const busy = state.busyKey === `${order.societyKey}:${order.orderId}`;
  const mobile = /^[6-9]\d{9}$/.test(order.mobile)
    ? `<a href="tel:+91${order.mobile}">${escapeHtml(formatMobile(order.mobile))}</a>`
    : escapeHtml(order.mobile || 'No mobile');
  const reminder = whatsappHref(order);
  return `
    <article class="card${busy ? ' is-busy' : ''}">
      <div class="card-top">
        <span class="pill${societyTone(order.societyKey)}">${escapeHtml(shortName({ key: order.societyKey, name: order.societyName }))}</span>
        <span class="when">${escapeHtml(whenLabel(order))}</span>
      </div>
      <h2>${escapeHtml(order.name || 'No name')}</h2>
      <p class="meta">Flat ${escapeHtml(order.flat || '-')} · ${mobile}</p>
      <p class="meta">${escapeHtml(order.paneerType)} · ${escapeHtml(formatGrams(order.grams))}</p>
      <p class="amount">${escapeHtml(formatInr(order.amount))}</p>
      <p class="wait${pendingLong(order.statusUpdatedAt) ? ' is-late' : ' is-fresh'}">${escapeHtml(paymentWait(order))}</p>
      <div class="actions">
        ${reminder
          ? `<a class="whatsapp" href="${escapeHtml(reminder)}" target="_blank" rel="noopener">WhatsApp reminder</a>`
          : '<span class="whatsapp is-missing">No WhatsApp number</span>'}
        <button type="button" class="choice paid" data-action="toggle-paid" data-society="${escapeHtml(order.societyKey)}" data-order="${escapeHtml(order.orderId)}" ${busy ? 'disabled' : ''}>${busy ? 'Saving…' : 'Mark paid'}</button>
      </div>
    </article>
  `;
}

function paymentWait(order) {
  const waited = pendingFor(order.statusUpdatedAt);
  return waited ? `Payment pending for ${waited}` : 'Payment pending since delivery';
}

function whatsappHref(order) {
  if (!/^[6-9]\d{9}$/.test(order.mobile)) return '';
  const message = [
    `Dear *${order.name || 'there'},*`,
    'Your fresh paneer has been delivered.\nWe poured love and care into making it, hope you enjoy every bite!',
    `${order.paneerType || 'Paneer'} ${formatGrams(order.grams)}, flat ${order.flat || '-'}. Amount due: *${formatInr(order.amount)}*.`,
    'Please complete the payment at your convenience, and share the confirmation or screenshot with us on WhatsApp once done.',
    'We would be grateful if you could share your feedback on the order as well.',
    'Note : _If you aren\'t using your paneer on the day it arrives, please store it submerged in water in the refrigerator to maintain its freshness and soft texture._',
    'Thank you.',
  ].join('\n\n');
  return `https://api.whatsapp.com/send?phone=91${order.mobile}&text=${encodeURIComponent(message)}`;
}

function orderCard(order) {
  const busy = state.busyKey === `${order.societyKey}:${order.orderId}`;
  const overdue = !order.delivered && order.deliveryDate && order.deliveryDate < state.today;
  const mobile = /^[6-9]\d{9}$/.test(order.mobile)
    ? `<a href="tel:+91${order.mobile}">${escapeHtml(formatMobile(order.mobile))}</a>`
    : escapeHtml(order.mobile);
  return `
    <article class="card${busy ? ' is-busy' : ''}">
      <div class="card-top">
        <span class="pill${societyTone(order.societyKey)}">${escapeHtml(shortName({ key: order.societyKey, name: order.societyName }))}</span>
        ${overdue ? '<span class="pill warn">Overdue</span>' : ''}
        <span class="when">${escapeHtml(whenLabel(order))}</span>
      </div>
      <h2>${escapeHtml(order.name || 'No name')}</h2>
      <p class="meta">Flat ${escapeHtml(order.flat || '-')} · ${mobile}</p>
      <p class="meta">${escapeHtml(order.paneerType)} · ${escapeHtml(formatGrams(order.grams))}</p>
      <p class="amount">${escapeHtml(formatInr(order.amount))}</p>
      ${order.residentPaid ? '<p class="resident">Resident says paid</p>' : ''}
      <div class="actions">
        <button type="button" class="choice${order.delivered ? ' is-on' : ''}" data-action="toggle-delivered" data-society="${escapeHtml(order.societyKey)}" data-order="${escapeHtml(order.orderId)}" aria-pressed="${order.delivered ? 'true' : 'false'}" ${busy ? 'disabled' : ''}>${busy ? 'Saving…' : (order.delivered ? 'Delivered' : 'Deliver')}</button>
        <button type="button" class="choice paid${order.paymentConfirmed ? ' is-on' : ''}" data-action="toggle-paid" data-society="${escapeHtml(order.societyKey)}" data-order="${escapeHtml(order.orderId)}" aria-pressed="${order.paymentConfirmed ? 'true' : 'false'}" ${busy ? 'disabled' : ''}>${busy ? 'Saving…' : (order.paymentConfirmed ? 'Paid' : 'Mark paid')}</button>
      </div>
      <details>
        <summary>Details</summary>
        <p>Order ${escapeHtml(order.orderId)}</p>
        ${order.upiId ? `<p>UPI ${escapeHtml(order.upiId)}</p>` : ''}
        ${order.submittedAt ? `<p>Submitted ${escapeHtml(order.submittedAt)}</p>` : ''}
        ${order.statusUpdatedAt ? `<p>Updated ${escapeHtml(order.statusUpdatedAt)}</p>` : ''}
      </details>
    </article>
  `;
}

function expenseItem(expense) {
  const pending = state.pendingDelete === expense.id;
  const note = expense.note ? ` · ${escapeHtml(expense.note)}` : '';
  return `
    <li class="expense">
      <div>
        <strong>${escapeHtml(expense.item)}</strong>
        <p class="meta">${escapeHtml(formatDate(expense.date))} · ${escapeHtml(expense.paidBy)}${note}</p>
      </div>
      <strong class="num">${escapeHtml(formatInr(expense.amount))}</strong>
      ${pending
        ? `<div class="confirm"><span>Delete this expense?</span><button type="button" data-action="confirm-delete" data-id="${escapeHtml(expense.id)}">Delete</button><button type="button" class="text" data-action="cancel-delete">Keep</button></div>`
        : `<button type="button" class="text" data-action="ask-delete" data-id="${escapeHtml(expense.id)}">Delete</button>`}
    </li>
  `;
}

function seriesItem(row, grain) {
  const label = grain === 'month' ? formatMonth(row.key) : formatDate(row.key);
  return `
    <li class="series">
      <span class="label">${escapeHtml(label)}</span>
      <span><small>In</small>${escapeHtml(formatInr(row.income))}</span>
      <span><small>Out</small>${escapeHtml(formatInr(row.spend))}</span>
      <span><small>Due</small>${escapeHtml(formatInr(row.toCollect))}</span>
    </li>
  `;
}

function moneyList(rows) {
  if (!rows.length) return '<p class="empty">Nothing in this range.</p>';
  return `<ul class="rows">${rows.map(([label, amount, hint]) => `
    <li>
      <span>${escapeHtml(label)}<small>${escapeHtml(hint)}</small></span>
      <strong>${escapeHtml(formatInr(amount))}</strong>
    </li>
  `).join('')}</ul>`;
}

function warningsHtml() {
  const notes = state.societies.map((society) => society.warning).filter(Boolean);
  if (!notes.length) return '';
  return `<div class="note">${notes.map((note) => `<p>${escapeHtml(note)}</p>`).join('')}</div>`;
}

function chip(action, value, label, on) {
  const tone = action === 'society' ? societyTone(value) : '';
  return `<button type="button" class="chip${tone}${on ? ' is-on' : ''}" data-action="${action}" data-value="${escapeHtml(value)}" aria-pressed="${on ? 'true' : 'false'}">${escapeHtml(label)}</button>`;
}

function societyTone(key) {
  return SOCIETY_TONES.has(key) ? ` society-${key}` : '';
}

function shortName(society) {
  return SHORT[society.key] || society.name || society.key;
}

function whenLabel(order) {
  const date = formatDate(order.deliveryDate) || 'No delivery date';
  const time = formatTime(order.deliveryTime);
  return time ? `${date} · ${time}` : date;
}

function emptyOrders() {
  if (state.query.trim()) return 'Nothing matches that search.';
  if (state.view === 'done') return 'No delivered and paid orders yet.';
  if (state.view === 'pending') return 'No delivered orders are waiting for payment.';
  if (state.view === 'all') return 'No orders yet. New orders appear here automatically.';
  return 'No active orders. Orders you have marked both delivered and paid are under Done.';
}

function refreshedLine() {
  if (!state.loadedAt) return 'New orders appear automatically.';
  const time = state.loadedAt.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  return `Updated ${time}. New orders appear automatically.`;
}

function syncPresetRange() {
  state.today = todayIso();
  if (state.preset === 'custom') return;
  const range = rangeForPreset(state.preset, state.today);
  if (!range) return;
  state.from = range.from;
  state.to = range.to;
}

function paintChips(selector, value) {
  document.querySelectorAll(selector).forEach((button) => {
    const on = button.dataset.value === value;
    button.classList.toggle('is-on', on);
    button.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}

function fieldValue(form, name) {
  const field = form.querySelector(`[name="${name}"]`);
  return field ? String(field.value ?? '') : '';
}

function setField(form, name, value) {
  const field = form.querySelector(`[name="${name}"]`);
  if (field) field.value = value;
}

function showFormError(message) {
  const el = document.querySelector('#form-error');
  if (!el) return;
  el.textContent = message || '';
  el.hidden = !message;
}

function toast(message) {
  const el = document.querySelector('#toast');
  if (!el) return;
  el.textContent = message || '';
  el.hidden = !message;
}

function currentUrl() {
  if (state.forceSetup) return '';
  return state.savedUrl || storageGet(URL_KEY) || CONFIG.appsScriptUrl || '';
}

function storageGet(key) {
  try {
    return localStorage.getItem(key) || '';
  } catch {
    return '';
  }
}

function storageSet(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* The link still works for this visit if storage is blocked. */
  }
}

function storageRemove(key) {
  try {
    localStorage.removeItem(key);
  } catch {
    /* Ignore blocked storage. */
  }
}

function sessionGet(key) {
  try {
    return sessionStorage.getItem(key) || '';
  } catch {
    return '';
  }
}

function sessionSet(key, value) {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    /* The PIN still works until this page is closed. */
  }
}

function sessionRemove(key) {
  try {
    sessionStorage.removeItem(key);
  } catch {
    /* Ignore blocked storage. */
  }
}
