'use strict';

const MAX_DISTRIBUTION_CHANNELS = 3;
const { listSnsSourceConnections } = require('./source-connections');

function createSnsDistributionSettingsError(code, message) {
    return Object.assign(new Error(message), { code });
}

function normalizeSnsDistributionSettings(requestBody = {}) {
    const values = requestBody.values && typeof requestBody.values === 'object' ? requestBody.values : {};
    const sourceBlogs = Array.isArray(values.SNS_SOURCE_BLOGS)
        ? values.SNS_SOURCE_BLOGS.map((value) => String(value || '').trim().toLowerCase())
            .filter((value) => ['naver', 'wordpress'].includes(value))
        : [];
    const sourceConnectionIds = Array.isArray(values.SNS_SOURCE_CONNECTION_IDS)
        ? [...new Set(values.SNS_SOURCE_CONNECTION_IDS.map((value) => String(value || '').trim()).filter(Boolean))]
        : null;
    const channels = Array.isArray(values.BUFFER_CHANNELS)
        ? values.BUFFER_CHANNELS.map((channel) => ({
            id: String(channel?.id || channel?.channelId || '').trim(),
            name: String(channel?.name || channel?.displayName || channel?.display_name || '').trim(),
            displayName: String(channel?.displayName || channel?.display_name || channel?.name || '').trim(),
            service: String(channel?.service || '').trim().toLowerCase()
        })).filter((channel) => channel.id)
        : [];
    const uniqueChannels = Array.from(new Map(channels.map((channel) => [channel.id, channel])).values());
    if (uniqueChannels.length > MAX_DISTRIBUTION_CHANNELS) {
        throw createSnsDistributionSettingsError(
            'BUFFER_CHANNEL_LIMIT_EXCEEDED',
            `Buffer 채널은 최대 ${MAX_DISTRIBUTION_CHANNELS}개까지 선택할 수 있습니다.`
        );
    }
    return { scope: 'sns-distribution', fields: {
        SNS_PUBLISH_ENABLED: values.SNS_PUBLISH_ENABLED === true,
        SNS_SOURCE_BLOGS: Array.from(new Set(sourceBlogs)),
        SNS_SOURCE_CONNECTION_IDS: sourceConnectionIds,
        BUFFER_ORGANIZATION_ID: String(values.BUFFER_ORGANIZATION_ID || '').trim(),
        BUFFER_CHANNELS: uniqueChannels
    } };
}

