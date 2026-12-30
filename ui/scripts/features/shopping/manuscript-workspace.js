'use strict';

function mountShoppingPublishSettings() {
  const source = document.getElementById('blog-next-publish-settings');
  const slot = document.getElementById('shopping-publish-settings-slot');
  if (!source || !slot) return;
  const fragment = document.createDocumentFragment();
  fragment.append(source.cloneNode(true));
  fragment.querySelectorAll('[data-blog-next-site-target], .blog-next-site-hosting-status, .blog-next-vault-folder-control, .blog-next-site-category-hint, .blog-next-site-hosting-refresh, .blog-next-site-hosting-inline')
    .forEach((element) => element.remove());
  const ids = {
    'blog-next-publish-settings': 'shopping-quick-publish-settings',
    'blog-next-publish-settings-summary': 'shopping-quick-publish-summary',
    'blog-next-target-naver': 'shopping-quick-target-naver',
    'blog-next-target-wordpress': 'shopping-quick-target-wordpress',
    'blog-next-naver-connection-select': 'shopping-quick-naver-connection',
    'blog-next-wordpress-connection-select': 'shopping-quick-wordpress-connection',
    'blog-next-naver-category': 'shopping-quick-naver-category',
    'blog-next-wordpress-category': 'shopping-quick-wp-category',
    'blog-next-category': 'shopping-quick-category',
    'blog-next-post-status': 'shopping-quick-wp-post-status',
    'blog-next-schedule-date': 'shopping-quick-wp-schedule-date',
    'blog-next-schedule-required': 'shopping-quick-schedule-required',
    'blog-next-schedule-field': 'shopping-quick-schedule-field',
    'blog-next-runner-headless': 'shopping-quick-headless'
  };
  const elements = [...fragment.querySelectorAll('*')];
  for (const element of elements) {
    if (element.id && !ids[element.id]) ids[element.id] = element.id.replace('blog-next-', 'shopping-publish-');
  }
  for (const element of elements) {
    if (element.id) element.id = ids[element.id];
    for (const attr of ['for', 'aria-describedby', 'aria-controls']) {
      if (element.hasAttribute(attr)) element.setAttribute(attr, element.getAttribute(attr).split(' ').map((id) => ids[id] || id).join(' '));
    }
    for (const attr of [...element.attributes]) {
      if (attr.name.startsWith('data-')) element.removeAttribute(attr.name);
    }
  }
  const destination = fragment.querySelector('#shopping-publish-destination-select');
  const backing = fragment.querySelector('.blog-next-target-picker-backing');
  const naver = fragment.querySelector('#shopping-quick-naver-connection');
  const wordpress = fragment.querySelector('#shopping-quick-wordpress-connection');
  destination.replaceWith(naver, wordpress);
  backing.remove();
  naver.setAttribute('aria-label', '네이버 블로그 선택');
  wordpress.setAttribute('aria-label', '워드프레스 선택');
  fragment.querySelector('#shopping-quick-target-naver').name = 'shopping-quick-target';
  fragment.querySelector('#shopping-quick-target-wordpress').name = 'shopping-quick-target';
  const headless = fragment.querySelector('#shopping-quick-headless');
  headless.closest('.blog-next-dependent-field').id = 'shopping-quick-headless-field';
  fragment.querySelector('#shopping-quick-publish-settings').open = true;
  fragment.querySelector('#shopping-publish-help-publish-targets').textContent = '원고를 올릴 블로그를 선택합니다.';
  slot.replaceChildren(fragment);

  const byId = (id) => document.getElementById(id);
  const category = byId('shopping-quick-category');
  let current = 'naver';
  function sync() {
    const platform = byId('shopping-quick-target-wordpress').checked ? 'wordpress' : 'naver';
    const categoryField = (name) => byId(name === 'naver' ? 'shopping-quick-naver-category' : 'shopping-quick-wp-category');
    if (platform !== current) {
      current = platform;
      category.value = categoryField(current).value;
    }
    categoryField(current).value = category.value;
    byId('shopping-quick-headless-field').hidden = false;
    byId('shopping-quick-headless-field').dataset.dependencyActive = String(platform === 'naver');
    headless.disabled = platform !== 'naver';
    const status = byId('shopping-quick-wp-post-status');
    // The WordPress Plugin publishing route currently supports immediate and draft only.
    status.querySelector('[value="schedule"]').disabled = platform === 'wordpress';
    if (platform === 'wordpress' && status.value === 'schedule') status.value = 'publish';
    const scheduled = status.value === 'schedule';
    byId('shopping-quick-wp-schedule-date').disabled = !scheduled;
    byId('shopping-quick-wp-schedule-date').required = scheduled;
    byId('shopping-quick-schedule-required').hidden = !scheduled;
    byId('shopping-quick-schedule-field').dataset.dependencyActive = String(scheduled);
    byId('shopping-manuscript-publish-btn').textContent = status.selectedOptions[0]?.textContent || '즉시 발행';
    if (typeof updateShoppingQuickSettingsSummaries === 'function') updateShoppingQuickSettingsSummaries();
  }
  category.addEventListener('input', () => {
    byId(current === 'naver' ? 'shopping-quick-naver-category' : 'shopping-quick-wp-category').value = category.value;
  });
  for (const id of ['shopping-quick-target-naver', 'shopping-quick-target-wordpress', 'shopping-quick-wp-post-status', 'shopping-quick-headless']) {
    byId(id).addEventListener('change', sync);
  }
  sync();
  // Restore the selected platform's persisted category after lifecycle initialization.
  window.syncShoppingPublishSettings = sync;
}

