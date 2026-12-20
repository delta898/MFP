const test = require('node:test');
const assert = require('node:assert/strict');
const { getDefaultContentWritingProfile } = require('../../../services/content-writing/writing-profile');
const { projectWritingProfile } = require('../../../services/content-writing/writing-profile-projection');
const {
    normalizeBlogWritingOverrides,
    validateBlogWritingOverrides,
    applyBlogWritingOverridesToProjection
} = require('./blog-writing-overrides');

test('normalizes legacy opening and ending selections to automatic while keeping supported overrides', () => {
    assert.deepEqual(normalizeBlogWritingOverrides({
        length: 'LONG', opening: 'direct', development: 'comparison', ending: 'next_step', tone: 'vivid'
    }), { length: 'long', opening: 'auto', development: 'comparison', ending: 'auto' });
});

test('preserves the per-post Auto flag and does not apply manual values while automatic composition is enabled', () => {
    const original = projectWritingProfile(getDefaultContentWritingProfile(), { kind: 'blog' });
    const before = JSON.stringify(original);
    const result = applyBlogWritingOverridesToProjection(original, {
        auto: true, length: 'long', opening: 'auto', development: 'introduction', ending: 'auto'
    });

    assert.deepEqual(result.overrides, {
        auto: true, length: 'long', opening: 'auto', development: 'introduction', ending: 'auto'
    });
    assert.deepEqual(result.projection, original);
    assert.equal(JSON.stringify(original), before);
});

test('rejects unsupported fields and invalid values at the topic boundary', () => {
    const result = validateBlogWritingOverrides({ length: 'endless', tone: 'vivid' });
    assert.equal(result.valid, false);
    assert.deepEqual(result.errors.map((item) => item.code), [
        'WRITING_OVERRIDE_VALUE_INVALID',
        'WRITING_OVERRIDE_FIELD_UNSUPPORTED'
    ]);
});

test('validates Auto as a boolean at the topic boundary', () => {
    assert.equal(validateBlogWritingOverrides({ auto: true }).valid, true);
    assert.equal(validateBlogWritingOverrides({ auto: 'true' }).errors[0].code, 'WRITING_OVERRIDE_VALUE_INVALID');
});

test('applies partial overrides and keeps opening and ending automatic without mutating the profile', () => {
    const original = projectWritingProfile(getDefaultContentWritingProfile(), { kind: 'blog' });
    const before = JSON.stringify(original);
    const result = applyBlogWritingOverridesToProjection(original, { length: 'long', ending: 'summary' });
    assert.equal(result.projection.channel.length.preset, 'long');
    assert.equal(result.projection.channel.structure.ending, 'auto');
    assert.equal(result.projection.channel.structure.opening, original.channel.structure.opening);
    assert.equal(JSON.stringify(original), before);
});
