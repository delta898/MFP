const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { createHtmlCompositionRuntime } = require('../src/adapters/ui/assets/composition/html-composition');
const { createJsCompositionRuntime } = require('../src/adapters/ui/assets/composition/js-composition');

const repoRoot = path.resolve(__dirname, '..');
const uiRoot = path.join(repoRoot, 'ui');

function read(relativePath) {
    return fs.readFileSync(path.join(repoRoot, relativePath), 'utf8');
}

test('information sharing development is available in settings and per-post controls', () => {
    const settings = read('ui/partials/views/settings-next.html');
    const blog = read('ui/partials/views/blog-next/content-settings.html');

    assert.match(settings, /<option value="information_sharing">정보 공유형<\/option>/);
    assert.match(blog, /<option value="information_sharing">정보 공유형<\/option>/);
});

test('Settings Beta owns the Settings navigation destination', () => {
    const html = createHtmlCompositionRuntime({ fs, path }).composeHtmlFile({ uiRoot }).html;
    const navigation = read('ui/scripts/shell/navigation.js');

    assert.match(html, /class="nav-btn" data-view="settings-next"/);
    assert.match(html, /id="view-settings-next"/);
    assert.match(html, /data-view="settings-next"[\s\S]*?<span class="nav-label">설정<\/span>/);
    assert.doesNotMatch(html, /설정 Beta/);
    assert.match(navigation, /if \(requestedView === 'settings'\)/);
    assert.match(navigation, /'naver-blog': \['core', 'settings-next-naver-form', 'publishing'\]/);
    assert.match(navigation, /'general': \['core', 'settings-next-content-form', ''\]/);
    assert.match(navigation, /await navigateToSettingsNextTarget\(betaTarget\[0\], betaTarget\[1\], betaTarget\[2\]\)/);
    assert.doesNotMatch(navigation, /activateSettingsTab\(tab, \{ forceReload: (true|false) \}\)/);
});

