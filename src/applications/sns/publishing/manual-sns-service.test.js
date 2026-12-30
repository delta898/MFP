const test = require('node:test');
const assert = require('node:assert/strict');
const { createManualSnsService, normalizeImageUrl } = require('./manual-sns-service');

function createConfig(overrides = {}) {
    return {
        BUFFER_API_KEY: 'buffer-secret',
        BUFFER_ORGANIZATION_ID: 'organization-1',
        BUFFER_CHANNELS: [
            { id: 'threads-1', service: 'threads', display_name: 'Threads' },
            { id: 'instagram-1', service: 'instagram', display_name: 'Instagram' },
            { id: 'x-1', service: 'twitter', display_name: 'X' }
        ],
        SNS_PUBLISH_ENABLED: false,
        ...overrides
    };
}

test('composer config exposes Buffer readiness but not persisted channel targets or secrets', () => {
    const service = createManualSnsService({
        CONFIG: createConfig(),
        socialPublisher: { async publishMany() { return []; } }
    });
    const result = service.getComposerConfig();

    assert.equal(result.configured, true);
    assert.equal(result.channels.length, 0);
    assert.equal(result.ai.available, false);
    assert.equal(result.image_ai.available, false);
    assert.equal(result.local_media_available, false);
    assert.equal(JSON.stringify(result).includes('buffer-secret'), false);
    assert.equal(Object.hasOwn(result, 'SNS_PUBLISH_ENABLED'), false);
});

test('composer config enables local media when Google public media is ready', () => {
    const service = createManualSnsService({
        CONFIG: createConfig(),
        socialPublisher: { async publishMany() { return []; } },
        parseImagePayload() {},
        mediaTransport: { isAvailable: () => true, upload: async () => ({}), remove: async () => true }
    });

    assert.equal(service.getComposerConfig().local_media_available, true);
});

test('manual SNS loads workspace channels from Buffer without reading auto-share targets', async () => {
    const calls = [];
    const service = createManualSnsService({
        CONFIG: createConfig({ BUFFER_CHANNELS: [] }),
        socialPublisher: {
            async publishMany() { return []; },
            async inspectConnection(apiKey, organizationId) {
                calls.push({ apiKey, organizationId });
                return {
                    organizations: [{ id: 'org-2', name: 'Brand two' }],
                    organization_id: 'org-2',
                    channels: [
                        { id: 'threads-2', displayName: '@brandtwo', service: 'threads' },
                        { id: 'threads-3', displayName: '@brandthree', service: 'threads' },
                        { id: 'threads-4', displayName: '@brandfour', service: 'threads' },
                        { id: 'threads-5', displayName: '@brandfive', service: 'threads' }
                    ]
                };
            }
        }
    });
    const result = await service.loadWorkspaceOptions({ organizationId: 'org-2' });
    assert.deepEqual(calls, [{ apiKey: 'buffer-secret', organizationId: 'org-2' }]);
    assert.equal(result.organization_id, 'org-2');
    assert.deepEqual(result.channels.map((channel) => channel.id), ['threads-2', 'threads-3', 'threads-4', 'threads-5']);
});

test('composer config exposes only public Chat Model availability', () => {
    const service = createManualSnsService({
        CONFIG: createConfig(),
        socialPublisher: { async publishMany() { return []; } },
        aiService: {
            getManualOptimizationAvailability() {
                return { available: true, model_name: 'Chat Model' };
            }
        }
    });

    const result = service.getComposerConfig();
    assert.deepEqual(result.ai, { available: true, model_name: 'Chat Model' });
    assert.equal(JSON.stringify(result).includes('buffer-secret'), false);
});

test('composer config exposes configured SNS image model readiness without secrets', () => {
    const service = createManualSnsService({
        CONFIG: createConfig(),
        socialPublisher: { async publishMany() { return []; } },
        aiService: {
            getManualImageGenerationAvailability() {
                return { available: true, model_name: 'Image Model' };
            }
        }
    });
    assert.deepEqual(service.getComposerConfig().image_ai, { available: true, model_name: 'Image Model' });
    assert.equal(JSON.stringify(service.getComposerConfig()).includes('buffer-secret'), false);
});

