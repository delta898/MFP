'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { createAntigravityCliRuntime, parseAntigravityModels } = require('./cli-runtime');

function fixture(options = {}) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-test-'));
    const executable = path.join(root, 'agy');
    fs.writeFileSync(executable, '', { mode: 0o755 });
    const calls = [];
    let signedIn = !options.signedOut;
    const childProcess = {
        spawn(file, args, spawnOptions) {
            calls.push({ file, args, cwd: spawnOptions.cwd });
            const child = new EventEmitter();
            child.stdout = new PassThrough();
            child.stderr = new PassThrough();
            child.kill = () => { queueMicrotask(() => child.emit('close', 1)); return true; };
            if (options.hang && args.includes('-p')) return child;
            queueMicrotask(() => {
                if (args[0] === 'login') {
                    if (args.includes('--status')) child.emit('close', signedIn ? 0 : 1);
                    else { signedIn = true; child.emit('close', 0); }
                } else if (args[0] === 'logout') {
                    signedIn = false;
                    child.emit('close', 0);
                } else if (args[0] === 'models') {
                    child.stdout.write('gemini-helium-high\tGemini Helium (High)\n');
                    child.emit('close', 0);
                } else {
                    const task = args[args.indexOf('-p') + 1];
                    if (options.imageLog && args.includes('--log-file')) {
                        fs.writeFileSync(args[args.indexOf('--log-file') + 1], options.imageLog);
                    }
                    if (task.includes('image-generator')) {
                        const file = path.join(spawnOptions.cwd, 'result.png');
                        if (options.symlink) fs.symlinkSync(executable, file);
                        else if (!options.noImage) fs.writeFileSync(file, Buffer.from([137,80,78,71,13,10,26,10,1]));
                    }
                    child.stdout.write(JSON.stringify({ status: 'SUCCESS', response: '작성 결과' }));
                    child.emit('close', 0);
                }
            });
            return child;
        }
    };
    const runtime = createAntigravityCliRuntime({ childProcess, env: { ANTIGRAVITY_CLI_PATH: executable }, os: { tmpdir: () => root, homedir: () => root } });
    return { runtime, calls, root, close: () => fs.rmSync(root, { recursive: true, force: true }) };
}

test('parses only model rows from the official CLI catalog', () => {
    assert.deepEqual(parseAntigravityModels('Fetching available models...\ngemini-helium-high\tGemini Helium (High)\n'), [{
        provider: 'google-antigravity', code: 'gemini-helium-high', name: 'Gemini Helium (High)', transport: 'antigravity_cli'
    }]);
});

test('runs text and image tasks through the official CLI and cleans temporary files', async () => {
    const f = fixture();
    try {
        assert.equal((await f.runtime.getStatus()).connected, true);
        assert.equal((await f.runtime.getModels())[0].code, 'gemini-helium-high');
        const text = await f.runtime.generate({ kind: 'text', modelId: 'gemini-helium-high', messages: [{ role: 'user', content: '안녕' }] });
        assert.equal(text.content, '작성 결과');
        const image = await f.runtime.generate({ kind: 'image', modelId: 'image-generator', prompt: '풍경', options: { aspectRatio: '3:4' } });
        assert.equal(image.images[0].mimeType, 'image/png');
        const tasks = f.calls.filter((call) => call.args.includes('-p'));
        assert.ok(tasks[0].args.includes('--model'));
        assert.ok(tasks[1].args.at(-1).includes('3:4'));
        assert.ok(tasks.every((call) => !fs.existsSync(call.cwd)));
    } finally { f.close(); }
});

test('rejects disconnected models and unsafe or missing image files', async () => {
    for (const options of [{ signedOut: true }, { symlink: true }, { noImage: true }]) {
        const f = fixture(options);
        try {
            await assert.rejects(() => f.runtime.generate({ kind: 'image', modelId: 'image-generator', prompt: 'test' }));
        } finally { f.close(); }
    }
});

test('reports image quota and capacity failures from the task log when no file is produced', async () => {
    for (const [message, code] of [
        ['error generating image: HTTP 429 RESOURCE_EXHAUSTED', 'ANTIGRAVITY_IMAGE_QUOTA_EXHAUSTED'],
        ['error generating image: HTTP 503 UNAVAILABLE', 'ANTIGRAVITY_IMAGE_UNAVAILABLE']
    ]) {
        const f = fixture({ noImage: true, imageLog: `generate_image.go:173] ${message}` });
        try {
            await assert.rejects(() => f.runtime.generate({ kind: 'image', modelId: 'image-generator', prompt: 'test' }), { code });
            assert.ok(!fs.existsSync(f.calls.at(-1).cwd));
        } finally { f.close(); }
    }
});

test('login and logout refresh the shared CLI account state and model cache', async () => {
    const f = fixture({ signedOut: true });
    try {
        assert.equal((await f.runtime.getStatus()).connected, false);
        assert.equal((await f.runtime.startLogin()).loginPending, true);
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal((await f.runtime.getStatus(true)).connected, true);
        assert.equal((await f.runtime.getModels()).length, 1);
        assert.equal((await f.runtime.logout()).connected, false);
        assert.deepEqual(f.runtime.getCachedModels(), []);
        assert.ok(f.calls.some((call) => call.args[0] === 'logout'));
    } finally { f.close(); }
});

test('cancels a running CLI task without retaining its workspace', async () => {
    const f = fixture({ hang: true });
    try {
        const controller = new AbortController();
        const task = f.runtime.generate({ kind: 'text', modelId: 'gemini-helium-high', prompt: 'test', signal: controller.signal });
        while (!f.calls.some((call) => call.args.includes('-p'))) await new Promise((resolve) => setImmediate(resolve));
        controller.abort();
        await assert.rejects(task, { code: 'AI_GATEWAY_CANCELED' });
        assert.ok(!fs.existsSync(f.calls.at(-1).cwd));
    } finally { f.close(); }
});

test('cancels CLI tool descendants on POSIX', { skip: process.platform === 'win32', timeout: 10000 }, async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-process-test-'));
    const executable = path.join(root, 'agy');
    const heartbeat = path.join(root, 'heartbeat');
    const childScript = "process.on('SIGTERM', () => {}); const fs = require('node:fs'); setInterval(() => fs.appendFileSync(process.env.TEST_HEARTBEAT, 'x'), 50);";
    fs.writeFileSync(executable, `#!${process.execPath}
if (process.argv[2] === 'login') process.exit(0);
require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(childScript)}], { stdio: 'inherit' });
setInterval(() => {}, 1000);
`, { mode: 0o755 });
    const runtime = createAntigravityCliRuntime({ env: { ...process.env, ANTIGRAVITY_CLI_PATH: executable, TEST_HEARTBEAT: heartbeat } });
    const controller = new AbortController();
    let task;
    try {
        task = runtime.generate({ kind: 'image', modelId: 'image-generator', prompt: 'test', signal: controller.signal });
        const deadline = Date.now() + 5000;
        while (!fs.existsSync(heartbeat) && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 25));
        assert.ok(fs.existsSync(heartbeat), 'tool subprocess started');
        controller.abort();
        await assert.rejects(task, { code: 'AI_GATEWAY_CANCELED' });
        const size = fs.statSync(heartbeat).size;
        await new Promise((resolve) => setTimeout(resolve, 200));
        assert.equal(fs.statSync(heartbeat).size, size, 'tool subprocess stopped');
    } finally {
        controller.abort();
        if (task) await task.catch(() => {});
        fs.rmSync(root, { recursive: true, force: true });
    }
});
