const test = require('node:test');
const assert = require('node:assert/strict');
const { validatePublishingConnectionLimits } = require('./publishing-connection-limits');

test('validates independent provider capacities from license policy data', () => {
    assert.deepEqual(validatePublishingConnectionLimits({
        naver_blog: 3,
        wordpress_site: 1
    }), {
        naver_blog: 3,
        wordpress_site: 1
    });
});

test('fails closed for missing, negative, non-integer, or non-object limits', () => {
    for (const invalid of [
        null,
        [],
        { naver_blog: 3 },
        { naver_blog: -1, wordpress_site: 1 },
        { naver_blog: 3.5, wordpress_site: 1 },
        { naver_blog: '3', wordpress_site: 1 }
    ]) {
        assert.equal(validatePublishingConnectionLimits(invalid), null);
    }
});

test('limits preserve records and prioritize the default without modifying the catalog', () => {
    const { applyPublishingConnectionLimit } = require('./publishing-connection-limits');
    const catalog = { defaultConnectionId: 'two', connections: [
        { id: 'one', active: true }, { id: 'two', active: true }, { id: 'three', active: false }
    ] };
    const limited = applyPublishingConnectionLimit(catalog, 1);
    assert.deepEqual(limited.connections.map(({ active }) => active), [false, true, false]);
    assert.equal(limited.connections[0].limitPaused, true);
    assert.equal(catalog.connections[0].active, true);
    assert.ok(applyPublishingConnectionLimit(catalog, 0).connections.every((connection) => !connection.active));
    assert.ok(applyPublishingConnectionLimit(catalog, null).connections.every((connection) => !connection.active));
});

test('license failures and missing limits deny publishing capacity', async () => {
    const { getPublishingConnectionLimit } = require('./publishing-connection-limits');
    assert.equal(await getPublishingConnectionLimit(null, 'naver_blog'), 0);
    assert.equal(await getPublishingConnectionLimit({ async checkLicenseStatus() { throw Error('offline'); } }, 'naver_blog'), 0);
    assert.equal(await getPublishingConnectionLimit({ async checkLicenseStatus() { return { success: false, publishingConnectionLimits: { naver_blog: 5, wordpress_site: 5 } }; } }, 'naver_blog'), 0);
    assert.equal(await getPublishingConnectionLimit({ async checkLicenseStatus() { return { success: true, publishingConnectionLimits: { naver_blog: 0, wordpress_site: 2 } }; } }, 'wordpress_site'), 2);
});
