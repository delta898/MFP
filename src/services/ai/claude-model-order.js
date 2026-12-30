'use strict';

const FAMILY_ORDER = ['fable', 'opus', 'sonnet', 'haiku'];

function claudeModelOrderKey(model) {
    const code = String(model?.code || '').toLowerCase();
    const name = String(model?.name || '').toLowerCase();
    if (code === 'default' || /^default(?:\b|$)/.test(name)) return { default: true, version: [], family: -1 };
    const familyPattern = /(?:^|[^a-z])(fable|opus|sonnet|haiku)(?=$|[^a-z])/;
    const match = code.match(familyPattern) || name.match(familyPattern);
    if (!match) return { default: false, version: [], family: FAMILY_ORDER.length };
    // Model IDs use hyphens, display names commonly use dots.
    const versionAfterFamily = (familyMatch) => familyMatch?.input
        .slice(familyMatch.index + familyMatch[0].length)
        .match(/^[\s._-]+(\d{1,2})(?:[.-](\d{1,2})(?!\d))?(?!\d)/);
    const version = versionAfterFamily(code.match(familyPattern)) || versionAfterFamily(name.match(familyPattern));
    return {
        default: false,
        version: version ? [Number(version[1]), Number(version[2] || 0)] : [],
        family: FAMILY_ORDER.indexOf(match[1])
    };
}

function sortClaudeModels(models) {
    return [...models].sort((left, right) => {
        const a = claudeModelOrderKey(left);
        const b = claudeModelOrderKey(right);
        if (a.default !== b.default) return a.default ? -1 : 1;
        for (let index = 0; index < 2; index++) {
            const delta = (b.version[index] ?? -1) - (a.version[index] ?? -1);
            if (delta) return delta;
        }
        return a.family - b.family;
    });
}

module.exports = { sortClaudeModels };