function initShoppingTextModelSelection() {
  const provider = document.getElementById('shopping-text-provider');
  const model = document.getElementById('shopping-text-model');
  const summary = document.getElementById('shopping-text-model-summary');
  if (!provider || !model || !summary) return () => null;
  let options = [];
  let defaultSelection = null;
  const selection = () => {
    const selected = options.find((item) => blogNextAiModelValue(item) === model.value && item.provider === provider.value);
    return selected ? { provider: selected.provider, code: selected.code } : null;
  };
  const updateSummary = () => {
    const selected = options.find((item) => blogNextAiModelValue(item) === model.value);
    summary.textContent = blogNextAiCompactModelLabel(selected, 'text');
    summary.title = selected ? `${selected.provider_name || selected.provider} · ${selected.name || selected.code}` : '';
  };
  const populate = () => {
    const models = options.filter((item) => item.provider === provider.value);
    model.replaceChildren(...models.map((item) => new Option(item.name || item.code, blogNextAiModelValue(item))));
    const preferred = models.find((item) => item.provider === defaultSelection?.provider && item.code === defaultSelection?.code) || models[0];
    model.value = preferred ? blogNextAiModelValue(preferred) : '';
    model.disabled = !preferred;
    updateSummary();
  };
  bindBlogNextAiModelControlDismissal();
  provider.addEventListener('change', populate);
  model.addEventListener('change', updateSummary);
  void fetchJson('/api/v1/blog/ai-models').then((data) => {
    options = (Array.isArray(data?.text?.options) ? data.text.options : []).filter((item) => item?.provider && item?.code);
    defaultSelection = data?.text?.default;
    const providers = [...new Set(options.map((item) => item.provider))];
    provider.replaceChildren();
    appendAiProviderOptionGroups(provider, providers.map((id) => ({
      id, name: blogNextAiProviderLabel(options.find((item) => item.provider === id))
    })));
    if (!providers.length) provider.add(new Option('연결된 공급자 없음', ''));
    provider.value = providers.includes(defaultSelection?.provider) ? defaultSelection.provider : (providers[0] || '');
    provider.disabled = !providers.length;
    populate();
  }).catch(() => {
    provider.replaceChildren(new Option('모델 목록을 불러오지 못했습니다', ''));
    model.replaceChildren();
    summary.textContent = '모델 목록 확인 필요';
  });
  return selection;
}

