'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createTelegramPairingService } = require('./pairing-service');

class FakeBot extends EventEmitter {
    static instances = [];
    constructor(token) { super(); this.token = token; this.sent = []; FakeBot.instances.push(this); }
    async startPolling() { this.started = true; }
    async stopPolling(options) { this.started = false; this.stopOptions = options; }
    async sendMessage(chatId, text) { this.sent.push({ chatId, text }); }
}

function setup(config = {}) {
    FakeBot.instances = [];
    const calls = [];
    const TelegramBotService = {
        getStatus: () => ({ running: false }),
        async stop() { calls.push('stop'); },
        init() { calls.push('init'); }
    };
    return {
        calls,
        service: createTelegramPairingService({
            TelegramBot: FakeBot,
            TelegramBotService,
            CONFIG: { NOTIFY_TELEGRAM_INBOUND_ENABLED: false, ...config }
        })
    };
}

test('Telegram pairing accepts only the private-chat deep-link start and verifies its one-time code', async () => {
    const { service } = setup();
    const started = await service.start({ botToken: 'token', username: 'example_bot' });
    assert.match(started.deepLink, /^https:\/\/t\.me\/example_bot\?start=bg_/);
    const bot = FakeBot.instances[0];
    const payload = new URL(started.deepLink).searchParams.get('start');
    await bot.listeners('message')[0]({ chat: { id: 123, type: 'group' }, text: `/start ${payload}` });
    assert.equal(bot.sent.length, 0);
    await bot.listeners('message')[0]({ chat: { id: 456, type: 'private' }, text: '/start wrong' });
    assert.equal(bot.sent.length, 0);
    await bot.listeners('message')[0]({ chat: { id: 456, type: 'private' }, text: `/start ${payload}` });
    assert.equal(bot.sent.length, 1);
    const code = bot.sent[0].text.match(/<code>([A-Z2-9]+)<\/code>/)[1];
    await assert.rejects(
        service.complete({ sessionId: started.sessionId, code: 'BADCODE1' }),
        (error) => error.code === 'TELEGRAM_PAIRING_CODE_INVALID'
    );
    const result = await service.complete({ sessionId: started.sessionId, code: code.toLowerCase() });
    assert.deepEqual(result, { botToken: 'token', chatId: '456' });
    assert.equal(bot.started, false);
});

test('pairing rejects a wrong code and cancel resumes configured inbound polling', async () => {
    const { service, calls } = setup({
        NOTIFY_TELEGRAM_INBOUND_ENABLED: true,
        NOTIFY_TELEGRAM_BOT_TOKEN: 'saved-token',
        NOTIFY_TELEGRAM_CHAT_ID: 'saved-chat'
    });
    const started = await service.start({ botToken: 'new-token', username: 'example_bot' });
    await assert.rejects(
        service.complete({ sessionId: started.sessionId, code: 'BADCODE1' }),
        (error) => error.code === 'TELEGRAM_PAIRING_NOT_STARTED'
    );
    await service.cancel();
    assert.deepEqual(calls, ['init']);
    assert.deepEqual(FakeBot.instances[0].stopOptions, { cancel: true, reason: 'Telegram pairing cancelled' });
});

test('transient polling errors leave the pairing session available for a later message', async () => {
    const { service } = setup();
    const started = await service.start({ botToken: 'token', username: 'example_bot' });
    const bot = FakeBot.instances[0];
    bot.emit('polling_error', new Error('temporary'), { recoverable: true });
    const payload = new URL(started.deepLink).searchParams.get('start');
    await bot.listeners('message')[0]({ chat: { id: 456, type: 'private' }, text: `/start ${payload}` });
    const code = bot.sent[0].text.match(/<code>([A-Z2-9]+)<\/code>/)[1];
    assert.equal((await service.complete({ sessionId: started.sessionId, code })).chatId, '456');
});

test('a stopped receiver reports a useful error for its session', async () => {
    const { service } = setup();
    const started = await service.start({ botToken: 'token', username: 'example_bot' });
    FakeBot.instances[0].emit('polling_error', new Error('fatal'), { recoverable: false });
    await assert.rejects(service.complete({ sessionId: started.sessionId, code: 'ABCDEFGH' }),
        error => error.code === 'TELEGRAM_PAIRING_RECEIVER_STOPPED');
});

test('SDK polling recovers from a transient failure and delivers the pairing code', async () => {
    const { TelegramClient } = require('./telegram-client');
    let payload, sent, polls = 0, resolveSent;
    const delivered = new Promise(resolve => { resolveSent = resolve; });
    class OfflineClient extends TelegramClient {
        constructor(token, options) {
            super(token, { ...options, polling: { ...options.polling, interval: 5 } }, {
                transport: { maxRetries: 0, fetch: async (url, init) => {
                    const method = String(url).split('/').at(-1);
                    let result;
                    if (method === 'getMe') result = { id: 1, is_bot: true, first_name: 'Test', username: 'test_bot' };
                    else if (method === 'getUpdates') {
                        polls++;
                        if (polls === 1) return new Response(JSON.stringify({ ok: false, error_code: 500, description: 'Temporary' }), { status: 500 });
                        if (polls === 2) return new Response(JSON.stringify({ ok: true, result: [
                            { update_id: 1, message: { message_id: 2, chat: { id: 7, type: 'private' }, text: '/start ' + payload } }
                        ] }), { status: 200 });
                        if (!init.signal.aborted) await new Promise(resolve => init.signal.addEventListener('abort', resolve, { once: true }));
                        return new Response(JSON.stringify({ ok: true, result: [] }), { status: 200 });
                    } else if (method === 'sendMessage') {
                        sent = Object.fromEntries(init.body.entries()).text;
                        resolveSent();
                        result = { message_id: 3 };
                    }
                    return new Response(JSON.stringify({ ok: true, result }), { status: 200 });
                } }
            });
        }
    }
    const service = createTelegramPairingService({ TelegramBot: OfflineClient, TelegramBotService: { getStatus: () => ({ running: false }) } });
    const started = await service.start({ botToken: '123:test', username: 'test_bot' });
    payload = new URL(started.deepLink).searchParams.get('start');
    try {
        await Promise.race([delivered, new Promise((_, reject) => {
            const timer = setTimeout(() => reject(Error('delivery timed out')), 2000);
            timer.unref();
        })]);
        const code = sent.match(/<code>([A-Z2-9]+)<\/code>/)[1];
        assert.equal((await service.complete({ sessionId: started.sessionId, code })).chatId, '7');
        assert.ok(polls >= 2);
    } finally {
        await service.cancel();
    }
});
