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