test('manual SNS image generation delegates content and optional instruction to the image model', async () => {
    const inputs = [];
    const service = createManualSnsService({
        CONFIG: createConfig(),
        socialPublisher: { async publishMany() { return []; } },
        aiService: {
            async generateManualPostImage(input) {
                inputs.push(input);
                return { success: true, file_name: 'sns-image.png', mime_type: 'image/png', base64_data: 'AA==', model_name: 'Image Model' };
            }
        }
    });
    const result = await service.generateImage({ text: '게시물 본문', instruction: '따뜻한 색감' });
    assert.equal(result.model_name, 'Image Model');
    assert.deepEqual(inputs, [{ text: '게시물 본문', instruction: '따뜻한 색감' }]);
});

test('manual SNS image generation operation can be canceled and reports remote job cost risk', async () => {
    const receivedSignals = [];
    const service = createManualSnsService({
        CONFIG: createConfig({ IMAGE_MODEL_CONFIG: { transport: 'kie_async' } }),
        socialPublisher: { async publishMany() { return []; } },
        aiService: {
            async generateManualPostImage(input) {
                receivedSignals.push(input.signal);
                return new Promise((_resolve, reject) => {
                    input.signal.addEventListener('abort', () => {
                        const error = new Error('generation stopped');
                        error.code = 'AI_GENERATION_CANCELED';
                        reject(error);
                    }, { once: true });
                });
            }
        }
    });

    const started = service.startImageOperation({ text: '게시물 본문', instruction: '봄 풍경' });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(started.state, 'accepted');
    assert.ok(receivedSignals[0] instanceof AbortSignal);
    assert.throws(() => service.startImageOperation({ text: '중복 요청' }), (error) => error.apiCode === 'BLOG_NEXT_EXECUTION_BUSY');
    const cancelRequested = service.cancelImageOperation(started.operationId);
    assert.equal(cancelRequested.state, 'cancel_requested');
    assert.equal(cancelRequested.cancelOutcome, 'requested');
    assert.equal(cancelRequested.remoteJobPossible, true);

    let current;
    for (let attempt = 0; attempt < 10; attempt += 1) {
        await new Promise((resolve) => setImmediate(resolve));
        current = service.getImageOperation(started.operationId);
        if (current.state === 'canceled') break;
    }
    assert.equal(current.state, 'canceled');
});

test('manual optimization delegates to Chat Model with the shortest selected channel limit', async () => {
    const calls = [];
    const service = createManualSnsService({
        CONFIG: createConfig(),
        socialPublisher: { async publishMany() { return []; } },
        aiService: {
            getManualOptimizationAvailability() {
                return { available: true, model_name: 'Chat Model' };
            },
            async optimizeManualPost(input) {
                calls.push(input);
                return {
                    body: '다듬은 글',
                    hashtags: ['#태그'],
                    text: '다듬은 글\n\n#태그',
                    model_name: 'Chat Model',
                    max_length: input.maxLength,
                    within_limit: true
                };
            }
        }
    });

    const result = await service.optimize({
        channelIds: ['threads-1', 'x-1'],
        text: '초안'
    });

    assert.equal(result.body, '다듬은 글');
    assert.deepEqual(result.hashtags, ['#태그']);
    assert.equal(result.optimized_text, '다듬은 글\n\n#태그');
    assert.equal(result.max_length, 280);
    assert.equal(calls[0].maxLength, 280);
    assert.deepEqual(calls[0].services, ['threads', 'twitter']);
});

test('manual optimization works before a publishing channel is selected', async () => {
    const calls = [];
    const service = createManualSnsService({
        CONFIG: createConfig(),
        socialPublisher: { async publishMany() { return []; } },
        aiService: {
            async optimizeManualPost(input) {
                calls.push(input);
                return { text: '다듬은 글', model_name: 'Chat Model', max_length: input.maxLength, within_limit: true };
            }
        }
    });

    const result = await service.optimize({ text: '초안' });

    assert.equal(result.body, '다듬은 글');
    assert.equal(result.optimized_text, '다듬은 글');
    assert.equal(result.limit_scope, 'general');
    assert.equal(result.max_length, 1000);
    assert.deepEqual(calls[0].services, []);
});

