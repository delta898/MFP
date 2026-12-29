const BLOG_NEXT_AI_MODEL_SELECTION_STORAGE_KEY = 'blog-next-ai-model-selection-v1';
const blogNextAiModelOptions = { text: [], image: [] };
let blogNextAiModelOptionsLoading = false;
let blogNextAiModelDismissalBound = false;

function bindBlogNextAiModelControlDismissal() {
  if (blogNextAiModelDismissalBound) return;
  blogNextAiModelDismissalBound = true;
  document.addEventListener('pointerdown', (event) => {
    document.querySelectorAll('.blog-next-ai-model-control[open]').forEach((control) => {
      if (!control.contains(event.target)) control.open = false;
    });
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const openControls = [...document.querySelectorAll('.blog-next-ai-model-control[open]')];
    if (!openControls.length) return;
    const focused = openControls.find((control) => control.contains(document.activeElement));
    openControls.forEach((control) => { control.open = false; });
    focused?.querySelector('summary')?.focus();
    event.preventDefault();
  });
}

function blogNextAiModelValue(model = {}) {
  return `${encodeURIComponent(String(model.provider || ''))}|${encodeURIComponent(String(model.code || ''))}`;
}

function getBlogNextAiModelSelection(kind) {
  const providerSelect = document.getElementById(`blog-next-${kind}-provider`);
  const modelSelect = document.getElementById(`blog-next-${kind}-model`);
  const value = String(modelSelect?.value || '');
  const selected = (blogNextAiModelOptions[kind] || []).find((model) => blogNextAiModelValue(model) === value);
  return selected && selected.provider === providerSelect?.value ? { provider: selected.provider, code: selected.code } : null;
}

function syncBlogNextAiModelField(kind) {
  if (kind !== 'image') return;
  const isCodex = document.getElementById('blog-next-image-provider')?.value === 'openai-codex';
  const picker = document.querySelector('[data-blog-ai-model-picker="image"]');
  const codexImage = document.querySelector('[data-blog-ai-codex-image]');
  if (picker) picker.hidden = isCodex;
  if (codexImage) codexImage.hidden = !isCodex;
}

function blogNextAiProviderLabel(model) {
  return ({ 'google-antigravity': 'Antigravity', 'openai-codex': 'Codex' })[model?.provider]
    || model?.provider_name || ({ openai: 'OpenAI', google: 'Google', anthropic: 'Anthropic', kie: 'KIE.ai', direct: '직접 입력' })[model?.provider]
    || model?.provider || '';
}

function blogNextAiCompactModelLabel(model, kind) {
  if (!model) return '연결된 모델 없음';
  const provider = blogNextAiProviderLabel(model);
  const name = model.provider === 'google-antigravity' && kind === 'image' ? '이미지 에이전트'
    : kind === 'image' && model.provider === 'openai-codex' ? 'Codex image' : (model.name || model.code);
  return `${provider} · ${name}`;
}

function persistBlogNextAiModelSelections() {
  try {
    localStorage.setItem(BLOG_NEXT_AI_MODEL_SELECTION_STORAGE_KEY, JSON.stringify({
      text: getBlogNextAiModelSelection('text'), image: getBlogNextAiModelSelection('image')
    }));
  } catch (_) { /* Local storage may be unavailable. */ }
  for (const kind of ['text', 'image']) {
    const summary = document.querySelector(`[data-blog-ai-model-summary="${kind}"]`);
    const selected = getBlogNextAiModelSelection(kind);
    const model = selected && blogNextAiModelOptions[kind].find((item) => item.provider === selected.provider && item.code === selected.code);
    if (summary) {
      summary.textContent = blogNextAiCompactModelLabel(model, kind);
      summary.title = model ? `${model.provider_name || model.provider} · ${model.name || model.code}` : '';
    }
  }
}

