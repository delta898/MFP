const axios = require('axios');
const { normalizeHashtagTokens } = require('../../../services/social/publishing-content');
const { buildEntryKey } = require('./sns-sheet-store');
const { extractFeedSummary, extractOgImage, extractOgDescription } = require('../../../utilities/feeds/feed-entry');
const { sortOldestFirst } = require('../../../utilities/feeds/configured-blog-feeds');
const { resolveWordPressFeedUrl } = require('../../../utilities/feeds/configured-blog-feeds');
const { toSnsFeedDefinitions, listSnsSourceConnections } = require('./source-connections');

function normalizeSourceBlogs(value) {
    const source = Array.isArray(value) ? value : [];
    return [...new Set(source.map((item) => String(item || '').trim().toLowerCase()))]
        .filter((item) => item === 'naver' || item === 'wordpress');
}

function resolveSnsFeedDefinitions(config = {}) {
    return toSnsFeedDefinitions(config);
}

function validateSnsDiscoveryConfig(config = {}, feedDefinitions = resolveSnsFeedDefinitions(config)) {
    const errors = [];
    const channels = Array.isArray(config.BUFFER_CHANNELS) ? config.BUFFER_CHANNELS : [];
    const sourceBlogs = normalizeSourceBlogs(config.SNS_SOURCE_BLOGS);
    const selectedConnectionIds = Array.isArray(config.SNS_SOURCE_CONNECTION_IDS)
        ? [...new Set(config.SNS_SOURCE_CONNECTION_IDS.map((id) => String(id || '').trim()).filter(Boolean))]
        : [];
    if (!String(config.BUFFER_API_KEY || '').trim()) errors.push('Buffer API Key');
    if (!String(config.BUFFER_ORGANIZATION_ID || '').trim()) errors.push('Buffer Organization');
    if (channels.length === 0) errors.push('Buffer 발행 채널');
    if ((Array.isArray(config.SNS_SOURCE_CONNECTION_IDS) && selectedConnectionIds.length === 0)
        || (!Array.isArray(config.SNS_SOURCE_CONNECTION_IDS) && sourceBlogs.length === 0)) errors.push('SNS 발행 대상 블로그');

    const allConnections = listSnsSourceConnections(config);
    const selectedSourceIds = Array.isArray(config.SNS_SOURCE_CONNECTION_IDS)
        ? new Set(selectedConnectionIds)
        : new Set(allConnections.filter((connection) => sourceBlogs.includes(connection.provider)).map((connection) => connection.id));
    const activeSourceIds = new Set(feedDefinitions.map((feed) => feed.sourceConnectionId));
    const unavailableSourceConnections = [...selectedSourceIds].filter((id) => !activeSourceIds.has(id));
    const unavailableSourceBlogs = Array.isArray(config.SNS_SOURCE_CONNECTION_IDS)
        ? []
        : sourceBlogs.filter((provider) => !allConnections.some((connection) => connection.provider === provider));
    if (unavailableSourceBlogs.length > 0 && activeSourceIds.size === 0) {
        for (const provider of unavailableSourceBlogs) errors.push(provider === 'naver' ? '네이버 블로그 ID' : 'WordPress URL');
    }
    if (selectedSourceIds.size > 0 && activeSourceIds.size === 0) {
        errors.push('활성화된 공유 블로그 연결');
    }
    return {
        ready: errors.length === 0,
        errors,
        channels,
        sourceBlogs,
        selectedSourceIds: [...selectedSourceIds],
        unavailableSourceConnections,
        unavailableSourceBlogs
    };
}