test('manual publish works in development while SNS automation is disabled', async () => {
    const calls = [];
    const service = createManualSnsService({
        CONFIG: createConfig({
            SNS_PUBLISH_ENABLED: false,
            RUNTIME_ENVIRONMENT_PROFILE: {
                environment: 'development',
                configured: true,
                effects: { manualPublish: true, automatedPublish: false, livePublish: false }
            }
        }),
        socialPublisher: {
            async publishMany(deliveries) {
                calls.push({ deliveries });
                return deliveries.map((delivery) => ({
                    success: true,
                    channelId: delivery.channelId,
                    bufferPostId: `post-${delivery.channelId}`
                }));
            }
        }
    });

    const result = await service.publish({
        channelIds: ['threads-1', 'x-1'],
        text: '오늘의 짧은 기록'
    });

    assert.equal(result.success, true);
    assert.equal(result.success_count, 2);
    assert.deepEqual(calls[0].deliveries.map((item) => item.channelId), ['threads-1', 'x-1']);
});

test('manual SNS publish is blocked before Buffer access in local', async () => {
    let publishCount = 0;
    const service = createManualSnsService({
        CONFIG: createConfig({
            RUNTIME_ENVIRONMENT_PROFILE: {
                environment: 'local',
                configured: true,
                effects: { manualPublish: false, automatedPublish: false, livePublish: false }
            }
        }),
        socialPublisher: {
            async publishMany() {
                publishCount += 1;
                return [];
            }
        }
    });

    await assert.rejects(
        () => service.publish({ channelIds: ['threads-1'], text: '로컬 환경 테스트' }),
        (error) => error.apiCode === 'MANUAL_PUBLISH_BLOCKED_BY_ENVIRONMENT'
    );
    assert.equal(publishCount, 0);
});

test('manual publish rejects a channel that is not in saved Buffer settings', async () => {
    const service = createManualSnsService({
        CONFIG: createConfig(),
        socialPublisher: { async publishMany() { throw new Error('must not run'); } }
    });

    await assert.rejects(
        service.publish({ channelIds: ['unknown'], text: '본문' }),
        (error) => error.apiCode === 'MANUAL_SNS_CHANNEL_NOT_CONFIGURED'
    );
});

test('manual SNS Application keeps its three-channel product policy', async () => {
    let publishCalled = false;
    const service = createManualSnsService({
        CONFIG: createConfig({
            BUFFER_CHANNELS: [
                { id: 'threads-1', service: 'threads' },
                { id: 'instagram-1', service: 'instagram' },
                { id: 'x-1', service: 'twitter' },
                { id: 'linkedin-1', service: 'linkedin' }
            ],
            RUNTIME_ENVIRONMENT_PROFILE: {
                environment: 'development',
                configured: true,
                effects: { manualPublish: true, automatedPublish: false, livePublish: false }
            }
        }),
        socialPublisher: {
            async publishMany() {
                publishCalled = true;
                return [];
            }
        }
    });

    await assert.rejects(
        () => service.publish({ channelIds: ['threads-1', 'instagram-1', 'x-1', 'linkedin-1'], text: '게시물' }),
        (error) => error.apiCode === 'BUFFER_CHANNEL_LIMIT_EXCEEDED'
    );
    assert.equal(publishCalled, false);
});

test('manual publish validates per-channel text limit without truncating', async () => {
    const service = createManualSnsService({
        CONFIG: createConfig(),
        socialPublisher: { async publishMany() { throw new Error('must not run'); } }
    });

    await assert.rejects(
        service.publish({ channelIds: ['x-1'], text: '가'.repeat(281) }),
        (error) => error.apiCode === 'MANUAL_SNS_CONTENT_TOO_LONG' && /281\/280/.test(error.message)
    );
});

