'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createUiApiRuntime } = require('./ui-api-runtime');

test('manuscript image generation forwards the selected model through API composition', async () => {
    const workspaceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'blog-image-selection-'));
    const selection = { provider: 'google-antigravity', modelId: 'image-generator' };
    const signal = new AbortController().signal;
    let received;
    const runtime = createUiApiRuntime({
        fs, path, CONFIG: { WORKSPACE_DIR: workspaceDir }, findImageByPrefix: () => '',
        blogWritingApplication: {
            async generateImage(_prompt, _options, context) {
                received = context;
                return { dataBase64: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).toString('base64') };
            }
        }
    });
    try {
        const drafts = runtime.createProductApiDeps().manuscriptDraftService;
        const draft = drafts.createPasteDraft({
            markdownText: '# 제목\n\n[[IMAGE_0\ntitle: 이미지\nprompt: 푸른 하늘\n]]\n\n본문',
            targets: ['naver']
        });
        await drafts.generateImage({ draftId: draft.draftId, revision: draft.revision, slotId: 'image-0', modelSelection: selection, signal });
        assert.deepEqual(received.modelSelection, selection);
        assert.equal(received.signal, signal);
    } finally {
        fs.rmSync(workspaceDir, { recursive: true, force: true });
    }
});

test('settings route receives remote MCP configuration dependencies', () => {
    const ensureRuntimeRemoteMcpConfig = () => ({ enabled: false });
    const generateRemoteMcpBearerToken = () => 'token';
    let serviceDependencies;

    const runtime = createUiApiRuntime({
        createSettingsService(dependencies) {
            serviceDependencies = dependencies;
            return {};
        },
        createSettingsController: () => ({}),
        createSettingsRouteHandler: () => () => false,
        ensureRuntimeRemoteMcpConfig,
        generateRemoteMcpBearerToken
    });

    runtime.getSettingsRouteHandler();

    assert.equal(serviceDependencies.ensureRuntimeRemoteMcpConfig, ensureRuntimeRemoteMcpConfig);
    assert.equal(serviceDependencies.generateRemoteMcpBearerToken, generateRemoteMcpBearerToken);
});

test('product API dependencies receive the account-aware Naver login runtime', () => {
    const getNaverConnectionLoginStatus = () => ({ status: 'idle' });
    const startNaverConnectionLogin = async () => ({ status: 'running' });
    const logoutNaverConnection = async () => ({ loggedOut: true });
    const runtime = createUiApiRuntime({
        getNaverConnectionLoginStatus,
        startNaverConnectionLogin,
        logoutNaverConnection,
        findImageByPrefix: () => ''
    });
    const deps = runtime.createProductApiDeps();
    assert.equal(deps.getNaverConnectionLoginStatus, getNaverConnectionLoginStatus);
    assert.equal(deps.startNaverConnectionLogin, startNaverConnectionLogin);
    assert.equal(deps.logoutNaverConnection, logoutNaverConnection);
});