async function initBlogNextAiModelSelection() {
  if (blogNextAiModelOptionsLoading || blogNextAiModelOptions.text.length || blogNextAiModelOptions.image.length) return;
  const controls = Object.fromEntries(['text', 'image'].map((kind) => [kind, {
    provider: document.getElementById(`blog-next-${kind}-provider`),
    model: document.getElementById(`blog-next-${kind}-model`)
  }]));
  if (Object.values(controls).some(({ provider, model }) => !provider || !model)) return;
  bindBlogNextAiModelControlDismissal();
  blogNextAiModelOptionsLoading = true;
  try {
    const data = await fetchJson('/api/v1/blog/ai-models');
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(BLOG_NEXT_AI_MODEL_SELECTION_STORAGE_KEY) || '{}'); } catch (_) { /* Restore defaults for malformed local data. */ }
    for (const kind of ['text', 'image']) {
      const { provider: providerSelect, model: modelSelect } = controls[kind];
      const options = Array.isArray(data?.[kind]?.options) ? data[kind].options : [];
      blogNextAiModelOptions[kind] = options.filter((item) => item?.provider && item?.code);
      providerSelect.replaceChildren();
      modelSelect.replaceChildren();
      if (!blogNextAiModelOptions[kind].length) {
        providerSelect.add(new Option('연결된 공급자 없음', ''));
        modelSelect.add(new Option('연결된 모델 없음', ''));
        providerSelect.disabled = true;
        modelSelect.disabled = true;
        continue;
      }
      const providers = [...new Set(blogNextAiModelOptions[kind].map((model) => model.provider))];
      providers.forEach((providerId) => {
        const providerName = blogNextAiProviderLabel(blogNextAiModelOptions[kind].find((model) => model.provider === providerId))
          || ({ 'openai-codex': 'OpenAI (Codex)', openai: 'OpenAI', google: 'Google', anthropic: 'Anthropic', kie: 'KIE.ai', direct: '직접 입력' })[providerId]
          || providerId;
        providerSelect.add(new Option(providerName, providerId));
      });
      const preferred = saved?.[kind] || data?.[kind]?.default;
      const preferredOption = preferred && blogNextAiModelOptions[kind].find((item) => item.provider === preferred.provider && item.code === preferred.code);
      providerSelect.value = preferredOption?.provider || data?.[kind]?.default?.provider || providers[0];
      const populateModels = (preferredCode = '') => {
        const models = blogNextAiModelOptions[kind].filter((item) => item.provider === providerSelect.value);
        modelSelect.replaceChildren();
        models.forEach((item) => {
          const label = kind === 'image' && item.provider === 'google-antigravity' ? '이미지 에이전트' : (item.name || item.code);
          modelSelect.add(new Option(label, blogNextAiModelValue(item)));
        });
        const selected = models.find((item) => item.code === preferredCode) || models.find((item) => item.provider === data?.[kind]?.default?.provider && item.code === data?.[kind]?.default?.code) || models[0];
        modelSelect.value = selected ? blogNextAiModelValue(selected) : '';
        modelSelect.disabled = models.length === 0;
      };
      populateModels(preferredOption?.code || '');
      syncBlogNextAiModelField(kind);
      providerSelect.disabled = false;
      providerSelect.addEventListener('change', () => {
        populateModels();
        syncBlogNextAiModelField(kind);
        persistBlogNextAiModelSelections();
        if (typeof syncBlogNextTopicActionAvailability === 'function') syncBlogNextTopicActionAvailability();
        if (typeof syncBlogNextImageAiReadiness === 'function') syncBlogNextImageAiReadiness();
      });
      modelSelect.addEventListener('change', () => {
        persistBlogNextAiModelSelections();
        if (typeof syncBlogNextTopicActionAvailability === 'function') syncBlogNextTopicActionAvailability();
        if (typeof syncBlogNextImageAiReadiness === 'function') syncBlogNextImageAiReadiness();
      });
    }
    persistBlogNextAiModelSelections();
  } catch (error) {
    Object.values(controls).flatMap(({ provider, model }) => [provider, model]).forEach((select) => {
      select.replaceChildren();
      const option = document.createElement('option');
      option.value = '';
      option.textContent = '모델 목록을 불러오지 못했습니다';
      select.append(option);
      select.disabled = true;
    });
    console.warn('[Blog AI model options]', error.message);
  } finally {
    blogNextAiModelOptionsLoading = false;
  }
}

