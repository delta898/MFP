function createSettingsRouteHandler(deps = {}) {
    const { controller } = deps;

    return async function tryHandleSettingsRoute(ctx = {}) {
        const { pathname } = ctx;

        if (pathname === '/api/v1/settings/writing-profile') {
            await controller.handleWritingProfile(ctx);
            return true;
        }

        if (pathname === '/api/v1/settings/writing-profile/use-default') {
            await controller.handleUseDefaultWritingProfile(ctx);
            return true;
        }

        if (pathname === '/api/v1/settings/writing-profile/references/analyze') {
            await controller.handleWritingProfileReferenceAnalysis(ctx);
            return true;
        }

        if (pathname === '/api/v1/settings/writing-profile/references') {
            await controller.handleWritingProfileReferenceDelete(ctx);
            return true;
        }

        if (pathname === '/api/v1/settings/writing-profile/preview') {
            await controller.handleWritingProfilePreview(ctx);
            return true;
        }

        if (pathname === '/api/v1/settings/major') {
            await controller.handleMajor(ctx);
            return true;
        }

        if (pathname === '/api/v1/settings/core-connections') {
            await controller.handleCoreConnections(ctx);
            return true;
        }

        if (pathname === '/api/v1/settings/naver-connections/catalog') {
            await controller.handleNaverConnectionCatalog(ctx);
            return true;
        }

        if (pathname === '/api/v1/settings/naver-connections') {
            await controller.handleNaverConnections(ctx);
            return true;
        }

        if (pathname === '/api/v1/settings/wordpress-connections') {
            await controller.handleWordPressConnections(ctx);
            return true;
        }

        if (pathname === '/api/v1/settings/ai-roles') {
            await controller.handleAiRoles(ctx);
            return true;
        }

        if (pathname === '/api/v1/settings/ai-roles/test') {
            await controller.handleTestAiRole(ctx);
            return true;
        }

        if (pathname === '/api/v1/settings/codex') {
            await controller.handleCodex(ctx);
            return true;
        }

        if (pathname === '/api/v1/settings/claude-cli') {
            await controller.handleClaude(ctx);
            return true;
        }
        if (pathname === '/api/v1/settings/antigravity') {
            await controller.handleAntigravity(ctx);
            return true;
        }

        if (pathname === '/api/v1/settings/optional-services') {
            await controller.handleOptionalServices(ctx);
            return true;
        }

        if (pathname === '/api/v1/settings/optional-services/test') {
            await controller.handleOptionalServiceTest(ctx);
            return true;
        }
        if (pathname === '/api/v1/settings/telegram-pairing') {
            await controller.handleTelegramPairing(ctx);
            return true;
        }
        if (pathname === '/api/v1/settings/external-connections') { await controller.handleExternalConnections(ctx); return true; }

        if (pathname === '/api/v1/settings/app-general') {
            await controller.handleAppGeneral(ctx);
            return true;
        }

        if (pathname === '/api/v1/settings/app-input') {
            await controller.handleAppInput(ctx);
            return true;
        }

        if (pathname === '/api/v1/settings/card-news-sources') {
            await controller.handleCardNewsSources(ctx);
            return true;
        }

        if (pathname === '/api/v1/settings/advanced') {
            await controller.handleAdvanced(ctx);
            return true;
        }

        if (pathname === '/api/v1/settings/test-telegram') {
            await controller.handleTestTelegram(ctx);
            return true;
        }

        if (pathname === '/api/v1/settings/test-slack') {
            await controller.handleTestSlack(ctx);
            return true;
        }

        if (pathname === '/api/v1/settings/test-ai-model') {
            await controller.handleTestAiModel(ctx);
            return true;
        }

        if (pathname === '/api/v1/settings/buffer-connection') {
            await controller.handleBufferConnection(ctx);
            return true;
        }

        if (pathname === '/api/v1/settings/mcp-token') {
            await controller.handleRegenerateMcpToken(ctx);
            return true;
        }

        return false;
    };
}

module.exports = {
    createSettingsRouteHandler
};
