// "Try it live": a working Plant Bill preview inside an Android / iPhone frame.
// Visitors add plants, open the bill, print it on the printer beside the phone,
// and see the sale in today's numbers. Everything runs in the browser with sample data.
(() => {
  'use strict';

  const root = document.getElementById('sim');
  if (!root) return;

  const $ = (s, el = root) => el.querySelector(s);
  const $$ = (s, el = root) => [...el.querySelectorAll(s)];
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const lang = document.documentElement.lang || 'en';
  const inr = (n) => Math.round(n).toLocaleString('en-IN');
  const wait = (ms) => new Promise((r) => setTimeout(r, reduceMotion ? Math.min(ms, 150) : ms));

  let STR = {};
  try { STR = JSON.parse(document.getElementById('i18n')?.textContent || '{}'); } catch { /* keys */ }
  const tr = (key, vals = {}) => (STR[key] || key).replace(/\{(\w+)\}/g, (m, k) => (k in vals ? vals[k] : m));
  // Translations may hold entities like &amp;; decode once for use as plain text.
  const decoder = document.createElement('textarea');
  const txt = (key, vals) => { decoder.innerHTML = tr(key, vals); return decoder.value; };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------------- Sample data ----------------
  const CATS = ['indoor', 'flowering', 'fruit', 'garden'];
  const CAT_KEY = { all: 'sim.catAll', indoor: 'sim.catIndoor', flowering: 'sim.catFlowering', fruit: 'sim.catFruit', garden: 'sim.catGarden' };
  const HUE = { indoor: 150, flowering: 340, fruit: 35, garden: 22 };
  const SEED_PLANTS = [
    ['areca', 'indoor', 350], ['money', 'indoor', 120], ['snake', 'indoor', 250],
    ['hibiscus', 'flowering', 180], ['rose', 'flowering', 90], ['jasmine', 'flowering', 80],
    ['mango', 'fruit', 450], ['coconut', 'fruit', 300], ['curry', 'fruit', 60], ['tulsi', 'fruit', 40],
    ['pot', 'garden', 70], ['soil', 'garden', 50], ['manure', 'garden', 120],
  ];
  // Sales already rung up "today" before the visitor arrives, plus the six days before.
  const SEED_SOLD = { areca: 6, money: 9, rose: 12, hibiscus: 5, pot: 8, mango: 2 };
  const SEED_BILLS = [
    { no: 1038, time: '10:12', items: 3, total: 640, pay: 'upi' },
    { no: 1039, time: '11:05', items: 5, total: 1180, pay: 'cash' },
    { no: 1040, time: '12:40', items: 2, total: 470, pay: 'upi' },
    { no: 1041, time: '15:18', items: 4, total: 910, pay: 'cash' },
  ];
  const SEED_TODAY = { total: 6840, bills: 14 };
  const WEEK = [5200, 7400, 6100, 8900, 7200, 9600];

  let state;
  function reset() {
    state = {
      tab: 'bill', view: 'list',
      plants: SEED_PLANTS.map(([id, cat, price]) => ({ id, name: txt(`plant.${id}`), cat, price })),
      cart: new Map(), cat: 'all', query: '',
      customer: '', pay: 'cash',
      billNo: 1042,
      bills: SEED_BILLS.slice(),
      sold: { ...SEED_SOLD },
      today: { ...SEED_TODAY },
      adding: false, busy: false,
      done: new Set(),
      lastBill: null,
    };
  }

  // ---------------- Helpers ----------------
  const plantById = (id) => state.plants.find((p) => p.id === id);
  const cartCount = () => [...state.cart.values()].reduce((a, b) => a + b, 0);
  const cartTotal = () => [...state.cart].reduce((sum, [id, q]) => sum + plantById(id).price * q, 0);
  const now = () => new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false });

  const ICONS = {
    bill: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6"/>',
    sales: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    plants: '<path d="M12 21c-5-2-8-6-8-11 4 0 7 1.5 8 5 1-3.5 4-5 8-5 0 5-3 9-8 11zM12 15V8"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    search: '<circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5"/>',
    print: '<path d="M7 8V3h10v5M7 17H5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M7 14h10v7H7z"/>',
    check: '<path d="m5 12 5 5 9-10"/>',
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
  };
  const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
  const thumb = (p) => `<span class="pb-thumb" style="--h:${HUE[p.cat]}" aria-hidden="true"><svg viewBox="0 0 32 32"><path class="l" d="M16 17c-5 0-8-4-8-9 4 0 8 3 8 9zm0 0c5 0 8-4 8-9-4 0-8 3-8 9z"/><path class="pot" d="M9 18h14l-2 10H11z"/></svg></span>`;

  // ---------------- Rendering ----------------
  const app = $('#simApp');

  function render() {
    const views = {
      list: viewList, review: viewReview, printing: viewPrinting, printed: viewPrinted,
      sales: viewSales, plants: viewPlants,
    };
    const key = state.tab === 'bill' ? state.view : state.tab;
    app.dataset.view = key;
    app.innerHTML = `<div class="pb-view pb-view--${key}">${views[key]()}</div>${tabBar()}`;
    updateSteps();
  }

  function header(title, { back = false, sub = '', action = '' } = {}) {
    return `<header class="pb-head${back ? ' pb-head--back' : ''}">
      ${back ? `<button type="button" class="pb-back" data-act="back" aria-label="${esc(txt('sim.back'))}">${icon('back')}<span>${tr('sim.back')}</span></button>` : ''}
      <div class="pb-head__t"><h3>${title}</h3>${sub ? `<small>${sub}</small>` : ''}</div>
      ${action}
    </header>`;
  }

  function viewList() {
    const q = state.query.trim().toLowerCase();
    const list = state.plants.filter((p) => (state.cat === 'all' || p.cat === state.cat) && (!q || p.name.toLowerCase().includes(q)));
    const n = cartCount();
    const chips = ['all', ...CATS].map((c) =>
      `<button type="button" class="pb-chip" data-cat="${c}" aria-pressed="${state.cat === c}">${tr(CAT_KEY[c])}</button>`).join('');
    const rows = list.map((p) => {
      const qty = state.cart.get(p.id) || 0;
      return `<li class="pb-row${qty ? ' is-in' : ''}">
        <button type="button" class="pb-row__main" data-add="${p.id}">${thumb(p)}<span class="pb-row__name">${esc(p.name)}<small>₹${inr(p.price)}</small></span></button>
        ${qty ? stepper(p.id, qty) : `<button type="button" class="pb-add" data-add="${p.id}" aria-label="${esc(txt('sim.add'))} ${esc(p.name)}">${icon('plus')}</button>`}
      </li>`;
    }).join('');
    return `${header(tr('sim.newBill'), { sub: tr('sim.bill', { no: state.billNo }), action: `<span class="pb-printer-ok" title="${esc(txt('sim.printerOn'))}">${icon('print')}<i></i></span>` })}
      <label class="pb-search">${icon('search')}<input type="search" id="simSearch" placeholder="${esc(txt('sim.search'))}" value="${esc(state.query)}" autocomplete="off" enterkeyhint="search"></label>
      <div class="pb-chips" role="group">${chips}</div>
      <ul class="pb-list">${rows || `<li class="pb-empty">${tr('sim.noMatch')}</li>`}</ul>
      ${n ? `<button type="button" class="pb-cartbar" data-act="review"><span class="pb-cartbar__n">${n === 1 ? tr('sim.item') : tr('sim.items', { n })}</span><b>₹${inr(cartTotal())}</b><span class="pb-cartbar__go">${tr('sim.viewBill')} →</span></button>`
        : `<p class="pb-hint"><span class="pb-hint__dot"></span>${tr('sim.tapHint')}</p>`}`;
  }

  function stepper(id, qty) {
    const name = esc(plantById(id).name);
    return `<span class="pb-step"><button type="button" data-dec="${id}" aria-label="${esc(txt('sim.less'))}: ${name}">${icon('minus')}</button><output aria-live="polite">${qty}</output><button type="button" data-add="${id}" aria-label="${esc(txt('sim.more'))}: ${name}">${icon('plus')}</button></span>`;
  }

  function viewReview() {
    const items = [...state.cart];
    if (!items.length) return `${header(tr('sim.bill', { no: state.billNo }), { back: true })}<p class="pb-empty pb-empty--big">${tr('sim.empty')}</p>`;
    const rows = items.map(([id, q]) => {
      const p = plantById(id);
      return `<li class="pb-line">${thumb(p)}<span class="pb-line__name">${esc(p.name)}<small>₹${inr(p.price)} ${tr('sim.each')}</small></span>${stepper(id, q)}<b class="pb-line__amt">₹${inr(p.price * q)}</b></li>`;
    }).join('');
    const total = cartTotal();
    return `${header(tr('sim.bill', { no: state.billNo }), { back: true })}
      <div class="pb-scroll">
        <ul class="pb-lines">${rows}</ul>
        <label class="pb-field"><span>${tr('sim.customer')}</span><input type="text" id="simCustomer" maxlength="30" placeholder="${esc(txt('sim.customerPh'))}" value="${esc(state.customer)}" autocomplete="off"></label>
        <div class="pb-field"><span>${tr('sim.payment')}</span>
          <div class="pb-seg" role="radiogroup" aria-label="${esc(txt('sim.payment'))}">
            ${['cash', 'upi'].map((m) => `<button type="button" role="radio" data-pay="${m}" aria-checked="${state.pay === m}">${tr(`sim.${m}`)}</button>`).join('')}
          </div>
        </div>
        <div class="pb-sum"><span>${tr('sim.subtotal')} · ${cartCount() === 1 ? tr('sim.item') : tr('sim.items', { n: cartCount() })}</span><span>₹${inr(total)}</span></div>
      </div>
      <div class="pb-foot">
        <div class="pb-total"><span>${tr('sim.total')}</span><b>₹${inr(total)}</b></div>
        <button type="button" class="pb-primary" data-act="print">${icon('print')}${tr('sim.print')}</button>
      </div>`;
  }

  function viewPrinting() {
    return `<div class="pb-center"><div class="pb-spin" aria-hidden="true">${icon('print')}</div><h3 role="status">${tr('sim.printing')}</h3><p>${tr('sim.printingSub')}</p></div>`;
  }

  function viewPrinted() {
    const b = state.lastBill;
    return `<div class="pb-center"><div class="pb-check" aria-hidden="true">${icon('check')}</div>
      <h3 role="status">${tr('sim.printed')}</h3>
      <p>${tr('sim.bill', { no: b.no })} · ${b.items === 1 ? tr('sim.item') : tr('sim.items', { n: b.items })}</p>
      <b class="pb-big">₹${inr(b.total)}</b>
      <div class="pb-actions">
        <button type="button" class="pb-primary" data-act="new">${icon('plus')}${tr('sim.newBill')}</button>
        <button type="button" class="pb-secondary" data-act="sales">${tr('sim.viewSales')}</button>
      </div></div>`;
  }

  function viewSales() {
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(); d.setDate(d.getDate() - i);
      days.push(d.toLocaleDateString(lang, { weekday: 'narrow' }));
    }
    const vals = [...WEEK, state.today.total];
    const max = Math.max(...vals);
    const bars = vals.map((v, i) => `<span class="pb-bar${i === 6 ? ' is-today' : ''}" style="--v:${(v / max).toFixed(3)}" title="₹${inr(v)}"><i></i><small>${esc(days[i])}</small></span>`).join('');
    const top = Object.entries(state.sold).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const topMax = top[0]?.[1] || 1;
    const topRows = top.map(([id, n]) => {
      const p = plantById(id);
      return p ? `<li>${thumb(p)}<span class="pb-top__name">${esc(p.name)}<span class="pb-top__bar" style="--v:${(n / topMax).toFixed(3)}"></span></span><small>${tr('sim.sold', { n })}</small></li>` : '';
    }).join('');
    const recent = state.bills.slice().reverse().slice(0, 5).map((b) =>
      `<li class="${b.mine ? 'is-mine' : ''}"><span><b>#${b.no}</b>${b.mine ? `<em>${tr('sim.yours')}</em>` : ''}<small>${b.time} · ${b.items === 1 ? tr('sim.item') : tr('sim.items', { n: b.items })} · ${tr(`sim.${b.pay}`)}</small></span><b>₹${inr(b.total)}</b></li>`).join('');
    return `${header(tr('sim.tabSales'))}
      <div class="pb-scroll">
        <div class="pb-kpi"><small>${tr('sim.today')}</small><b>₹${inr(state.today.total)}</b><span>${tr('sim.bills', { n: state.today.bills })}</span></div>
        <section class="pb-card"><h4>${tr('sim.week')}</h4><div class="pb-bars">${bars}</div></section>
        <section class="pb-card"><h4>${tr('sim.top')}</h4><ul class="pb-top">${topRows}</ul></section>
        <section class="pb-card"><h4>${tr('sim.recent')}</h4><ul class="pb-recent">${recent}</ul></section>
      </div>`;
  }

  function viewPlants() {
    const rows = state.plants.map((p) => `<li class="pb-prow${p.custom ? ' is-new' : ''}">${thumb(p)}<span class="pb-row__name">${esc(p.name)}<small>${tr(CAT_KEY[p.cat])}</small></span><b>₹${inr(p.price)}</b></li>`).join('');
    const form = state.adding ? `<form class="pb-form" id="simAddForm" novalidate>
        <label class="pb-field"><span>${tr('sim.name')}</span><input name="name" required maxlength="28" autocomplete="off"></label>
        <div class="pb-form__row">
          <label class="pb-field"><span>${tr('sim.price')}</span><input name="price" type="number" inputmode="numeric" min="1" max="99999" required></label>
          <label class="pb-field"><span>${tr('sim.category')}</span><select name="cat">${CATS.map((c) => `<option value="${c}">${tr(CAT_KEY[c])}</option>`).join('')}</select></label>
        </div>
        <div class="pb-actions pb-actions--row"><button type="button" class="pb-secondary" data-act="cancelAdd">${tr('sim.cancel')}</button><button type="submit" class="pb-primary">${tr('sim.save')}</button></div>
      </form>` : '';
    return `${header(tr('sim.tabPlants'), { sub: tr('sim.plantsCount', { n: state.plants.length }), action: state.adding ? '' : `<button type="button" class="pb-headbtn" data-act="addPlant">${icon('plus')}<span>${tr('sim.addPlant')}</span></button>` })}
      <div class="pb-scroll">${form}<ul class="pb-list pb-list--plain">${rows}</ul></div>`;
  }

  function tabBar() {
    const tabs = [['bill', 'sim.tabBill'], ['sales', 'sim.tabSales'], ['plants', 'sim.tabPlants']];
    return `<nav class="pb-tabs">${tabs.map(([k, l]) =>
      `<button type="button" data-tab="${k}"${state.tab === k ? ' aria-current="page"' : ''}><span class="pb-tabs__ic">${icon(k)}${k === 'bill' && cartCount() && state.view !== 'printed' ? `<i class="pb-badge">${cartCount()}</i>` : ''}</span><span>${tr(l)}</span></button>`).join('')}</nav>`;
  }

  // ---------------- Guided steps ----------------
  function mark(step) {
    if (state.done.has(step)) return;
    state.done.add(step);
  }
  function updateSteps() {
    const order = ['add', 'review', 'print', 'sales'];
    const next = order.find((s) => !state.done.has(s));
    $$('#simSteps li').forEach((li) => {
      li.classList.toggle('is-done', state.done.has(li.dataset.step));
      li.classList.toggle('is-next', li.dataset.step === next);
    });
  }

  // ---------------- Printer + receipt ----------------
  const printer = $('#simPrinter');
  const paper = $('#simReceipt');

  function receiptHtml(b) {
    const rows = b.lines.map((l) => `<div><span>${esc(l.name)} ×${l.q}</span><span>${inr(l.amt)}</span></div>`).join('');
    return `<div class="rc"><b>DOFIDA · PLANT BILL</b>
      <div class="rc-meta"><span>${esc(txt('sim.bill', { no: b.no }))}</span><span>${esc(b.date)} ${b.time}</span></div>
      ${b.customer ? `<div class="rc-meta"><span>${esc(b.customer)}</span><span>${esc(txt(`sim.${b.pay}`))}</span></div>` : `<div class="rc-meta"><span></span><span>${esc(txt(`sim.${b.pay}`))}</span></div>`}
      <div class="rc-rows">${rows}</div>
      <div class="rc-total"><span>${esc(txt('sim.total'))}</span><span>₹${inr(b.total)}</span></div>
      <small>${esc(txt('app.thanks'))}</small></div>`;
  }

  async function tearReceipt() {
    if (!printer.classList.contains('is-printed')) return;
    printer.classList.add('is-tearing');
    await wait(500);
    printer.classList.remove('is-printing', 'is-printed', 'is-tearing');
    paper.innerHTML = '';
  }

  async function print() {
    if (state.busy || !state.cart.size) return;
    state.busy = true;
    const lines = [...state.cart].map(([id, q]) => { const p = plantById(id); return { id, name: p.name, q, amt: p.price * q }; });
    const bill = {
      no: state.billNo, time: now(), date: new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
      items: cartCount(), total: cartTotal(), pay: state.pay, customer: state.customer.trim(), lines, mine: true,
    };
    mark('print');
    state.view = 'printing';
    render();
    await tearReceipt();
    paper.innerHTML = receiptHtml(bill);
    paper.offsetHeight; // start the feed from below the slot
    printer.classList.add('is-printing');
    // On small screens the printer sits below the phone; bring the receipt into view.
    if (matchMedia('(max-width: 860px)').matches) {
      const r = printer.getBoundingClientRect();
      if (r.top > innerHeight || r.bottom < 0) printer.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
    }
    await wait(1700);
    printer.classList.replace('is-printing', 'is-printed');

    state.bills.push(bill);
    state.today.total += bill.total;
    state.today.bills += 1;
    lines.forEach((l) => { state.sold[l.id] = (state.sold[l.id] || 0) + l.q; });
    state.lastBill = bill;
    state.cart.clear();
    state.customer = '';
    state.billNo += 1;
    state.view = 'printed';
    state.busy = false;
    render();
    focusIn('.pb-primary');
  }

  function focusIn(sel) {
    // Keep keyboard users inside the phone after a re-render, without scrolling the page.
    if (!root.contains(document.activeElement) && document.activeElement !== document.body) return;
    $(sel, app)?.focus({ preventScroll: true });
  }

  // ---------------- Events ----------------
  app.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t || state.busy) return;
    const d = t.dataset;
    if (d.add) {
      state.cart.set(d.add, (state.cart.get(d.add) || 0) + 1);
      mark('add');
      const sel = state.view === 'review' ? `[data-add="${d.add}"]` : `.pb-step [data-add="${d.add}"]`;
      render(); focusIn(sel);
      bump(d.add);
    } else if (d.dec) {
      const q = (state.cart.get(d.dec) || 0) - 1;
      if (q > 0) state.cart.set(d.dec, q); else state.cart.delete(d.dec);
      render(); focusIn(q > 0 ? `[data-dec="${d.dec}"]` : `[data-add="${d.dec}"]`);
    } else if (d.cat) {
      state.cat = d.cat; render(); focusIn(`[data-cat="${d.cat}"]`);
    } else if (d.pay) {
      state.pay = d.pay; render(); focusIn(`[data-pay="${d.pay}"]`);
    } else if (d.tab) {
      state.tab = d.tab;
      if (d.tab === 'bill' && state.view !== 'review') state.view = 'list';
      if (d.tab === 'sales' && state.done.has('print')) mark('sales');
      state.adding = false;
      render(); focusIn(`[data-tab="${d.tab}"]`);
    } else if (d.act) {
      ({
        review() { state.view = 'review'; mark('review'); render(); focusIn('.pb-back'); },
        back() { state.view = 'list'; render(); focusIn('.pb-cartbar, #simSearch'); },
        print,
        new() { tearReceipt(); state.view = 'list'; render(); focusIn('#simSearch'); },
        sales() { state.tab = 'sales'; mark('sales'); render(); focusIn('[data-tab="sales"]'); },
        addPlant() { state.adding = true; render(); $('#simAddForm input', app)?.focus({ preventScroll: true }); },
        cancelAdd() { state.adding = false; render(); focusIn('.pb-headbtn'); },
      })[d.act]?.();
    }
  });

  function bump(id) {
    if (reduceMotion) return;
    $(`.pb-row [data-add="${id}"]`, app)?.closest('.pb-row')?.animate(
      [{ transform: 'scale(1)' }, { transform: 'scale(.97)' }, { transform: 'scale(1)' }], { duration: 260, easing: 'ease-out' });
    $('.pb-cartbar', app)?.animate([{ transform: 'translateY(6px)' }, { transform: 'none' }], { duration: 300, easing: 'cubic-bezier(.22,1,.36,1)' });
  }

  app.addEventListener('input', (e) => {
    if (e.target.id === 'simSearch') {
      state.query = e.target.value;
      const pos = e.target.selectionStart;
      render();
      const s = $('#simSearch', app);
      s.focus({ preventScroll: true });
      try { s.setSelectionRange(pos, pos); } catch { /* type=search */ }
    } else if (e.target.id === 'simCustomer') {
      state.customer = e.target.value; // no re-render, keeps the caret
    }
  });

  app.addEventListener('submit', (e) => {
    if (e.target.id !== 'simAddForm') return;
    e.preventDefault();
    const f = e.target;
    const name = f.name.value.trim();
    const price = Math.round(Number(f.price.value));
    if (!name) { f.name.focus(); f.name.setAttribute('aria-invalid', 'true'); return; }
    if (!(price > 0 && price < 100000)) { f.price.focus(); f.price.setAttribute('aria-invalid', 'true'); return; }
    const id = `c${Date.now()}`;
    state.plants.unshift({ id, name, cat: f.cat.value, price, custom: true });
    state.adding = false;
    render();
    toast(txt('sim.added', { name }));
    focusIn('.pb-headbtn');
  });

  let toastTimer;
  function toast(msg) {
    let el = $('.pb-toast', root);
    if (!el) { el = Object.assign(document.createElement('div'), { className: 'pb-toast', role: 'status' }); $('#simScreen').append(el); }
    el.textContent = msg;
    el.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('is-on'), 2400);
  }

  // ---------------- Android / iPhone switch ----------------
  const osBtns = $$('.sim__os [data-os]');
  function setOS(os, animate = true) {
    if (root.dataset.os === os) return;
    const swap = () => {
      root.dataset.os = os;
      osBtns.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.os === os)));
    };
    const dev = $('#simDevice');
    if (!animate || reduceMotion) return swap();
    dev.animate([{ transform: 'none', opacity: 1 }, { transform: 'rotateY(90deg) scale(.92)', opacity: .4 }], { duration: 260, easing: 'ease-in' })
      .finished.then(() => {
        swap();
        dev.animate([{ transform: 'rotateY(-90deg) scale(.92)', opacity: .4 }, { transform: 'none', opacity: 1 }], { duration: 420, easing: 'cubic-bezier(.22,1,.36,1)' });
      });
  }
  osBtns.forEach((b) => b.addEventListener('click', () => setOS(b.dataset.os)));
  $('.sim__os').addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    const next = root.dataset.os === 'android' ? 'ios' : 'android';
    setOS(next);
    osBtns.find((b) => b.dataset.os === next).focus();
  });
  // Start on the visitor's own kind of phone.
  if (/iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent) && !/Android/.test(navigator.userAgent)) setOS('ios', false);

  $('#simReset').addEventListener('click', async () => {
    await tearReceipt();
    reset(); render();
  });

  // ---------------- Clock ----------------
  const clock = $('#simTime');
  function tick() { clock.textContent = new Date().toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: false }); }
  tick(); setInterval(tick, 30000);

  reset();
  render();
})();
