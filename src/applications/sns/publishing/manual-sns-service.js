const {
    SNS_SERVICE_POLICIES,
    SNS_SERVICE_ASSET_LIMITS,
    normalizeSnsService,
    isSnsServiceSupported,
    isSnsServiceDisabled,
    requiresImageAsset,
    measurePost
} = require('../../../services/social/publishing-content');
const { assertManualPublishAllowed } = require('../../../services/runtime-environment/effects');
const { createAiGenerationOperationManager } = require('../../../services/ai/generation-operation-manager');

const MAX_CHANNELS = 3;
const MAX_TEXT_LENGTH = 1000;
const MAX_LOCAL_IMAGES = 10;
const MAX_LOCAL_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_LOCAL_IMAGES_TOTAL_BYTES = 60 * 1024 * 1024;
const BUFFER_STATUS_POLL_TIMEOUT_MS = 3 * 60 * 1000;
const BUFFER_STATUS_POLL_INTERVAL_MS = 5000;
const BUFFER_RECOVERY_MAX_ATTEMPTS = 3;
const BUFFER_RECOVERY_INTERVAL_MS = 5000;

const IMAGE_MIME_BY_EXT = Object.freeze({
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif'
});

function createManualSnsError(status, code, message) {
    const error = new Error(message || '수동 SNS 요청을 처리하지 못했습니다.');
    error.status = Number.isInteger(status) ? status : 400;
    error.apiCode = String(code || 'MANUAL_SNS_ERROR');
    return error;
}

function normalizeConfiguredChannel(item = {}) {
    const service = normalizeSnsService(item.service);
    const policy = SNS_SERVICE_POLICIES[service] || null;
    return {
        id: String(item.id || '').trim(),
        name: String(item.display_name || item.displayName || item.name || '').trim(),
        service,
        avatar: String(item.avatar || '').trim(),
        is_disconnected: item.is_disconnected === true || item.isDisconnected === true,
        is_locked: item.is_locked === true || item.isLocked === true,
        supported: isSnsServiceSupported(service),
        disabled: isSnsServiceDisabled(service),
        limit: Number(policy?.limit) || 0,
        image_required: requiresImageAsset(service),
        max_assets: Number(SNS_SERVICE_ASSET_LIMITS[service]) || 1
    };
}

function normalizeConfiguredChannels(value) {
    const seen = new Set();
    return (Array.isArray(value) ? value : [])
        .map(normalizeConfiguredChannel)
        .filter((channel) => {
            if (!channel.id || seen.has(channel.id)) return false;
            seen.add(channel.id);
            return true;
        });
}

function normalizeSelectedChannelIds(value) {
    const source = Array.isArray(value) ? value : [];
    return [...new Set(source.map((item) => String(item || '').trim()).filter(Boolean))];
}

function normalizeImageUrl(value) {
    const raw = String(value || '').trim();
    if (!raw) return '';
    let parsed;
    try {
        parsed = new URL(raw);
    } catch (_error) {
        throw createManualSnsError(400, 'MANUAL_SNS_IMAGE_URL_INVALID', '이미지 URL 형식이 올바르지 않습니다.');
    }
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
        throw createManualSnsError(400, 'MANUAL_SNS_IMAGE_URL_INVALID', '이미지는 인증 정보가 없는 공개 HTTPS URL만 사용할 수 있습니다.');
    }
    return parsed.toString();
}

function normalizeLocalImages(input = {}) {
    const many = input.localImages || input.local_images;
    if (Array.isArray(many)) return many.filter((item) => item && typeof item === 'object');
    const one = input.localImage || input.local_image;
    return one && typeof one === 'object' ? [one] : [];
}

