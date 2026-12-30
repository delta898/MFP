'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('playwright');

async function main() {
    const executablePath = [process.env.BLOGGENIUS_TEST_BROWSER, chromium.executablePath(),
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/chromium']
        .filter(Boolean).find((path) => fs.existsSync(path));
    if (!executablePath) throw new Error('Chromium browser not found.');
    const browser = await chromium.launch({ executablePath, headless: true });
    try {
        const page = await browser.newPage();
        await page.setContent('<span id="settings-next-naver-limit"></span><div id="settings-next-naver-connections"></div>');
        await page.addScriptTag({ content: 'function setUiSettingsCardFeedback() {}' });
        await page.addScriptTag({ path: 'ui/scripts/features/settings/shell.js' });
        await page.evaluate(() => {
            settingsNextRenderReadiness = () => {};
            window.pending = {};
            window.fetchJson = (url) => {
                if (url.endsWith('/catalog')) return Promise.resolve({ connections: [
                    { id: 'naver-one', userId: 'one', blogId: 'one', active: true, isDefault: true },
                    { id: 'naver-two', userId: 'two', blogId: 'two', active: true }
                ] });
                return new Promise((resolve, reject) => { window.pending[url] = { resolve, reject }; });
            };
            void settingsNextLoadNaverConnections();
        });
        await page.waitForSelector('[data-connection-id="naver-two"]');
        assert.equal(await page.locator('[data-naver-connection-user-id]').count(), 2);
        assert.match(await page.locator('#settings-next-naver-limit').textContent(), /확인 중/);
        await page.evaluate(() => window.pending['/api/v1/session/naver-login?connectionId=naver-one&verify=true'].resolve({ status: 'success' }));
        await page.waitForFunction(() => document.querySelector('[data-connection-id="naver-one"] [data-connection-status]').textContent === '로그인 완료');
        assert.match(await page.locator('[data-connection-id="naver-two"] [data-connection-status]').textContent(), /확인 중/);
        await page.evaluate(() => {
            window.pending['/api/v1/session/naver-login?connectionId=naver-two&verify=true'].reject(new Error('offline'));
            window.pending['/api/v1/settings/naver-connections'].resolve({ connectionLimit: 1, connections: [
                { id: 'naver-one', active: true, isDefault: true },
                { id: 'naver-two', active: false, limitPaused: true }
            ] });
        });
        await page.waitForFunction(() => document.querySelector('#settings-next-naver-limit').textContent.includes('한도 1개'));
        assert.match(await page.locator('[data-connection-id="naver-two"] [data-connection-status]').textContent(), /플랜 한도/);
        console.log('Naver settings progressive loading browser smoke passed.');
    } finally { await browser.close(); }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