test('Instagram requires an image and HTTPS image is forwarded to Buffer', async () => {
    const deliveries = [];
    const service = createManualSnsService({
        CONFIG: createConfig(),
        socialPublisher: {
            async publishMany(input) {
                deliveries.push(...input);
                return [{ success: true, channelId: 'instagram-1', bufferPostId: 'post-1' }];
            }
        }
    });

    await assert.rejects(
        service.publish({ channelIds: ['instagram-1'], text: '본문' }),
        (error) => error.apiCode === 'MANUAL_SNS_IMAGE_REQUIRED'
    );

    await service.publish({
        channelIds: ['instagram-1'],
        text: '본문',
        imageUrl: 'https://cdn.example/image.jpg'
    });
    assert.equal(deliveries[0].imageUrl, 'https://cdn.example/image.jpg');
});

test('image URL accepts only public-style HTTPS URLs without credentials', () => {
    assert.equal(normalizeImageUrl(''), '');
    assert.equal(normalizeImageUrl('https://cdn.example/image.jpg'), 'https://cdn.example/image.jpg');
    assert.throws(() => normalizeImageUrl('http://cdn.example/image.jpg'), /공개 HTTPS/);
    assert.throws(() => normalizeImageUrl('https://user:pass@cdn.example/image.jpg'), /공개 HTTPS/);
});

test('manual publish preserves partial Buffer results per channel', async () => {
    const service = createManualSnsService({
        CONFIG: createConfig(),
        socialPublisher: {
            async publishMany() {
                return [
                    { success: true, channelId: 'threads-1', bufferPostId: 'post-1' },
                    { success: false, channelId: 'x-1', code: 'BUFFER_POST_REJECTED', message: 'rejected' }
                ];
            }
        }
    });

    const result = await service.publish({
        channelIds: ['threads-1', 'x-1'],
        text: '본문'
    });

    assert.equal(result.success, false);
    assert.equal(result.success_count, 1);
    assert.equal(result.failure_count, 1);
    assert.equal(result.results[1].code, 'BUFFER_POST_REJECTED');
});

function createLocalMediaDeps(overrides = {}) {
    const calls = { upload: [], remove: [], share: [], query: [] };
    const mediaTransport = {
        isAvailable() { return true; },
        async upload(input) {
            calls.upload.push(input);
            const sequence = calls.upload.length;
            return {
                id: 90 + sequence,
                url: sequence === 1
                    ? 'https://blog.example/wp-content/uploads/manual.png'
                    : `https://blog.example/wp-content/uploads/manual-${sequence}.png`
            };
        },
        async remove(media) {
            calls.remove.push(media.id);
            return true;
        }
    };
    const deps = {
        CONFIG: createConfig(),
        parseImagePayload(input) {
            return { buffer: Buffer.from(String(input.fileName || 'local-image')), ext: '.png' };
        },
        mediaTransport,
        socialPublisher: {
            async publishMany(deliveries) {
                calls.share.push(deliveries);
                return deliveries.map((delivery) => ({
                    success: true,
                    channelId: delivery.channelId,
                    bufferPostId: `post-${delivery.channelId}`
                }));
            },
            async getPublicationStatuses(postIds) {
                calls.query.push(postIds);
                return postIds.map((postId) => ({
                    id: postId,
                    status: 'sent',
                    externalLink: `https://social.example/${postId}`
                }));
            }
        },
        ...overrides
    };
    return { deps, calls, mediaTransport };
}

test('local image is uploaded to Google Drive, published, confirmed sent, and deleted', async () => {
    const { deps, calls } = createLocalMediaDeps();
    const service = createManualSnsService(deps);

    const result = await service.publish({
        channelIds: ['threads-1', 'x-1'],
        text: '로컬 이미지 테스트',
        localImage: { fileName: 'photo.png', mimeType: 'image/png', base64Data: 'ignored' }
    });

    assert.equal(calls.upload.length, 1);
    assert.equal(calls.upload[0].mime_type, 'image/png');
    assert.equal(calls.share[0][0].imageUrl, 'https://blog.example/wp-content/uploads/manual.png');
    assert.deepEqual(calls.remove, [91]);
    assert.equal(result.success, true);
    assert.equal(result.results[0].status, 'sent');
    assert.deepEqual(result.media_cleanup, { attempted: true, retained: false });
});

