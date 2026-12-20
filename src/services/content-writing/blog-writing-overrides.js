'use strict';

const { PROFILE_ENUMS } = require('./writing-profile');

const BLOG_WRITING_OVERRIDE_FIELDS = Object.freeze({
    length: Object.freeze({ enumKey: 'lengthPreset', path: ['channel', 'length', 'preset'] }),
    opening: Object.freeze({ enumKey: 'opening', path: ['channel', 'structure', 'opening'] }),
    development: Object.freeze({ enumKey: 'development', path: ['channel', 'structure', 'development'] }),
    ending: Object.freeze({ enumKey: 'ending', path: ['channel', 'structure', 'ending'] })
});

const LEGACY_AUTO_OVERRIDE_VALUES = Object.freeze({
    opening: new Set(['direct', 'contextual', 'scene']),
    ending: new Set(['summary', 'judgment', 'next_step'])
});

function isRecord(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function normalizeBlogWritingOverrides(input = {}) {
    const source = isRecord(input) ? input : {};
    const result = {};
    if (source.auto === true) result.auto = true;
    for (const [field, definition] of Object.entries(BLOG_WRITING_OVERRIDE_FIELDS)) {
        const value = String(source[field] || '').trim().toLowerCase();
        if (PROFILE_ENUMS[definition.enumKey].includes(value)) result[field] = value;
        else if (LEGACY_AUTO_OVERRIDE_VALUES[field]?.has(value)) result[field] = 'auto';
    }
    return result;
}

module.exports = { BLOG_WRITING_OVERRIDE_FIELDS, LEGACY_AUTO_OVERRIDE_VALUES, normalizeBlogWritingOverrides };