function readBlogNextSelectedText(id, fallback = '') {
  const select = getBlogNextSettingsElement(id);
  return String(select?.selectedOptions?.[0]?.textContent || fallback).trim();
}

function setBlogNextPublishSettingsContext(type, titleText = '포스팅 설정') {
  const settings = getBlogNextSettingsElement('blog-next-publish-settings');
  const summary = getBlogNextSettingsElement('blog-next-publish-settings-summary');
  const options = settings?.querySelector('.blog-next-draft-options');
  const title = getBlogNextSettingsElement('blog-next-publish-settings-title');
  if (settings) settings.dataset.blogNextDraftSettings = type;
  if (summary) summary.dataset.blogNextDraftSettingsSummary = type;
  if (options) options.dataset.blogNextDraftOptions = type;
  if (title) title.textContent = titleText;
}

function mountBlogNextPublishSettings() {
  const target = 'ai';
  const editing = typeof blogNextEditingRowIndex !== 'undefined' && blogNextEditingRowIndex !== null;
  if (typeof arrangeBlogNextAiWorkflow === 'function') arrangeBlogNextAiWorkflow({ editing });
  if (typeof syncBlogNextDraftProviderFields === 'function') syncBlogNextDraftProviderFields(target);
  if (editing) {
    syncBlogNextProviderDependentFields();
    syncBlogNextScheduleField();
    return;
  }
  if (typeof syncBlogNextDraftImageSafety === 'function') {
    syncBlogNextDraftImageSafety(target, blogNextDraftState?.[target]?.preview || null);
  }
  syncBlogNextProviderDependentFields();
  syncBlogNextScheduleField();
}

function syncBlogNextQuickFlowSummaries() {
  const topicSummary = getBlogNextSettingsElement('blog-next-topic-settings-summary');
  const contentSummary = getBlogNextSettingsElement('blog-next-content-settings-summary');
  const publishSummary = getBlogNextSettingsElement('blog-next-publish-settings-summary');
  const topicParts = [
    ['주제', 'blog-next-subject'],
    ['키워드', 'blog-next-keywords'],
    ['제목', 'blog-next-title'],
    ['경험·방향', 'blog-next-instruction']
  ].flatMap(([label, id]) => {
    const value = String(getBlogNextSettingsElement(id)?.value || '').replace(/\s+/g, ' ').trim();
    if (!value) return [];
    const excerpt = value.length > 32 ? `${value.slice(0, 32).trimEnd()}…` : value;
    return [`${label}: ${excerpt}`];
  });
  const externalReference = getBlogNextSettingsElement('blog-next-external-reference')?.checked === true;
  const platforms = [];
  if (getBlogNextSettingsElement('blog-next-target-naver')?.checked) platforms.push('naver');
  if (getBlogNextSettingsElement('blog-next-target-wordpress')?.checked) platforms.push('wordpress');
  if (getBlogNextSettingsElement('blog-next-target-site-hosting')?.checked) platforms.push('site-hosting');
  if (contentSummary) {
    contentSummary.textContent = [
      externalReference ? '외부 참고 사용' : '외부 참고 안 함',
      readBlogNextSelectedText('blog-next-writing-strategy', '검색 중심'),
      readBlogNextSelectedText('blog-next-image-mode', '이미지 프롬프트만 포함')
    ].join(' · ');
  }
  if (topicSummary) {
    topicSummary.textContent = topicParts.join(' · ') || '주제·키워드·제목과 담고 싶은 경험·방향을 정리합니다.';
  }
  if (publishSummary) {
    const siteOption = getBlogNextSettingsElement('blog-next-site-hosting-select')?.selectedOptions?.[0];
    const siteSelected = Boolean(siteOption?.dataset.projectId && siteOption?.dataset.siteId && !siteOption.disabled);
    const targetLabel = platforms.includes('site-hosting')
      ? siteSelected ? siteOption.textContent.trim() : '사이트 선택 필요'
      : formatBlogPlatformList(platforms, ' + ') || '포스팅 대상 없음';
    const vaultFolder = getBlogNextSettingsElement('blog-next-vault-folder-select');
    const siteKey = siteSelected ? `${siteOption.dataset.projectId}/${siteOption.dataset.siteId}` : '';
    const vaultNeedsFolder = siteSelected && siteOption.dataset.siteKind === 'vault';
    const folderSelected = vaultNeedsFolder && vaultFolder?.dataset.siteKey === siteKey && Boolean(vaultFolder.value);
    const summaryParts = [vaultNeedsFolder && !folderSelected ? '저장 폴더 선택 필요' : targetLabel];
    if ((!platforms.includes('site-hosting') || siteSelected) && (!vaultNeedsFolder || folderSelected)) {
      if (folderSelected) summaryParts[0] += ` · ${vaultFolder.selectedOptions[0].textContent.trim()}`;
      summaryParts.push(readBlogNextSelectedText('blog-next-post-status', '즉시 발행'));
    }
    if (getBlogNextSettingsElement('blog-next-target-naver')?.checked) {
      summaryParts.push(getBlogNextSettingsElement('blog-next-runner-headless')?.checked === true ? '보이지 않게 실행' : '브라우저 표시');
    }
    publishSummary.textContent = summaryParts.join(' · ');
  }
}

