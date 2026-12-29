const test = require('node:test');
const assert = require('node:assert/strict');
const {
    resolveWordPressFeedUrl,
    resolveSnsFeedDefinitions,
    sortOldestFirst,
    createSnsRssDiscovery: createSnsRssDiscoveryWithDependencies
} = require('./sns-rss-discovery');

function createSnsRssDiscovery(options = {}) {
    const baselines = new Map();
    return createSnsRssDiscoveryWithDependencies({
        sourceBaselines: {
            get(id) { return baselines.get(id) || null; },
            markInitialized(id, fingerprints) { baselines.set(id, { initialized: true, fingerprints }); }
        },
        ...options
    });
}

function createBaseConfig(overrides = {}) {
    return {
        SNS_PUBLISH_ENABLED: true,
        SNS_SOURCE_BLOGS: ['naver'],
        BUFFER_API_KEY: 'buffer-key',
        BUFFER_ORGANIZATION_ID: 'organization-1',
        BUFFER_CHANNELS: [
            { id: 'channel-1', service: 'threads', displayName: 'Threads' }
        ],
        NAVER_ID: 'naver-user',
        WORDPRESS_URL: 'https://blog.example',
        ...overrides
    };
}

test('SNS feed definitions derive Naver and WordPress RSS URLs', () => {
    assert.equal(resolveWordPressFeedUrl('https://blog.example/subdir'), 'https://blog.example/subdir/feed/');
    assert.equal(resolveWordPressFeedUrl('https://blog.example/feed/'), 'https://blog.example/feed/');
    const feeds = resolveSnsFeedDefinitions(createBaseConfig());
    assert.equal(feeds.length, 1);
    assert.equal(feeds[0].sourcePlatform, 'naver');
    assert.equal(feeds[0].sourceConnectionLabel, 'naver-user');
    assert.equal(feeds[0].url, 'https://rss.blog.naver.com/naver-user.xml');
});

test('SNS feed entries are ordered oldest first', () => {
    const sorted = sortOldestFirst([
        { title: 'new', pubDate: '2026-07-29T03:00:00Z' },
        { title: 'old', pubDate: '2026-07-29T01:00:00Z' },
        { title: 'middle', pubDate: '2026-07-29T02:00:00Z' }
    ]);
    assert.deepEqual(sorted.map((item) => item.title), ['old', 'middle', 'new']);
});

test('SNS discovery requires both capability and app activation before fetching RSS', async () => {
    let fetchCount = 0;
    const createDiscovery = (config, capability) => createSnsRssDiscovery({
        CONFIG: config,
        License: {
            async checkLicenseStatus() {
                return { success: true, features: { enable_sns_distribution: capability } };
            }
        },
        fetchFeed: async () => {
            fetchCount += 1;
            return [];
        },
        store: {
            async listRows() { return []; },
            async appendEntriesDeliveries() { return { addedEntryCount: 0, addedCount: 0 }; }
        },
        getEnableSnsDistribution: (features) => features?.enable_sns_distribution === true
    });

    const disabled = await createDiscovery(createBaseConfig({ SNS_PUBLISH_ENABLED: false }), true).run();
    const noCapability = await createDiscovery(createBaseConfig(), false).run();

    assert.equal(disabled.code, 'SNS_DISTRIBUTION_DISABLED');
    assert.equal(noCapability.code, 'SNS_CAPABILITY_DISABLED');
    assert.equal(fetchCount, 0);
});

test('SNS discovery fetches only selected blogs and registers unseen entries as pending', async () => {
    const appended = [];
    const logLines = [];
    const feedItems = {
        naver: [
            {
                guid: 'naver-new',
                title: '네이버 새 글',
                summary: '네이버 새 글 요약',
                link: 'https://blog.naver.com/naver-user/2',
                pubDate: '2026-07-29T02:00:00Z',
                imageUrl: 'https://cdn.example/naver.jpg'
            },
            {
                guid: 'naver-old',
                title: '네이버 예전 글',
                summary: '네이버 예전 글 요약',
                link: 'https://blog.naver.com/naver-user/1',
                pubDate: '2026-07-29T01:00:00Z',
                imageUrl: 'https://cdn.example/naver-old.jpg'
            }
        ],
        wordpress: [
            {
                guid: 'wp-1',
                title: '워드프레스 글',
                link: 'https://blog.example/post/1',
                pubDate: '2026-07-29T03:00:00Z',
                imageUrl: ''
            }
        ]
    };
    const discovery = createSnsRssDiscovery({
        CONFIG: createBaseConfig({
            SNS_SOURCE_BLOGS: [],
            SNS_SOURCE_CONNECTION_IDS: ['naver-one'],
            platforms: { naver: { connections: [
                { id: 'naver-one', blogId: 'naver-user', userId: 'naver-user', active: true, isDefault: true },
                { id: 'naver-two', blogId: 'other-user', userId: 'other-user', active: true }
            ] } }
        }),
        License: {
            async checkLicenseStatus() {
                return { success: true, features: { enable_sns_distribution: true } };
            }
        },
        fetchFeed: async (url) => url.includes('naver') ? feedItems.naver : feedItems.wordpress,
        store: {
            async listRows() { return []; },
            async appendEntriesDeliveries(input) {
                appended.push(...input.entries);
                return {
                    addedEntryCount: input.entries.length,
                    addedCount: input.entries.length * input.channels.length
                };
            }
        },
        sourceBaselines: { get: () => ({ initialized: true, fingerprints: [] }), markInitialized() {} },
        getEnableSnsDistribution: (features) => features?.enable_sns_distribution === true,
        Logger: {
            info(message) { logLines.push(message); },
            warn(message) { logLines.push(message); },
            error(message) { logLines.push(message); }
        },
        httpClient: {
            async get() {
                return {
                    status: 200,
                    data: '<meta property="og:image" content="/wp-cover.jpg"><meta property="og:description" content="워드프레스 OG 요약">'
                };
            }
        }
    });

    const result = await discovery.run('test');

    assert.equal(result.success, true);
    assert.equal(result.data.newEntryCount, 2);
    assert.deepEqual(appended.map((item) => item.entry.title), [
        '네이버 예전 글',
        '네이버 새 글'
    ]);
    assert.deepEqual(appended.map((item) => item.status), ['대기', '대기']);
    assert.ok(logLines.some((line) => line.includes('RSS 확인 요청을 시작')));
    assert.ok(logLines.some((line) => line.includes('피드 조회 시작: 네이버 · naver-user')));
    assert.ok(logLines.some((line) => line.includes('피드 조회 완료: 네이버 · naver-user, 발견 2건')));
    assert.ok(logLines.some((line) => line.includes('발견 2건, 신규 원문 2건')));
});

