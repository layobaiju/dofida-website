const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { company, pricing, product, formatINR } = require('./config');
const { buildBrochure } = require('./brochure');
const i18n = require('./i18n');

const PUBLIC = path.join(__dirname, '..', 'public');
const STATUSES = ['new', 'contacted', 'demo', 'won', 'closed'];
const INTERESTS = ['plant-bill', 'website', 'maintenance', 'app', 'ecommerce', 'software', 'demo', 'pricing', 'other'];
const BROCHURE_NAME = 'Dofida-Plant-Bill-Brochure.pdf';
// `npm run dev` (node --watch) re-reads pages on every request; otherwise they are cached.
const DEV = process.execArgv.includes('--watch') || process.env.NODE_ENV === 'development';

// ---------- helpers ----------

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

// Adds ?v=<content hash> to local CSS/JS/image links, so browsers always fetch the
// new file after an update instead of mixing a cached old stylesheet with new HTML.
function versionAssets(html) {
  return html.replace(/(href|src)="(\/(?:css|js|img)\/[^"?#]+)"/g, (m, attr, url) => {
    try {
      const hash = crypto.createHash('sha1').update(fs.readFileSync(path.join(PUBLIC, url))).digest('hex').slice(0, 10);
      return `${attr}="${url}?v=${hash}"`;
    } catch {
      return m;
    }
  });
}

function renderPage(file) {
  return versionAssets(fs.readFileSync(path.join(PUBLIC, file), 'utf8'));
}

// Canonical, language alternates, share-card tags and Organization / WebSite
// structured data, so search engines tie the brand name to this site.
function seoHead(file, lang) {
  const site = company.siteUrl;
  const pagePath = file === 'brochure.html' ? '/brochure' : '/';
  const urlFor = (l) => `${site}${pagePath}${l === i18n.DEFAULT_LANG ? '' : `?lang=${l}`}`;
  const tags = [
    `<link rel="canonical" href="${urlFor(lang)}">`,
    ...i18n.LANGS.map((l) => `<link rel="alternate" hreflang="${l}" href="${urlFor(l)}">`),
    `<link rel="alternate" hreflang="x-default" href="${urlFor(i18n.DEFAULT_LANG)}">`,
    `<meta property="og:url" content="${urlFor(lang)}">`,
    `<meta property="og:site_name" content="${company.brand}">`,
    `<meta property="og:image" content="${site}/img/og-image.png">`,
    '<meta property="og:image:width" content="1200">',
    '<meta property="og:image:height" content="630">',
    '<meta name="twitter:card" content="summary_large_image">',
  ];
  if (file === 'index.html') {
    const org = {
      '@type': 'Organization',
      '@id': `${site}/#organization`,
      name: company.brand,
      alternateName: [company.name, company.legalName],
      url: `${site}/`,
      logo: `${site}/icon-512.png`,
      image: `${site}/img/og-image.png`,
      description: i18n.t('en', 'meta.desc').replace(/&amp;/g, '&'),
      areaServed: [{ '@type': 'State', name: 'Kerala' }, { '@type': 'State', name: 'Karnataka' }],
      location: company.locations.map((l) => ({
        '@type': 'Place',
        name: `${company.brand} ${l.city}`,
        address: { '@type': 'PostalAddress', addressLocality: l.city, addressRegion: l.region, addressCountry: 'IN' },
      })),
    };
    const { phone, email } = company.contact;
    if (phone || email) {
      org.contactPoint = [{ '@type': 'ContactPoint', contactType: 'sales', areaServed: 'IN', availableLanguage: ['English', 'Malayalam', 'Kannada'], ...(phone && { telephone: phone }), ...(email && { email }) }];
    }
    if (company.sameAs.length) org.sameAs = company.sameAs;
    const website = {
      '@type': 'WebSite',
      '@id': `${site}/#website`,
      name: company.brand,
      alternateName: [company.name, company.legalName],
      url: `${site}/`,
      inLanguage: i18n.LANGS,
      publisher: { '@id': `${site}/#organization` },
    };
    const json = JSON.stringify({ '@context': 'https://schema.org', '@graph': [org, website] }).replace(/</g, '\\u003c');
    tags.push(`<script type="application/ld+json">${json}</script>`);
  }
  return tags.join('\n  ');
}

