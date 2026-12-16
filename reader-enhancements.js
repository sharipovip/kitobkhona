/* Kitobkhona Stage 2 Enhancements:
 * (7) 4-цветные выделения и закладки (локально + sync hook для авторизованных)
 * (8) Улучшенный поиск (все совпадения на странице PDF + подсветка + Enter/Shift+Enter + Stop; FB2/TXT/DOCX/EPUB)
 * (9) Комфорт глаз: светлая Сепия, Высокий контраст, шрифт, межстрочный интервал
 * (11) Словарь «Маъно» при выделении + «Спросить у Алии»
 * (12) Оглавление EPUB + санитайзер FB2 <binary> + .fb2.zip
 */
(function (root) {
  'use strict';

  var MARKS_KEY = 'kk_reader_marks_v1';
  var EYE_KEY = 'kk_reader_eye_v1';
  var HIGHLIGHT_COLORS = ['yellow', 'green', 'blue', 'pink'];
  var SAFE_IMAGE_MIMES = /^image\/(jpeg|jpg|png|gif|webp)$/i;

  // Локальный словарь классической и частой таджикско-персидской лексики (без интернета)
  var GLOSSARY = {
    'адаб': 'Воспитанность, культура речи и поведения; литература.',
    'андеша': 'Мысль, раздумье, суждение.',
    'ақл': 'Разум, рассудок, интеллект.',
    'афсона': 'Сказка, легенда, предание.',
    'байт': 'Двустишие — минимальная строфа классической поэзии.',
    'балоғат': 'Красноречие, зрелость стиля и мысли.',
    'баҳодур': 'Богатырь, храбрец, герой.',
    'бедорӣ': 'Бодрствование, пробуждение духа и сознания.',
    'биниш': 'Видение, проницательность, взгляд на мир.',
    'вафо': 'Верность, преданность слову и дружбе.',
    'ватан': 'Родина, отчизна.',
    'виҷдон': 'Совесть, внутренний нравственный закон.',
    'гавҳар': 'Драгоценный камень, жемчужина; суть вещи.',
    'ганҷ': 'Сокровище, клад.',
    'гулшан': 'Цветник, сад роз.',
    'дониш': 'Знание, учёность, просвещение.',
    'доно': 'Мудрый, знающий человек.',
    'достон': 'Поэма, сказание, повествование.',
    'дӯст': 'Друг, товарищ; в поэзии также возлюбленный.',
    'ёдгорӣ': 'Памятник, память, наследие.',
    'замон': 'Время, эпоха.',
    'зиндагӣ': 'Жизнь, бытие.',
    'илм': 'Наука, знание.',
    'инсон': 'Человек, личность.',
    'ирода': 'Воля, твёрдость намерения.',
    'ифтихор': 'Гордость, чувство достоинства.',
    'камол': 'Совершенство, зрелость.',
    'китоб': 'Книга.',
    'маъно': 'Смысл, значение, суть.',
    'маърифат': 'Просвещение, познание, глубокая культура.',
    'меҳнат': 'Труд, усердная работа.',
    'меҳр': 'Любовь, теплота, солнце, милосердие.',
    'муҳаббат': 'Любовь, глубокая привязанность.',
    'муаллим': 'Учитель, наставник.',
    'насиҳат': 'Наставление, добрый совет.',
    'нур': 'Свет, сияние.',
    'ободонӣ': 'Благоустройство, процветание.',
    'одам': 'Человек.',
    'озодӣ': 'Свобода, независимость.',
    'олам': 'Мир, вселенная.',
    'панд': 'Мудрый совет, поучение.',
    'пешрафт': 'Прогресс, движение вперёд.',
    'ранҷ': 'Трудность, тягота, боль.',
    'раҳмат': 'Благодарность; милость, сострадание.',
    'ростӣ': 'Правда, истина, честность.',
    'рӯзгор': 'Эпоха, жизнь, судьба, время.',
    'сабр': 'Терпение, стойкость духа.',
    'саодат': 'Счастье, благополучие.',
    'сипос': 'Благодарность, признательность.',
    'сухан': 'Слово, речь, поэтическое высказывание.',
    'табиат': 'Природа, естество.',
    'таърих': 'История, летопись.',
    'тафаккур': 'Мышление, размышление.',
    'тоҷ': 'Корона, венец.',
    'умед': 'Надежда.',
    'фазл': 'Достоинство, учёность, добродетель.',
    'фарҳанг': 'Культура, просвещение, словарь.',
    'хирад': 'Мудрость, разум.',
    'хуршед': 'Солнце.',
    'чароғ': 'Светильник, лампа, луч знания.',
    'ҷавҳар': 'Сущность, драгоценная природа.',
    'ҷаҳон': 'Мир, свет.',
    'ҷавонмардӣ': 'Благородство, великодушие, рыцарство.',
    'шеър': 'Стихотворение, поэзия.',
    'шоир': 'Поэт.',
    'шукӯҳ': 'Величие, великолепие.',
    'ғазал': 'Газель — лирический жанр классической поэзии.',
    'ғайрат': 'Усердие, смелость, энергия.',
    'ҳақиқат': 'Истина, правда.',
    'ҳаёт': 'Жизнь.',
    'ҳикмат': 'Мудрость, афоризм, философия.',
    'ҳиммат': 'Великодушие, высокий дух, стремление.',
    'ҳунар': 'Мастерство, искусство, ремесло.',
    'ӯҳдадорӣ': 'Обязательство, ответственность.'
  };

  function getApi() {
    return root.__kkReaderApi || {};
  }

  function currentBookId() {
    var api = getApi();
    if (typeof api.getBookId === 'function') return String(api.getBookId() || 'default');
    return String(root.location && root.location.search || 'default');
  }

  function markFeature(id) {
    try {
      if (root.KKWhatsNew && typeof root.KKWhatsNew.markSeen === 'function') {
        root.KKWhatsNew.markSeen(id);
      }
    } catch (e) {}
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]);
    });
  }

  function notify(msg) {
    if (typeof root.toast === 'function') root.toast(msg);
  }

  // ---------- (12) FB2 sanitize content-type & base64 ----------
  function sanitizeFb2BinarySrc(contentType, rawBase64) {
    var ct = String(contentType || 'image/jpeg').trim().toLowerCase().split(';')[0];
    if (!SAFE_IMAGE_MIMES.test(ct)) return '';
    if (ct === 'image/jpg') ct = 'image/jpeg';
    var cleanB64 = String(rawBase64 || '').replace(/[^A-Za-z0-9+/=]/g, '');
    if (!cleanB64) return '';
    return 'data:' + ct + ';base64,' + cleanB64;
  }

  // ---------- (11) Поиск значения слова ----------
  function normalizeWord(w) {
    return String(w || '')
      .trim()
      .toLowerCase()
      .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  }

  function lookupWord(raw) {
    var w = normalizeWord(raw);
    if (!w) return null;
    if (Object.prototype.hasOwnProperty.call(GLOSSARY, w)) {
      return { word: w, definition: GLOSSARY[w], source: 'local' };
    }
    // Простые суффиксы множественного числа и притяжательности
    var suffixes = ['ҳо', 'он', 'и', 'ро', 'аш', 'ам', 'ат'];
    for (var i = 0; i < suffixes.length; i++) {
      var sf = suffixes[i];
      if (w.length > sf.length + 2 && w.endsWith(sf)) {
        var stem = w.slice(0, -sf.length);
        if (Object.prototype.hasOwnProperty.call(GLOSSARY, stem)) {
          return { word: w, root: stem, definition: GLOSSARY[stem], source: 'local-stem' };
        }
      }
    }
    return {
      word: w,
      definition: 'Слово пока не найдено в кратком встроенном словаре. Нажмите «Спросить у Алии», чтобы получить точное толкование и пример.',
      source: 'missing'
    };
  }

  // ---------- (8) Поиск всех совпадений в тексте ----------
  function findAllMatchesInText(text, query) {
    var src = String(text || '');
    var q = String(query || '').trim();
    if (!src || !q) return [];
    var loSrc = src.toLowerCase();
    var loQ = q.toLowerCase();
    var hits = [];
    var pos = 0;
    while (pos <= loSrc.length - loQ.length) {
      var idx = loSrc.indexOf(loQ, pos);
      if (idx === -1) break;
      var snipStart = Math.max(0, idx - 32);
      var snipEnd = Math.min(src.length, idx + q.length + 48);
      var snippet = (snipStart > 0 ? '…' : '') + src.slice(snipStart, snipEnd) + (snipEnd < src.length ? '…' : '');
      hits.push({ start: idx, end: idx + q.length, match: src.slice(idx, idx + q.length), snippet: snippet });
      pos = idx + Math.max(1, loQ.length);
      if (hits.length >= 250) break;
    }
    return hits;
  }

  var searchState = { hits: [], index: -1, seq: 0, query: '', aborted: false };

  function stopSearch() {
    searchState.aborted = true;
    searchState.seq++;
    var btn = document.getElementById('kkFindStopBtn');
    if (btn) btn.classList.remove('show');
    var cnt = document.getElementById('findCount');
    if (cnt) cnt.textContent = searchState.hits.length ? (Math.max(searchState.index + 1, 1) + ' / ' + searchState.hits.length + ' (ост.)') : 'Остановлено';
  }

  function clearPdfFindOverlay() {
    document.querySelectorAll('.kk-pdf-find-layer').forEach(function (el) { el.remove(); });
  }

  function clearDomMarks() {
    var wrap = root.__kkScrollWrap || document.querySelector('.book-scroll');
    if (!wrap) return;
    wrap.querySelectorAll('mark.kk-find-mark').forEach(function (m) {
      var parent = m.parentNode;
      if (parent) {
        parent.replaceChild(document.createTextNode(m.textContent), m);
        parent.normalize();
      }
    });
  }

  function highlightDomText(query) {
    clearDomMarks();
    var wrap = root.__kkScrollWrap || document.querySelector('.book-scroll');
    if (!wrap || !query) return [];
    var loQ = query.toLowerCase();
    var walker = document.createTreeWalker(wrap, NodeFilter.SHOW_TEXT, null);
    var nodes = [];
    var n;
    while ((n = walker.nextNode())) {
      if (n.nodeValue && n.nodeValue.toLowerCase().indexOf(loQ) >= 0) nodes.push(n);
    }
    var marks = [];
    nodes.forEach(function (tn) {
      var val = tn.nodeValue;
      var lo = val.toLowerCase();
      var frag = document.createDocumentFragment();
      var pos = 0;
      while (pos < val.length) {
        var idx = lo.indexOf(loQ, pos);
        if (idx === -1) { frag.appendChild(document.createTextNode(val.slice(pos))); break; }
        if (idx > pos) frag.appendChild(document.createTextNode(val.slice(pos, idx)));
        var mk = document.createElement('mark');
        mk.className = 'kk-find-mark';
        mk.textContent = val.slice(idx, idx + query.length);
        frag.appendChild(mk);
        marks.push(mk);
        pos = idx + query.length;
        if (marks.length >= 200) {
          frag.appendChild(document.createTextNode(val.slice(pos)));
          break;
        }
      }
      if (tn.parentNode) tn.parentNode.replaceChild(frag, tn);
    });
    return marks;
  }

  async function renderPdfHighlightsForPage(pageNum, query, activeOccOnPage) {
    clearPdfFindOverlay();
    var api = getApi();
    var pdf = typeof api.getPdf === 'function' ? api.getPdf() : null;
    if (!pdf || !query) return;
    var slot = document.getElementById('currentSlot');
    var canvas = slot && slot.querySelector('canvas');
    if (!slot || !canvas) return;
    try {
      var pg = await pdf.getPage(pageNum);
      var tc = await pg.getTextContent();
      var vp = pg.getViewport({ scale: 1 });
      var cRect = canvas.getBoundingClientRect();
      var sRect = slot.getBoundingClientRect();
      var scaleX = cRect.width / Math.max(1, vp.width);
      var scaleY = cRect.height / Math.max(1, vp.height);
      var offsetX = cRect.left - sRect.left;
      var offsetY = cRect.top - sRect.top;

      var layer = document.createElement('div');
      layer.className = 'kk-pdf-find-layer';
      var loQ = query.toLowerCase();
      var occ = 0;

      tc.items.forEach(function (it) {
        if (!it.str) return;
        var loS = it.str.toLowerCase();
        var p = 0;
        while (p <= loS.length - loQ.length) {
          var idx = loS.indexOf(loQ, p);
          if (idx === -1) break;
          var tr = it.transform || [1, 0, 0, 1, 0, 0];
          var itemX = tr[4];
          var itemY = vp.height - tr[5];
          var itemW = Math.max(12, it.width || (it.str.length * 6));
          var itemH = Math.max(10, Math.abs(it.height || tr[3] || 12));
          var ratioStart = idx / Math.max(1, it.str.length);
          var ratioLen = loQ.length / Math.max(1, it.str.length);
          var box = document.createElement('div');
          box.className = 'kk-pdf-find-box' + (occ === activeOccOnPage ? ' active' : '');
          box.style.left = (offsetX + (itemX + itemW * ratioStart) * scaleX) + 'px';
          box.style.top = (offsetY + (itemY - itemH) * scaleY) + 'px';
          box.style.width = Math.max(8, itemW * ratioLen * scaleX) + 'px';
          box.style.height = Math.max(10, itemH * 1.15 * scaleY) + 'px';
          layer.appendChild(box);
          occ++;
          p = idx + Math.max(1, loQ.length);
        }
      });
      if (layer.children.length) slot.appendChild(layer);
    } catch (e) {}
  }

  function renderSearchList() {
    var cnt = document.getElementById('findCount');
    var res = document.getElementById('findResult');
    if (cnt) cnt.textContent = searchState.hits.length ? ((Math.max(searchState.index + 1, 1)) + ' / ' + searchState.hits.length) : '0 / 0';
    if (!res) return;
    if (!searchState.hits.length) {
      res.innerHTML = '<div class="find-item"><div class="find-page">Ёфт нашуд</div><div class="find-snippet">Калимаи дигар нависед</div></div>';
      return;
    }
    res.innerHTML = searchState.hits.map(function (h, i) {
      var label = h.mode === 'pdf' ? ('Саҳифаи ' + h.page + (h.totalOnPage > 1 ? ' · #' + (h.occOnPage + 1) : '')) : ('Ҷойи #' + (i + 1));
      return '<div class="find-item ' + (i === searchState.index ? 'on' : '') + '" data-hit="' + i + '">' +
        '<div class="find-page">' + esc(label) + '</div>' +
        '<div class="find-snippet">' + esc(h.snippet) + '</div></div>';
    }).join('');
    res.querySelectorAll('[data-hit]').forEach(function (el) {
      el.addEventListener('click', function () { goToHit(Number(el.getAttribute('data-hit'))); });
    });
  }

  function goToHit(i) {
    if (!searchState.hits.length) return;
    searchState.index = (i + searchState.hits.length) % searchState.hits.length;
    var h = searchState.hits[searchState.index];
    if (h.mode === 'pdf') {
      var api = getApi();
      if (typeof api.renderPage === 'function') api.renderPage(h.page);
      setTimeout(function () { renderPdfHighlightsForPage(h.page, searchState.query, h.occOnPage || 0); }, 260);
    } else if (h.mode === 'dom' && h.el) {
      document.querySelectorAll('mark.kk-find-mark.active').forEach(function (m) { m.classList.remove('active'); });
      h.el.classList.add('active');
      h.el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else if (h.mode === 'epub' && h.cfi && root.__kkEpubRendition) {
      try { root.__kkEpubRendition.display(h.cfi); } catch (e) {}
    }
    renderSearchList();
  }

  async function runEnhancedFind() {
    markFeature('reader-search');
    var input = document.getElementById('findInput');
    var q = input ? input.value.trim() : '';
    var seq = ++searchState.seq;
    searchState.aborted = false;
    searchState.query = q;
    searchState.hits = [];
    searchState.index = -1;
    clearPdfFindOverlay();
    clearDomMarks();
    var stopBtn = document.getElementById('kkFindStopBtn');

    if (!q) { renderSearchList(); return; }

    var api = getApi();
    var pdf = typeof api.getPdf === 'function' ? api.getPdf() : null;
    var totalPages = typeof api.getPages === 'function' ? Number(api.getPages() || 0) : 0;

    // 1. PDF — ВСЕ совпадения на каждой странице
    if (pdf && totalPages > 0) {
      if (stopBtn) stopBtn.classList.add('show');
      var cnt = document.getElementById('findCount');
      if (cnt) cnt.textContent = 'Ҷустуҷӯ...';
      var hits = [];
      for (var p = 1; p <= totalPages; p++) {
        if (seq !== searchState.seq || searchState.aborted) break;
        try {
          var pg = await pdf.getPage(p);
          var tc = await pg.getTextContent();
          var text = tc.items.map(function (x) { return x.str; }).join(' ');
          var pageHits = findAllMatchesInText(text, q);
          pageHits.forEach(function (ph, idx) {
            hits.push({ mode: 'pdf', page: p, occOnPage: idx, totalOnPage: pageHits.length, snippet: ph.snippet });
          });
          if (hits.length > 0 && cnt) cnt.textContent = 'Ёфт шуд: ' + hits.length + ' (с. ' + p + '/' + totalPages + ')';
        } catch (e) {}
        if (p % 6 === 0) await new Promise(function (r) { setTimeout(r, 1); });
      }
      if (stopBtn) stopBtn.classList.remove('show');
      if (seq !== searchState.seq) return;
      searchState.hits = hits;
      renderSearchList();
      if (hits.length) goToHit(0);
      return;
    }

    // 2. FB2 / TXT / DOCX
    if (root.__kkTextMode === 'scroll') {
      var marks = highlightDomText(q);
      searchState.hits = marks.map(function (mk) {
        var parentTxt = (mk.parentNode && mk.parentNode.textContent) || q;
        return { mode: 'dom', el: mk, snippet: parentTxt.slice(0, 120) };
      });
      renderSearchList();
      if (searchState.hits.length) goToHit(0);
      return;
    }

    // 3. EPUB (поиск по текущему iframe + по spine)
    if (root.__kkTextMode === 'epub' && root.__kkEpubRendition) {
      var ifr = document.querySelector('.epub-host iframe');
      var hitsEpub = [];
      if (ifr && ifr.contentDocument && ifr.contentDocument.body) {
        var rawTxt = ifr.contentDocument.body.innerText || '';
        findAllMatchesInText(rawTxt, q).forEach(function (m) {
          hitsEpub.push({ mode: 'epub-cur', snippet: m.snippet });
        });
      }
      var book = root.__kkEpubBook;
      if (book && book.spine && typeof book.spine.spineItems === 'object') {
        if (stopBtn) stopBtn.classList.add('show');
        var items = book.spine.spineItems || [];
        for (var k = 0; k < Math.min(items.length, 40); k++) {
          if (seq !== searchState.seq || searchState.aborted) break;
          try {
            var res = await items[k].load(book.load.bind(book));
            var found = items[k].find(q);
            (found || []).forEach(function (f) {
              hitsEpub.push({ mode: 'epub', cfi: f.cfi, snippet: f.excerpt || q });
            });
            if (items[k].unload) items[k].unload();
          } catch (e) {}
        }
        if (stopBtn) stopBtn.classList.remove('show');
      }
      if (seq !== searchState.seq) return;
      searchState.hits = hitsEpub;
      renderSearchList();
      if (hitsEpub.length) goToHit(0);
    }
  }

  function installSearchUpgrades() {
    var panel = document.getElementById('searchPanel');
    if (!panel || document.getElementById('kkFindStopBtn')) return;
    var nav = panel.querySelector('.find-nav');
    if (nav) {
      var stopBtn = document.createElement('button');
      stopBtn.type = 'button';
      stopBtn.id = 'kkFindStopBtn';
      stopBtn.className = 'kk-find-stop';
      stopBtn.textContent = '⏹ Стоп';
      stopBtn.addEventListener('click', stopSearch);
      nav.appendChild(stopBtn);
    }
    var inp = document.getElementById('findInput');
    if (inp) {
      inp.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && searchState.hits.length && inp.value.trim() === searchState.query) {
          e.preventDefault();
          goToHit(searchState.index + (e.shiftKey ? -1 : 1));
        }
      });
    }
    // Переопределяем глобальные функции поиска в reader.html
    root.findText = runEnhancedFind;
    root.nextFind = function () { if (searchState.hits.length) goToHit(searchState.index + 1); };
    root.prevFind = function () { if (searchState.hits.length) goToHit(searchState.index - 1); };
    root.goFind = goToHit;
    if (root.KKWhatsNew && root.KKWhatsNew.apply) {
      var titleEl = panel.querySelector('.panel-title');
      if (titleEl) { titleEl.setAttribute('data-whats-new', 'reader-search'); root.KKWhatsNew.apply(panel); }
    }
  }

  // ---------- (7) Выделения (4 цвета) и закладки ----------
  function readAllMarks() {
    try {
      var raw = root.localStorage && root.localStorage.getItem(MARKS_KEY);
      var obj = raw ? JSON.parse(raw) : {};
      return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {};
    } catch (e) { return {}; }
  }

  function writeAllMarks(map) {
    try { if (root.localStorage) root.localStorage.setItem(MARKS_KEY, JSON.stringify(map)); } catch (e) {}
  }

  function getBookMarks(bookId) {
    var all = readAllMarks();
    return Array.isArray(all[bookId || currentBookId()]) ? all[bookId || currentBookId()] : [];
  }

  function addMark(entry, bookId) {
    markFeature('reader-highlights');
    var id = bookId || currentBookId();
    var all = readAllMarks();
    if (!Array.isArray(all[id])) all[id] = [];
    var item = {
      id: 'mk_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      kind: entry.kind === 'bookmark' ? 'bookmark' : 'highlight',
      color: HIGHLIGHT_COLORS.indexOf(entry.color) >= 0 ? entry.color : 'yellow',
      page: Number(entry.page || (typeof getApi().getPage === 'function' ? getApi().getPage() : 1) || 1),
      text: String(entry.text || '').slice(0, 600),
      note: String(entry.note || '').slice(0, 400),
      createdAt: new Date().toISOString()
    };
    all[id].unshift(item);
    writeAllMarks(all);
    syncMarksIfLoggedIn(id, all[id]);
    renderMarksPanel();
    updateNotesBadge();
    return item;
  }

  function removeMark(markId, bookId) {
    var id = bookId || currentBookId();
    var all = readAllMarks();
    all[id] = (all[id] || []).filter(function (m) { return m.id !== markId; });
    writeAllMarks(all);
    syncMarksIfLoggedIn(id, all[id]);
    renderMarksPanel();
    updateNotesBadge();
  }

  async function syncMarksIfLoggedIn(bookId, items) {
    try {
      var token = root.localStorage && root.localStorage.getItem('kk_token');
      var base = root.KITOB_CONFIG && root.KITOB_CONFIG.EDGE_API_BASE;
      if (!token || !base || !root.fetch) return { synced: false, reason: 'local-only' };
      var resp = await root.fetch(base + '/api/bookmarks/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ book_id: bookId, items: items })
      });
      return { synced: resp.ok, status: resp.status };
    } catch (e) {
      return { synced: false, reason: 'offline' };
    }
  }

  function updateNotesBadge() {
    if (typeof document === 'undefined') return;
    var badge = document.getElementById('notesBadge');
    if (!badge) return;
    var count = getBookMarks().length;
    if (count > 0) { badge.textContent = String(count); badge.hidden = false; }
  }

  function renderMarksPanel() {
    if (typeof document === 'undefined') return;
    var list = document.getElementById('notesList');
    if (!list) return;
    var section = document.getElementById('kkMarksSection');
    if (!section) {
      section = document.createElement('div');
      section.id = 'kkMarksSection';
      list.parentNode.insertBefore(section, list);
    }
    var marks = getBookMarks();
    var html =
      '<div class="kk-bm-bar">' +
        '<button type="button" class="kk-bm-add" id="kkAddBookmarkBtn" data-whats-new="reader-highlights">🔖 Закладка на этой странице</button>' +
      '</div>';
    if (marks.length) {
      html += marks.map(function (m) {
        var icon = m.kind === 'bookmark' ? '🔖 Закладка' : '🖍 Выделение';
        return '<div class="kk-hl-item" data-color="' + esc(m.color) + '">' +
          '<div class="kk-hl-meta"><span>' + icon + ' · с. ' + m.page + '</span>' +
          '<span class="kk-hl-actions">' +
            '<button type="button" data-go-page="' + m.page + '">Открыть</button>' +
            '<button type="button" data-del-mark="' + esc(m.id) + '">✕</button>' +
          '</span></div>' +
          (m.text ? '<div>' + esc(m.text) + '</div>' : '') +
          (m.note ? '<div style="opacity:.78;font-size:11.5px">' + esc(m.note) + '</div>' : '') +
        '</div>';
      }).join('');
    } else {
      html += '<div style="font-size:12px;opacity:.7;margin-bottom:10px">Выделите текст в книге для цветного маркера, словаря «Маъно» или вопроса к Алие.</div>';
    }
    section.innerHTML = html;
    var addBtn = section.querySelector('#kkAddBookmarkBtn');
    if (addBtn) {
      addBtn.addEventListener('click', function () {
        var pg = typeof getApi().getPage === 'function' ? Number(getApi().getPage() || 1) : 1;
        addMark({ kind: 'bookmark', color: 'yellow', page: pg, text: 'Страница ' + pg });
        notify('Закладка добавлена (с. ' + pg + ')');
      });
    }
    section.querySelectorAll('[data-go-page]').forEach(function (b) {
      b.addEventListener('click', function () {
        var pg = Number(b.getAttribute('data-go-page'));
        if (typeof getApi().renderPage === 'function') getApi().renderPage(pg);
        if (typeof root.toggleNotes === 'function') root.toggleNotes(false);
      });
    });
    section.querySelectorAll('[data-del-mark]').forEach(function (b) {
      b.addEventListener('click', function () { removeMark(b.getAttribute('data-del-mark')); });
    });
    if (root.KKWhatsNew && root.KKWhatsNew.apply) root.KKWhatsNew.apply(section);
  }

  // ---------- (9) Светлая Сепия, Высокий контраст, Шрифт, Межстрочный интервал ----------
  function readEyePrefs() {
    try {
      var raw = root.localStorage && root.localStorage.getItem(EYE_KEY);
      var p = raw ? JSON.parse(raw) : {};
      return {
        mode: ['normal', 'sepia', 'contrast'].indexOf(p.mode) >= 0 ? p.mode : 'normal',
        font: ['serif', 'sans', 'mono'].indexOf(p.font) >= 0 ? p.font : 'serif',
        lineHeight: [1.35, 1.65, 1.9, 2.15].indexOf(Number(p.lineHeight)) >= 0 ? Number(p.lineHeight) : 1.65
      };
    } catch (e) { return { mode: 'normal', font: 'serif', lineHeight: 1.65 }; }
  }

  function applyEyePrefs(prefs) {
    var p = prefs || readEyePrefs();
    var html = document.documentElement;
    html.classList.toggle('kk-eye-sepia', p.mode === 'sepia');
    html.classList.toggle('kk-eye-contrast', p.mode === 'contrast');
    html.setAttribute('data-kk-font', p.font);
    html.style.setProperty('--kk-line-height', String(p.lineHeight));
    try { if (root.localStorage) root.localStorage.setItem(EYE_KEY, JSON.stringify(p)); } catch (e) {}
    document.querySelectorAll('[data-eye-mode]').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-eye-mode') === p.mode); });
    document.querySelectorAll('[data-eye-font]').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-eye-font') === p.font); });
    document.querySelectorAll('[data-eye-lh]').forEach(function (b) { b.classList.toggle('active', Number(b.getAttribute('data-eye-lh')) === p.lineHeight); });
  }

  function installEyeControls() {
    var settings = document.getElementById('settingsPanel');
    if (!settings || document.getElementById('kkEyeGroup')) return;
    var grp = document.createElement('div');
    grp.id = 'kkEyeGroup';
    grp.className = 'settings-group';
    grp.innerHTML =
      '<div class="settings-group-title" data-whats-new="reader-eye-mode">Комфорт глаз и шрифт</div>' +
      '<div class="setting-item" style="display:block">' +
        '<div class="setting-label">Режим бумаги</div>' +
        '<div class="kk-eye-grid">' +
          '<button type="button" class="kk-eye-pill" data-eye-mode="normal">Обычный</button>' +
          '<button type="button" class="kk-eye-pill" data-eye-mode="sepia">Сепия</button>' +
          '<button type="button" class="kk-eye-pill" data-eye-mode="contrast">Контраст</button>' +
        '</div>' +
      '</div>' +
      '<div class="setting-item" style="display:block">' +
        '<div class="setting-label">Шрифт (FB2/TXT/DOCX)</div>' +
        '<div class="kk-eye-grid">' +
          '<button type="button" class="kk-eye-pill" data-eye-font="serif">Serif</button>' +
          '<button type="button" class="kk-eye-pill" data-eye-font="sans">Sans</button>' +
          '<button type="button" class="kk-eye-pill" data-eye-font="mono">Mono</button>' +
        '</div>' +
      '</div>' +
      '<div class="setting-item" style="display:block">' +
        '<div class="setting-label">Интервал строк</div>' +
        '<div class="kk-eye-grid">' +
          '<button type="button" class="kk-eye-pill" data-eye-lh="1.35">1.35</button>' +
          '<button type="button" class="kk-eye-pill" data-eye-lh="1.65">1.65</button>' +
          '<button type="button" class="kk-eye-pill" data-eye-lh="1.9">1.9</button>' +
          '<button type="button" class="kk-eye-pill" data-eye-lh="2.15">2.15</button>' +
        '</div>' +
      '</div>';
    settings.appendChild(grp);
    grp.querySelectorAll('[data-eye-mode]').forEach(function (b) {
      b.addEventListener('click', function () {
        markFeature('reader-eye-mode');
        var p = readEyePrefs(); p.mode = b.getAttribute('data-eye-mode'); applyEyePrefs(p);
      });
    });
    grp.querySelectorAll('[data-eye-font]').forEach(function (b) {
      b.addEventListener('click', function () {
        markFeature('reader-eye-mode');
        var p = readEyePrefs(); p.font = b.getAttribute('data-eye-font'); applyEyePrefs(p);
      });
    });
    grp.querySelectorAll('[data-eye-lh]').forEach(function (b) {
      b.addEventListener('click', function () {
        markFeature('reader-eye-mode');
        var p = readEyePrefs(); p.lineHeight = Number(b.getAttribute('data-eye-lh')); applyEyePrefs(p);
      });
    });
    applyEyePrefs(readEyePrefs());
    if (root.KKWhatsNew && root.KKWhatsNew.apply) root.KKWhatsNew.apply(grp);
  }

  // ---------- (11) Плавающая панель выделения: Маъно / 4 цвета / Алия ----------
  var selPop = null;
  var dictCard = null;
  var lastSelectedText = '';

  function ensureSelectionUI() {
    if (selPop) return;
    selPop = document.createElement('div');
    selPop.className = 'kk-sel-pop';
    selPop.id = 'kkSelPop';
    selPop.innerHTML =
      '<button type="button" class="kk-sel-btn gold" id="kkDictBtn" data-whats-new="reader-dictionary">Маъно</button>' +
      HIGHLIGHT_COLORS.map(function (c) {
        return '<button type="button" class="kk-color-dot" data-c="' + c + '" title="Выделить (' + c + ')" aria-label="Выделить"></button>';
      }).join('') +
      '<button type="button" class="kk-sel-btn" id="kkAskAliyaSelBtn">Спросить у Алии</button>';
    document.body.appendChild(selPop);

    dictCard = document.createElement('div');
    dictCard.className = 'kk-dict-card';
    dictCard.id = 'kkDictCard';
    dictCard.innerHTML =
      '<div class="kk-dict-word" id="kkDictWord"></div>' +
      '<div class="kk-dict-def" id="kkDictDef"></div>' +
      '<div class="kk-dict-foot">' +
        '<button type="button" class="kk-sel-btn gold" id="kkDictAliya">Спросить у Алии</button>' +
        '<button type="button" class="kk-sel-btn" id="kkDictClose">Закрыть</button>' +
      '</div>';
    document.body.appendChild(dictCard);

    selPop.querySelector('#kkDictBtn').addEventListener('click', function () {
      markFeature('reader-dictionary');
      var entry = lookupWord(lastSelectedText.split(/\s+/)[0] || lastSelectedText);
      if (!entry) return;
      dictCard.querySelector('#kkDictWord').textContent = entry.word + (entry.root ? ' (← ' + entry.root + ')' : '');
      dictCard.querySelector('#kkDictDef').textContent = entry.definition;
      dictCard.classList.add('open');
      selPop.classList.remove('open');
    });
    selPop.querySelectorAll('.kk-color-dot').forEach(function (dot) {
      dot.addEventListener('click', function () {
        if (!lastSelectedText) return;
        addMark({ kind: 'highlight', color: dot.getAttribute('data-c'), text: lastSelectedText });
        selPop.classList.remove('open');
        notify('Выделение сохранено');
      });
    });
    selPop.querySelector('#kkAskAliyaSelBtn').addEventListener('click', function () { askAliyaWithText(lastSelectedText); });
    dictCard.querySelector('#kkDictAliya').addEventListener('click', function () { askAliyaWithText('Объясни значение слова/фразы из книги: «' + lastSelectedText + '»'); });
    dictCard.querySelector('#kkDictClose').addEventListener('click', function () { dictCard.classList.remove('open'); });

    document.addEventListener('selectionchange', handleSelection);
    document.addEventListener('mouseup', handleSelection);
    document.addEventListener('touchend', function () { setTimeout(handleSelection, 80); });
    if (root.KKWhatsNew && root.KKWhatsNew.apply) root.KKWhatsNew.apply(selPop);
  }

  function handleSelection() {
    var sel = root.getSelection && root.getSelection();
    var txt = sel ? String(sel.toString() || '').trim() : '';
    if (txt.length < 2 || txt.length > 400) {
      if (selPop) selPop.classList.remove('open');
      return;
    }
    var range = sel.rangeCount ? sel.getRangeAt(0) : null;
    if (!range) return;
    var rect = range.getBoundingClientRect();
    if (!rect || (!rect.width && !rect.height)) return;
    lastSelectedText = txt;
    var top = Math.max(58, rect.top - 48);
    var left = Math.max(12, Math.min(root.innerWidth - 300, rect.left));
    selPop.style.top = top + 'px';
    selPop.style.left = left + 'px';
    selPop.classList.add('open');
  }

  function askAliyaWithText(text) {
    if (!text) return;
    if (selPop) selPop.classList.remove('open');
    if (dictCard) dictCard.classList.remove('open');
    try {
      root.localStorage.setItem('kk_aliya_prefill_v1', String(text).slice(0, 600));
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).catch(function () {});
      }
    } catch (e) {}
    var btn = document.getElementById('readerAliyaBtn');
    if (btn) btn.click();
    notify('Фраза передана Алие');
  }

  // ---------- (12) EPUB TOC drawer ----------
  var tocPanel = null;
  function mountEpubToc(book, rendition) {
    root.__kkEpubBook = book;
    if (document.getElementById('kkEpubTocBtn')) return;
    var bar = document.getElementById('topBar');
    if (!bar) return;
    var btn = document.createElement('button');
    btn.id = 'kkEpubTocBtn';
    btn.type = 'button';
    btn.className = 'top-btn';
    btn.title = 'Оглавление EPUB';
    btn.setAttribute('aria-label', 'Оглавление');
    btn.setAttribute('data-whats-new', 'reader-formats');
    btn.textContent = '📑';
    bar.insertBefore(btn, bar.children[2] || null);

    tocPanel = document.createElement('div');
    tocPanel.className = 'kk-toc-panel';
    tocPanel.id = 'kkTocPanel';
    tocPanel.innerHTML =
      '<div class="settings-header" style="padding:10px 12px"><div class="panel-title">📑 Оглавление</div>' +
      '<button type="button" class="close-panel" id="kkTocClose">✕</button></div>' +
      '<div class="kk-toc-list" id="kkTocList"><div style="padding:10px;opacity:.7">Загрузка глав...</div></div>';
    document.body.appendChild(tocPanel);
    tocPanel.querySelector('#kkTocClose').addEventListener('click', function () { tocPanel.classList.remove('open'); });

    btn.addEventListener('click', function () {
      markFeature('reader-formats');
      tocPanel.classList.toggle('open');
    });

    if (book && book.loaded && book.loaded.navigation) {
      book.loaded.navigation.then(function (nav) {
        var items = (nav && nav.toc) || [];
        var box = tocPanel.querySelector('#kkTocList');
        if (!items.length) {
          box.innerHTML = '<div style="padding:10px;opacity:.7">Оглавление отсутствует в файле.</div>';
          return;
        }
        box.innerHTML = items.map(function (it, idx) {
          return '<button type="button" class="kk-toc-item" data-toc="' + idx + '">' + esc((it.label || ('Глава ' + (idx + 1))).trim()) + '</button>';
        }).join('');
        box.querySelectorAll('[data-toc]').forEach(function (el) {
          el.addEventListener('click', function () {
            var item = items[Number(el.getAttribute('data-toc'))];
            if (item && item.href && rendition) rendition.display(item.href);
            tocPanel.classList.remove('open');
          });
        });
      }).catch(function () {});
    }
    if (root.KKWhatsNew && root.KKWhatsNew.apply) root.KKWhatsNew.apply(bar);
  }

  function init() {
    if (typeof document === 'undefined') return;
    installSearchUpgrades();
    installEyeControls();
    ensureSelectionUI();
    renderMarksPanel();
    updateNotesBadge();
    applyEyePrefs(readEyePrefs());
  }

  var api = {
    GLOSSARY: GLOSSARY,
    HIGHLIGHT_COLORS: HIGHLIGHT_COLORS,
    sanitizeFb2BinarySrc: sanitizeFb2BinarySrc,
    lookupWord: lookupWord,
    findAllMatchesInText: findAllMatchesInText,
    addMark: addMark,
    removeMark: removeMark,
    getBookMarks: getBookMarks,
    syncMarksIfLoggedIn: syncMarksIfLoggedIn,
    mountEpubToc: mountEpubToc,
    stopSearch: stopSearch,
    applyEyePrefs: applyEyePrefs,
    init: init
  };

  root.KKReaderEnhancements = api;
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
    else init();
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
