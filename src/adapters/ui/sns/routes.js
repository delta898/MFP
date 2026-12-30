function createManualSnsRouteHandler(deps = {}) {
    const { controller } = deps;

    return async function tryHandleManualSnsRoute(ctx = {}) {
        if (ctx.pathname === '/api/v1/social/manual/models') {
            await controller.handleModels(ctx);
            return true;
        }
        if (ctx.pathname === '/api/v1/social/manual/config') {
            await controller.handleConfig(ctx);
            return true;
        }
        if (ctx.pathname === '/api/v1/social/manual/workspaces') {
            await controller.handleWorkspaces(ctx);
            return true;
        }
        if (ctx.pathname === '/api/v1/social/manual/optimize') {
            await controller.handleOptimize(ctx);
            return true;
        }
        if (ctx.pathname === '/api/v1/social/manual/image') {
            await controller.handleGenerateImage(ctx);
            return true;
        }
        if (/^\/api\/v1\/social\/manual\/image-operations\/[^/]+$/.test(ctx.pathname || '')) {
            await controller.handleGetImageOperation(ctx);
            return true;
        }
        if (/^\/api\/v1\/social\/manual\/image-operations\/[^/]+\/cancel$/.test(ctx.pathname || '')) {
            await controller.handleCancelImageOperation(ctx);
            return true;
        }
        if (ctx.pathname === '/api/v1/social/manual/publish') {
            await controller.handlePublish(ctx);
            return true;
        }
        return false;
    };
}

module.exports = {
    createManualSnsRouteHandler
};
