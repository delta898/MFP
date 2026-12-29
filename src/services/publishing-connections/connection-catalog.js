'use strict';

const PROVIDERS = Object.freeze({ naver: 'naver_blog', wordpress: 'wordpress_site' });

function normalizeConnectionId(value) {
    return String(value || '').trim().toLowerCase();
}

function normalizeConnectionRecord(record = {}, provider = 'naver') {
    const id = normalizeConnectionId(record.id);
    const providerKey = String(provider || '').trim().toLowerCase();
    if (!id || !/^[a-z0-9][a-z0-9_-]{2,79}$/.test(id)) return null;
    if (!Object.hasOwn(PROVIDERS, providerKey)) return null;
    const normalized = {
        id,
        provider: providerKey,
        label: String(record.label || '').trim().slice(0, 100),
        active: record.active !== false,
        isDefault: record.isDefault === true,
        legacy: record.legacy === true,
        createdAt: String(record.createdAt || '').trim()
    };
    if (providerKey === 'naver') {
        normalized.userId = String(record.userId || '').trim().slice(0, 100);
        normalized.blogId = String(record.blogId || record.userId || '').trim().slice(0, 100);
        if (!normalized.userId || !normalized.blogId) return null;
    } else if (providerKey === 'wordpress') {
        normalized.siteUrl = String(record.siteUrl || '').trim().slice(0, 500);
        normalized.userId = String(record.userId || '').trim().slice(0, 100);
        if (!normalized.siteUrl || !normalized.userId) return null;
    }
    return normalized;
}

function createLegacyWordPressConnection(siteUrl, userId) {
    const normalizedSiteUrl = String(siteUrl || '').trim();
    const normalizedUserId = String(userId || '').trim();
    if (!normalizedSiteUrl || !normalizedUserId) return null;
    return {
        id: 'wordpress-legacy', provider: 'wordpress', siteUrl: normalizedSiteUrl, userId: normalizedUserId,
        label: normalizedSiteUrl, active: true, isDefault: true, legacy: true, createdAt: ''
    };
}

function createLegacyNaverConnection(userId) {
    const normalizedUserId = String(userId || '').trim();
    if (!normalizedUserId) return null;
    const suffix = normalizedUserId.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
    const id = `naver-legacy-${suffix || 'account'}`;
    return {
        id,
        provider: 'naver',
        userId: normalizedUserId,
        blogId: normalizedUserId,
        label: normalizedUserId,
        active: true,
        isDefault: true,
        legacy: true,
        createdAt: ''
    };
}

function normalizeConnectionCatalog(raw = {}, provider = 'naver') {
    const items = Array.isArray(raw.connections) ? raw.connections : [];
    const seen = new Set();
    const connections = [];
    for (const item of items) {
        const normalized = normalizeConnectionRecord(item, provider);
        if (!normalized || seen.has(normalized.id)) continue;
        seen.add(normalized.id);
        connections.push(normalized);
    }
    let defaultId = normalizeConnectionId(raw.defaultConnectionId);
    if (!connections.some((connection) => connection.id === defaultId && connection.active)) {
        defaultId = connections.find((connection) => connection.active && connection.isDefault)?.id
            || connections.find((connection) => connection.active)?.id
            || '';
    }
    return {
        connections: connections.map((connection) => ({
            ...connection,
            isDefault: connection.id === defaultId
        })),
        defaultConnectionId: defaultId
    };
}

function resolveConnection(catalog, requestedId = '') {
    const normalized = normalizeConnectionCatalog(catalog);
    const id = normalizeConnectionId(requestedId) || normalized.defaultConnectionId;
    const connection = normalized.connections.find((item) => item.id === id);
    if (!connection) {
        const error = new Error(requestedId ? '선택한 네이버 연결을 찾을 수 없습니다.' : '네이버 연결을 먼저 추가해 주세요.');
        error.code = requestedId ? 'PUBLISH_CONNECTION_NOT_FOUND' : 'PUBLISH_CONNECTION_REQUIRED';
        throw error;
    }
    if (!connection.active) {
        const error = new Error('선택한 네이버 연결은 현재 일시 중지되어 있습니다. 활성 연결을 선택해 주세요.');
        error.code = 'PUBLISH_CONNECTION_PAUSED';
        throw error;
    }
    return connection;
}

function validateConnectionId(value) {
    const id = normalizeConnectionId(value);
    if (id && !/^[a-z0-9][a-z0-9_-]{2,79}$/.test(id)) {
        const error = new Error('발행 연결 ID가 올바르지 않습니다.');
        error.code = 'INVALID_PUBLISH_CONNECTION_ID';
        throw error;
    }
    return id;
}

module.exports = { validateConnectionId, PROVIDERS, normalizeConnectionId, normalizeConnectionRecord, normalizeConnectionCatalog, resolveConnection, createLegacyNaverConnection, createLegacyWordPressConnection };
