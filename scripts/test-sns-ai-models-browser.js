'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function readUiStyles(file = 'ui/styles.css') {
    return fs.readFileSync(file, 'utf8')
        .replace(/\/\* @include ([^*]+) \*\//g, (_, include) => readUiStyles(path.join('ui', include.trim())))
        .replace(/^@import.*$/gm, '');
}
const { chromium } = require('playwright');

async function main() {
    const executablePath = [process.env.BLOGGENIUS_TEST_BROWSER, chromium.executablePath(),
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/chromium']
        .filter(Boolean).find((path) => fs.existsSync(path));
    if (!executablePath) throw new Error('Chromium browser not found.');
    const browser = await chromium.launch({ executablePath, headless: true });
    try {
        const page = await browser.newPage();
        await page.setContent(fs.readFileSync('ui/partials/views/social.html', 'utf8'));
        await page.evaluate(() => { document.documentElement.dataset.style = 'warm-editorial'; });
        await page.addStyleTag({ content: readUiStyles() });
        await page.locator('#view-social').evaluate((view) => view.classList.add('active'));
        await page.setViewportSize({ width: 1440, height: 900 });
        const layout = await page.evaluate(() => {
            const controls = document.querySelector('.social-ai-model-controls').getBoundingClientRect();
            const body = document.querySelector('.social-composer-layout').getBoundingClientRect();
            const card = document.querySelector('.social-composer-card').getBoundingClientRect();
            const el = document.querySelector('.social-ai-model-controls');
            const style = getComputedStyle(el);
            return { height: controls.height, gap: body.top - controls.bottom, inset: controls.left - card.left,
                margin: style.marginInlineStart, token: style.getPropertyValue('--ui-space-6'), width: style.width,
                parent: el.parentElement.className, display: getComputedStyle(el.parentElement).display };
        });
        assert.ok(layout.height < 100, 'Model controls must not expand vertically on desktop');
        assert.ok(layout.gap >= 0 && layout.inset > 0, `Model controls need an inset and must not overlap the editor: ${JSON.stringify(layout)}`);
        await page.addScriptTag({ content: `
            const storage = {};
            Object.defineProperty(window, 'localStorage', { value: {
                getItem: (key) => storage[key] || null,
                setItem: (key, value) => { storage[key] = value; }
            }, configurable: true });
            let manualSnsConfig = { image_ai: { available: false } };
            function syncManualSnsComposerState() {}
            async function fetchJson() { return {
                text: [{ provider: 'openai-codex', code: 'writer', name: 'Writer' }],
                image: [{ provider: 'google-antigravity', code: 'image-generator', name: 'Image' }],
                defaultNames: { text: 'Chat', image: 'Default image' }
            }; }
        ` });
        await page.addScriptTag({ path: 'ui/scripts/shared/ai-provider-options.js' });
        await page.addScriptTag({ path: 'ui/scripts/features/sns/manual-ai-models.js' });
        await page.evaluate(() => loadManualSnsAiModels());
        const text = page.locator('[data-sns-ai-model="text"]');
        await text.locator('summary').click();
        await text.locator('[data-sns-ai-provider]').selectOption('openai-codex');
        await text.locator('[data-sns-ai-select]').selectOption(JSON.stringify(['openai-codex', 'writer']));
        assert.match(await text.locator('summary').textContent(), /Codex \(OpenAI\).*Writer/);
        assert.deepEqual(await page.evaluate(() => getManualSnsAiModelSelection('text')), { provider: 'openai-codex', code: 'writer' });
        await text.locator('[data-sns-ai-provider]').selectOption('');
        assert.equal(await page.evaluate(() => getManualSnsAiModelSelection('text')), null);
        const image = page.locator('[data-sns-ai-model="image"]');
        await image.locator('summary').click();
        await page.waitForFunction(() => document.querySelector('[data-sns-ai-model="image"]').open);
        await image.locator('[data-sns-ai-provider]').selectOption('google-antigravity');
        await image.locator('[data-sns-ai-select]').selectOption(JSON.stringify(['google-antigravity', 'image-generator']));
        assert.equal(await page.evaluate(() => isManualSnsImageAiAvailable()), true);
        assert.equal(await page.locator('.social-composer-intro').evaluate((intro) =>
            Boolean(intro.compareDocumentPosition(document.querySelector('.social-ai-model-controls')) & Node.DOCUMENT_POSITION_FOLLOWING)), true);
        console.log('SNS AI model selection browser smoke passed.');
    } finally { await browser.close(); }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
