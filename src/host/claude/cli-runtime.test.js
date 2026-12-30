'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { createClaudeCliRuntime } = require('./cli-runtime');

function fixture(options = {}) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-test-'));
    const executable = path.join(root, 'claude');
    fs.writeFileSync(executable, '', { mode: 0o755 });
    const calls = [];
    let connected = !options.signedOut;
    const childProcess = { spawn(_file, args, settings) {
        const child = new EventEmitter();
        child.stdout = new PassThrough();
        child.stderr = new PassThrough();
        child.stdin = new PassThrough();
        const call = { args, cwd: settings.cwd, input: '' };
        calls.push(call);
        child.stdin.on('data', (chunk) => { call.input += chunk; });
        child.kill = () => { queueMicrotask(() => child.emit('close', 1)); return true; };
        if (options.hang && args.includes('--print')) return child;
        queueMicrotask(() => {
            if (args[0] === 'auth' && args[1] === 'status') {
                child.stdout.write(JSON.stringify({ loggedIn: connected }));
                child.emit('close', connected ? 0 : 1);
            } else if (args[0] === 'auth' && args[1] === 'login') {
                connected = !options.loginFails;
                child.emit('close', connected ? 0 : 1);
            } else if (args[0] === 'auth' && args[1] === 'logout') {
                connected = false;
                child.emit('close', 0);
            } else {
                child.stdout.write(options.invalid ? 'invalid' : JSON.stringify({ subtype: 'success', result: '작성 결과' }));
                child.emit('close', 0);
            }
        });
        return child;
    } };
    const query = () => ({
        supportedModels: async () => [
            { value: 'sonnet', displayName: 'Sonnet' }, { value: 'opus', displayName: 'Opus' },
            { value: 'haiku', displayName: 'Haiku' }, { value: 'fable', displayName: 'Fable' }
        ],
        close() {}
    });
    return { runtime: createClaudeCliRuntime({ childProcess, query: options.query || query, env: { CLAUDE_CLI_PATH: executable },
        os: { tmpdir: () => root, homedir: () => root } }), calls, root,
        close: () => fs.rmSync(root, { recursive: true, force: true }) };
}

test('discovers text aliases and runs isolated noninteractive generation', async () => {
    const f = fixture();
    try {
        assert.equal((await f.runtime.getModels()).length, 4);
        assert.deepEqual(await f.runtime.getModels(false, 'image'), []);
        const result = await f.runtime.generate({ kind: 'text', modelId: 'sonnet', messages: [
            { role: 'system', content: 'system instruction' }, { role: 'user', content: 'hello' }
        ] });
        assert.equal(result.content, '작성 결과');
        const call = f.calls.at(-1);
        assert.ok(call.args.includes('--no-session-persistence'));
        assert.equal(call.args[call.args.indexOf('--system-prompt') + 1], 'system instruction');
        assert.equal(call.input, 'USER: hello');
        assert.equal(fs.existsSync(call.cwd), false);
        await f.runtime.logout();
        assert.deepEqual(await f.runtime.getModels(), []);
    } finally { f.close(); }
});

test('rejects unavailable models and malformed output', async () => {
    for (const options of [{ signedOut: true }, { invalid: true }]) {
        const f = fixture(options);
        try {
            await assert.rejects(() => f.runtime.generate({ kind: 'text', modelId: 'sonnet', prompt: 'hello' }));
        } finally { f.close(); }
    }
    const f = fixture();
    try {
        await assert.rejects(() => f.runtime.verifyModel('sonnet', 'image'), { code: 'CLAUDE_MODEL_UNAVAILABLE' });
        await assert.rejects(() => f.runtime.verifyModel('unknown'), { code: 'CLAUDE_MODEL_UNAVAILABLE' });
    } finally { f.close(); }
});

test('cancels generation and removes its workspace', async () => {
    const f = fixture({ hang: true });
    try {
        const controller = new AbortController();
        const task = f.runtime.generate({ kind: 'text', modelId: 'sonnet', prompt: 'hello', signal: controller.signal });
        await new Promise((resolve) => setImmediate(resolve));
        controller.abort();
        await assert.rejects(task, { code: 'AI_GATEWAY_CANCELED' });
        assert.equal(fs.existsSync(f.calls.at(-1).cwd), false);
    } finally { f.close(); }
});


test('account login and logout refresh status and report failed login', async () => {
    for (const loginFails of [false, true]) {
        const f = fixture({ signedOut: true, loginFails });
        try {
            assert.equal((await f.runtime.getStatus()).connected, false);
            assert.equal((await f.runtime.startLogin()).loginPending, true);
            await new Promise((resolve) => setImmediate(resolve));
            const status = await f.runtime.getStatus(true);
            assert.equal(status.connected, !loginFails);
            assert.equal(status.loginFailed, loginFails);
            assert.deepEqual(f.calls.find((call) => call.args[1] === 'login').args, ['auth', 'login', '--claudeai']);
            if (!loginFails) assert.equal((await f.runtime.logout()).connected, false);
        } finally { f.close(); }
    }
});

test('retains the last discovered models when a refresh fails', async () => {
    let fail = false;
    const f = fixture({ query: () => ({
        supportedModels: async () => {
            if (fail) throw Error('unavailable');
            return [{ value: 'fable', displayName: 'Fable' }];
        },
        close() {}
    }) });
    try {
        assert.equal((await f.runtime.getModels())[0].code, 'fable');
        fail = true;
        assert.equal((await f.runtime.getModels(true))[0].code, 'fable');
    } finally { f.close(); }
});
