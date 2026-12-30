'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { TelegramClient } = require('./telegram-client');

test('Telegram client translates SDK updates and API parameters', async () => {
    const requests = [];
    const fetch = async (url, options) => {
        const method = String(url).split('/').at(-1);
        requests.push({ method, body: options.body ? Object.fromEntries(options.body.entries()) : {} });
        const result = method === 'getMe'
            ? { id: 123, is_bot: true, first_name: 'Test', username: 'test_bot' }
            : { message_id: 4 };
        return new Response(JSON.stringify({ ok: true, result }), {
            status: 200, headers: { 'content-type': 'application/json' }
        });
    };
    const client = new TelegramClient('123:test', {}, { transport: { fetch, maxRetries: 0 } });
    const messages = [];
    client.on('message', message => messages.push(message));
    await client.sdk.handleUpdate({ update_id: 1, message: { message_id: 2, chat: { id: 7, type: 'private' }, text: 'hello' } });
    assert.equal(messages[0].text, 'hello');
    await client.sendMessage(7, 'reply', { parse_mode: 'HTML' });
    assert.deepEqual(requests.at(-1), {
        method: 'sendMessage', body: { parse_mode: 'HTML', chat_id: '7', text: 'reply' }
    });
    await client.stopPolling();
});

test('Telegram SDK errors retain actionable status and retry information', () => {
    const { TelegramApiError } = require('node-telegram-bot-api');
    const { describeTelegramError } = require('./network-policy');
    const error = new TelegramApiError(429, 'Too Many Requests', { retry_after: 12 });
    const details = describeTelegramError(error);
    assert.equal(details.category, 'rate_limited');
    assert.equal(details.httpStatus, 429);
    assert.match(details.userMessage, /12초/);
});

test('Telegram retries network failures with the IPv4 dispatcher', async () => {
    const originalFetch = global.fetch;
    const calls = [];
    global.fetch = async (_url, options) => {
        calls.push(options);
        if (calls.length === 1) throw Object.assign(new Error('connect timeout'), { code: 'ETIMEDOUT' });
        return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), { status: 200 });
    };
    try {
        const client = new TelegramClient('123:test');
        await client.sendMessage(7, 'test');
        assert.equal(calls.length, 2);
        assert.equal(calls[0].dispatcher, undefined);
        assert.ok(calls[1].dispatcher instanceof require('undici').Agent);
    } finally {
        global.fetch = originalFetch;
    }
});