test('newly selected blog establishes a non-publishing baseline before later discoveries', async () => {
    const baselines = new Map();
    const stored = [];
    let items = [{ guid: 'old', title: '기존 글', link: 'https://blog.naver.com/naver-user/1' }];
    const config = createBaseConfig({
        SNS_SOURCE_BLOGS: [],
        SNS_SOURCE_CONNECTION_IDS: ['naver-one'],
        platforms: { naver: { connections: [{ id: 'naver-one', blogId: 'naver-user', userId: 'naver-user', active: true, isDefault: true }] } }
    });
    const discovery = createSnsRssDiscovery({
        CONFIG: config,
        License: { async checkLicenseStatus() { return { success: true, features: { enable_sns_distribution: true } }; } },
        fetchFeed: async () => items,
        store: {
            async appendEntriesDeliveries(input) { stored.push(...input.entries); return { addedEntryCount: input.entries.length, addedCount: input.entries.length }; }
        },
        sourceBaselines: {
            get(id) { return baselines.get(id) || null; },
            markInitialized(id, fingerprints) { baselines.set(id, { initialized: true, fingerprints }); }
        },
        getEnableSnsDistribution: () => true
    });

    const first = await discovery.run('first');
    assert.equal(first.data.feedSummaries[0].baselineCount, 1);
    assert.equal(stored.length, 0);
    items = [...items, { guid: 'new', title: '새 글', link: 'https://blog.naver.com/naver-user/2' }];
    const second = await discovery.run('second');
    assert.equal(second.data.newEntryCount, 1);
    assert.equal(stored[0].entry.title, '새 글');
});

test('SNS discovery reports an individual feed failure without discarding other feed results', async () => {
    const logLines = [];
    const discovery = createSnsRssDiscovery({
        CONFIG: createBaseConfig({ WORDPRESS_URL: '' }),
        License: {
            async checkLicenseStatus() {
                return { success: true, features: { enable_sns_distribution: true } };
            }
        },
        fetchFeed: async () => { throw new Error('upstream timeout'); },
        store: {
            async listRows() { return []; },
            async appendEntriesDeliveries() { return {}; }
        },
        getEnableSnsDistribution: (features) => features?.enable_sns_distribution === true,
        Logger: {
            info(message) { logLines.push(message); },
            warn(message) { logLines.push(message); },
            error(message) { logLines.push(message); }
        }
    });

    const result = await discovery.run('test-auto');

    assert.equal(result.success, true);
    assert.equal(result.data.failures.length, 1);
    assert.match(result.data.failures[0].message, /upstream timeout/);
    assert.ok(logLines.some((line) => line.includes('[SNS][RSS][test-auto] RSS 확인 요청을 시작')));
    assert.ok(logLines.some((line) => line.includes('피드 조회 시작: 네이버 · naver-user')));
    assert.ok(logLines.some((line) => line.includes('피드 조회 실패: 네이버 · naver-user') && line.includes('upstream timeout')));
});

test('SNS discovery rejects incomplete selected blog configuration', async () => {
    const discovery = createSnsRssDiscovery({
        CONFIG: createBaseConfig({
            SNS_SOURCE_BLOGS: ['wordpress'],
            WORDPRESS_URL: ''
        }),
        License: {
            async checkLicenseStatus() {
                return { success: true, features: { enable_sns_distribution: true } };
            }
        },
        fetchFeed: async () => [],
        store: {
            async listRows() { return []; },
            async appendEntriesDeliveries() { return {}; }
        },
        getEnableSnsDistribution: (features) => features?.enable_sns_distribution === true
    });

    const result = await discovery.run();

    assert.equal(result.code, 'SNS_CONFIG_INCOMPLETE');
    assert.match(result.message, /WordPress URL/);
});

test('SNS discovery continues with the configured selected blog when the other blog is unset', async () => {
    const fetchedUrls = [];
    const discovery = createSnsRssDiscovery({
        CONFIG: createBaseConfig({
            SNS_SOURCE_BLOGS: ['naver', 'wordpress'],
            WORDPRESS_URL: ''
        }),
        License: {
            async checkLicenseStatus() {
                return { success: true, features: { enable_sns_distribution: true } };
            }
        },
        fetchFeed: async (url) => {
            fetchedUrls.push(url);
            return [];
        },
        store: {
            async listRows() { return []; },
            async appendEntriesDeliveries() {
                return { addedEntryCount: 0, addedCount: 0 };
            }
        },
        getEnableSnsDistribution: (features) => features?.enable_sns_distribution === true
    });

    const result = await discovery.run();

    assert.equal(result.success, true);
    assert.deepEqual(fetchedUrls, ['https://rss.blog.naver.com/naver-user.xml']);
    assert.deepEqual(result.data.unavailableSourceBlogs, ['wordpress']);
});