test('ordered local images are uploaded sequentially and sent to Buffer as one ordered asset set', async () => {
    const { deps, calls } = createLocalMediaDeps();
    const service = createManualSnsService(deps);

    const result = await service.publish({
        channelIds: ['threads-1'],
        text: '다중 이미지 테스트',
        localImages: [
            { fileName: 'first.png', mimeType: 'image/png', base64Data: 'ignored' },
            { fileName: 'second.png', mimeType: 'image/png', base64Data: 'ignored' },
            { fileName: 'third.png', mimeType: 'image/png', base64Data: 'ignored' }
        ]
    });

    assert.deepEqual(calls.upload.map((item) => item.buffer.toString()), ['first.png', 'second.png', 'third.png']);
    assert.deepEqual(calls.share[0][0].imageUrls, [
        'https://blog.example/wp-content/uploads/manual.png',
        'https://blog.example/wp-content/uploads/manual-2.png',
        'https://blog.example/wp-content/uploads/manual-3.png'
    ]);
    assert.deepEqual(calls.remove, [91, 92, 93]);
    assert.equal(result.success, true);
});

test('channel image limit is validated before Google Drive upload', async () => {
    const { deps, calls } = createLocalMediaDeps();
    const service = createManualSnsService(deps);
    const localImages = Array.from({ length: 5 }, (_, index) => ({ fileName: `${index}.png`, base64Data: 'ignored' }));

    await assert.rejects(
        service.publish({ channelIds: ['x-1'], text: '이미지 제한', localImages }),
        (error) => error.apiCode === 'MANUAL_SNS_CHANNEL_ASSET_LIMIT' && /최대 4장/.test(error.message)
    );
    assert.equal(calls.upload.length, 0);
});

test('GIF is rejected for a selected channel outside Buffer help-supported GIF services', async () => {
    const { deps, calls } = createLocalMediaDeps({
        parseImagePayload(input) {
            return { buffer: Buffer.from(String(input.fileName || 'animation.gif')), ext: '.gif' };
        }
    });
    const service = createManualSnsService(deps);
    await assert.rejects(
        () => service.publish({
            channelIds: ['threads-1'],
            text: 'GIF 테스트',
            localImage: { fileName: 'animation.gif', mimeType: 'image/gif', base64Data: 'ignored' }
        }),
        (error) => error.apiCode === 'MANUAL_SNS_IMAGE_FORMAT_UNSUPPORTED_FOR_CHANNEL'
    );
    assert.equal(calls.upload.length, 0);
});

test('total local image size is validated before Google Drive upload', async () => {
    const { deps, calls } = createLocalMediaDeps({
        parseImagePayload() {
            return { buffer: { length: 9 * 1024 * 1024 }, ext: '.png' };
        }
    });
    const service = createManualSnsService(deps);

    await assert.rejects(
        service.publish({
            channelIds: ['threads-1'],
            text: '전체 크기 제한',
            localImages: Array.from({ length: 7 }, (_, index) => ({ fileName: `${index}.png`, base64Data: 'ignored' }))
        }),
        (error) => error.apiCode === 'MANUAL_SNS_LOCAL_IMAGES_TOO_LARGE'
    );
    assert.equal(calls.upload.length, 0);
});

test('partial Google Drive upload failure cleans up every image already uploaded', async () => {
    const { deps, calls, mediaTransport } = createLocalMediaDeps();
    mediaTransport.upload = async (input) => {
        calls.upload.push(input);
        if (calls.upload.length === 3) throw new Error('Drive unavailable');
        return { id: 90 + calls.upload.length, url: `https://cdn.example/${calls.upload.length}.png` };
    };
    const service = createManualSnsService(deps);

    await assert.rejects(
        service.publish({
            channelIds: ['threads-1'],
            text: '부분 실패',
            localImages: ['one', 'two', 'three'].map((name) => ({ fileName: `${name}.png`, base64Data: 'ignored' }))
        }),
        (error) => error.apiCode === 'MANUAL_SNS_GOOGLE_DRIVE_UPLOAD_FAILED'
    );
    assert.deepEqual(calls.remove, [91, 92]);
    assert.equal(calls.share.length, 0);
});