// Fills {{t.key}} with the chosen language's text and {{TOKENS}} from config,
// so prices and contact details always match the PDF.
function renderTemplate(file, lang = i18n.DEFAULT_LANG) {
  const clientKeys = file === 'brochure.html' ? ['bro.', 'lang.'] : ['js.', 'theme.', 'plant.', 'lang.', 'sim.', 'app.'];
  const json = JSON.stringify(i18n.clientStrings(lang, clientKeys)).replace(/</g, '\\u003c');
  const tpl = renderPage(file)
    .replace(/\{\{t\.([\w.]+)\}\}/g, (m, key) => i18n.t(lang, key))
    .replace('{{I18N_JSON}}', json);
  const contactLines = [
    company.contact.phone && `<a href="tel:${escapeHtml(company.contact.phone.replace(/\s/g, ''))}">${escapeHtml(company.contact.phone)}</a>`,
    company.contact.whatsapp && `<a href="https://wa.me/${escapeHtml(company.contact.whatsapp.replace(/\D/g, ''))}" target="_blank" rel="noopener">WhatsApp ${escapeHtml(company.contact.whatsapp)}</a>`,
    company.contact.email && `<a href="mailto:${escapeHtml(company.contact.email)}">${escapeHtml(company.contact.email)}</a>`,
  ].filter(Boolean);
  const vars = {
    PRICE_FIRST: formatINR(pricing.firstNursery),
    PRICE_ADDITIONAL: formatINR(pricing.additionalNursery),
    PRICE_FIRST_RAW: String(pricing.firstNursery),
    PRICE_ADDITIONAL_RAW: String(pricing.additionalNursery),
    DISCOUNT: String(pricing.additionalDiscountPercent),
    MONTHLY: formatINR(pricing.monthly),
    MONTHLY_RAW: String(pricing.monthly),
    FIRST_YEAR: formatINR(pricing.firstNursery + pricing.monthly * 12),
    CONTACT_LINES: contactLines.join(''),
    YEAR: String(new Date().getFullYear()),
    LANG: lang,
    SEO_HEAD: seoHead(file, lang),
  };
  return tpl.replace(/\{\{(\w+)\}\}/g, (m, key) => (key in vars ? vars[key] : m));
}

// Fixed-window limiter keyed by IP. Good enough for a single-instance site.
function rateLimit({ windowMs, max }) {
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
  }, windowMs).unref();
  return (req, res, next) => {
    const now = Date.now();
    const entry = hits.get(req.ip);
    if (!entry || entry.reset < now) {
      hits.set(req.ip, { count: 1, reset: now + windowMs });
      return next();
    }
    if (++entry.count > max) {
      res.set('Retry-After', String(Math.ceil((entry.reset - now) / 1000)));
      return res.status(429).json({ error: i18n.t(pickLang(req, res), 'err.tooMany') });
    }
    next();
  };
}

