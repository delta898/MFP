'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createBlogPublishingApplication } = require('./application');
const { formatNaverLinks } = require('../../../adapters/naver/publishing/related-posts');
const { createManuscriptImageFileReader } = require('../../../adapters/storage/manuscript-drafts/image-file-reader');

function createApplication(options = {}) {
    const calls = [];
    const app = createBlogPublishingApplication({
        naverPublisher: {
            async publish(request, context) {
                calls.push({ operation: 'naver-plugin', request, context });
                return { status: request.status, warnings: [] };
            }
        },
        imageOptimizationService: {
            async optimizeBuffer(bytes, settings) {
                const { format } = settings;
                calls.push({ operation: 'optimize', bytes, format, settings });
                return settings.enabled === false
                    ? { buffer: bytes, format: settings.fallbackFormat, optimized: false }
                    : { buffer: Buffer.from(`${format}:${bytes.toString()}`), format, optimized: true };
            }
        },
        wordpressPublishingApplication: {
            async publish(request, context) {
                calls.push({ operation: 'plugin', request, context });
                return { success: true, status: request.status === 'schedule' ? 'future' : request.status };
            }
        },
        CONFIG: { IMAGE_OPTIMIZATION_ENABLED: true },
        Logger: { info() {} },
        fs,
        path,
        formatNaverLinks,
        findImageByPrefix: options.findImageByPrefix || options.Utils?.findImageByPrefix || createManuscriptImageFileReader({ fs, path }),
        ...options
    });
    return { app, calls };
}

test('Blog Publishing Application owns target image policy for Naver and WordPress', async () => {
    const { app, calls } = createApplication();
    const source = { key: 'hero', bytes: Buffer.from('pixels'), filename: 'hero.png', mimeType: 'image/png', altText: 'A view' };
    const naver = await app.prepareImageAsset('naver', source);
    const wordpress = await app.prepareImageAsset('wordpress', source);
    const hosting = await app.prepareImageAsset('site-hosting', source);

    assert.equal(naver.filename, 'hero.webp');
    assert.equal(naver.mimeType, 'image/webp');
    assert.equal(naver.bytes.toString(), 'webp:pixels');
    assert.equal(wordpress.filename, 'hero.avif');
    assert.equal(wordpress.mimeType, 'image/avif');
    assert.equal(wordpress.bytes.toString(), 'avif:pixels');
    assert.equal(hosting, source);
    assert.deepEqual(calls.filter((call) => call.operation === 'optimize').map((call) => call.format), ['webp', 'avif']);
});

test('Blog Publishing Application preserves source assets when optimization is disabled or fails', async () => {
    const disabled = createApplication({ CONFIG: { IMAGE_OPTIMIZATION_ENABLED: false } });
    const source = { key: 'hero', bytes: Buffer.from('pixels'), filename: 'hero.png', mimeType: 'image/png' };
    assert.equal(await disabled.app.prepareImageAsset('wordpress', source), source);

    const failed = createApplication({
        imageOptimizationService: { async optimizeBuffer(bytes, settings) { return { buffer: bytes, format: settings.fallbackFormat, optimized: false }; } }
    });
    assert.equal(await failed.app.prepareImageAsset('naver', source), source);
});

test('Blog Publishing Application prepares target media for Naver and WordPress Plugins', async (t) => {
    const { app, calls } = createApplication();
    const signal = new AbortController().signal;
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'blog-publishing-policy-'));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    const sourcePath = path.join(directory, 'source.png');
    fs.writeFileSync(sourcePath, Buffer.from('pixels'));
    const naverDir = fs.mkdtempSync(path.join(os.tmpdir(), 'blog-publishing-naver-'));
    t.after(() => fs.rmSync(naverDir, { recursive: true, force: true }));
    fs.writeFileSync(path.join(naverDir, 'contents.md'), '# Naver\n\n[[IMAGE_0\ntitle: Source\n]]');
    fs.writeFileSync(path.join(naverDir, '00_source.png'), Buffer.from('pixels'));
    const { app: naverApp } = createApplication({
        naverPublisher: {
            async publish(request, context) {
                calls.push({ operation: 'naver-plugin', request, context });
                return { status: request.status, warnings: [] };
            }
        },
        Utils: {
            parseMarkdown() { return { title: 'Naver', contents: [{ type: 'image', index: 0, text: 'Source' }] }; },
            findImageByPrefix(folder, index) { return index === 0 ? path.join(folder, '00_source.png') : null; }
        }
    });
    await naverApp.publishNaver(naverDir, { postStatus: 'draft' });
    const naver = calls.find((call) => call.operation === 'naver-plugin');
    assert.equal(naver.request.status, 'draft');
    assert.equal(naver.request.assets[0].filename, '00_source.webp');

    const request = {
        title: 'Title', content: '{{asset:hero}}',
        assets: [{ key: 'hero', bytes: Buffer.from('pixels'), filename: 'hero.png', mimeType: 'image/png' }]
    };
    await app.publishWordPressPlugin(request, { signal });
    const plugin = calls.find((call) => call.operation === 'plugin');
    assert.equal(plugin.request.assets[0].filename, 'hero.avif');
    assert.equal(plugin.request.assets[0].mimeType, 'image/avif');
    assert.equal(plugin.context.signal, signal);
});