test('Naver session notification opens the publishing connection tab and login form', () => {
    const notifications = read('ui/scripts/foundation/notifications.js');
    assert.match(notifications, /function navigateToNaverLoginSettings\(\) \{\s*if \(typeof navigateToSettingsNextTarget === 'function'\) \{\s*return navigateToSettingsNextTarget\('core', 'settings-next-naver-form', 'publishing'\);/);
});

test('Settings loads saved models separately from cached connection status checks', () => {
    const script = read('ui/scripts/features/settings/shell.js');
    const navigation = read('ui/scripts/shell/navigation.js');

    assert.match(navigation, /await loadSettingsNext\(\)/);
    assert.doesNotMatch(navigation, /loadSettingsNext\(\{ force: true \}\)/);
    assert.match(script, /fetchJson\('\/api\/v1\/settings\/ai-roles'\)\.then\(loadSettingsNextAi\)/);
    assert.match(script, /void settingsNextLoadStatuses\(\)/);
    assert.match(script, /if \(settingsNextStatusesLoaded && !force\) return/);
    assert.match(script, /settingsNextStatusChecks\.account \? '확인 중…'/);
    assert.match(script, /settingsNextStatusChecks\[key\] = false;[\s\S]{0,160}if \(key === 'naver' && settingsNextNaverStatus\) \{\s*settingsNextRenderNaverStatus\(settingsNextNaverStatus\);/);
    assert.match(script, /const refresh = button\.dataset\.settingsNextRefresh === 'hosting'[\s\S]*settingsNextLoadStatuses\(\{ force: true \}\)[\s\S]*refresh\.finally/);
    assert.match(script, /if \(settingsNextStatusesLoading\) \{/);
    assert.match(script, /settingsNextForcedStatusRefresh = settingsNextStatusesLoading/);
});

test('Codex image provider shows a fixed Codex image label while retaining its execution model value', () => {
    const script = read('ui/scripts/features/settings/ai-model-roles.js');

    assert.match(script, /data-ai-codex-image hidden[^>]*>모델<span class="ui-settings-static-value">Codex image<\/span>/);
    assert.match(script, /const codexImage = role === 'image' && codex/);
    assert.match(script, /root\.querySelector\('\[data-ai-preset-wrap\]'\)\.hidden = direct \|\| codexImage/);
    assert.match(script, /const selected = selection\?\.code \|\| settingsNextAiValue\(role, 'PRESET_CODE'\)/);
});

test('Settings Beta exposes the agreed top IA and core connection submenus as accessible tabs', () => {
    const script = read('ui/scripts/features/settings/shell.js');
    const style = read('ui/styles/features/settings-next.css');
    const html = createHtmlCompositionRuntime({ fs, path }).composeHtmlFile({
        uiRoot,
        entryFile: 'partials/views/settings-next.html'
    }).html;
    const topTabs = Array.from(
        html.matchAll(/data-settings-next-tab="([^"]+)"[^>]*>([^<]+)<\/button>/g),
        (match) => [match[1], match[2]]
    );
    const coreTabs = Array.from(
        html.matchAll(/data-settings-next-core-tab="([^"]+)"[^>]*>([^<]+)<\/button>/g),
        (match) => [match[1], match[2]]
    );

    assert.deepEqual(topTabs, [
        ['core', '기본 연결'],
        ['ai', 'AI'],
        ['writing', '글쓰기'],
        ['extras', '부가 서비스'],
        ['app', '앱'],
        ['plugins', '플러그인']
    ]);
    assert.deepEqual(coreTabs, [
        ['content', '콘텐츠 공간'],
        ['publishing', '블로그 발행 채널'],
        ['hosting', '사이트 호스팅']
    ]);
    const appTabs = Array.from(
        html.matchAll(/data-settings-next-app-tab="([^"]+)"[^>]*>([^<]+)<\/button>/g),
        (match) => [match[1], match[2]]
    );
    assert.deepEqual(appTabs, [
        ['external', '외부 연결'],
        ['input', '입력 환경'],
        ['general', '일반'],
        ['appearance', '외모']
    ]);
    assert.equal((html.match(/role="tab"/g) || []).length, 17);
    assert.equal((html.match(/aria-controls="settings-next-/g) || []).length, 17);
    assert.match(html, /class="settings-next-tabs ui-top-tabs"/);
    assert.match(html, /class="page-widget-area"/);
    assert.equal((html.match(/settings-next-tab ui-top-tab/g) || []).length, 6);
    assert.match(html, /class="settings-next-local-nav ui-segmented-tabs"/);
    assert.equal((html.match(/settings-next-local-tab ui-segmented-tab/g) || []).length, 11);
    assert.match(html, /id="settings-next-panel-plugins"[\s\S]*?data-settings-next-plugin-tab="core">Core/);
    assert.match(html, /id="settings-next-plugin-list"[\s\S]*id="settings-next-plugin-detail"/);
    assert.doesNotMatch(html, /data-settings-next-plugins-refresh/);
    const pluginsScript = read('ui/scripts/features/settings/plugins.js');
    assert.doesNotMatch(pluginsScript, /현재 실행 중인 작업/);
    assert.match(pluginsScript, /async function settingsNextPluginsLoad\(\) \{\s*if \(settingsNextPluginsState\.loading\) return/);
    assert.doesNotMatch(html, /settings-next-tab-publishing|settings-next-panel-publishing/);
    assert.match(html, /id="settings-next-panel-app"[\s\S]*?aria-label="앱 설정"/);
    assert.doesNotMatch(html, /settings-next-app-panel-notifications|settings-next-app-notification-form/);
    assert.match(html, /<h2>앱 운영 설정<\/h2>/);
    assert.match(html, /data-settings-next-external-scope="telegram"/);
    assert.match(html, /id="settings-next-telegram-inbound-enabled"/);
    assert.match(html, /data-settings-next-external-scope="mcp"/);
    assert.match(html, /id="settings-next-mcp-remote-token"[^>]*type="password"/);
    assert.match(html, /id="settings-next-app-input-form"/);
    assert.match(html, /id="settings-next-typing-speed"/);
    assert.match(html, /id="settings-next-typing-sample-output"/);
    assert.doesNotMatch(html, /settings-next-typing-sample-test/);
    assert.match(html, /id="settings-next-app-general-form"/);
    assert.match(html, /id="settings-next-listen-host"/);
    assert.match(html, /id="settings-next-listen-port"/);
    assert.match(html, /data-settings-next-update-action="check"/);
    assert.match(html, /data-settings-next-update-action="force"/);
    assert.match(html, /id="settings-next-telegram-delivery-enabled"[^>]*data-settings-next-delivery-toggle="telegram"/);
    assert.match(html, /id="settings-next-slack-delivery-enabled"[^>]*data-settings-next-delivery-toggle="slack"/);
    assert.match(html, /class="page-widget-area"/);
    assert.match(
        html,
        /settings-next-panel-lead[\s\S]*?settings-next-local-nav-row[\s\S]*?settings-next-core-panel-content/
    );
    assert.match(html, /id="settings-next-google-sheet-url"/);
    assert.match(html, /id="settings-next-google-sheet-url" type="hidden"/);
    assert.doesNotMatch(html, /id="settings-next-google-sheet-label"|연결된 Spreadsheet/);
    assert.match(html, /id="settings-next-google-sheet-name">연결된 파일 없음/);
    assert.match(html, /id="settings-next-google-sheet-create"[^>]*>새 파일 생성<\/button>/);
    assert.match(html, /id="settings-next-google-sheet-pick"[^>]*>기존 파일 선택<\/button>/);
    assert.match(script, /pickerButton\.textContent = canCancel \? '인증 취소' : \(transitionNeeded \? '전환' : '기존 파일 선택'\)/);
    assert.match(script, /createButton\.classList\.toggle\('primary', !transitionNeeded\)/);
    assert.match(script, /pickerButton\.classList\.toggle\('primary', transitionNeeded\)/);
    assert.doesNotMatch(script, /settings-next-google-sheet-label|전환할 기존 Spreadsheet/);
    assert.match(script, /기존 방식으로 연결된 Spreadsheet/);
    assert.match(script, /openButton\.textContent = migrationNeeded \? '기존 파일 열기 ↗' : '열기 ↗'/);
    assert.match(script, /기존 연결을 전환해 주세요\. 기존 Spreadsheet를 다시 선택해도 파일 내용은 바뀌지 않습니다\./);
    assert.match(script, /sheetAccessible \? '연결됨' : \(sheetFailed \? '연결 확인 실패' : \(hasSheetUrl \? '연결 확인 필요' : '연결 필요'\)\)/);
    assert.doesNotMatch(script, /접근 가능|접근 확인 실패|접근 확인 필요/);
    assert.doesNotMatch(script, /Google Picker를 진행해 주세요/);
    assert.match(style, /\.settings-next-sheet-actions\s*\{[^}]*justify-content:\s*flex-end/);
    assert.match(style, /\.settings-next-sheet-connection\s*\{\s*margin-block-start:\s*var\(--ui-space-1\)/);
    assert.match(html, /id="settings-next-open-google-sheet"[^>]*>열기 ↗<\/button>/);
    assert.match(html, /콘텐츠를 저장할 Spreadsheet를 연결합니다\./);
    assert.match(html, /id="settings-next-google-sheet-authorized-id"/);
    assert.match(html, /id="settings-next-google-sheet-migration"/);
    assert.doesNotMatch(html, /<h3>Google 계정<\/h3>|settings-next-google-connect|settings-next-google-test/);
    assert.match(html, /id="settings-next-content-status"[^>]*>확인 필요/);
    assert.match(html, /id="settings-next-naver-id"/);
    assert.match(html, /id="settings-next-wordpress-url"/);
    assert.match(html, /id="settings-next-wordpress-password-visibility"[^>]*aria-label="새 애플리케이션 비밀번호 표시"/);
    assert.match(html, /id="settings-next-wordpress-password-hint"/);
    assert.match(html, /aria-label="블로그 발행 채널 준비 상태"/);
    assert.match(html, /settings-next-naver-readiness/);
    assert.match(html, /settings-next-wordpress-readiness/);
    assert.match(html, /aria-label="사이트 호스팅 준비 상태"/);
    assert.match(html, /settings-next-cloudflare-readiness/);
    assert.match(html, /data-settings-card-target="settings-next-cloudflare-card"/);
    assert.match(html, /<a class="ui-text-action" href="https:\/\/bit\.ly\/3TM7hsk" target="_blank" rel="noopener noreferrer">CF 연결 방법 보기/);
    assert.equal((html.match(/data-settings-card-target=/g) || []).length, 14);
    assert.match(html, /data-settings-card-target="settings-next-naver-form"/);
    assert.match(html, /data-settings-card-target="settings-next-wordpress-form"/);
    assert.doesNotMatch(html, /settings-next-ai-local-tab/);
    assert.match(html, /settings-next-ai-text-form/);
    assert.match(html, /settings-next-ai-image-form/);
    assert.match(html, /settings-next-ai-chat-form/);
    assert.match(html, /사용할 AI 모델을 관리합니다\. 글쓰기와 보조 작업은 작업에 맞춰 품질과 속도를 자동 조절합니다\./);
    assert.doesNotMatch(html, /settings-next-ai-reasoning-note|짧은 작업은 빠르게, 본문 작성과 분석은 완성도를 우선/);
    assert.match(html, /class="tooltip-container settings-next-ai-reasoning-help" tabindex="0"/);
    assert.match(html, /aria-describedby="settings-next-ai-reasoning-help-text"/);
    assert.match(html, /id="settings-next-ai-reasoning-help-text" role="tooltip">제목·댓글·해시태그 같은 짧은 작업은 속도를/);
    assert.doesNotMatch(html, /settings-next-writing-local-tab/);
    assert.match(html, /id="settings-next-writing-form"/);
    assert.match(html, /data-settings-card-target="settings-next-writing-voice-card"/);
    assert.match(html, /data-settings-card-target="settings-next-writing-structure-card"/);
    assert.match(html, /data-settings-card-target="settings-next-writing-image-card"/);
    assert.match(html, /class="ui-settings-shortcut-card"[^>]*data-settings-card-target="settings-next-writing-reference-card"/);
    assert.match(html, /class="ui-settings-shortcut-card"[^>]*data-settings-card-target="settings-next-writing-preview-card"/);
    assert.match(html, /class="ui-settings-field-grid settings-next-writing-field-grid--three"/);
    assert.doesNotMatch(html, /settings-writing-profile-kind|settings-next-writing-strategy/);
    assert.match(html, /글 작성 전략은 실제 글을 쓸 때 선택합니다/);
    assert.match(html, /data-settings-next-extras-tab="social">SNS 배포/);
    assert.match(html, /data-settings-next-extras-tab="messaging">메시지·알림/);
    assert.match(html, /data-settings-next-extras-tab="links">링크 단축/);
    assert.match(html, /data-settings-next-optional-scope="buffer"/);
    assert.match(html, /data-settings-next-optional-scope="telegram"/);
    assert.match(html, /data-settings-next-optional-scope="slack"/);
    assert.match(html, /data-settings-next-optional-scope="bitly"/);
    assert.match(html, /data-settings-next-optional-scope="sns-distribution"/);
    assert.match(html, /<h3>Buffer 연결<\/h3>/);
    assert.match(html, /<h3>블로그 자동 공유<\/h3>/);
    assert.match(html, /id="settings-next-buffer-publishing-picker"/);
    assert.doesNotMatch(html, /settings-next-buffer-workspace-summary|settings-next-buffer-organization-field|settings-next-sns-workspace-control/);
    assert.match(html, /id="settings-next-sns-distribution-enabled"/);
    assert.match(html, /id="settings-next-sns-distribution-save"[^>]*>저장/);
    assert.match(html, /id="settings-next-sns-source-naver"/);
    assert.match(html, /id="settings-next-sns-source-wordpress"/);
    assert.doesNotMatch(html, /settings-next-telegram-enabled|settings-next-slack-enabled/);
    const secrets = read('ui/scripts/features/settings/secrets.js');
    const optionalServices = read('ui/scripts/features/settings/optional-services.js');
    const externalConnections = read('ui/scripts/features/settings/external-connections.js');
    const appGeneral = read('ui/scripts/features/settings/app-general.js');
    const appInput = read('ui/scripts/features/settings/app-input.js');
    const settingsCardStyles = read('ui/styles/patterns/settings-card.css');
    const settingsNextStyles = read('ui/styles/features/settings-next.css');
    assert.match(secrets, /function syncSettingsNextSecretRegistration/);
    assert.match(optionalServices, /syncSettingsNextSecretRegistration/);
    assert.match(optionalServices, /scope === 'sns-distribution'/);
    assert.match(optionalServices, /function settingsNextLoadBufferWorkspaces/);
    assert.match(optionalServices, /BufferPublishingPicker\.render\(pickerRoot,\s*\{[\s\S]*?workspace: 'settings-next-buffer-organization'[\s\S]*?refresh: 'settings-next-buffer-workspaces-load'[\s\S]*?channels: 'settings-next-buffer-channel-list'/);
    assert.match(optionalServices, /maxChannels:\s*3/);
    assert.match(optionalServices, /const selectedBlogs = new Set\(Array\.isArray\(fields\.SNS_SOURCE_BLOGS\)[\s\S]*?input\.checked = selectedBlogs\.has\(source\)/);
    assert.match(optionalServices, /BUFFER_CHANNELS: resolvedOrganizationId === previousOrganizationId[\s\S]*?settingsNextOptionalState\.fields\.BUFFER_CHANNELS/);
    assert.match(optionalServices, /settingsNextOptionalSecretConfigured\('buffer'\)[\s\S]*?settingsNextLoadBufferWorkspaces\(\)/);
    assert.match(optionalServices, /function settingsNextSnsDistributionValuesSnapshot/);
    assert.match(optionalServices, /save\.disabled = !connected \|\| saving \|\| !hasChanges/);
    assert.match(optionalServices, /\['저장됨', 'success'\]/);
    assert.match(optionalServices, /\['변경됨', 'warning'\]/);
    assert.doesNotMatch(optionalServices, /setUiSettingsCardFooterDetail\('settings-next-sns-distribution-footer-detail', '저장했습니다\.'/);
    assert.match(optionalServices, /BUFFER_CONNECTION_VERIFICATION/);
    assert.match(optionalServices, /function settingsNextRenderBufferVerificationDetail/);
    assert.match(optionalServices, /최근 연결 확인됨/);
    assert.match(optionalServices, /workspacesLoaded/);
    assert.match(optionalServices, /const actionLabel = scope === 'sns-distribution' \? '저장' : '연결 확인'/);
    assert.match(externalConnections, /postJson\('\/api\/v1\/settings\/external-connections'/);
    assert.match(externalConnections, /TELEGRAM_INBOUND_ENABLED/);
    assert.match(externalConnections, /MCP_REMOTE_AUTH_TOKEN/);
    assert.match(appInput, /\/api\/v1\/settings\/app-input/);
    assert.match(appInput, /settingsNextRunTypingSample/);
    assert.match(appInput, /repeat >= 3/);
    assert.match(appInput, /settingsNextMarkScopeDirty\('app-input'\)/);
    assert.match(appInput, /'변경됨', 'warning'/);
    assert.match(externalConnections, /settingsNextExternalState\.loaded/);
    assert.match(appGeneral, /postJson\('\/api\/v1\/settings\/app-general'/);
    assert.match(appGeneral, /setUiSettingsCardFooterDetail\('settings-next-app-general-footer-detail'/);
    assert.match(appGeneral, /checkUpdate\(true, force\)/);
    assert.match(read('ui/scripts/features/settings/card.js'), /function setUiSettingsCardFooterDetail/);
    assert.match(read('ui/scripts/features/settings/card.js'), /element\.dataset\.tone = tone/);
    assert.match(html, /id="settings-next-buffer-footer-detail" class="ui-settings-card-footer-detail" hidden[\s\S]*?class="ui-settings-card-footer-actions"/);
    assert.match(html, /class="ui-settings-card-heading-side ui-settings-card-heading-stack"><div class="ui-settings-card-heading-tools"><a class="ui-text-action" href="https:\/\/bit\.ly\/4ySi4R6" target="_blank" rel="noopener noreferrer">가이드 보기 <span aria-hidden="true">↗<\/span><\/a><span id="settings-next-telegram-status"/);
    assert.match(html, /id="settings-next-telegram-feedback" class="ui-settings-card-feedback ui-settings-card-inline-feedback" data-hide-when-empty="true" role="status" aria-live="polite" hidden/);
    assert.doesNotMatch(html, /settings-next-telegram-footer-detail/);
    assert.match(read('ui/scripts/features/settings/card.js'), /function setUiSettingsCardTransientFeedback[\s\S]*durationMs = 4500/);
    assert.match(read('ui/scripts/features/settings/optional-services.js'), /setUiSettingsCardTransientFeedback\('settings-next-telegram-feedback'/);
    assert.match(html, /id="settings-next-slack-footer-detail" class="ui-settings-card-footer-detail" hidden[\s\S]*?class="ui-settings-card-footer-actions"/);
    assert.match(html, /id="settings-next-bitly-footer-detail" class="ui-settings-card-footer-detail" hidden[\s\S]*?class="ui-settings-card-footer-actions"/);
    assert.match(settingsCardStyles, /\.ui-settings-card > \.ui-settings-card-heading \+ \*/);
    assert.match(settingsCardStyles, /\.ui-settings-card-footer-detail\[data-tone="danger"\]/);
    assert.match(settingsCardStyles, /--ui-settings-card-heading-body-gap/);
    assert.doesNotMatch(settingsNextStyles, /\.settings-next-ai-card\s*\{\s*gap:/);
});

test('Settings Beta controller applies scoped changes seamlessly and protects pending local changes', () => {
    const script = read('ui/scripts/features/settings/shell.js');
    const spreadsheetConnection = read('ui/scripts/features/settings/spreadsheet-connection.js');
    const spreadsheetScript = `${script}\n${spreadsheetConnection}`;
    const aiScript = read('ui/scripts/features/settings/ai-model-roles.js');
    const writingScript = read('ui/scripts/features/settings/writing-defaults.js');
    const appInputScript = read('ui/scripts/features/settings/app-input.js');
    const optionalServices = read('ui/scripts/features/settings/optional-services.js');
    const tabNavigation = read('ui/scripts/foundation/tab-navigation.js');
    const navigation = read('ui/scripts/shell/navigation.js');
    const lifecycle = read('ui/scripts/shell/lifecycle.js');
    const composed = createJsCompositionRuntime({ fs, path }).composeJsFile({ uiRoot }).js;

    assert.match(script, /postJson\('\/api\/v1\/settings\/core-connections', \{ scope, values \}\)/);
    assert.doesNotMatch(script, /postJson\('\/api\/v1\/settings\/major'/);
    assert.match(tabNavigation, /ArrowLeft.*ArrowRight.*Home.*End/s);
    assert.match(script, /handleUiTabNavigationKeydown/);
    assert.match(script, /const SETTINGS_NEXT_APP_TABS = Object\.freeze\(\['external', 'input', 'general', 'appearance'\]\)/);
    assert.match(script, /function settingsNextActivateAppTab\(tabName\)/);
    assert.match(script, /selector: '\[data-settings-next-app-tab\]'/);
    assert.match(optionalServices, /function settingsNextOptionalToggleDelivery\(scope, input\)/);
    assert.doesNotMatch(script, /function settingsNextHandleTabKeydown/);
    assert.match(script, /settingsNextHasValidSheetUrl/);
    assert.match(spreadsheetScript, /settingsNextSheetVerification\?\.spreadsheetId === sheetId/);
    assert.match(spreadsheetScript, /settingsNextSheetVerification = \{ spreadsheetId: fileId, success: true, title: verifiedTitle \}/);
    assert.match(spreadsheetScript, /function settingsNextWaitForGoogleFlow\(flowId\)/);
    assert.match(spreadsheetScript, /google-oauth\/flows\/\$\{encodeURIComponent\(flowId\)\}\/open/);
    assert.match(spreadsheetScript, /function settingsNextCancelGoogleFlow\(\)/);
    assert.match(spreadsheetScript, /google-oauth\/flows\/\$\{encodeURIComponent\(flowId\)\}\/cancel/);
    assert.doesNotMatch(spreadsheetScript, /window\.open\(data\.authUrl, 'google-sheet-picker'/);
    assert.match(script, /settingsNextBusyScopes\.has\('naver'\)/);
    assert.match(script, /settingsNextBusyScopes\.has\('wordpress'\)/);
    assert.match(script, /button\.hidden = loggedIn && !dirty/);
    assert.match(script, /login\.hidden = valid && !settingsNextDirtyScopes\.has\('naver'\)/);
    assert.match(script, /settingsNextSetScopeFeedback\('naver'/);
    assert.match(script, /settingsNextSetScopeFeedback\('wordpress'/);
    assert.match(script, /입력값은 반영되었습니다/);
    assert.match(script, /아이디는 반영되었습니다/);
    assert.doesNotMatch(script, /저장하고|저장됨|저장되지 않은/);
    assert.doesNotMatch(script, /save-status/);
    assert.match(script, /WORDPRESS_APP_PASSWORD_CONFIGURED/);
    assert.match(script, /비밀번호 등록됨/);
    assert.doesNotMatch(script, /enteredPassword \|\| String\(settingsNextMajorFields\.WORDPRESS_APP_PASSWORD/);
    assert.match(script, /void settingsNextLoadStatuses\(\{ force: true \}\)/);
    assert.doesNotMatch(script, /await settingsNextLoadStatuses\(\{ force: true \}\)/);
    assert.match(script, /connected: state === 'connected'/);
    assert.match(script, /settingsNextSheetVerification/);
    assert.match(script, /'settings-next-content-status'/);
    assert.doesNotMatch(script, /connected: state === 'connected' \|\| state === 'configured'/);
    assert.match(navigation, /confirmDiscardUnsavedSettingsNext/);
    assert.match(script, /discardAllDirtySettingsNextChanges\(\)/);
    assert.doesNotMatch(script, /discardAllDirtySettingsNextChanges\(\);[\s\S]{0,120}await loadSettingsNext/);
    assert.match(lifecycle, /hasPendingSettingsNextChanges/);
    assert.equal((composed.match(/function initSettingsNext\s*\(/g) || []).length, 1);
    assert.match(aiScript, /postJson\('\/api\/v1\/settings\/ai-roles', \{ scope: role, values \}\)/);
    assert.match(aiScript, /postJson\('\/api\/v1\/settings\/ai-roles\/test', \{ scope: role \}\)/);
    assert.doesNotMatch(aiScript, /postJson\('\/api\/v1\/settings\/test-ai-model/);
    assert.match(aiScript, /serverVerification\[role\]\?\.trusted === true/);
    assert.match(aiScript, /function settingsNextAiCaptureVerifiedSnapshot\(role, values = \{\}\)/);
    assert.match(aiScript, /function settingsNextAiVerifiedSnapshotMatches\(role\)/);
    assert.match(aiScript, /function settingsNextAiCaptureHistorySnapshots\(role, history = \[\]\)/);
    assert.match(aiScript, /settingsNextAiState\.verification\[role\] = stillVerified \? true : null/);
    assert.match(aiScript, /KIE validates the account, not a specific model/);
    assert.match(aiScript, /settings-next-ai-chat-source/);
    assert.doesNotMatch(aiScript, /settings-next-ai-local-tab/);
    assert.match(aiScript, /function settingsNextAiInvalidateVerification\(role\)/);
    assert.match(aiScript, /function settingsNextAiProfile\(role, provider\)/);
    assert.match(aiScript, /function settingsNextAiSetApiKeyPresentation\(role, provider\)/);
    assert.match(aiScript, /settingsNextAiCaptureDraft\(role, event\.target\.dataset\.activeProvider\)/);
    assert.match(aiScript, /role === 'text'[\s\S]*settingsNextAiSyncChatSource\(\)/);
    assert.match(aiScript, /settingsNextMarkScopeDirty\(`ai-\$\{role\}`\)/);
    assert.match(aiScript, /settingsNextClearScopeDirty\(`ai-\$\{role\}`\)/);
    const saveProceed = read('ui/scripts/features/settings/save-proceed.js');
    assert.match(saveProceed, /'ai-text': '글쓰기 모델'/);
    assert.match(saveProceed, /function saveAllDirtySettingsNext\(\)/);
    assert.match(saveProceed, /function discardAllDirtySettingsNextChanges\(\)/);
    assert.match(aiScript, /function settingsNextAiDiscardRoleChanges\(role\)/);
    assert.match(writingScript, /function settingsNextWritingDiscardChanges\(\)/);
    assert.match(appInputScript, /function settingsNextAppInputDiscardChanges\(\)/);
    assert.match(saveProceed, /function saveDirtySettingsNextScope\(scope\)/);
    assert.match(saveProceed, /function confirmAppQuitWithUnsavedChanges\(\)/);
    assert.match(saveProceed, /function settingsNextDirtyLabels\(\)/);
    assert.match(script, /showUiThreeWayChoice\(/);
    assert.match(aiScript, /function settingsNextPersistAiRole\(role, values\)/);
    assert.match(aiScript, /function settingsNextAiHasSelectedModel\(values\)/);
    assert.match(aiScript, /if \(selected\) return \{ readiness: 'API Key 필요'/);
    assert.doesNotMatch(aiScript, /settingsNextAiValidateValues[\s\S]{0,500}settingsNextAiHasConfiguredKey/);
    assert.match(aiScript, /api_key_configured/);
    assert.match(aiScript, /settingsNextAiSetFeedback\(role\)/);
    assert.match(aiScript, /root\.addEventListener\('input', invalidate\)/);
    assert.match(aiScript, /event\.target\.matches\('\[data-ai-field="provider"\]'\)/);
    assert.match(writingScript, /fetchJson\('\/api\/v1\/settings\/writing-profile'\)/);
    assert.match(writingScript, /putJson\('\/api\/v1\/settings\/writing-profile'/);
    assert.match(writingScript, /active_profile: 'custom'/);
    assert.match(writingScript, /const strategy = settingsNextWritingDraft\?\.common\?\.writing_strategy/);
    assert.doesNotMatch(writingScript, /writing_strategy\s*=\s*settingsNextWritingValue/);
    assert.match(writingScript, /settingsNextMarkScopeDirty\('writing'\)/);
    assert.match(writingScript, /settingsNextClearScopeDirty\('writing'\)/);
    assert.match(saveProceed, /writing: '글쓰기 기본값'/);
});

test('Settings Beta styling consumes semantic design tokens only', () => {
    const css = read('ui/styles/features/settings-next.css');
    const tabs = read('ui/styles/patterns/tab-navigation.css');
    const cards = read('ui/styles/patterns/settings-card.css');
    const styles = `${tabs}\n${cards}\n${css}`;

    assert.doesNotMatch(styles, /#[0-9a-f]{3,8}|rgba?\(/i);
    assert.doesNotMatch(styles, /!important\b/);
    assert.doesNotMatch(styles, /var\(--(?:brand|surface|text-main|text-muted|line|danger|warning|success)\)/);
    assert.match(tabs, /\.ui-top-tabs/);
    assert.match(tabs, /\.ui-segmented-tabs/);
    assert.match(styles, /var\(--ui-action-primary-soft\)/);
    assert.match(styles, /var\(--ui-focus-ring\)/);
    assert.match(styles, /prefers-reduced-motion/);
});

test('Blog Beta and Settings Beta use the same shared tab patterns', () => {
    const blog = read('ui/partials/views/blog-next.html');
    const settings = read('ui/partials/views/settings-next.html');

    [blog, settings].forEach((html) => {
        assert.match(html, /ui-top-tabs/);
        assert.match(html, /ui-top-tab/);
        assert.match(html, /ui-segmented-tabs/);
        assert.match(html, /ui-segmented-tab/);
    });

    const blogFeatureCss = [
        'ui/styles/features/continuous-publishing.css',
        'ui/styles/features/blog-next-panel-anatomy.css',
        'ui/styles/features/continuous-publishing-usability.css'
    ].map(read).join('\n');
    assert.doesNotMatch(blogFeatureCss, /\.blog-next-tabs\s*\{/);
    assert.doesNotMatch(blogFeatureCss, /\.blog-next-tab-btn\s*\{/);
    assert.doesNotMatch(blogFeatureCss, /\.blog-next-segmented-nav\s*\{/);
    assert.doesNotMatch(blogFeatureCss, /\.blog-next-management-tab\s*\{/);
});

test('Blog Beta and Settings Beta use one shared keyboard tab controller', () => {
    const app = read('ui/app.js');
    const shared = read('ui/scripts/foundation/tab-navigation.js');
    const blogShell = read('ui/scripts/features/blog/shell.js');
    const blogQueue = `${read('ui/scripts/features/blog/quick-queue.js')}\n${read('ui/scripts/features/blog/queue-management.js')}`;
    const settings = read('ui/scripts/features/settings/shell.js');

    assert.match(app, /@include scripts\/foundation\/tab-navigation\.js/);
    assert.match(shared, /function handleUiTabNavigationKeydown/);
    [blogShell, blogQueue, settings].forEach((script) => assert.match(script, /handleUiTabNavigationKeydown/));
    assert.doesNotMatch(blogShell, /function handleBlogNextTabKeydown|function handleBlogNextInputModeKeydown/);
    assert.doesNotMatch(settings, /function settingsNextHandleTabKeydown/);
});

test('Blog Beta and Settings Beta compose the same generic widget slot partial', () => {
    const blogSource = read('ui/partials/views/blog-next.html');
    const settingsSource = read('ui/partials/views/settings-next.html');
    const widget = read('ui/partials/views/shared/page-widget-area.html');
    const widgetStyles = read('ui/styles/components/widget-slot.css');
    const widgetPackageStyles = read('packages/plugins/core/focus-clock/ui/styles.css');
    const dashboardStyles = read('ui/styles/features/dashboard.css');

    assert.match(widget, /class="page-widget-slot" data-widget-slot="app\.header\.trailing"/);
    assert.match(widget, /data-global-publishing-status/);
    assert.match(blogSource, /@include shared\/page-widget-area\.html/);
    assert.match(settingsSource, /@include shared\/page-widget-area\.html/);
    assert.doesNotMatch(blogSource, /<div class="page-widget-slot"/);
    assert.doesNotMatch(settingsSource, /<div class="page-widget-slot"/);
    assert.match(widgetStyles, /\.page-widget-slot\s*\{/);
    assert.match(widgetPackageStyles, /\.clock-display\s*\{/);
    assert.doesNotMatch(dashboardStyles, /\.page-widget-slot\s*\{/);
    assert.doesNotMatch(dashboardStyles, /(^|\n)\.clock-display\s*\{/);
});

test('Settings Beta cards use one status, one feedback surface, and action-only footers', () => {
    const html = read('ui/partials/views/settings-next.html');
    const actions = read('ui/styles/patterns/actions.css');
    const featureStyles = read('ui/styles/features/settings-next.css');
    const cardStyles = read('ui/styles/patterns/settings-card.css');
    const aiScript = read('ui/scripts/features/settings/ai-model-roles.js');

    assert.match(actions, /button\.ui-danger-action/);
    assert.doesNotMatch(html, /settings-next-google-disconnect" class="ghost ui-danger-action"/);
    assert.match(html, /settings-next-naver-logout" class="ghost ui-danger-action"/);
    assert.match(html, /settings-next-google-sheet-create[\s\S]*settings-next-google-sheet-pick/);
    assert.match(html, /settings-next-naver-status[\s\S]*settings-next-naver-detail[\s\S]*settings-next-naver-feedback[\s\S]*ui-settings-card-footer[\s\S]*settings-next-naver-logout[\s\S]*settings-next-naver-login/);
    assert.match(html, /settings-next-wordpress-status[\s\S]*settings-next-wordpress-feedback[\s\S]*ui-settings-card-footer[\s\S]*settings-next-wordpress-save/);
    assert.equal((html.match(/class="settings-next-completion-group"/g) || []).length, 2);
    assert.equal((html.match(/id="settings-next-(?:google|content|naver|wordpress)-feedback"/g) || []).length, 3);
    assert.doesNotMatch(html, /settings-next-channel-summary/);
    assert.doesNotMatch(html, /settings-next-(?:content|naver|wordpress)-save-status/);
    assert.doesNotMatch(featureStyles, /settings-next-save-status/);
    assert.doesNotMatch(html, />[^<]*저장하고[^<]*<\/button>/);
    assert.doesNotMatch(html, /저장됨/);
    assert.equal((html.match(/class="ui-settings-card(?:\s|")/g) || []).length, 25);
    assert.equal((html.match(/class="ui-settings-readiness-card"/g) || []).length, 9);
    assert.equal((html.match(/class="ui-settings-summary-card"/g) || []).length, 3);
    assert.match(cardStyles, /\.ui-settings-card\s*\{/);
    assert.match(cardStyles, /\.ui-settings-card-footer\s*\{/);
    assert.match(cardStyles, /\.ui-settings-readiness-card\s*\{/);
    assert.match(cardStyles, /\.ui-settings-summary-card/);
    assert.match(cardStyles, /\.ui-settings-shortcut-card/);
    assert.match(featureStyles, /\.settings-next-writing-shortcuts\s*\{[\s\S]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
    assert.match(featureStyles, /\.settings-next-writing-field-grid--three\s*\{[\s\S]*grid-template-columns: repeat\(3, minmax\(0, 1fr\)\)/);
    assert.match(cardStyles, /\.ui-settings-field\s*\{[\s\S]*font-size: var\(--ui-type-label-size\)/);
    assert.match(cardStyles, /\.ui-settings-field small\s*\{/);
    assert.match(cardStyles, /\.ui-settings-field-grid\s*\{/);
    assert.match(cardStyles, /\.ui-settings-choice-group legend\s*\{[\s\S]*font-size: var\(--ui-type-label-size\)/);
    assert.match(cardStyles, /\.ui-settings-choice-group label\s*\{[\s\S]*font-size: var\(--ui-type-label-size\)/);
    assert.match(html, /class="ui-settings-choice-group"><legend class="visually-hidden">모델 선택<\/legend>/);
    assert.match(html, /class="ui-settings-card settings-next-ai-card settings-next-ai-choice-card" id="settings-next-ai-chat-form"/);
    assert.match(html, /class="settings-next-ai-choice-body"/);
    assert.match(featureStyles, /\.settings-next-ai-choice-card\s*\{[\s\S]*?--ui-settings-card-heading-body-gap: var\(--ui-space-4\)/);
    assert.match(featureStyles, /\.settings-next-ai-choice-body\s*\{[\s\S]*?gap: var\(--ui-space-2\)/);
    assert.match(aiScript, /settingsNextAiModelLabel\('text', writing\.provider, writing\.presetCode, writing\.name\)/);
    assert.match(aiScript, /`현재 글쓰기 모델 · \$\{writingLabel\}`/);
    assert.doesNotMatch(featureStyles, /settings-next-ai-source/);
    assert.match(html, /class="ui-settings-field-grid"/);
    assert.doesNotMatch(html, /settings-next-field(?:-grid|-wide)?/);
    assert.doesNotMatch(featureStyles, /\.settings-next-field(?:-grid|-wide)?\b/);
    assert.match(cardStyles, /\.ui-settings-card\s*\{[\s\S]*gap: var\(--ui-space-1\)/);
    assert.match(cardStyles, /\.ui-settings-card-footer\s*\{[\s\S]*margin-block-start: calc\(var\(--ui-space-1\) \* -1\)/);
    assert.doesNotMatch(featureStyles, /\.settings-next-section\s*\{/);
    assert.doesNotMatch(featureStyles, /\.settings-next-readiness-item\s*\{/);
    assert.equal((html.match(/data-settings-next-refresh/g) || []).length, 3);
    assert.equal((html.match(/class="ui-refresh-action-icon settings-next-refresh"/g) || []).length, 3);
    assert.doesNotMatch(html, />상태 새로고침<\/button>/);
    assert.equal((html.match(/aria-busy="false"/g) || []).length, 23);
    assert.match(html, /id="settings-next-load-feedback"[^>]*role="status"[^>]*aria-live="polite"/);
});

test('Settings Beta shows operation loading only on the initiating action', () => {
    const script = read('ui/scripts/features/settings/shell.js');
    const styles = read('ui/styles/patterns/settings-card.css');
    const shared = read('ui/scripts/features/settings/card.js');
    const app = read('ui/app.js');

    assert.match(script, /button\.textContent = busy \? '연결 확인 중\.\.\.' : '연결 확인'/);
    assert.match(script, /busyAction === 'login' \? '로그인 중\.\.\.' : '로그인'/);
    assert.match(script, /busyAction === 'logout' \? '로그아웃 중\.\.\.' : '로그아웃'/);
    assert.doesNotMatch(script, /SetScopeFeedback\([^\n]*확인 중/);
    assert.doesNotMatch(script, /SetFeedback\('settings-next-wordpress-feedback',\s*'[^']*확인하고 있습니다/);
    assert.doesNotMatch(script, /연결을 확인했습니다\.|로그인했습니다\.|로그아웃했습니다\.|연동 성공/);
    assert.match(styles, /\.ui-settings-card-feedback\s*\{[\s\S]*min-block-size[\s\S]*white-space: nowrap/);
    assert.match(read('ui/scripts/features/settings/secrets.js'), /function initOpaqueSettingsSecretToggles/);
    assert.match(app, /@include scripts\/features\/settings\/card\.js/);
    assert.match(app, /@include scripts\/features\/settings\/optional-services\.js/);
    assert.match(shared, /function initUiSettingsCardPattern/);
    assert.match(shared, /data-settings-card-target/);
    assert.match(shared, /function scrollUiSettingsTargetIntoView/);
    assert.match(shared, /function prepareUiSettingsTargetScrollSpace/);
    assert.match(shared, /target\.scrollIntoView\(\{ behavior: reduceMotion \? 'auto' : 'smooth', block: 'center', inline: 'nearest' \}\)/);
    assert.match(shared, /void scrollUiSettingsTargetIntoView\(target\)/);
    assert.doesNotMatch(shared, /target\.scrollIntoView\(\{ behavior: 'smooth', block: 'start' \}\)/);
    assert.doesNotMatch(script, /function settingsNextJumpToConfiguration/);
});

test('settings card headings reserve a right-side slot for help links', () => {
    const pattern = read('ui/styles/patterns/settings-card.css');

    assert.match(pattern, /\.ui-settings-card-heading-side\s*\{[^}]*display:\s*flex;/s);
    assert.match(pattern, /\.ui-settings-card-heading-side\s*\{[^}]*gap:\s*var\(--ui-space-2\);/s);
});

test('writing model card links to its setup guide inside Help', () => {
    const view = read('ui/partials/views/settings-next.html');
    const help = read('ui/partials/views/help.html');
    const guideUrl = 'https://m.blog.naver.com/amadejjs/224368506082';

    assert.match(view, /id="settings-next-ai-text-form"[\s\S]*?class="ui-settings-card-heading-side"[\s\S]*?data-help-guide-url="https:\/\/m\.blog\.naver\.com\/amadejjs\/224368506082"/);
    assert.match(help, new RegExp(`href="${guideUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`));
});

test('spreadsheet card links to its setup guide inside Help', () => {
    const view = read('ui/partials/views/settings-next.html');
    const help = read('ui/partials/views/help.html');
    const guideUrl = 'https://m.blog.naver.com/amadejjs/224367369056';

    assert.match(view, /id="settings-next-content-form"[\s\S]*?class="ui-settings-card-heading-side"[\s\S]*?data-help-guide-url="https:\/\/m\.blog\.naver\.com\/amadejjs\/224367369056"/);
    assert.match(help, new RegExp(`href="${guideUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`));
});

test('publishing channel cards link to their setup guides inside Help', () => {
    const view = read('ui/partials/views/settings-next.html');
    const help = read('ui/partials/views/help.html');

    for (const guideUrl of [
        'https://m.blog.naver.com/amadejjs/224364560786',
        'https://m.blog.naver.com/amadejjs/224364876173'
    ]) {
        assert.match(view, new RegExp(`data-help-guide-url="${guideUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`));
        assert.match(help, new RegExp(`href="${guideUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`));
    }
});
