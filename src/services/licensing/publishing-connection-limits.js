const SUPPORTED_PUBLISHING_PROVIDERS = Object.freeze([
    'naver_blog',
    'wordpress_site'
]);

function validatePublishingConnectionLimits(rawLimits) {
    if (!rawLimits || typeof rawLimits !== 'object' || Array.isArray(rawLimits)) return null;

    const limits = {};
    for (const provider of SUPPORTED_PUBLISHING_PROVIDERS) {
        const value = rawLimits[provider];
        if (!Number.isSafeInteger(value) || value < 0) return null;
        limits[provider] = value;
    }
    return limits;
}

module.exports = {
    SUPPORTED_PUBLISHING_PROVIDERS,
    validatePublishingConnectionLimits
};
