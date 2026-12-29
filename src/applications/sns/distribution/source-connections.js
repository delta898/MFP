'use strict';

const {
    createLegacyNaverConnection,
    createLegacyWordPressConnection
} = require('../../../services/publishing-connections/connection-catalog');
const { resolveWordPressFeedUrl } = require('../../../utilities/feeds/configured-blog-feeds');

function wordPressIdentity(siteUrl = '') {
    const raw = String(siteUrl || '').trim();
    try {
        const parsed = new URL(raw);
        const path = parsed.pathname.replace(/\/+$/, '');
        return `${parsed.host.toLowerCase()}${path === '/' ? '' : path}`;
    } catch (_error) {
        return raw.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    }
}

function listSnsSourceConnections(config = {}) {
    const platforms = config.platforms && typeof config.platforms === 'object' ? config.platforms : {};
    const naver = Array.isArray(platforms.naver?.connections) && platforms.naver.connections.length
        ? platforms.naver.connections
        : [createLegacyNaverConnection(platforms.naver?.user_id || config.NAVER_ID)].filter(Boolean);
    const wordpress = Array.isArray(platforms.wordpress?.connections) && platforms.wordpress.connections.length
        ? platforms.wordpress.connections
        : [createLegacyWordPressConnection(
            platforms.wordpress?.url || config.WORDPRESS_URL,
            platforms.wordpress?.user_id || config.WORDPRESS_USER_ID
        )].filter(Boolean);

    return [
        ...naver.map((connection) => {
            const blogId = String(connection.blogId || connection.userId || '').trim();
            return {
                id: String(connection.id || '').trim(),
                provider: 'naver',
                label: blogId,
                sourceIdentity: `naver:${blogId.toLowerCase()}`,
                url: blogId ? `https://rss.blog.naver.com/${encodeURIComponent(blogId)}.xml` : '',
                active: connection.active !== false,
                isDefault: connection.isDefault === true,
                legacy: connection.legacy === true
            };
        }),
        ...wordpress.map((connection) => {
            const siteUrl = String(connection.siteUrl || '').trim();
            const identity = wordPressIdentity(siteUrl);
            return {
                id: String(connection.id || '').trim(),
                provider: 'wordpress',
                label: identity,
                sourceIdentity: `wordpress:${identity.toLowerCase()}`,
                url: resolveWordPressFeedUrl(siteUrl),
                active: connection.active !== false,
                isDefault: connection.isDefault === true,
                legacy: connection.legacy === true
            };
        })
    ].filter((connection) => connection.id && connection.label && connection.url);
}

function resolveSelectedSnsSourceConnections(config = {}) {
    const connections = listSnsSourceConnections(config);
    if (Array.isArray(config.SNS_SOURCE_CONNECTION_IDS)) {
        const selectedIds = new Set(config.SNS_SOURCE_CONNECTION_IDS.map((id) => String(id || '').trim()));
        return connections.filter((connection) => selectedIds.has(connection.id) && connection.active);
    }

    const sourceProviders = new Set(Array.isArray(config.SNS_SOURCE_BLOGS)
        ? config.SNS_SOURCE_BLOGS.map((provider) => String(provider || '').trim().toLowerCase())
        : []);
    return ['naver', 'wordpress']
        .filter((provider) => sourceProviders.has(provider))
        .map((provider) => connections.find((connection) => connection.provider === provider && connection.active && connection.isDefault)
            || connections.find((connection) => connection.provider === provider && connection.active))
        .filter(Boolean);
}

function toSnsFeedDefinitions(config = {}) {
    return resolveSelectedSnsSourceConnections(config).map((connection) => ({
        id: connection.id,
        sourceConnectionId: connection.id,
        sourceConnectionLabel: connection.label,
        sourceIdentity: connection.sourceIdentity,
        sourcePlatform: connection.provider,
        sourceLabel: connection.provider === 'naver'
            ? `네이버 · ${connection.label}`
            : `WordPress · ${connection.label}`,
        legacy: connection.legacy,
        legacyProviderSelection: !Array.isArray(config.SNS_SOURCE_CONNECTION_IDS),
        url: connection.url
    }));
}

module.exports = {
    wordPressIdentity,
    listSnsSourceConnections,
    resolveSelectedSnsSourceConnections,
    toSnsFeedDefinitions
};