// Language for this request: ?lang= (remembered in a cookie), then the cookie, then English.
function pickLang(req, res) {
  const q = String(req.query.lang || '');
  if (i18n.LANGS.includes(q)) {
    res.cookie?.('lang', q, { maxAge: 365 * 24 * 3600 * 1000, sameSite: 'lax', httpOnly: false });
    return q;
  }
  const m = /(?:^|;\s*)lang=(\w+)/.exec(req.get('cookie') || '');
  return m && i18n.LANGS.includes(m[1]) ? m[1] : i18n.DEFAULT_LANG;
}

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function validateEnquiry(body, lang = i18n.DEFAULT_LANG) {
  const tr = (k) => i18n.t(lang, k);
  const errors = {};
  const e = {
    name: str(body.name, 80),
    phone: str(body.phone, 20),
    email: str(body.email, 120),
    nursery: str(body.nursery, 120),
    location: str(body.location, 120),
    nurseries: parseInt(body.nurseries, 10) || 1,
    interest: str(body.interest, 40),
    message: str(body.message, 2000),
  };
  if (e.name.length < 2) errors.name = tr('js.errName');
  if (!/^[+\d][\d\s-]{6,18}$/.test(e.phone) || e.phone.replace(/\D/g, '').length < 7) errors.phone = tr('js.errPhone');
  if (e.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.email)) errors.email = tr('js.errEmail');
  if (e.nurseries < 1 || e.nurseries > 500) errors.nurseries = tr('err.nurseries');
  if (!INTERESTS.includes(e.interest)) e.interest = 'plant-bill';
  return { enquiry: e, errors };
}

function quote(n) {
  return pricing.firstNursery + Math.max(0, n - 1) * pricing.additionalNursery;
}

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function csvCell(v) {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stop spreadsheet formula injection
  return `"${s.replace(/"/g, '""')}"`;
}

// ---------- app ----------