function createSnsRssDiscovery(options = {}) {
    const {
        CONFIG,
        License,
        fetchFeed,
        store,
        sourceBaselines,
        getEnableSnsDistribution,
        Logger
    } = options;
    const httpClient = options.httpClient || axios;
    if (!CONFIG || !License || typeof fetchFeed !== 'function' || !store || !sourceBaselines
        || typeof sourceBaselines.get !== 'function' || typeof sourceBaselines.markInitialized !== 'function'
        || typeof getEnableSnsDistribution !== 'function') {
        throw new Error('SNS RSS Discovery 의존성이 올바르지 않습니다.');
    }

    async function resolvePageMetadata(pageUrl) {
        try {
            const response = await httpClient.get(pageUrl, {
                timeout: 8000,
                maxRedirects: 3,
                headers: {
                    'User-Agent': 'Mozilla/5.0',
                    'Accept': 'text/html,application/xhtml+xml'
                },
                validateStatus: () => true
            });
            if (response.status < 200 || response.status >= 300 || typeof response.data !== 'string') {
                return { imageUrl: '', summary: '' };
            }
            return {
                imageUrl: extractOgImage(response.data, pageUrl),
                summary: extractOgDescription(response.data)
            };
        } catch (error) {
            Logger?.debug?.(`🔎 [SNS] 원문 메타데이터 조회 실패 (${pageUrl}): ${error.message}`);
            return { imageUrl: '', summary: '' };
        }
    }

    async function resolvePageImage(pageUrl) {
        const metadata = await resolvePageMetadata(pageUrl);
        return metadata.imageUrl;
    }

    async function run(trigger = 'auto') {
        const runLabel = `[SNS][RSS][${trigger}]`;
        Logger?.info?.(`${runLabel} RSS 확인 요청을 시작합니다.`);

        if (CONFIG.SNS_PUBLISH_ENABLED !== true) {
            Logger?.warn?.(`${runLabel} 중단: SNS 자동 발행이 비활성화되어 있습니다.`);
            return {
                success: false,
                code: 'SNS_DISTRIBUTION_DISABLED',
                message: 'SNS 자동 발행이 비활성화되어 있습니다.'
            };
        }

        const license = await License.checkLicenseStatus({ quiet: true });
        if (!license?.success) {
            Logger?.warn?.(`${runLabel} 중단: 라이선스 확인 실패 (${license?.message || '원인 미상'})`);
            return {
                success: false,
                code: 'LICENSE_STATUS_FAILED',
                message: license?.message || '라이선스 확인에 실패했습니다.'
            };
        }
        if (!getEnableSnsDistribution(license.features)) {
            Logger?.warn?.(`${runLabel} 중단: SNS 자동 발행 capability가 비활성화되어 있습니다.`);
            return {
                success: false,
                code: 'SNS_CAPABILITY_DISABLED',
                message: 'SNS 자동 발행 capability가 비활성화되어 있습니다.'
            };
        }

        const feedDefinitions = resolveSnsFeedDefinitions(CONFIG);
        const readiness = validateSnsDiscoveryConfig(CONFIG, feedDefinitions);
        if (!readiness.ready) {
            Logger?.warn?.(`${runLabel} 중단: 설정이 부족합니다 (${readiness.errors.join(', ')})`);
            return {
                success: false,
                code: 'SNS_CONFIG_INCOMPLETE',
                message: `SNS 자동 발행 설정이 부족합니다: ${readiness.errors.join(', ')}`
            };
        }

        const descriptors = [];
        const feedSummaries = [];
        const failures = [];
        let discoveredCount = 0;
        let duplicateCount = 0;

        for (const feed of feedDefinitions) {
            Logger?.info?.(`${runLabel} 피드 조회 시작: ${feed.sourceLabel} (${feed.url})`);
            let items;
            try {
                items = await fetchFeed(feed.url);
            } catch (error) {
                Logger?.error?.(`${runLabel} 피드 조회 실패: ${feed.sourceLabel} (${feed.url}) - ${error.message}`);
                failures.push({ sourceConnectionId: feed.sourceConnectionId, label: feed.sourceLabel, message: error.message });
                feedSummaries.push({
                    sourceConnectionId: feed.sourceConnectionId,
                    sourcePlatform: feed.sourcePlatform,
                    sourceLabel: feed.sourceLabel,
                    feedUrl: feed.url,
                    discoveredCount: 0,
                    newCount: 0,
                    error: error.message
                });
                continue;
            }
            discoveredCount += items.length;
            const summary = {
                sourceConnectionId: feed.sourceConnectionId,
                sourcePlatform: feed.sourcePlatform,
                sourceLabel: feed.sourceLabel,
                feedUrl: feed.url,
                discoveredCount: items.length,
                newCount: 0,
                baselineCount: 0
            };
            Logger?.info?.(`${runLabel} 피드 조회 완료: ${feed.sourceLabel}, 발견 ${items.length}건`);

            let baseline;
            try { baseline = sourceBaselines.get(feed.sourceConnectionId); }
            catch (error) {
                failures.push({ sourceConnectionId: feed.sourceConnectionId, label: feed.sourceLabel, message: error.message });
                summary.error = error.message;
                feedSummaries.push(summary);
                continue;
            }

            const entryCandidates = sortOldestFirst(items).map((item) => ({
                guid: String(item.guid || '').trim(),
                sourcePlatform: feed.sourcePlatform,
                sourceConnectionId: feed.sourceConnectionId,
                sourceIdentity: feed.sourceIdentity,
                sourceLabel: feed.sourceLabel,
                sourceConnectionLabel: feed.sourceConnectionLabel,
                sourceConnectionLegacy: feed.legacy === true,
                title: String(item.title || '').trim(),
                summary: String(item.summary || extractFeedSummary(item.description, item.content)).trim(),
                hashtags: normalizeHashtagTokens((Array.isArray(item.categories) ? item.categories : [])
                    .filter((category) => typeof category === 'string')).join(' '),
                originalUrl: String(item.link || '').trim(),
                imageUrl: String(item.imageUrl || '').trim(),
                rssPublishedAt: String(item.pubDate || '').trim()
            }));

            if (!baseline) {
                const fingerprints = entryCandidates.map((entry) => {
                    try { return buildEntryKey(entry); } catch (_error) { return ''; }
                }).filter(Boolean);
                try {
                    sourceBaselines.markInitialized(feed.sourceConnectionId, fingerprints);
                    summary.baselineCount = entryCandidates.length;
                    Logger?.info?.(`${runLabel} 첫 수집 기준선 저장: ${feed.sourceLabel}, ${summary.baselineCount}건`);
                } catch (error) {
                    failures.push({ sourceConnectionId: feed.sourceConnectionId, label: feed.sourceLabel, message: error.message });
                    summary.error = error.message;
                }
                feedSummaries.push(summary);
                continue;
            }

            const baselineKeys = new Set(Array.isArray(baseline.fingerprints) ? baseline.fingerprints : []);

            for (const entry of entryCandidates) {
                let fingerprint;
                try { fingerprint = buildEntryKey(entry); }
                catch (error) {
                    Logger?.warn?.(`⚠️ [SNS] RSS 항목 식별 실패 (${entry.originalUrl || entry.title}): ${error.message}`);
                    continue;
                }
                if (baselineKeys.has(fingerprint)) {
                    duplicateCount += 1;
                    continue;
                }

                if (!entry.imageUrl || !entry.summary) {
                    const metadata = await resolvePageMetadata(entry.originalUrl);
                    if (!entry.imageUrl) entry.imageUrl = metadata.imageUrl;
                    if (!entry.summary) entry.summary = metadata.summary;
                }
                descriptors.push({
                    entry,
                    status: '대기'
                });
                summary.newCount += 1;
            }

            feedSummaries.push(summary);
        }

        let appendResult;
        try {
            appendResult = descriptors.length > 0
                ? await store.appendEntriesDeliveries({ entries: descriptors, channels: readiness.channels })
                : { addedEntryCount: 0, addedCount: 0 };
        } catch (error) {
            Logger?.error?.(`${runLabel} SNS 시트 반영 실패: 신규 원문 ${descriptors.length}건, ${error.message}`);
            throw error;
        }
        const result = {
            success: true,
            code: 'SNS_DISCOVERY_COMPLETED',
            data: {
                trigger,
                discoveredCount,
                newEntryCount: Number(appendResult?.addedEntryCount || 0),
                addedDeliveryCount: Number(appendResult?.addedCount || 0),
                duplicateCount,
                unavailableSourceConnections: readiness.unavailableSourceConnections,
                unavailableSourceBlogs: readiness.unavailableSourceBlogs,
                failures,
                feedSummaries
            }
        };
        Logger?.info?.(
            `✅ ${runLabel} RSS 확인 완료: 피드 ${feedSummaries.length}개, 발견 ${discoveredCount}건, 신규 원문 ${result.data.newEntryCount}건, `
            + `채널별 행 ${result.data.addedDeliveryCount}건, 중복 ${duplicateCount}건`
        );
        return result;
    }

    return {
        run,
        resolvePageMetadata,
        resolvePageImage
    };
}

module.exports = {
    normalizeSourceBlogs,
    resolveWordPressFeedUrl,
    resolveSnsFeedDefinitions,
    sortOldestFirst,
    resolveWordPressFeedUrl,
    validateSnsDiscoveryConfig,
    createSnsRssDiscovery
};
