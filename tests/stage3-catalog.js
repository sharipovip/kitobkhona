'use strict';
const assert = require('assert');
const fs = require('fs');

const store = {};
global.localStorage = {
  getItem: k => Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null,
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; }
};

const cat = require('../catalog-enhancements.js');

const sample = [
  { id: '1', name: 'Алгебра синфи 8', author: 'А. Қодиров', category: 'Математика', sub: 'синфи 8', url: 'https://example.com/a.pdf' },
  { id: '2', name: 'Геометрия синфи 8', author: 'А. Қодиров', category: 'Математика', sub: 'синфи 8', url: 'https://example.com/b.epub' },
  { id: '3', name: 'Фурӯғи субҳи доноӣ — рӯйхати асарҳо', author: 'Ҷамъоварӣ', category: 'Озмун', url: 'https://example.com/c.fb2.zip' },
  { id: '4', name: 'English Grammar 5', author: 'Murphy', category: 'English', url: 'https://example.com/d.docx' }
];

// (13) Inference + filtering
assert.strictEqual(cat.inferFormat(sample[2]), 'fb2', '.fb2.zip maps to fb2');
assert.strictEqual(cat.inferClass(sample[0]), '8', 'Detects Tajik синфи 8');
assert.strictEqual(cat.inferLang(sample[3]), 'en', 'Detects English book');
assert.strictEqual(cat.inferContest(sample[2]), 'furug', 'Detects Furug contest');

assert.strictEqual(cat.filterBooks(sample, { grade: '8' }).length, 2, 'Grade 8 filter');
assert.strictEqual(cat.filterBooks(sample, { format: 'epub' }).length, 1, 'EPUB format filter');
assert.strictEqual(cat.filterBooks(sample, { contest: 'furug' }).length, 1, 'Contest filter');
assert.strictEqual(cat.filterBooks(sample, { offlineOnly: true }, new Set(['https://example.com/a.pdf'])).length, 1, 'Offline-only filter');

// (14) Personal shelves
cat.addToShelf('reading', sample[0]);
assert.strictEqual(cat.getShelves().reading.length, 1, 'Book added to reading shelf');
cat.addToShelf('done', sample[0]);
assert.strictEqual(cat.getShelves().reading.length, 0, 'Moved out of reading into done');
assert.strictEqual(cat.getShelves().done.length, 1, 'Now on done shelf');
cat.addToShelf('fav', sample[0]);
assert.strictEqual(cat.getShelves().done.length, 1, 'Fav does not remove from done');
assert.strictEqual(cat.getShelves().fav.length, 1, 'Book also on fav shelf');
cat.removeFromShelf('done', '1');
assert.strictEqual(cat.getShelves().done.length, 0, 'Removed from done shelf');

// (16) Similar books
const sim = cat.findSimilarBooks(sample[0], sample, 3);
assert.ok(sim.length >= 1 && sim[0].id === '2', 'Top similar book matches author/grade/sub');

// (17) Suggest book + moderation
const sug = cat.addSuggestion({ title: 'Тоҷикон', author: 'Бобоҷон Ғафуров', format: 'PDF' });
assert.ok(sug && sug.status === 'pending', 'New suggestion starts pending');
assert.strictEqual(cat.moderateSuggestion(sug.id, 'approved'), true, 'Can approve suggestion');
assert.strictEqual(cat.getSuggestions()[0].status, 'approved', 'Status updated to approved');
cat.deleteSuggestion(sug.id);
assert.strictEqual(cat.getSuggestions().length, 0, 'Suggestion deleted');

// Integration checks
assert.strictEqual(cat.PDF_CACHE_NAME, 'kitobkhona-pdf-cache-v1', 'Uses existing offline PDF cache');
assert.ok(fs.readFileSync('kitobho.html', 'utf8').includes('catalog-enhancements.js'), 'kitobho.html loads catalog module');
assert.ok(fs.readFileSync('profile.html', 'utf8').includes('catalog-enhancements.js'), 'profile.html loads catalog module');
assert.ok(fs.readFileSync('admin.html', 'utf8').includes('catalog-enhancements.js'), 'admin.html loads catalog module');
assert.ok(fs.readFileSync('sw.js', 'utf8').includes('./catalog-enhancements.js'), 'sw.js precaches catalog module');

console.log('PASS stage3-catalog: smart filters, personal shelves, batch offline cache, similar books & suggestions.');
