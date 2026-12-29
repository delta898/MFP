'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('playwright');

async function main() {
    const executablePath = [
        process.env.BLOGGENIUS_TEST_BROWSER,
        chromium.executablePath(),
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/usr/bin/chromium'
    ].filter(Boolean).find((candidate) => fs.existsSync(candidate));
    if (!executablePath) throw new Error('Chromium browser not found.');
    const browser = await chromium.launch({ executablePath, headless: true });
    try {
        const page = await browser.newPage();
        await page.setContent(['text', 'image', 'chat'].map((role) =>
            `<form id="settings-next-ai-${role}-form"><div data-settings-next-ai-fields="${role}"></div>
            <div class="ui-settings-card-footer"><button type="button" data-settings-next-ai-action="${role}"></button></div></form>`
        ).join(''));
        await page.addScriptTag({ content: `
            function initOpaqueSettingsSecretToggles() {}
            function syncSettingsNextSecretRegistration() {}
            async function postJson(_url, body) {
                return body.action === 'login' ? { installed: true, connected: false, loginPending: true }
                    : { installed: true, connected: false, loginPending: false };
            }
            async function fetchJson(url) {
                return url.includes('claude-cli') ? { installed: true, connected: true, loginPending: false }
                    : { aiPresets: settingsNextAiState.presets };
            }
            function setUiSettingsCardFeedback() {}
        ` });
        await page.addScriptTag({ path: 'ui/scripts/shared/ai-provider-options.js' });
        await page.addScriptTag({ path: 'ui/scripts/features/settings/ai-model-roles.js' });
        const result = await page.evaluate(async () => {
            settingsNextAiState.presets = {
                text: [{ provider: 'anthropic-claude-cli', code: 'sonnet', name: 'Claude Sonnet' }],
                image: [], providers: { text: [{ id: 'openai-codex' }, { id: 'openai', name: 'OpenAI' }, { id: 'anthropic-claude-cli' }, { id: 'google-antigravity' }], image: [] }
            };
            settingsNextAiState.claude = { installed: true, connected: false };
            settingsNextAiRenderRoleFields('text', { provider: 'anthropic-claude-cli' });
            const root = document.querySelector('[data-settings-next-ai-fields="text"]');
            const provider = root.querySelector('[data-ai-field="provider"]');
            const groups = [...provider.querySelectorAll('optgroup')].map((group) => [group.label, [...group.children].map((option) => [option.value, option.textContent])]);
            const before = { groups,
                keyHidden: root.querySelector('[data-ai-key-wrap]').hidden,
                connectionVisible: !root.querySelector('[data-claude-connection]').hidden,
                hint: root.querySelector('[data-ai-claude-hint]').textContent
            };
            await settingsNextAiClaudeAction('login', root.querySelector('[data-claude-action="login"]'));
            return { ...before, connected: settingsNextAiState.claude.connected,
                model: root.querySelector('[data-ai-field="presetCode"]').value,
                logoutVisible: !root.querySelector('[data-claude-action="logout"]').hidden,
                loginHidden: root.querySelector('[data-claude-action="login"]').hidden };
        });
        assert.deepEqual(result.groups, [['API 연동', [['openai', 'OpenAI'], ['direct', '직접 입력']]],
            ['CLI 연동', [['openai-codex', 'Codex (OpenAI)'], ['anthropic-claude-cli', 'Claude CLI (Anthropic)'], ['google-antigravity', 'Antigravity (Google)']]]]);
        assert.equal(result.keyHidden, true);
        assert.equal(result.connectionVisible, true);
        assert.match(result.hint, /Claude 계정을 연결/);
        assert.equal(result.connected, true);
        assert.equal(result.model, 'sonnet');
        assert.equal(result.logoutVisible, true);
        assert.equal(result.loginHidden, true);
        console.log('Claude CLI settings browser smoke passed.');
    } finally { await browser.close(); }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
