const test = require('node:test');
const assert = require('node:assert/strict');
const { createBlogKeywordDiscoveryApplication, tokenizeSubject } = require('./application');

test('tokenizes a Korean writing subject without using the whole sentence as a search keyword', async () => {
    assert.deepEqual(tokenizeSubject('설악산 신흥사 통일대불과 통일대법당'), ['통일대법당', '통일대불', '설악산']);
    let analyzed = null;
    const service = createBlogKeywordDiscoveryApplication({
        knowledgeRegistry: { async fetchForRoute() { return []; } },
        retrievalService: { async buildContextPacket() { return {}; } },
        keywordResearchApplication: {
            async analyze(input) {
                analyzed = input;
                const measured = (keyword, volume, opportunity = 1) => ({
                    keyword,
                    monthly_search_volume: { total: volume },
                    estimated_weekly_search_volume: volume,
                    weekly_new_blog_documents: { count: 1 },
                    competition_strength: { level: '낮음' },
                    opportunity: { estimated_weekly_searches_per_new_document: opportunity }
                });
                return {
                    input_keywords: input.keywords.map((keyword) => measured(keyword, 10)),
                    related_candidates: [
                        measured('통일대불', 5000, 5),
                        measured('부산 관광', 50000, 10),
                        measured('신흥사 통일대불', 900, 4)
                    ]
                };
            }
        }
    });

    const candidates = await service.researchWritingKeywords({ subject: '설악산 신흥사 통일대불과 통일대법당' });
    assert.deepEqual(analyzed.keywords, ['통일대법당', '통일대불', '설악산']);
    assert.ok(!analyzed.keywords.includes('설악산 신흥사 통일대불과 통일대법당'));
    assert.equal(candidates[0].keyword, '통일대불');
    assert.equal(candidates.some((candidate) => candidate.keyword === '부산 관광'), false);
});

test('collects raw discovery seeds before querying the existing keyword research service', async () => {
    let received = null;
    const service = createBlogKeywordDiscoveryApplication({
        eventStore: { getLocalOwnerIdentity: () => ({ owner_user_id: 'owner-1' }) },
        retrievalService: {
            async buildContextPacket(input) {
                assert.equal(input.ownerUserId, 'owner-1');
                return {
                    owner_memory: {
                        profile: {
                            interests: { keywords: [{ value: '관심 키워드' }] },
                            activity: { recent_subjects: [{ subject: '최근 발행 글', stage: 'published' }] }
                        }
                    }
                };
            }
        },
        knowledgeRegistry: {
            async fetchForRoute(route, query) {
                assert.equal(route, 'content_ideas');
                assert.equal(query.kind, 'trends');
                return [{ kind: 'trends', items: [{ title: '최신 트렌드' }] }];
            }
        },
        keywordResearchApplication: {
            async analyze(input) {
                received = input;
                return {
                    input_keywords: input.keywords.map((keyword) => ({ keyword, is_input_keyword: true })),
                    related_candidates: []
                };
            }
        }
    });

    const result = await service.explore({ requestId: 'request-1' });
    assert.deepEqual(received.keywords, ['최신 트렌드', '관심 키워드', '최근 발행 글']);
    assert.equal(result.input_keywords[0].discovery_source.source, 'trend');
    assert.equal(result.input_keywords[1].discovery_source.source, 'profile');
    assert.equal(result.input_keywords[2].discovery_source.source, 'activity');
});

test('uses direct input as a seed without loading trend or memory candidates', async () => {
    let analysisInput = null;
    const service = createBlogKeywordDiscoveryApplication({
        knowledgeRegistry: { async fetchForRoute() { throw new Error('should not load trends'); } },
        retrievalService: { async buildContextPacket() { throw new Error('should not load memory'); } },
        keywordResearchApplication: {
            async analyze(input) {
                analysisInput = input;
                return { input_keywords: input.keywords.map((keyword) => ({ keyword })), related_candidates: [] };
            }
        }
    });

    const result = await service.explore({ keywords: '서현역 고기집, 단체 모임' });
    assert.deepEqual(analysisInput.keywords, ['서현역 고기집', '단체 모임']);
    assert.equal(result.discovery_mode, 'search');
    assert.equal(result.input_keywords[0].discovery_source.source_label, '직접 검색');
});

test('records keyword exploration through the keyword discovery smart capability', async () => {
    let usageInput = null;
    const service = createBlogKeywordDiscoveryApplication({
        knowledgeRegistry: { async fetchForRoute() { throw new Error('should not load trends'); } },
        retrievalService: { async buildContextPacket() { throw new Error('should not load memory'); } },
        keywordResearchApplication: {
            async analyze(input) { return { input_keywords: input.keywords.map((keyword) => ({ keyword })), related_candidates: [] }; }
        },
        smartUsageService: {
            async run(capability, input, action) {
                usageInput = { capability, input };
                return { result: await action(), sessionId: input.sessionId, usage: { capability, remaining: 18 } };
            }
        }
    });

    const result = await service.explore({ keywords: '키보드 추천', sessionId: 'keyword-session', operationId: 'keyword-op' });
    assert.equal(usageInput.capability, 'keyword_discovery');
    assert.equal(usageInput.input.sessionId, 'keyword-session');
    assert.equal(result.smart_usage.remaining, 18);
});
