const { parseKeywords } = require('../../../utilities/text/keyword-input');
const { collectKeywordDiscoverySeeds } = require('./seed-collector');
const { flattenTrendKnowledge, normalizeKey } = require('../../../services/recommendations/topic-candidate-generator');

function getOwnerUserId(eventStore) {
    const owner = eventStore && typeof eventStore.getLocalOwnerIdentity === 'function'
        ? eventStore.getLocalOwnerIdentity()
        : null;
    return String(owner?.owner_user_id || '').trim();
}

function decorateInputKeywords(analysis = {}, seeds = []) {
    const sourceByKey = new Map(seeds.map((seed) => [
        String(seed.keyword || '').replace(/\s+/g, '').toLocaleLowerCase('ko-KR'),
        seed
    ]));
    return {
        ...analysis,
        input_keywords: (Array.isArray(analysis.input_keywords) ? analysis.input_keywords : []).map((item) => {
            const key = String(item?.keyword || '').replace(/\s+/g, '').toLocaleLowerCase('ko-KR');
            const seed = sourceByKey.get(key);
            return seed ? { ...item, discovery_source: seed } : item;
        }),
        discovery_seeds: seeds
    };
}

function trendMatchesSubject(keyword, subject) {
    const subjectWords = new Set(String(subject || '').toLocaleLowerCase('ko-KR')
        .split(/[^\p{L}\p{N}]+/u)
        .map((word) => word.trim())
        .filter((word) => word.length >= 2));
    const trendWords = String(keyword || '').toLocaleLowerCase('ko-KR')
        .split(/[^\p{L}\p{N}]+/u)
        .map((word) => word.trim())
        .filter((word) => word.length >= 2);
    return trendWords.some((word) => subjectWords.has(word));
}

function tokenizeSubject(subject) {
    const particles = /(으로부터|으로|에서|에게|까지|부터|처럼|보다|과|와|은|는|이|가|을|를|의|에|로|도|만|랑)$/u;
    const tokens = String(subject || '').toLocaleLowerCase('ko-KR')
        .split(/[^\p{L}\p{N}]+/u)
        .map((token) => token.trim().replace(particles, ''))
        .filter((token) => token.length >= 2);
    const seen = new Set();
    return tokens.filter((token) => {
        const key = normalizeKey(token);
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
    }).sort((a, b) => b.length - a.length).slice(0, 3);
}

function scoreWritingCandidate(candidate, subjectTokens) {
    const normalizedKeyword = normalizeKey(candidate?.keyword);
    const tokenMatches = subjectTokens.filter((token) => normalizedKeyword.includes(normalizeKey(token))).length;
    const monthlyVolume = Number(candidate?.monthly_search_volume?.total ?? candidate?.monthly_search_volume);
    const opportunity = Number(candidate?.opportunity?.estimated_weekly_searches_per_new_document ?? candidate?.opportunity);
    const safeLog = (value) => Number.isFinite(value) && value > 0 ? Math.log1p(value) : 0;
    if (tokenMatches === 0) return Number.NEGATIVE_INFINITY;
    return (tokenMatches / Math.max(subjectTokens.length, 1)) * 100
        + Math.min(safeLog(monthlyVolume), 20) * 1.5
        + Math.min(safeLog(opportunity), 10);
}

