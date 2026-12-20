const { BLOG_WRITING_OVERRIDE_FIELDS, LEGACY_AUTO_OVERRIDE_VALUES, normalizeBlogWritingOverrides } = require('../../../services/content-writing/blog-writing-overrides');
const { PROFILE_ENUMS } = require('../../../services/content-writing/writing-profile');

function isRecord(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function validateBlogWritingOverrides(input = {}) {
    if (input === undefined || input === null || input === '') return { valid: true, errors: [], value: {} };
    if (!isRecord(input)) {
        return {
            valid: false,
            errors: [{ field: 'writingOverrides', code: 'WRITING_OVERRIDES_INVALID', message: '이번 글 구성 값을 확인해 주세요.' }],
            value: {}
        };
    }
    const errors = [];
    const allowedFields = new Set(Object.keys(BLOG_WRITING_OVERRIDE_FIELDS));
    allowedFields.add('auto');
    for (const [field, rawValue] of Object.entries(input)) {
        if (!allowedFields.has(field)) {
            errors.push({ field: `writingOverrides.${field}`, code: 'WRITING_OVERRIDE_FIELD_UNSUPPORTED', message: '이번 글에서 변경할 수 없는 글쓰기 항목입니다.' });
            continue;
        }
        if (field === 'auto') {
            if (typeof rawValue !== 'boolean') {
                errors.push({ field: 'writingOverrides.auto', code: 'WRITING_OVERRIDE_VALUE_INVALID', message: 'Auto 선택값을 확인해 주세요.' });
            }
            continue;
        }
        const value = String(rawValue || '').trim().toLowerCase();
        const definition = BLOG_WRITING_OVERRIDE_FIELDS[field];
        if (value && !PROFILE_ENUMS[definition.enumKey].includes(value) && !LEGACY_AUTO_OVERRIDE_VALUES[field]?.has(value)) {
            errors.push({ field: `writingOverrides.${field}`, code: 'WRITING_OVERRIDE_VALUE_INVALID', message: `${field} 선택값을 확인해 주세요.` });
        }
    }
    return { valid: errors.length === 0, errors, value: normalizeBlogWritingOverrides(input) };
}

function applyBlogWritingOverridesToProjection(projection = {}, input = {}) {
    const next = JSON.parse(JSON.stringify(projection));
    const overrides = normalizeBlogWritingOverrides(input);
    if (overrides.auto === true) return { projection: next, overrides };
    for (const [field, value] of Object.entries(overrides)) {
        const path = BLOG_WRITING_OVERRIDE_FIELDS[field].path;
        let target = next;
        for (let index = 0; index < path.length - 1; index += 1) target = target[path[index]];
        target[path[path.length - 1]] = value;
    }
    return { projection: next, overrides };
}

module.exports = {
    BLOG_WRITING_OVERRIDE_FIELDS,
    normalizeBlogWritingOverrides,
    validateBlogWritingOverrides,
    applyBlogWritingOverridesToProjection
};
