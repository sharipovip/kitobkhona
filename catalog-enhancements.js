/* Kitobkhona Stage 3 — Catalog Enhancements:
 * (13) Умные фильтры (класс, предмет, язык, формат, конкурс, офлайн, сортировка)
 * (14) Личные полки (Читаю / Хочу прочитать / Прочитано / Избранное)
 * (15) Пакетное скачивание офлайн в kitobkhona-pdf-cache-v1
 * (16) Похожие книги («Что почитать дальше»)
 * (17) Форма «Предложить книгу» + модерация в admin.html
 */
(function (root) {
  'use strict';

  var SHELVES_KEY = 'kk_shelves_v1';
  var SUGGESTIONS_KEY = 'kk_book_suggestions_v1';
  var PDF_CACHE_NAME = 'kitobkhona-pdf-cache-v1';

  var SHELF_TYPES = [
    { id: 'reading', label: 'Читаю сейчас', icon: '📖' },
    { id: 'want', label: 'Хочу прочитать', icon: '📌' },
    { id: 'done', label: 'Прочитано', icon: '✅' },
    { id: 'fav', label: 'Избранное', icon: '⭐' }
  ];

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]);
    });
  }

  function markFeature(id) {
    try {
      if (root.KKWhatsNew && typeof root.KKWhatsNew.markSeen === 'function') root.KKWhatsNew.markSeen(id);
    } catch (e) {}
  }

  function readJson(key, fallback) {
    try {
      var raw = root.localStorage && root.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }

  function writeJson(key, val) {
    try {
      if (root.localStorage) root.localStorage.setItem(key, JSON.stringify(val));
    } catch (e) {}
  }

  // ---------- Чистая логика фильтров (13) ----------
  function inferFormat(book) {
    var f = String((book && (book.format || book.file || book.url)) || '').split('?')[0].toLowerCase();
    if (/\.fb2\.zip$/.test(f)) return 'fb2';
    var m = f.match(/\.(pdf|epub|fb2|docx|doc|txt)$/);
    return m ? m[1] : 'pdf';
  }

  function inferClass(book) {
    if (book && book.class) return String(book.class);
    var text = [book && book.name, book && book.title, book && book.sub, book && book.category].filter(Boolean).join(' ');
    var m = text.match(/(?:синфи|класс|class|grade)\s*(\d{1,2})\b/i) || text.match(/\b(\d{1,2})[\s-]*(?:ум|кл|класс)/i);
    if (m) {
      var n = Number(m[1]);
      if (n >= 1 && n <= 11) return String(n);
    }
    return '';
  }

  function inferLang(book) {
    if (book && book.lang) return String(book.lang).toLowerCase();
    var text = [book && book.name, book && book.title, book && book.category].filter(Boolean).join(' ');
    if (/[ҳқҷғӯӣ]/i.test(text)) return 'tg';
    if (/\b(english|grammar|oxford|cambridge)\b/i.test(text)) return 'en';
    if (/(русск|учебник|литератур|математик|истори)/i.test(text) && !/[ҳқҷғӯӣ]/i.test(text)) return 'ru';
    return 'tg';
  }

  function inferContest(book) {
    var text = [book && book.name, book && book.title, book && book.category, book && book.sub, book && book.contest].filter(Boolean).join(' ').toLowerCase();
    if (text.indexOf('фурӯғ') >= 0 && text.indexOf('илм') < 0) return 'furug';
    if (text.indexOf('илм') >= 0 && text.indexOf('маърифат') >= 0) return 'ilm';
    if (text.indexOf('шоҳнома') >= 0) return 'shohnoma';
    if (text.indexOf('тоҷикистон') >= 0 && text.indexOf('ватан') >= 0) return 'vatan';
    return '';
  }

  function filterBooks(books, criteria, offlineSet) {
    var c = criteria || {};
    var out = (Array.isArray(books) ? books : []).filter(function (b) {
      if (c.grade && inferClass(b) !== String(c.grade)) return false;
      if (c.subject) {
        var hay = [b.category, b.sub, b.subject, b.name, b.title].filter(Boolean).join(' ').toLowerCase();
        if (hay.indexOf(String(c.subject).toLowerCase()) < 0) return false;
      }
      if (c.lang && inferLang(b) !== String(c.lang).toLowerCase()) return false;
      if (c.format && inferFormat(b) !== String(c.format).toLowerCase()) return false;
      if (c.contest && inferContest(b) !== String(c.contest).toLowerCase()) return false;
      if (c.offlineOnly && offlineSet && offlineSet.size) {
        var key = String(b.url || b.file || b.name || '').toLowerCase();
        var hit = false;
        offlineSet.forEach(function (u) { if (u.indexOf(key) >= 0 || (b.file && u.indexOf(String(b.file).toLowerCase()) >= 0)) hit = true; });
        if (!hit) return false;
      } else if (c.offlineOnly && (!offlineSet || !offlineSet.size)) {
        return false;
      }
      return true;
    });

    if (c.sort === 'title') {
      out.sort(function (a, b) { return String(a.name || a.title || '').localeCompare(String(b.name || b.title || ''), 'tg'); });
    } else if (c.sort === 'size') {
      out.sort(function (a, b) { return Number(a.size || 0) - Number(b.size || 0); });
    } else if (c.sort === 'format') {
      out.sort(function (a, b) { return inferFormat(a).localeCompare(inferFormat(b)); });
    }
    return out;
  }

  // ---------- Личные полки (14) ----------
  function getShelves() {
    var s = readJson(SHELVES_KEY, {});
    return (s && typeof s === 'object' && !Array.isArray(s)) ? s : {};
  }

  function addToShelf(shelfId, book) {
    markFeature('catalog-shelves');
    if (!book || !book.id && !book.name && !book.url) return null;
    var valid = SHELF_TYPES.some(function (t) { return t.id === shelfId; }) ? shelfId : 'want';
    var shelves = getShelves();
    if (!Array.isArray(shelves[valid])) shelves[valid] = [];
    var id = String(book.id || book.url || book.file || book.name);
    var entry = {
      id: id,
      name: String(book.name || book.title || 'Китоб'),
      author: String(book.author || ''),
      url: String(book.url || ''),
      cover: String(book.cover || ''),
      format: inferFormat(book),
      addedAt: new Date().toISOString()
    };
    // Убираем из других полок чтения (reading/want/done), кроме fav
    if (valid !== 'fav') {
      ['reading', 'want', 'done'].forEach(function (k) {
        if (Array.isArray(shelves[k])) shelves[k] = shelves[k].filter(function (x) { return x.id !== id; });
      });
    }
    shelves[valid] = [entry].concat(shelves[valid].filter(function (x) { return x.id !== id; }));
    writeJson(SHELVES_KEY, shelves);
    syncShelvesHook(shelves);
    return entry;
  }

  function removeFromShelf(shelfId, bookId) {
    var shelves = getShelves();
    if (Array.isArray(shelves[shelfId])) {
      shelves[shelfId] = shelves[shelfId].filter(function (x) { return x.id !== bookId; });
      writeJson(SHELVES_KEY, shelves);
      syncShelvesHook(shelves);
    }
  }

  async function syncShelvesHook(shelves) {
    try {
      var token = root.localStorage && root.localStorage.getItem('kk_token');
      var base = root.KITOB_CONFIG && root.KITOB_CONFIG.EDGE_API_BASE;
      if (!token || !base || !root.fetch) return { synced: false };
      var r = await root.fetch(base + '/api/shelves/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ shelves: shelves })
      });
      return { synced: r.ok };
    } catch (e) { return { synced: false }; }
  }

  // ---------- Похожие книги (16) ----------
  function tokenize(s) {
    return String(s || '')
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter(function (w) { return w.length >= 3; });
  }

  function findSimilarBooks(target, allBooks, limit) {
    if (!target || !Array.isArray(allBooks)) return [];
    var tId = String(target.id || target.url || target.file || target.name);
    var tAuthor = String(target.author || '').toLowerCase().trim();
    var tCat = String(target.category || '').toLowerCase();
    var tSub = String(target.sub || '').toLowerCase();
    var tClass = inferClass(target);
    var tWords = new Set(tokenize((target.name || target.title || '') + ' ' + (target.tags || '')));

    return allBooks
      .filter(function (b) { return String(b.id || b.url || b.file || b.name) !== tId; })
      .map(function (b) {
        var score = 0;
        if (tAuthor && String(b.author || '').toLowerCase().trim() === tAuthor) score += 5;
        if (tSub && String(b.sub || '').toLowerCase() === tSub) score += 4;
        if (tCat && String(b.category || '').toLowerCase() === tCat) score += 2;
        if (tClass && inferClass(b) === tClass) score += 3;
        tokenize(b.name || b.title || '').forEach(function (w) { if (tWords.has(w)) score += 1.5; });
        return { book: b, score: score };
      })
      .filter(function (x) { return x.score > 0; })
      .sort(function (a, b) { return b.score - a.score; })
      .slice(0, limit || 6)
      .map(function (x) { return x.book; });
  }

  // ---------- Пакетная загрузка офлайн (15) ----------
  var bundleAbort = null;
  async function downloadBundleToCache(books, onProgress) {
    markFeature('catalog-bundle');
    if (!root.caches || !root.fetch) return { ok: 0, skipped: 0, failed: (books || []).length, error: 'no-cache-api' };
    var cache = await root.caches.open(PDF_CACHE_NAME);
    var list = (books || []).filter(function (b) { return b && b.url; }).slice(0, 40);
    var ok = 0, skipped = 0, failed = 0;
    bundleAbort = new AbortController();

    for (var i = 0; i < list.length; i++) {
      if (bundleAbort.signal.aborted) break;
      var item = list[i];
      try {
        var existing = await cache.match(item.url);
        if (existing) { skipped++; if (onProgress) onProgress(i + 1, list.length, item, 'cached'); continue; }
        var resp = await root.fetch(item.url, { signal: bundleAbort.signal, mode: 'cors' });
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        await cache.put(item.url, resp.clone());
        ok++;
        if (onProgress) onProgress(i + 1, list.length, item, 'downloaded');
      } catch (e) {
        if (e && e.name === 'AbortError') break;
        failed++;
        if (onProgress) onProgress(i + 1, list.length, item, 'failed');
      }
    }
    var aborted = bundleAbort.signal.aborted;
    bundleAbort = null;
    return { ok: ok, skipped: skipped, failed: failed, total: list.length, aborted: aborted };
  }

  function cancelBundleDownload() {
    if (bundleAbort) bundleAbort.abort();
  }

  // ---------- Предложить книгу (17) ----------
  function getSuggestions() {
    var list = readJson(SUGGESTIONS_KEY, []);
    return Array.isArray(list) ? list : [];
  }

  function addSuggestion(payload) {
    markFeature('catalog-suggest');
    var title = String(payload && payload.title || '').trim();
    if (!title) return null;
    var entry = {
      id: 'sug_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      title: title.slice(0, 200),
      author: String(payload.author || '').trim().slice(0, 120),
      category: String(payload.category || '').trim().slice(0, 80),
      format: String(payload.format || 'pdf').trim().toLowerCase(),
      note: String(payload.note || '').trim().slice(0, 500),
      status: 'pending',
      createdAt: new Date().toISOString()
    };
    var list = getSuggestions();
    list.unshift(entry);
    writeJson(SUGGESTIONS_KEY, list);
    try {
      var base = root.KITOB_CONFIG && root.KITOB_CONFIG.EDGE_API_BASE;
      if (base && root.fetch) {
        root.fetch(base + '/api/suggestions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(entry)
        }).catch(function () {});
      }
    } catch (e) {}
    return entry;
  }

  function moderateSuggestion(id, status) {
    var allowed = ['pending', 'approved', 'rejected'];
    if (allowed.indexOf(status) < 0) return false;
    var list = getSuggestions();
    var found = false;
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) { list[i].status = status; found = true; break; }
    }
    if (found) writeJson(SUGGESTIONS_KEY, list);
    return found;
  }

  function deleteSuggestion(id) {
    writeJson(SUGGESTIONS_KEY, getSuggestions().filter(function (x) { return x.id !== id; }));
  }

  // ---------- UI: kitobho.html ----------
  function collectCatalogBooks() {
    var grid = document.getElementById('booksGrid');
    if (!grid) return [];
    var cards = grid.querySelectorAll('[data-bookid], .book-card, .book-item');
    var list = [];
    cards.forEach(function (card) {
      var titleEl = card.querySelector('.book-title, .title, h3, h4');
      var authorEl = card.querySelector('.book-author, .author');
      var title = (titleEl && titleEl.textContent || card.getAttribute('data-name') || '').trim();
      var id = card.getAttribute('data-bookid') || title;
      var url = card.getAttribute('data-url') || '';
      var fmt = (card.querySelector('.size-badge') && card.querySelector('.size-badge').textContent || 'pdf').trim().toLowerCase();
      if (title) list.push({ id: id, name: title, author: (authorEl && authorEl.textContent || '').trim(), url: url, format: fmt, el: card });
    });
    return list;
  }

  function openModal(title, bodyHtml) {
    var modal = document.getElementById('kkCatModal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'kkCatModal';
      modal.className = 'kk-cat-modal';
      modal.innerHTML = '<div class="kk-cat-sheet"><div class="kk-cat-sheet-head"><h3 id="kkCatModalTitle"></h3><button type="button" class="kk-cat-close" id="kkCatModalClose">✕</button></div><div id="kkCatModalBody"></div></div>';
      document.body.appendChild(modal);
      modal.addEventListener('click', function (e) { if (e.target === modal) modal.classList.remove('open'); });
      modal.querySelector('#kkCatModalClose').addEventListener('click', function () { modal.classList.remove('open'); });
    }
    modal.querySelector('#kkCatModalTitle').textContent = title;
    modal.querySelector('#kkCatModalBody').innerHTML = bodyHtml;
    modal.classList.add('open');
    return modal;
  }

  function mountCatalogUI() {
    var grid = document.getElementById('booksGrid');
    if (!grid || document.getElementById('kkCatalogBar')) return;

    var bar = document.createElement('div');
    bar.id = 'kkCatalogBar';
    bar.className = 'kk-cat-bar';
    bar.innerHTML =
      '<button type="button" class="kk-cat-chip" id="kkToggleFilters" data-whats-new="catalog-filters">⚡ Фильтры</button>' +
      '<button type="button" class="kk-cat-chip" id="kkOpenShelves" data-whats-new="catalog-shelves">📚 Мои полки</button>' +
      '<button type="button" class="kk-cat-chip" id="kkOpenBundle" data-whats-new="catalog-bundle">📥 Скачать раздел</button>' +
      '<button type="button" class="kk-cat-chip" id="kkOpenSimilar" data-whats-new="catalog-similar">✨ Похожие книги</button>' +
      '<button type="button" class="kk-cat-chip gold" id="kkOpenSuggest" data-whats-new="catalog-suggest">＋ Предложить книгу</button>' +
      '<div class="kk-cat-filters" id="kkFiltersDrawer">' +
        '<select class="kk-cat-select" id="kkFGrade"><option value="">Все классы</option>' + [1,2,3,4,5,6,7,8,9,10,11].map(function (n) { return '<option value="' + n + '">Класс ' + n + '</option>'; }).join('') + '</select>' +
        '<select class="kk-cat-select" id="kkFLang"><option value="">Все языки</option><option value="tg">Тоҷикӣ</option><option value="ru">Русский</option><option value="en">English</option></select>' +
        '<select class="kk-cat-select" id="kkFFormat"><option value="">Все форматы</option><option value="pdf">PDF</option><option value="epub">EPUB</option><option value="fb2">FB2</option><option value="docx">DOCX</option><option value="txt">TXT</option></select>' +
        '<select class="kk-cat-select" id="kkFContest"><option value="">Все конкурсы</option><option value="furug">Фурӯғи субҳи доноӣ</option><option value="ilm">Илм — фурӯғи маърифат</option><option value="shohnoma">Шоҳномахонӣ</option><option value="vatan">Ватани азизи ман</option></select>' +
        '<select class="kk-cat-select" id="kkFSort"><option value="">Сортировка</option><option value="title">По названию (А–Я)</option><option value="format">По формату</option></select>' +
        '<label class="kk-cat-check"><input type="checkbox" id="kkFOffline"> Только офлайн</label>' +
        '<button type="button" class="kk-cat-chip" id="kkFReset">Сбросить</button>' +
      '</div>';
    grid.parentNode.insertBefore(bar, grid);

    var drawer = bar.querySelector('#kkFiltersDrawer');
    bar.querySelector('#kkToggleFilters').addEventListener('click', function () {
      markFeature('catalog-filters');
      drawer.classList.toggle('open');
    });

    async function applyDomFilters() {
      var criteria = {
        grade: bar.querySelector('#kkFGrade').value,
        lang: bar.querySelector('#kkFLang').value,
        format: bar.querySelector('#kkFFormat').value,
        contest: bar.querySelector('#kkFContest').value,
        sort: bar.querySelector('#kkFSort').value,
        offlineOnly: bar.querySelector('#kkFOffline').checked
      };
      var offlineSet = new Set();
      if (criteria.offlineOnly && root.caches) {
        try {
          var c = await root.caches.open(PDF_CACHE_NAME);
          (await c.keys()).forEach(function (k) { offlineSet.add(decodeURIComponent(k.url || '').toLowerCase()); });
        } catch (e) {}
      }
      var items = collectCatalogBooks();
      var allowed = new Set(filterBooks(items, criteria, offlineSet).map(function (b) { return b.el; }));
      items.forEach(function (b) { b.el.style.display = allowed.has(b.el) ? '' : 'none'; });
    }
    ['#kkFGrade', '#kkFLang', '#kkFFormat', '#kkFContest', '#kkFSort', '#kkFOffline'].forEach(function (sel) {
      bar.querySelector(sel).addEventListener('change', applyDomFilters);
    });
    bar.querySelector('#kkFReset').addEventListener('click', function () {
      ['#kkFGrade', '#kkFLang', '#kkFFormat', '#kkFContest', '#kkFSort'].forEach(function (s) { bar.querySelector(s).value = ''; });
      bar.querySelector('#kkFOffline').checked = false;
      applyDomFilters();
    });

    // Мои полки
    bar.querySelector('#kkOpenShelves').addEventListener('click', function () {
      markFeature('catalog-shelves');
      var shelves = getShelves();
      var html = SHELF_TYPES.map(function (t) {
        var items = Array.isArray(shelves[t.id]) ? shelves[t.id] : [];
        return '<div style="margin-bottom:10px"><div style="font-weight:700;color:#E8C96D;margin-bottom:4px">' + t.icon + ' ' + t.label + ' (' + items.length + ')</div>' +
          (items.length ? items.map(function (b) {
            return '<div class="kk-shelf-row"><div><div class="kk-shelf-title">' + esc(b.name) + '</div><div class="kk-shelf-sub">' + esc(b.format.toUpperCase()) + '</div></div>' +
              '<button type="button" class="kk-mini-act" data-rm-shelf="' + t.id + '" data-rm-id="' + esc(b.id) + '">Убрать</button></div>';
          }).join('') : '<div class="kk-shelf-sub">Пока пусто. Нажмите «＋ Полка» на карточке книги.</div>') +
        '</div>';
      }).join('');
      var modal = openModal('📚 Мои книжные полки', html);
      modal.querySelectorAll('[data-rm-shelf]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          removeFromShelf(btn.getAttribute('data-rm-shelf'), btn.getAttribute('data-rm-id'));
          bar.querySelector('#kkOpenShelves').click();
        });
      });
    });

    // Пакетная загрузка офлайн
    bar.querySelector('#kkOpenBundle').addEventListener('click', function () {
      var visible = collectCatalogBooks().filter(function (b) { return b.el.style.display !== 'none' && b.url; });
      var html =
        '<div class="kk-shelf-sub">Книги текущего раздела будут сохранены в кэш <b>' + PDF_CACHE_NAME + '</b> для чтения без интернета (до 40 файлов за раз).</div>' +
        '<div style="font-size:13px">Доступно для загрузки: <b>' + visible.length + '</b></div>' +
        '<div class="kk-progress-track"><i id="kkBundleBar"></i></div>' +
        '<div id="kkBundleStatus" class="kk-shelf-sub">Ожидание запуска...</div>' +
        '<div class="kk-cat-actions-row">' +
          '<button type="button" class="kk-cat-chip gold" id="kkStartBundle">📥 Скачать всё</button>' +
          '<button type="button" class="kk-cat-chip" id="kkCancelBundle">⏹ Отменить</button>' +
        '</div>';
      var modal = openModal('📥 Скачать раздел офлайн', html);
      modal.querySelector('#kkStartBundle').addEventListener('click', async function () {
        if (!visible.length) { modal.querySelector('#kkBundleStatus').textContent = 'Откройте конкретный раздел/категорию со списком книг.'; return; }
        var res = await downloadBundleToCache(visible, function (done, total, item, st) {
          modal.querySelector('#kkBundleBar').style.width = Math.round((done / total) * 100) + '%';
          modal.querySelector('#kkBundleStatus').textContent = done + ' / ' + total + ' · ' + item.name + ' (' + st + ')';
        });
        modal.querySelector('#kkBundleStatus').textContent = 'Готово: скачано ' + res.ok + ', уже было ' + res.skipped + ', ошибок ' + res.failed + (res.aborted ? ' (отменено)' : '');
      });
      modal.querySelector('#kkCancelBundle').addEventListener('click', cancelBundleDownload);
    });

    // Похожие книги
    bar.querySelector('#kkOpenSimilar').addEventListener('click', function () {
      markFeature('catalog-similar');
      var all = collectCatalogBooks();
      var seed = all[0];
      if (!seed) { openModal('✨ Похожие книги', '<div class="kk-shelf-sub">Сначала откройте категорию с книгами.</div>'); return; }
      var recs = findSimilarBooks(seed, all, 8);
      var html = '<div class="kk-shelf-sub">Подборка на основе «' + esc(seed.name) + '»:</div>' +
        (recs.length ? recs.map(function (b) {
          return '<div class="kk-shelf-row"><div><div class="kk-shelf-title">' + esc(b.name) + '</div><div class="kk-shelf-sub">' + esc(b.author || b.format.toUpperCase()) + '</div></div></div>';
        }).join('') : '<div class="kk-shelf-sub">Попробуйте открыть более широкий раздел.</div>');
      openModal('✨ Что почитать дальше', html);
    });

    // Предложить книгу
    bar.querySelector('#kkOpenSuggest').addEventListener('click', function () {
      var html =
        '<label class="kk-form-field">Название книги *<input id="kkSugTitle" placeholder="Масалан: Тоҷикон"></label>' +
        '<label class="kk-form-field">Автор<input id="kkSugAuthor" placeholder="Бобоҷон Ғафуров"></label>' +
        '<label class="kk-form-field">Раздел / класс<input id="kkSugCat" placeholder="Таърих / синфи 10"></label>' +
        '<label class="kk-form-field">Формат<select id="kkSugFmt"><option value="pdf">PDF</option><option value="epub">EPUB</option><option value="fb2">FB2</option><option value="docx">DOCX</option></select></label>' +
        '<label class="kk-form-field">Ссылка или комментарий<textarea id="kkSugNote" rows="2" placeholder="Где найти или почему стоит добавить..."></textarea></label>' +
        '<button type="button" class="kk-cat-chip gold" id="kkSugSubmit">Отправить предложение</button>' +
        '<div id="kkSugMsg" class="kk-shelf-sub"></div>';
      var modal = openModal('＋ Предложить книгу в библиотеку', html);
      modal.querySelector('#kkSugSubmit').addEventListener('click', function () {
        var added = addSuggestion({
          title: modal.querySelector('#kkSugTitle').value,
          author: modal.querySelector('#kkSugAuthor').value,
          category: modal.querySelector('#kkSugCat').value,
          format: modal.querySelector('#kkSugFmt').value,
          note: modal.querySelector('#kkSugNote').value
        });
        modal.querySelector('#kkSugMsg').textContent = added ? 'Спасибо! Заявка сохранена и передана на модерацию.' : 'Укажите название книги.';
      });
    });

    if (root.KKWhatsNew && root.KKWhatsNew.apply) root.KKWhatsNew.apply(bar);
  }

  // ---------- UI: profile.html (личные полки) ----------
  function mountProfileShelves() {
    var target = document.getElementById('panelBooks') || document.getElementById('readingStats');
    if (!target || document.getElementById('kkProfileShelves')) return;
    var box = document.createElement('section');
    box.id = 'kkProfileShelves';
    box.className = 'kk-profile-shelves';
    var shelves = getShelves();
    box.innerHTML = '<h3 data-whats-new="catalog-shelves">📚 Мои полки</h3>' +
      SHELF_TYPES.map(function (t) {
        var items = Array.isArray(shelves[t.id]) ? shelves[t.id] : [];
        return '<div class="kk-shelf-row" style="margin-bottom:6px"><div><div class="kk-shelf-title">' + t.icon + ' ' + t.label + '</div>' +
          '<div class="kk-shelf-sub">' + (items.length ? items.slice(0, 3).map(function (x) { return esc(x.name); }).join(' · ') : 'Пусто') + '</div></div>' +
          '<b>' + items.length + '</b></div>';
      }).join('');
    target.parentNode.insertBefore(box, target);
    if (root.KKWhatsNew && root.KKWhatsNew.apply) root.KKWhatsNew.apply(box);
  }

  // ---------- UI: admin.html (модерация предложений) ----------
  function mountAdminSuggestions() {
    if (!document.getElementById('dbTables') || document.getElementById('kkAdminSuggestions')) return;
    var box = document.createElement('section');
    box.id = 'kkAdminSuggestions';
    box.className = 'kk-admin-sug-card';
    function render() {
      var list = getSuggestions();
      box.innerHTML = '<h3 style="margin:0 0 8px;color:#E8C96D">📥 Предложения книг от читателей (' + list.length + ')</h3>' +
        (list.length ? list.map(function (s) {
          return '<div class="kk-sug-row"><div><b>' + esc(s.title) + '</b> ' + (s.author ? '— ' + esc(s.author) : '') +
            ' <span class="kk-status-pill ' + esc(s.status) + '">' + esc(s.status) + '</span>' +
            '<div style="font-size:11px;opacity:.75">' + esc(s.category || '—') + ' · ' + esc(s.format.toUpperCase()) + (s.note ? ' · ' + esc(s.note) : '') + '</div></div>' +
            '<div style="display:flex;gap:5px">' +
              '<button type="button" class="kk-mini-act" data-sug-act="approved" data-id="' + esc(s.id) + '">✓ Одобрить</button>' +
              '<button type="button" class="kk-mini-act" data-sug-act="rejected" data-id="' + esc(s.id) + '">✕ Отклонить</button>' +
              '<button type="button" class="kk-mini-act" data-sug-act="delete" data-id="' + esc(s.id) + '">🗑</button>' +
            '</div></div>';
        }).join('') : '<div style="font-size:12px;opacity:.75">Новых заявок пока нет.</div>');
      box.querySelectorAll('[data-sug-act]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var act = btn.getAttribute('data-sug-act');
          var id = btn.getAttribute('data-id');
          if (act === 'delete') deleteSuggestion(id);
          else moderateSuggestion(id, act);
          render();
        });
      });
    }
    render();
    var host = document.querySelector('main') || document.body;
    host.appendChild(box);
  }

  function init() {
    if (typeof document === 'undefined') return;
    mountCatalogUI();
    mountProfileShelves();
    mountAdminSuggestions();
  }

  var api = {
    SHELF_TYPES: SHELF_TYPES,
    PDF_CACHE_NAME: PDF_CACHE_NAME,
    inferFormat: inferFormat,
    inferClass: inferClass,
    inferLang: inferLang,
    inferContest: inferContest,
    filterBooks: filterBooks,
    getShelves: getShelves,
    addToShelf: addToShelf,
    removeFromShelf: removeFromShelf,
    findSimilarBooks: findSimilarBooks,
    downloadBundleToCache: downloadBundleToCache,
    cancelBundleDownload: cancelBundleDownload,
    getSuggestions: getSuggestions,
    addSuggestion: addSuggestion,
    moderateSuggestion: moderateSuggestion,
    deleteSuggestion: deleteSuggestion,
    init: init
  };

  root.KKCatalogEnh = api;
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
    else init();
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
