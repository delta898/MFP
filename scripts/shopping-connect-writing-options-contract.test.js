const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const repoRoot = path.resolve(__dirname, '..');
const read = (relativePath) => fs.readFileSync(path.join(repoRoot, relativePath), 'utf8');

test('shopping quick writing keeps direction visible and moves optional settings into disclosures', () => {
  const view = read('ui/partials/views/shopping.html');
  const directionIndex = view.indexOf('id="shopping-quick-instruction"');
  const writingIndex = view.indexOf('id="shopping-quick-writing-settings"');
  const publishIndex = view.indexOf('id="shopping-step-publish"');

  assert.ok(directionIndex >= 0 && writingIndex > directionIndex && publishIndex > writingIndex);
  assert.match(view, /id="shopping-quick-writing-strategy"[\s\S]*value="search"[\s\S]*value="discovery"/);
  assert.match(view, /id="shopping-quick-content-focus"[\s\S]*value="auto"[\s\S]*value="product_intro"[\s\S]*value="comparison"[\s\S]*value="usage"/);
  assert.match(view, /id="shopping-publish-settings-slot"/);
  const workspace = read('ui/scripts/features/shopping/manuscript-workspace.js');
  assert.match(workspace, /getElementById\('blog-next-publish-settings'\)/);
  assert.match(workspace, /source\.cloneNode\(true\)/);
  assert.match(workspace, /'blog-next-target-naver': 'shopping-quick-target-naver'/);
  assert.match(workspace, /'blog-next-target-wordpress': 'shopping-quick-target-wordpress'/);
  assert.match(workspace, /\[data-blog-next-site-target\]/);
  assert.doesNotMatch(view.slice(0, view.indexOf('id="shopping-tab-batch"')), /\sstyle=|\sonchange=/);
});

