window.toggleShoppingQuickWpOptions = function () {
  const panel = document.getElementById('shopping-quick-wp-options-panel');
  const checkbox = document.getElementById('shopping-quick-target-wordpress');

  if (panel && checkbox) {
    panel.style.display = checkbox.checked ? 'block' : 'none';
  }

  syncShoppingConnectionPicker();
  updateShoppingQuickSettingsSummaries();
};

window.toggleShoppingQuickWpScheduleDate = function () {
  const input = document.getElementById('shopping-quick-wp-schedule-date');
  const status = document.getElementById('shopping-quick-wp-post-status')?.value;
  const requiredLabel = document.getElementById('shopping-quick-schedule-required');
  if (!input) return;

  const isSchedule = status === 'schedule';
  input.disabled = !isSchedule;
  input.required = isSchedule;
  if (requiredLabel) requiredLabel.hidden = !isSchedule;

  if (isSchedule && !input.value) {
    // 현재 시간 + 10분을 기본값으로 설정
    const now = new Date(Date.now() + 10 * 60 * 1000);
    const pad = (n) => String(n).padStart(2, '0');
    const defaultVal = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
    input.value = defaultVal;
  }

  updateShoppingQuickSettingsSummaries();
};

function getShoppingTargetPlatform(prefix) {
  if (document.getElementById(`${prefix}-target-naver`)?.checked) return 'naver';
  if (document.getElementById(`${prefix}-target-wordpress`)?.checked) return 'wordpress';
  return '';
}

function syncShoppingConnectionPicker(prefix = 'shopping-quick') {
  const platform = getShoppingTargetPlatform(prefix);
  const picker = document.getElementById(`${prefix}-naver-connection`)?.closest('.blog-next-target-picker');
  if (picker) picker.hidden = !platform;
  ['naver', 'wordpress'].forEach((name) => {
    const select = document.getElementById(`${prefix}-${name}-connection`);
    if (select) select.hidden = name !== platform;
  });
}

function readShoppingConnectionSelection(prefix = 'shopping-quick') {
  const platform = getShoppingTargetPlatform(prefix);
  return {
    naverConnectionId: platform === 'naver' ? document.getElementById(`${prefix}-naver-connection`)?.value || '' : '',
    wordpressConnectionId: platform === 'wordpress' ? document.getElementById(`${prefix}-wordpress-connection`)?.value || '' : ''
  };
}

async function loadShoppingConnectionOptions(prefix, preferred = {}) {
  await Promise.all(['naver', 'wordpress'].map(async (platform) => {
    const select = document.getElementById(`${prefix}-${platform}-connection`);
    if (!select) return;
    const request = String((Number(select.dataset.loadRevision) || 0) + 1);
    select.dataset.loadRevision = request;
    select.disabled = true;
    select.replaceChildren(new Option('연결 목록을 불러오는 중입니다.', ''));
    try {
      const data = await fetchJson(`/api/v1/settings/${platform}-connections`);
      if (select.dataset.loadRevision !== request) return;
      const active = (Array.isArray(data.connections) ? data.connections : []).filter((connection) => connection.active !== false);
      const saved = preferred[platform] || '';
      select.replaceChildren();
      if (saved && !active.some((connection) => connection.id === saved)) {
        select.add(new Option('저장된 연결을 사용할 수 없습니다. 다시 선택하세요.', '', true, true));
      }
      active.forEach((connection) => select.add(new Option(connection.label || connection.blogId || connection.siteUrl, connection.id)));
      if (!active.length) select.replaceChildren(new Option('활성 연결이 없습니다.', ''));
      if (saved && active.some((connection) => connection.id === saved)) select.value = saved;
      else if (!saved && active.some((connection) => connection.id === data.defaultConnectionId)) select.value = data.defaultConnectionId;
      else if (saved) select.value = '';
      select.disabled = !active.length;
    } catch (_) {
      if (select.dataset.loadRevision !== request) return;
      select.replaceChildren(new Option('연결 목록을 불러오지 못했습니다.', ''));
      select.disabled = true;
    }
  }));
  syncShoppingConnectionPicker(prefix);
}

function loadShoppingConnections() {
  const preferred = Object.fromEntries(['naver', 'wordpress'].map((platform) => [
    platform, localStorage.getItem(`shopping_publish_${platform}_connection`) || ''
  ]));
  ['naver', 'wordpress'].forEach((platform) => {
    document.getElementById(`shopping-quick-${platform}-connection`)?.addEventListener('change', (event) => {
      localStorage.setItem(`shopping_publish_${platform}_connection`, event.target.value);
    });
  });
  return loadShoppingConnectionOptions('shopping-quick', preferred);
}

