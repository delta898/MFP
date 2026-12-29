const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('Settings Beta renders individual SNS source connections from the settings response', () => {
    const html = read('ui/partials/views/settings-next.html');
    const script = read('ui/scripts/features/settings/optional-services.js');
    const styles = read('ui/styles/features/settings-next.css');
    assert.match(html, /id="settings-next-sns-source-connections"/);
    assert.match(script, /SNS_SOURCE_CONNECTION_IDS/);
    assert.match(script, /SNS_AVAILABLE_SOURCE_CONNECTIONS/);
    assert.match(script, /settings-next-sns-source-provider/);
    assert.match(html, /새로 선택한 블로그는 현재 RSS 글을 기준으로 삼고/);
    assert.match(styles, /\.settings-next-sns-source-connections/);
});
