
(function () {
  'use strict';

  const PREFIX = 'kk_cm_';
  const TTL = 10 * 60 * 1000;
  const memory = new Map();
  const listeners = new Map();
  let initialized = false;

  const KEYS = {
    POSTS: 'kk_cache_posts',
    PROFILE: 'kk_cache_profile',
    FRIENDS: 'kk_cache_friends',
    REQUESTS: 'kk_cache_requests',
    CATEGORIES: 'kk_cache_categories',
    ANNOUNCEMENT: 'kk_cache_announcement'
  };

  function notify(key, value) {
    const set = listeners.get(key);
    if (!set) return;
    set.forEach(function (fn) {
      try { fn(value); } catch (e) { console.warn('[CacheManager] listener error', e); }
    });
  }

  function readStored(key) {
    try {
      const raw = localStorage.getItem(PREFIX + key);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && Object.prototype.hasOwnProperty.call(parsed, 'value')) {
        if (parsed.ts && Date.now() - parsed.ts > TTL) return null;
        return parsed.value;
      }
      return parsed;
    } catch (e) {
      return null;
    }
  }

  function writeStored(key, value) {
    try {
      localStorage.setItem(PREFIX + key, JSON.stringify({ value: value, ts: Date.now() }));
    } catch (e) {
      console.warn('[CacheManager] localStorage write skipped:', e.message);
    }
  }

  function get(key) {
    if (!key) return null;
    if (memory.has(key)) {
      const item = memory.get(key);
      if (!item || !item.ts || Date.now() - item.ts <= TTL) return item ? item.value : null;
      memory.delete(key);
    }
    const value = readStored(key);
    if (value !== null && value !== undefined) memory.set(key, { value: value, ts: Date.now() });
    return value;
  }

  function getStale(key) {
    if (!key) return null;
    if (memory.has(key)) {
      const item = memory.get(key);
      if (item && item.value !== undefined && item.value !== null) return item.value;
    }
    try {
      const raw = localStorage.getItem(PREFIX + key);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && Object.prototype.hasOwnProperty.call(parsed, 'value') ? parsed.value : parsed;
    } catch (e) { return null; }
  }

  function set(key, value) {
    if (!key) return value;
    memory.set(key, { value: value, ts: Date.now() });
    writeStored(key, value);
    notify(key, value);
    return value;
  }

  function invalidateKey(key) {
    if (!key) return;
    memory.delete(key);
    try { localStorage.removeItem(PREFIX + key); } catch (e) {}
    try { localStorage.removeItem(key); } catch (e) {}
    notify(key, null);
  }

  function subscribe(key, fn) {
    if (!key || typeof fn !== 'function') return function () {};
    if (!listeners.has(key)) listeners.set(key, new Set());
    listeners.get(key).add(fn);
    return function () {
      const set = listeners.get(key);
      if (!set) return;
      set.delete(fn);
      if (!set.size) listeners.delete(key);
    };
  }

  const COVER_CACHE_MAX_ITEMS = 40;
  const COVER_CACHE_MAX_CHARS = 1500000;
  const COVER_CACHE_TTL = 7 * 24 * 60 * 60 * 1000;

  function getCoverMap() {
    try { return JSON.parse(localStorage.getItem('kk_cover_cache') || '{}'); }
    catch (e) { return {}; }
  }

  function pruneCoverMap(map, maxItems, maxChars) {
    const now = Date.now();
    const entries = Object.entries(map).filter(function (pair) {
      const item = pair[1];
      return item && item.dataUrl && (!item.ts || now - item.ts <= COVER_CACHE_TTL);
    });
    entries.sort(function (a, b) { return (a[1].ts || 0) - (b[1].ts || 0); });
    while (entries.length > maxItems) entries.shift();
    let serialized = JSON.stringify(Object.fromEntries(entries));
    while (entries.length > 0 && serialized.length > maxChars) {
      entries.shift();
      serialized = JSON.stringify(Object.fromEntries(entries));
    }
    return serialized;
  }

  function getCachedCover(url) {
    if (!url) return '';
    const map = getCoverMap();
    const item = map[url];
    if (!item) return '';
    if (item.ts && Date.now() - item.ts > COVER_CACHE_TTL) return '';
    return item.dataUrl || '';
  }

  function setCachedCover(url, dataUrl) {
    if (!url || !dataUrl || dataUrl.length > 400000) return;
    const map = getCoverMap();
    map[url] = { dataUrl: dataUrl, ts: Date.now() };
    try {
      const packed = pruneCoverMap(map, COVER_CACHE_MAX_ITEMS, COVER_CACHE_MAX_CHARS);
      localStorage.setItem('kk_cover_cache', packed);
    } catch (e) {
      try {
        const packed = pruneCoverMap(map, Math.floor(COVER_CACHE_MAX_ITEMS / 2), Math.floor(COVER_CACHE_MAX_CHARS / 2));
        localStorage.setItem('kk_cover_cache', packed);
      } catch (_) {}
    }
  }

  function blobToDataUrl(blob) {
    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result || '')); };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  async function preloadCover(url) {
    if (!url || getCachedCover(url)) return getCachedCover(url);
    try {
      const response = await fetch(url, { cache: 'force-cache' });
      if (!response.ok) return '';
      const dataUrl = await blobToDataUrl(await response.blob());
      setCachedCover(url, dataUrl);
      return dataUrl;
    } catch (e) {
      return '';
    }
  }

  function hydrateBookCardCovers(root) {
    // v99: ТОЛЬКО кэш — если обложка уже в localStorage, подставляем мгновенно.
    // v133: некэшированную обложку <img> получает ПОСЛЕ load-а страницы (индикатор
    // загрузки браузера не крутится бесконечно); при ошибке onerror перебирает зеркала.
    const scope = root || document;
    scope.querySelectorAll('[data-cover-url]').forEach(function (img) {
      const url = img.getAttribute('data-cover-url');
      const cached = getCachedCover(url);
      if (cached) {
        if (img.getAttribute('src') !== cached) img.setAttribute('src', cached);
        return;
      }
      if (!url || img.dataset.coverQueued) return;
      img.dataset.coverQueued = '1';
      var assign = function () {
        var cur = img.getAttribute('src') || '';
        if (cur && cur.indexOf('data:image/gif') !== 0) return;
        var list = [];
        try { list = JSON.parse(img.getAttribute('data-covers') || '[]'); } catch (e) {}
        img.setAttribute('src', list[0] || url);
      };
      if (document.readyState === 'complete') setTimeout(assign, 0);
      else window.addEventListener('load', assign, { once: true });
    });
  }

  function init() {
    if (initialized) return;
    initialized = true;
    window.CacheManager._ws = null;
    window.CacheManager._wsConnected = false;
  }

  window.CacheManager = {
    KEYS: KEYS,
    _ws: null,
    _wsConnected: false,
    init: init,
    get: get,
    getStale: getStale,
    set: set,
    invalidateKey: invalidateKey,
    subscribe: subscribe,
    getCachedCover: getCachedCover,
    setCachedCover: setCachedCover,
    blobToDataUrl: blobToDataUrl,
    preloadCover: preloadCover,
    hydrateBookCardCovers: hydrateBookCardCovers
  };
})();