test('WordPress manuscript publication assembles local image blocks into the Plugin publishing request', async (t) => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'wordpress-manuscript-'));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    fs.writeFileSync(path.join(directory, 'contents.md'), '# Trip\n\nA walk.\n\n[[IMAGE_0\ntitle: Coast\nprompt: ocean\n]]');
    fs.writeFileSync(path.join(directory, '00_coast.png'), Buffer.from('pixels'));
    const { app, calls } = createApplication({
        CONFIG: { RUNTIME_ENVIRONMENT_PROFILE: undefined },
        Utils: {
            parseMarkdown() { return { title: 'Trip' }; },
            findImageByPrefix(folder, index) { return index === 0 ? path.join(folder, '00_coast.png') : null; }
        }
    });

    const result = await app.publishWordPressManuscript(directory, { postStatus: 'schedule', wpScheduleDate: '2026-11-01T09:00:00', wordpressConnectionId: 'wordpress-site-two' });
    const plugin = calls.find((call) => call.operation === 'plugin');

    assert.equal(plugin.request.title, 'Trip');
    assert.match(plugin.request.content, /A walk/);
    assert.match(plugin.request.content, /\{\{asset:image-0}}/);
    assert.equal(plugin.request.status, 'schedule');
    assert.equal(plugin.request.date, '2026-11-01T09:00:00');
    assert.equal(plugin.request.featuredAsset, 'image-0');
    assert.equal(plugin.request.wordpressConnectionId, 'wordpress-site-two');
    assert.equal(plugin.request.assets[0].mimeType, 'image/avif');
    assert.equal(result.status, 'schedule');
});

test('missing WordPress manuscript images force a draft and preserve the warning', async (t) => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'wordpress-missing-image-'));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    fs.writeFileSync(path.join(directory, 'contents.md'), '# Trip\n\n[[IMAGE_2\ntitle: Coast\nprompt: ocean\n]]');
    const { app, calls } = createApplication({
        Utils: { parseMarkdown() { return { title: 'Trip' }; }, findImageByPrefix() { return null; } }
    });

    const result = await app.publishWordPressManuscript(directory, { postStatus: 'publish' });
    const plugin = calls.find((call) => call.operation === 'plugin');

    assert.equal(plugin.request.status, 'draft');
    assert.match(result.warnings[0], /이미지 2번 누락/);
});

test('Naver publishing prepares typed Markdown blocks and WebP assets before calling the publisher port', async (t) => {
    const { app, calls } = createApplication({
        naverPublisher: {
            async publish(request, context) {
                calls.push({ operation: 'naver-plugin', request, context });
                return { status: request.status, warnings: [] };
            }
        },
        Utils: { findImageByPrefix(_directory, index) { return index === 0 ? path.join(directory, '00_hero.png') : null; } }
    });
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'naver-plugin-publish-'));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    fs.writeFileSync(path.join(directory, 'contents.md'), '# Naver title\n## Heading\n**Body**\n[[IMAGE_0\ntitle: Hero\n]]\n- Item');
    fs.writeFileSync(path.join(directory, '00_hero.png'), Buffer.from('pixels'));
    const signal = new AbortController().signal;
    const progress = [];

    const result = await app.publishNaver(directory, {
        postStatus: 'publish',
        category: 'Travel',
        naverConnectionId: 'naver-account-two',
        signal,
        onProgress(event) { progress.push(event); }
    });

    const published = calls.find((call) => call.operation === 'naver-plugin');
    assert.deepEqual(published.request.blocks, [
        { type: 'heading', level: 2, text: 'Heading' },
        { type: 'newline' },
        { type: 'paragraph', text: 'Body', boldRanges: [{ start: 0, end: 4 }] },
        { type: 'image', assetKey: 'image-0', caption: 'Hero' },
        { type: 'list-item', text: 'Item', listType: 'unordered' }
    ]);
    assert.equal(published.request.assets[0].filename, '00_hero.webp');
    assert.equal(published.request.assets[0].mimeType, 'image/webp');
    assert.equal(Buffer.from(published.request.assets[0].bytesBase64, 'base64').toString(), 'webp:pixels');
    assert.equal(published.request.category, 'Travel');
    assert.equal(published.request.naverConnectionId, 'naver-account-two');
    assert.equal(published.context.signal, signal);
    published.context.reportProgress({ phase: 'working', stage: 'body', current: 1, total: 4 });
    assert.deepEqual(progress, [{ stage: 'body', current: 1, total: 4, postStatus: 'publish' }]);
    assert.equal(result.success, true);
});