function createApp({ store, adminToken = process.env.ADMIN_TOKEN, notify } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', process.env.TRUST_PROXY === '1' ? 1 : false);

  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy':
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'X-Frame-Options': 'SAMEORIGIN',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    });
    next();
  });

  app.use(express.json({ limit: '20kb' }));

  // Index is templated from config so prices are always in sync with the PDF.
  // HTML is always revalidated; the assets it links to carry a content hash.
  const pages = {};
  const page = (name, render) => (req, res) => {
    const lang = pickLang(req, res);
    const key = `${name}:${lang}`;
    if (!pages[key] || DEV) pages[key] = render(lang);
    res.set({ 'Cache-Control': 'no-cache', 'Content-Language': lang, Vary: 'Cookie' }).type('html').send(pages[key]);
  };
  const sendIndex = page('index', (lang) => renderTemplate('index.html', lang));
  app.get(['/', '/index.html'], sendIndex);

  app.use('/fonts/outfit', express.static(path.join(path.dirname(require.resolve('@fontsource/outfit/package.json')), 'files'), { maxAge: '30d', immutable: true }));
  for (const fam of ['anek-malayalam', 'anek-kannada']) {
    app.use(`/fonts/${fam}`, express.static(path.join(path.dirname(require.resolve(`@fontsource/${fam}/package.json`)), 'files'), { maxAge: '30d', immutable: true }));
  }
  app.use('/fonts/inter', express.static(path.join(path.dirname(require.resolve('@fontsource/inter/package.json')), 'files'), { maxAge: '30d', immutable: true }));
  app.use(express.static(PUBLIC, { index: false, maxAge: DEV ? 0 : '1h' }));
  app.get('/brochure', page('brochure', (lang) => renderTemplate('brochure.html', lang)));
  app.get('/admin', page('admin', () => renderPage('admin.html')));

  // ----- public API -----

  app.get('/api/health', (req, res) => res.json({ ok: true }));

  app.get('/api/site', (req, res) => {
    res.json({
      company: { name: company.name, legalName: company.legalName, locations: company.locations },
      product,
      pricing: {
        currency: pricing.currency,
        firstNursery: pricing.firstNursery,
        additionalNursery: pricing.additionalNursery,
        additionalDiscountPercent: pricing.additionalDiscountPercent,
        monthly: pricing.monthly,
        includes: pricing.includes,
      },
    });
  });

  app.get('/api/quote', (req, res) => {
    const n = parseInt(req.query.nurseries, 10);
    if (!Number.isInteger(n) || n < 1 || n > 500) return res.status(400).json({ error: 'nurseries must be between 1 and 500' });
    res.json({ nurseries: n, total: quote(n), monthly: pricing.monthly, savings: (n - 1) * (pricing.firstNursery - pricing.additionalNursery) });
  });

  const brochures = {};
  app.get('/api/brochure', async (req, res, next) => {
    try {
      const lang = i18n.LANGS.includes(req.query.lang) ? req.query.lang : pickLang(req, res);
      brochures[lang] ||= await buildBrochure(lang);
      const brochure = brochures[lang];
      store.recordDownload().catch((err) => console.error('download count failed', err));
      res.set({
        'Content-Type': 'application/pdf',
        'Content-Disposition': `${req.query.inline === '1' ? 'inline' : 'attachment'}; filename="${lang === 'en' ? BROCHURE_NAME : BROCHURE_NAME.replace('.pdf', `-${lang}.pdf`)}"`,
        'Cache-Control': 'no-store',
      });
      res.send(brochure);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/enquiries', rateLimit({ windowMs: 10 * 60 * 1000, max: 5 }), async (req, res, next) => {
    try {
      const body = req.body || {};
      // Honeypot: real visitors never see or fill this field.
      if (body.website) return res.status(201).json({ ok: true });
      const lang = i18n.LANGS.includes(body.lang) ? body.lang : pickLang(req, res);
      const { enquiry, errors } = validateEnquiry(body, lang);
      if (Object.keys(errors).length) return res.status(400).json({ error: i18n.t(lang, 'err.check'), fields: errors });
      enquiry.lang = lang;
      const saved = await store.addEnquiry({ ...enquiry, estimate: quote(enquiry.nurseries) });
      if (notify) Promise.resolve(notify(saved)).catch((err) => console.error('notify failed', err));
      res.status(201).json({ ok: true, id: saved.id });
    } catch (err) {
      next(err);
    }
  });

  // ----- admin API -----

  const requireAdmin = (req, res, next) => {
    if (!adminToken) return res.status(503).json({ error: 'Admin is disabled. Set ADMIN_TOKEN to enable it.' });
    const header = req.get('authorization') || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token || !safeEqual(token, adminToken)) return res.status(401).json({ error: 'Invalid admin token.' });
    next();
  };
  const admin = express.Router();
  admin.use(rateLimit({ windowMs: 60 * 1000, max: 60 }), requireAdmin);

  admin.get('/stats', (req, res) => res.json(store.stats()));
  admin.get('/enquiries', (req, res) => res.json(store.listEnquiries()));
  admin.patch('/enquiries/:id', async (req, res, next) => {
    try {
      const patch = {};
      if (req.body?.status !== undefined) {
        if (!STATUSES.includes(req.body.status)) return res.status(400).json({ error: `status must be one of ${STATUSES.join(', ')}` });
        patch.status = req.body.status;
      }
      if (req.body?.notes !== undefined) patch.notes = str(req.body.notes, 2000);
      const updated = await store.updateEnquiry(req.params.id, patch);
      if (!updated) return res.status(404).json({ error: 'Not found' });
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });
  admin.delete('/enquiries/:id', async (req, res, next) => {
    try {
      if (!(await store.deleteEnquiry(req.params.id))) return res.status(404).json({ error: 'Not found' });
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });
  admin.get('/enquiries.csv', (req, res) => {
    const cols = ['createdAt', 'status', 'name', 'phone', 'email', 'nursery', 'location', 'nurseries', 'estimate', 'interest', 'lang', 'message', 'notes'];
    const rows = [cols.join(','), ...store.listEnquiries().map((e) => cols.map((c) => csvCell(e[c])).join(','))];
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="dofida-enquiries.csv"' });
    res.send(rows.join('\n'));
  });
  app.use('/api/admin', admin);

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
  const notFound = page('404', () => renderPage('404.html'));
  app.use((req, res) => { res.status(404); notFound(req, res); });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request too large' });
    console.error(err);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  });

  return app;
}

module.exports = { createApp, quote, validateEnquiry };
