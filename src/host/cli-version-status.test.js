'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createCliVersionStatus, compareCliVersions } = require('./cli-version-status');

test('reports updates, caches latest and preserves installed version on lookup failure', async () => {
    let requests = 0;
    const options = {
        findExecutable: () => '/cli', run: async () => ({ code: 0, stdout: '2.1.1 (CLI)' }),
        latestUrl: 'https://example.invalid', parseLatest: async (r) => (await r.json()).version,
        upgradeCommand: () => 'cli update', installGuideUrl: 'https://example.invalid/guide',
        fetchImpl: async () => { requests++; return { ok: true, json: async () => ({ version: '2.2.0' }) }; }
    };
    const status = createCliVersionStatus(options);
    assert.equal((await status()).versionStatus, 'update_available');
    assert.equal((await status()).upgradeCommand, 'cli update');
    assert.equal(requests, 1);
    const failed = createCliVersionStatus({ ...options, fetchImpl: async () => { throw Error('offline'); } });
    assert.equal((await failed()).versionStatus, 'check_unavailable');
    assert.equal((await failed()).currentVersion, '2.1.1');
    const missing = createCliVersionStatus({ ...options, findExecutable: () => '' });
    assert.equal((await missing()).versionStatus, 'not_installed');
    assert.equal(compareCliVersions('2.0.0-rc.1', '2.0.0'), -1);
});