function createSnsDistributionSettingsApplication(deps = {}) {
    const { config = {}, configRepository, syncAutoRunnerWithConfig } = deps;

    function selectedConnectionsFromLegacyProviders(providers, connections = listSnsSourceConnections(config)) {
        const selected = new Set(Array.isArray(providers) ? providers : []);
        return ['naver', 'wordpress']
            .filter((provider) => selected.has(provider))
            .map((provider) => connections.find((connection) => connection.provider === provider && connection.active && connection.isDefault)
                || connections.find((connection) => connection.provider === provider && connection.active))
            .filter(Boolean);
    }

    function sourceProviderProjection(ids, connections = listSnsSourceConnections(config)) {
        const selectedIds = new Set(Array.isArray(ids) ? ids : []);
        return [...new Set(connections.filter((connection) => selectedIds.has(connection.id)).map((connection) => connection.provider))];
    }

    function getSettings() {
        const connections = listSnsSourceConnections(config);
        const sourceConnectionIds = Array.isArray(config.SNS_SOURCE_CONNECTION_IDS)
            ? config.SNS_SOURCE_CONNECTION_IDS
            : selectedConnectionsFromLegacyProviders(config.SNS_SOURCE_BLOGS, connections).map((connection) => connection.id);
        const knownIds = new Set(connections.map((connection) => connection.id));
        const availableConnections = [
            ...connections.map(({ id, provider, label, active, isDefault }) => ({ id, provider, label, active, isDefault })),
            ...sourceConnectionIds.filter((id) => !knownIds.has(id)).map((id) => ({
                id, provider: 'unknown', label: id, active: false, isDefault: false, unavailable: true
            }))
        ];
        return { fields: {
            BUFFER_ORGANIZATION_ID: String(config.BUFFER_ORGANIZATION_ID || '').trim(),
            BUFFER_CHANNELS: Array.isArray(config.BUFFER_CHANNELS) ? config.BUFFER_CHANNELS : [],
            SNS_PUBLISH_ENABLED: config.SNS_PUBLISH_ENABLED === true,
            SNS_SOURCE_BLOGS: sourceProviderProjection(sourceConnectionIds, connections),
            SNS_SOURCE_CONNECTION_IDS: sourceConnectionIds,
            SNS_AVAILABLE_SOURCE_CONNECTIONS: availableConnections
        } };
    }

    async function save(requestBody = {}) {
        const { fields } = normalizeSnsDistributionSettings(requestBody);
        const connections = listSnsSourceConnections(config);
        const knownConnections = new Map(connections.map((connection) => [connection.id, connection]));
        const currentSocial = configRepository.read().document?.automation?.publish?.social || {};
        const legacyProviderSelection = Array.isArray(currentSocial.source_blogs)
            ? currentSocial.source_blogs
            : (Array.isArray(config.SNS_SOURCE_BLOGS) ? config.SNS_SOURCE_BLOGS : []);
        const requestedConnectionIds = fields.SNS_SOURCE_CONNECTION_IDS
            ?? selectedConnectionsFromLegacyProviders(fields.SNS_SOURCE_BLOGS, connections).map((connection) => connection.id);
        const sourceConnectionIds = [...new Set(requestedConnectionIds)];
        const activeSourceIds = new Set(connections.filter((connection) => connection.active).map((connection) => connection.id));
        const activeSelectedIds = sourceConnectionIds.filter((id) => activeSourceIds.has(id));
        const sourceBlogs = sourceProviderProjection(sourceConnectionIds, connections);
        const { path, document } = configRepository.read();
        document.integrations = document.integrations && typeof document.integrations === 'object' ? document.integrations : {};
        document.automation = document.automation && typeof document.automation === 'object' ? document.automation : {};
        const currentBuffer = document.integrations.buffer && typeof document.integrations.buffer === 'object'
            ? document.integrations.buffer : {};
        const apiKey = currentBuffer.api_key || config.BUFFER_API_KEY || '';
        const enabled = fields.SNS_PUBLISH_ENABLED;
        if (enabled && !apiKey) throw createSnsDistributionSettingsError('BUFFER_CONNECTION_REQUIRED', 'Buffer 연결을 먼저 완료해 주세요.');
        if (enabled && !fields.BUFFER_ORGANIZATION_ID) throw createSnsDistributionSettingsError('BUFFER_ORGANIZATION_REQUIRED', 'Buffer 작업 공간을 선택해 주세요.');
        if (enabled && fields.BUFFER_CHANNELS.length === 0) throw createSnsDistributionSettingsError('BUFFER_CHANNEL_REQUIRED', '공유할 SNS 채널을 1개 이상 선택해 주세요.');
        if (enabled && activeSelectedIds.length === 0) throw createSnsDistributionSettingsError('SNS_SOURCE_BLOG_REQUIRED', '활성화된 블로그를 1개 이상 선택해 주세요.');

        document.integrations.buffer = {
            ...currentBuffer,
            organization_id: fields.BUFFER_ORGANIZATION_ID,
            channels: fields.BUFFER_CHANNELS
        };
        document.automation.publish = document.automation.publish && typeof document.automation.publish === 'object'
            ? document.automation.publish : {};
        const updatedSocial = document.automation.publish.social && typeof document.automation.publish.social === 'object'
            ? document.automation.publish.social : {};
        document.automation.publish.social = {
            ...updatedSocial,
            enabled,
            source_blogs: sourceBlogs,
            source_connection_ids: sourceConnectionIds
        };

        const baselineState = updatedSocial.source_baselines && typeof updatedSocial.source_baselines === 'object'
            ? { ...updatedSocial.source_baselines }
            : {};
        document.automation.publish.social.source_baselines = baselineState;
        configRepository.write(path, document);

        Object.assign(config, {
            BUFFER_ORGANIZATION_ID: fields.BUFFER_ORGANIZATION_ID,
            BUFFER_CHANNELS: fields.BUFFER_CHANNELS,
            SNS_PUBLISH_ENABLED: enabled,
            SNS_SOURCE_BLOGS: sourceBlogs,
            SNS_SOURCE_CONNECTION_IDS: sourceConnectionIds,
            SNS_SOURCE_BASELINES: baselineState,
            CONFIG_READY: true,
            CONFIG_SOURCE_TYPE: 'json',
            CONFIG_SOURCE_PATH: path
        });
        await syncAutoRunnerWithConfig?.();
        return { scope: 'sns-distribution', fields: {
            ...fields,
            SNS_SOURCE_BLOGS: sourceBlogs,
            SNS_SOURCE_CONNECTION_IDS: sourceConnectionIds,
            SNS_AVAILABLE_SOURCE_CONNECTIONS: [
                ...connections.map(({ id, provider, label, active, isDefault }) => ({ id, provider, label, active, isDefault })),
                ...sourceConnectionIds.filter((id) => !knownConnections.has(id)).map((id) => ({
                    id,
                    provider: 'unknown',
                    label: id,
                    active: false,
                    isDefault: false,
                    unavailable: true
                }))
            ]
        } };
    }

    return { getSettings, save };
}

module.exports = {
    MAX_DISTRIBUTION_CHANNELS,
    normalizeSnsDistributionSettings,
    createSnsDistributionSettingsApplication
};
