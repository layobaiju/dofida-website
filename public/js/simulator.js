// "See it bill": an animated Plant Bill preview inside an Android / iPhone frame.
// It plays by itself on a loop: search a plant and tap it, add the rest by voice,
// open the bill and print it on the POS printer beside the phone, then glance at
// today's sales. Nothing here is interactive except the Android / iPhone switch.
(() => {
  'use strict';

  const root = document.getElementById('sim');
  if (!root) return;

  const $ = (s, el = root) => el.querySelector(s);
  const $$ = (s, el = root) => [...el.querySelectorAll(s)];
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const lang = document.documentElement.lang || 'en';
  const inr = (n) => Math.round(n).toLocaleString('en-IN');

  let STR = {};
  try { STR = JSON.parse(document.getElementById('i18n')?.textContent || '{}'); } catch { /* keys */ }
  const tr = (key, vals = {}) => (STR[key] || key).replace(/\{(\w+)\}/g, (m, k) => (k in vals ? vals[k] : m));
  const decoder = document.createElement('textarea');
  const txt = (key, vals) => { decoder.innerHTML = tr(key, vals); return decoder.value; };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // Split into what a reader sees as letters, so Malayalam / Kannada type out cleanly.
  const graphemes = (s) => (window.Intl?.Segmenter ? [...new Intl.Segmenter(lang, { granularity: 'grapheme' }).segment(s)].map((g) => g.segment) : [...s]);

  // ---------------- Sample data ----------------
  const CATS = ['indoor', 'flowering', 'fruit', 'garden'];
  const CAT_KEY = { all: 'sim.catAll', indoor: 'sim.catIndoor', flowering: 'sim.catFlowering', fruit: 'sim.catFruit', garden: 'sim.catGarden' };
  const HUE = { indoor: 150, flowering: 340, fruit: 35, garden: 22 };
  const PLANTS = [
    ['areca', 'indoor', 350], ['money', 'indoor', 120], ['snake', 'indoor', 250],
    ['hibiscus', 'flowering', 180], ['rose', 'flowering', 90], ['jasmine', 'flowering', 80],
    ['mango', 'fruit', 450], ['coconut', 'fruit', 300], ['curry', 'fruit', 60], ['tulsi', 'fruit', 40],
    ['pot', 'garden', 70], ['soil', 'garden', 50], ['manure', 'garden', 120],
  ].map(([id, cat, price]) => ({ id, name: txt(`plant.${id}`), cat, price }));
  const plantById = (id) => PLANTS.find((p) => p.id === id);
  const SEED_SOLD = { areca: 6, money: 9, rose: 12, hibiscus: 5, pot: 8, mango: 2 };
  const SEED_BILLS = [
    { no: 1039, time: '11:05', items: 5, total: 1180, pay: 'cash' },
    { no: 1040, time: '12:40', items: 2, total: 470, pay: 'upi' },
    { no: 1041, time: '15:18', items: 4, total: 910, pay: 'cash' },
  ];
  const SEED_TODAY = { total: 6840, bills: 14 };
  const WEEK = [5200, 7400, 6100, 8900, 7200, 9600];
  // What the cashier types, then says.
  const SEARCH_FOR = 'areca';
  const SPOKEN = [['money', 3], ['hibiscus', 1]];

  let state;
  let billNo = 1042;
  function fresh() {
    state = {
      tab: 'bill', view: 'list', cart: new Map(), query: '', pay: 'cash',
      bills: SEED_BILLS.slice(), sold: { ...SEED_SOLD }, today: { ...SEED_TODAY },
      lastBill: null, fresh: new Set(),
    };
  }

  const cartCount = () => [...state.cart.values()].reduce((a, b) => a + b, 0);
  const cartTotal = () => [...state.cart].reduce((sum, [id, q]) => sum + plantById(id).price * q, 0);
  const itemsLabel = (n) => (n === 1 ? tr('sim.item') : tr('sim.items', { n }));
  const clockTime = () => new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false });

  const ICONS = {
    bill: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6"/>',
    sales: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    search: '<circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
    print: '<path d="M7 8V3h10v5M7 17H5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M7 14h10v7H7z"/>',
    check: '<path d="m5 12 5 5 9-10"/>',
  };
  const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
  const thumb = (p) => `<span class="pb-thumb" style="--h:${HUE[p.cat]}"><svg viewBox="0 0 32 32"><path class="l" d="M16 17c-5 0-8-4-8-9 4 0 8 3 8 9zm0 0c5 0 8-4 8-9-4 0-8 3-8 9z"/><path class="pot" d="M9 18h14l-2 10H11z"/></svg></span>`;

  // ---------------- Rendering ----------------
  const app = $('#simApp');

  function render() {
    const views = { list: viewList, review: viewReview, printing: viewPrinting, printed: viewPrinted, sales: viewSales };
    const key = state.tab === 'bill' ? state.view : state.tab;
    app.innerHTML = `<div class="pb-view pb-view--${key}">${views[key]()}</div>${tabBar()}`;
  }

  function header(title, { back = false, sub = '', action = '' } = {}) {
    return `<header class="pb-head${back ? ' pb-head--back' : ''}">
      ${back ? `<span class="pb-back">${icon('back')}<span>${tr('sim.bill', { no: billNo })}</span></span>` : ''}
      <div class="pb-head__t"><h3>${title}</h3>${sub ? `<small>${sub}</small>` : ''}</div>${action}
    </header>`;
  }

  function stepper(qty) {
    return `<span class="pb-step"><span>${icon('minus')}</span><output>${qty}</output><span data-plus>${icon('plus')}</span></span>`;
  }

  function viewList() {
    const q = state.query.trim().toLowerCase();
    const list = PLANTS.filter((p) => !q || p.name.toLowerCase().includes(q));
    const n = cartCount();
    const chips = ['all', ...CATS].map((c) => `<span class="pb-chip" aria-pressed="${c === 'all'}">${tr(CAT_KEY[c])}</span>`).join('');
    const rows = list.map((p) => {
      const qty = state.cart.get(p.id) || 0;
      return `<li class="pb-row${qty ? ' is-in' : ''}${state.fresh.has(p.id) ? ' is-fresh' : ''}" data-id="${p.id}">
        <span class="pb-row__main">${thumb(p)}<span class="pb-row__name">${esc(p.name)}<small>₹${inr(p.price)}</small></span></span>
        ${qty ? stepper(qty) : `<span class="pb-add">${icon('plus')}</span>`}
      </li>`;
    }).join('');
    return `${header(tr('sim.newBill'), { sub: tr('sim.bill', { no: billNo }), action: `<span class="pb-printer-ok">${icon('print')}<i></i></span>` })}
      <div class="pb-search${q ? ' is-typing' : ''}">${icon('search')}<span class="pb-search__q">${q ? esc(state.query) : `<span class="pb-search__ph">${tr('sim.search')}</span>`}</span><span class="pb-mic">${icon('mic')}</span></div>
      <div class="pb-chips">${chips}</div>
      <ul class="pb-list">${rows}</ul>
      ${n ? `<div class="pb-cartbar"><span class="pb-cartbar__n">${itemsLabel(n)}</span><b>₹${inr(cartTotal())}</b><span class="pb-cartbar__go">${tr('sim.viewBill')} →</span></div>`
        : `<p class="pb-hint"><span class="pb-hint__dot"></span>${tr('sim.tapHint')}</p>`}`;
  }

  function viewReview() {
    const rows = [...state.cart].map(([id, q]) => {
      const p = plantById(id);
      return `<li class="pb-line">${thumb(p)}<span class="pb-line__name">${esc(p.name)}<small>₹${inr(p.price)} ${tr('sim.each')}</small></span>${stepper(q)}<b class="pb-line__amt">₹${inr(p.price * q)}</b></li>`;
    }).join('');
    const total = cartTotal();
    return `${header(tr('sim.bill', { no: billNo }))}
      <div class="pb-scroll">
        <ul class="pb-lines">${rows}</ul>
        <div class="pb-field"><span>${tr('sim.payment')}</span>
          <div class="pb-seg">${['cash', 'upi'].map((m) => `<span data-pay="${m}" aria-checked="${state.pay === m}">${tr(`sim.${m}`)}</span>`).join('')}</div>
        </div>
        <div class="pb-sum"><span>${tr('sim.subtotal')} · ${itemsLabel(cartCount())}</span><span>₹${inr(total)}</span></div>
      </div>
      <div class="pb-foot">
        <div class="pb-total"><span>${tr('sim.total')}</span><b>₹${inr(total)}</b></div>
        <span class="pb-primary" data-print>${icon('print')}${tr('sim.print')}</span>
      </div>`;
  }

  function viewPrinting() {
    return `<div class="pb-center"><div class="pb-spin">${icon('print')}</div><h3>${tr('sim.printing')}</h3><p>${tr('sim.printingSub')}</p></div>`;
  }

  function viewPrinted() {
    const b = state.lastBill;
    return `<div class="pb-center"><div class="pb-check">${icon('check')}</div>
      <h3>${tr('sim.printed')}</h3><p>${tr('sim.bill', { no: b.no })} · ${itemsLabel(b.items)}</p>
      <b class="pb-big">₹${inr(b.total)}</b>
      <div class="pb-actions">
        <span class="pb-primary">${icon('plus')}${tr('sim.newBill')}</span>
        <span class="pb-secondary" data-sales>${tr('sim.viewSales')}</span>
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
    const bars = vals.map((v, i) => `<span class="pb-bar${i === 6 ? ' is-today' : ''}" style="--v:${(v / max).toFixed(3)}"><i></i><small>${esc(days[i])}</small></span>`).join('');
    const top = Object.entries(state.sold).sort((a, b) => b[1] - a[1]).slice(0, 3);
    const topMax = top[0]?.[1] || 1;
    const topRows = top.map(([id, n]) => { const p = plantById(id); return `<li>${thumb(p)}<span class="pb-top__name">${esc(p.name)}<span class="pb-top__bar" style="--v:${(n / topMax).toFixed(3)}"></span></span><small>${tr('sim.sold', { n })}</small></li>`; }).join('');
    const recent = state.bills.slice().reverse().slice(0, 3).map((b) =>
      `<li class="${b.mine ? 'is-mine' : ''}"><span><b>#${b.no}</b><small>${b.time} · ${itemsLabel(b.items)} · ${tr(`sim.${b.pay}`)}</small></span><b>₹${inr(b.total)}</b></li>`).join('');
    return `${header(tr('sim.tabSales'))}
      <div class="pb-scroll">
        <div class="pb-kpi"><small>${tr('sim.today')}</small><b id="simKpi">₹${inr(state.today.total)}</b><span>${tr('sim.bills', { n: state.today.bills })}</span></div>
        <section class="pb-card"><h4>${tr('sim.week')}</h4><div class="pb-bars">${bars}</div></section>
        <section class="pb-card"><h4>${tr('sim.recent')}</h4><ul class="pb-recent">${recent}</ul></section>
        <section class="pb-card"><h4>${tr('sim.top')}</h4><ul class="pb-top">${topRows}</ul></section>
      </div>`;
  }

  function tabBar() {
    const badge = cartCount() && state.view !== 'printed' ? `<i class="pb-badge">${cartCount()}</i>` : '';
    return `<nav class="pb-tabs pb-tabs--2">${[['bill', 'sim.tabBill'], ['sales', 'sim.tabSales']].map(([k, l]) =>
      `<span data-tab="${k}"${state.tab === k ? ' aria-current="page"' : ''}><span class="pb-tabs__ic">${icon(k)}${k === 'bill' ? badge : ''}</span><span>${tr(l)}</span></span>`).join('')}</nav>`;
  }

  // ---------------- Voice billing sheet ----------------
  const voice = $('#simVoice');
  function openVoice() {
    voice.innerHTML = `<div class="pb-voice__sheet">
      <small>${tr('sim.voiceTitle')}</small>
      <div class="pb-voice__mic">${icon('mic')}</div>
      <div class="pb-voice__wave">${'<i></i>'.repeat(9)}</div>
      <p class="pb-voice__said"><em>${tr('sim.voiceHint')}</em></p>
      <b>${tr('sim.listening')}</b>
    </div>`;
    void voice.offsetHeight;
    voice.classList.add('is-on');
  }
  function sayWord(w) {
    const said = $('.pb-voice__said', voice);
    $('em', said)?.remove();
    if (said.childNodes.length) said.append(' ');
    said.append(Object.assign(document.createElement('span'), { textContent: w }));
  }
  function voiceDone() {
    const sheet = $('.pb-voice__sheet', voice);
    sheet.classList.add('is-done');
    $('.pb-voice__mic', sheet).innerHTML = icon('check');
    $('b', sheet).textContent = txt('sim.voiceAdded');
  }

  // ---------------- The finger that "taps" ----------------
  const screen = $('#simScreen');
  const finger = $('#simFinger');
  async function tap(target) {
    const el = typeof target === 'string' ? $(target, app) : target;
    if (!el) return;
    const s = screen.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    finger.style.transform = `translate(${r.left - s.left + r.width / 2}px, ${r.top - s.top + r.height / 2}px)`;
    finger.classList.add('is-on');
    await wait(520);
    finger.classList.remove('is-tap'); void finger.offsetWidth; finger.classList.add('is-tap');
    el.classList.add('is-pressed');
    await wait(180);
  }
  const hideFinger = () => finger.classList.remove('is-on', 'is-tap');

  // ---------------- Printer + receipt ----------------
  const printer = $('#simPrinter');
  const paper = $('#simReceipt');
  function receiptHtml(b) {
    const rows = b.lines.map((l) => `<div><span>${esc(l.name)} ×${l.q}</span><span>${inr(l.amt)}</span></div>`).join('');
    return `<div class="rc"><b>DOFIDA · PLANT BILL</b>
      <div class="rc-meta"><span>${esc(txt('sim.bill', { no: b.no }))}</span><span>${esc(b.date)} ${b.time}</span></div>
      <div class="rc-meta"><span></span><span>${esc(txt(`sim.${b.pay}`))}</span></div>
      <div class="rc-rows">${rows}</div>
      <div class="rc-total"><span>${esc(txt('sim.total'))}</span><span>₹${inr(b.total)}</span></div>
      <small>${esc(txt('app.thanks'))}</small></div>`;
  }
  async function tearReceipt() {
    if (!paper.innerHTML) return;
    printer.classList.add('is-tearing');
    await wait(550);
    printer.classList.remove('is-printing', 'is-printed', 'is-tearing');
    paper.innerHTML = '';
  }
  function makeBill() {
    const lines = [...state.cart].map(([id, q]) => { const p = plantById(id); return { id, name: p.name, q, amt: p.price * q }; });
    return {
      no: billNo, time: clockTime(), date: new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
      items: cartCount(), total: cartTotal(), pay: state.pay, lines, mine: true,
    };
  }

  // ---------------- Steps beside the phone ----------------
  function stage(name) {
    const order = ['search', 'voice', 'print', 'sales'];
    const at = order.indexOf(name);
    $$('#simSteps li').forEach((li) => {
      const i = order.indexOf(li.dataset.step);
      li.classList.toggle('is-done', i < at);
      li.classList.toggle('is-next', i === at);
    });
  }

  // ---------------- Timing: pauses while off screen, restarts cleanly ----------------
  let visible = false;
  let run = 0;
  let resume = null;
  const STOP = Symbol('stop');
  async function wait(ms) {
    const id = run;
    await new Promise((r) => setTimeout(r, ms));
    while (!visible || document.hidden) await new Promise((r) => { resume = r; });
    if (id !== run) throw STOP;
  }
  function wake() { if (resume) { const r = resume; resume = null; r(); } }

  function countUp(el, from, to, dur = 900) {
    const t0 = performance.now();
    (function frame(now) {
      const t = Math.min(1, (now - t0) / dur);
      el.textContent = `₹${inr(from + (to - from) * (1 - (1 - t) ** 3))}`;
      if (t < 1) requestAnimationFrame(frame);
    })(t0);
  }

  // ---------------- The script ----------------
  let userPickedOS = false;
  async function play() {
    for (let loop = 0; ; loop++) {
      if (loop && !userPickedOS) await setOS(root.dataset.os === 'android' ? 'ios' : 'android');
      fresh();
      render();
      stage('search');
      await wait(900);

      // 1. Search: type a few letters, tap the plant, bump it to 2
      await tap('.pb-search');
      const target = plantById(SEARCH_FOR);
      for (const g of graphemes(target.name).slice(0, 3)) {
        state.query += g; render();
        await wait(190);
      }
      await wait(450);
      await tap(`.pb-row[data-id="${SEARCH_FOR}"] .pb-add`);
      state.cart.set(SEARCH_FOR, 1); render();
      await wait(380);
      await tap(`.pb-row[data-id="${SEARCH_FOR}"] [data-plus]`);
      state.cart.set(SEARCH_FOR, 2); render();
      await wait(700);
      while (state.query) { state.query = graphemes(state.query).slice(0, -1).join(''); render(); await wait(70); }
      await wait(400);

      // 2. Voice billing: tap the mic, say the rest, items drop into the bill
      stage('voice');
      await tap('.pb-mic');
      hideFinger();
      openVoice();
      await wait(900);
      const words = SPOKEN.flatMap(([id, q], i) => [`${q}`, ...plantById(id).name.split(' ').map((w, j, a) => (j === a.length - 1 && i < SPOKEN.length - 1 ? `${w},` : w))]);
      for (const w of words) { sayWord(w); await wait(260); }
      await wait(650);
      voiceDone();
      await wait(900);
      voice.classList.remove('is-on');
      for (const [id, q] of SPOKEN) {
        state.cart.set(id, q); state.fresh = new Set([id]); render();
        await wait(450);
      }
      state.fresh.clear();
      await wait(900);

      // 3. Open the bill, choose UPI, print
      stage('print');
      await tap('.pb-cartbar');
      state.view = 'review'; render();
      await wait(1100);
      await tap('[data-pay="upi"]');
      state.pay = 'upi'; render();
      await wait(500);
      await tap('[data-print]');
      hideFinger();
      const bill = makeBill();
      state.view = 'printing'; render();
      await tearReceipt();
      paper.innerHTML = receiptHtml(bill);
      void paper.offsetHeight; // start the feed from below the slot
      printer.classList.add('is-printing');
      await wait(1750);
      printer.classList.replace('is-printing', 'is-printed');
      const before = state.today.total;
      state.bills.push(bill);
      state.today.total += bill.total; state.today.bills += 1;
      bill.lines.forEach((l) => { state.sold[l.id] = (state.sold[l.id] || 0) + l.q; });
      state.lastBill = bill;
      state.cart.clear();
      state.view = 'printed'; render();
      await wait(1700);

      // 4. Today's sales, with the new bill counted in
      stage('sales');
      await tap('[data-sales]');
      hideFinger();
      state.tab = 'sales'; render();
      countUp($('#simKpi', app), before, state.today.total);
      await wait(3200);
      $$('#simSteps li').forEach((li) => { li.classList.add('is-done'); li.classList.remove('is-next'); });
      await wait(900);
      billNo += 1;
      await tearReceipt();
    }
  }

  // A still frame for people who prefer less motion: a finished bill and its receipt.
  function still() {
    fresh();
    state.cart.set(SEARCH_FOR, 2);
    SPOKEN.forEach(([id, q]) => state.cart.set(id, q));
    state.view = 'review'; state.pay = 'upi';
    render();
    paper.innerHTML = receiptHtml(makeBill());
    printer.classList.add('is-printed');
    $$('#simSteps li').forEach((li) => li.classList.add('is-done'));
  }

  // ---------------- Android / iPhone switch ----------------
  const osBtns = $$('.sim__os [data-os]');
  async function setOS(os) {
    if (root.dataset.os === os) return;
    const swap = () => {
      root.dataset.os = os;
      osBtns.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.os === os)));
    };
    const dev = $('#simDevice');
    if (reduceMotion) return swap();
    hideFinger();
    await dev.animate([{ transform: 'none', opacity: 1 }, { transform: 'rotateY(90deg) scale(.92)', opacity: .4 }], { duration: 260, easing: 'ease-in' }).finished;
    swap();
    await dev.animate([{ transform: 'rotateY(-90deg) scale(.92)', opacity: .4 }, { transform: 'none', opacity: 1 }], { duration: 420, easing: 'cubic-bezier(.22,1,.36,1)' }).finished;
  }
  osBtns.forEach((b) => b.addEventListener('click', () => { userPickedOS = true; setOS(b.dataset.os); }));
  $('.sim__os').addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    const next = root.dataset.os === 'android' ? 'ios' : 'android';
    userPickedOS = true; setOS(next);
    osBtns.find((b) => b.dataset.os === next).focus();
  });
  // Start on the visitor's own kind of phone.
  if (/iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent) && !/Android/.test(navigator.userAgent)) {
    root.dataset.os = 'ios';
    osBtns.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.os === 'ios')));
  }

  // ---------------- Clock ----------------
  const clock = $('#simTime');
  const tick = () => { clock.textContent = new Date().toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: false }); };
  tick(); setInterval(tick, 30000);

  if (reduceMotion) { still(); return; }

  fresh(); render(); stage('search');
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) wake(); }, { threshold: 0.25 }).observe(root);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
  (function start() {
    play().catch((err) => { if (err !== STOP) { console.error(err); } });
  })();
})();
