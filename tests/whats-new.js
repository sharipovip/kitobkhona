/* Unit tests for whats-new.js (NEW badge TTL 72h and markSeen dismissal). */
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const src = fs.readFileSync(path.join(ROOT, 'whats-new.js'), 'utf8');

function createHarness() {
  const store = new Map();
  const removed = [];
  const attrs = new Map();
  const clickHandlers = new Map();

  function makeBadge(id) {
    return {
      id,
      remove() { removed.push(id); },
    };
  }
  const elements = [
    {
      id: 'reader-tts',
      _badge: null,
      getAttribute(k) { return k === 'data-new-feature' ? this.id : null; },
      addEventListener(evt, fn) { if (evt === 'click') clickHandlers.set(this.id, fn); },
      querySelector(sel) { return this._badge && sel.includes(this.id) ? this._badge : null; },
      appendChild(node) { this._badge = node; attrs.set(this.id, node.textContent); },
    },
  ];
  const ctx = {
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
    },
    document: {
      readyState: 'complete',
      addEventListener() {},
      querySelectorAll(sel) {
        if (sel === '[data-new-feature]') return elements;
        const m = sel.match(/\[data-kk-new="([^"]+)"\]/);
        if (m) {
          const el = elements.find((e) => e.id === m[1] && e._badge);
          return el ? [makeBadge(m[1])] : [];
        }
        return [];
      },
      createElement() {
        return { className: '', textContent: '', setAttribute() {} };
      },
    },
    console,
    Date,
    JSON,
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.runInNewContext(src, ctx, { filename: 'whats-new.js' });
  return { wn: ctx.window.KKWhatsNew, store, removed, attrs, clickHandlers, elements };
}

const h = createHarness();
const t0 = Date.parse(h.wn.FEATURES['reader-tts'].releasedAt);

assert.equal(h.wn.isNew('reader-tts', t0 + 1000), true, 'active right after release');
assert.equal(h.wn.isNew('reader-tts', t0 + 71 * 3600 * 1000), true, 'active at 71 hours');
assert.equal(h.wn.isNew('reader-tts', t0 + 72 * 3600 * 1000), false, 'expires at exactly 72 hours');
assert.equal(h.wn.isNew('nonexistent-id', t0 + 1000), false, 'unknown feature is not new');
assert.match(h.wn.badgeHtml('reader-tts', t0 + 1000), />NEW</, 'badgeHtml renders NEW');
assert.equal(h.wn.badgeHtml('reader-tts', t0 + 73 * 3600 * 1000), '', 'badgeHtml empty after expiry');

h.wn.markSeen('reader-tts');
assert.equal(h.wn.isNew('reader-tts', t0 + 1000), false, 'hidden immediately after markSeen');
assert.ok(h.store.has(h.wn.STORAGE_KEY), 'persisted to localStorage');

// Click dismissal test on fresh harness
const h2 = createHarness();
const realNow = Date.now;
try {
  Date.now = () => t0 + 60 * 1000;
  h2.wn.decorate(h2.elements[0].ownerDocument);
  assert.equal(h2.attrs.get('reader-tts'), 'NEW', 'decorate appends NEW badge');
  h2.clickHandlers.get('reader-tts')();
  assert.equal(h2.wn.isNew('reader-tts', t0 + 120 * 1000), false, 'clicking marks feature seen');
  assert.ok(h2.removed.includes('reader-tts'), 'clicking removes badge node');
} finally {
  Date.now = realNow;
}

console.log('PASS whats-new: NEW badge shows for 72h, auto-expires, and dismisses on first open.');
