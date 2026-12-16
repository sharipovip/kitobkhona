/* Kitobkhona — Клиентская аудиокнига ONNX/WASM (facebook/mms-tts-tgk) + Web Speech Fallback.
 *
 * Архитектура:
 * - Нулевая зависимость от Hugging Face во время работы.
 * - Модель скачивается ТОЛЬКО по желанию пользователя из GitHub Releases ('tts-tg-v1')
 *   и навсегда хранится в отдельном Cache API 'kitobkhona-tts-onnx-v1'.
 * - При отсутствии пакета / ошибке / слабом устройстве — мгновенный fallback на Web Speech API
 *   с фонетическим адаптером для таджикских букв ҳ, қ, ҷ, ғ, ӯ, ӣ.
 * - 4 профиля тембра (Мужчина, Женщина, Девочка, Мальчик) через Web Audio pitch/EQ
 *   поверх одного диктора facebook/mms-tts-tgk (честно подписано в UI).
 * - 4 стиля чтения (Сказка, Рассказ, Стихи, Учебник), скорость 0.75×–1.5×,
 *   караоке-субтитры (клик для перехода), таймер сна (5/10/15/20/30 мин, своё число,
 *   конец страницы/главы) с плавным 10-секундным затуханием звука.
 */
(function (root) {
  'use strict';

  var CACHE_NAME = 'kitobkhona-tts-onnx-v1';
  var PREF_KEY = 'kk_tts_prefs_v1';
  var MODEL_RELEASE_BASE = 'https://github.com/sharipovip/kitobkhona/releases/download/tts-tg-v1/';
  var ORT_CDN_URL = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/ort.min.js';
  var MODEL_FILES = {
    int8: 'mms-tts-tgk-int8.onnx',
    fp16: 'mms-tts-tgk-fp16.onnx',
    vocab: 'vocab.json'
  };
  var FADE_OUT_MS = 10 * 1000;

  var VOICE_PRESETS = {
    male: { id: 'male', label: 'Мужчина', labelTg: 'Мард', pitch: 0.88, speechPitch: 0.82, eqLow: 5, eqHigh: -2 },
    female: { id: 'female', label: 'Женщина', labelTg: 'Зан', pitch: 1.04, speechPitch: 1.08, eqLow: -1, eqHigh: 2.5 },
    girl: { id: 'girl', label: 'Девочка', labelTg: 'Духтарча', pitch: 1.24, speechPitch: 1.32, eqLow: -4, eqHigh: 4 },
    boy: { id: 'boy', label: 'Мальчик', labelTg: 'Писарча', pitch: 1.15, speechPitch: 1.2, eqLow: -2.5, eqHigh: 2 }
  };

  var STYLE_PRESETS = {
    fairy: { id: 'fairy', label: 'Сказка', labelTg: 'Афсона', rateMult: 0.92, pauseMs: 520, gain: 1.0 },
    story: { id: 'story', label: 'Рассказ', labelTg: 'Ҳикоя', rateMult: 1.0, pauseMs: 360, gain: 1.0 },
    poetry: { id: 'poetry', label: 'Стихи', labelTg: 'Шеър', rateMult: 0.86, pauseMs: 680, gain: 1.05 },
    textbook: { id: 'textbook', label: 'Учебник', labelTg: 'Китоби дарсӣ', rateMult: 0.96, pauseMs: 420, gain: 1.0 }
  };

  var SPEED_OPTIONS = [0.75, 0.9, 1.0, 1.15, 1.25, 1.5];
  var TIMER_PRESETS = [5, 10, 15, 20, 30];

  var TAJIK_FALLBACK_MAP = {
    'ҳ': 'х', 'Ҳ': 'Х',
    'қ': 'к', 'Қ': 'К',
    'ҷ': 'дж', 'Ҷ': 'Дж',
    'ғ': 'г', 'Ғ': 'Г',
    'ӯ': 'у', 'Ӯ': 'У',
    'ӣ': 'и', 'Ӣ': 'И'
  };

  // ---------- Чистые утилиты (тестируются в Node) ----------
  function splitSentences(text) {
    var clean = String(text || '').replace(/\r/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    if (!clean) return [];
    var rawParts = clean.split(/(?<=[.!?…;])\s+|\n+/);
    var out = [];
    for (var i = 0; i < rawParts.length; i++) {
      var s = rawParts[i].trim();
      if (!s) continue;
      // Длинные строки режем по запятой для плавного караоке
      if (s.length > 220) {
        var sub = s.split(/(?<=,)\s+/);
        var buf = '';
        for (var j = 0; j < sub.length; j++) {
          if ((buf + ' ' + sub[j]).trim().length > 180 && buf) {
            out.push(buf.trim());
            buf = sub[j];
          } else {
            buf = (buf ? buf + ' ' : '') + sub[j];
          }
        }
        if (buf.trim()) out.push(buf.trim());
      } else {
        out.push(s);
      }
    }
    return out;
  }

  function tajikFallbackPhonetics(text) {
    return String(text || '').replace(/[ҳҲқҚҷҶғҒӯӮӣӢ]/g, function (ch) {
      return TAJIK_FALLBACK_MAP[ch] || ch;
    });
  }

  function encodeTextToIds(text, vocabObj) {
    var vocab = (vocabObj && vocabObj.vocab) ? vocabObj.vocab : (vocabObj || {});
    var addBlank = vocabObj && vocabObj.add_blank === false ? false : true;
    var blankId = (vocabObj && typeof vocabObj.blank_id === 'number') ? vocabObj.blank_id : 0;
    var lower = String(text || '').toLowerCase();
    var ids = addBlank ? [blankId] : [];
    for (var i = 0; i < lower.length; i++) {
      var ch = lower[i];
      if (Object.prototype.hasOwnProperty.call(vocab, ch)) {
        ids.push(Number(vocab[ch]));
        if (addBlank) ids.push(blankId);
      } else if (ch === ' ' && Object.prototype.hasOwnProperty.call(vocab, ' ')) {
        ids.push(Number(vocab[' ']));
        if (addBlank) ids.push(blankId);
      }
    }
    if (ids.length < 2) ids.push(blankId);
    return ids;
  }

  function computeSleepFade(remainingMs, fadeWindowMs) {
    var win = fadeWindowMs || FADE_OUT_MS;
    if (remainingMs == null || !isFinite(remainingMs)) return 1;
    if (remainingMs <= 0) return 0;
    if (remainingMs >= win) return 1;
    return Math.max(0, Math.min(1, remainingMs / win));
  }

  function formatTimer(ms) {
    if (ms == null || ms <= 0) return '';
    var totalSec = Math.ceil(ms / 1000);
    var m = Math.floor(totalSec / 60);
    var s = totalSec % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }

  function readPrefs() {
    try {
      var raw = root.localStorage && root.localStorage.getItem(PREF_KEY);
      var parsed = raw ? JSON.parse(raw) : {};
      return {
        voice: VOICE_PRESETS[parsed.voice] ? parsed.voice : 'female',
        style: STYLE_PRESETS[parsed.style] ? parsed.style : 'story',
        speed: SPEED_OPTIONS.indexOf(Number(parsed.speed)) >= 0 ? Number(parsed.speed) : 1.0,
        variant: parsed.variant === 'fp16' ? 'fp16' : 'int8',
        preferDevice: !!parsed.preferDevice
      };
    } catch (e) {
      return { voice: 'female', style: 'story', speed: 1.0, variant: 'int8', preferDevice: false };
    }
  }

  function writePrefs(p) {
    try {
      if (root.localStorage) root.localStorage.setItem(PREF_KEY, JSON.stringify(p));
    } catch (e) {}
  }

  // ---------- Состояние плеера ----------
  var state = {
    open: false,
    playing: false,
    paused: false,
    lines: [],
    lineIndex: 0,
    pageNum: 1,
    engine: 'device', // 'onnx' | 'device'
    prefs: readPrefs(),
    modelCached: false,
    modelSizeBytes: 0,
    downloading: false,
    downloadAbort: null,
    sleepMode: 'off', // 'off' | 'time' | 'page' | 'chapter'
    sleepEndAt: null,
    sleepTick: null,
    currentUtter: null,
    audioCtx: null,
    masterGain: null,
    activeSource: null,
    ortSession: null,
    vocab: null,
    prefetchCache: new Map(), // lineIndex -> Float32Array
    runToken: 0,
    ui: null
  };

  function markUsed() {
    try {
      if (root.KKWhatsNew && typeof root.KKWhatsNew.markSeen === 'function') {
        root.KKWhatsNew.markSeen('reader-tts');
      }
    } catch (e) {}
  }

  // ---------- Кэш модели kitobkhona-tts-onnx-v1 ----------
  async function inspectModelCache() {
    if (!root.caches) return { cached: false, bytes: 0, variant: state.prefs.variant };
    try {
      var cache = await root.caches.open(CACHE_NAME);
      var keys = await cache.keys();
      var total = 0;
      var hasModel = false;
      var hasVocab = false;
      var foundVariant = state.prefs.variant;
      for (var i = 0; i < keys.length; i++) {
        var u = keys[i].url || '';
        var resp = await cache.match(keys[i]);
        if (!resp) continue;
        var len = Number(resp.headers.get('content-length') || 0);
        if (!len) {
          try { len = (await resp.clone().blob()).size; } catch (e) {}
        }
        total += len;
        if (u.indexOf(MODEL_FILES.int8) >= 0) { hasModel = true; foundVariant = 'int8'; }
        if (u.indexOf(MODEL_FILES.fp16) >= 0) { hasModel = true; foundVariant = 'fp16'; }
        if (u.indexOf(MODEL_FILES.vocab) >= 0) hasVocab = true;
      }
      state.modelCached = hasModel && hasVocab;
      state.modelSizeBytes = total;
      return { cached: state.modelCached, bytes: total, variant: foundVariant };
    } catch (e) {
      return { cached: false, bytes: 0, variant: state.prefs.variant };
    }
  }

  async function deleteModelCache() {
    try {
      state.ortSession = null;
      state.vocab = null;
      state.prefetchCache.clear();
      if (root.caches) await root.caches.delete(CACHE_NAME);
      state.modelCached = false;
      state.modelSizeBytes = 0;
      state.engine = 'device';
      renderUI();
      notify('Офлайн-пакет голоса удалён');
    } catch (e) {
      notify('Не удалось удалить кэш голоса');
    }
  }

  async function downloadModelPack(variant) {
    var chosen = variant === 'fp16' ? 'fp16' : 'int8';
    if (!root.caches || !root.fetch) {
      notify('Браузер не поддерживает кэширование офлайн-голоса');
      return;
    }
    if (state.downloading) return;
    state.downloading = true;
    var ctrl = new AbortController();
    state.downloadAbort = ctrl;
    renderUI();
    updateDlProgress(0, 'Подготовка загрузки...');

    var files = [MODEL_FILES.vocab, MODEL_FILES[chosen]];
    var cache = await root.caches.open(CACHE_NAME);
    var totalDone = 0;
    var totalExpected = chosen === 'fp16' ? 68 * 1024 * 1024 : 36 * 1024 * 1024;

    try {
      for (var i = 0; i < files.length; i++) {
        var name = files[i];
        var reqUrl = MODEL_RELEASE_BASE + name;
        updateDlProgress((totalDone / totalExpected) * 100, 'Загрузка: ' + name);
        var resp = await root.fetch(reqUrl, { signal: ctrl.signal, mode: 'cors' });
        if (!resp.ok) throw new Error('HTTP ' + resp.status + ' (' + name + ')');
        var headerLen = Number(resp.headers.get('content-length') || 0);
        if (i === 1 && headerLen > 0) totalExpected = totalDone + headerLen;

        if (resp.body && resp.body.getReader) {
          var reader = resp.body.getReader();
          var chunks = [];
          while (true) {
            var step = await reader.read();
            if (step.done) break;
            chunks.push(step.value);
            totalDone += step.value.byteLength;
            var pct = Math.min(99, (totalDone / Math.max(1, totalExpected)) * 100);
            updateDlProgress(pct, (totalDone / (1024 * 1024)).toFixed(1) + ' МБ загружено…');
          }
          var blob = new Blob(chunks, { type: name.endsWith('.json') ? 'application/json' : 'application/octet-stream' });
          await cache.put(reqUrl, new Response(blob, {
            headers: { 'content-type': blob.type, 'content-length': String(blob.size) }
          }));
        } else {
          var ab = await resp.arrayBuffer();
          totalDone += ab.byteLength;
          await cache.put(reqUrl, new Response(ab, {
            headers: { 'content-length': String(ab.byteLength) }
          }));
        }
      }
      state.prefs.variant = chosen;
      state.prefs.preferDevice = false;
      writePrefs(state.prefs);
      await inspectModelCache();
      updateDlProgress(100, 'Готово! Офлайн-голос установлен');
      notify('Таджикский офлайн-голос сохранён на устройстве');
    } catch (e) {
      if (e && e.name === 'AbortError') {
        updateDlProgress(0, 'Загрузка отменена');
      } else {
        updateDlProgress(0, 'Не удалось скачать пакет (пока используйте голос устройства). Выпустите релиз tts-tg-v1 в GitHub Actions.');
      }
    } finally {
      state.downloading = false;
      state.downloadAbort = null;
      renderUI();
    }
  }

  function loadScriptOnce(src) {
    return new Promise(function (resolve, reject) {
      if (root.ort) { resolve(root.ort); return; }
      var s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = function () { resolve(root.ort); };
      s.onerror = function () { reject(new Error('ORT load failed')); };
      document.head.appendChild(s);
    });
  }

  async function ensureOnnxReady() {
    if (state.prefs.preferDevice || !state.modelCached) return false;
    if (state.ortSession && state.vocab) return true;
    try {
      await loadScriptOnce(ORT_CDN_URL);
      if (!root.ort || !root.ort.InferenceSession) return false;
      var cache = await root.caches.open(CACHE_NAME);
      var vocabResp = await cache.match(MODEL_RELEASE_BASE + MODEL_FILES.vocab);
      var modelUrl = MODEL_RELEASE_BASE + MODEL_FILES[state.prefs.variant];
      var modelResp = await cache.match(modelUrl);
      if (!modelResp) {
        modelUrl = MODEL_RELEASE_BASE + MODEL_FILES.int8;
        modelResp = await cache.match(modelUrl);
      }
      if (!vocabResp || !modelResp) return false;
      state.vocab = await vocabResp.json();
      var buf = await modelResp.arrayBuffer();
      if (root.ort.env && root.ort.env.wasm) {
        root.ort.env.wasm.numThreads = 1;
      }
      state.ortSession = await root.ort.InferenceSession.create(buf, { executionProviders: ['wasm'] });
      state.engine = 'onnx';
      return true;
    } catch (e) {
      console.warn('[KKReaderTTS] ONNX fallback to Web Speech API:', e);
      state.engine = 'device';
      return false;
    }
  }

  async function synthesizeOnnxLine(text) {
    if (!state.ortSession || !state.vocab) return null;
    var ids = encodeTextToIds(text, state.vocab);
    var inputIds = new root.ort.Tensor('int64', BigInt64Array.from(ids.map(BigInt)), [1, ids.length]);
    var mask = new root.ort.Tensor('int64', BigInt64Array.from(ids.map(function () { return 1n; })), [1, ids.length]);
    var out = await state.ortSession.run({ input_ids: inputIds, attention_mask: mask });
    var firstKey = Object.keys(out)[0];
    var wave = out[firstKey] && out[firstKey].data ? out[firstKey].data : null;
    return wave ? new Float32Array(wave) : null;
  }

  function prefetchNext(idx) {
    if (state.engine !== 'onnx' || !state.ortSession) return;
    if (idx >= state.lines.length || state.prefetchCache.has(idx)) return;
    if (state.prefetchCache.size > 4) state.prefetchCache.clear();
    var line = state.lines[idx];
    setTimeout(function () {
      synthesizeOnnxLine(line).then(function (pcm) {
        if (pcm) state.prefetchCache.set(idx, pcm);
      }).catch(function () {});
    }, 30);
  }

  // ---------- Web Audio API (тембры + fade-out таймера сна) ----------
  function ensureAudioCtx() {
    var AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return null;
    if (!state.audioCtx) {
      state.audioCtx = new AC();
      state.masterGain = state.audioCtx.createGain();
      state.masterGain.gain.value = 1;
      state.masterGain.connect(state.audioCtx.destination);
    }
    if (state.audioCtx.state === 'suspended') {
      state.audioCtx.resume().catch(function () {});
    }
    return state.audioCtx;
  }

  function playPcmLine(pcm, token) {
    return new Promise(function (resolve) {
      var ctx = ensureAudioCtx();
      if (!ctx || !pcm || !pcm.length) { resolve(false); return; }
      var sr = (state.vocab && Number(state.vocab.sample_rate)) || 16000;
      var buf = ctx.createBuffer(1, pcm.length, sr);
      buf.copyToChannel(pcm, 0);

      var src = ctx.createBufferSource();
      src.buffer = buf;

      var vPreset = VOICE_PRESETS[state.prefs.voice] || VOICE_PRESETS.female;
      var sPreset = STYLE_PRESETS[state.prefs.style] || STYLE_PRESETS.story;
      src.playbackRate.value = Math.max(0.5, Math.min(2.2, state.prefs.speed * sPreset.rateMult * vPreset.pitch));

      var low = ctx.createBiquadFilter();
      low.type = 'lowshelf';
      low.frequency.value = 260;
      low.gain.value = vPreset.eqLow;

      var high = ctx.createBiquadFilter();
      high.type = 'highshelf';
      high.frequency.value = 2400;
      high.gain.value = vPreset.eqHigh;

      src.connect(low);
      low.connect(high);
      high.connect(state.masterGain);

      state.activeSource = src;
      src.onended = function () {
        if (state.activeSource === src) state.activeSource = null;
        resolve(token === state.runToken);
      };
      src.start();
    });
  }

  function pickDeviceVoice() {
    if (!root.speechSynthesis) return null;
    var voices = root.speechSynthesis.getVoices() || [];
    var tg = voices.find(function (v) { return /^tg/i.test(v.lang); });
    if (tg) return { voice: tg, isTajik: true };
    var ru = voices.find(function (v) { return /^ru/i.test(v.lang); });
    if (ru) return { voice: ru, isTajik: false };
    return voices[0] ? { voice: voices[0], isTajik: /^tg/i.test(voices[0].lang) } : null;
  }

  function playDeviceLine(text, token) {
    return new Promise(function (resolve) {
      if (!root.speechSynthesis || !root.SpeechSynthesisUtterance) {
        notify('Синтез речи недоступен в этом браузере');
        resolve(false);
        return;
      }
      var picked = pickDeviceVoice();
      var speakText = (picked && picked.isTajik) ? text : tajikFallbackPhonetics(text);
      var utter = new root.SpeechSynthesisUtterance(speakText);
      var vPreset = VOICE_PRESETS[state.prefs.voice] || VOICE_PRESETS.female;
      var sPreset = STYLE_PRESETS[state.prefs.style] || STYLE_PRESETS.story;
      if (picked && picked.voice) {
        utter.voice = picked.voice;
        utter.lang = picked.voice.lang;
      } else {
        utter.lang = 'ru-RU';
      }
      utter.rate = Math.max(0.5, Math.min(2.0, state.prefs.speed * sPreset.rateMult));
      utter.pitch = Math.max(0.5, Math.min(2.0, vPreset.speechPitch));

      if (state.sleepMode === 'time' && state.sleepEndAt) {
        utter.volume = computeSleepFade(state.sleepEndAt - Date.now(), FADE_OUT_MS);
      } else {
        utter.volume = 1;
      }

      state.currentUtter = utter;
      utter.onend = function () {
        if (state.currentUtter === utter) state.currentUtter = null;
        resolve(token === state.runToken);
      };
      utter.onerror = function () {
        if (state.currentUtter === utter) state.currentUtter = null;
        resolve(false);
      };
      try { root.speechSynthesis.speak(utter); } catch (e) { resolve(false); }
    });
  }

  // ---------- Извлечение текста текущей страницы книги ----------
  async function extractCurrentBookText() {
    var api = root.__kkReaderApi || {};
    var pdfObj = typeof api.getPdf === 'function' ? api.getPdf() : root.pdf;
    var curPage = typeof api.getPage === 'function' ? Number(api.getPage() || 1) : Number(root.page || 1);
    // 1. PDF
    if (pdfObj && curPage > 0) {
      try {
        var pg = await pdfObj.getPage(curPage);
        var tc = await pg.getTextContent();
        state.pageNum = curPage;
        return tc.items.map(function (x) { return x.str; }).join(' ');
      } catch (e) {}
    }
    // 2. EPUB (внутри iframe)
    var epubIfr = document.querySelector('.epub-host iframe');
    if (epubIfr) {
      try {
        var bodyTxt = epubIfr.contentDocument && epubIfr.contentDocument.body && epubIfr.contentDocument.body.innerText;
        if (bodyTxt && bodyTxt.trim()) return bodyTxt;
      } catch (e) {}
    }
    // 3. FB2 / DOCX / TXT
    var scrollWrap = root.__kkScrollWrap || document.querySelector('.book-scroll');
    if (scrollWrap && scrollWrap.innerText && scrollWrap.innerText.trim()) {
      return scrollWrap.innerText;
    }
    return '';
  }

  async function loadLinesFromBook(resetIdx) {
    var txt = await extractCurrentBookText();
    var lines = splitSentences(txt);
    state.lines = lines;
    if (resetIdx) state.lineIndex = 0;
    else if (state.lineIndex >= lines.length) state.lineIndex = 0;
    state.prefetchCache.clear();
    renderUI();
    return lines;
  }

  // ---------- Управление воспроизведением ----------
  function stopAudioOnly() {
    state.runToken++;
    try { if (state.activeSource) { state.activeSource.stop(); state.activeSource = null; } } catch (e) {}
    try { if (root.speechSynthesis) root.speechSynthesis.cancel(); } catch (e) {}
    state.currentUtter = null;
  }

  function stopPlayback() {
    stopAudioOnly();
    state.playing = false;
    state.paused = false;
    if (state.masterGain && state.audioCtx) {
      state.masterGain.gain.setValueAtTime(1, state.audioCtx.currentTime);
    }
    renderUI();
  }

  async function startPlayback(fromIndex) {
    markUsed();
    if (typeof fromIndex === 'number') state.lineIndex = Math.max(0, fromIndex);
    if (!state.lines.length) await loadLinesFromBook(false);
    if (!state.lines.length) {
      notify('На этой странице не найден текстовый слой');
      return;
    }
    stopAudioOnly();
    state.playing = true;
    state.paused = false;
    var token = ++state.runToken;

    await ensureOnnxReady();
    renderUI();
    runLoop(token);
  }

  async function runLoop(token) {
    while (token === state.runToken && state.playing && !state.paused) {
      if (state.sleepMode === 'time' && state.sleepEndAt && Date.now() >= state.sleepEndAt) {
        clearSleepTimer();
        stopPlayback();
        notify('Таймер сна: чтение остановлено');
        return;
      }
      if (state.lineIndex >= state.lines.length) {
        if (state.sleepMode === 'page' || state.sleepMode === 'chapter') {
          clearSleepTimer();
          stopPlayback();
          notify('Таймер сна: конец ' + (state.sleepMode === 'page' ? 'страницы' : 'главы'));
          return;
        }
        // Автопереход на следующую страницу
        var rApi = root.__kkReaderApi || {};
        var curP = typeof rApi.getPage === 'function' ? Number(rApi.getPage() || 0) : Number(root.page || 0);
        var totP = typeof rApi.getPages === 'function' ? Number(rApi.getPages() || 0) : Number(root.pages || 0);
        var turnFn = typeof rApi.turnPage === 'function' ? rApi.turnPage : root.turnPage;
        if (typeof turnFn === 'function' && curP > 0 && totP > 0 && curP < totP) {
          turnFn(1);
          await new Promise(function (r) { setTimeout(r, 420); });
          var nextLines = await loadLinesFromBook(true);
          if (!nextLines.length || token !== state.runToken) break;
          continue;
        }
        stopPlayback();
        return;
      }

      renderUI();
      var idx = state.lineIndex;
      var line = state.lines[idx];
      var sPreset = STYLE_PRESETS[state.prefs.style] || STYLE_PRESETS.story;
      var ok = false;

      if (state.engine === 'onnx' && state.ortSession) {
        prefetchNext(idx + 1);
        var pcm = state.prefetchCache.get(idx);
        if (pcm) state.prefetchCache.delete(idx);
        else {
          try { pcm = await synthesizeOnnxLine(line); } catch (e) { pcm = null; }
        }
        if (token !== state.runToken) return;
        if (pcm && pcm.length) ok = await playPcmLine(pcm, token);
        else {
          state.engine = 'device';
          ok = await playDeviceLine(line, token);
        }
      } else {
        ok = await playDeviceLine(line, token);
      }

      if (token !== state.runToken || !state.playing) return;
      if (!ok) { stopPlayback(); return; }
      state.lineIndex = idx + 1;
      await new Promise(function (r) { setTimeout(r, sPreset.pauseMs); });
    }
  }

  function togglePlay() {
    if (state.playing && !state.paused) {
      stopAudioOnly();
      state.paused = true;
      state.playing = false;
      renderUI();
    } else {
      startPlayback(state.lineIndex);
    }
  }

  // ---------- Таймер сна + 10s fade-out ----------
  function clearSleepTimer() {
    state.sleepMode = 'off';
    state.sleepEndAt = null;
    if (state.sleepTick) { clearInterval(state.sleepTick); state.sleepTick = null; }
    if (state.masterGain && state.audioCtx) {
      try { state.masterGain.gain.setValueAtTime(1, state.audioCtx.currentTime); } catch (e) {}
    }
    renderUI();
  }

  function setSleepMinutes(mins) {
    clearSleepTimer();
    var m = Math.max(1, Math.min(180, parseInt(mins, 10) || 0));
    if (!m) return;
    state.sleepMode = 'time';
    state.sleepEndAt = Date.now() + m * 60 * 1000;
    state.sleepTick = setInterval(function () {
      var left = state.sleepEndAt - Date.now();
      var gainVal = computeSleepFade(left, FADE_OUT_MS);
      if (state.masterGain && state.audioCtx) {
        try { state.masterGain.gain.setValueAtTime(gainVal, state.audioCtx.currentTime); } catch (e) {}
      }
      if (left <= 0) {
        clearSleepTimer();
        stopPlayback();
        notify('Таймер сна: спокойной ночи!');
        return;
      }
      updateTimerLabel();
    }, 500);
    renderUI();
  }

  function setSleepBoundary(kind) {
    clearSleepTimer();
    state.sleepMode = kind === 'chapter' ? 'chapter' : 'page';
    renderUI();
  }

  function notify(msg) {
    if (typeof root.toast === 'function') root.toast(msg);
  }

  // ---------- UI ----------
  function buildUI() {
    if (state.ui || typeof document === 'undefined') return state.ui;

    var mini = document.createElement('div');
    mini.className = 'kk-tts-mini';
    mini.id = 'kkTtsMini';
    mini.innerHTML =
      '<button class="kk-tts-mini-btn play" id="kkTtsMiniPlay" aria-label="Пуск/пауза">▶</button>' +
      '<div class="kk-tts-mini-meta" id="kkTtsMiniOpen">' +
        '<div class="kk-tts-mini-line" id="kkTtsMiniLine">Аудиокнига готова</div>' +
        '<div class="kk-tts-mini-sub"><span id="kkTtsMiniEngine">Голос</span><span id="kkTtsMiniTimer" class="kk-tts-timer-pill"></span></div>' +
        '<div class="kk-tts-mini-progress"><i id="kkTtsMiniBar"></i></div>' +
      '</div>' +
      '<button class="kk-tts-mini-btn" id="kkTtsMiniStop" aria-label="Стоп">✕</button>';
    document.body.appendChild(mini);

    var modal = document.createElement('div');
    modal.className = 'kk-tts-modal';
    modal.id = 'kkTtsModal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-label', 'Аудиокнига и озвучка');
    modal.innerHTML =
      '<div class="kk-tts-sheet">' +
        '<div class="kk-tts-head">' +
          '<div class="kk-tts-title">🎧 Аудиокнига <span class="kk-tts-badge-engine" id="kkTtsEngineBadge">Web Speech</span></div>' +
          '<button class="kk-tts-close" id="kkTtsClose" aria-label="Закрыть">✕</button>' +
        '</div>' +
        '<div class="kk-tts-subs" id="kkTtsSubs"><div class="kk-tts-note">Нажмите ▶ для чтения текущей страницы.</div></div>' +
        '<div class="kk-tts-transport">' +
          '<button class="kk-tts-tbtn" id="kkTtsPrev" aria-label="Предыдущая строка">⏮</button>' +
          '<button class="kk-tts-tbtn primary" id="kkTtsPlay" aria-label="Пуск/пауза">▶</button>' +
          '<button class="kk-tts-tbtn" id="kkTtsNext" aria-label="Следующая строка">⏭</button>' +
          '<button class="kk-tts-tbtn" id="kkTtsReload" title="Перечитать страницу" aria-label="Обновить текст">↻</button>' +
        '</div>' +
        '<div class="kk-tts-section">' +
          '<div class="kk-tts-label">Голос (тембр поверх facebook/mms-tts-tgk)</div>' +
          '<div class="kk-tts-chips" id="kkTtsVoices">' +
            Object.keys(VOICE_PRESETS).map(function (k) {
              var v = VOICE_PRESETS[k];
              return '<button class="kk-tts-chip" data-voice="' + k + '">' + v.label + '</button>';
            }).join('') +
          '</div>' +
        '</div>' +
        '<div class="kk-tts-section">' +
          '<div class="kk-tts-label">Стиль чтения</div>' +
          '<div class="kk-tts-chips" id="kkTtsStyles">' +
            Object.keys(STYLE_PRESETS).map(function (k) {
              var st = STYLE_PRESETS[k];
              return '<button class="kk-tts-chip" data-style="' + k + '">' + st.label + '</button>';
            }).join('') +
          '</div>' +
        '</div>' +
        '<div class="kk-tts-section">' +
          '<div class="kk-tts-label">Скорость</div>' +
          '<div class="kk-tts-chips" id="kkTtsSpeeds">' +
            SPEED_OPTIONS.map(function (sp) {
              return '<button class="kk-tts-chip" data-speed="' + sp + '">' + sp + '×</button>';
            }).join('') +
          '</div>' +
        '</div>' +
        '<div class="kk-tts-section">' +
          '<div class="kk-tts-label">Таймер сна <span id="kkTtsTimerLabel" class="kk-tts-timer-pill"></span></div>' +
          '<div class="kk-tts-chips" id="kkTtsTimers">' +
            '<button class="kk-tts-chip" data-timer="off">Выкл</button>' +
            TIMER_PRESETS.map(function (m) {
              return '<button class="kk-tts-chip" data-timer="' + m + '">' + m + ' мин</button>';
            }).join('') +
            '<button class="kk-tts-chip" data-timer="page">Конец стр.</button>' +
            '<button class="kk-tts-chip" data-timer="chapter">Конец главы</button>' +
          '</div>' +
          '<div class="kk-tts-custom-timer">' +
            '<span>Своё время (мин):</span>' +
            '<input type="number" id="kkTtsCustomMin" min="1" max="180" placeholder="25">' +
            '<button class="kk-tts-chip" id="kkTtsCustomApply">Задать</button>' +
            '<span>(fade-out 10 сек)</span>' +
          '</div>' +
        '</div>' +
        '<div class="kk-tts-dl" id="kkTtsPackBox">' +
          '<div class="kk-tts-label">Офлайн-голос таджикский (ONNX/WASM)</div>' +
          '<div class="kk-tts-note" id="kkTtsPackStatus">Проверка кэша...</div>' +
          '<div class="kk-tts-bar"><i id="kkTtsDlBar"></i></div>' +
          '<div class="kk-tts-dl-actions" id="kkTtsPackActions"></div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(modal);

    // Events
    modal.addEventListener('click', function (e) { if (e.target === modal) closePlayer(); });
    modal.querySelector('#kkTtsClose').addEventListener('click', closePlayer);
    modal.querySelector('#kkTtsPlay').addEventListener('click', togglePlay);
    modal.querySelector('#kkTtsPrev').addEventListener('click', function () { startPlayback(Math.max(0, state.lineIndex - 1)); });
    modal.querySelector('#kkTtsNext').addEventListener('click', function () { startPlayback(Math.min(Math.max(0, state.lines.length - 1), state.lineIndex + 1)); });
    modal.querySelector('#kkTtsReload').addEventListener('click', function () { loadLinesFromBook(true); });

    mini.querySelector('#kkTtsMiniPlay').addEventListener('click', togglePlay);
    mini.querySelector('#kkTtsMiniOpen').addEventListener('click', openPlayer);
    mini.querySelector('#kkTtsMiniStop').addEventListener('click', function () { stopPlayback(); mini.classList.remove('open'); });

    modal.querySelectorAll('[data-voice]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.prefs.voice = btn.getAttribute('data-voice');
        writePrefs(state.prefs);
        renderUI();
      });
    });
    modal.querySelectorAll('[data-style]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.prefs.style = btn.getAttribute('data-style');
        writePrefs(state.prefs);
        renderUI();
      });
    });
    modal.querySelectorAll('[data-speed]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.prefs.speed = Number(btn.getAttribute('data-speed'));
        writePrefs(state.prefs);
        renderUI();
      });
    });
    modal.querySelectorAll('[data-timer]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var val = btn.getAttribute('data-timer');
        if (val === 'off') clearSleepTimer();
        else if (val === 'page' || val === 'chapter') setSleepBoundary(val);
        else setSleepMinutes(Number(val));
      });
    });
    modal.querySelector('#kkTtsCustomApply').addEventListener('click', function () {
      var val = Number(modal.querySelector('#kkTtsCustomMin').value || 0);
      if (val >= 1) setSleepMinutes(val);
    });

    state.ui = { modal: modal, mini: mini };
    return state.ui;
  }

  function updateDlProgress(pct, text) {
    if (!state.ui) return;
    var bar = state.ui.modal.querySelector('#kkTtsDlBar');
    var st = state.ui.modal.querySelector('#kkTtsPackStatus');
    if (bar) bar.style.width = Math.max(0, Math.min(100, pct)) + '%';
    if (st && text) st.textContent = text;
  }

  function updateTimerLabel() {
    if (!state.ui) return;
    var txt = '';
    if (state.sleepMode === 'time' && state.sleepEndAt) txt = '⏱ ' + formatTimer(state.sleepEndAt - Date.now());
    else if (state.sleepMode === 'page') txt = '⏱ Конец стр.';
    else if (state.sleepMode === 'chapter') txt = '⏱ Конец главы';
    var l1 = state.ui.modal.querySelector('#kkTtsTimerLabel');
    var l2 = state.ui.mini.querySelector('#kkTtsMiniTimer');
    if (l1) l1.textContent = txt;
    if (l2) l2.textContent = txt;
  }

  function renderUI() {
    if (!state.ui) return;
    var modal = state.ui.modal;
    var mini = state.ui.mini;
    modal.classList.toggle('open', state.open);
    mini.classList.toggle('open', !state.open && (state.playing || state.paused));

    var engLabel = state.engine === 'onnx' && state.modelCached ? 'ONNX Тадж. (офлайн)' : 'Голос устройства';
    modal.querySelector('#kkTtsEngineBadge').textContent = engLabel;
    mini.querySelector('#kkTtsMiniEngine').textContent = engLabel;

    var playIcon = state.playing ? '⏸' : '▶';
    modal.querySelector('#kkTtsPlay').textContent = playIcon;
    mini.querySelector('#kkTtsMiniPlay').textContent = playIcon;

    var pct = state.lines.length ? Math.round(((state.lineIndex + 1) / state.lines.length) * 100) : 0;
    mini.querySelector('#kkTtsMiniBar').style.width = pct + '%';
    mini.querySelector('#kkTtsMiniLine').textContent = state.lines[state.lineIndex] || 'Аудиокнига готова';

    var subs = modal.querySelector('#kkTtsSubs');
    if (state.lines.length) {
      subs.innerHTML = state.lines.map(function (ln, i) {
        var esc = ln.replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]); });
        return '<div class="kk-tts-line' + (i === state.lineIndex ? ' active' : '') + '" data-line="' + i + '">' + esc + '</div>';
      }).join('');
      subs.querySelectorAll('[data-line]').forEach(function (el) {
        el.addEventListener('click', function () {
          startPlayback(Number(el.getAttribute('data-line')));
        });
      });
      var activeEl = subs.querySelector('.kk-tts-line.active');
      if (activeEl && activeEl.scrollIntoView) activeEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }

    modal.querySelectorAll('[data-voice]').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-voice') === state.prefs.voice); });
    modal.querySelectorAll('[data-style]').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-style') === state.prefs.style); });
    modal.querySelectorAll('[data-speed]').forEach(function (b) { b.classList.toggle('active', Number(b.getAttribute('data-speed')) === state.prefs.speed); });
    updateTimerLabel();

    var packSt = modal.querySelector('#kkTtsPackStatus');
    var packAct = modal.querySelector('#kkTtsPackActions');
    if (!state.downloading) {
      if (state.modelCached) {
        packSt.textContent = 'Установлено на устройстве (' + (state.modelSizeBytes / (1024 * 1024)).toFixed(1) + ' МБ) · кэш: ' + CACHE_NAME + '. Работает офлайн и без Hugging Face.';
        packAct.innerHTML =
          '<button class="kk-tts-btn-ghost" id="kkTtsUseOnnx">Использовать ONNX</button>' +
          '<button class="kk-tts-btn-ghost" id="kkTtsUseDev">Голос устройства</button>' +
          '<button class="kk-tts-btn-danger" id="kkTtsDelPack">Удалить пакет</button>';
        packAct.querySelector('#kkTtsUseOnnx').onclick = function () { state.prefs.preferDevice = false; writePrefs(state.prefs); state.engine = 'onnx'; renderUI(); };
        packAct.querySelector('#kkTtsUseDev').onclick = function () { state.prefs.preferDevice = true; writePrefs(state.prefs); state.engine = 'device'; renderUI(); };
        packAct.querySelector('#kkTtsDelPack').onclick = deleteModelCache;
      } else {
        packSt.textContent = 'Ещё не скачано. Выберите INT8 (~35 МБ, рекомендуется) или используйте голос устройства.';
        packAct.innerHTML =
          '<button class="kk-tts-btn-gold" id="kkTtsDlInt8">Скачать INT8 (~35 МБ)</button>' +
          '<button class="kk-tts-btn-ghost" id="kkTtsDlFp16">FP16 (~68 МБ)</button>' +
          '<button class="kk-tts-btn-ghost" id="kkTtsUseDev2">Голос устройства</button>';
        packAct.querySelector('#kkTtsDlInt8').onclick = function () { downloadModelPack('int8'); };
        packAct.querySelector('#kkTtsDlFp16').onclick = function () { downloadModelPack('fp16'); };
        packAct.querySelector('#kkTtsUseDev2').onclick = function () { state.prefs.preferDevice = true; writePrefs(state.prefs); notify('Используется голос устройства'); renderUI(); };
      }
    } else {
      packAct.innerHTML = '<button class="kk-tts-btn-danger" id="kkTtsDlCancel">Отменить загрузку</button>';
      packAct.querySelector('#kkTtsDlCancel').onclick = function () {
        if (state.downloadAbort) state.downloadAbort.abort();
      };
    }
  }

  async function openPlayer() {
    markUsed();
    buildUI();
    state.open = true;
    await inspectModelCache();
    await loadLinesFromBook(false);
    renderUI();
  }

  function closePlayer() {
    state.open = false;
    renderUI();
  }

  function mountTopBarButton() {
    if (typeof document === 'undefined' || document.getElementById('kkTtsTopBtn')) return;
    var bar = document.getElementById('topBar');
    if (!bar) return;
    var btn = document.createElement('button');
    btn.id = 'kkTtsTopBtn';
    btn.type = 'button';
    btn.className = 'top-btn kk-tts-fab';
    btn.setAttribute('aria-label', 'Аудиокнига');
    btn.setAttribute('data-whats-new', 'reader-tts');
    btn.title = 'Аудиокнига (озвучка)';
    btn.textContent = '🎧';
    btn.addEventListener('click', openPlayer);
    var notesBtn = document.getElementById('notesBtn');
    if (notesBtn && notesBtn.parentNode === bar) bar.insertBefore(btn, notesBtn);
    else bar.appendChild(btn);
    if (root.KKWhatsNew && typeof root.KKWhatsNew.apply === 'function') {
      root.KKWhatsNew.apply(bar);
    }
  }

  var api = {
    CACHE_NAME: CACHE_NAME,
    MODEL_RELEASE_BASE: MODEL_RELEASE_BASE,
    VOICE_PRESETS: VOICE_PRESETS,
    STYLE_PRESETS: STYLE_PRESETS,
    SPEED_OPTIONS: SPEED_OPTIONS,
    TIMER_PRESETS: TIMER_PRESETS,
    FADE_OUT_MS: FADE_OUT_MS,
    splitSentences: splitSentences,
    tajikFallbackPhonetics: tajikFallbackPhonetics,
    encodeTextToIds: encodeTextToIds,
    computeSleepFade: computeSleepFade,
    formatTimer: formatTimer,
    openPlayer: openPlayer,
    closePlayer: closePlayer,
    togglePlay: togglePlay,
    stopPlayback: stopPlayback,
    setSleepMinutes: setSleepMinutes,
    setSleepBoundary: setSleepBoundary,
    clearSleepTimer: clearSleepTimer,
    inspectModelCache: inspectModelCache,
    deleteModelCache: deleteModelCache,
    mountTopBarButton: mountTopBarButton
  };

  root.KKReaderTTS = api;
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountTopBarButton, { once: true });
    else mountTopBarButton();
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
