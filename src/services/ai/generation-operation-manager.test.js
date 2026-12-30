const test = require('node:test');
const assert = require('node:assert/strict');
const { createBlogExecutionCoordinator } = require('../../applications/blog/execution/execution-coordinator');
const { createAiGenerationOperationManager } = require('./generation-operation-manager');

function deferred() {
    let resolve;
    let reject;
    const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
}

function settled() {
    return new Promise((resolve) => setImmediate(resolve));
}

test('cancellation keeps the shared lease until the actual task settles and discards its late result', async () => {
    const coordinator = createBlogExecutionCoordinator();
    const manager = createAiGenerationOperationManager({ coordinator, createId: () => 'operation-1' });
    const pending = deferred();
    const started = manager.start({ subject: '주제', remoteJobPossible: true }, async (context) => {
        assert.equal(context.operationId, 'operation-1');
        context.setStage('writing');
        return pending.promise;
    });
    await settled();

    assert.equal(started.remoteJobPossible, true);
    assert.equal(manager.get(started.operationId).state, 'running');
    assert.equal(manager.getCurrent().operationId, started.operationId);
    assert.equal(manager.cancel(started.operationId).cancelOutcome, 'requested');
    assert.equal(manager.cancel(started.operationId).cancelOutcome, 'already_requested');
    assert.equal(manager.get(started.operationId).state, 'cancel_requested');
    assert.equal(coordinator.getStatus().busy, true);
    assert.throws(() => manager.start({}, async () => null), (error) => error.apiCode === 'BLOG_NEXT_EXECUTION_BUSY');

    pending.resolve({ draftId: 'must-not-appear' });
    await settled();
    const finished = manager.get(started.operationId);
    assert.equal(finished.state, 'canceled');
    assert.equal(finished.busy, false);
    assert.equal('result' in finished, false);
    assert.deepEqual(coordinator.getStatus(), { busy: false });
    assert.equal(manager.getCurrent(), null);
});

test('cancel before detached task starts prevents task execution', async () => {
    const coordinator = createBlogExecutionCoordinator();
    const manager = createAiGenerationOperationManager({ coordinator });
    let calls = 0;
    const started = manager.start({}, async () => { calls += 1; });
    assert.equal(manager.cancel(started.operationId).state, 'cancel_requested');
    await settled();
    assert.equal(calls, 0);
    assert.equal(manager.get(started.operationId).state, 'canceled');
    assert.deepEqual(coordinator.getStatus(), { busy: false });
});

test('commit boundary rejects late cancellation while keeping final result', async () => {
    const coordinator = createBlogExecutionCoordinator();
    const manager = createAiGenerationOperationManager({ coordinator });
    const pending = deferred();
    const started = manager.start({}, async (context) => {
        context.beginCommit();
        return pending.promise;
    });
    await settled();

    assert.equal(manager.get(started.operationId).canCancel, false);
    assert.equal(manager.cancel(started.operationId).cancelOutcome, 'too_late');
    pending.resolve({ draftId: 'created' });
    await settled();
    assert.equal(manager.get(started.operationId).result.draftId, 'created');
    assert.equal(manager.cancel(started.operationId).cancelOutcome, 'already_finished');
});

test('failure is retained briefly and a different operation cannot be canceled', async () => {
    let currentTime = new Date('2026-09-23T00:00:00.000Z');
    const coordinator = createBlogExecutionCoordinator();
    const manager = createAiGenerationOperationManager({
        coordinator,
        now: () => currentTime,
        retentionMs: 1000
    });
    const started = manager.start({}, async () => {
        const error = new Error('모델 요청 실패');
        error.code = 'AI_MODEL_FAILED';
        throw error;
    });
    assert.throws(() => manager.cancel('other-operation'), (error) => error.status === 404);
    await settled();
    assert.deepEqual(manager.get(started.operationId).error, {
        code: 'AI_MODEL_FAILED', message: '모델 요청 실패'
    });
    assert.deepEqual(coordinator.getStatus(), { busy: false });
    currentTime = new Date('2026-09-23T00:00:01.001Z');
    assert.throws(() => manager.get(started.operationId), (error) => error.status === 404);
});

test('operation callers can preserve their fallback failure code for uncoded errors', async () => {
    const coordinator = createBlogExecutionCoordinator();
    const manager = createAiGenerationOperationManager({ coordinator });
    const started = manager.start({ failureCode: 'CALLER_FAILURE_CODE' }, async () => {
        throw new Error('uncoded failure');
    });

    await settled();

    assert.deepEqual(manager.get(started.operationId).error, {
        code: 'CALLER_FAILURE_CODE',
        message: 'uncoded failure'
    });
});

test('rate limits and cancellation are logged with terminal states and no prompt data', async () => {
    const messages = [];
    const manager = createAiGenerationOperationManager({
        coordinator: createBlogExecutionCoordinator(),
        logger: { info: (message) => messages.push(message) }
    });
    const failed = manager.start({ source: 'manuscript_image_generation' }, async () => {
        throw Object.assign(new Error('private prompt'), { code: 'AI_GATEWAY_RATE_LIMITED' });
    });
    await settled();
    assert.equal(manager.get(failed.operationId).state, 'failed');
    assert.equal(manager.get(failed.operationId).error.code, 'AI_GATEWAY_RATE_LIMITED');
    assert.ok(messages.some((message) => message.includes(`id=${failed.operationId}`) && message.includes('running->failed') && message.includes('AI_GATEWAY_RATE_LIMITED')));
    assert.ok(messages.every((message) => !message.includes('private prompt')));

    const pending = deferred();
    const canceled = manager.start({ source: 'manuscript_image_generation' }, () => pending.promise);
    await settled();
    manager.cancel(canceled.operationId);
    pending.resolve(null);
    await settled();
    assert.equal(manager.get(canceled.operationId).state, 'canceled');
    assert.ok(messages.some((message) => message.includes('running->cancel_requested')));
    assert.ok(messages.some((message) => message.includes('cancel_requested->canceled')));
});

test('shared coordinator rejects a generation while another Blog Beta task holds the lease', () => {
    const coordinator = createBlogExecutionCoordinator();
    const other = coordinator.acquire({ source: 'continuous_runner' });
    const manager = createAiGenerationOperationManager({ coordinator });
    assert.throws(() => manager.start({}, async () => null), (error) => error.status === 409);
    other.release();
});

test('operation manager exposes a dedicated source and progress for other cancellable AI work', async () => {
    const coordinator = createBlogExecutionCoordinator();
    const manager = createAiGenerationOperationManager({ coordinator });
    const pending = deferred();
    const started = manager.start({ source: 'manuscript_image_generation', subject: '이미지 일괄 생성' }, async (operation) => {
        operation.setProgress({ current: 2, total: 4, slotId: 'image-2' });
        return pending.promise;
    });
    await settled();
    assert.equal(started.source, 'manuscript_image_generation');
    assert.deepEqual(manager.get(started.operationId).progress, { current: 2, total: 4, slotId: 'image-2' });
    assert.equal(coordinator.getStatus().source, 'manuscript_image_generation');
    manager.cancel(started.operationId);
    pending.resolve(null);
    await settled();
    assert.equal(manager.get(started.operationId).state, 'canceled');
});