test('shopping writing choices are carried from UI request through storage into generation', () => {
  const controller = read('ui/scripts/features/legacy-actions-controllers.js');
  const publishRuntime = read('src/adapters/ui/shopping/publishing/quick-publish-handler.js');
  const sheetOptions = read('src/adapters/storage/google-sheets/publish-options.js');
  const contentRuntime = read('src/adapters/ui/content/content-api/action-handlers.js');
  const shoppingManager = read('src/applications/shopping/content-preparation/application.js');

  assert.match(controller, /writingStrategy:\s*\(document\.getElementById\('shopping-quick-writing-strategy'\)/);
  assert.match(controller, /contentFocus:\s*\(document\.getElementById\('shopping-quick-content-focus'\)/);
  assert.match(publishRuntime, /writingStrategy,\s*\n\s*contentFocus/);
  assert.match(sheetOptions, /applyStringOption\(next, 'writing_strategy', normalizeWritingStrategyOverride\(fields\.writingStrategy\)\)/);
  assert.match(sheetOptions, /applyStringOption\(next, 'content_focus', normalizeShoppingContentFocus\(fields\.contentFocus\)\)/);
  assert.match(contentRuntime, /writingStrategy,\s*\n\s*contentFocus,\s*\n\s*preScrapedData/);
  assert.match(shoppingManager, /writingStrategy:\s*runtimeOptions\.writingStrategy,\s*\n\s*contentFocus:\s*runtimeOptions\.contentFocus/);
});

test('shopping quick writing styles use semantic tokens for the new controls', () => {
  const view = read('ui/partials/views/shopping.html');
  const css = read('ui/styles/features/shopping-connect.css');

  assert.match(view, /class="blog-next-preparation-disclosure"/);
  assert.match(view, /class="blog-next-disclosure" id="shopping-quick-writing-settings"/);
  assert.match(view, /class="blog-next-ai-action-row"/);
  assert.match(view, /id="shopping-step-preview"[\s\S]*role="toolbar"/);
  assert.match(view, /class="shopping-quick-preview-icon"[\s\S]*?<svg viewBox="0 0 24 24"/);
  assert.match(css, /var\(--ui-border-default\)/);
  assert.match(css, /\.shopping-quick-preview-icon svg[\s\S]*?stroke:\s*currentColor/);
  assert.doesNotMatch(css, /--ui-control-height-lg|--ui-border-subtle/);
});

test('shopping quick writing copy describes user actions instead of internal confirmation steps', () => {
  const view = read('ui/partials/views/shopping.html');
  const previewController = read('ui/scripts/features/shopping/quick-preview.js');

  assert.match(view, />상품으로 글 만들기</);
  assert.match(view, />상품 불러오기<\/button>/);
  assert.match(view, /id="shopping-quick-product-label">상품명</);
  assert.match(view, />원고 만들기<\/button>/);
  assert.match(view, /id="shopping-manuscript-publish-btn"[^>]*>즉시 발행/);
  assert.match(view, /id="shopping-quick-result" class="blog-next-form-result" role="status"/);
  assert.doesNotMatch(view.slice(0, view.indexOf('id="shopping-tab-batch"')), /id="shopping-quick-result"[^>]*scrollable-log/);
  assert.doesNotMatch(previewController, /확인된 상품명|상품 정보 확인/);
});

test('shopping quick save mirrors Blog Beta busy feedback and completion toast', () => {
  const controller = read('ui/scripts/features/legacy-actions-controllers.js');
  const blogQueue = `${read('ui/scripts/features/blog/quick-queue.js')}\n${read('ui/scripts/features/blog/queue-management.js')}`;
  const saveStart = controller.indexOf('const saveShoppingQuickTopic');
  const publishStart = controller.indexOf('const runShoppingQuickPublish');
  const saveHandler = controller.slice(saveStart, publishStart);

  assert.match(blogQueue, /'보관 중\.\.\.'/);
  assert.match(saveHandler, /\/api\/v1\/continuous-publishing\/shopping\/topics/);
  assert.doesNotMatch(saveHandler, /runWithLiveProgress|checkPublishPrerequisites|shopping\/quick-publish/);
  assert.match(controller, /shoppingQuickSaveBtn\.textContent = busy \? '보관 중\.\.\.'/);
  assert.match(saveHandler, /title: '글감 보관 완료'/);
  assert.match(saveHandler, /const message = '글감을 보관했습니다\. 언제든 계속 작성할 수 있습니다\.'/);
  assert.match(saveHandler, /setShoppingQuickSaveBusy\(false\)/);
  assert.ok(
    saveHandler.indexOf("title: '글감 보관 완료'")
      < saveHandler.indexOf('await loadBlogShopping({ silent: true })'),
    'Sheet 저장 성공 toast는 후속 목록 갱신보다 먼저 표시해야 한다'
  );
});

test('shopping quick writing keeps deferred storage actions hidden', () => {
  const html = read('ui/partials/views/shopping.html');
  const source = read('ui/scripts/features/legacy-actions-controllers.js');

  assert.match(html, /id="shopping-quick-deferred-actions" hidden>[\s\S]*id="shopping-quick-save-btn"[\s\S]*id="shopping-quick-enqueue-btn"/);
  assert.doesNotMatch(html.match(/id="shopping-quick-deferred-actions"[\s\S]*?<\/div>/)?.[0] || '', /shopping-sheet-readiness/);
  assert.match(html, /id="shopping-step-publish"[\s\S]*id="shopping-manuscript-publish-btn"/);
  assert.match(html, /id="shopping-quick-save-btn"[^>]*>글감 보관/);
  assert.match(html, /id="shopping-quick-enqueue-btn"[^>]*>발행 대기열에 추가/);
  assert.match(source, /const enqueueShoppingQuickTopic = async/);
  assert.match(source, /action: 'enqueue'/);
});

test('shopping quick actions stay disabled until their saved input plan is actionable', () => {
  const source = read('ui/scripts/features/legacy-actions-controllers.js');
  const preview = read('ui/scripts/features/shopping/quick-preview.js');
  const actionStyles = read('ui/styles/patterns/actions.css');

  assert.match(source, /window\.updateShoppingQuickActionAvailability/);
  assert.match(source, /shoppingQuickSaveBtn\.disabled = busy \|\| readiness\.sheetBlocked \|\| !baseReady/);
  assert.match(source, /shoppingQuickEnqueueBtn\.disabled = busy \|\| readiness\.sheetBlocked \|\| !baseReady \|\| !hasTarget \|\| !hasSchedule/);
  assert.match(source, /shoppingQuickPublishBtn\.disabled = busy \|\| readiness\.sheetBlocked \|\| readiness\.aiBlocked/);
  assert.match(source, /readiness\.publishBlocked \|\| !baseReady \|\| !hasTarget \|\| !hasSchedule/);
  assert.match(preview, /updateShoppingQuickActionAvailability\(\)/);
  assert.match(
    actionStyles,
    /\.blog-next-form-actions button:disabled\s*\{[\s\S]*?cursor:\s*not-allowed;/
  );
});
