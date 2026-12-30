'use strict';

const fsDefault = require('node:fs');
const pathDefault = require('node:path');
const osDefault = require('node:os');
const childProcessDefault = require('node:child_process');
const { createCliVersionStatus } = require('../cli-version-status');

const ANTIGRAVITY_PROVIDER = 'google-antigravity';
const ANTIGRAVITY_IMAGE_AGENT = 'image-generator';
const MAX_OUTPUT_BYTES = 1024 * 1024;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MODEL_CACHE_MS = 5 * 60 * 1000;

function imageFailureFromLog(fs, file) {
    let descriptor;
    try {
        descriptor = fs.openSync(file, 'r');
        const size = fs.fstatSync(descriptor).size;
        const buffer = Buffer.alloc(Math.min(size, MAX_OUTPUT_BYTES));
        fs.readSync(descriptor, buffer, 0, buffer.length, Math.max(0, size - buffer.length));
        // Only interpret image-generation errors. Never expose raw CLI logs.
        const lines = buffer.toString('utf8').split(/\r?\n/).filter((line) => line.includes('generate_image.go') && line.includes('error generating image'));
        const last = lines.at(-1) || '';
        if (/\b429\b|RESOURCE_EXHAUSTED/.test(last)) return Object.assign(
            new Error('Antigravity 이미지 생성 할당량을 소진했습니다. CLI 계정의 할당량을 확인해 주세요.'),
            { code: 'ANTIGRAVITY_IMAGE_QUOTA_EXHAUSTED', status: 429 });
        if (/\b503\b|UNAVAILABLE/.test(last)) return Object.assign(
            new Error('Antigravity 이미지 모델의 처리 용량이 부족합니다. 잠시 후 다시 시도해 주세요.'),
            { code: 'ANTIGRAVITY_IMAGE_UNAVAILABLE', status: 503 });
    } catch (_) {
        // CLI versions may omit the log file.
    } finally {
        if (descriptor !== undefined) try { fs.closeSync(descriptor); } catch (_) { }
    }
    return null;
}

function parseAntigravityModels(output) {
    return String(output || '').split(/\r?\n/).flatMap((line) => {
        const match = line.trim().match(/^([a-z0-9][a-z0-9._-]*)\t+(.+)$/i);
        return match ? [{ provider: ANTIGRAVITY_PROVIDER, code: match[1], name: match[2].trim(), transport: 'antigravity_cli' }] : [];
    });
}

