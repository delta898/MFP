'use strict';

const fsDefault = require('node:fs');
const pathDefault = require('node:path');
const osDefault = require('node:os');
const childProcessDefault = require('node:child_process');

const CODEX_PROVIDER = 'openai-codex';
const MODEL_CACHE_MS = 5 * 60 * 1000;
const LATEST_VERSION_CACHE_MS = 6 * 60 * 60 * 1000;
const MAX_OUTPUT_BYTES = 1024 * 1024;
const CODEX_INSTALL_GUIDE_URL = 'https://learn.chatgpt.com/docs/cli';

// Codex may return an ID-style display name. Keep the slug unchanged for execution.
function formatCodexModelName(value) {
    return String(value || '').trim().replace(/^(GPT-\d+(?:\.\d+)?)-([A-Za-z]+)$/i, '$1 $2');
}

function createCodexCliRuntime(options = {}) {
    const fs = options.fs || fsDefault;
    const path = options.path || pathDefault;
    const os = options.os || osDefault;
    const childProcess = options.childProcess || childProcessDefault;
    const env = options.env || process.env;
    const platform = options.platform || process.platform;
    const userDataDir = path.resolve(String(options.userDataDir || env.BLOG_GENIUS_USER_DATA || options.configDir || process.cwd()));
    const codexHome = path.join(userDataDir, 'credentials', 'codex-home');
    let executableCache = null;
    let modelCache = { at: 0, models: [] };
    let latestVersionCache = { at: 0, version: '' };
    let loginChild = null;

    function candidateDirectories() {
        const home = env.HOME || env.USERPROFILE || os.homedir();
        return [env.CODEX_CLI_PATH ? path.dirname(path.resolve(env.CODEX_CLI_PATH)) : '',
            ...String(env.PATH || '').split(path.delimiter).filter(Boolean),
            path.join(home, '.local', 'bin'), path.join(home, '.npm-global', 'bin'),
            path.join(home, '.volta', 'bin'), path.join(home, 'bin'),
            env.APPDATA ? path.join(env.APPDATA, 'npm') : '',
            '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin'];
    }

    function findExecutable() {
        if (executableCache && fs.existsSync(executableCache)) return executableCache;
        if (env.CODEX_CLI_PATH) {
            const explicit = path.resolve(env.CODEX_CLI_PATH);
            try {
                const stat = fs.statSync(explicit);
                if (stat.isFile() && (platform === 'win32' || (stat.mode & 0o111))) {
                    executableCache = explicit;
                    return explicit;
                }
            } catch (_) { }
        }
        const names = platform === 'win32' ? ['codex.exe', 'codex.cmd', 'codex.bat'] : ['codex'];
        for (const directory of [...new Set(candidateDirectories())]) {
            for (const name of names) {
                const candidate = path.join(directory, name);
                try {
                    const stat = fs.statSync(candidate);
                    if (stat.isFile() && (platform === 'win32' || (stat.mode & 0o111))) {
                        executableCache = candidate;
                        return candidate;
                    }
                } catch (_) { }
            }
        }
        return '';
    }

    function runtimeEnv() {
        fs.mkdirSync(codexHome, { recursive: true, mode: 0o700 });
        if (platform !== 'win32') {
            try { fs.chmodSync(codexHome, 0o700); } catch (_) { }
        }
        const childEnv = { ...env, CODEX_HOME: codexHome, NO_COLOR: '1' };
        delete childEnv.OPENAI_API_KEY;
        return childEnv;
    }

    function canceledError() {
        return Object.assign(new Error('Codex 작업이 취소되었습니다.'), { code: 'AI_GATEWAY_CANCELED' });
    }

    function run(args, runOptions = {}) {
        if (runOptions.signal?.aborted) return Promise.reject(canceledError());
        const executable = findExecutable();
        if (!executable) return Promise.reject(Object.assign(new Error('Codex CLI를 찾을 수 없습니다. 설치 후 앱을 다시 시작해 주세요.'), { code: 'CODEX_CLI_NOT_FOUND' }));
        return new Promise((resolve, reject) => {
            const windowsScript = platform === 'win32' && /\.(cmd|bat)$/i.test(executable);
            const quoteWindows = (value) => `"${String(value).replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/g, '$1$1')}"`;
            const command = windowsScript ? [quoteWindows(executable), ...args.map(quoteWindows)].join(' ') : executable;
            const child = childProcess.spawn(command, windowsScript ? [] : args, {
                cwd: runOptions.cwd || userDataDir,
                env: runtimeEnv(),
                stdio: ['pipe', 'pipe', 'pipe'],
                ...(windowsScript ? { shell: true, windowsHide: true } : {})
            });
            let stdout = Buffer.alloc(0);
            let stderr = Buffer.alloc(0);
            let settled = false;
            const append = (current, chunk) => Buffer.concat([current, chunk]).subarray(-MAX_OUTPUT_BYTES);
            const finish = (error, result) => {
                if (settled) return;
                settled = true;
                clearTimeout(forceTimer);
                clearTimeout(timer);
                runOptions.signal?.removeEventListener('abort', abort);
                error ? reject(error) : resolve(result);
            };
            let stopError;
            let forceTimer;
            function stop(error) {
                if (settled || stopError) return;
                stopError = error;
                clearTimeout(timer);
                if (platform === 'win32' && child.pid) {
                    childProcess.execFile('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'],
                        { windowsHide: true, timeout: 5000 }, (failure) => {
                            if (failure && !settled) child.kill('SIGKILL');
                        });
                } else {
                    child.kill('SIGTERM');
                    forceTimer = setTimeout(() => child.kill('SIGKILL'), 3000);
                    forceTimer.unref?.();
                }
            }
            const abort = () => stop(canceledError());
            const timer = setTimeout(() => stop(Object.assign(new Error('Codex CLI 실행 시간이 제한을 초과했습니다.'),
                { code: 'CODEX_CLI_TIMEOUT' })), runOptions.timeoutMs || 120000);
            timer.unref?.();
            child.stdout.on('data', (chunk) => { stdout = append(stdout, chunk); });
            child.stderr.on('data', (chunk) => { stderr = append(stderr, chunk); });
            child.on('error', (error) => finish(Object.assign(new Error('Codex CLI를 실행하지 못했습니다.'), { code: error.code || 'CODEX_CLI_START_FAILED' })));
            child.on('close', (code) => finish(stopError, { code, stdout: stdout.toString('utf8'), stderr: stderr.toString('utf8') }));
            runOptions.signal?.addEventListener('abort', abort, { once: true });
            child.stdin.on?.('error', (error) => {
                if (!stopError && error.code !== 'EPIPE') stop(error);
            });
            if (runOptions.stdin) child.stdin.end(runOptions.stdin);
            else child.stdin.end();
        });
    }

    async function getModels(force = false) {
        if (!force && Date.now() - modelCache.at < MODEL_CACHE_MS && modelCache.at) return modelCache.models;
        // The default command refreshes the catalog; --bundled would pin the
        // model list to the catalog shipped with the installed CLI binary.
        async function readCatalog(args) {
            const result = await run(args, { timeoutMs: 30000 });
            if (result.code !== 0) throw Object.assign(new Error('Codex CLI 모델 목록을 읽지 못했습니다.'), { code: 'CODEX_MODEL_LIST_FAILED' });
            let parsed;
            try { parsed = JSON.parse(result.stdout); }
            catch (_) { throw Object.assign(new Error('Codex CLI 모델 목록 형식이 올바르지 않습니다.'), { code: 'CODEX_MODEL_LIST_INVALID' }); }
            return (Array.isArray(parsed) ? parsed : parsed?.models || [])
                .filter((model) => model && model.visibility === 'list' && model.supported_in_api !== false)
                .map((model) => ({ provider: CODEX_PROVIDER, code: String(model.slug || model.id || '').trim(), name: formatCodexModelName(model.display_name || model.name || model.slug || model.id), transport: 'codex_cli', capabilities: {} }))
                .filter((model) => /^[A-Za-z0-9._/-]{1,120}$/.test(model.code));
        }
        let models;
        try { models = await readCatalog(['debug', 'models']); }
        catch (refreshError) {
            try { models = await readCatalog(['debug', 'models', '--bundled']); }
            catch (_) { throw refreshError; }
        }
        modelCache = { at: Date.now(), models };
        return models;
    }

    function getCachedModels() {
        return modelCache.models;
    }

    async function getStatus() {
        const executable = findExecutable();
        if (!executable) return { installed: false, connected: false, loginPending: false };
        let connected = false;
        try {
            const result = await run(['login', 'status'], { timeoutMs: 8000 });
            connected = result.code === 0 && /logged in using chatgpt/i.test(`${result.stdout}\n${result.stderr}`);
        } catch (_) { }
        const loginPending = Boolean(loginChild && loginChild.exitCode === null);
        return { installed: true, connected, loginPending };
    }

    function parseVersion(value) {
        return String(value || '').match(/(?:codex(?:-cli)?\s+)?v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/i)?.[1] || '';
    }

    function compareVersions(left, right) {
        const a = String(left || '').match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/);
        const b = String(right || '').match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/);
        if (!a || !b) return null;
        for (let index = 1; index <= 3; index += 1) {
            const delta = Number(a[index]) - Number(b[index]);
            if (delta) return Math.sign(delta);
        }
        if (a[4] === b[4]) return 0;
        return a[4] ? -1 : 1;
    }

    function getUpgradeCommand(executable) {
        let resolved = String(executable || '');
        try { resolved = fs.realpathSync(executable); } catch (_) { }
        if (/[\\/]node_modules[\\/]@openai[\\/]codex([\\/]|$)/i.test(resolved)) return 'npm install -g @openai/codex@latest';
        if (/[\\/]Caskroom[\\/]codex([\\/]|$)/i.test(resolved)) return 'brew upgrade --cask codex';
        return 'codex update';
    }

    async function getLatestVersion() {
        if (latestVersionCache.at && Date.now() - latestVersionCache.at < LATEST_VERSION_CACHE_MS) return latestVersionCache.version;
        const fetchImpl = options.fetch || globalThis.fetch;
        if (typeof fetchImpl !== 'function') throw new Error('Codex CLI latest version lookup is unavailable.');
        const response = await fetchImpl('https://registry.npmjs.org/@openai%2Fcodex/latest', {
            headers: { Accept: 'application/json' },
            redirect: 'error',
            signal: AbortSignal.timeout(5000)
        });
        if (!response.ok) throw new Error('Codex CLI version lookup failed.');
        const payload = await response.json();
        const version = parseVersion(payload?.version);
        if (!version) throw new Error('Codex CLI latest version was invalid.');
        latestVersionCache = { at: Date.now(), version };
        return version;
    }

    async function getVersionStatus() {
        const executable = findExecutable();
        if (!executable) {
            let latestVersion = '';
            try { latestVersion = await getLatestVersion(); } catch (_) { }
            return {
                versionStatus: 'not_installed', currentVersion: '', latestVersion,
                upgradeCommand: '', installGuideUrl: CODEX_INSTALL_GUIDE_URL
            };
        }
        let currentVersion = '';
        try {
            const result = await run(['--version'], { timeoutMs: 8000 });
            if (result.code === 0) currentVersion = parseVersion(result.stdout);
        } catch (_) { }
        if (!currentVersion) return {
            versionStatus: 'check_unavailable', currentVersion: '', latestVersion: latestVersionCache.version,
            upgradeCommand: getUpgradeCommand(executable), installGuideUrl: CODEX_INSTALL_GUIDE_URL
        };
        try {
            const latestVersion = await getLatestVersion();
            const comparison = compareVersions(currentVersion, latestVersion);
            if (comparison === null) throw new Error('Codex CLI version comparison failed.');
            return {
                versionStatus: comparison < 0 ? 'update_available' : 'up_to_date',
                currentVersion,
                latestVersion,
                upgradeCommand: comparison < 0 ? getUpgradeCommand(executable) : '',
                installGuideUrl: CODEX_INSTALL_GUIDE_URL
            };
        } catch (_) {
            return {
                versionStatus: 'check_unavailable', currentVersion, latestVersion: latestVersionCache.version,
                upgradeCommand: getUpgradeCommand(executable), installGuideUrl: CODEX_INSTALL_GUIDE_URL
            };
        }
    }

    async function startLogin() {
        if (!findExecutable()) throw Object.assign(new Error('Codex CLI를 찾을 수 없습니다. 설치 후 앱을 다시 시작해 주세요.'), { code: 'CODEX_CLI_NOT_FOUND' });
        if (loginChild && loginChild.exitCode === null) return getStatus();
        const executable = findExecutable();
        const windowsScript = platform === 'win32' && /\.(cmd|bat)$/i.test(executable);
        const quoteWindows = (value) => `"${String(value).replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/g, '$1$1')}"`;
        const command = windowsScript ? quoteWindows(executable) : executable;
        loginChild = childProcess.spawn(command, windowsScript ? ['login'].map(quoteWindows) : ['login'], {
            cwd: userDataDir, env: runtimeEnv(), stdio: 'ignore',
            ...(windowsScript ? { shell: true, windowsHide: true } : {})
        });
        loginChild.on('error', () => { loginChild = null; });
        loginChild.on('close', () => { loginChild = null; });
        return { installed: true, connected: false, loginPending: true };
    }

    async function logout() {
        const result = await run(['logout'], { timeoutMs: 15000 });
        if (result.code !== 0) throw Object.assign(new Error('Codex 계정 연결을 해제하지 못했습니다.'), { code: 'CODEX_LOGOUT_FAILED' });
        return getStatus();
    }

    async function verifyModel(modelId) {
        const [status, models] = await Promise.all([getStatus(), getModels()]);
        if (!status.connected) throw Object.assign(new Error('ChatGPT 계정을 먼저 연결해 주세요.'), { code: 'CODEX_LOGIN_REQUIRED' });
        if (!models.some((model) => model.code === String(modelId || ''))) {
            throw Object.assign(new Error('선택한 모델을 현재 Codex CLI에서 찾을 수 없습니다.'), { code: 'CODEX_MODEL_UNAVAILABLE' });
        }
        return { connected: true };
    }

    async function generate({ kind, modelId, messages, prompt, signal, options: generationOptions = {} } = {}) {
        if (signal?.aborted) throw canceledError();
        const models = await getModels();
        if (signal?.aborted) throw canceledError();
        if (!models.some((model) => model.code === String(modelId || ''))) throw Object.assign(new Error('선택한 모델을 현재 Codex CLI에서 찾을 수 없습니다. 설정에서 모델을 다시 선택해 주세요.'), { code: 'CODEX_MODEL_UNAVAILABLE' });
        const status = await getStatus();
        if (signal?.aborted) throw canceledError();
        if (!status.connected) throw Object.assign(new Error('ChatGPT 계정을 먼저 연결해 주세요.'), { code: 'CODEX_LOGIN_REQUIRED' });
        const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bloggenius-codex-'));
        try {
            const lastMessage = path.join(workDir, 'result.txt');
            const args = ['exec', '--cd', workDir, '--skip-git-repo-check', '--sandbox', 'workspace-write', '--ephemeral', '--model', String(modelId), '--output-last-message', lastMessage];
            const userPrompt = kind === 'image'
                ? `Create exactly one high-quality blog illustration from this prompt. Save the final image as a PNG file directly in the current working directory, with no other image files.${generationOptions.aspectRatio ? ` Target aspect ratio: ${String(generationOptions.aspectRatio)}.` : ''}${generationOptions.size ? ` Target size: ${String(generationOptions.size)}.` : ''}\n\n${String(prompt || '')}`
                : (Array.isArray(messages) ? messages.map((message) => `${String(message.role || 'user').toUpperCase()}: ${String(message.content || '')}`).join('\n\n') : String(prompt || ''));
            if (kind === 'image') args.push('--enable', 'image_generation');
            args.push('-');
            const result = await run(args, { cwd: workDir, stdin: userPrompt, signal, timeoutMs: kind === 'image' ? 10 * 60 * 1000 : 5 * 60 * 1000 });
            if (result.code !== 0) throw Object.assign(new Error('Codex가 생성 작업을 완료하지 못했습니다.'), { code: 'CODEX_GENERATION_FAILED' });
            if (kind === 'text') {
                const stat = fs.lstatSync(lastMessage);
                if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 2 * 1024 * 1024) {
                    throw Object.assign(new Error('Codex 텍스트 결과가 올바르지 않습니다.'), { code: 'CODEX_OUTPUT_INVALID' });
                }
                const content = fs.readFileSync(lastMessage, 'utf8').trim();
                if (!content) throw Object.assign(new Error('Codex에서 텍스트 결과를 받지 못했습니다.'), { code: 'AI_GATEWAY_EMPTY_RESPONSE' });
                return { content };
            }
            const images = fs.readdirSync(workDir).filter((name) => /\.png$/i.test(name)).map((name) => {
                const file = path.join(workDir, name);
                const stat = fs.lstatSync(file);
                if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 10 * 1024 * 1024) return null;
                const data = fs.readFileSync(file);
                if (data.length < 8 || !data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return null;
                return { mimeType: 'image/png', dataBase64: data.toString('base64') };
            }).filter(Boolean).slice(0, Number(generationOptions.count || 1));
            if (!images.length) throw Object.assign(new Error('Codex에서 PNG 이미지 결과를 받지 못했습니다.'), { code: 'AI_GATEWAY_EMPTY_RESPONSE' });
            return { images };
        } finally {
            try { fs.rmSync(workDir, { recursive: true, force: true }); } catch (_) { }
        }
    }

    return Object.freeze({ findExecutable, getModels, getCachedModels, getStatus, getVersionStatus, startLogin, logout, verifyModel, generate, codexHome });
}

module.exports = { createCodexCliRuntime, CODEX_PROVIDER, formatCodexModelName };
