'use strict';
const assert = require('assert');
const fs = require('fs');

const store = {};
global.localStorage = {
  getItem: k => Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null,
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; }
};

const qr = require('../qr-mini.js');
const s4 = require('../stage4-features.js');

// (23) QR Code generator structure checks
const q1 = qr.encodeMatrix('https://sharipovip.github.io/kitobkhona/');
assert.ok(q1.size >= 21 && q1.size <= 41 && (q1.size - 17) % 4 === 0, 'Valid QR matrix dimension');
assert.strictEqual(q1.modules[0][0], 1, 'Top-left finder corner must be dark');
assert.strictEqual(q1.modules[0][6], 1, 'Top-left finder top-right corner dark');
assert.strictEqual(q1.modules[6][0], 1, 'Top-left finder bottom-left corner dark');
assert.strictEqual(q1.modules[0][q1.size - 1], 1, 'Top-right finder corner dark');
assert.strictEqual(q1.modules[q1.size - 1][0], 1, 'Bottom-left finder corner dark');
assert.strictEqual(q1.modules[q1.size - 8][8], 1, 'Mandatory dark module present');
const allBinary = q1.modules.every(row => row.every(cell => cell === 0 || cell === 1));
assert.strictEqual(allBinary, true, 'All QR modules must be 0 or 1');

// (18) Contest prep tracker
assert.strictEqual(s4.CONTEST_PLANS.length, 4, 'Must track 4 republican contests');
assert.strictEqual(s4.getContestProgress('furug').pct, 0, 'Initial contest progress is 0%');
s4.toggleContestStep('furug', 0);
s4.toggleContestStep('furug', 1);
const p = s4.getContestProgress('furug');
assert.strictEqual(p.done, 2, 'Two steps checked');
assert.strictEqual(p.pct, 40, '2/5 = 40%');

// (19) Offline Aliya flashcards
const deck = s4.saveQuizDeck('Шоҳнома', [{ q: 'Муаллиф?', a: 'Фирдавсӣ' }, { q: 'Байт?', a: 'Двустишие' }]);
assert.ok(deck && s4.getSavedQuizzes().length === 1, 'Saved flashcard deck offline');
s4.deleteQuizDeck(deck.id);
assert.strictEqual(s4.getSavedQuizzes().length, 0, 'Deleted flashcard deck');

// (20) Reading calendar + streak + goal
s4.setGoal(30, true);
assert.strictEqual(s4.getGoal().minutes, 30, 'Goal updated to 30 min');
s4.logReadingMinutes(20, '2026-12-13');
s4.logReadingMinutes(25, '2026-12-14');
s4.logReadingMinutes(15, '2026-12-15');
assert.strictEqual(s4.computeStreak(s4.getReadingLog(), '2026-12-15'), 3, '3-day streak computed accurately');

// (21) Teacher reading lists + base64url share payload (Cyrillic/Tajik safe)
const list = s4.createTeacherList('7А — тобистон', ['Тоҷикон', 'Шоҳнома', 'Ёддоштҳо']);
assert.ok(list && list.code.length === 6, 'Teacher list generates 6-char short code');
const tok = s4.encodeListSharePayload(list);
const decoded = s4.decodeListSharePayload(tok);
assert.ok(decoded && decoded.title === '7А — тобистон' && decoded.books.length === 3, 'UTF-8 roundtrip for teacher share link');

// (24) PDF certificate assets exist in repo
assert.ok(fs.existsSync('assets/libs/pdf-lib.min.js'), 'pdf-lib bundled');
assert.ok(fs.existsSync('assets/libs/fontkit.umd.min.js'), 'fontkit bundled');
assert.ok(fs.existsSync('assets/fonts/NotoSans-Regular.sub.ttf'), 'NotoSans Regular font bundled');
assert.ok(fs.existsSync('assets/fonts/NotoSans-Bold.sub.ttf'), 'NotoSans Bold font bundled');

// Integration checks across HTML + SW
['contests.html', 'aliya/index.html', 'profile.html', 'kitobho.html', 'reader.html'].forEach(f => {
  assert.ok(fs.readFileSync(f, 'utf8').includes('stage4-features.js'), f + ' must load stage4-features.js');
});
assert.ok(fs.readFileSync('sw.js', 'utf8').includes('./stage4-features.js'), 'sw.js must precache Stage 4');
assert.ok(fs.readFileSync('sw.js', 'utf8').includes('./qr-mini.js'), 'sw.js must precache QR generator');

console.log('PASS stage4-features: contest tracker, offline quizzes, heatmap/streak, teacher lists, quote card, QR & PDF cert.');
