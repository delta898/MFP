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
        await page.setContent(fs.readFileSync('ui/partials/views/dashboard.html', 'utf8'));
        await page.addScriptTag({ content: `
            let completeRefresh;
            async function fetchJson(url) {
                if (url.includes('cached=1')) return { subscription: { plan_name: 'Free' }, usage: { remaining: 12 } };
                return new Promise((resolve) => { completeRefresh = resolve; });
            }
        ` });
        await page.addScriptTag({ path: 'ui/scripts/features/dashboard/dashboard.js' });
        await page.evaluate(() => { void loadDashboardUsage(); });
        const usage = page.locator('[data-dashboard-usage]');
        await usage.waitFor();
        assert.match(await usage.textContent(), /12회 남음/);
        await page.evaluate(() => completeRefresh({ subscription: { plan_name: 'Free' }, usage: { remaining: 11 } }));
        await page.waitForFunction(() => document.querySelector('[data-dashboard-usage]')?.textContent.includes('11회 남음'));
        await page.evaluate(() => {
            fetchJson = async () => { throw new Error('offline'); };
            return loadDashboardUsage(true);
        });
        assert.match(await usage.textContent(), /11회 남음/);
        assert.match(await usage.getAttribute('title'), /이전 조회값/);
        await page.evaluate(() => {
            fetchJson = async (url) => url.includes('/account/overview')
                ? new Promise((resolve) => { window.finishConnections = resolve; })
                : { connected: false };
            loadDashboardPublishingConnections = async () => ({});
            void loadDashboardConnections(true);
        });
        const refresh = page.locator('#dashboard-refresh');
        assert.equal(await refresh.getAttribute('aria-busy'), 'true');
        await page.evaluate(() => window.finishConnections({ connections: {} }));
        await page.waitForFunction(() => document.getElementById('dashboard-refresh').getAttribute('aria-busy') === 'false');
        assert.equal(await refresh.isEnabled(), true);
        console.log('Dashboard usage browser smoke passed.');
    } finally { await browser.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