test('Buffer terminal error still deletes temporary Google Drive media', async () => {
    const { deps, calls } = createLocalMediaDeps();
    deps.socialPublisher.getPublicationStatuses = async (postIds) => postIds.map((postId) => ({
        id: postId,
        status: 'error',
        error: { message: 'Buffer could not fetch the image' }
    }));
    const service = createManualSnsService(deps);

    const result = await service.publish({
        channelIds: ['threads-1'],
        text: '실패 테스트',
        localImage: { fileName: 'photo.png', mimeType: 'image/png', base64Data: 'ignored' }
    });

    assert.deepEqual(calls.remove, [91]);
    assert.equal(result.success, false);
    assert.equal(result.results[0].code, 'BUFFER_POST_PUBLISH_FAILED');
});

test('Buffer request failure deletes temporary Google Drive media before returning the error', async () => {
    const { deps, calls } = createLocalMediaDeps();
    deps.socialPublisher.publishMany = async () => {
        const error = new Error('Buffer unavailable');
        error.code = 'BUFFER_CONNECTION_FAILED';
        throw error;
    };
    const service = createManualSnsService(deps);

    await assert.rejects(
        service.publish({
            channelIds: ['threads-1'],
            text: 'Buffer 요청 실패',
            localImages: [
                { fileName: 'one.png', mimeType: 'image/png', base64Data: 'ignored' },
                { fileName: 'two.png', mimeType: 'image/png', base64Data: 'ignored' }
            ]
        }),
        (error) => error.apiCode === 'BUFFER_CONNECTION_FAILED'
    );
    assert.deepEqual(calls.remove, [91, 92]);
});

test('Buffer request timeout retains temporary Google Drive media because delivery is ambiguous', async () => {
    const { deps, calls } = createLocalMediaDeps();
    deps.socialPublisher.publishMany = async () => {
        const error = new Error('Buffer가 60초 안에 응답하지 않았습니다.');
        error.code = 'BUFFER_REQUEST_TIMEOUT';
        throw error;
    };
    const service = createManualSnsService(deps);

    await assert.rejects(
        service.publish({
            channelIds: ['threads-1'],
            text: 'Buffer 시간 초과',
            localImages: [
                { fileName: 'one.png', mimeType: 'image/png', base64Data: 'ignored' },
                { fileName: 'two.png', mimeType: 'image/png', base64Data: 'ignored' }
            ]
        }),
        (error) => error.apiCode === 'BUFFER_REQUEST_TIMEOUT'
            && error.status === 504
            && /즉시 다시 시도하지 마세요/.test(error.message)
    );
    assert.equal(calls.upload.length, 2);
    assert.deepEqual(calls.remove, []);
});

test('Buffer request timeout recovers matching recent posts and completes media cleanup', async () => {
    const { deps, calls } = createLocalMediaDeps();
    deps.socialPublisher.publishMany = async () => {
        const error = new Error('Buffer가 60초 안에 응답하지 않았습니다.');
        error.code = 'BUFFER_REQUEST_TIMEOUT';
        throw error;
    };
    deps.socialPublisher.listRecentPublications = async (input) => {
        calls.recovery = input;
        return [{
            id: 'recovered-post',
            channelId: 'threads-1',
            text: '복구 테스트',
            status: 'sent',
            createdAt: '2026-08-03T04:47:54.374Z'
        }];
    };
    const service = createManualSnsService(deps);

    const result = await service.publish({
        channelIds: ['threads-1'],
        text: '복구 테스트',
        localImage: { fileName: 'photo.png', mimeType: 'image/png', base64Data: 'ignored' }
    });

    assert.equal(calls.recovery.workspaceId, 'organization-1');
    assert.deepEqual(calls.recovery.channelIds, ['threads-1']);
    assert.deepEqual(calls.remove, [91]);
    assert.equal(result.success, true);
    assert.equal(result.results[0].buffer_post_id, 'recovered-post');
    assert.equal(result.results[0].status, 'sent');
});

