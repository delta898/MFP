const test = require('node:test');
const assert = require('node:assert/strict');
const { BufferApiError } = require('../../../../packages/plugins/core/social-publisher/providers/buffer/client');
const {
    composeSnsPostText,
    isBufferDuplicatePostError,
    requiresImageAsset,
    createSnsDistributionRunner
} = require('./sns-distribution-runner');

function createConfig(overrides = {}) {
    return {
        SNS_PUBLISH_ENABLED: true,
        SNS_SOURCE_BLOGS: ['naver'],
        SNS_AI_MODE: 'none',
        BUFFER_API_KEY: 'buffer-key',
        BUFFER_ORGANIZATION_ID: 'org-1',
        NOTIFY_BITLY_TOKEN: '',
        NOTIFY_TELEGRAM_ENABLED: false,
        NOTIFY_TELEGRAM_BOT_TOKEN: '',
        NOTIFY_TELEGRAM_CHAT_ID: '',
        BUFFER_CHANNELS: [
            { id: 'channel-1', service: 'threads' },
            { id: 'channel-2', service: 'bluesky' },
            { id: 'channel-3', service: 'instagram' }
        ],
        ...overrides
    };
}

function createStore(rows = []) {
    const processing = [];
    const results = [];
    const hashtags = [];
    return {
        processing,
        results,
        hashtags,
        async findFirstPendingGroup() {
            if (rows.length === 0) return null;
            return {
                entryKey: rows[0].entryKey,
                firstRowNumber: rows[0].rowNumber,
                rows
            };
        },
        async markGroupProcessing(targets, log) {
            processing.push({ targets, log });
        },
        async applyDeliveryResults(items) {
            results.push(...items);
        },
        async saveEntryHashtags(entryKey, value) {
            hashtags.push({ entryKey, value });
        }
    };
}

function createRunner(options = {}) {
    return createSnsDistributionRunner({
        CONFIG: options.CONFIG || createConfig(),
        License: {
            async checkLicenseStatus() {
                return { success: true, features: { enable_sns_distribution: true } };
            }
        },
        store: options.store,
        socialPublisher: {
            async listRecentPublications() {
                return [];
            },
            ...(options.socialPublisher || {})
        },
        aiService: options.aiService || {
            async generateHashtags() {
                return { success: true, attempted: false, hashtags: [] };
            }
        },
        urlService: options.urlService || {
            async shorten(url) {
                return url;
            }
        },
        notificationDispatcher: options.notificationDispatcher || {
            async send() { return { attempted: true, channels: [{ id: 'telegram', success: true }] }; }
        },
        getEnableSnsDistribution: (features) => features?.enable_sns_distribution === true,
        sleep: options.sleep || (async () => {}),
        retryDelayMs: 10,
        maxAttempts: 3,
        Logger: { info() {}, warn() {} }
    });
}

test('SNS content composer combines title, summary, URL, and hashtags', () => {
    assert.equal(
        composeSnsPostText({
            service: 'threads',
            title: '새 글',
            summary: '글 요약',
            originalUrl: 'https://blog.example/1',
            hashtags: '#블로그'
        }),
        '새 글\n\n글 요약\n\nhttps://blog.example/1\n\n#블로그'
    );
    assert.equal(requiresImageAsset('Instagram'), true);
    assert.equal(requiresImageAsset('threads'), false);
    assert.equal(isBufferDuplicatePostError(
        "Whoops, it looks like you've already got this one scheduled or posted around the same time."
    ), true);
});

test('SNS distribution stops before license and Buffer work in development', async () => {
    let bufferCallCount = 0;
    const runner = createRunner({
        CONFIG: createConfig({
            RUNTIME_ENVIRONMENT_PROFILE: {
                environment: 'development',
                configured: true,
                effects: { livePublish: false }
            }
        }),
        store: createStore([]),
        socialPublisher: {
            async publishMany() {
                bufferCallCount += 1;
                return [];
            },
            async listRecentPublications() {
                bufferCallCount += 1;
                return [];
            }
        }
    });

    const result = await runner.run('auto');

    assert.equal(result.success, false);
    assert.equal(result.code, 'LIVE_PUBLISH_BLOCKED_BY_ENVIRONMENT');
    assert.equal(bufferCallCount, 0);
});

