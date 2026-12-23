'use strict';

const { createLegacyNaverConnection, createLegacyWordPressConnection } = require('../../../services/publishing-connections/connection-catalog');

function availableConnections(config = {}) {
    const platforms = config.platforms && typeof config.platforms === 'object' ? config.platforms : {};
    const naver = Array.isArray(platforms.naver?.connections) && platforms.naver.connections.length
        ? platforms.naver.connections
        : [createLegacyNaverConnection(platforms.naver?.user_id || config.NAVER_ID)].filter(Boolean);
    const wordpress = Array.isArray(platforms.wordpress?.connections) && platforms.wordpress.connections.length
        ? platforms.wordpress.connections
        : [createLegacyWordPressConnection(platforms.wordpress?.url || config.WORDPRESS_URL, platforms.wordpress?.user_id || config.WORDPRESS_USER_ID)].filter(Boolean);
    return [
        ...naver.filter((connection) => connection.active !== false).map((connection) => ({
            id: String(connection.id || ''), provider: 'naver', label: String(connection.blogId || connection.userId || ''), isDefault: connection.isDefault === true
        })),
        ...wordpress.filter((connection) => connection.active !== false).map((connection) => ({
            id: String(connection.id || ''), provider: 'wordpress', label: wordPressHost(connection.siteUrl), isDefault: connection.isDefault === true
        }))
    ].filter((connection) => connection.id);
}

function wordPressHost(value = '') {
    try { return new URL(String(value || '').trim()).host; }
    catch (_error) { return String(value || '').trim().replace(/^https?:\/\//i, '').split('/')[0]; }
}

function createCardNewsSourceSettingsApplication(deps = {}) {
    const {
        config = {},
        configRepository,
        normalizeBuiltinSources,
        normalizeRssSources
    } = deps;

    return {
        getSettings() {
            return { fields: {
                CARD_NEWS_BUILTIN_SOURCES: normalizeBuiltinSources(config.CARD_NEWS_BUILTIN_SOURCES),
                CARD_NEWS_CONNECTION_IDS: Array.isArray(config.CARD_NEWS_CONNECTION_IDS) ? config.CARD_NEWS_CONNECTION_IDS : null,
                CARD_NEWS_AVAILABLE_CONNECTIONS: availableConnections(config),
                CARD_NEWS_RSS_SOURCES: normalizeRssSources(config.CARD_NEWS_RSS_SOURCES)
            } };
        },

        saveSettings(requestBody = {}) {
            const values = requestBody.values && typeof requestBody.values === 'object' ? requestBody.values : {};
            const available = availableConnections(config);
            const availableIds = new Set(available.map((connection) => connection.id));
            const hasConnectionSelection = Array.isArray(values.CARD_NEWS_CONNECTION_IDS);
            const selectedBuiltinSources = normalizeBuiltinSources(values.CARD_NEWS_BUILTIN_SOURCES);
            const connectionIds = hasConnectionSelection
                ? [...new Set(values.CARD_NEWS_CONNECTION_IDS
                    .map((id) => String(id || '').trim()).filter((id) => availableIds.has(id)))]
                : available.filter((connection) => connection.isDefault && selectedBuiltinSources.includes(connection.provider)).map((connection) => connection.id);
            const builtinSources = hasConnectionSelection || connectionIds.length
                ? [...new Set(available.filter((connection) => connectionIds.includes(connection.id)).map((connection) => connection.provider))]
                : selectedBuiltinSources;
            const persistedConnectionIds = hasConnectionSelection || connectionIds.length ? connectionIds : null;
            const rssSources = normalizeRssSources(values.CARD_NEWS_RSS_SOURCES, { strict: true });
            const { path, document } = configRepository.read();
            document.content = document.content && typeof document.content === 'object' ? document.content : {};
            document.content.card_news = document.content.card_news && typeof document.content.card_news === 'object'
                ? document.content.card_news
                : {};
            document.content.card_news.builtin_sources = builtinSources;
            if (persistedConnectionIds) document.content.card_news.connection_ids = persistedConnectionIds;
            else delete document.content.card_news.connection_ids;
            document.content.card_news.rss_sources = rssSources;
            configRepository.write(path, document);

            config.CARD_NEWS_BUILTIN_SOURCES = builtinSources;
            config.CARD_NEWS_CONNECTION_IDS = persistedConnectionIds || undefined;
            config.CARD_NEWS_RSS_SOURCES = rssSources;
            config.content = config.content && typeof config.content === 'object' ? config.content : {};
            config.content.card_news = config.content.card_news && typeof config.content.card_news === 'object'
                ? config.content.card_news
                : {};
            config.content.card_news.builtin_sources = builtinSources;
            if (persistedConnectionIds) config.content.card_news.connection_ids = persistedConnectionIds;
            else delete config.content.card_news.connection_ids;
            config.content.card_news.rss_sources = rssSources;
            return {
                fields: {
                    CARD_NEWS_BUILTIN_SOURCES: builtinSources,
                    CARD_NEWS_CONNECTION_IDS: persistedConnectionIds,
                    CARD_NEWS_AVAILABLE_CONNECTIONS: available,
                    CARD_NEWS_RSS_SOURCES: rssSources
                },
                message: '카드뉴스 소스를 적용했습니다.'
            };
        }
    };
}

module.exports = { createCardNewsSourceSettingsApplication };