test('Buffer request timeout retries recent-post recovery without resending the publish request', async () => {
    const sleeps = [];
    let recoveryCalls = 0;
    let publishCalls = 0;
    const { deps, calls } = createLocalMediaDeps({
        recoveryMaxAttempts: 3,
        recoveryIntervalMs: 5000,
        async sleep(ms) { sleeps.push(ms); }
    });
    deps.socialPublisher.publishMany = async () => {
        publishCalls += 1;
        const error = new Error('Buffer가 60초 안에 응답하지 않았습니다.');
        error.code = 'BUFFER_REQUEST_TIMEOUT';
        throw error;
    };
    deps.socialPublisher.listRecentPublications = async () => {
        recoveryCalls += 1;
        if (recoveryCalls === 1) return [];
        return [{
            id: 'delayed-recovered-post',
            channelId: 'threads-1',
            text: '지연 복구 테스트',
            status: 'sent',
            createdAt: '2026-08-03T04:47:54.374Z'
        }];
    };
    const service = createManualSnsService(deps);

    const result = await service.publish({
        channelIds: ['threads-1'],
        text: '지연 복구 테스트',
        localImage: { fileName: 'photo.png', mimeType: 'image/png', base64Data: 'ignored' }
    });

    assert.equal(publishCalls, 1);
    assert.equal(recoveryCalls, 2);
    assert.deepEqual(sleeps, [5000]);
    assert.deepEqual(calls.remove, [91]);
    assert.equal(result.success, true);
    assert.equal(result.results[0].buffer_post_id, 'delayed-recovered-post');
});

test('Google Drive upload failure stops before Buffer publishing', async () => {
    const { deps, calls, mediaTransport } = createLocalMediaDeps();
    mediaTransport.upload = async () => null;
    const service = createManualSnsService(deps);

    await assert.rejects(
        service.publish({
            channelIds: ['threads-1'],
            text: '업로드 실패',
            localImage: { fileName: 'photo.png', mimeType: 'image/png', base64Data: 'ignored' }
        }),
        (error) => error.apiCode === 'MANUAL_SNS_GOOGLE_DRIVE_UPLOAD_FAILED' && /연결 상태/.test(error.message)
    );
    assert.equal(calls.share.length, 0);
    assert.equal(calls.remove.length, 0);
});

test('Buffer status timeout retains temporary Google Drive media without a recovery job', async () => {
    const { deps, calls } = createLocalMediaDeps({ pollTimeoutMs: 0 });
    deps.socialPublisher.getPublicationStatuses = async (postIds) => postIds.map((postId) => ({
        id: postId,
        status: 'sending'
    }));
    const service = createManualSnsService(deps);

    const result = await service.publish({
        channelIds: ['threads-1'],
        text: '시간 초과',
        localImage: { fileName: 'photo.png', mimeType: 'image/png', base64Data: 'ignored' }
    });

    assert.equal(calls.remove.length, 0);
    assert.equal(result.results[0].code, 'BUFFER_POST_STATUS_TIMEOUT');
    assert.deepEqual(result.media_cleanup, { attempted: false, retained: true });
});

test('Google Drive cleanup failure is reported without changing a successful SNS result', async () => {
    const { deps, calls, mediaTransport } = createLocalMediaDeps();
    mediaTransport.remove = async (media) => {
        calls.remove.push(media.id);
        return false;
    };
    const service = createManualSnsService(deps);

    const result = await service.publish({
        channelIds: ['threads-1'],
        text: '정리 실패',
        localImage: { fileName: 'photo.png', mimeType: 'image/png', base64Data: 'ignored' }
    });

    assert.equal(result.success, true);
    assert.deepEqual(result.media_cleanup, { attempted: true, retained: true });
});

test('SNS model options expose only selection metadata', async () => {
    const service = createManualSnsService({
        CONFIG: createConfig(),
        socialPublisher: { async publishMany() { return []; } },
        selectableAiModels: { async listModels(kind) {
            return [{ provider: 'test', code: kind, name: kind, api_key: 'private' }];
        } }
    });
    const options = await service.getModelOptions();
    assert.deepEqual(options.text, [{ provider: 'test', code: 'text', name: 'text' }]);
    assert.deepEqual(options.image, [{ provider: 'test', code: 'image', name: 'image' }]);
    assert.equal(JSON.stringify(options).includes('private'), false);
});
