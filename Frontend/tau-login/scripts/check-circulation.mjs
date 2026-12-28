import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const storage = new Map();
globalThis.localStorage = { getItem: key => storage.get(key) ?? null };
const server = await createServer({ server:{middlewareMode:true,hmr:false}, appType:'custom', logLevel:'error' });
try {
  const { code128 } = await server.ssrLoadModule('/src/features/circulation/code128.ts');
  // Set C: start + 5 pairs + check (11 modules each) + stop (13)
  assert.equal(code128('2000000017').reduce((a, b) => a + b, 0), 7 * 11 + 13);
  assert.equal(code128('LIB-77').reduce((a, b) => a + b, 0), 8 * 11 + 13);
  assert.equal(code128('Кітап'), null, 'Text outside Code 128 must not become a wrong barcode');
  // Every symbol is 11 modules wide and unique
  const symbols = new Set();
  for (let i = 0; i < 100; i++) {
    const symbol = code128(String(i).padStart(2, '0')).slice(6, 12);
    assert.equal(symbol.reduce((a, b) => a + b, 0), 11, `Symbol ${i}`);
    symbols.add(symbol.join(''));
  }
  assert.equal(symbols.size, 100);

  const { LABEL_SIZES, A4_LABEL, labelBarcode } = await server.ssrLoadModule('/src/features/circulation/label.ts');
  for (const size of [...LABEL_SIZES, A4_LABEL]) {
    const bar = labelBarcode('2000000017', size.width);
    assert.ok(bar.readable && bar.width <= size.width, `System codes must fit a ${size.width} mm label`);
  }
  assert.equal(labelBarcode('A-VERY-LONG-OLD-INVENTORY-CODE', 40).readable, false, 'A code too dense to scan must be reported');
  const { default: BookLabel } = await server.ssrLoadModule('/src/components/circulation/BookLabel.tsx');
  const label = renderToStaticMarkup(React.createElement(BookLabel, { size: LABEL_SIZES[0], copy: { id: 1, barcode: '2000000017', inventory_number: 'A-5', book: { title: 'Право <РК>', authors: [] } } }));
  assert.ok(label.includes('Turan-Astana University') && label.includes('Право &lt;РК&gt;') && label.includes('<path') && label.includes('2000000017 · A-5'));

  const { circulationDict } = await server.ssrLoadModule('/src/shared/circulationI18n.ts');
  const { default: Card } = await server.ssrLoadModule('/src/components/circulation/LibraryCardDocument.tsx');
  const { errorText, noticeText, tc } = await server.ssrLoadModule('/src/features/circulation/api.ts');
  const vars = (node) => typeof node === 'string' ? (node.match(/\{\{\w+\}\}/g) ?? []).sort().join() : Object.fromEntries(Object.entries(node).map(([k, v]) => [k, vars(v)]));
  for (const lang of ['ru', 'kk']) assert.deepEqual(vars(circulationDict[lang]), vars(circulationDict.en), `${lang}: same keys and placeholders`);
  for (const lang of ['ru', 'kk', 'en']) {
    storage.set('ui_lang', lang);
    const html = renderToStaticMarkup(React.createElement(Card, { card: { number: '1012345674', status: 'active', full_name: 'Серікова <Айгерим>', role: 'student', faculty: 'IT', group_name: 'IT-21', issued_at: '2026-12-28T10:00:00Z' } }));
    assert.ok(html.includes('TAU 1012 345 674') && html.includes('Серікова &lt;Айгерим&gt;') && html.includes('<path') && !html.includes('circ.'));
    assert.ok(noticeText({ kind: 'overdue', book_title: 'Cost $& {{date}}', due_date: '2026-12-01' }).body.includes('Cost $&'));
    assert.notEqual(errorText(new Error('has_overdue')), 'has_overdue');
    assert.equal(errorText(new Error('some_new_code')), 'some_new_code');
    assert.ok(!tc('desk.readerLabel').startsWith('circ.'));
  }
  console.log('Circulation checks passed: Code 128, book labels, card document, notices and errors in three languages.');
} finally { await server.close(); }
