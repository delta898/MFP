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

function applyPublishingConnectionLimit(catalog = {}, limit) {
    const connections = Array.isArray(catalog.connections) ? catalog.connections : [];
    const capacity = Number.isSafeInteger(limit) && limit >= 0 ? limit : 0;
    const preferred = String(catalog.defaultConnectionId || '');
    const active = connections.filter((connection) => connection.active !== false);
    const ordered = [
        ...active.filter((connection) => connection.id === preferred),
        ...active.filter((connection) => connection.id !== preferred)
    ];
    const allowed = new Set(ordered.slice(0, capacity).map((connection) => connection.id));
    const defaultConnectionId = ordered.find((connection) => allowed.has(connection.id))?.id || '';
    return {
        defaultConnectionId,
        connections: connections.map((connection) => ({
            ...connection,
            active: allowed.has(connection.id),
            limitPaused: connection.active !== false && !allowed.has(connection.id),
            isDefault: connection.id === defaultConnectionId
        }))
    };
}

async function getPublishingConnectionLimit(license, provider) {
    if (typeof license?.checkLicenseStatus !== 'function') return 0;
    try {
        const status = await license.checkLicenseStatus({ quiet: true });
        const limits = status?.success === true ? validatePublishingConnectionLimits(status.publishingConnectionLimits) : null;
        return limits?.[provider] ?? 0;
    } catch (_error) {
        return 0;
    }
}

module.exports = {
    SUPPORTED_PUBLISHING_PROVIDERS,
    validatePublishingConnectionLimits,
    applyPublishingConnectionLimit,
    getPublishingConnectionLimit
};