function createManualSnsService(deps = {}) {
    const {
        CONFIG = {},
        selectableAiModels,
        socialPublisher,
        aiService,
        Logger,
        parseImagePayload,
        mediaTransport,
        sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
        now = () => Date.now(),
        pollTimeoutMs = BUFFER_STATUS_POLL_TIMEOUT_MS,
        pollIntervalMs = BUFFER_STATUS_POLL_INTERVAL_MS,
        recoveryMaxAttempts = BUFFER_RECOVERY_MAX_ATTEMPTS,
        recoveryIntervalMs = BUFFER_RECOVERY_INTERVAL_MS,
        recordActivityLifecycle = async () => null
    } = deps;
    if (!socialPublisher || typeof socialPublisher.publishMany !== 'function') {
        throw new Error('Manual SNS Service에는 Social Publisher가 필요합니다.');
    }

    let imageGenerationActive = false;
    const imageOperationManager = createAiGenerationOperationManager({
        coordinator: {
            acquire() {
                if (imageGenerationActive) return null;
                imageGenerationActive = true;
                let released = false;
                return {
                    executionId: 'manual-sns-image-generation',
                    release() {
                        if (released) return;
                        released = true;
                        imageGenerationActive = false;
                    }
                };
            }
        },
        createError: (status, code, message) => createManualSnsError(status, code, message)
    });

    function getChannels() {
        return normalizeConfiguredChannels(CONFIG.BUFFER_CHANNELS);
    }

    function isPublicMediaAvailable() {
        return Boolean(
            typeof parseImagePayload === 'function'
            && mediaTransport
            && typeof mediaTransport.upload === 'function'
            && typeof mediaTransport.remove === 'function'
            && mediaTransport.isAvailable?.() === true
        );
    }

    async function getModelOptions() {
        const result = {};
        for (const kind of ['text', 'image']) {
            const models = await selectableAiModels?.listModels?.(kind, { expandProviderCatalog: true }) || [];
            result[kind] = models.map(({ provider, code, name }) => ({ provider, code, name }));
        }
        result.defaultNames = {
            text: aiService?.getManualOptimizationAvailability?.().model_name || '',
            image: aiService?.getManualImageGenerationAvailability?.().model_name || ''
        };
        return result;
    }

    function getComposerConfig() {
        const ai = typeof aiService?.getManualOptimizationAvailability === 'function'
            ? aiService.getManualOptimizationAvailability()
            : { available: false, model_name: '' };
        const imageAi = typeof aiService?.getManualImageGenerationAvailability === 'function'
            ? aiService.getManualImageGenerationAvailability()
            : { available: false, model_name: '' };
        return {
            configured: Boolean(String(CONFIG.BUFFER_API_KEY || '').trim()),
            local_media_available: isPublicMediaAvailable(),
            channels: [],
            ai,
            image_ai: imageAi
        };
    }

    async function generateImage(input = {}) {
        if (typeof aiService?.generateManualPostImage !== 'function') {
            throw createManualSnsError(503, 'MANUAL_SNS_IMAGE_GENERATOR_UNAVAILABLE', 'AI 이미지 생성 기능을 사용할 수 없습니다.');
        }
        try {
            return await aiService.generateManualPostImage(input);
        } catch (error) {
            if (error?.code === 'IMAGE_MODEL_UNAVAILABLE') {
                throw createManualSnsError(400, error.code, error.message);
            }
            if (error?.code === 'MANUAL_SNS_TEXT_REQUIRED' || error?.code === 'MANUAL_SNS_TEXT_TOO_LARGE') {
                throw createManualSnsError(400, error.code, error.message);
            }
            throw createManualSnsError(502, error?.code || 'MANUAL_SNS_IMAGE_GENERATION_FAILED', error?.message || 'AI 이미지 생성에 실패했습니다.');
        }
    }

    function startImageOperation(input = {}) {
        const model = input.modelSelection || CONFIG.IMAGE_MODEL_CONFIG || {};
        return imageOperationManager.start({
            source: 'manual_sns_image_generation',
            failureCode: 'MANUSCRIPT_AI_GENERATE_FAILED',
            subject: 'SNS 이미지',
            message: 'SNS 이미지 생성 중',
            remoteJobPossible: (String(model.transport || '').toLowerCase().includes('kie') || model.provider === 'kie')
        }, (operation) => generateImage({ ...input, signal: operation.signal }));
    }

    function getImageOperation(operationId) {
        return imageOperationManager.get(operationId);
    }

    function cancelImageOperation(operationId) {
        return imageOperationManager.cancel(operationId);
    }

    async function loadWorkspaceOptions(input = {}) {
        const apiKey = String(CONFIG.BUFFER_API_KEY || '').trim();
        if (!apiKey) throw createManualSnsError(400, 'BUFFER_API_KEY_REQUIRED', '설정에서 Buffer 연결을 먼저 완료해 주세요.');
        if (typeof socialPublisher.inspectConnection !== 'function') {
            throw createManualSnsError(500, 'BUFFER_WORKSPACE_UNAVAILABLE', 'Buffer 작업 공간을 불러올 수 없습니다.');
        }
        const result = await socialPublisher.inspectConnection(apiKey, String(input.organizationId || input.organization_id || '').trim());
        return {
            organizations: Array.isArray(result?.organizations) ? result.organizations : [],
            organization_id: String(result?.organization_id || '').trim(),
            channels: normalizeConfiguredChannels(result?.channels)
        };
    }

    async function resolveSelectedChannels(input = {}) {
        const organizationId = String(
            input.organizationId || input.organization_id
            || (typeof socialPublisher.inspectConnection !== 'function' ? CONFIG.BUFFER_ORGANIZATION_ID : '')
        ).trim();
        if (!organizationId) throw createManualSnsError(400, 'MANUAL_SNS_ORGANIZATION_REQUIRED', 'Buffer 작업 공간을 선택해 주세요.');
        const discovered = typeof socialPublisher.inspectConnection === 'function'
            ? await loadWorkspaceOptions({ organizationId })
            : { organization_id: organizationId, channels: getChannels() };
        const configuredChannels = discovered.channels;
        if (configuredChannels.length === 0) {
            throw createManualSnsError(400, 'BUFFER_CHANNEL_REQUIRED', '선택한 작업 공간에서 사용할 수 있는 SNS 채널이 없습니다.');
        }

        const channelIds = normalizeSelectedChannelIds(input.channelIds || input.channel_ids);
        if (channelIds.length === 0) {
            throw createManualSnsError(400, 'MANUAL_SNS_CHANNEL_REQUIRED', 'SNS 채널을 하나 이상 선택해 주세요.');
        }
        if (channelIds.length > MAX_CHANNELS) {
            throw createManualSnsError(400, 'BUFFER_CHANNEL_LIMIT_EXCEEDED', `SNS 채널은 최대 ${MAX_CHANNELS}개까지 선택할 수 있습니다.`);
        }

        const channelById = new Map(configuredChannels.map((channel) => [channel.id, channel]));
        return channelIds.map((channelId) => {
            const channel = channelById.get(channelId);
            if (!channel) {
                throw createManualSnsError(400, 'MANUAL_SNS_CHANNEL_NOT_CONFIGURED', '설정에 저장되지 않은 Buffer 채널이 포함되어 있습니다.');
            }
            const label = channel.name || channel.service || '선택한 채널';
            if (channel.is_disconnected) {
                throw createManualSnsError(400, 'MANUAL_SNS_CHANNEL_UNAVAILABLE', `${label} 채널은 Buffer 연결이 끊어졌습니다. 다시 연결한 뒤 작업 공간을 갱신해 주세요.`);
            }
            if (channel.is_locked) {
                throw createManualSnsError(400, 'MANUAL_SNS_CHANNEL_UNAVAILABLE', `${label} 채널은 Buffer에서 발행이 잠겨 있습니다.`);
            }
            if (!channel.supported) {
                throw createManualSnsError(
                    400,
                    channel.disabled ? 'SNS_SERVICE_DISABLED' : 'SNS_SERVICE_UNSUPPORTED',
                    channel.disabled
                        ? `${label} 채널 종류는 수동 발행을 지원하지 않습니다.`
                        : `${label} 채널은 아직 지원하지 않습니다.`
                );
            }
            return channel;
        });
    }

    async function optimize(input = {}) {
        if (typeof aiService?.optimizeManualPost !== 'function') {
            throw createManualSnsError(400, 'MANUAL_SNS_AI_UNAVAILABLE', '설정에서 Chat Model을 먼저 구성해 주세요.');
        }
        const text = String(input.text || '').trim();
        if (!text) {
            throw createManualSnsError(400, 'MANUAL_SNS_TEXT_REQUIRED', 'AI로 다듬을 내용을 입력해 주세요.');
        }
        if (text.length > MAX_TEXT_LENGTH) {
            throw createManualSnsError(400, 'MANUAL_SNS_TEXT_TOO_LARGE', `AI 최적화 원문은 최대 ${MAX_TEXT_LENGTH.toLocaleString('ko-KR')}자까지 입력할 수 있습니다.`);
        }

        const requestedChannelIds = normalizeSelectedChannelIds(input.channelIds || input.channel_ids);
        const selectedChannels = requestedChannelIds.length > 0 ? await resolveSelectedChannels(input) : [];
        const maxLength = Math.min(...selectedChannels
            .map((channel) => Number(channel.limit || 0))
            .filter((limit) => limit > 0));
        const effectiveMaxLength = Number.isFinite(maxLength) ? maxLength : MAX_TEXT_LENGTH;
        try {
            const result = await aiService.optimizeManualPost({
                text,
                ...(input.modelSelection != null ? { modelSelection: input.modelSelection } : {}),
                maxLength: effectiveMaxLength,
                services: selectedChannels.map((channel) => channel.service)
            });
            const body = String(result?.body ?? result?.text ?? '').trim();
            const hashtags = Array.isArray(result?.hashtags) ? result.hashtags : [];
            const optimizedText = String(result?.text || '').trim()
                || [body, hashtags.join(' ')].filter(Boolean).join('\n\n');
            return {
                success: true,
                body,
                hashtags,
                optimized_text: optimizedText,
                model_name: String(result?.model_name || '').trim(),
                max_length: Number(result?.max_length) || effectiveMaxLength,
                within_limit: result?.within_limit === true,
                limit_scope: selectedChannels.length > 0 ? 'selected_channels' : 'general'
            };
        } catch (error) {
            Logger?.warn?.(`⚠️ [MANUAL_SNS] AI 최적화 실패: ${error?.message || 'unknown error'}`);
            const unavailable = error?.code === 'CHAT_MODEL_UNAVAILABLE';
            throw createManualSnsError(
                unavailable ? 400 : 502,
                unavailable ? 'MANUAL_SNS_AI_UNAVAILABLE' : (error?.code || 'MANUAL_SNS_AI_FAILED'),
                error?.message || 'SNS 글 AI 최적화에 실패했습니다.'
            );
        }
    }

    async function waitForTerminalPosts(publishResults) {
        const accepted = (Array.isArray(publishResults) ? publishResults : [])
            .filter((result) => result?.success === true && String(result.bufferPostId || '').trim());
        if (accepted.length === 0) {
            return { results: publishResults, allTerminal: true };
        }
        if (typeof socialPublisher.getPublicationStatuses !== 'function') {
            return { results: publishResults, allTerminal: false };
        }

        const postIds = accepted.map((result) => String(result.bufferPostId).trim());
        const postById = new Map();
        const deadline = now() + Math.max(0, Number(pollTimeoutMs) || 0);

        while (true) {
            try {
                const posts = await socialPublisher.getPublicationStatuses(postIds);
                (Array.isArray(posts) ? posts : []).forEach((post) => {
                    const id = String(post?.id || '').trim();
                    if (id) postById.set(id, post);
                });
            } catch (error) {
                Logger?.warn?.(`⚠️ [MANUAL_SNS] Buffer 게시 상태 확인 재시도: ${error?.message || 'unknown error'}`);
            }

            const allTerminal = postIds.every((postId) => {
                const status = String(postById.get(postId)?.status || '').trim().toLowerCase();
                return status === 'sent' || status === 'error';
            });
            if (allTerminal) {
                return {
                    allTerminal: true,
                    results: publishResults.map((result) => {
                        if (result?.success !== true) return result;
                        const post = postById.get(String(result.bufferPostId || '').trim()) || {};
                        if (post.status === 'sent') {
                            return {
                                ...result,
                                status: 'sent',
                                externalLink: String(post.externalLink || '').trim()
                            };
                        }
                        return {
                            ...result,
                            success: false,
                            status: 'error',
                            code: 'BUFFER_POST_PUBLISH_FAILED',
                            message: String(post.error?.message || 'Buffer 게시물 발행에 실패했습니다.').trim()
                        };
                    })
                };
            }
            if (now() >= deadline) break;
            await sleep(Math.max(0, Number(pollIntervalMs) || 0));
        }

        return {
            allTerminal: false,
            results: publishResults.map((result) => {
                if (result?.success !== true) return result;
                const post = postById.get(String(result.bufferPostId || '').trim()) || {};
                if (post.status === 'sent') return { ...result, status: 'sent' };
                if (post.status === 'error') {
                    return {
                        ...result,
                        success: false,
                        status: 'error',
                        code: 'BUFFER_POST_PUBLISH_FAILED',
                        message: String(post.error?.message || 'Buffer 게시물 발행에 실패했습니다.').trim()
                    };
                }
                return {
                    ...result,
                    success: false,
                    status: String(post.status || 'unknown').trim().toLowerCase(),
                    code: 'BUFFER_POST_STATUS_TIMEOUT',
                    message: 'Buffer 발행 상태 확인 시간이 초과되었습니다.'
                };
            })
        };
    }

    async function recoverTimedOutPublish(organizationId, selectedChannels, text, startedAt) {
        if (!organizationId || typeof socialPublisher.listRecentPublications !== 'function') return null;

        const startedAtMs = Date.parse(String(startedAt || ''));
        const startDate = new Date(
            (Number.isFinite(startedAtMs) ? startedAtMs : now()) - (5 * 60 * 1000)
        ).toISOString();
        const attempts = Math.max(1, Number.parseInt(recoveryMaxAttempts, 10) || 1);
        for (let attempt = 1; attempt <= attempts; attempt += 1) {
            try {
                const posts = await socialPublisher.listRecentPublications({
                    workspaceId: organizationId,
                    channelIds: selectedChannels.map((channel) => channel.id),
                    startDate,
                    first: 50
                });
                const postByKey = new Map();
                for (const post of Array.isArray(posts) ? posts : []) {
                    const key = `${String(post?.channelId || '').trim()}\n${String(post?.text || '').trim()}`;
                    if (!postByKey.has(key) && post?.id) postByKey.set(key, post);
                }
                const recovered = selectedChannels.map((channel) => {
                    const post = postByKey.get(`${channel.id}\n${text}`);
                    if (!post?.id) return null;
                    return {
                        success: true,
                        deliveryKey: channel.id,
                        channelId: channel.id,
                        bufferPostId: String(post.id).trim(),
                        reconciled: true
                    };
                });
                if (recovered.every(Boolean)) return recovered;
                Logger?.warn?.(`⚠️ [MANUAL_SNS] Buffer 타임아웃 복구 대기 (${attempt}/${attempts})`);
            } catch (error) {
                Logger?.warn?.(`⚠️ [MANUAL_SNS] Buffer 타임아웃 복구 조회 실패 (${attempt}/${attempts}): ${error?.message || 'unknown error'}`);
            }
            if (attempt < attempts) await sleep(Math.max(0, Number(recoveryIntervalMs) || 0));
        }
        return null;
    }

    async function publish(input = {}) {
        assertManualPublishAllowed(CONFIG);
        const apiKey = String(CONFIG.BUFFER_API_KEY || '').trim();
        if (!apiKey) {
            throw createManualSnsError(400, 'BUFFER_API_KEY_REQUIRED', '설정 > SNS에서 Buffer API Key를 먼저 저장해 주세요.');
        }

        const text = String(input.text || '').trim();
        if (!text) {
            throw createManualSnsError(400, 'MANUAL_SNS_TEXT_REQUIRED', '발행할 내용을 입력해 주세요.');
        }
        if (text.length > MAX_TEXT_LENGTH) {
            throw createManualSnsError(400, 'MANUAL_SNS_TEXT_TOO_LARGE', `발행 내용은 최대 ${MAX_TEXT_LENGTH.toLocaleString('ko-KR')}자까지 입력할 수 있습니다.`);
        }

        const requestedImageUrl = normalizeImageUrl(input.imageUrl || input.image_url);
        const localImages = normalizeLocalImages(input);
        if (requestedImageUrl && localImages.length > 0) {
            throw createManualSnsError(400, 'MANUAL_SNS_IMAGE_SOURCE_CONFLICT', '이미지 URL과 로컬 이미지는 동시에 사용할 수 없습니다.');
        }
        if (localImages.length > MAX_LOCAL_IMAGES) {
            throw createManualSnsError(400, 'MANUAL_SNS_IMAGE_LIMIT_EXCEEDED', `로컬 이미지는 최대 ${MAX_LOCAL_IMAGES}장까지 선택할 수 있습니다.`);
        }
        if (localImages.length > 0 && !isPublicMediaAvailable()) {
            throw createManualSnsError(400, 'MANUAL_SNS_GOOGLE_DRIVE_REQUIRED', '로컬 이미지를 사용하려면 Google 계정을 먼저 연결해 주세요.');
        }
        const organizationId = String(input.organizationId || input.organization_id || CONFIG.BUFFER_ORGANIZATION_ID || '').trim();
        const selectedChannels = await resolveSelectedChannels(input);
        const operationId = String(input.requestId || input.request_id || '').trim() || `manual-sns-${now()}`;

        for (const channel of selectedChannels) {
            const label = channel.name || channel.service || '선택한 채널';
            if (channel.image_required && !requestedImageUrl && localImages.length === 0) {
                throw createManualSnsError(400, 'MANUAL_SNS_IMAGE_REQUIRED', `${label} 채널은 이미지가 필요합니다.`);
            }
            const imageCount = requestedImageUrl ? 1 : localImages.length;
            if (imageCount > channel.max_assets) {
                throw createManualSnsError(400, 'MANUAL_SNS_CHANNEL_ASSET_LIMIT', `${label} 채널은 이미지를 최대 ${channel.max_assets}장까지 지원합니다.`);
            }
            const characterCount = measurePost(text, channel.service);
            if (characterCount > channel.limit) {
                throw createManualSnsError(
                    400,
                    'MANUAL_SNS_CONTENT_TOO_LONG',
                    `${label} 채널의 글자 수 제한을 ${characterCount - channel.limit}자 초과했습니다. (${characterCount}/${channel.limit}자)`
                );
            }
        }

        await recordActivityLifecycle({
            domain: 'sns',
            stage: 'selected',
            subject: text,
            source: 'manual-sns',
            entity_ref: operationId,
            evidence_id: `${operationId}:sns:selected`,
            metadata: {
                channels: selectedChannels.map((channel) => ({
                    id: channel.id,
                    service: channel.service
                }))
            }
        });

        let imageUrls = requestedImageUrl ? [requestedImageUrl] : [];
        const temporaryMedia = [];
        let publicMediaTransport = null;
        async function cleanupTemporaryMedia() {
            if (typeof publicMediaTransport?.remove !== 'function') return false;
            let allRemoved = true;
            for (const media of temporaryMedia) {
                if (await publicMediaTransport.remove(media) !== true) allRemoved = false;
            }
            return allRemoved;
        }
        if (localImages.length > 0) {
            publicMediaTransport = mediaTransport;
            let totalImageBytes = 0;
            const parsedImages = localImages.map((localImage, index) => {
                try {
                    const parsedImage = parseImagePayload({ ...localImage });
                    const imageBytes = Number(parsedImage?.buffer?.length) || 0;
                    if (imageBytes > MAX_LOCAL_IMAGE_BYTES) throw new Error('파일 크기는 최대 10MB까지 사용할 수 있습니다.');
                    totalImageBytes += imageBytes;
                    const ext = String(parsedImage?.ext || '').trim().toLowerCase();
                    const mimeType = IMAGE_MIME_BY_EXT[ext];
                    if (!mimeType) throw new Error('지원하지 않는 이미지 형식입니다.');
                    return { ...parsedImage, ext, mimeType, index };
                } catch (error) {
                    throw createManualSnsError(400, 'MANUAL_SNS_LOCAL_IMAGE_INVALID', `${index + 1}번째 이미지: ${error?.message || '파일을 확인해 주세요.'}`);
                }
            });
            const gifSupportedServices = new Set(['facebook', 'twitter', 'mastodon', 'bluesky', 'pinterest']);
            const gifUnsupportedChannel = parsedImages.some((image) => image.mimeType === 'image/gif')
                ? selectedChannels.find((channel) => !gifSupportedServices.has(channel.service))
                : null;
            if (gifUnsupportedChannel) {
                throw createManualSnsError(
                    400,
                    'MANUAL_SNS_IMAGE_FORMAT_UNSUPPORTED_FOR_CHANNEL',
                    `GIF는 ${gifUnsupportedChannel.name || gifUnsupportedChannel.service} 채널에서 지원되지 않을 수 있습니다. PNG, JPG 또는 WEBP를 사용해 주세요.`
                );
            }
            if (totalImageBytes > MAX_LOCAL_IMAGES_TOTAL_BYTES) {
                throw createManualSnsError(400, 'MANUAL_SNS_LOCAL_IMAGES_TOO_LARGE', '선택한 이미지의 전체 크기는 최대 60MB까지 사용할 수 있습니다.');
            }
            try {
                for (const parsedImage of parsedImages) {
                    const media = await publicMediaTransport.upload({
                        buffer: parsedImage.buffer,
                        file_name: `manual-sns-${now()}-${String(parsedImage.index + 1).padStart(2, '0')}${parsedImage.ext}`,
                        description: `SNS 임시 이미지 ${parsedImage.index + 1}/${parsedImages.length}`,
                        mime_type: parsedImage.mimeType
                    });
                    if (!media?.id || !media?.url) throw new Error(`${parsedImage.index + 1}번째 이미지 업로드 결과가 올바르지 않습니다.`);
                    temporaryMedia.push({ ...media, url: normalizeImageUrl(media.url) });
                }
            } catch (error) {
                Logger?.warn?.(`⚠️ [MANUAL_SNS] Google Drive 임시 이미지 업로드 실패: ${error?.message || 'unknown error'}`);
                await cleanupTemporaryMedia();
                throw createManualSnsError(
                    502,
                    'MANUAL_SNS_GOOGLE_DRIVE_UPLOAD_FAILED',
                    'Google Drive에 이미지를 임시 업로드하지 못했습니다. 연결 상태를 확인하거나 이미지를 제거한 뒤 다시 발행해 주세요.'
                );
            }
            imageUrls = temporaryMedia.map((media) => media.url);
        }

        let publishResults;
        const publishStartedAt = new Date(now()).toISOString();
        try {
            publishResults = await socialPublisher.publishMany(selectedChannels.map((channel) => ({
                deliveryKey: channel.id,
                channelId: channel.id,
                service: channel.service,
                text,
                imageUrl: imageUrls[0] || '',
                imageUrls
            })));
        } catch (error) {
            const requestTimedOut = String(error?.code || '').trim() === 'BUFFER_REQUEST_TIMEOUT';
            if (requestTimedOut) {
                publishResults = await recoverTimedOutPublish(organizationId, selectedChannels, text, publishStartedAt);
            }
            if (publishResults) {
                Logger?.info?.('✅ [MANUAL_SNS] Buffer 응답 유실 게시물을 최근 게시물 조회로 복구했습니다.');
            } else {
                if (!requestTimedOut && temporaryMedia.length > 0) {
                    await cleanupTemporaryMedia();
                }
                Logger?.warn?.(`⚠️ [MANUAL_SNS] Buffer 즉시 발행 실패: ${error?.message || 'unknown error'}`);
                throw createManualSnsError(
                    error?.code === 'BUFFER_AUTH_INVALID' ? 401 : requestTimedOut ? 504 : 502,
                    error?.code || 'MANUAL_SNS_PUBLISH_FAILED',
                    requestTimedOut && temporaryMedia.length > 0
                        ? 'Buffer 응답 시간이 초과되어 발행 여부를 확인하지 못했습니다. 중복 발행 방지를 위해 즉시 다시 시도하지 마세요. 임시 이미지는 Google Drive에 남겨두었습니다.'
                        : error?.message || 'Buffer 즉시 발행에 실패했습니다.'
                );
            }
        }


        let allTerminal = true;
        let cleanupSucceeded = false;
        if (temporaryMedia.length > 0) {
            const reconciliation = await waitForTerminalPosts(publishResults);
            publishResults = reconciliation.results;
            allTerminal = reconciliation.allTerminal;
            if (allTerminal) {
                cleanupSucceeded = await cleanupTemporaryMedia();
            }
        }

        const resultByChannelId = new Map((Array.isArray(publishResults) ? publishResults : [])
            .map((result) => [String(result.channelId || '').trim(), result]));
        const results = selectedChannels.map((channel) => {
            const result = resultByChannelId.get(channel.id) || {};
            return {
                success: result.success === true,
                channel_id: channel.id,
                channel_name: channel.name,
                service: channel.service,
                buffer_post_id: String(result.bufferPostId || '').trim(),
                status: String(result.status || '').trim(),
                external_link: String(result.externalLink || '').trim(),
                code: String(result.code || '').trim(),
                message: String(result.message || '').trim()
            };
        });
        const successCount = results.filter((result) => result.success).length;
        const failureCount = results.length - successCount;
        for (const result of results) {
            if (!result.success) continue;
            const resultIdentity = result.buffer_post_id || `${operationId}:${result.channel_id}`;
            await recordActivityLifecycle({
                domain: 'sns',
                stage: 'published',
                subject: text,
                source: 'manual-sns',
                entity_ref: operationId,
                platform: result.service,
                result_ref: result.external_link || result.buffer_post_id,
                evidence_id: `manual-sns:${resultIdentity}:published`,
                metadata: {
                    channel_id: result.channel_id,
                    channel_name: result.channel_name,
                    buffer_status: result.status
                }
            });
        }
        Logger?.info?.(`✅ [MANUAL_SNS] 즉시 발행 완료: 성공 ${successCount}개, 실패 ${failureCount}개`);
        return {
            success: failureCount === 0,
            success_count: successCount,
            failure_count: failureCount,
            media_cleanup: temporaryMedia.length > 0
                ? { attempted: allTerminal, retained: !allTerminal || !cleanupSucceeded }
                : null,
            results
        };
    }

    return {
        getComposerConfig,
        getModelOptions,
        generateImage,
        startImageOperation,
        getImageOperation,
        cancelImageOperation,
        loadWorkspaceOptions,
        optimize,
        publish
    };
}

module.exports = {
    MAX_CHANNELS,
    MAX_TEXT_LENGTH,
    MAX_LOCAL_IMAGES,
    MAX_LOCAL_IMAGE_BYTES,
    MAX_LOCAL_IMAGES_TOTAL_BYTES,
    BUFFER_STATUS_POLL_TIMEOUT_MS,
    BUFFER_STATUS_POLL_INTERVAL_MS,
    createManualSnsError,
    normalizeConfiguredChannel,
    normalizeConfiguredChannels,
    normalizeImageUrl,
    normalizeLocalImages,
    createManualSnsService
};
