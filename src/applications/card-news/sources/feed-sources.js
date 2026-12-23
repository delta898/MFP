const crypto = require('node:crypto');
const { resolveConfiguredBlogFeedDefinitions } = require('../../../utilities/feeds/configured-blog-feeds');
const { createLegacyNaverConnection, createLegacyWordPressConnection } = require('../../../services/publishing-connections/connection-catalog');

const CARD_NEWS_CUSTOM_RSS_SOURCE_LIMIT = 3;
const CARD_NEWS_BUILTIN_SOURCE_IDS = ['naver', 'wordpress'];

function compact(value, maxLength = 4000) {
    return String(value || '').trim().slice(0, maxLength);
}

function normalizeRssUrl(value) {
    const raw = compact(value);
    if (!raw) throw new Error('RSS 주소를 입력해 주세요.');
    let parsed;
    try {
        parsed = new URL(raw);
    } catch (_error) {
        throw new Error('RSS 주소가 올바르지 않습니다.');
    }
    if (parsed.protocol !== 'https:') throw new Error('RSS 주소는 https:// 형식이어야 합니다.');
    parsed.hash = '';
    parsed.hostname = parsed.hostname.toLowerCase();
    return parsed.toString();
}

function sourceIdForUrl(url) {
    return `rss-${crypto.createHash('sha256').update(url, 'utf8').digest('hex').slice(0, 12)}`;
}

function fallbackSourceName(url) {
    try { return new URL(url).hostname.replace(/^www\./i, ''); } catch (_error) { return 'RSS'; }
}

function wordPressHost(value = '') {
    try { return new URL(String(value || '').trim()).host; }
    catch (_error) { return String(value || '').trim().replace(/^https?:\/\//i, '').split('/')[0]; }
}

function normalizeCardNewsRssSources(value, options = {}) {
    const strict = options.strict === true;
    const items = Array.isArray(value) ? value : [];
    if (strict && items.length > CARD_NEWS_CUSTOM_RSS_SOURCE_LIMIT) {
        throw new Error(`추가 RSS는 최대 ${CARD_NEWS_CUSTOM_RSS_SOURCE_LIMIT}개까지 등록할 수 있습니다.`);
    }
    const results = [];
    const seenUrls = new Set();
    for (const item of items.slice(0, CARD_NEWS_CUSTOM_RSS_SOURCE_LIMIT)) {
        try {
            const url = normalizeRssUrl(item?.url);
            if (seenUrls.has(url)) continue;
            seenUrls.add(url);
            results.push({
                id: sourceIdForUrl(url),
                name: compact(item?.name, 80) || fallbackSourceName(url),
                url,
                enabled: item?.enabled !== false
            });
        } catch (error) {
            if (strict) throw error;
        }
    }
    return results;
}

function normalizeCardNewsBuiltinSources(value) {
    if (!Array.isArray(value)) return [...CARD_NEWS_BUILTIN_SOURCE_IDS];
    return [...new Set(value.map((item) => compact(item, 30).toLowerCase()))]
        .filter((item) => CARD_NEWS_BUILTIN_SOURCE_IDS.includes(item));
}

function resolveCardNewsFeedDefinitions(config = {}) {
    const enabledBuiltinSources = new Set(normalizeCardNewsBuiltinSources(config.CARD_NEWS_BUILTIN_SOURCES));
    const explicitConnectionIds = Array.isArray(config.CARD_NEWS_CONNECTION_IDS)
        ? new Set(config.CARD_NEWS_CONNECTION_IDS.map((id) => compact(id, 100)))
        : null;
    const configured = [];
    const addFeed = (id, sourcePlatform, label, url) => {
        if (!url || (explicitConnectionIds ? !explicitConnectionIds.has(id) : !enabledBuiltinSources.has(sourcePlatform))) return;
        configured.push({ id, label, sourcePlatform, url, origin: 'configured_blog' });
    };

    const naverConnections = Array.isArray(config.platforms?.naver?.connections) && config.platforms.naver.connections.length
        ? config.platforms.naver.connections
        : [createLegacyNaverConnection(config.platforms?.naver?.user_id || config.NAVER_ID)].filter(Boolean);
    const wordpressConnections = Array.isArray(config.platforms?.wordpress?.connections) && config.platforms.wordpress.connections.length
        ? config.platforms.wordpress.connections
        : [createLegacyWordPressConnection(config.platforms?.wordpress?.url || config.WORDPRESS_URL, config.platforms?.wordpress?.user_id || config.WORDPRESS_USER_ID)].filter(Boolean);
    for (const connection of naverConnections) {
        if (connection.active === false) continue;
        const blogId = compact(connection.blogId || connection.userId, 100);
        const id = compact(connection.id, 100) || `naver-${blogId}`;
        if (explicitConnectionIds || (connection.isDefault === true)) {
            addFeed(id, 'naver', blogId, `https://rss.blog.naver.com/${encodeURIComponent(blogId)}.xml`);
        }
    }
    for (const connection of wordpressConnections) {
        if (connection.active === false) continue;
        const siteUrl = compact(connection.siteUrl, 500);
        const feedUrl = resolveConfiguredBlogFeedDefinitions({ WORDPRESS_URL: siteUrl })[0]?.url;
        const id = compact(connection.id, 100) || `wordpress-${siteUrl}`;
        if (explicitConnectionIds || (connection.isDefault === true)) {
            addFeed(id, 'wordpress', wordPressHost(siteUrl), feedUrl);
        }
    }

    if (!Array.isArray(config.CARD_NEWS_CONNECTION_IDS)) {
        for (const feed of resolveConfiguredBlogFeedDefinitions(config)) {
            if (configured.some((item) => item.sourcePlatform === feed.sourcePlatform)) continue;
            const label = feed.sourcePlatform === 'naver' ? compact(config.NAVER_ID, 100) : wordPressHost(config.WORDPRESS_URL);
            addFeed(feed.sourcePlatform, feed.sourcePlatform, label, feed.url);
        }
    }
    const custom = normalizeCardNewsRssSources(config.CARD_NEWS_RSS_SOURCES).filter((source) => source.enabled).map((source) => ({
        id: source.id,
        label: source.name,
        sourcePlatform: source.id,
        url: source.url,
        origin: 'custom_rss'
    }));
    return [...configured, ...custom];
}

module.exports = {
    CARD_NEWS_CUSTOM_RSS_SOURCE_LIMIT,
    CARD_NEWS_BUILTIN_SOURCE_IDS,
    normalizeRssUrl,
    normalizeCardNewsBuiltinSources,
    normalizeCardNewsRssSources,
    resolveCardNewsFeedDefinitions
};