function createBlogKeywordDiscoveryApplication(options = {}) {
    const {
        knowledgeRegistry,
        retrievalService,
        eventStore,
        smartUsageService = null,
        keywordResearchApplication
    } = options;

    if (!knowledgeRegistry || typeof knowledgeRegistry.fetchForRoute !== 'function') {
        throw new Error('knowledgeRegistry is required');
    }
    if (!retrievalService || typeof retrievalService.buildContextPacket !== 'function') {
        throw new Error('retrievalService is required');
    }
    if (!keywordResearchApplication || typeof keywordResearchApplication.analyze !== 'function') {
        throw new Error('keywordResearchApplication is required');
    }

    return {
        async researchWritingKeywords({ subject } = {}) {
            const normalizedSubject = String(subject || '').replace(/\s+/g, ' ').trim().slice(0, 120);
            if (!normalizedSubject || (typeof keywordResearchApplication.isConfigured === 'function'
                && !keywordResearchApplication.isConfigured())) return [];

            let knowledge = [];
            try {
                knowledge = await knowledgeRegistry.fetchForRoute('content_ideas', {
                    kind: 'trends',
                    limit: 8
                }, {
                    channel: 'ui',
                    requestId: 'blog-writing-keyword-selection',
                    user: { id: 'ui:blog-writing', channel: 'ui' }
                });
            } catch (_error) {
                // Trend data is optional; the topic-derived keyword research can still run.
            }
            const trendSeeds = flattenTrendKnowledge(knowledge)
                .map((entry) => String(entry?.item?.metadata?.keyword || entry?.item?.keyword || entry?.item?.title || '').trim())
                .filter((keyword) => keyword && trendMatchesSubject(keyword, normalizedSubject))
                .slice(0, 2);
            const subjectTokens = tokenizeSubject(normalizedSubject);
            const seedKeywords = [...subjectTokens, ...trendSeeds]
                .filter((keyword, index, values) => values.findIndex((item) => normalizeKey(item) === normalizeKey(keyword)) === index)
                .slice(0, 3);
            if (seedKeywords.length === 0) return [];
            const analysis = await keywordResearchApplication.analyze({
                subject: normalizedSubject,
                keywords: seedKeywords,
                related_assist: true,
                related_limit: 8
            });
            const candidates = [
                ...(Array.isArray(analysis?.related_candidates) ? analysis.related_candidates : []),
                ...(Array.isArray(analysis?.input_keywords) ? analysis.input_keywords : [])
            ];
            const seen = new Set();
            return candidates
                .filter((candidate) => {
                    const key = normalizeKey(candidate?.keyword);
                    const volume = candidate?.monthly_search_volume?.total;
                    if (!key || seen.has(key) || volume === null || volume === undefined || !Number.isFinite(Number(volume))) return false;
                    seen.add(key);
                    return true;
                })
                .map((candidate) => ({ candidate, score: scoreWritingCandidate(candidate, subjectTokens) }))
                .filter((item) => Number.isFinite(item.score))
                .sort((a, b) => b.score - a.score)
                .slice(0, 8)
                .map(({ candidate }) => ({
                    keyword: String(candidate.keyword).trim().slice(0, 80),
                    monthly_search_volume: candidate.monthly_search_volume?.total ?? null,
                    estimated_weekly_search_volume: candidate.estimated_weekly_search_volume ?? null,
                    weekly_new_blog_documents: candidate.weekly_new_blog_documents?.count ?? null,
                    competition: candidate.competition_strength?.level || null,
                    opportunity: candidate.opportunity?.estimated_weekly_searches_per_new_document ?? null
                }));
        },
        async explore({ requestId, keywords, excludedKeywords, sessionId, operationId } = {}) {
            const runExplore = async () => {
            const requestedKeywords = parseKeywords(keywords).slice(0, 3);
            const ownerUserId = getOwnerUserId(eventStore);
            const userId = ownerUserId || 'ui:local';
            let seeds;
            if (requestedKeywords.length > 0) {
                seeds = requestedKeywords.map((keyword) => ({
                    keyword,
                    source: 'search',
                    source_label: '직접 검색',
                    source_detail: '직접 입력한 키워드'
                }));
            } else {
                const memory = await retrievalService.buildContextPacket({
                    conversationId: 'ui:keyword-discovery',
                    userId,
                    ownerUserId,
                    limit: 12
                });
                const knowledge = await knowledgeRegistry.fetchForRoute('content_ideas', {
                    kind: 'trends',
                    limit: 8
                }, {
                    channel: 'ui',
                    requestId: String(requestId || ''),
                    user: { id: userId, channel: 'ui' },
                    memory
                });
                seeds = collectKeywordDiscoverySeeds({
                    knowledge,
                    ownerProfile: memory?.owner_memory?.profile,
                    excludedKeywords
                });
            }
            if (seeds.length === 0) {
                return {
                    input_keywords: [],
                    related_candidates: [],
                    candidate_pool_size: 0,
                    discovery_seeds: [],
                    discovery_mode: requestedKeywords.length > 0 ? 'search' : 'explore'
                };
            }
            const analysis = await keywordResearchApplication.analyze({
                subject: seeds[0].keyword,
                keywords: seeds.map((seed) => seed.keyword),
                related_assist: true
            });
            return {
                ...decorateInputKeywords(analysis, seeds),
                discovery_mode: requestedKeywords.length > 0 ? 'search' : 'explore'
            };
            };

            if (!smartUsageService) return runExplore();
            const usageResult = await smartUsageService.run('keyword_discovery', {
                sessionId,
                operationId: operationId || requestId,
                metadata: {
                    surface: 'blog.quick',
                    mode: parseKeywords(keywords).length > 0 ? 'search' : 'explore'
                }
            }, runExplore);
            return {
                ...usageResult.result,
                smart_usage: usageResult.usage,
                smart_usage_session_id: usageResult.sessionId
            };
        }
    };
}

module.exports = {
    createBlogKeywordDiscoveryApplication,
    decorateInputKeywords,
    tokenizeSubject,
    scoreWritingCandidate
};