function syncBlogNextScheduleField() {
  const scheduled = (getBlogNextSettingsElement('blog-next-post-status')?.value || 'publish') === 'schedule';
  const field = getBlogNextSettingsElement('blog-next-schedule-field');
  const input = getBlogNextSettingsElement('blog-next-schedule-date');
  const requiredIndicator = getBlogNextSettingsElement('blog-next-schedule-required');
  if (field) field.dataset.dependencyActive = String(scheduled);
  if (input) {
    input.disabled = !scheduled;
    input.required = scheduled;
  }
  if (requiredIndicator) requiredIndicator.hidden = !scheduled;
  syncBlogNextQuickFlowSummaries();
}

function syncBlogNextProviderDependentFields() {
  const draftType = typeof blogNextActiveInputMode !== 'undefined' && BLOG_NEXT_DRAFT_TYPES.includes(blogNextActiveInputMode)
    ? blogNextActiveInputMode : 'ai';
  if (typeof syncBlogNextDraftProviderFields === 'function') syncBlogNextDraftProviderFields(draftType);
  const naverSelected = getBlogNextSettingsElement('blog-next-target-naver')?.checked === true;
  const field = getBlogNextSettingsElement('blog-next-headless-field');
  const input = getBlogNextSettingsElement('blog-next-runner-headless');
  const runnerBusy = (typeof blogNextRunnerActive !== 'undefined' && blogNextRunnerActive)
    || (typeof blogNextRunnerRequesting !== 'undefined' && blogNextRunnerRequesting);
  if (field) field.dataset.dependencyActive = String(naverSelected);
  if (input) input.disabled = !naverSelected || runnerBusy;
  const siteSelected = getBlogNextSettingsElement('blog-next-target-site-hosting')?.checked === true;
  const category = getBlogNextSettingsElement('blog-next-category');
  const siteKind = getBlogNextSettingsElement('blog-next-site-hosting-select')?.selectedOptions?.[0]?.dataset.siteKind;
  if (category && typeof syncBlogNextDraftProviderFields !== 'function') category.disabled = siteSelected && siteKind !== 'vault';
}

