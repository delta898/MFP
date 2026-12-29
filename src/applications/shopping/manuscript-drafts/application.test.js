'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createShoppingManuscriptApplication, validateShoppingDraftInput } = require('./application');
const { readGeneratedManuscriptFolder } = require('../../../adapters/storage/manuscript-drafts/generated-folder-reader');

test('rejects invalid URLs and ambiguous destinations before generation', () => {
    assert.throws(() => validateShoppingDraftInput({ shortUrl: 'file:///tmp/a' }));
    assert.throws(() => validateShoppingDraftInput({ shortUrl: 'https://example.test', targets: ['naver', 'wordpress'] }));
    assert.throws(() => validateShoppingDraftInput({ shortUrl: 'https://example.test', instruction: 'x'.repeat(1001) }));
});

test('creates a manual shopping manuscript without AI while retaining its affiliate URL', () => {
    const app = createShoppingManuscriptApplication({ createDraft: (input, metadata) => ({ input, metadata }) });
    const result = app.createManual({ shortUrl: 'https://example.test/item', markdownText: '# 제목\n\n본문' });
    assert.equal(result.input.selectedFiles[0].textContent, '# 제목\n\n본문');
    assert.equal(result.metadata.affiliateUrl, 'https://example.test/item');
    assert.throws(() => app.createManual({ shortUrl: 'https://example.test/item', markdownText: ' ' }));
    assert.throws(() => app.createManual({ shortUrl: 'file:///tmp/item', markdownText: '본문' }));
});

test('creates an editable draft with the selected platform and affiliate URL', async () => {
    const calls = [];
    const app = createShoppingManuscriptApplication({
        buildPost: async (url, options) => { calls.push({ url, options }); return { title: '상품', targetDir: '/generated' }; },
        readFolder: (dir) => { assert.equal(dir, '/generated'); return [{ name: 'contents.md' }]; },
        createDraft: (input, metadata) => ({ input, metadata }),
        generation: {}, relatedPostsEnabled: false
    });
    const result = await app.generate({ shortUrl: 'https://example.test/item', targets: ['wordpress'], instruction: '설명',
        textModelSelection: { provider: 'google', code: 'chosen' } });
    assert.equal(calls[0].options.platform, 'wordpress');
    assert.equal(calls[0].options.instruction, '설명');
    assert.deepEqual(calls[0].options.textModelSelection, { provider: 'google', code: 'chosen' });
    assert.deepEqual(result.metadata, { affiliateUrl: 'https://example.test/item' });
    assert.deepEqual(result.input.targets, ['wordpress']);
});

test('reads only the generated manuscript and numbered image files', (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shopping-draft-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    fs.writeFileSync(path.join(dir, 'contents.md'), '# 제목');
    fs.writeFileSync(path.join(dir, '00_ftc.png'), 'image');
    fs.writeFileSync(path.join(dir, 'scrape_debug.json'), '{}');
    const files = readGeneratedManuscriptFolder(dir, { fs, path });
    assert.equal(files.length, 2);
    assert.equal(files.find((file) => file.name === 'contents.md').textContent, '# 제목');
    assert.equal(files.find((file) => file.name === '00_ftc.png').base64Data, Buffer.from('image').toString('base64'));
});

test('converts linked WordPress image blocks for the shared editor without losing the link', async () => {
    const app = createShoppingManuscriptApplication({
        buildPost: async () => ({ title: '상품', targetDir: '/generated' }),
        readFolder: () => [{ name: 'contents.md', textContent: '# 상품\n\n[[[IMAGE_1\ntitle: 상품\nprompt: 사진\n]]](https://example.test/item)' }],
        createDraft: (input) => input
    });
    const draft = await app.generate({ shortUrl: 'https://example.test/item', targets: ['wordpress'] });
    assert.equal(draft.selectedFiles[0].textContent, '# 상품\n\n[[IMAGE_1\ntitle: 상품\nprompt: 사진\n]]\n\n[상품 보기](https://example.test/item)');
});
