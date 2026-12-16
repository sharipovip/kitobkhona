'use strict';
const assert = require('assert');
const fs = require('fs');

// Minimal localStorage stub for Node
const store = {};
global.localStorage = {
  getItem: k => Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null,
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; }
};

const tts = require('../reader-tts-onnx.js');
const enh = require('../reader-enhancements.js');

// --- TTS (10) ---
assert.strictEqual(tts.CACHE_NAME, 'kitobkhona-tts-onnx-v1', 'TTS cache must use isolated cache name');
assert.ok(!/huggingface\.co/i.test(tts.MODEL_RELEASE_BASE), 'TTS runtime must NOT depend on Hugging Face');
assert.ok(/github\.com\/sharipovip\/kitobkhona\/releases/.test(tts.MODEL_RELEASE_BASE), 'TTS model must load from GitHub Releases');
assert.deepStrictEqual(Object.keys(tts.VOICE_PRESETS).sort(), ['boy', 'female', 'girl', 'male'], 'Must have 4 voice presets');
assert.deepStrictEqual(Object.keys(tts.STYLE_PRESETS).sort(), ['fairy', 'poetry', 'story', 'textbook'], 'Must have 4 reading styles');
assert.deepStrictEqual(tts.TIMER_PRESETS, [5, 10, 15, 20, 30], 'Sleep timer must include 5,10,15,20,30 min');
assert.strictEqual(tts.FADE_OUT_MS, 10000, 'Fade-out window must be 10 seconds');

const sents = tts.splitSentences('Салом! Китоб дӯсти инсон аст. Ҳар саҳифа қиссаи нав мекушояд?\nБале, албатта.');
assert.strictEqual(sents.length, 4, 'Should split into 4 Tajik sentences');

const phon = tts.tajikFallbackPhonetics('Ҳамкорӣ, қисса, ҷаҳон, ғайрат, ӯҳдадорӣ, ӣстиқлол');
assert.ok(!/[ҳҲқҚҷҶғҒӯӮӣӢ]/.test(phon), 'Fallback phonetics must replace special Tajik letters');
assert.ok(phon.includes('Хамкори') && phon.includes('кисса') && phon.includes('джахон'), 'Phonetics mapping sanity');

const ids = tts.encodeTextToIds('са', { add_blank: true, blank_id: 0, vocab: { 'с': 5, 'а': 2 } });
assert.deepStrictEqual(ids, [0, 5, 0, 2, 0], 'VITS tokenizer must interleave blanks');

assert.strictEqual(tts.computeSleepFade(15000, 10000), 1, 'Before fade window gain=1');
assert.strictEqual(tts.computeSleepFade(5000, 10000), 0.5, 'Halfway fade gain=0.5');
assert.strictEqual(tts.computeSleepFade(0, 10000), 0, 'At end gain=0');
assert.strictEqual(tts.formatTimer(125000), '2:05', 'Timer formatting mm:ss');

// --- Enhancements (7, 8, 9, 11, 12) ---
assert.strictEqual(enh.sanitizeFb2BinarySrc('image/svg+xml', 'PHN2Zz4='), '', 'Must block SVG data URI in FB2');
assert.strictEqual(enh.sanitizeFb2BinarySrc('text/html', 'PHNjcmlwdD4='), '', 'Must block HTML data URI in FB2');
assert.strictEqual(enh.sanitizeFb2BinarySrc('image/png', 'iVBORw0K!!!'), 'data:image/png;base64,iVBORw0K', 'Must allow PNG and strip non-base64 chars');
assert.strictEqual(enh.sanitizeFb2BinarySrc('image/jpg', 'AAAA\nBBBB'), 'data:image/jpeg;base64,AAAABBBB', 'Must normalize image/jpg');

const w1 = enh.lookupWord('Маърифат');
assert.ok(w1 && w1.source === 'local' && /Просвещение/.test(w1.definition), 'Local dictionary lookup for маърифат');
const w2 = enh.lookupWord('китобҳо');
assert.ok(w2 && w2.source === 'local-stem' && w2.root === 'китоб', 'Suffix stemming for китобҳо');
const w3 = enh.lookupWord('неизвестноеслово123');
assert.ok(w3 && w3.source === 'missing', 'Missing word must return helpful fallback');

const matches = enh.findAllMatchesInText('Китоб дӯсти ман аст. Ин китоб хуб аст, китоб!', 'китоб');
assert.strictEqual(matches.length, 3, 'Must find ALL occurrences on a page');

assert.deepStrictEqual(enh.HIGHLIGHT_COLORS, ['yellow', 'green', 'blue', 'pink'], 'Must support 4 highlight colors');
const m1 = enh.addMark({ kind: 'highlight', color: 'green', page: 7, text: 'Дониш андар дил чароғи равшан аст' }, 'book-test');
assert.strictEqual(enh.getBookMarks('book-test').length, 1, 'Should save mark to localStorage');
assert.strictEqual(enh.getBookMarks('book-test')[0].color, 'green', 'Highlight color preserved');
enh.removeMark(m1.id, 'book-test');
assert.strictEqual(enh.getBookMarks('book-test').length, 0, 'Should delete mark cleanly');

// --- Integration checks against reader.html & build workflow ---
const readerHtml = fs.readFileSync('reader.html', 'utf8');
assert.ok(readerHtml.includes("const READER_THEMES = ['light', 'dark'];"), 'Must keep READER_THEMES intact');
assert.ok(readerHtml.includes("fmt === 'fb2zip'"), 'reader.html must handle .fb2.zip');
assert.ok(readerHtml.includes('mountEpubToc'), 'reader.html must wire EPUB TOC');
assert.ok(readerHtml.includes('window.__kkReaderApi'), 'reader.html must expose __kkReaderApi bridge');
assert.ok(readerHtml.includes('reader-tts-onnx.js'), 'reader.html must load TTS player');
assert.ok(readerHtml.includes('reader-enhancements.js'), 'reader.html must load reader enhancements');

const wf = fs.readFileSync('scripts/workflows/build-tts-model.yml', 'utf8');
assert.ok(wf.includes('workflow_dispatch') && wf.includes('tts-tg-v1') && wf.includes('build_tts_onnx.py'), 'TTS Action workflow template must be wired');

const sw = fs.readFileSync('sw.js', 'utf8');
assert.ok(sw.includes('./reader-tts-onnx.js') && sw.includes('./reader-enhancements.js'), 'sw.js must precache Stage 2 reader modules');

console.log('PASS stage2-reader: ONNX/WASM TTS, Web Speech fallback, 4-color highlights, search, eye comfort, dictionary, FB2/EPUB upgrades.');