function readBlogNextTopicActionValidity() {
  const subject = String(getBlogNextSettingsElement('blog-next-subject')?.value || '').trim();
  const keywords = String(getBlogNextSettingsElement('blog-next-keywords')?.value || '').trim();
  const instruction = String(getBlogNextSettingsElement('blog-next-instruction')?.value || '').trim();
  const references = String(getBlogNextSettingsElement('blog-next-reference-url')?.value || '')
    .split(',').map(value => value.trim()).filter(Boolean);
  const referencesValid = references.every(value => /^https?:\/\//i.test(value));
  const ideaValid = Boolean(subject || keywords || instruction || references.length) && referencesValid;
  const subjectValid = Boolean(subject);
  const hasTarget = getBlogNextSettingsElement('blog-next-target-naver')?.checked === true
    || getBlogNextSettingsElement('blog-next-target-wordpress')?.checked === true
    || getBlogNextSettingsElement('blog-next-target-site-hosting')?.checked === true;
  const siteHostingSelected = getBlogNextSettingsElement('blog-next-target-site-hosting')?.checked === true;
  const siteOption = getBlogNextSettingsElement('blog-next-site-hosting-select')?.selectedOptions?.[0];
  let siteTargetReady = !siteHostingSelected
    || Boolean(siteOption?.dataset.projectId && siteOption?.dataset.siteId && !siteOption.disabled);
  if (siteTargetReady && siteHostingSelected && siteOption?.dataset.siteKind === 'vault') {
    const folderSelect = getBlogNextSettingsElement('blog-next-vault-folder-select');
    const siteKey = `${siteOption.dataset.projectId}/${siteOption.dataset.siteId}`;
    siteTargetReady = folderSelect?.dataset.siteKey === siteKey && Boolean(folderSelect.value);
  }
  const status = getBlogNextSettingsElement('blog-next-post-status')?.value || '';
  const scheduled = status === 'schedule';
  const scheduleValue = getBlogNextSettingsElement('blog-next-schedule-date')?.value || '';
  const scheduleTime = Date.parse(scheduleValue);
  const scheduleValid = !scheduled || Boolean(scheduleValue && Number.isFinite(scheduleTime) && scheduleTime > Date.now());
  const statusValid = ['publish', 'draft', 'schedule'].includes(status);
  const issues = [];
  if (!subject) {
    issues.push({ field: 'blog-next-subject', section: 'topic', label: '주제' });
  }
  if (!referencesValid) issues.push({ field: 'blog-next-reference-url', section: 'content', label: '참고 URL 형식' });
  if (!hasTarget) issues.push({ field: 'blog-next-target-naver', section: 'publishing', label: '포스팅 대상' });
  if (!siteTargetReady) issues.push({ field: 'blog-next-site-hosting-select', section: 'publishing', label: '사이트' });
  if (!statusValid) issues.push({ field: 'blog-next-post-status', section: 'publishing', label: '포스팅 방식' });
  if (!scheduleValid) issues.push({ field: 'blog-next-schedule-date', section: 'publishing', label: '미래 예약 일시' });
  return {
    ideaValid,
    subjectValid,
    siteTargetReady,
    readyValid: ideaValid && subjectValid && hasTarget && siteTargetReady && statusValid && scheduleValid,
    issues
  };
}

function syncBlogNextTopicActionAvailability() {
  const { ideaValid, readyValid, siteTargetReady } = readBlogNextTopicActionValidity();
  const aiDraftGenerating = typeof blogNextDraftState !== 'undefined' && blogNextDraftState.ai?.generating === true;
  const busy = (typeof blogNextTopicSubmitting !== 'undefined' && blogNextTopicSubmitting) || aiDraftGenerating;
  const editing = typeof blogNextEditingRowIndex !== 'undefined' && blogNextEditingRowIndex !== null;
  const editingReady = typeof blogNextEditingSourceStatus !== 'undefined'
    && blogNextEditingSourceStatus === '발행 준비 완료';
  const editingChanged = !editing || (
    typeof blogNextEditingInitialSnapshot !== 'undefined'
    && Boolean(blogNextEditingInitialSnapshot)
    && typeof snapshotBlogNextEditingPayload === 'function'
    && snapshotBlogNextEditingPayload() !== blogNextEditingInitialSnapshot
  );
  const runnerActive = (typeof blogNextRunnerActive !== 'undefined' && blogNextRunnerActive)
    || (typeof blogNextRunnerRequesting !== 'undefined' && blogNextRunnerRequesting);
  const save = document.getElementById('blog-next-save-topic');
  const editorSave = document.getElementById('blog-next-editor-save');
  const editorEnqueue = document.getElementById('blog-next-editor-enqueue');
  const publish = document.getElementById('blog-next-publish-now');
  const regenerate = document.getElementById('blog-next-regenerate-draft');
  const aiBlocked = !getBlogNextAiModelSelection('text') && typeof isAiTextBlocked === 'function' && isAiTextBlocked();
  const imageAiBlocked = getBlogNextSettingsElement('blog-next-image-mode')?.value === 'generate'
    && !getBlogNextAiModelSelection('image')
    && typeof isUiCapabilityUnavailable === 'function'
    && isUiCapabilityUnavailable('ai.image');
  const sheetBlocked = typeof isUiCapabilityUnavailable === 'function'
    && isUiCapabilityUnavailable('content.sheet');
  if (editing) {
    if (editorSave) editorSave.disabled = busy || sheetBlocked || !editingChanged || (editingReady && !readyValid);
    if (editorEnqueue) editorEnqueue.disabled = busy || sheetBlocked;
    return;
  }
  if (save) save.disabled = busy || sheetBlocked || !editingChanged || (editingReady ? !readyValid : !ideaValid);
  if (publish) {
    const siteTargetMissing = getBlogNextSettingsElement('blog-next-target-site-hosting')?.checked === true && !siteTargetReady;
    publish.disabled = busy || runnerActive || (editing && !editingReady) || !ideaValid || siteTargetMissing || aiBlocked || imageAiBlocked;
    if (aiBlocked || imageAiBlocked) publish.title = aiBlocked
      ? 'AI 글쓰기 모델 설정이 필요합니다.' : 'AI 이미지 모델 설정이 필요합니다.';
    else if (siteTargetMissing) publish.title = '포스팅하려면 사이트를 선택해 주세요.';
    else publish.removeAttribute('title');
  }
  if (regenerate) regenerate.disabled = busy || runnerActive || !ideaValid || aiBlocked || imageAiBlocked;
  syncBlogNextAiReadinessNotice();
  syncBlogNextAiImageReadinessNotice();
  syncBlogNextSheetReadinessNotice();
}

function syncBlogNextAiImageReadinessNotice() {
  const notice = document.getElementById('blog-next-ai-image-readiness');
  if (!notice) return;
  const blocked = getBlogNextSettingsElement('blog-next-image-mode')?.value === 'generate'
    && !getBlogNextAiModelSelection('image')
    && typeof isUiCapabilityUnavailable === 'function'
    && isUiCapabilityUnavailable('ai.image');
  notice.hidden = !blocked;
  const settingsBtn = document.getElementById('blog-next-ai-image-settings-btn');
  if (settingsBtn && !settingsBtn.dataset.bound) {
    settingsBtn.dataset.bound = 'true';
    settingsBtn.addEventListener('click', () => {
      if (typeof goToUiCapabilitySettings === 'function') void goToUiCapabilitySettings('ai.image');
    });
  }
}

function syncBlogNextAiReadinessNotice() {
  const notice = document.getElementById('blog-next-ai-readiness');
  if (!notice) return;
  const blocked = !getBlogNextAiModelSelection('text')
    && (typeof isUiCapabilityUnavailable === 'function'
      ? isUiCapabilityUnavailable('ai.text')
      : (typeof isAiTextBlocked === 'function' && isAiTextBlocked()));
  notice.hidden = !blocked;
  const settingsBtn = document.getElementById('blog-next-ai-settings-btn');
  if (settingsBtn && !settingsBtn.dataset.bound) {
    settingsBtn.dataset.bound = 'true';
    settingsBtn.addEventListener('click', () => {
      if (typeof goToAiWritingModelSettings === 'function') void goToAiWritingModelSettings();
    });
  }
}

function syncBlogNextSheetReadinessNotice() {
  const notice = document.getElementById('blog-next-sheet-readiness');
  if (!notice) return;
  const blocked = typeof isUiCapabilityUnavailable === 'function'
    && isUiCapabilityUnavailable('content.sheet');
  notice.hidden = !blocked;
  const settingsBtn = document.getElementById('blog-next-sheet-settings-btn');
  if (settingsBtn && !settingsBtn.dataset.bound) {
    settingsBtn.dataset.bound = 'true';
    settingsBtn.addEventListener('click', () => {
      if (typeof goToUiCapabilitySettings === 'function') void goToUiCapabilitySettings('content.sheet');
    });
  }
}

async function ensureBlogNextTopicStorageReady() {
  if (typeof ensureUiCapabilityReady !== 'function'
    || await ensureUiCapabilityReady('content.sheet')) return true;
  syncBlogNextTopicActionAvailability();
  setBlogNextTopicResult('글감을 보관하거나 포스팅 대기열에 추가하려면 Google Spreadsheet를 먼저 연결해 주세요.', 'error');
  document.getElementById('blog-next-sheet-settings-btn')?.focus();
  return false;
}

function syncBlogNextHelpPlacement(trigger) {
  const tooltip = trigger?.querySelector?.('.tooltip-text');
  if (!tooltip) return;
  delete trigger.dataset.helpPlacement;
  const triggerRect = trigger.getBoundingClientRect();
  const tooltipWidth = tooltip.getBoundingClientRect().width;
  const disclosureRect = trigger.closest('.blog-next-disclosure')?.getBoundingClientRect();
  const safeInset = 12;
  const leftBoundary = Math.max(safeInset, disclosureRect?.left ?? safeInset);
  const rightBoundary = Math.min(window.innerWidth - safeInset, disclosureRect?.right ?? window.innerWidth - safeInset);
  const triggerCenter = triggerRect.left + (triggerRect.width / 2);
  if (triggerCenter - (tooltipWidth / 2) < leftBoundary) trigger.dataset.helpPlacement = 'start';
  else if (triggerCenter + (tooltipWidth / 2) > rightBoundary) trigger.dataset.helpPlacement = 'end';
}

function initBlogNextHelpPlacement(form) {
  form.querySelectorAll('.blog-next-help-trigger').forEach((trigger) => {
    const syncPlacement = () => syncBlogNextHelpPlacement(trigger);
    trigger.addEventListener('mouseenter', syncPlacement);
    trigger.addEventListener('focus', syncPlacement);
  });
}

function captureBlogNextClearableContent() {
  const values = Object.fromEntries(BLOG_NEXT_CLEARABLE_FIELD_IDS.map((id) => [
    id,
    getBlogNextSettingsElement(id)?.value || ''
  ]));
  const trendContext = typeof blogNextTrendContext !== 'undefined' && blogNextTrendContext
    ? { ...blogNextTrendContext }
    : null;
  return { values, trendContext };
}

function hasBlogNextClearableContent(snapshot) {
  return Object.values(snapshot?.values || {}).some(value => String(value).length > 0)
    || snapshot?.trendContext !== null;
}

function syncBlogNextTopicClearAction() {
  const cancel = document.getElementById('blog-next-cancel-edit');
  if (cancel) cancel.hidden = true;
  syncBlogNextTopicActionAvailability();
}

function clearBlogNextTopicContent() {
  BLOG_NEXT_CLEARABLE_FIELD_IDS
    .forEach((id) => { const element = document.getElementById(id); if (element) element.value = ''; });
  if (typeof clearBlogNextTrendContext === 'function') clearBlogNextTrendContext();
  syncBlogNextScheduleField();
  syncBlogNextQuickFlowSummaries();
  syncBlogNextTopicClearAction();
}
