/* Kitobkhona — система значков NEW (3 дня или до первого открытия функции). */
(function (root) {
  'use strict';

  var STORAGE_KEY = 'kk_whats_new_seen_v1';
  var DEFAULT_TTL_MS = 3 * 24 * 60 * 60 * 1000; // 72 часа
  var RELEASED_AT = '2026-12-15T18:00:00Z';

  // Единый реестр новых функций (Этапы 1–4).
  var FEATURES = {
    'reader-tts': { releasedAt: RELEASED_AT, ttlMs: DEFAULT_TTL_MS },
    'reader-search': { releasedAt: RELEASED_AT, ttlMs: DEFAULT_TTL_MS },
    'reader-highlights': { releasedAt: RELEASED_AT, ttlMs: DEFAULT_TTL_MS },
    'reader-eye-mode': { releasedAt: RELEASED_AT, ttlMs: DEFAULT_TTL_MS },
    'reader-dictionary': { releasedAt: RELEASED_AT, ttlMs: DEFAULT_TTL_MS },
    'reader-formats': { releasedAt: RELEASED_AT, ttlMs: DEFAULT_TTL_MS },
    'catalog-filters': { releasedAt: RELEASED_AT, ttlMs: DEFAULT_TTL_MS },
    'catalog-shelves': { releasedAt: RELEASED_AT, ttlMs: DEFAULT_TTL_MS },
    'catalog-bundle': { releasedAt: RELEASED_AT, ttlMs: DEFAULT_TTL_MS },
    'catalog-similar': { releasedAt: RELEASED_AT, ttlMs: DEFAULT_TTL_MS },
    'catalog-suggest': { releasedAt: RELEASED_AT, ttlMs: DEFAULT_TTL_MS },
    'contests-tracker': { releasedAt: RELEASED_AT, ttlMs: DEFAULT_TTL_MS },
    'aliya-saved-quizzes': { releasedAt: RELEASED_AT, ttlMs: DEFAULT_TTL_MS },
    'profile-calendar': { releasedAt: RELEASED_AT, ttlMs: DEFAULT_TTL_MS },
    'teacher-lists': { releasedAt: RELEASED_AT, ttlMs: DEFAULT_TTL_MS },
    'quote-card': { releasedAt: RELEASED_AT, ttlMs: DEFAULT_TTL_MS },
    'book-qr': { releasedAt: RELEASED_AT, ttlMs: DEFAULT_TTL_MS },
    'reading-cert': { releasedAt: RELEASED_AT, ttlMs: DEFAULT_TTL_MS }
  };

  function readSeen() {
    try {
      var raw = root.localStorage && root.localStorage.getItem(STORAGE_KEY);
      if (!raw) return {};
      var parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch (e) {
      return {};
    }
  }

  function writeSeen(map) {
    try {
      if (root.localStorage) root.localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
    } catch (e) {}
  }

  function isNew(id, nowMs) {
    var meta = FEATURES[id];
    if (!meta) return false;
    var released = Date.parse(meta.releasedAt);
    if (!isFinite(released)) return false;
    var now = typeof nowMs === 'number' ? nowMs : Date.now();
    if (now < released) return true;
    if (now - released >= (meta.ttlMs || DEFAULT_TTL_MS)) return false;
    var seen = readSeen();
    return !seen[id];
  }

  function markSeen(id) {
    if (!id || !FEATURES[id]) return;
    var seen = readSeen();
    if (!seen[id]) {
      seen[id] = Date.now();
      writeSeen(seen);
    }
    try {
      if (root.document) {
        var nodes = root.document.querySelectorAll('[data-kk-new="' + String(id).replace(/"/g, '') + '"]');
        for (var i = 0; i < nodes.length; i++) nodes[i].remove();
      }
    } catch (e) {}
  }

  function badgeHtml(id, nowMs) {
    if (!isNew(id, nowMs)) return '';
    return '<span class="kk-new-badge" data-kk-new="' + String(id).replace(/"/g, '') + '" aria-label="NEW">NEW</span>';
  }

  function decorate(scopeEl) {
    var doc = root.document;
    if (!doc) return;
    var target = scopeEl || doc;
    var els = target.querySelectorAll ? target.querySelectorAll('[data-new-feature]') : [];
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      var id = el.getAttribute('data-new-feature');
      if (!id) continue;
      if (!el.__kkNewBound) {
        el.__kkNewBound = true;
        el.addEventListener('click', (function (fid) {
          return function () { markSeen(fid); };
        })(id), { passive: true });
      }
      var existing = el.querySelector('[data-kk-new="' + String(id).replace(/"/g, '') + '"]');
      if (isNew(id)) {
        if (!existing) {
          var sp = doc.createElement('span');
          sp.className = 'kk-new-badge';
          sp.setAttribute('data-kk-new', id);
          sp.setAttribute('aria-label', 'NEW');
          sp.textContent = 'NEW';
          el.appendChild(sp);
        }
      } else if (existing) {
        existing.remove();
      }
    }
  }

  function init() {
    decorate(root.document);
  }

  root.KKWhatsNew = {
    STORAGE_KEY: STORAGE_KEY,
    DEFAULT_TTL_MS: DEFAULT_TTL_MS,
    FEATURES: FEATURES,
    isNew: isNew,
    markSeen: markSeen,
    badgeHtml: badgeHtml,
    decorate: decorate,
    init: init
  };

  if (root.document) {
    if (root.document.readyState === 'loading') {
      root.document.addEventListener('DOMContentLoaded', init, { once: true });
    } else {
      init();
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