function initShoppingManuscriptWorkspace() {
  const byId = (id) => document.getElementById(id);
  const generate = byId('shopping-quick-generate-btn');
  const publish = byId('shopping-manuscript-publish-btn');
  if (!generate || !publish) return;
  const workspace = byId('shopping-manuscript-workspace');
  const markdown = byId('shopping-manuscript-markdown');
  const editorRoot = byId('shopping-manuscript-editor');
  const status = byId('shopping-manuscript-status');
  const textModelSelection = initShoppingTextModelSelection();
  let draft = null;
  let editor = null;
  let mode = 'block';
  let busy = false;
  let sourceUrl = '';
  let savedMarkdown = '';
  let published = false;
  const value = (id) => byId(id)?.value?.trim() || '';
  const target = () => byId('shopping-quick-target-wordpress')?.checked ? 'wordpress' : 'naver';
  const message = (text) => { status.textContent = text; };
  const canPublish = () => Boolean(draft || (markdown.value.trim() && isShoppingQuickPreviewUrl(value('shopping-quick-url'))));
  const markEdited = () => {
    const text = markdown.value || '';
    const title = text.match(/^\s*#\s+(.+?)\s*$/m)?.[1] || '';
    const body = stripBlogNextMarkdownForCounts(text);
    byId('shopping-manuscript-title-count').textContent = `제목 ${Array.from(title).length}자`;
    byId('shopping-manuscript-body-count').textContent = `본문 ${Array.from(body).length.toLocaleString()}자`;
    if (!draft) publish.disabled = busy || !canPublish();
    if (published && !busy) {
      published = false;
      publish.disabled = false;
    }
  };
  const setBusy = (value) => {
    busy = value;
    generate.disabled = value;
    publish.disabled = value || !canPublish() || published;
    workspace.inert = value;
    generate.textContent = value ? '처리 중…' : '원고 만들기';
  };
  const currentMarkdown = () => markdown.value;
  async function saveMarkdown() {
    const text = currentMarkdown();
    if (text === savedMarkdown) return;
    const base = `/api/v1/blog/manuscript-drafts/${encodeURIComponent(draft.draftId)}`;
    draft = await postJson(`${base}/markdown`, { revision: draft.revision, markdownText: text });
    savedMarkdown = String(draft.rawMarkdown ?? text);
    markdown.value = savedMarkdown;
  }
  async function imageAction(action, slotId, file) {
    if (busy || !draft || !slotId) return;
    if (file && file.size > 20 * 1024 * 1024) { message('이미지는 최대 20MB까지 선택할 수 있습니다.'); return; }
    setBusy(true);
    message('이미지 작업을 적용하고 있습니다.');
    try {
      await saveMarkdown();
      const payload = file ? { fileName: file.name, mimeType: file.type, base64Data: await readBlogNextFileAsDataUrl(file) } : {};
      const base = `/api/v1/blog/manuscript-drafts/${encodeURIComponent(draft.draftId)}`;
      draft = await postJson(`${base}/image-slots/${encodeURIComponent(slotId)}/${action}`, { revision: draft.revision, ...payload });
      savedMarkdown = String(draft.rawMarkdown || '');
      markdown.value = savedMarkdown;
      editor.setMarkdown(savedMarkdown);
      editor.syncImages(draft.images || []);
      published = false;
      message('이미지 작업을 적용했습니다.');
    } catch (error) { message(error.message || '이미지 작업을 적용하지 못했습니다.'); }
    finally { setBusy(false); }
  }
  function setMode(next) {
    const text = currentMarkdown();
    markdown.value = text;
    if (next !== 'markdown') editor?.setMarkdown(text);
    mode = next;
    markdown.hidden = next !== 'markdown';
    editorRoot.hidden = next === 'markdown';
    editor?.setEditable(next === 'block');
    workspace.querySelectorAll('[data-shopping-mode]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.shoppingMode === next));
    });
    workspace.querySelector('[role="toolbar"]').hidden = next !== 'block';
  }
  function ensureEditor() {
    if (!editor) {
      editor = window.BlogGeniusManuscriptEditor.mount(editorRoot, {
        onChange(text) { markdown.value = text; markEdited(); },
        getImage(blockId, index) {
          return draft?.images?.find((image) => blockId && image.blockId === blockId)
            || draft?.images?.find((image) => Number(image.index) === Number(index));
        },
        onImageAction(action, slotId) {
          if (['generate', 'remove'].includes(action)) void imageAction(action, slotId);
        },
        onImageFile(slotId, input) {
          const file = input.files?.[0];
          if (file) void imageAction('import', slotId, file);
          input.value = '';
        },
        canImportImage() { return !busy; }
      });
    }
  }
  function mount(next) {
    draft = next;
    published = false;
    savedMarkdown = String(next.rawMarkdown || '');
    markdown.value = savedMarkdown;
    ensureEditor();
    editor.setMarkdown(savedMarkdown);
    mode = 'block';
    editor.setEditable(true);
    editor.syncImages(next.images || []);
    setMode('block');
    markEdited();
    workspace.hidden = false;
  }
  ensureEditor();
  byId('shopping-quick-url')?.addEventListener('input', markEdited);
  workspace.querySelectorAll('[data-shopping-mode]').forEach((button) => {
    button.addEventListener('click', () => setMode(button.dataset.shoppingMode));
  });
  markdown.addEventListener('input', markEdited);
  workspace.querySelectorAll('[data-shopping-command]').forEach((button) => {
    button.addEventListener('mousedown', (event) => event.preventDefault());
    button.addEventListener('click', () => editor?.command(button.dataset.shoppingCommand));
  });
  generate.addEventListener('click', async () => {
    if (busy) return;
    const shortUrl = value('shopping-quick-url');
    if (!isShoppingQuickPreviewUrl(shortUrl)) { message('상품 URL을 입력해 주세요.'); return; }
    const selectedModel = textModelSelection();
    if (!selectedModel && typeof ensureUiCapabilityReady === 'function' && !await ensureUiCapabilityReady('ai.text')) return;
    if ((draft || currentMarkdown().trim()) && await showUiConfirm('현재 편집 중인 원고를 새 원고로 바꿀까요?', {
      title: '원고 다시 만들기', confirmText: '새로 만들기', cancelText: '취소'
    }) === false) return;
    setBusy(true);
    message('상품 정보로 원고를 만들고 있습니다.');
    try {
      const next = await postJson('/api/v1/shopping/manuscript-drafts', {
        shortUrl, product: value('shopping-quick-product'), instruction: value('shopping-quick-instruction'),
        writingStrategy: value('shopping-quick-writing-strategy'), contentFocus: value('shopping-quick-content-focus'),
        ...(selectedModel ? { text_model_selection: selectedModel } : {})
      });
      sourceUrl = shortUrl;
      mount(next);
      message('원고를 만들었습니다. 내용을 확인하고 수정해 주세요.');
      byId('shopping-step-preview').open = true;
    } catch (error) { message(error.message || '원고를 만들지 못했습니다.'); }
    finally { setBusy(false); }
  });
  publish.addEventListener('click', async () => {
    if (busy || !canPublish()) return;
    if (draft && sourceUrl !== value('shopping-quick-url')) {
      message('상품 URL이 바뀌었습니다. 원고를 다시 만들어 주세요.');
      return;
    }
    const settings = {
      targets: [target()], ...readShoppingConnectionSelection(),
      naverCategory: value('shopping-quick-naver-category'), wordpressCategory: value('shopping-quick-wp-category'),
      postStatus: value('shopping-quick-wp-post-status') || 'publish',
      scheduleDate: value('shopping-quick-wp-schedule-date'), headless: Boolean(byId('shopping-quick-headless')?.checked)
    };
    const connection = await checkShoppingConnectionSelection(settings.targets);
    if (!connection.ok) { message(connection.message); return; }
    if (target() === 'wordpress' && settings.postStatus === 'schedule') { message('워드프레스는 즉시 발행 또는 임시 저장을 선택해 주세요.'); return; }
    if (settings.postStatus === 'schedule' && !settings.scheduleDate) { message('예약 일시를 입력해 주세요.'); return; }
    if (await showUiConfirm('편집한 원고를 선택한 대상으로 처리할까요?', {
      title: '쇼핑 원고 포스팅', confirmText: '진행', cancelText: '취소'
    }) === false) return;
    setBusy(true);
    try {
      if (!draft) {
        const shortUrl = value('shopping-quick-url');
        draft = await postJson('/api/v1/shopping/manuscript-drafts', { shortUrl, markdownText: currentMarkdown() });
        sourceUrl = shortUrl;
        savedMarkdown = currentMarkdown();
      }
      const base = `/api/v1/blog/manuscript-drafts/${encodeURIComponent(draft.draftId)}`;
      await saveMarkdown();
      draft = await postJson(`${base}/settings`, { ...settings, revision: draft.revision });
      const result = await postJson(`${base}/publish`, { revision: draft.revision, operationId: crypto.randomUUID() });
      if (result?.manuscriptPreview) draft = result.manuscriptPreview;
      if (result?.results?.[target()]?.success !== true) throw new Error(result?.results?.[target()]?.message || '포스팅에 실패했습니다.');
      published = true;
      const actual = result.postStatus;
      message(actual === 'draft' ? '원고를 임시 저장했습니다.'
        : actual === 'schedule' ? '예약 발행을 등록했습니다.' : '포스팅을 완료했습니다.');
    } catch (error) { message(error.message || '포스팅에 실패했습니다.'); }
    finally { setBusy(false); }
  });
}

mountShoppingPublishSettings();
initShoppingManuscriptWorkspace();