test('distribution runner processes one entry group and records per-channel partial results', async () => {
    const store = createStore([
        {
            rowNumber: 2,
            deliveryKey: 'delivery-1',
            entryKey: 'entry-1',
            sourcePlatform: 'naver',
            service: 'threads',
            channelId: 'channel-1',
            title: '새 글',
            summary: '글 요약',
            originalUrl: 'https://blog.example/1',
            imageUrl: 'https://blog.example/image.jpg'
        },
        {
            rowNumber: 3,
            deliveryKey: 'delivery-2',
            entryKey: 'entry-1',
            sourcePlatform: 'naver',
            service: 'bluesky',
            channelId: 'channel-2',
            title: '새 글',
            originalUrl: 'https://blog.example/1',
            imageUrl: ''
        },
        {
            rowNumber: 4,
            deliveryKey: 'delivery-3',
            entryKey: 'entry-1',
            sourcePlatform: 'naver',
            service: 'instagram',
            channelId: 'channel-3',
            title: '새 글',
            originalUrl: 'https://blog.example/1',
            imageUrl: ''
        }
    ]);
    const calls = [];
    const runner = createRunner({
        store,
        socialPublisher: {
            async publishMany(deliveries) {
                calls.push(deliveries);
                return [
                    {
                        success: true,
                        deliveryKey: 'delivery-1',
                        channelId: 'channel-1',
                        bufferPostId: 'post-1'
                    },
                    {
                        success: false,
                        deliveryKey: 'delivery-2',
                        channelId: 'channel-2',
                        message: 'Channel disconnected'
                    }
                ];
            }
        }
    });

    const result = await runner.run('test');

    assert.equal(result.code, 'SNS_DISTRIBUTION_PARTIAL');
    assert.equal(result.data.completedCount, 1);
    assert.equal(result.data.failedCount, 1);
    assert.equal(result.data.skippedCount, 1);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].length, 2);
    assert.match(calls[0][0].text, /글 요약/);
    assert.deepEqual(store.processing[0].targets.map((row) => row.rowNumber), [2, 3]);
    assert.deepEqual(store.results.map((item) => [item.rowNumber, item.status]), [
        [4, '건너뜀'],
        [2, '완료'],
        [3, '실패']
    ]);
});