test('Naver publishing preserves related-post labels as distinct link blocks', async (t) => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'naver-related-progress-'));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    fs.writeFileSync(path.join(directory, 'contents.md'), [
        '# Naver title', '', '본문입니다.', '', '## 함께 보면 좋은 글',
        '- [녹차를 맛있게 우리는 방법](https://blog.naver.com/example/1)',
        '- [녹차의 종류](https://blog.naver.com/example/2)'
    ].join('\n'));
    const { app, calls } = createApplication({
        naverPublisher: { async publish(request) { calls.push({ operation: 'naver-plugin', request }); return { status: request.status, warnings: [] }; } },
        Utils: { findImageByPrefix() { return null; } }
    });

    await app.publishNaver(directory, { postStatus: 'draft' });

    assert.deepEqual(calls.find((call) => call.operation === 'naver-plugin').request.blocks.slice(-2), [
        { type: 'related-link', text: 'https://blog.naver.com/example/1', label: '녹차를 맛있게 우리는 방법' },
        { type: 'related-link', text: 'https://blog.naver.com/example/2', label: '녹차의 종류' }
    ]);
});

test('Naver publishing sends pasted Markdown links as URL-only blocks regardless of heading', async (t) => {
    const { app, calls } = createApplication();
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'naver-pasted-markdown-links-'));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    fs.writeFileSync(path.join(directory, 'contents.md'), [
        '# Naver title', '', '## 출처', '[참고 링크](https://example.com/source)', '',
        '## 추천 포스팅', 'https://example.com/already-plain'
    ].join('\n'));

    await app.publishNaver(directory, { postStatus: 'draft' });

    const request = calls.find((call) => call.operation === 'naver-plugin').request;
    assert.equal(request.blocks.some((block) => String(block.text || '').includes('[참고 링크](')), false);
    assert.deepEqual(request.blocks.filter((block) => block.type === 'paragraph').map((block) => block.text), [
        'https://example.com/source', 'https://example.com/already-plain'
    ]);
});

test('Naver publishing uses one title transition and preserves additional authored newlines', async (t) => {
    const calls = [];
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'naver-plugin-newlines-'));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    fs.writeFileSync(path.join(directory, 'contents.md'), '# Naver title\n\n\nFirst paragraph\n\n\n## A heading\nFollowing paragraph');
    const app = createApplication({
        naverPublisher: { async publish(request) { calls.push(request); return { status: request.status, warnings: [] }; } },
        Utils: { findImageByPrefix() { return null; } }
    }).app;

    await app.publishNaver(directory, { postStatus: 'draft' });

    assert.deepEqual(calls[0].blocks, [
        { type: 'newline' },
        { type: 'paragraph', text: 'First paragraph' },
        { type: 'newline' },
        { type: 'newline' },
        { type: 'heading', level: 2, text: 'A heading' },
        { type: 'newline' },
        { type: 'paragraph', text: 'Following paragraph' }
    ]);
});

test('Naver missing image blocks are preserved and force an otherwise live post to draft', async (t) => {
    const calls = [];
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'naver-plugin-missing-image-'));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    fs.writeFileSync(path.join(directory, 'contents.md'), '# Naver title\n\n[[IMAGE_1\nprompt: a scene\n]]');
    const app = createApplication({
        naverPublisher: { async publish(request) { calls.push(request); return { status: request.status, warnings: [] }; } },
        Utils: { findImageByPrefix() { return null; } }
    }).app;

    const result = await app.publishNaver(directory, { postStatus: 'publish' });

    assert.equal(calls[0].status, 'draft');
    assert.deepEqual(calls[0].blocks, [{ type: 'paragraph', text: '[[IMAGE_1\nprompt: a scene\n]]' }]);
    assert.match(result.warnings[0], /임시저장/);
});

test('affiliate-required publishing uses the Naver Plugin after validating its link', async (t) => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'naver-affiliate-publish-'));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    fs.writeFileSync(path.join(directory, 'contents.md'), '# Shopping\n\n[[IMAGE_0\ntitle: CTA\n]]');
    fs.writeFileSync(path.join(directory, '00_cta_image.png'), Buffer.from('cta'));
    const published = [];
    const { app, calls } = createApplication({
        naverPublisher: { async publish(request) { published.push(request); return { status: request.status, warnings: [] }; } },
        Utils: { findImageByPrefix(folder, index) { return index === 0 ? path.join(folder, '00_cta_image.png') : null; } }
    });

    await app.publishNaver(directory, {
        affiliateUrl: 'https://example.test/item',
        requireAffiliateUrl: true,
        postStatus: 'publish'
    });

    assert.equal(published.length, 1);
    assert.equal(published[0].affiliateUrl, 'https://example.test/item');
    assert.equal(published[0].assets[0].filename, '00_cta_image.webp');
    await assert.rejects(app.publishNaver(directory, { requireAffiliateUrl: true }), /URL이 비어있거나/);
});

test('Blog Publishing Application writes converted file variants without overwriting source images', async (t) => {
    const { app } = createApplication();
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'blog-publishing-image-'));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    const sourcePath = path.join(directory, '00_image.png');
    fs.writeFileSync(sourcePath, Buffer.from('pixels'));

    const preparedPath = await app.prepareImageFile('naver', sourcePath);
    assert.equal(path.basename(preparedPath), '00_image.webp');
    assert.equal(fs.readFileSync(sourcePath).toString(), 'pixels');
    assert.equal(fs.readFileSync(preparedPath).toString(), 'webp:pixels');
});
