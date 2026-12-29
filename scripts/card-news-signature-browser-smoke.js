const assert = require('node:assert/strict');
const { chromium } = require('playwright');

async function main() {
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.UI_BROWSER_EXECUTABLE ? { executablePath: process.env.UI_BROWSER_EXECUTABLE } : {})
  });
  try {
    const page = await browser.newPage();
    await page.setContent('<input id="card-news-signature"><input type="checkbox" id="card-news-signature-enabled" checked>');
    await page.addScriptTag({ content: `
      let fixturePlan = 'pro', rendered = 0, notices = 0;
      async function fetchJson() {
        return { editable: fixturePlan === 'pro', plan_verified: true, plan_code: fixturePlan,
          effective_signature: fixturePlan === 'pro' ? 'My Brand' : 'BlogGenius.kr' };
      }
      function renderCardNewsGeneration() { rendered++; }
      function showUiToast() { notices++; }
    ` });
    await page.addScriptTag({ path: 'ui/scripts/features/card-news/signature-requests.js' });
    await page.addScriptTag({ path: 'ui/scripts/features/card-news/source-preview.js' });
    const result = await page.evaluate(async () => {
      await loadCardNewsSignaturePolicy();
      cardNewsViewState.generation = {};
      const editable = !document.getElementById('card-news-signature').disabled;
      const url = cardNewsUrlWithSignature('/assets/x.png', { preview: true });
      fixturePlan = 'free';
      const proceed = await ensureCardNewsSignaturePreviewCurrent();
      return { editable, url, proceed, disabled: document.getElementById('card-news-signature').disabled, rendered, notices };
    });
    assert.equal(result.editable, true);
    assert.equal(result.proceed, false);
    assert.equal(result.disabled, true);
    assert.equal(result.rendered, 1);
    assert.equal(result.notices, 1);
    assert.ok(!result.url.includes('preview_token') && !result.url.includes('expected_signature'));
    console.log('Card News signature browser smoke passed');
  } finally {
    await browser.close();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