test('distribution runner shortens URL once, generates hashtags once, and saves them before Buffer', async () => {
    const events = [];
    const store = createStore([
        {
            rowNumber: 2,
            deliveryKey: 'delivery-1',
            entryKey: 'entry-1',
            sourcePlatform: 'naver',
            service: 'threads',
            channelName: 'Threads',
            channelId: 'channel-1',
            title: '새 글',
            summary: '핵심 요약',
            originalUrl: 'https://blog.example/long'
        },
        {
            rowNumber: 3,
            deliveryKey: 'delivery-2',
            entryKey: 'entry-1',
            sourcePlatform: 'naver',
            service: 'bluesky',
            channelName: 'Bluesky',
            channelId: 'channel-2',
            title: '새 글',
            summary: '핵심 요약',
            originalUrl: 'https://blog.example/long'
        }
    ]);
    store.saveEntryHashtags = async (entryKey, value) => {
        events.push(`sheet:${entryKey}:${value}`);
    };
    let aiCalls = 0;
    let shortenCalls = 0;
    const runner = createRunner({
        CONFIG: createConfig({
            SNS_AI_MODE: 'chat',
            NOTIFY_BITLY_TOKEN: 'bitly-token'
        }),
        store,
        aiService: {
            async generateHashtags(input) {
                aiCalls += 1;
                assert.equal(input.summary, '핵심 요약');
                return { success: true, hashtags: ['#새글', '#블로그'] };
            }
        },
        urlService: {
            async shorten(url) {
                shortenCalls += 1;
                assert.equal(url, 'https://blog.example/long');
                return 'https://bit.ly/short';
            }
        },
        socialPublisher: {
            async publishMany(deliveries) {
                events.push('buffer');
                assert.equal(deliveries.length, 2);
                assert.match(deliveries[0].text, /https:\/\/bit\.ly\/short/);
                assert.match(deliveries[0].text, /#새글 #블로그/);
                return deliveries.map((delivery, index) => ({
                    success: true,
                    deliveryKey: delivery.deliveryKey,
                    channelId: delivery.channelId,
                    bufferPostId: `post-${index + 1}`
                }));
            }
        }
    });

    const result = await runner.run('test');

    assert.equal(result.success, true);
    assert.equal(aiCalls, 1);
    assert.equal(shortenCalls, 1);
    assert.deepEqual(events, [
        'sheet:entry-1:#새글 #블로그',
        'buffer'
    ]);
});

test('distribution runner reuses stored hashtags without calling AI', async () => {
    const store = createStore([{
        rowNumber: 2,
        deliveryKey: 'delivery-1',
        entryKey: 'entry-1',
        sourcePlatform: 'naver',
        service: 'threads',
        channelId: 'channel-1',
        title: '새 글',
        hashtags: '#직접입력',
        originalUrl: 'https://blog.example/1'
    }]);
    let aiCalled = false;
    const runner = createRunner({
        store,
        aiService: {
            async generateHashtags() {
                aiCalled = true;
                return { hashtags: ['#AI'] };
            }
        },
        socialPublisher: {
            async publishMany(deliveries) {
                assert.match(deliveries[0].text, /#직접입력/);
                return [{
                    success: true,
                    deliveryKey: 'delivery-1',
                    channelId: 'channel-1',
                    bufferPostId: 'post-1'
                }];
            }
        }
    });

    await runner.run('test');

    assert.equal(aiCalled, false);
    assert.deepEqual(store.hashtags, [{ entryKey: 'entry-1', value: '#직접입력' }]);
});

test('distribution runner does not call Buffer when generated hashtags cannot be saved', async () => {
    const store = createStore([{
        rowNumber: 2,
        deliveryKey: 'delivery-1',
        entryKey: 'entry-1',
        sourcePlatform: 'naver',
        service: 'threads',
        channelName: 'Threads',
        channelId: 'channel-1',
        title: '새 글',
        originalUrl: 'https://blog.example/1'
    }]);
    store.saveEntryHashtags = async () => {
        throw new Error('sheet unavailable');
    };
    let bufferCalled = false;
    let notificationCount = 0;
    const runner = createRunner({
        CONFIG: createConfig({
            SNS_AI_MODE: 'chat',
            NOTIFY_TELEGRAM_ENABLED: true,
            NOTIFY_TELEGRAM_BOT_TOKEN: 'bot',
            NOTIFY_TELEGRAM_CHAT_ID: 'chat'
        }),
        store,
        aiService: {
            async generateHashtags() {
                return { success: true, hashtags: ['#새글'] };
            }
        },
        notificationDispatcher: {
            async send() {
                notificationCount += 1;
                return { attempted: true, channels: [{ id: 'telegram', success: true }] };
            }
        },
        socialPublisher: {
            async publishMany() {
                bufferCalled = true;
                return [];
            }
        }
    });

    const result = await runner.run('test');

    assert.equal(result.code, 'SNS_DISTRIBUTION_PREPARATION_FAILED');
    assert.equal(bufferCalled, false);
    assert.equal(notificationCount, 1);
    assert.deepEqual(store.results.map((item) => [item.rowNumber, item.status]), [[2, '실패']]);
});

test('distribution runner retries transient batch failures up to success', async () => {
    const store = createStore([{
        rowNumber: 2,
        deliveryKey: 'delivery-1',
        entryKey: 'entry-1',
        sourcePlatform: 'naver',
        service: 'threads',
        channelId: 'channel-1',
        title: '새 글',
        originalUrl: 'https://blog.example/1'
    }]);
    let callCount = 0;
    let sleepCount = 0;
    const runner = createRunner({
        store,
        sleep: async () => { sleepCount += 1; },
        socialPublisher: {
            async publishMany() {
                callCount += 1;
                if (callCount < 3) {
                    throw new BufferApiError('temporary', {
                        code: 'BUFFER_CONNECTION_FAILED'
                    });
                }
                return [{
                    success: true,
                    deliveryKey: 'delivery-1',
                    channelId: 'channel-1',
                    bufferPostId: 'post-1'
                }];
            }
        }
    });

    const result = await runner.run('test');

    assert.equal(result.success, true);
    assert.equal(result.data.attempts, 3);
    assert.equal(callCount, 3);
    assert.equal(sleepCount, 2);
    assert.equal(store.results[0].status, '완료');
});

test('distribution runner reconciles a post accepted before a transient response failure', async () => {
    const store = createStore([{
        rowNumber: 2,
        deliveryKey: 'delivery-1',
        entryKey: 'entry-1',
        sourcePlatform: 'naver',
        service: 'threads',
        channelId: 'channel-1',
        title: '새 글',
        originalUrl: 'https://blog.example/1'
    }]);
    let publishCalls = 0;
    let reconcileCalls = 0;
    const runner = createRunner({
        store,
        socialPublisher: {
            async publishMany() {
                publishCalls += 1;
                throw new BufferApiError('timeout', {
                    code: 'BUFFER_CONNECTION_FAILED'
                });
            },
            async listRecentPublications(input) {
                reconcileCalls += 1;
                assert.equal(input.workspaceId, 'org-1');
                assert.deepEqual(input.channelIds, ['channel-1']);
                return [{
                    id: 'post-reconciled',
                    channelId: 'channel-1',
                    text: '새 글\n\nhttps://blog.example/1',
                    status: 'sent',
                    createdAt: new Date().toISOString()
                }];
            }
        }
    });

    const result = await runner.run('test');

    assert.equal(result.success, true);
    assert.equal(publishCalls, 1);
    assert.equal(reconcileCalls, 1);
    assert.equal(store.results[0].status, '완료');
    assert.equal(store.results[0].bufferPostId, 'post-reconciled');
    assert.match(store.results[0].log, /최근 게시물 조회로 발행 완료 확인/);
});

test('distribution runner reconciles Buffer duplicate rejection as completed', async () => {
    const store = createStore([{
        rowNumber: 2,
        deliveryKey: 'delivery-1',
        entryKey: 'entry-1',
        sourcePlatform: 'naver',
        service: 'threads',
        channelId: 'channel-1',
        title: '새 글',
        originalUrl: 'https://blog.example/1'
    }]);
    const runner = createRunner({
        store,
        socialPublisher: {
            async publishMany() {
                return [{
                    success: false,
                    deliveryKey: 'delivery-1',
                    channelId: 'channel-1',
                    message: "Invalid post: Whoops, it looks like you've already got this one scheduled or posted around the same time."
                }];
            },
            async listRecentPublications() {
                return [{
                    id: 'post-existing',
                    channelId: 'channel-1',
                    text: '새 글\n\nhttps://blog.example/1',
                    status: 'sent',
                    createdAt: new Date().toISOString()
                }];
            }
        }
    });

    const result = await runner.run('test');

    assert.equal(result.success, true);
    assert.equal(result.data.completedCount, 1);
    assert.equal(result.data.failedCount, 0);
    assert.equal(store.results[0].status, '완료');
    assert.equal(store.results[0].bufferPostId, 'post-existing');
});

test('distribution runner treats an explicit Buffer duplicate rejection as completed when lookup finds no post', async () => {
    const store = createStore([{
        rowNumber: 2,
        deliveryKey: 'delivery-1',
        entryKey: 'entry-1',
        sourcePlatform: 'naver',
        service: 'threads',
        channelId: 'channel-1',
        title: '새 글',
        originalUrl: 'https://blog.example/1'
    }]);
    const runner = createRunner({
        store,
        socialPublisher: {
            async publishMany() {
                return [{
                    success: false,
                    deliveryKey: 'delivery-1',
                    channelId: 'channel-1',
                    message: "Invalid post: Whoops, it looks like you've already got this one scheduled or posted around the same time."
                }];
            },
            async listRecentPublications() {
                return [];
            }
        }
    });

    const result = await runner.run('test');

    assert.equal(result.success, true);
    assert.equal(result.data.completedCount, 1);
    assert.equal(result.data.failedCount, 0);
    assert.equal(store.results[0].status, '완료');
    assert.equal(store.results[0].bufferPostId, '');
    assert.match(store.results[0].log, /중복 방지 응답으로 기존 발행 확인/);
});

test('distribution runner treats an explicit Buffer duplicate rejection as completed when lookup fails', async () => {
    const store = createStore([{
        rowNumber: 2,
        deliveryKey: 'delivery-1',
        entryKey: 'entry-1',
        sourcePlatform: 'naver',
        service: 'threads',
        channelId: 'channel-1',
        title: '새 글',
        originalUrl: 'https://blog.example/1'
    }]);
    const runner = createRunner({
        store,
        socialPublisher: {
            async publishMany() {
                return [{
                    success: false,
                    deliveryKey: 'delivery-1',
                    channelId: 'channel-1',
                    message: "Invalid post: Whoops, it looks like you've already got this one scheduled or posted around the same time."
                }];
            },
            async listRecentPublications() {
                throw new BufferApiError('lookup unavailable', {
                    code: 'BUFFER_CONNECTION_FAILED'
                });
            }
        }
    });

    const result = await runner.run('test');

    assert.equal(result.success, true);
    assert.equal(result.data.completedCount, 1);
    assert.equal(result.data.failedCount, 0);
    assert.equal(store.results[0].status, '완료');
    assert.equal(store.results[0].bufferPostId, '');
    assert.match(store.results[0].log, /게시물 ID 조회 실패/);
});

test('distribution runner retries only channels not found during reconciliation', async () => {
    const store = createStore([
        {
            rowNumber: 2,
            deliveryKey: 'delivery-1',
            entryKey: 'entry-1',
            sourcePlatform: 'naver',
            service: 'threads',
            channelId: 'channel-1',
            title: '새 글',
            originalUrl: 'https://blog.example/1'
        },
        {
            rowNumber: 3,
            deliveryKey: 'delivery-2',
            entryKey: 'entry-1',
            sourcePlatform: 'naver',
            service: 'bluesky',
            channelId: 'channel-2',
            title: '새 글',
            originalUrl: 'https://blog.example/1'
        }
    ]);
    const publishBatches = [];
    const runner = createRunner({
        store,
        socialPublisher: {
            async publishMany(deliveries) {
                publishBatches.push(deliveries.map((delivery) => delivery.deliveryKey));
                if (publishBatches.length === 1) {
                    throw new BufferApiError('timeout', {
                        code: 'BUFFER_CONNECTION_FAILED'
                    });
                }
                return [{
                    success: true,
                    deliveryKey: 'delivery-2',
                    channelId: 'channel-2',
                    bufferPostId: 'post-2'
                }];
            },
            async listRecentPublications() {
                return [{
                    id: 'post-1',
                    channelId: 'channel-1',
                    text: '새 글\n\nhttps://blog.example/1',
                    status: 'sent',
                    createdAt: new Date().toISOString()
                }];
            }
        }
    });

    const result = await runner.run('test');

    assert.equal(result.success, true);
    assert.deepEqual(publishBatches, [
        ['delivery-1', 'delivery-2'],
        ['delivery-2']
    ]);
    assert.deepEqual(store.results.map((item) => [item.rowNumber, item.status]), [
        [2, '완료'],
        [3, '완료']
    ]);
});

test('distribution runner retries after reconciliation lookup failure and accepts a duplicate rejection', async () => {
    const store = createStore([{
        rowNumber: 2,
        deliveryKey: 'delivery-1',
        entryKey: 'entry-1',
        sourcePlatform: 'naver',
        service: 'threads',
        channelId: 'channel-1',
        title: '새 글',
        originalUrl: 'https://blog.example/1'
    }]);
    let publishCalls = 0;
    let sleepCalls = 0;
    const runner = createRunner({
        store,
        sleep: async () => { sleepCalls += 1; },
        socialPublisher: {
            async publishMany() {
                publishCalls += 1;
                if (publishCalls === 2) {
                    return [{
                        success: false,
                        deliveryKey: 'delivery-1',
                        channelId: 'channel-1',
                        message: "Invalid post: Whoops, it looks like you've already got this one scheduled or posted around the same time."
                    }];
                }
                throw new BufferApiError('timeout', {
                    code: 'BUFFER_CONNECTION_FAILED'
                });
            },
            async listRecentPublications() {
                throw new BufferApiError('lookup unavailable', {
                    code: 'BUFFER_CONNECTION_FAILED'
                });
            }
        }
    });

    const result = await runner.run('test');

    assert.equal(result.success, true);
    assert.equal(publishCalls, 2);
    assert.equal(sleepCalls, 1);
    assert.equal(store.results[0].status, '완료');
    assert.match(store.results[0].log, /중복 방지 응답으로 기존 발행 확인/);
});

test('distribution runner records failure after all ambiguous retries and reconciliation lookups fail', async () => {
    const store = createStore([{
        rowNumber: 2,
        deliveryKey: 'delivery-1',
        entryKey: 'entry-1',
        sourcePlatform: 'naver',
        service: 'threads',
        channelId: 'channel-1',
        title: '새 글',
        originalUrl: 'https://blog.example/1'
    }]);
    let publishCalls = 0;
    const runner = createRunner({
        store,
        socialPublisher: {
            async publishMany() {
                publishCalls += 1;
                throw new BufferApiError('timeout', {
                    code: 'BUFFER_CONNECTION_FAILED'
                });
            },
            async listRecentPublications() {
                throw new BufferApiError('lookup unavailable', {
                    code: 'BUFFER_CONNECTION_FAILED'
                });
            }
        }
    });

    const result = await runner.run('test');

    assert.equal(result.success, false);
    assert.equal(publishCalls, 3);
    assert.equal(store.results[0].status, '실패');
    assert.match(store.results[0].log, /발행 여부 확인 실패/);
    assert.match(store.results[0].log, /자동 재시도 중단/);
});

test('distribution runner reports an empty queue without calling Buffer', async () => {
    const store = createStore([]);
    let called = false;
    const runner = createRunner({
        store,
        socialPublisher: {
            async publishMany() {
                called = true;
                return [];
            }
        }
    });

    const result = await runner.run('test');

    assert.equal(result.code, 'SNS_DISTRIBUTION_EMPTY');
    assert.equal(called, false);
});

test('distribution runner preserves queued deliveries after their source blog is deselected', async () => {
    const store = createStore([{
        rowNumber: 2,
        entryKey: 'entry-1',
        deliveryKey: 'delivery-1',
        status: '대기',
        sourcePlatform: 'naver · donijoa0307',
        channelId: 'channel-1',
        service: 'threads',
        channelName: 'Threads',
        title: '이미 대기 중인 글',
        summary: '요약',
        originalUrl: 'https://blog.naver.com/donijoa0307/1'
    }]);
    const published = [];
    const runner = createRunner({
        CONFIG: createConfig({ SNS_SOURCE_BLOGS: [], SNS_SOURCE_CONNECTION_IDS: [] }),
        store,
        socialPublisher: { async publishMany(items) { published.push(...items); return items.map((item) => ({ success: true, deliveryKey: item.deliveryKey, channelId: item.channelId })); } }
    });

    const result = await runner.run('test');

    assert.equal(result.success, true);
    assert.equal(published.length, 1);
    assert.deepEqual(store.results.map((item) => item.status), ['완료']);
});

test('distribution runner sends one Telegram alert only after final channel failures', async () => {
    const store = createStore([{
        rowNumber: 2,
        deliveryKey: 'delivery-1',
        entryKey: 'entry-1',
        sourcePlatform: 'naver',
        service: 'threads',
        channelName: '<Threads>',
        channelId: 'channel-1',
        title: '<새 글>',
        originalUrl: 'https://blog.example/1?a=1&b=2'
    }]);
    const notifications = [];
    const runner = createRunner({
        CONFIG: createConfig({
            NOTIFY_TELEGRAM_ENABLED: true,
            NOTIFY_TELEGRAM_BOT_TOKEN: 'bot',
            NOTIFY_TELEGRAM_CHAT_ID: 'chat'
        }),
        store,
        notificationDispatcher: {
            async send(message) {
                notifications.push({ message });
                return { attempted: true, channels: [{ id: 'telegram', success: true }] };
            }
        },
        socialPublisher: {
            async publishMany() {
                return [{
                    success: false,
                    deliveryKey: 'delivery-1',
                    channelId: 'channel-1',
                    message: 'permanent failure'
                }];
            }
        }
    });

    const result = await runner.run('test');

    assert.equal(result.data.failedCount, 1);
    assert.equal(result.data.notification.attempted, true);
    assert.equal(notifications.length, 1);
    assert.equal(notifications[0].message.title, '<새 글>');
    assert.equal(notifications[0].message.targets[0].label, 'Threads · <Threads>');
    assert.deepEqual(notifications[0].message.source, {
        label: '원문 열기', url: 'https://blog.example/1?a=1&b=2'
    });
});

test('distribution runner notifies on success with a source link and available published link', async () => {
    const store = createStore([{
        rowNumber: 2,
        deliveryKey: 'delivery-1',
        entryKey: 'entry-1',
        sourcePlatform: 'naver',
        service: 'threads',
        channelName: '@account',
        channelId: 'channel-1',
        title: '새 글',
        originalUrl: 'https://blog.example/1'
    }]);
    let message = '';
    const runner = createRunner({
        store,
        notificationDispatcher: {
            async send(value) { message = value; return { attempted: true, channels: [{ id: 'slack', success: true }] }; }
        },
        socialPublisher: {
            async publishMany() {
                return [{ success: true, deliveryKey: 'delivery-1', channelId: 'channel-1', bufferPostId: 'post-1' }];
            },
            async getPublicationStatuses() {
                return [{ id: 'post-1', externalLink: 'https://threads.net/post-1' }];
            }
        }
    });

    const result = await runner.run('test');

    assert.equal(result.data.completedCount, 1);
    assert.equal(message.status, 'completed');
    assert.deepEqual(message.source, { label: '원문 열기', url: 'https://blog.example/1' });
    assert.deepEqual(message.targets[0].link, { label: '게시물 열기', url: 'https://threads.net/post-1' });
});

test('distribution reuses generated summary and tags across channels', async () => {
    const rows = ['threads', 'bluesky'].map((service, index) => ({
        rowNumber: index + 2, deliveryKey: 'd' + index, entryKey: 'e',
        sourcePlatform: 'naver', service, channelId: 'channel-' + (index + 1),
        title: '제목', summary: '원래 설명', originalUrl: 'https://blog.example/1'
    }));
    const store = createStore(rows);
    const saved = [];
    store.saveEntrySocialSummary = async (key, value) => saved.push({ key, value });
    let calls = 0;
    let deliveries;
    const runner = createRunner({
        store,
        aiService: {
            async generateDistributionCopy() {
                calls++;
                return { summary: '핵심 내용입니다.', hashtags: ['#핵심'] };
            },
            async generateHashtags() { throw new Error('unexpected extra call'); }
        },
        socialPublisher: {
            async publishMany(items) {
                deliveries = items;
                return items.map(item => ({ success: true, deliveryKey: item.deliveryKey,
                    channelId: item.channelId, bufferPostId: 'post-' + item.channelId }));
            }
        }
    });
    await runner.run('test');
    assert.equal(calls, 1);
    assert.deepEqual(saved, [{ key: 'e', value: '핵심 내용입니다.' }]);
    assert.equal(deliveries.length, 2);
    for (const delivery of deliveries) {
        assert.match(delivery.text, /핵심 내용입니다/);
        assert.match(delivery.text, /#핵심/);
        assert.match(delivery.text, /https:\/\/blog.example\/1/);
    }
});
