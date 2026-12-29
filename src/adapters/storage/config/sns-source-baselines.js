'use strict';

const crypto = require('node:crypto');

function normalizeBaselineRecord(value) {
    if (!value || typeof value !== 'object' || value.initialized !== true) return null;
    return {
        initialized: true,
        fingerprints: [...new Set((Array.isArray(value.fingerprints) ? value.fingerprints : [])
            .map((item) => String(item || '').trim()).filter(Boolean))],
        initializedAt: String(value.initializedAt || '').trim(),
        legacy: value.legacy === true
    };
}

function createSnsSourceBaselinesRepository(deps = {}) {
    const fs = deps.fs || require('node:fs');
    const resolveConfigPath = deps.resolveConfigPath;
    const now = typeof deps.now === 'function' ? deps.now : () => new Date().toISOString();
    if (typeof resolveConfigPath !== 'function') throw new TypeError('SNS source baselines require a config path resolver.');

    function readDocument() {
        const filePath = resolveConfigPath();
        let document = {};
        if (fs.existsSync(filePath)) {
            try { document = JSON.parse(fs.readFileSync(filePath, 'utf8')); }
            catch (_error) {
                const error = new Error('설정 파일을 읽을 수 없어 블로그 기준선을 저장하지 못했습니다.');
                error.code = 'SNS_SOURCE_BASELINE_CONFIG_INVALID';
                throw error;
            }
        }
        return { filePath, document: document && typeof document === 'object' && !Array.isArray(document) ? document : {} };
    }

    function get(connectionId) {
        const id = String(connectionId || '').trim();
        if (!id) return null;
        const { document } = readDocument();
        return normalizeBaselineRecord(document.automation?.publish?.social?.source_baselines?.[id]);
    }

    function markInitialized(connectionId, fingerprints = []) {
        const id = String(connectionId || '').trim();
        if (!id) throw new TypeError('SNS source baseline requires a connection ID.');
        const { filePath, document } = readDocument();
        document.automation = document.automation && typeof document.automation === 'object' ? document.automation : {};
        document.automation.publish = document.automation.publish && typeof document.automation.publish === 'object'
            ? document.automation.publish
            : {};
        document.automation.publish.social = document.automation.publish.social && typeof document.automation.publish.social === 'object'
            ? document.automation.publish.social
            : {};
        const social = document.automation.publish.social;
        social.source_baselines = social.source_baselines && typeof social.source_baselines === 'object'
            && !Array.isArray(social.source_baselines)
            ? social.source_baselines
            : {};
        const existing = normalizeBaselineRecord(social.source_baselines[id]);
        if (existing) return existing;

        const record = {
            initialized: true,
            fingerprints: [...new Set((Array.isArray(fingerprints) ? fingerprints : [])
                .map((item) => String(item || '').trim()).filter(Boolean))],
            initializedAt: now()
        };
        social.source_baselines[id] = record;
        const temporaryPath = `${filePath}.${process.pid}.${crypto.randomUUID()}.tmp`;
        fs.mkdirSync(require('node:path').dirname(filePath), { recursive: true });
        try {
            fs.writeFileSync(temporaryPath, `${JSON.stringify(document, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
            fs.renameSync(temporaryPath, filePath);
        } catch (error) {
            try { fs.rmSync(temporaryPath, { force: true }); } catch (_cleanupError) { }
            throw error;
        }
        return record;
    }

    return { get, markInitialized };
}

module.exports = { normalizeBaselineRecord, createSnsSourceBaselinesRepository };
