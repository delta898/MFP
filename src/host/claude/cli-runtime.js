'use strict';

const fsDefault = require('node:fs');
const pathDefault = require('node:path');
const osDefault = require('node:os');
const childDefault = require('node:child_process');
const { createCliVersionStatus } = require('../cli-version-status');
const { sortClaudeModels } = require('../../services/ai/claude-model-order');

const PROVIDER = 'anthropic-claude-cli';

function createClaudeCliRuntime(options = {}) {
    const fs = options.fs || fsDefault;
    const path = options.path || pathDefault;
    const os = options.os || osDefault;
    const childProcess = options.childProcess || childDefault;
    const env = options.env || process.env;
    const platform = options.platform || process.platform;
    let cachedStatus = null;
    let pendingStatus = null;
    let loginChild = null;
    let loginFailed = false;
    let modelCache = { at: 0, models: [] };
    let modelPending = null;
    const failure = (code, message) => Object.assign(new Error(message), { code });

    function findExecutable() {
        const home = env.HOME || env.USERPROFILE || os.homedir();
        const candidates = [
            ...(env.CLAUDE_CLI_PATH ? [env.CLAUDE_CLI_PATH] : []),
            ...String(env.PATH || '').split(path.delimiter).filter(Boolean)
                .map((dir) => path.join(dir, platform === 'win32' ? 'claude.exe' : 'claude')),
            path.join(home, '.local', 'bin', 'claude'),
            '/opt/homebrew/bin/claude', '/usr/local/bin/claude'
        ];
        for (const candidate of candidates) {
            try {
                const stat = fs.statSync(candidate);
                if (stat.isFile() && (platform === 'win32' || (stat.mode & 0o111))) return path.resolve(candidate);
            } catch (_) { }
        }
        return '';
    }

    function run(args, { cwd = os.tmpdir(), signal, timeoutMs = 15000, input = '' } = {}) {
        const canceled = () => failure('AI_GATEWAY_CANCELED', 'Claude 작업이 취소되었습니다.');
        if (signal?.aborted) return Promise.reject(canceled());
        const executable = findExecutable();
        if (!executable) return Promise.reject(failure('CLAUDE_CLI_NOT_FOUND', 'Claude CLI를 찾을 수 없습니다.'));
        return new Promise((resolve, reject) => {
            const isolate = platform !== 'win32';
            const child = childProcess.spawn(executable, args, {
                cwd, env: { ...env, NO_COLOR: '1' }, stdio: ['pipe', 'pipe', 'pipe'],
                windowsHide: true, ...(isolate ? { detached: true } : {})
            });
            let output = '';
            let stopError;
            let settled = false;
            let forceTimer;
            const terminate = (name) => {
                if (isolate && Number.isInteger(child.pid) && child.pid > 0) {
                    try { process.kill(-child.pid, name); return; } catch (_) { }
                }
                try { child.kill(name); } catch (_) { }
            };
            const finish = (error, value) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                clearTimeout(forceTimer);
                signal?.removeEventListener('abort', abort);
                if (error) reject(error);
                else resolve(value);
            };
            const stop = (error) => {
                if (settled || stopError) return;
                stopError = error;
                terminate('SIGTERM');
                forceTimer = setTimeout(() => { terminate('SIGKILL'); finish(error); }, 3000);
            };
            const abort = () => stop(canceled());
            const timer = setTimeout(() => stop(failure('CLAUDE_CLI_TIMEOUT', 'Claude 작업 시간이 초과되었습니다.')), timeoutMs);
            child.stdout?.on('data', (chunk) => {
                if (Buffer.byteLength(output) + chunk.length > 1024 * 1024) {
                    stop(failure('CLAUDE_CLI_OUTPUT_INVALID', 'Claude 출력이 너무 큽니다.'));
                    return;
                }
                output += chunk.toString('utf8');
            });
            child.stderr?.on('data', () => {});
            child.stdin?.on('error', () => {});
            child.stdin?.end(input);
            child.on('error', () => finish(stopError || failure('CLAUDE_CLI_FAILED', 'Claude CLI를 실행하지 못했습니다.')));
            child.on('close', (code) => {
                if (stopError && isolate && Number.isInteger(child.pid) && child.pid > 0) terminate('SIGKILL');
                finish(stopError, { code, stdout: output });
            });
            signal?.addEventListener('abort', abort, { once: true });
            if (signal?.aborted) abort();
        });
    }

    async function getStatus(force = false) {
        if (!force && cachedStatus && Date.now() - cachedStatus.at < 15000) {
            return { ...cachedStatus.value, loginPending: Boolean(loginChild), loginFailed };
        }
        if (pendingStatus) return pendingStatus;
        pendingStatus = (async () => {
            const installed = Boolean(findExecutable());
            let connected = false;
            if (installed) {
                try {
                    const result = await run(['auth', 'status', '--json']);
                    connected = result.code === 0 && JSON.parse(result.stdout).loggedIn === true;
                } catch (_) { }
            }
            const value = { installed, connected, loginPending: Boolean(loginChild), loginFailed };
            cachedStatus = { at: Date.now(), value };
            return value;
        })();
        try { return await pendingStatus; } finally { pendingStatus = null; }
    }

    async function startLogin() {
        const executable = findExecutable();
        if (!executable) throw failure('CLAUDE_CLI_NOT_FOUND', 'Claude CLI를 찾을 수 없습니다.');
        if (loginChild) return getStatus(true);
        const child = childProcess.spawn(executable, ['auth', 'login', '--claudeai'], {
            cwd: os.tmpdir(), env: { ...env }, stdio: 'ignore', windowsHide: true
        });
        loginChild = child;
        loginFailed = false;
        cachedStatus = null;
        const finish = (failed) => {
            if (loginChild !== child) return;
            loginChild = null;
            loginFailed = failed;
            cachedStatus = null;
        };
        child.on('error', () => finish(true));
        child.on('close', (code) => finish(code !== 0));
        return { installed: true, connected: false, loginPending: true };
    }

    async function logout() {
        if (loginChild) throw failure('CLAUDE_LOGIN_PENDING', '로그인이 진행 중입니다.');
        if ((await run(['auth', 'logout'])).code !== 0) throw failure('CLAUDE_LOGOUT_FAILED', 'Claude 연결을 해제하지 못했습니다.');
        cachedStatus = null;
        modelCache = { at: 0, models: [] };
        return getStatus(true);
    }

    const getVersionStatus = createCliVersionStatus({
        findExecutable, run, fetchImpl: options.fetch,
        latestUrl: 'https://registry.npmjs.org/@anthropic-ai%2Fclaude-code/latest',
        parseLatest: async (response) => (await response.json()).version,
        installGuideUrl: 'https://code.claude.com/docs/en/setup',
        upgradeCommand: (executable) => {
            let resolved = executable;
            try { resolved = fs.realpathSync(executable); } catch (_) { }
            if (/[\\/]node_modules[\\/]@anthropic-ai[\\/]claude-code([\\/]|$)/i.test(resolved)) return 'npm install -g @anthropic-ai/claude-code@latest';
            if (/[\\/]Caskroom[\\/]claude-code([\\/]|$)/i.test(resolved)) return 'brew upgrade --cask claude-code';
            return 'claude update';
        }
    });

    async function discoverModels() {
        const query = options.query || (await import('@anthropic-ai/claude-agent-sdk')).query;
        const controller = new AbortController();
        const stream = query({
            prompt: (async function* () {
                await new Promise((resolve) => controller.signal.addEventListener('abort', resolve, { once: true }));
            })(),
            options: { pathToClaudeCodeExecutable: findExecutable(), abortController: controller,
                settingSources: [], tools: [], persistSession: false, permissionMode: 'dontAsk', env }
        });
        let timer;
        try {
            const models = await Promise.race([
                stream.supportedModels(),
                new Promise((_, reject) => { timer = setTimeout(() => reject(failure('CLAUDE_MODEL_QUERY_TIMEOUT', 'Claude 모델 조회 시간이 초과되었습니다.')), 12000); })
            ]);
            return sortClaudeModels(models.filter((m) => typeof m.value === 'string' && m.value.trim() && typeof m.displayName === 'string')
                .map((m) => ({ code: m.value, name: m.displayName, provider: PROVIDER, transport: 'claude_cli' })));
        } finally {
            clearTimeout(timer);
            controller.abort();
            stream.close();
        }
    }

    async function getModels(force = false, kind = 'text') {
        if (kind !== 'text' || !(await getStatus()).connected) return [];
        if (!force && modelCache.at && Date.now() - modelCache.at < 300000) return [...modelCache.models];
        if (!modelPending) {
            modelPending = discoverModels().then((models) => {
                if (models.length) modelCache = { at: Date.now(), models };
                return [...modelCache.models];
            }).finally(() => { modelPending = null; });
        }
        try { return await modelPending; } catch (_) { return [...modelCache.models]; }
    }

    async function verifyModel(code, kind = 'text') {
        if (!(await getModels(false, kind)).some((model) => model.code === code)) {
            throw failure('CLAUDE_MODEL_UNAVAILABLE', 'Claude 계정 연결 또는 모델 선택을 확인해 주세요.');
        }
        return true;
    }

    async function generate({ kind, modelId, messages, prompt, signal } = {}) {
        await verifyModel(modelId, kind);
        const system = Array.isArray(messages)
            ? messages.filter((item) => item.role === 'system').map((item) => String(item.content || '')).join('\n\n')
            : '';
        const content = Array.isArray(messages)
            ? messages.filter((item) => item.role !== 'system')
                .map((item) => `${String(item.role || 'user').toUpperCase()}: ${String(item.content || '')}`).join('\n\n')
            : String(prompt || '');
        if (Buffer.byteLength(system) + Buffer.byteLength(content) > 24000) throw failure('CLAUDE_INPUT_TOO_LARGE', 'Claude 요청이 너무 큽니다.');
        const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bloggenius-claude-'));
        try {
            const result = await run(['--print', '--output-format', 'json', '--model', modelId,
                '--tools', '', '--setting-sources', '', '--settings', '{"disableAllHooks":true}', '--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence',
                '--permission-mode', 'dontAsk', '--system-prompt', system || 'Follow the user request. Return only the requested output.'],
            { cwd: workDir, signal, timeoutMs: 300000, input: content });
            let response;
            try { response = JSON.parse(result.stdout); } catch (_) {
                throw failure('CLAUDE_CLI_OUTPUT_INVALID', 'Claude 응답 형식이 올바르지 않습니다.');
            }
            if (result.code !== 0 || response.is_error || response.subtype !== 'success') {
                const status = Number(response.api_error_status || 0);
                const error = failure('CLAUDE_CLI_FAILED', 'Claude가 작업을 완료하지 못했습니다.');
                if ([401, 403, 429, 503, 529].includes(status)) error.status = status === 529 ? 503 : status;
                throw error;
            }
            const text = String(response.result || '').trim();
            if (!text) throw failure('AI_GATEWAY_EMPTY_RESPONSE', 'Claude 텍스트 결과가 없습니다.');
            return { content: text };
        } finally {
            try { fs.rmSync(workDir, { recursive: true, force: true }); } catch (_) { }
        }
    }

    return Object.freeze({ findExecutable, getStatus, getVersionStatus, startLogin, logout, getModels, verifyModel, generate,
        getCachedModels: (kind = 'text') => kind === 'text' && cachedStatus?.value.connected ? [...modelCache.models] : [] });
}

module.exports = { createClaudeCliRuntime, PROVIDER };