async function checkShoppingConnectionSelection(targets, prefix = 'shopping-quick') {
  if (targets.length !== 1) return { ok: false, message: '발행 대상을 하나 선택해 주세요.' };
  const select = document.getElementById(`${prefix}-${targets[0]}-connection`);
  if (!select || select.disabled || !select.value) {
    return { ok: false, message: '발행 설정에서 활성 블로그 연결을 선택해 주세요.' };
  }
  return { ok: true };
}

function updateShoppingQuickSettingsSummaries() {
  const strategy = document.getElementById('shopping-quick-writing-strategy');
  const writingSummary = document.getElementById('shopping-quick-writing-summary');
  if (writingSummary) {
    const focus = document.getElementById('shopping-quick-content-focus');
    const focusLabels = {
      auto: '자동 구성',
      product_intro: '상품 소개',
      comparison: '비교·선택 가이드',
      usage: '사용 상황 제안'
    };
    const strategyLabel = strategy?.value === 'discovery' ? '발견 중심' : '검색 중심';
    writingSummary.textContent = `${strategyLabel} · ${focusLabels[focus?.value] || focusLabels.auto}`;
  }

  const publishSummary = document.getElementById('shopping-quick-publish-summary');
  if (!publishSummary) return;
  const targets = [
    document.getElementById('shopping-quick-target-naver')?.checked ? '네이버 블로그' : '',
    document.getElementById('shopping-quick-target-wordpress')?.checked ? '워드프레스' : ''
  ].filter(Boolean);
  const status = document.getElementById('shopping-quick-wp-post-status')?.value || 'publish';
  const statusLabel = status === 'draft' ? '임시 저장' : (status === 'schedule' ? '예약 발행' : '즉시 발행');
  const browser = document.getElementById('shopping-quick-target-naver')?.checked
    ? (document.getElementById('shopping-quick-headless')?.checked ? '보이지 않게 실행' : '브라우저 표시') : '';
  publishSummary.textContent = [targets.join(' · ') || '포스팅 대상 선택', statusLabel, browser].filter(Boolean).join(' · ');
  if (typeof updateShoppingQuickActionAvailability === 'function') updateShoppingQuickActionAvailability();
}

// Shopping quick publish - localStorage 지속
function initShoppingQuickCategoryPersistence() {
  const naverCatEl = document.getElementById('shopping-quick-naver-category');
  const wpCatEl = document.getElementById('shopping-quick-wp-category');
  const strategyEl = document.getElementById('shopping-quick-writing-strategy');
  const contentFocusEl = document.getElementById('shopping-quick-content-focus');
  const postStatusEl = document.getElementById('shopping-quick-wp-post-status');
  const targetEls = [
    document.getElementById('shopping-quick-target-naver'),
    document.getElementById('shopping-quick-target-wordpress')
  ].filter(Boolean);

  if (naverCatEl) {
    const saved = localStorage.getItem('last_shopping_quick_naver_category') || '';
    naverCatEl.value = saved;
    naverCatEl.addEventListener('input', () => {
      localStorage.setItem('last_shopping_quick_naver_category', naverCatEl.value.trim());
    });
  }

  if (wpCatEl) {
    const saved = localStorage.getItem('last_shopping_quick_wp_category') || '';
    wpCatEl.value = saved;
    wpCatEl.addEventListener('input', () => {
      localStorage.setItem('last_shopping_quick_wp_category', wpCatEl.value.trim());
    });
  }

  if (strategyEl) {
    const saved = localStorage.getItem('last_shopping_quick_writing_strategy');
    if (saved === 'search' || saved === 'discovery') strategyEl.value = saved;
    strategyEl.addEventListener('change', () => {
      localStorage.setItem('last_shopping_quick_writing_strategy', strategyEl.value);
      updateShoppingQuickSettingsSummaries();
    });
  }

  if (contentFocusEl) {
    const saved = localStorage.getItem('last_shopping_quick_content_focus');
    if (['auto', 'product_intro', 'comparison', 'usage'].includes(saved)) contentFocusEl.value = saved;
    contentFocusEl.addEventListener('change', () => {
      localStorage.setItem('last_shopping_quick_content_focus', contentFocusEl.value);
      updateShoppingQuickSettingsSummaries();
    });
  }

  postStatusEl?.addEventListener('change', toggleShoppingQuickWpScheduleDate);
  targetEls.forEach((input) => input.addEventListener('change', () => {
    syncShoppingConnectionPicker();
    updateShoppingQuickSettingsSummaries();
  }));
  void loadShoppingConnections();
  toggleShoppingQuickWpScheduleDate();
  const category = document.getElementById('shopping-quick-category');
  if (category) category.value = (getShoppingTargetPlatform('shopping-quick') === 'wordpress' ? wpCatEl : naverCatEl)?.value || '';
  window.syncShoppingPublishSettings?.();
  updateShoppingQuickSettingsSummaries();
}
