const crypto = require('crypto');
const { normalizeCapability } = require('./capabilities');

function normalizeSessionId(value) {
    return String(value || '').trim().slice(0, 160);
}

function createSmartUsageService({ License } = {}) {
    if (!License
        || typeof License.reserveSmartUsage !== 'function'
        || typeof License.commitSmartUsage !== 'function'
        || typeof License.releaseSmartUsage !== 'function') {
        throw new Error('smart usage License methods are required');
    }

    const running = new Map();
    const completed = new Map();
    const scope = () => License.getSmartUsageScope?.() || '';

    async function run(capabilityInput, input = {}, action) {
        const capability = normalizeCapability(capabilityInput);
        if (!capability) throw new Error('지원하지 않는 스마트 기능입니다.');
        if (typeof action !== 'function') throw new Error('smart usage action is required');

        const sessionId = normalizeSessionId(input.sessionId) || crypto.randomUUID();
        const operationId = String(input.operationId || crypto.randomUUID()).trim();
        const key = JSON.stringify([scope(), capability, operationId]);
        const previous = running.get(key) || completed.get(key);
        if (previous) {
            if (input.sessionId && previous.sessionId !== sessionId) throw duplicateOperation();
            return previous.promise;
        }
        const entry = { sessionId };
        entry.promise = Promise.resolve().then(() => execute(capability, input, action, sessionId, operationId));
        running.set(key, entry);
        try {
            const response = await entry.promise;
            completed.set(key, entry);
            if (completed.size > 64) completed.delete(completed.keys().next().value);
            setTimeout(() => {
                if (completed.get(key) === entry) completed.delete(key);
            }, 300000).unref?.();
            return response;
        } finally {
            running.delete(key);
        }
    }

    function duplicateOperation() {
        return Object.assign(new Error('이미 처리했거나 실행 중인 요청입니다.'), {
            status: 409, code: 'SMART_USAGE_DUPLICATE', apiCode: 'SMART_USAGE_DUPLICATE'
        });
    }

    async function commit(request, owner, attempt = 0) {
        if (scope() !== owner) return null;
        let response;
        try { response = await License.commitSmartUsage(request); }
        catch (_) { response = null; }
        if (response?.success) return response;
        const delay = [1000, 5000, 15000, 30000, 60000, 120000][attempt];
        if (delay) {
            setTimeout(() => { void commit(request, owner, attempt + 1); }, delay).unref?.();
        }
        return null;
    }

    async function execute(capability, input, action, sessionId, operationId) {
        const metadata = input.metadata && typeof input.metadata === 'object' ? input.metadata : {};
        const reservation = await License.reserveSmartUsage({
            capability,
            sessionId,
            operationId,
            metadata
        });
        if (!reservation?.success) {
            const error = new Error(reservation?.message || '이번 달 사용 가능 횟수를 모두 사용했습니다.');
            error.code = reservation?.code || 'SMART_USAGE_RESERVE_FAILED';
            error.apiCode = error.code;
            error.status = ['SMART_USAGE_EXHAUSTED', 'SMART_SESSION_REQUEST_LIMIT'].includes(error.code) ? 429 : 503;
            error.usage = reservation?.usage || null;
            throw error;
        }

        if (reservation.idempotent) throw duplicateOperation();
        const owner = scope();
        const request = {
            capability,
            sessionId: reservation.sessionId || sessionId,
            operationId: reservation.operationId || operationId,
            metadata
        };
        let result;
        try {
            result = await action({ sessionId: request.sessionId, operationId: request.operationId, usage: reservation.usage || null });
        } catch (error) {
            if (scope() === owner) {
                await License.releaseSmartUsage({
                    ...request, metadata: { ...metadata, failure: String(error?.message || 'unknown').slice(0, 240) }
                }).catch(() => {});
            }
            throw error;
        }

        const committed = await commit(request, owner);
        let usage = committed?.usage || reservation.usage || null;
        if (committed && typeof License.getSmartUsageStatus === 'function') {
            const status = await License.getSmartUsageStatus().catch(() => null);
            const current = status?.success === true && Array.isArray(status.items)
                ? status.items.find((item) => String(item?.capability || '') === capability)
                : null;
            if (current) usage = { ...(usage || {}), ...current, capability };
        }
        return { result, sessionId: request.sessionId, usage, ...(!committed ? { commitPending: true } : {}) };
    }

    return { run };
}

module.exports = {
    createSmartUsageService,
    normalizeSessionId
};
