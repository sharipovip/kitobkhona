/* Kitobkhona Stage 4 Features:
 * (18) Трекер подготовки к конкурсам (contests.html)
 * (19) Офлайн-тесты и карточки от Алии (aliya/index.html)
 * (20) Календарь чтения / heatmap + цель дня + мягкое напоминание (profile.html)
 * (21) Списки учителя (короткий код / ссылка #kklist=... + sync hook)
 * (22) Генератор карточек-цитат (canvas -> PNG)
 * (23) Локальный QR-код (qr-mini.js -> PNG)
 * (24) PDF-сертификат читателя (pdf-lib + fontkit + NotoSans)
 */
(function (root) {
  'use strict';

  var TRACKER_KEY = 'kk_contest_tracker_v1';
  var QUIZZES_KEY = 'kk_saved_quizzes_v1';
  var LOG_KEY = 'kk_reading_log_v1';
  var GOAL_KEY = 'kk_reading_goal_v1';
  var LISTS_KEY = 'kk_teacher_lists_v1';

  var CONTEST_PLANS = [
    {
      id: 'furug',
      title: 'Фурӯғи субҳи доноӣ китоб аст',
      steps: [
        'Интихоби номинатсия (адабиёти классикӣ / муосир / кӯдакон / ҷаҳон)',
        'Омӯзиши 20 асари ҳатмии рӯйхат',
        'Азёд кардани 30 ғазал ва 10 порчаи мансур',
        'Навиштани иншо ва хулосаи 5 китоби асосӣ',
        'Санҷиши худ бо тестҳои Алия'
      ]
    },
    {
      id: 'ilm',
      title: 'Илм — фурӯғи маърифат',
      steps: [
        'Интихоби самт (математика, физика, химия, биология, IT)',
        'Мутолиаи китобҳои дарсӣ ва масъаланомаҳои синфӣ',
        'Ҳалли 50 масъалаи олимпӣ',
        'Омодасозии лоиҳа ё кори амалӣ'
      ]
    },
    {
      id: 'shohnoma',
      title: 'Шоҳномахонӣ',
      steps: [
        'Мутолиаи достонҳои асосӣ (Рустам ва Сӯҳроб, Сиёвуш, Кова)',
        'Ҷудо кардани калимаҳо ва маънои байтҳои мушкил',
        'Азёд кардани порчаҳои машҳур',
        'Тавсифи қаҳрамонон ва панду андарзҳо'
      ]
    },
    {
      id: 'vatan',
      title: 'Тоҷикистон — Ватани азизи ман',
      steps: [
        'Интихоби бахш (шеър, суруд, наққошӣ, эҷод)',
        'Омӯзиши таърих ва фарҳанги Ватан',
        'Омодасозии барномаи баромад ва таҷриба'
      ]
    }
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

  function readJson(k, fb) {
    try {
      var raw = root.localStorage && root.localStorage.getItem(k);
      return raw ? JSON.parse(raw) : fb;
    } catch (e) { return fb; }
  }

  function writeJson(k, v) {
    try { if (root.localStorage) root.localStorage.setItem(k, JSON.stringify(v)); } catch (e) {}
  }

  // ---------- (18) Трекер конкурсов ----------
  function getTrackerState() { return readJson(TRACKER_KEY, {}); }
  function toggleContestStep(contestId, stepIdx) {
    markFeature('contests-tracker');
    var st = getTrackerState();
    if (!st[contestId]) st[contestId] = {};
    st[contestId][stepIdx] = !st[contestId][stepIdx];
    writeJson(TRACKER_KEY, st);
    return st[contestId];
  }
  function getContestProgress(contestId) {
    var plan = CONTEST_PLANS.find(function (p) { return p.id === contestId; });
    if (!plan) return { done: 0, total: 0, pct: 0 };
    var st = getTrackerState()[contestId] || {};
    var done = plan.steps.filter(function (_, i) { return !!st[i]; }).length;
    return { done: done, total: plan.steps.length, pct: Math.round((done / plan.steps.length) * 100) };
  }

  // ---------- (19) Офлайн-карточки и тесты ----------
  function getSavedQuizzes() {
    var arr = readJson(QUIZZES_KEY, []);
    return Array.isArray(arr) ? arr : [];
  }
  function saveQuizDeck(title, cards) {
    markFeature('aliya-saved-quizzes');
    var cleanCards = (Array.isArray(cards) ? cards : []).filter(function (c) { return c && c.q && c.a; });
    if (!title || !cleanCards.length) return null;
    var deck = {
      id: 'qz_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      title: String(title).slice(0, 120),
      cards: cleanCards.map(function (c) { return { q: String(c.q), a: String(c.a) }; }),
      createdAt: new Date().toISOString()
    };
    var list = getSavedQuizzes();
    list.unshift(deck);
    writeJson(QUIZZES_KEY, list);
    return deck;
  }
  function deleteQuizDeck(id) {
    writeJson(QUIZZES_KEY, getSavedQuizzes().filter(function (d) { return d.id !== id; }));
  }

  // ---------- (20) Календарь чтения / streak / цель ----------
  function dateKey(d) {
    var dt = d ? new Date(d) : new Date();
    var y = dt.getFullYear();
    var m = String(dt.getMonth() + 1).padStart(2, '0');
    var day = String(dt.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }
  function getReadingLog() { return readJson(LOG_KEY, {}); }
  function logReadingMinutes(mins, dayStr) {
    markFeature('profile-calendar');
    var log = getReadingLog();
    var k = dayStr || dateKey();
    log[k] = Math.max(0, Number(log[k] || 0) + Number(mins || 0));
    writeJson(LOG_KEY, log);
    return log[k];
  }
  function getGoal() {
    var g = readJson(GOAL_KEY, {});
    return { minutes: Math.max(5, Math.min(240, Number(g.minutes) || 20)), remind: g.remind !== false };
  }
  function setGoal(minutes, remind) {
    var g = { minutes: Math.max(5, Math.min(240, Number(minutes) || 20)), remind: !!remind };
    writeJson(GOAL_KEY, g);
    return g;
  }
  function computeStreak(logMap, todayStr) {
    var map = logMap || getReadingLog();
    var streak = 0;
    var base = todayStr ? new Date(todayStr + 'T12:00:00') : new Date();
    for (var i = 0; i < 365; i++) {
      var d = new Date(base.getTime() - i * 86400000);
      var k = dateKey(d);
      if (Number(map[k] || 0) > 0) streak++;
      else if (i === 0) continue; // сегодняшний день может быть ещё впереди
      else break;
    }
    return streak;
  }

  // ---------- (21) Списки учителя (короткий код + #kklist=) ----------
  function toBase64Url(str) {
    var bytes = new TextEncoder().encode(str);
    var bin = '';
    bytes.forEach(function (b) { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function fromBase64Url(b64) {
    var pad = b64.replace(/-/g, '+').replace(/_/g, '/');
    while (pad.length % 4) pad += '=';
    var bin = atob(pad);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }
  function makeShortCode(title) {
    var h = 2166136261;
    var s = String(title || '') + Date.now();
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36).toUpperCase().slice(0, 6).padStart(6, 'K');
  }
  function getTeacherLists() {
    var arr = readJson(LISTS_KEY, []);
    return Array.isArray(arr) ? arr : [];
  }
  function createTeacherList(title, books) {
    markFeature('teacher-lists');
    var cleanTitle = String(title || '').trim();
    var cleanBooks = (Array.isArray(books) ? books : []).map(function (s) { return String(s).trim(); }).filter(Boolean);
    if (!cleanTitle || !cleanBooks.length) return null;
    var item = {
      code: makeShortCode(cleanTitle),
      title: cleanTitle.slice(0, 120),
      books: cleanBooks.slice(0, 30),
      createdAt: new Date().toISOString()
    };
    var lists = getTeacherLists();
    lists.unshift(item);
    writeJson(LISTS_KEY, lists);
    try {
      var token = root.localStorage && root.localStorage.getItem('kk_token');
      var base = root.KITOB_CONFIG && root.KITOB_CONFIG.EDGE_API_BASE;
      if (token && base && root.fetch) {
        root.fetch(base + '/api/lists/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
          body: JSON.stringify(item)
        }).catch(function () {});
      }
    } catch (e) {}
    return item;
  }
  function encodeListSharePayload(list) {
    return toBase64Url(JSON.stringify({ c: list.code, t: list.title, b: list.books }));
  }
  function decodeListSharePayload(token) {
    try {
      var obj = JSON.parse(fromBase64Url(String(token || '').trim()));
      if (!obj || !obj.t || !Array.isArray(obj.b)) return null;
      return { code: String(obj.c || makeShortCode(obj.t)), title: String(obj.t), books: obj.b.map(String) };
    } catch (e) { return null; }
  }

  // ---------- (22) Карточка-цитата (canvas -> PNG) ----------
  function wrapCanvasLines(ctx, text, maxWidth) {
    var words = String(text || '').split(/\s+/);
    var lines = [], cur = '';
    for (var i = 0; i < words.length; i++) {
      var test = cur ? (cur + ' ' + words[i]) : words[i];
      if (ctx.measureText(test).width > maxWidth && cur) { lines.push(cur); cur = words[i]; }
      else cur = test;
    }
    if (cur) lines.push(cur);
    return lines;
  }

  function renderQuoteCard(canvas, quoteText, bookTitle, author) {
    markFeature('quote-card');
    var W = 1080, H = 1080;
    canvas.width = W; canvas.height = H;
    var ctx = canvas.getContext('2d');
    var grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, '#0D1B2A');
    grad.addColorStop(1, '#1A2D44');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = '#C9A84C';
    ctx.lineWidth = 6;
    ctx.strokeRect(48, 48, W - 96, H - 96);
    ctx.lineWidth = 2;
    ctx.strokeRect(64, 64, W - 128, H - 128);

    ctx.fillStyle = '#E8C96D';
    ctx.font = 'bold 96px Georgia, serif';
    ctx.fillText('«', 98, 190);

    ctx.fillStyle = '#F7F1E1';
    ctx.font = '500 44px Georgia, "Noto Sans", serif';
    var lines = wrapCanvasLines(ctx, quoteText || 'Китоб беҳтарин дӯсти инсон аст.', W - 220).slice(0, 10);
    var y = 290;
    lines.forEach(function (ln) { ctx.fillText(ln, 110, y); y += 64; });

    ctx.fillStyle = '#E8C96D';
    ctx.font = 'bold 34px "Noto Sans", sans-serif';
    if (author) ctx.fillText('— ' + author, 110, H - 190);
    ctx.fillStyle = '#A8B8CC';
    ctx.font = '28px "Noto Sans", sans-serif';
    if (bookTitle) ctx.fillText(bookTitle, 110, H - 140);

    ctx.fillStyle = '#C9A84C';
    ctx.font = 'bold 26px "Noto Sans", sans-serif';
    ctx.fillText('КИТОБХОНА · kitobkhona', 110, H - 86);
    return canvas;
  }

  // ---------- (24) PDF-сертификат читателя (pdf-lib + fontkit + NotoSans) ----------
  function loadScriptOnce(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src; s.async = true;
      s.onload = resolve;
      s.onerror = function () { reject(new Error('Failed: ' + src)); };
      document.head.appendChild(s);
    });
  }

  async function generateCertificatePdf(opts) {
    markFeature('reading-cert');
    if (!root.PDFLib) await loadScriptOnce('./assets/libs/pdf-lib.min.js');
    if (!root.fontkit) await loadScriptOnce('./assets/libs/fontkit.umd.min.js');
    var regResp = await fetch('./assets/fonts/NotoSans-Regular.sub.ttf');
    var boldResp = await fetch('./assets/fonts/NotoSans-Bold.sub.ttf');
    var regBytes = await regResp.arrayBuffer();
    var boldBytes = await boldResp.arrayBuffer();

    var pdfDoc = await root.PDFLib.PDFDocument.create();
    pdfDoc.registerFontkit(root.fontkit);
    var fontReg = await pdfDoc.embedFont(regBytes, { subset: false });
    var fontBold = await pdfDoc.embedFont(boldBytes, { subset: false });

    // A4 Landscape
    var page = pdfDoc.addPage([841.89, 595.28]);
    var rgb = root.PDFLib.rgb;
    var navy = rgb(0.05, 0.11, 0.16);
    var gold = rgb(0.79, 0.66, 0.30);
    var cream = rgb(0.97, 0.94, 0.87);

    page.drawRectangle({ x: 0, y: 0, width: 841.89, height: 595.28, color: navy });
    page.drawRectangle({ x: 26, y: 26, width: 789.89, height: 543.28, borderColor: gold, borderWidth: 4 });
    page.drawRectangle({ x: 38, y: 38, width: 765.89, height: 519.28, borderColor: gold, borderWidth: 1.2 });

    var readerName = String(opts && opts.name || 'Китобхон');
    var booksCount = Number(opts && opts.booksCount || 0);
    var minutesTotal = Number(opts && opts.minutes || 0);
    var dateStr = String(opts && opts.date || dateKey());

    function drawCenter(txt, y, size, font, color) {
      var w = font.widthOfTextAtSize(txt, size);
      page.drawText(txt, { x: (841.89 - w) / 2, y: y, size: size, font: font, color: color });
    }

    drawCenter('КИТОБХОНА · ШАҲОДАТНОМА', 485, 22, fontBold, gold);
    drawCenter('СЕРТИФИКАТ ЧИТАТЕЛЯ', 448, 14, fontReg, cream);
    drawCenter('Подтверждает, что', 392, 16, fontReg, cream);
    drawCenter(readerName, 336, 34, fontBold, gold);
    drawCenter('активно читает в цифровой библиотеке «Китобхона»', 284, 16, fontReg, cream);
    drawCenter('Книг на полках: ' + booksCount + '   ·   Минут чтения: ' + minutesTotal, 232, 18, fontBold, cream);
    drawCenter('Дата выдачи: ' + dateStr, 150, 14, fontReg, gold);
    drawCenter('sharipovip.github.io/kitobkhona', 88, 12, fontReg, cream);

    var bytes = await pdfDoc.save();
    return new Blob([bytes], { type: 'application/pdf' });
  }

  // ---------- Общий модал ----------
  function openModal(title, html) {
    var modal = document.getElementById('kkS4Modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'kkS4Modal';
      modal.className = 'kk-s4-modal';
      modal.innerHTML = '<div class="kk-s4-sheet"><div class="kk-s4-head"><h3 id="kkS4Title"></h3><button type="button" class="kk-s4-btn" id="kkS4Close">✕</button></div><div id="kkS4Body"></div></div>';
      document.body.appendChild(modal);
      modal.addEventListener('click', function (e) { if (e.target === modal) modal.classList.remove('open'); });
      modal.querySelector('#kkS4Close').addEventListener('click', function () { modal.classList.remove('open'); });
    }
    modal.querySelector('#kkS4Title').textContent = title;
    modal.querySelector('#kkS4Body').innerHTML = html;
    modal.classList.add('open');
    return modal;
  }

  function openQuoteModal(defaultQuote, defaultBook, defaultAuthor) {
    var modal = openModal('🖼 Карточка-цитата (PNG)',
      '<textarea class="kk-s4-textarea" id="kkQText" placeholder="Введите цитату...">' + esc(defaultQuote || 'Дониш андар дил чароғи равшан аст.') + '</textarea>' +
      '<div class="kk-s4-row">' +
        '<input class="kk-s4-input" id="kkQBook" placeholder="Книга" value="' + esc(defaultBook || '') + '" style="flex:1">' +
        '<input class="kk-s4-input" id="kkQAuthor" placeholder="Автор" value="' + esc(defaultAuthor || 'Абӯабдуллоҳи Рӯдакӣ') + '" style="flex:1">' +
      '</div>' +
      '<canvas id="kkQCanvas" class="kk-s4-preview" style="max-height:320px"></canvas>' +
      '<div class="kk-s4-row">' +
        '<button type="button" class="kk-s4-btn" id="kkQRedraw">Обновить</button>' +
        '<button type="button" class="kk-s4-btn gold" id="kkQDownload">Скачать PNG</button>' +
      '</div>'
    );
    var cv = modal.querySelector('#kkQCanvas');
    function draw() {
      renderQuoteCard(cv, modal.querySelector('#kkQText').value, modal.querySelector('#kkQBook').value, modal.querySelector('#kkQAuthor').value);
    }
    draw();
    modal.querySelector('#kkQRedraw').onclick = draw;
    modal.querySelector('#kkQDownload').onclick = function () {
      var a = document.createElement('a');
      a.download = 'kitobkhona-quote.png';
      a.href = cv.toDataURL('image/png');
      a.click();
    };
  }

  function openQrModal(title, urlText) {
    markFeature('book-qr');
    var modal = openModal('📱 QR-код',
      '<div class="kk-s4-sub">' + esc(title || 'Ссылка') + '</div>' +
      '<canvas id="kkQrCanvas" class="kk-s4-preview" style="background:#fff;padding:6px"></canvas>' +
      '<div class="kk-s4-sub" style="word-break:break-all">' + esc(urlText) + '</div>' +
      '<button type="button" class="kk-s4-btn gold" id="kkQrDl">Скачать QR PNG</button>'
    );
    var cv = modal.querySelector('#kkQrCanvas');
    if (root.KKQR && root.KKQR.renderToCanvas) root.KKQR.renderToCanvas(cv, urlText, { scale: 6, margin: 4 });
    modal.querySelector('#kkQrDl').onclick = function () {
      var a = document.createElement('a');
      a.download = 'kitobkhona-qr.png';
      a.href = cv.toDataURL('image/png');
      a.click();
    };
  }

  // ---------- Монтаж по страницам ----------
  function mountContestTracker() {
    var host = document.getElementById('contestList');
    if (!host || document.getElementById('kkContestTracker')) return;
    var box = document.createElement('section');
    box.id = 'kkContestTracker';
    box.className = 'kk-s4-card';
    function render() {
      var st = getTrackerState();
      box.innerHTML = '<div class="kk-s4-head"><h3 data-whats-new="contests-tracker">🏆 Трекер подготовки к конкурсам</h3></div>' +
        CONTEST_PLANS.map(function (p) {
          var prog = getContestProgress(p.id);
          return '<div style="margin-bottom:8px">' +
            '<div class="kk-s4-head"><b>' + esc(p.title) + '</b><span class="kk-s4-sub">' + prog.done + '/' + prog.total + ' (' + prog.pct + '%)</span></div>' +
            '<div class="kk-s4-bar" style="margin:5px 0"><i style="width:' + prog.pct + '%"></i></div>' +
            p.steps.map(function (step, i) {
              var checked = !!(st[p.id] && st[p.id][i]);
              return '<label class="kk-s4-item"><input type="checkbox" data-cid="' + p.id + '" data-si="' + i + '"' + (checked ? ' checked' : '') + '> <span>' + esc(step) + '</span></label>';
            }).join('') +
          '</div>';
        }).join('');
      box.querySelectorAll('[data-cid]').forEach(function (cb) {
        cb.addEventListener('change', function () {
          toggleContestStep(cb.getAttribute('data-cid'), Number(cb.getAttribute('data-si')));
          render();
        });
      });
      if (root.KKWhatsNew && root.KKWhatsNew.apply) root.KKWhatsNew.apply(box);
    }
    render();
    host.parentNode.insertBefore(box, host);
  }

  function mountAliyaQuizzes() {
    if (!location.pathname.includes('/aliya/') || document.getElementById('kkAliyaQuizBtn')) return;
    var btn = document.createElement('button');
    btn.id = 'kkAliyaQuizBtn';
    btn.type = 'button';
    btn.className = 'kk-s4-btn gold';
    btn.setAttribute('data-whats-new', 'aliya-saved-quizzes');
    btn.style.cssText = 'position:fixed;right:14px;bottom:84px;z-index:880;box-shadow:0 8px 20px rgba(0,0,0,.35)';
    btn.textContent = '🗂 Карточки';
    btn.onclick = function () {
      markFeature('aliya-saved-quizzes');
      var list = getSavedQuizzes();
      if (!list.length) {
        saveQuizDeck('Намунаи классикӣ', [
          { q: 'Муаллифи «Шоҳнома» кист?', a: 'Абулқосим Фирдавсӣ' },
          { q: 'Калимаи «хирад» чӣ маъно дорад?', a: 'Мудрость, разум' }
        ]);
        list = getSavedQuizzes();
      }
      var idx = 0, flipped = false;
      function showDeck(deck) {
        var card = deck.cards[idx % deck.cards.length];
        var m = openModal('🗂 ' + deck.title + ' (' + ((idx % deck.cards.length) + 1) + '/' + deck.cards.length + ')',
          '<div class="kk-flashcard" id="kkFcBox"><b>' + esc(flipped ? 'Ответ' : 'Вопрос (нажмите, чтобы перевернуть)') + '</b><div>' + esc(flipped ? card.a : card.q) + '</div></div>' +
          '<div class="kk-s4-row">' +
            '<button type="button" class="kk-s4-btn" id="kkFcPrev">‹ Назад</button>' +
            '<button type="button" class="kk-s4-btn gold" id="kkFcNext">Дальше ›</button>' +
            '<button type="button" class="kk-s4-btn" id="kkFcNew">＋ Добавить карточку</button>' +
          '</div>'
        );
        m.querySelector('#kkFcBox').onclick = function () { flipped = !flipped; showDeck(deck); };
        m.querySelector('#kkFcPrev').onclick = function () { idx = (idx - 1 + deck.cards.length) % deck.cards.length; flipped = false; showDeck(deck); };
        m.querySelector('#kkFcNext').onclick = function () { idx = (idx + 1) % deck.cards.length; flipped = false; showDeck(deck); };
        m.querySelector('#kkFcNew').onclick = function () {
          var q = prompt('Вопрос:');
          var a = q ? prompt('Ответ:') : '';
          if (q && a) { deck.cards.push({ q: q, a: a }); writeJson(QUIZZES_KEY, list); showDeck(deck); }
        };
      }
      showDeck(list[0]);
    };
    document.body.appendChild(btn);
    if (root.KKWhatsNew && root.KKWhatsNew.apply) root.KKWhatsNew.apply(document.body);
  }

  function mountProfileTools() {
    var host = document.getElementById('readingStats') || document.getElementById('panelBooks');
    if (!host || document.getElementById('kkProfileStage4')) return;
    var wrap = document.createElement('div');
    wrap.id = 'kkProfileStage4';

    function render() {
      var log = getReadingLog();
      var goal = getGoal();
      var todayMins = Number(log[dateKey()] || 0);
      var totalMins = Object.values(log).reduce(function (s, v) { return s + Number(v || 0); }, 0);
      var streak = computeStreak(log);
      var pct = Math.min(100, Math.round((todayMins / goal.minutes) * 100));

      var cells = [];
      for (var i = 83; i >= 0; i--) {
        var d = new Date(Date.now() - i * 86400000);
        var val = Number(log[dateKey(d)] || 0);
        var lv = val === 0 ? '' : val < 10 ? 'l1' : val < 20 ? 'l2' : val < 40 ? 'l3' : 'l4';
        cells.push('<div class="kk-hm-cell ' + lv + '" title="' + dateKey(d) + ': ' + val + ' мин"></div>');
      }

      var lists = getTeacherLists();
      wrap.innerHTML =
        '<section class="kk-s4-card">' +
          '<div class="kk-s4-head"><h3 data-whats-new="profile-calendar">📅 Календарь чтения</h3><span class="kk-s4-sub">Серия: <b>' + streak + ' дн.</b></span></div>' +
          '<div class="kk-s4-sub">Сегодня: <b>' + todayMins + '</b> / ' + goal.minutes + ' мин (' + pct + '%)</div>' +
          '<div class="kk-s4-bar"><i style="width:' + pct + '%"></i></div>' +
          '<div class="kk-heatmap">' + cells.join('') + '</div>' +
          '<div class="kk-s4-row">' +
            '<button type="button" class="kk-s4-btn gold" id="kkLog15">＋15 мин чтения</button>' +
            '<input type="number" class="kk-s4-input" id="kkGoalInput" min="5" max="240" value="' + goal.minutes + '" style="width:74px">' +
            '<button type="button" class="kk-s4-btn" id="kkSaveGoal">Цель (мин)</button>' +
          '</div>' +
        '</section>' +
        '<section class="kk-s4-card">' +
          '<div class="kk-s4-head"><h3 data-whats-new="teacher-lists">👩‍🏫 Списки чтения учителя</h3><button type="button" class="kk-s4-btn gold" id="kkNewListBtn">＋ Создать</button></div>' +
          '<div class="kk-s4-row">' +
            '<input class="kk-s4-input" id="kkImportCode" placeholder="Вставьте ссылку или код #kklist=..." style="flex:1">' +
            '<button type="button" class="kk-s4-btn" id="kkImportBtn">Импорт</button>' +
          '</div>' +
          (lists.length ? lists.map(function (l, i) {
            return '<div class="kk-s4-item" style="justify-content:space-between;cursor:default"><div><b>' + esc(l.title) + '</b> <span class="kk-s4-sub">(' + esc(l.code) + ' · ' + l.books.length + ' кн.)</span></div>' +
              '<button type="button" class="kk-s4-btn" data-qr-list="' + i + '">QR / Ссылка</button></div>';
          }).join('') : '<div class="kk-s4-sub">Создайте список книг для класса и поделитесь ссылкой или QR-кодом.</div>') +
        '</section>' +
        '<section class="kk-s4-card">' +
          '<div class="kk-s4-head"><h3>✨ Поделиться и награды</h3></div>' +
          '<div class="kk-s4-row">' +
            '<button type="button" class="kk-s4-btn" id="kkOpenQuoteBtn" data-whats-new="quote-card">🖼 Карточка-цитата</button>' +
            '<button type="button" class="kk-s4-btn" id="kkOpenQrAppBtn" data-whats-new="book-qr">📱 QR библиотеки</button>' +
            '<button type="button" class="kk-s4-btn gold" id="kkGenCertBtn" data-whats-new="reading-cert">🎓 PDF-сертификат</button>' +
          '</div>' +
          '<div id="kkCertMsg" class="kk-s4-sub"></div>' +
        '</section>';

      wrap.querySelector('#kkLog15').onclick = function () { logReadingMinutes(15); render(); };
      wrap.querySelector('#kkSaveGoal').onclick = function () { setGoal(wrap.querySelector('#kkGoalInput').value, true); render(); };
      wrap.querySelector('#kkNewListBtn').onclick = function () {
        var m = openModal('＋ Новый список учителя',
          '<input class="kk-s4-input" id="kkTLTitle" placeholder="Название (например, 7А — лето)" style="width:100%">' +
          '<textarea class="kk-s4-textarea" id="kkTLBooks" placeholder="Каждая книга с новой строки..."></textarea>' +
          '<button type="button" class="kk-s4-btn gold" id="kkTLSave">Сохранить и создать код</button>'
        );
        m.querySelector('#kkTLSave').onclick = function () {
          var created = createTeacherList(m.querySelector('#kkTLTitle').value, m.querySelector('#kkTLBooks').value.split('\n'));
          if (created) { m.classList.remove('open'); render(); }
        };
      };
      wrap.querySelector('#kkImportBtn').onclick = function () {
        var raw = wrap.querySelector('#kkImportCode').value.trim();
        var tok = raw.indexOf('#kklist=') >= 0 ? raw.split('#kklist=')[1] : raw;
        var decoded = decodeListSharePayload(tok);
        if (decoded) {
          var arr = getTeacherLists(); arr.unshift(decoded); writeJson(LISTS_KEY, arr); render();
        }
      };
      wrap.querySelectorAll('[data-qr-list]').forEach(function (b) {
        b.onclick = function () {
          var l = lists[Number(b.getAttribute('data-qr-list'))];
          var url = 'https://sharipovip.github.io/kitobkhona/kitobho.html#kklist=' + encodeListSharePayload(l);
          openQrModal(l.title + ' (' + l.code + ')', url);
        };
      });
      wrap.querySelector('#kkOpenQuoteBtn').onclick = function () { openQuoteModal('', 'Китобхона', 'Абӯабдуллоҳи Рӯдакӣ'); };
      wrap.querySelector('#kkOpenQrAppBtn').onclick = function () { openQrModal('Китобхона', 'https://sharipovip.github.io/kitobkhona/'); };
      wrap.querySelector('#kkGenCertBtn').onclick = async function () {
        var msg = wrap.querySelector('#kkCertMsg');
        msg.textContent = 'Генерация PDF-сертификата...';
        try {
          var nameEl = document.getElementById('ownName');
          var shelves = (root.KKCatalogEnh && root.KKCatalogEnh.getShelves && root.KKCatalogEnh.getShelves()) || {};
          var count = Object.values(shelves).reduce(function (s, a) { return s + (Array.isArray(a) ? a.length : 0); }, 0);
          var blob = await generateCertificatePdf({ name: (nameEl && nameEl.textContent) || 'Китобхон', booksCount: count, minutes: totalMins });
          var a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = 'kitobkhona-certificate.pdf';
          a.click();
          msg.textContent = 'Сертификат скачан (kitobkhona-certificate.pdf).';
        } catch (e) {
          msg.textContent = 'Ошибка генерации PDF: ' + (e.message || e);
        }
      };
      if (root.KKWhatsNew && root.KKWhatsNew.apply) root.KKWhatsNew.apply(wrap);
    }

    render();
    host.parentNode.insertBefore(wrap, host.nextSibling);

    // Импорт по ссылке #kklist=...
    if (location.hash && location.hash.indexOf('#kklist=') === 0) {
      var imp = decodeListSharePayload(location.hash.slice('#kklist='.length));
      if (imp) { var a = getTeacherLists(); a.unshift(imp); writeJson(LISTS_KEY, a); render(); }
    }
  }

  function mountReaderQuoteButton() {
    var bar = document.getElementById('topBar');
    if (!bar || document.getElementById('kkQuoteTopBtn')) return;
    var btn = document.createElement('button');
    btn.id = 'kkQuoteTopBtn';
    btn.type = 'button';
    btn.className = 'top-btn';
    btn.title = 'Карточка-цитата и QR';
    btn.setAttribute('aria-label', 'Карточка-цитата');
    btn.setAttribute('data-whats-new', 'quote-card');
    btn.textContent = '❝';
    btn.onclick = function () {
      var sel = root.getSelection && String(root.getSelection().toString() || '').trim();
      var bName = (root.__kkReaderApi && root.__kkReaderApi.getBookName && root.__kkReaderApi.getBookName()) || '';
      openQuoteModal(sel || 'Китоб беҳтарин дӯсти инсон аст.', bName, '');
    };
    bar.appendChild(btn);
    if (root.KKWhatsNew && root.KKWhatsNew.apply) root.KKWhatsNew.apply(bar);
  }

  function init() {
    if (typeof document === 'undefined') return;
    mountContestTracker();
    mountAliyaQuizzes();
    mountProfileTools();
    mountReaderQuoteButton();
  }

  var api = {
    CONTEST_PLANS: CONTEST_PLANS,
    toggleContestStep: toggleContestStep,
    getContestProgress: getContestProgress,
    getSavedQuizzes: getSavedQuizzes,
    saveQuizDeck: saveQuizDeck,
    deleteQuizDeck: deleteQuizDeck,
    dateKey: dateKey,
    logReadingMinutes: logReadingMinutes,
    getReadingLog: getReadingLog,
    getGoal: getGoal,
    setGoal: setGoal,
    computeStreak: computeStreak,
    createTeacherList: createTeacherList,
    getTeacherLists: getTeacherLists,
    encodeListSharePayload: encodeListSharePayload,
    decodeListSharePayload: decodeListSharePayload,
    renderQuoteCard: renderQuoteCard,
    generateCertificatePdf: generateCertificatePdf,
    openQuoteModal: openQuoteModal,
    openQrModal: openQrModal,
    init: init
  };

  root.KKStage4 = api;
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
    else init();
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
