const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('sidebar icons retain accessible labels and use distinct theme-aware SVG artwork', () => {
  const html = fs.readFileSync(path.join(__dirname, '../ui/index.html'), 'utf8');
  const views = ['dashboard', 'site-hosting', 'blog-next', 'card-news', 'shopping', 'social', 'account', 'settings-next', 'help'];
  const artwork = new Set();
  for (const view of views) {
    const button = html.match(new RegExp(`<button\\b[^>]*data-view="${view}"[^>]*>[\\s\\S]*?</button>`))?.[0];
    assert.ok(button, view);
    const icon = button.match(/<svg\b[\s\S]*?<\/svg>/)?.[0];
    assert.ok(icon, view);
    assert.match(icon, /aria-hidden="true"/);
    assert.match(icon, /stroke="currentColor"/);
    assert.match(icon, /viewBox="0 0 24 24"/);
    assert.match(button, /class="nav-label"/);
    artwork.add(icon);
  }
  assert.equal(artwork.size, views.length);
});
