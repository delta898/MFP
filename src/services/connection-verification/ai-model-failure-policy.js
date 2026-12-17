'use strict';

function shouldInvalidateAiModelVerification(error = {}) {
    const code = String(error.code || '').trim().toUpperCase();
    const status = Number(error.status || error.remoteStatus || error.response?.status || 0);
    const providerCode = String(error.providerCode || '').trim().toUpperCase();
    const providerMessage = String(error.providerMessage || '').toLowerCase();
    const message = String(error.message || '').toLowerCase();
    const detail = `${providerMessage} ${message}`;

    if (code === 'CODEX_LOGIN_REQUIRED' || code === 'AI_GATEWAY_AUTHENTICATION_FAILED') {
        if (status === 403 && /policy|safety|content.filter|moderation/.test(detail)) return false;
        return true;
    }
    if (status === 401 || status === 403 || providerCode === '401' || providerCode === '403') {
        if ((status === 403 || providerCode === '403') && /policy|safety|content.filter|moderation/.test(detail)) return false;
        return true;
    }
    if (status === 402 || providerCode === '402') return true;
    if (providerCode === 'INSUFFICIENT_QUOTA' || providerCode === 'BILLING_HARD_LIMIT_REACHED') return true;
    return /insufficient.{0,40}(?:credit|balance|funds)|(?:credit|balance|funds).{0,40}(?:insufficient|exhausted|depleted|not enough|too low)|out of credits|not enough credits|no remaining credits|billing hard limit|payment required|exceeded current quota.{0,80}(?:plan|billing|credit)/.test(detail);
}

module.exports = { shouldInvalidateAiModelVerification };