function createAntigravityCliRuntime(options = {}) {
    const fs = options.fs || fsDefault;
    const path = options.path || pathDefault;
    const os = options.os || osDefault;
    const childProcess = options.childProcess || childProcessDefault;
    const env = options.env || process.env;
    const platform = options.platform || process.platform;
    let cache = { at: 0, models: [] };
    let connected = false;
    let statusCache = null;
    let statusPending = null;
    let loginChild = null;
    const imageModel = Object.freeze({ provider: ANTIGRAVITY_PROVIDER, code: ANTIGRAVITY_IMAGE_AGENT, name: 'Antigravity 이미지 생성 에이전트', transport: 'antigravity_cli' });
    const fail = (code, message) => Object.assign(new Error(message), { code });
    const canceled = () => fail('AI_GATEWAY_CANCELED', 'Antigravity 작업이 취소되었습니다.');

    function findExecutable() {
        const home = env.HOME || env.USERPROFILE || os.homedir();
        const explicit = env.ANTIGRAVITY_CLI_PATH ? [env.ANTIGRAVITY_CLI_PATH] : [];
        const dirs = [...String(env.PATH || '').split(path.delimiter), path.join(home, '.local', 'bin'),
            '/opt/homebrew/bin', '/usr/local/bin'];
        const candidates = [...explicit, ...dirs.filter(Boolean).map((dir) => path.join(dir, platform === 'win32' ? 'agy.exe' : 'agy'))];
        for (const candidate of candidates) {
            try {
                const stat = fs.statSync(candidate);
                if (stat.isFile() && (platform === 'win32' || (stat.mode & 0o111))) return path.resolve(candidate);
            } catch (_) { }
        }
        return '';
    }

    function run(args, { cwd, signal, timeoutMs = 15000 } = {}) {
        if (signal?.aborted) return Promise.reject(canceled());
        const executable = findExecutable();
        if (!executable) return Promise.reject(fail('ANTIGRAVITY_CLI_NOT_FOUND', 'Antigravity CLI를 찾을 수 없습니다.'));
        return new Promise((resolve, reject) => {
            // CLI tasks can launch tool subprocesses. Isolate them so cancellation
            // also reaches those subprocesses on POSIX.
            const isolate = Boolean(cwd) && platform !== 'win32';
            const child = childProcess.spawn(executable, args, {
                cwd: cwd || os.tmpdir(), env: { ...env, NO_COLOR: '1' }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
                ...(isolate ? { detached: true } : {})
            });
            let output = Buffer.alloc(0);
            let settled = false;
            let stopError;
            let forceTimer;
            const finish = (error, result) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                clearTimeout(forceTimer);
                signal?.removeEventListener('abort', abort);
                if (error) reject(error);
                else resolve(result);
            };
            const terminate = (signalName) => {
                if (isolate && Number.isInteger(child.pid) && child.pid > 0) {
                    try { process.kill(-child.pid, signalName); return; } catch (_) { }
                }
                try { child.kill(signalName); } catch (_) { }
            };
            const stop = (error) => {
                if (settled || stopError) return;
                stopError = error;
                terminate('SIGTERM');
                forceTimer = setTimeout(() => {
                    terminate('SIGKILL');
                    finish(error);
                }, 3000);
                forceTimer.unref?.();
            };
            const abort = () => stop(canceled());
            const timer = setTimeout(() => stop(fail('ANTIGRAVITY_TIMEOUT', 'Antigravity 작업 시간이 초과되었습니다.')), timeoutMs);
            child.stdout?.on('data', (chunk) => {
                if (output.length + chunk.length > MAX_OUTPUT_BYTES) {
                    stop(fail('ANTIGRAVITY_OUTPUT_INVALID', 'Antigravity 출력이 너무 큽니다.'));
                    return;
                }
                output = Buffer.concat([output, chunk]);
            });
            // Drain stderr without exposing credentials or unbounded diagnostic output.
            child.stderr?.on('data', () => {});
            child.on('error', () => finish(stopError || fail('ANTIGRAVITY_CLI_FAILED', 'Antigravity CLI를 실행하지 못했습니다.')));
            child.on('close', (code) => {
                if (stopError && isolate && Number.isInteger(child.pid) && child.pid > 0) terminate('SIGKILL');
                finish(stopError, { code, stdout: output.toString('utf8') });
            });
            signal?.addEventListener('abort', abort, { once: true });
            if (signal?.aborted) abort();
        });
    }

    const getVersionStatus = createCliVersionStatus({
        findExecutable, run, fetchImpl: options.fetch,
        latestUrl: 'https://antigravity.google/docs/changelog/?tab=cli',
        parseLatest: async (response) => (await response.text()).match(/Antigravity CLI (\d+\.\d+\.\d+)/)?.[1] || '',
        installGuideUrl: 'https://antigravity.google/docs/cli/reference/',
        upgradeCommand: () => 'agy update'
    });

    async function getStatus(force = false) {
        if (!force && statusCache && Date.now() - statusCache.at < 15000) return statusCache.value;
        if (statusPending) return statusPending;
        statusPending = (async () => {
            connected = false;
            const installed = Boolean(findExecutable());
            if (installed) {
                try { connected = (await run(['login', '--status'])).code === 0; } catch (_) { }
            }
            const value = { installed, connected, loginPending: Boolean(loginChild) };
            statusCache = { at: Date.now(), value };
            return value;
        })();
        try { return await statusPending; } finally { statusPending = null; }
    }

    async function startLogin() {
        const executable = findExecutable();
        if (!executable) throw fail('ANTIGRAVITY_CLI_NOT_FOUND', 'Antigravity CLI를 찾을 수 없습니다.');
        if (loginChild) return getStatus(true);
        const child = childProcess.spawn(executable, ['login'], {
            cwd: os.tmpdir(), env: { ...env }, stdio: 'ignore', windowsHide: true
        });
        loginChild = child;
        statusCache = null;
        const finish = () => {
            if (loginChild === child) loginChild = null;
            statusCache = null;
        };
        child.on('error', finish);
        child.on('close', finish);
        return { installed: true, connected: false, loginPending: true };
    }

    async function logout() {
        if (loginChild) throw fail('ANTIGRAVITY_LOGIN_PENDING', '로그인이 진행 중입니다.');
        const result = await run(['logout']);
        if (result.code !== 0) throw fail('ANTIGRAVITY_LOGOUT_FAILED', 'Antigravity 연결을 해제하지 못했습니다.');
        connected = false;
        cache = { at: 0, models: [] };
        statusCache = null;
        return getStatus(true);
    }

    async function getModels(force = false, kind = 'text') {
        const status = await getStatus(force);
        if (!status.connected) return [];
        if (kind === 'image') return [imageModel];
        if (!force && cache.at && Date.now() - cache.at < MODEL_CACHE_MS) return cache.models;
        const result = await run(['models']);
        if (result.code !== 0) throw fail('ANTIGRAVITY_CLI_FAILED', 'Antigravity 모델 목록을 가져오지 못했습니다.');
        const models = parseAntigravityModels(result.stdout);
        cache = { at: Date.now(), models };
        return models;
    }

    async function verifyModel(modelId, kind = 'text') {
        const models = await getModels(false, kind);
        if (!models.some((model) => model.code === modelId)) {
            throw fail('ANTIGRAVITY_MODEL_UNAVAILABLE', 'Antigravity 계정 연결 또는 모델 목록을 확인해 주세요.');
        }
        return true;
    }

    async function generate({ kind, modelId, messages, prompt, options: generationOptions = {}, signal } = {}) {
        if (!['text', 'image'].includes(kind)) throw fail('ANTIGRAVITY_OUTPUT_INVALID', '지원하지 않는 작업입니다.');
        await verifyModel(modelId, kind);
        if (signal?.aborted) throw canceled();
        const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bloggenius-antigravity-'));
        try {
            const content = Array.isArray(messages)
                ? messages.map((item) => `${String(item.role || 'user').toUpperCase()}: ${String(item.content || '')}`).join('\n\n')
                : String(prompt || '');
            if (Buffer.byteLength(content, 'utf8') > 24000) throw fail('ANTIGRAVITY_INPUT_TOO_LARGE', 'Antigravity 요청이 너무 큽니다.');
            const task = kind === 'image'
                ? `Use the built-in image-generator subagent to generate exactly one image for this brief. Save a PNG named result.png in the current workspace. Do not use external APIs. Target aspect ratio: ${String(generationOptions.aspectRatio || '1:1')}.\n\n${content}`
                : `Complete this writing task. Return only the requested text, without editing files or using external tools.\n\n${content}`;
            const args = ['--no-server', '--sandbox', '--mode', 'auto', '--output-format', 'json',
                '--print-timeout', kind === 'image' ? '600s' : '300s'];
            const logFile = path.join(workDir, 'cli.log');
            if (kind === 'image') args.push('--log-file', logFile);
            if (kind === 'text') args.push('--model', modelId);
            args.push('-p', task);
            const result = await run(args, { cwd: workDir, signal, timeoutMs: kind === 'image' ? 600000 : 300000 });
            if (result.code !== 0) throw (kind === 'image' && imageFailureFromLog(fs, logFile))
                || fail('ANTIGRAVITY_GENERATION_FAILED', 'Antigravity가 작업을 완료하지 못했습니다.');
            let response;
            try { response = JSON.parse(result.stdout); } catch (_) {
                throw fail('ANTIGRAVITY_OUTPUT_INVALID', 'Antigravity 응답 형식이 올바르지 않습니다.');
            }
            if (String(response.status || '').toUpperCase() !== 'SUCCESS') {
                throw (kind === 'image' && imageFailureFromLog(fs, logFile))
                    || fail('ANTIGRAVITY_GENERATION_FAILED', 'Antigravity가 작업을 완료하지 못했습니다.');
            }
            if (kind === 'text') {
                const content = String(response.response || '').trim();
                if (!content) throw fail('AI_GATEWAY_EMPTY_RESPONSE', 'Antigravity 텍스트 결과가 없습니다.');
                return { content };
            }
            const file = path.join(workDir, 'result.png');
            let stat;
            try { stat = fs.lstatSync(file); } catch (_) { }
            if (!stat?.isFile() || stat.isSymbolicLink() || stat.size > MAX_IMAGE_BYTES) {
                const failure = imageFailureFromLog(fs, logFile);
                if (failure) throw failure;
                throw fail('AI_GATEWAY_EMPTY_RESPONSE', 'Antigravity 이미지 결과를 찾지 못했습니다.');
            }
            const data = fs.readFileSync(file);
            if (!data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
                throw fail('ANTIGRAVITY_OUTPUT_INVALID', 'Antigravity 이미지 형식이 올바르지 않습니다.');
            }
            return { images: [{ mimeType: 'image/png', dataBase64: data.toString('base64') }] };
        } finally {
            try { fs.rmSync(workDir, { recursive: true, force: true }); } catch (_) { }
        }
    }

    return Object.freeze({ findExecutable, getStatus, getVersionStatus, startLogin, logout, getModels, getCachedModels: (kind = 'text') => connected ? (kind === 'image' ? [imageModel] : cache.models) : [], verifyModel, generate });
}

module.exports = { createAntigravityCliRuntime, parseAntigravityModels, ANTIGRAVITY_PROVIDER, ANTIGRAVITY_IMAGE_AGENT };
