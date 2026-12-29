const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createSnsSourceBaselinesRepository } = require('./sns-source-baselines');

test('SNS source baselines persist once without replacing an existing baseline', () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'sns-baseline-'));
    const filePath = path.join(directory, 'config.json');
    try {
        fs.writeFileSync(filePath, '{}');
        const repository = createSnsSourceBaselinesRepository({ resolveConfigPath: () => filePath, now: () => '2026-12-23T00:00:00.000Z' });
        assert.equal(repository.get('naver-one'), null);
        const first = repository.markInitialized('naver-one', ['a', 'a', 'b']);
        const second = repository.markInitialized('naver-one', ['c']);
        assert.deepEqual(first.fingerprints, ['a', 'b']);
        assert.deepEqual(second.fingerprints, ['a', 'b']);
        assert.deepEqual(repository.get('naver-one').fingerprints, ['a', 'b']);
        assert.equal(JSON.parse(fs.readFileSync(filePath, 'utf8')).automation.publish.social.source_baselines['naver-one'].initializedAt, '2026-12-23T00:00:00.000Z');
    } finally {
        fs.rmSync(directory, { recursive: true, force: true });
    }
});
