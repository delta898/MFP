const SETTINGS_NEXT_TABS = Object.freeze(['core', 'ai', 'writing', 'extras', 'app', 'plugins']);
const SETTINGS_NEXT_CORE_TABS = Object.freeze(['content', 'publishing', 'hosting']);
const SETTINGS_NEXT_APP_TABS = Object.freeze(['external', 'input', 'general', 'appearance']);

let settingsNextActiveTab = 'core';
let settingsNextActiveCoreTab = 'content';
let settingsNextActiveAppTab = 'external';
let settingsNextMajorFields = {};
let settingsNextAccountOverview = null;
let settingsNextGoogleStatus = null;
let settingsNextNaverStatus = null;
let settingsNextNaverConnections = [];
let settingsNextNaverConnectionLimit = null;
let settingsNextNaverLoadVersion = 0;
let settingsNextWordPressConnections = [];
let settingsNextWordPressConnectionLimit = 0;
let settingsNextSheetVerification = null;
let settingsNextBound = false;
let settingsNextLoaded = false;
let settingsNextLoading = false;
let settingsNextStatusesLoaded = false;
let settingsNextStatusesLoading = null;
let settingsNextStatusesLoadingForce = false;
let settingsNextForcedStatusRefresh = null;
let settingsNextStatusChecks = { google: false, account: false, naver: false };
let settingsNextStatusErrors = { google: false, account: false, naver: false };
let settingsNextRefreshBusy = false;
let settingsNextGoogleBusy = false;
let settingsNextGoogleFlowId = '';
let settingsNextGoogleFlowAction = '';
let settingsNextAccountOverviewError = false;
const settingsNextDirtyScopes = new Set();
const settingsNextBusyScopes = new Set();
const settingsNextBusyActionByScope = new Map();

function isSettingsNextViewActive() {
  return document.getElementById('view-settings-next')?.classList.contains('active') === true;
}

function hasPendingSettingsNextChanges() {
  return settingsNextDirtyScopes.size > 0;
}

function settingsNextMarkScopeDirty(scope) {
  settingsNextDirtyScopes.add(scope);
}

function settingsNextClearScopeDirty(scope) {
  settingsNextDirtyScopes.delete(scope);
}

function settingsNextSetText(id, value) {
  const element = document.getElementById(id);
  if (element) element.textContent = String(value || '');
}

const settingsNextSetFeedback = setUiSettingsCardFeedback;

async function pollNaverLoginStatus(maxAttempts = 150, intervalMs = 2000) {
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    await new Promise(resolve => setTimeout(resolve, intervalMs));
    const data = await fetchJson('/api/v1/session/naver-login');
    const status = String(data?.status || '').trim().toLowerCase();
    if (status === 'success' || status === 'failed') return data;
  }
  return { status: 'failed', message: '로그인 확인 시간이 초과되었습니다.' };
}

function settingsNextScopeFeedbackId(scope) {
  return {
    content: 'settings-next-content-feedback',
    naver: 'settings-next-naver-feedback',
    wordpress: 'settings-next-wordpress-feedback'
  }[scope] || '';
}

function settingsNextSetScopeFeedback(scope, message = '', tone = 'neutral') {
  const id = settingsNextScopeFeedbackId(scope);
  if (id) settingsNextSetFeedback(id, message, tone);
}

function settingsNextSetStatus(id, label, tone = 'neutral') {
  const element = document.getElementById(id);
  if (!element) return;
  element.textContent = String(label || '');
  element.dataset.state = tone;
}

function settingsNextSetDot(element, tone = 'neutral') {
  if (element) element.dataset.tone = tone;
}

function settingsNextHasValidSheetUrl(value) {
  try {
    const url = new URL(String(value || '').trim());
    return url.protocol === 'https:'
      && url.hostname === 'docs.google.com'
      && /\/spreadsheets\/d\/[a-zA-Z0-9-_]+/i.test(url.pathname);
  } catch (_error) {
    return false;
  }
}

function settingsNextActivateTab(tabName) {
  const target = SETTINGS_NEXT_TABS.includes(String(tabName || '').trim())
    ? String(tabName).trim()
    : 'core';
  settingsNextActiveTab = target;
  document.querySelectorAll('[data-settings-next-tab]').forEach((button) => {
    const active = button.dataset.settingsNextTab === target;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', active ? 'true' : 'false');
    button.tabIndex = active ? 0 : -1;
  });
  document.querySelectorAll('.settings-next-panel').forEach((panel) => {
    const active = panel.id === `settings-next-panel-${target}`;
    panel.classList.toggle('active', active);
    panel.hidden = !active;
  });
  if (target === 'plugins' && typeof settingsNextPluginsLoad === 'function') {
    void settingsNextPluginsLoad();
  }
}

function settingsNextActivateCoreTab(tabName) {
  const target = SETTINGS_NEXT_CORE_TABS.includes(String(tabName || '').trim())
    ? String(tabName).trim()
    : 'content';
  settingsNextActiveCoreTab = target;
  document.querySelectorAll('[data-settings-next-core-tab]').forEach((button) => {
    const active = button.dataset.settingsNextCoreTab === target;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', active ? 'true' : 'false');
    button.tabIndex = active ? 0 : -1;
  });
  document.querySelectorAll('.settings-next-core-panel').forEach((panel) => {
    const active = panel.id === `settings-next-core-panel-${target}`;
    panel.classList.toggle('active', active);
    panel.hidden = !active;
  });
  document.querySelectorAll('[data-settings-next-core-action]').forEach((action) => {
    action.hidden = action.dataset.settingsNextCoreAction !== target;
  });
  if (target === 'hosting' && typeof settingsNextSiteHostingRefresh === 'function') {
    void settingsNextSiteHostingRefresh();
  }
}

function settingsNextActivateAppTab(tabName) {
  const target = SETTINGS_NEXT_APP_TABS.includes(String(tabName || '').trim())
    ? String(tabName).trim()
    : 'external';
  settingsNextActiveAppTab = target;
  document.querySelectorAll('[data-settings-next-app-tab]').forEach((button) => {
    const active = button.dataset.settingsNextAppTab === target;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', active ? 'true' : 'false');
    button.tabIndex = active ? 0 : -1;
  });
  document.querySelectorAll('.settings-next-app-panel').forEach((panel) => {
    const active = panel.id === `settings-next-app-panel-${target}`;
    panel.classList.toggle('active', active);
    panel.hidden = !active;
  });
}

function settingsNextScopeValues(scope) {
  if (scope === 'content') {
    return {
      GOOGLE_SHEET_URL: String(document.getElementById('settings-next-google-sheet-url')?.value || '').trim(),
      GOOGLE_SHEET_TITLE: String(document.getElementById('settings-next-google-sheet-title')?.value || '').trim(),
      GOOGLE_SHEET_AUTHORIZED_FILE_ID: String(document.getElementById('settings-next-google-sheet-authorized-id')?.value || '').trim()
    };
  }
  if (scope === 'naver') {
    return { NAVER_ID: String(document.getElementById('settings-next-naver-id')?.value || '').trim() };
  }
  if (scope === 'wordpress') {
    const enteredPassword = String(document.getElementById('settings-next-wordpress-app-password')?.value || '');
    return {
      WORDPRESS_URL: String(document.getElementById('settings-next-wordpress-url')?.value || '').trim(),
      WORDPRESS_USER_ID: String(document.getElementById('settings-next-wordpress-user-id')?.value || '').trim(),
      WORDPRESS_APP_PASSWORD: enteredPassword
    };
  }
  return {};
}

function settingsNextSavedScopeValues(scope) {
  if (scope === 'content') return {
    GOOGLE_SHEET_URL: String(settingsNextMajorFields.GOOGLE_SHEET_URL || '').trim(),
    GOOGLE_SHEET_TITLE: String(settingsNextMajorFields.GOOGLE_SHEET_TITLE || '').trim(),
    GOOGLE_SHEET_AUTHORIZED_FILE_ID: String(settingsNextMajorFields.GOOGLE_SHEET_AUTHORIZED_FILE_ID || '').trim()
  };
  if (scope === 'naver') return { NAVER_ID: String(settingsNextMajorFields.NAVER_ID || '').trim() };
  if (scope === 'wordpress') {
    return {
      WORDPRESS_URL: String(settingsNextMajorFields.WORDPRESS_URL || '').trim(),
      WORDPRESS_USER_ID: String(settingsNextMajorFields.WORDPRESS_USER_ID || '').trim(),
      WORDPRESS_APP_PASSWORD: ''
    };
  }
  return {};
}

function settingsNextSyncScopeDirty(scope) {
  const dirty = JSON.stringify(settingsNextScopeValues(scope)) !== JSON.stringify(settingsNextSavedScopeValues(scope));
  if (dirty) settingsNextDirtyScopes.add(scope);
  else settingsNextDirtyScopes.delete(scope);
  if (dirty) settingsNextSetScopeFeedback(scope, '');
  settingsNextUpdateSaveUi(scope);
}

function settingsNextUpdateSaveUi(scope) {
  const dirty = settingsNextDirtyScopes.has(scope);
  const busy = settingsNextBusyScopes.has(scope);
  const busyAction = settingsNextBusyActionByScope.get(scope) || '';
  if (scope === 'content') {
    const openButton = document.getElementById('settings-next-open-google-sheet');
    const createButton = document.getElementById('settings-next-google-sheet-create');
    const pickerButton = document.getElementById('settings-next-google-sheet-pick');
    const sheetUrl = String(document.getElementById('settings-next-google-sheet-url')?.value || '').trim();
    const sheetId = settingsNextExtractSheetId(sheetUrl);
    const authorizedId = String(document.getElementById('settings-next-google-sheet-authorized-id')?.value || '').trim();
    const transitionNeeded = Boolean(sheetId && authorizedId !== sheetId);
    if (openButton) openButton.disabled = busy;
    if (createButton) {
      const canCancel = settingsNextGoogleBusy && settingsNextGoogleFlowId && settingsNextGoogleFlowAction === 'create-sheet';
      createButton.disabled = busy || (settingsNextGoogleBusy && !canCancel);
      createButton.textContent = canCancel ? '인증 취소' : '새 파일 생성';
      createButton.classList.toggle('primary', !transitionNeeded);
      createButton.classList.toggle('secondary', transitionNeeded);
    }
    if (pickerButton) {
      const canCancel = settingsNextGoogleBusy && settingsNextGoogleFlowId && settingsNextGoogleFlowAction === 'pick-sheet';
      pickerButton.disabled = busy || (settingsNextGoogleBusy && !canCancel);
      pickerButton.textContent = canCancel ? '인증 취소' : (transitionNeeded ? '전환' : '기존 파일 선택');
      pickerButton.classList.toggle('primary', transitionNeeded);
      pickerButton.classList.toggle('secondary', !transitionNeeded);
    }
  }
  if (scope === 'naver') {
    const button = document.getElementById('settings-next-naver-login');
    const logoutButton = document.getElementById('settings-next-naver-logout');
    const hasId = Boolean(settingsNextScopeValues('naver').NAVER_ID);
    const loggedIn = settingsNextNaverStatus?.valid === true;
    if (button) {
      button.hidden = loggedIn && !dirty;
      button.disabled = !hasId || busy;
      button.textContent = busy && busyAction === 'login' ? '로그인 중...' : '로그인';
    }
    if (logoutButton) {
      logoutButton.disabled = busy;
      logoutButton.textContent = busy && busyAction === 'logout' ? '로그아웃 중...' : '로그아웃';
    }
  }
  if (scope === 'wordpress') {
    const button = document.getElementById('settings-next-wordpress-save');
    const values = settingsNextScopeValues('wordpress');
    const passwordConfigured = settingsNextMajorFields.WORDPRESS_APP_PASSWORD_CONFIGURED === true;
    const complete = Boolean(values.WORDPRESS_URL && values.WORDPRESS_USER_ID && (values.WORDPRESS_APP_PASSWORD || passwordConfigured));
    if (button) {
      button.disabled = !complete || busy;
      button.textContent = busy ? '연결 확인 중...' : '연결 확인';
    }
  }
}

function settingsNextSyncRefreshAvailability() {
  const busy = settingsNextRefreshBusy || settingsNextGoogleBusy || settingsNextBusyScopes.size > 0;
  document.querySelectorAll('[data-settings-next-refresh]').forEach((button) => {
    button.disabled = busy;
    button.setAttribute('aria-busy', String(settingsNextRefreshBusy));
  });
}

function settingsNextSetRefreshBusy(busy) {
  settingsNextRefreshBusy = busy;
  settingsNextSyncRefreshAvailability();
}

function settingsNextSetGoogleBusy(busy) {
  settingsNextGoogleBusy = busy;
  if (!busy) {
    settingsNextGoogleFlowId = '';
    settingsNextGoogleFlowAction = '';
  }
  settingsNextUpdateSaveUi('content');
  settingsNextSyncRefreshAvailability();
}

function settingsNextSetScopeBusy(scope, busy, action = '') {
  if (busy) {
    settingsNextBusyScopes.add(scope);
    settingsNextBusyActionByScope.set(scope, action);
  } else {
    settingsNextBusyScopes.delete(scope);
    settingsNextBusyActionByScope.delete(scope);
  }
  const form = document.getElementById(`settings-next-${scope}-form`);
  if (form) form.setAttribute('aria-busy', busy ? 'true' : 'false');
  ['content', 'naver', 'wordpress'].forEach(settingsNextUpdateSaveUi);
  settingsNextSyncRefreshAvailability();
}

function settingsNextApplyMajorFields(data = {}) {
  settingsNextMajorFields = { ...(data?.fields || data || {}) };
  if (!settingsNextDirtyScopes.has('content')) {
    const input = document.getElementById('settings-next-google-sheet-url');
    const titleInput = document.getElementById('settings-next-google-sheet-title');
    const authorizedId = document.getElementById('settings-next-google-sheet-authorized-id');
    if (input) input.value = String(settingsNextMajorFields.GOOGLE_SHEET_URL || '');
    if (titleInput) titleInput.value = String(settingsNextMajorFields.GOOGLE_SHEET_TITLE || '');
    if (authorizedId) authorizedId.value = String(settingsNextMajorFields.GOOGLE_SHEET_AUTHORIZED_FILE_ID || '');
    settingsNextRenderSheetSelection();
  }
  if (!settingsNextDirtyScopes.has('naver')) {
    const input = document.getElementById('settings-next-naver-id');
    if (input) input.value = String(settingsNextMajorFields.NAVER_ID || '');
  }
  if (!settingsNextDirtyScopes.has('wordpress')) {
    const url = document.getElementById('settings-next-wordpress-url');
    const user = document.getElementById('settings-next-wordpress-user-id');
    const password = document.getElementById('settings-next-wordpress-app-password');
    if (url) url.value = String(settingsNextMajorFields.WORDPRESS_URL || '');
    if (user) user.value = String(settingsNextMajorFields.WORDPRESS_USER_ID || '');
    if (password) {
      password.value = '';
      password.placeholder = settingsNextMajorFields.WORDPRESS_APP_PASSWORD_CONFIGURED ? '등록된 비밀번호 유지' : '애플리케이션 비밀번호';
    }
    settingsNextSetText(
      'settings-next-wordpress-password-hint',
      settingsNextMajorFields.WORDPRESS_APP_PASSWORD_CONFIGURED
        ? '비밀번호 등록됨 · 변경할 때만 새 비밀번호를 입력하세요.'
        : '등록된 값은 표시하지 않습니다. 새 비밀번호를 입력하세요.'
    );
  }
  ['content', 'naver'].forEach(settingsNextSyncScopeDirty);
  settingsNextRenderReadiness();
}

function settingsNextRenderSheetSelection() {
  const url = String(document.getElementById('settings-next-google-sheet-url')?.value || '').trim();
  const title = String(document.getElementById('settings-next-google-sheet-title')?.value || '').trim();
  const sheetId = settingsNextExtractSheetId(url);
  const authorizedId = String(document.getElementById('settings-next-google-sheet-authorized-id')?.value || '').trim();
  const migrationNeeded = Boolean(sheetId && authorizedId !== sheetId);
  const name = document.getElementById('settings-next-google-sheet-name');
  if (name) {
    name.textContent = title || (url ? '기존 방식으로 연결된 Spreadsheet' : '연결된 파일 없음');
    name.dataset.empty = url ? 'false' : 'true';
  }
  const openButton = document.getElementById('settings-next-open-google-sheet');
  if (openButton) {
    openButton.hidden = !url;
    openButton.textContent = migrationNeeded ? '기존 파일 열기 ↗' : '열기 ↗';
  }
  const migration = document.getElementById('settings-next-google-sheet-migration');
  if (migration) {
    migration.hidden = !migrationNeeded;
    migration.textContent = migrationNeeded
      ? '기존 연결을 전환해 주세요. 기존 Spreadsheet를 다시 선택해도 파일 내용은 바뀌지 않습니다.'
      : '';
  }
  const detail = document.getElementById('settings-next-google-sheet-detail');
  if (detail) {
    detail.hidden = migrationNeeded;
    detail.textContent = '새 파일은 내 Drive의 BlogGenius 폴더에 오늘 날짜 이름으로 생성됩니다.';
  }
  settingsNextUpdateSaveUi('content');
}

function settingsNextConnectionState(connection) {
  const state = String(connection?.status || '').trim().toLowerCase();
  return {
    connected: state === 'connected',
    configured: state === 'configured',
    warning: state === 'failed' || state === 'unverified' || state === 'reauth_required'
  };
}

function settingsNextRenderReadiness() {
  const sheet = settingsNextConnectionState(settingsNextAccountOverview?.connections?.google_sheets);
  const sheetUrl = String(settingsNextMajorFields.GOOGLE_SHEET_URL || '').trim();
  const sheetId = settingsNextExtractSheetId(sheetUrl);
  const authorizedId = String(settingsNextMajorFields.GOOGLE_SHEET_AUTHORIZED_FILE_ID || '').trim();
  const migrationNeeded = Boolean(sheetId && authorizedId !== sheetId);
  const hasSheetUrl = Boolean(sheetUrl);
  const localVerification = settingsNextSheetVerification?.spreadsheetId === sheetId ? settingsNextSheetVerification : null;
  const sheetAccessible = localVerification?.success === true || (!localVerification && sheet.connected);
  const sheetFailed = localVerification?.success === false;
  const sheetReadiness = document.getElementById('settings-next-sheet-readiness');
  const sheetDot = sheetReadiness?.closest('.ui-settings-readiness-card')?.querySelector('.settings-next-status-dot');
  settingsNextSetText(
    'settings-next-sheet-readiness',
    settingsNextStatusChecks.account ? '확인 중…'
      : settingsNextStatusErrors.account ? '확인 실패 · 이전 상태 유지'
      : migrationNeeded ? '기존 연결 전환 필요'
      : settingsNextAccountOverviewError && !settingsNextAccountOverview
      ? '연결 상태 확인 실패'
      : (sheetAccessible ? '연결됨' : (sheetFailed ? '연결 확인 실패' : (hasSheetUrl ? '연결 확인 필요' : '연결 필요')))
  );
  settingsNextSetDot(
    sheetDot,
    settingsNextStatusChecks.account ? 'neutral'
      : settingsNextStatusErrors.account ? 'warning'
      : migrationNeeded ? 'warning'
      : settingsNextAccountOverviewError && !settingsNextAccountOverview
      ? 'danger'
      : (sheetAccessible ? 'success' : (sheetFailed ? 'danger' : (hasSheetUrl ? 'warning' : 'danger')))
  );
  const contentStatusLabel = settingsNextStatusChecks.account
    ? '확인 중…'
    : settingsNextStatusErrors.account
      ? '확인 실패 · 이전 상태 유지'
      : migrationNeeded
        ? '전환 필요'
        : sheetAccessible
          ? '연결됨'
          : sheetFailed ? '연결 확인 실패' : (hasSheetUrl ? '연결 확인 필요' : '연결 필요');
  const contentStatusTone = settingsNextStatusChecks.account
    ? 'neutral'
    : settingsNextStatusErrors.account
      ? 'warning'
      : migrationNeeded ? 'warning' : (sheetAccessible ? 'success' : (sheetFailed ? 'danger' : (hasSheetUrl ? 'warning' : 'neutral')));
  settingsNextSetStatus('settings-next-content-status', contentStatusLabel, contentStatusTone);
  const wordpress = settingsNextConnectionState(settingsNextAccountOverview?.connections?.wordpress);
  const wordpressConfigured = Boolean(settingsNextMajorFields.WORDPRESS_URL
    && settingsNextMajorFields.WORDPRESS_USER_ID
    && settingsNextMajorFields.WORDPRESS_APP_PASSWORD_CONFIGURED);
  const defaultNaverConnection = settingsNextNaverConnections.find((connection) => connection.isDefault === true);
  const naverReason = defaultNaverConnection?.loginState === 'expired' ? 'expired' : String(settingsNextNaverStatus?.reason || '').trim().toLowerCase();
  const naverValid = defaultNaverConnection ? defaultNaverConnection.loginState === 'success' : settingsNextNaverStatus?.valid === true;
  const naverChecking = defaultNaverConnection?.loginState === 'checking';
  const naverCheckFailed = Boolean(defaultNaverConnection && ['failed', 'check_failed'].includes(defaultNaverConnection.loginState));
  const naverReadinessTone = naverValid ? 'success' : (naverReason === 'expired' ? 'warning' : 'danger');
  settingsNextSetText(
    'settings-next-naver-readiness',
    (settingsNextStatusChecks.naver || naverChecking) ? '확인 중…' : (naverCheckFailed ? '상태 확인 실패' : (defaultNaverConnection ? (naverValid ? '로그인됨' : (naverReason === 'expired' ? '다시 로그인 필요' : '로그인 필요')) : settingsNextStatusErrors.naver ? '확인 실패 · 이전 상태 유지' : naverValid
      ? '로그인됨'
      : (naverReason === 'check_failed'
        ? '상태 확인 실패'
      : (naverReason === 'expired' ? '다시 로그인 필요' : (settingsNextMajorFields.NAVER_ID ? '로그인 필요' : 'ID 필요')))))
  );
  settingsNextSetDot(document.getElementById('settings-next-naver-readiness-dot'), (settingsNextStatusChecks.naver || naverChecking) ? 'neutral' : (naverCheckFailed ? 'warning' : (defaultNaverConnection ? naverReadinessTone : (settingsNextStatusErrors.naver ? 'warning' : naverReadinessTone))));

  const wordpressStatusUnavailable = settingsNextAccountOverviewError && !settingsNextAccountOverview;
  settingsNextSetText(
    'settings-next-wordpress-readiness',
    settingsNextStatusChecks.account ? '확인 중…' : settingsNextStatusErrors.account ? '확인 실패 · 이전 상태 유지' : wordpressStatusUnavailable
      ? '상태 확인 실패'
      : (wordpress.connected ? '연결됨' : (wordpressConfigured ? '연결 확인 필요' : '설정 필요'))
  );
  settingsNextSetDot(
    document.getElementById('settings-next-wordpress-readiness-dot'),
    settingsNextStatusChecks.account ? 'neutral' : (settingsNextStatusErrors.account ? 'warning' : (wordpressStatusUnavailable ? 'danger' : (wordpress.connected ? 'success' : (wordpressConfigured ? 'warning' : 'danger'))))
  );

  settingsNextSetStatus(
    'settings-next-wordpress-status',
    settingsNextStatusChecks.account ? '확인 중…' : (settingsNextStatusErrors.account ? '확인 실패 · 이전 상태 유지' : (wordpress.connected ? '연결됨' : (wordpressConfigured ? '확인 필요' : '미설정'))),
    settingsNextStatusChecks.account ? 'neutral' : (settingsNextStatusErrors.account ? 'warning' : (wordpress.connected ? 'success' : (wordpressConfigured ? 'warning' : 'neutral')))
  );
}

function settingsNextRenderGoogleStatus(data = {}) {
  settingsNextGoogleStatus = data;
  settingsNextRenderReadiness();
}

function settingsNextExtractSheetId(value = '') {
  return String(value || '').match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/i)?.[1] || '';
}

function settingsNextRenderNaverStatus(data = {}) {
  settingsNextNaverStatus = data;
  const valid = data?.valid === true;
  const reason = String(data?.reason || '').trim();
  settingsNextSetStatus(
    'settings-next-naver-status',
    settingsNextStatusChecks.naver ? '확인 중…' : (settingsNextStatusErrors.naver ? '확인 실패 · 이전 상태 유지' : (valid ? '로그인됨' : (reason === 'expired' ? '로그인 만료' : (reason === 'check_failed' ? '확인 실패' : '로그아웃됨')))),
    settingsNextStatusChecks.naver ? 'neutral' : (settingsNextStatusErrors.naver ? 'warning' : (valid ? 'success' : (reason === 'expired' || reason === 'check_failed' ? 'warning' : 'neutral')))
  );
  settingsNextSetText(
    'settings-next-naver-detail',
    valid ? '네이버 로그인 세션이 정상입니다.' : (data?.message || (reason === 'expired' ? '세션이 만료되었습니다. 다시 로그인해 주세요.' : '로그인 정보가 없습니다.'))
  );
  const logout = document.getElementById('settings-next-naver-logout');
  const login = document.getElementById('settings-next-naver-login');
  if (logout) logout.hidden = !valid;
  if (login) login.hidden = valid && !settingsNextDirtyScopes.has('naver');
  settingsNextRenderReadiness();
}

async function settingsNextLoadStatuses({ force = false } = {}) {
  if (settingsNextStatusesLoading) {
    if (force && !settingsNextStatusesLoadingForce) {
      if (!settingsNextForcedStatusRefresh) {
        settingsNextForcedStatusRefresh = settingsNextStatusesLoading
          .then(() => settingsNextLoadStatuses({ force: true }))
          .finally(() => { settingsNextForcedStatusRefresh = null; });
      }
      return settingsNextForcedStatusRefresh;
    }
    return settingsNextStatusesLoading;
  }
  if (settingsNextStatusesLoaded && !force) return;
  settingsNextStatusChecks = { google: true, account: true, naver: true };
  settingsNextStatusErrors = { google: false, account: false, naver: false };
  settingsNextStatusesLoadingForce = force;
  settingsNextRenderReadiness();
  settingsNextSetStatus('settings-next-naver-status', '확인 중…', 'neutral');
  const failures = [];
  const settleStatus = async (key, label, request, onSuccess, onFailure) => {
    try {
      onSuccess(await request);
    } catch (_error) {
      failures.push(label);
      settingsNextStatusErrors[key] = true;
      onFailure();
    } finally {
      settingsNextStatusChecks[key] = false;
      if (key === 'naver' && settingsNextNaverStatus) {
        settingsNextRenderNaverStatus(settingsNextNaverStatus);
      }
      settingsNextRenderReadiness();
    }
  };
  settingsNextStatusesLoading = Promise.all([
    settleStatus('google', 'Google 계정', fetchJson('/api/v1/google-oauth/status'),
      settingsNextRenderGoogleStatus,
      () => { if (!settingsNextGoogleStatus) settingsNextRenderGoogleStatus({ state: 'error', message: 'Google 연결 상태를 확인하지 못했습니다.' }); }),
    settleStatus('account', 'Spreadsheet와 발행 채널', fetchJson(`/api/v1/account/overview?quiet=1${force ? '&force=1' : ''}`),
      (overview) => { settingsNextAccountOverviewError = false; settingsNextAccountOverview = overview; },
      () => { settingsNextAccountOverviewError = true; }),
    settleStatus('naver', '네이버 로그인', fetchJson(`/api/v1/session/naver${force ? '?force=1' : ''}`),
      settingsNextRenderNaverStatus,
      () => { if (!settingsNextNaverStatus) settingsNextRenderNaverStatus({ valid: false, reason: 'check_failed', message: '네이버 로그인 상태를 확인하지 못했습니다.' }); })
  ]).then(() => {
    settingsNextStatusesLoaded = true;
    settingsNextSetFeedback(
      'settings-next-load-feedback',
      failures.length > 0 ? `${failures.join(', ')} 상태를 확인하지 못했습니다. 마지막으로 확인한 정보는 유지했습니다.` : '',
      failures.length > 0 ? 'danger' : 'neutral'
    );
    settingsNextRenderReadiness();
  }).finally(() => {
    settingsNextStatusesLoading = null;
    settingsNextStatusesLoadingForce = false;
  });
  return settingsNextStatusesLoading;
}

async function loadSettingsNext() {
  if (settingsNextLoading || settingsNextLoaded) return;
  settingsNextLoading = true;
  void settingsNextLoadStatuses();
  void settingsNextLoadWritingDefaults();
  void loadSettingsNextOptionalServices();
  void settingsNextLoadNaverConnections();
  void settingsNextLoadWordPressConnections();
  try {
    const results = await Promise.allSettled([
      fetchJson('/api/v1/settings/core-connections').then(settingsNextApplyMajorFields),
      fetchJson('/api/v1/settings/ai-roles').then(loadSettingsNextAi)
    ]);
    settingsNextLoaded = results.every((result) => result.status === 'fulfilled');
    if (!settingsNextLoaded) {
      const failed = results.find((result) => result.status === 'rejected')?.reason;
      settingsNextSetFeedback('settings-next-load-feedback', failed?.message || '저장된 설정을 불러오지 못했습니다. 다시 시도해 주세요.', 'danger');
    }
  } finally {
    settingsNextLoading = false;
  }
}

function settingsNextRenderNaverConnections() {
  const list = document.getElementById('settings-next-naver-connections');
  const limit = document.getElementById('settings-next-naver-limit');
  if (!list) return;
  const activeCount = settingsNextNaverConnections.filter((connection) => connection.active).length;
  if (limit) limit.textContent = settingsNextNaverConnectionLimit === null
    ? `활성 ${activeCount}개 · 플랜 한도 확인 중…`
    : `활성 ${activeCount}개 · 플랜 한도 ${settingsNextNaverConnectionLimit}개`;
  list.replaceChildren();
  if (!settingsNextNaverConnections.length) list.textContent = '등록된 네이버 연결이 없습니다.';
  settingsNextNaverConnections.forEach((connection) => {
    const row = document.createElement('article');
    row.className = 'settings-next-naver-connection';
    row.dataset.connectionId = connection.id;
    const heading = document.createElement('div');
    heading.className = 'settings-next-naver-connection-heading';
    const label = document.createElement('label');
    label.className = 'ui-settings-field settings-next-naver-connection-name';
    label.setAttribute('aria-label', '네이버 ID');
    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.value = String(connection.userId || '');
    nameInput.readOnly = true;
    nameInput.dataset.naverConnectionUserId = 'true';
    label.append(nameInput);
    const status = document.createElement('span');
    status.className = 'ui-status-badge';
    status.dataset.connectionStatus = 'true';
    const loginState = connection.loginState || (connection.loginStatus === '로그인 완료' ? 'success' : 'idle');
    status.dataset.state = connection.limitPaused ? 'neutral' : loginState === 'success' ? 'success' : loginState === 'failed' ? 'danger' : 'neutral';
    status.textContent = connection.limitPaused ? '플랜 한도로 일시 중지' : connection.loginStatus || (loginState === 'success' ? '로그인 완료' : '로그인 필요');
    heading.append(label);
    const identity = document.createElement('p');
    identity.className = 'settings-next-naver-connection-ids';
    identity.textContent = `블로그 ID ${connection.blogId}`;
    heading.append(identity, status);
    const controls = document.createElement('div');
    controls.className = 'settings-next-naver-connection-controls';
    const activeLabel = document.createElement('label');
    const active = document.createElement('input');
    active.type = 'checkbox';
    active.checked = connection.active !== false;
    active.dataset.connectionActive = 'true';
    activeLabel.append(active, document.createTextNode(' 활성'));
    const defaultLabel = document.createElement('label');
    const isDefault = document.createElement('input');
    isDefault.type = 'radio';
    isDefault.name = 'settings-next-naver-default';
    isDefault.checked = connection.isDefault === true;
    isDefault.dataset.connectionDefault = 'true';
    defaultLabel.append(isDefault, document.createTextNode(' 기본'));
    const login = document.createElement('button');
    login.type = 'button'; login.className = 'secondary'; login.dataset.connectionLogin = 'start'; login.textContent = '로그인';
    login.disabled = loginState === 'success' || loginState === 'running';
    const logout = document.createElement('button');
    logout.type = 'button'; logout.className = 'ghost ui-danger-action'; logout.dataset.connectionLogin = 'logout'; logout.textContent = '로그아웃';
    logout.disabled = !['success', 'expired', 'failed', 'unchecked'].includes(loginState) || loginState === 'running';
    const remove = document.createElement('button');
    remove.type = 'button'; remove.className = 'ghost ui-danger-action'; remove.dataset.connectionRemove = 'true'; remove.textContent = '삭제';
    controls.append(activeLabel, defaultLabel, login, logout, remove);
    row.append(heading, controls);
    list.append(row);
  });
}

function settingsNextRenderWordPressConnections() {
  const list = document.getElementById('settings-next-wordpress-connections');
  const limit = document.getElementById('settings-next-wordpress-limit');
  if (!list) return;
  const activeCount = settingsNextWordPressConnections.filter((connection) => connection.active).length;
  if (limit) limit.textContent = `활성 ${activeCount}개 · 플랜 한도 ${settingsNextWordPressConnectionLimit}개`;
  list.replaceChildren();
  settingsNextWordPressConnections.forEach((connection) => {
    const row = document.createElement('article');
    row.className = 'settings-next-naver-connection settings-next-wordpress-connection';
    row.dataset.connectionId = connection.id;
    const heading = document.createElement('div');
    heading.className = 'settings-next-naver-connection-heading';
    const label = document.createElement('label');
    label.className = 'ui-settings-field settings-next-naver-connection-name';
    label.setAttribute('aria-label', '표시 이름');
    const name = document.createElement('input');
    name.type = 'text'; name.value = String(connection.siteUrl || connection.label || ''); name.readOnly = true; name.setAttribute('aria-label', '사이트 주소');
    label.append(name);
    const identity = document.createElement('p');
    identity.className = 'settings-next-naver-connection-ids';
    identity.textContent = `사용자 ID ${connection.userId}`;
    const status = document.createElement('span');
    status.className = 'ui-status-badge'; status.dataset.state = connection.limitPaused ? 'neutral' : connection.verificationState === 'success' ? 'success' : connection.verificationState === 'failed' ? 'danger' : 'neutral';
    status.textContent = connection.limitPaused ? '플랜 한도로 일시 중지' : connection.verificationState === 'success'
      ? '연동 성공'
      : connection.verificationMessage || '확인 전';
    heading.append(label, identity, status);
    const controls = document.createElement('div');
    controls.className = 'settings-next-naver-connection-controls';
    const activeLabel = document.createElement('label');
    const active = document.createElement('input');
    active.type = 'checkbox'; active.checked = connection.active !== false; active.dataset.connectionActive = 'true';
    activeLabel.append(active, document.createTextNode(' 활성'));
    const defaultLabel = document.createElement('label');
    const isDefault = document.createElement('input');
    isDefault.type = 'radio'; isDefault.name = 'settings-next-wordpress-default'; isDefault.checked = connection.isDefault === true; isDefault.dataset.connectionDefault = 'true';
    defaultLabel.append(isDefault, document.createTextNode(' 기본'));
    const remove = document.createElement('button');
    remove.type = 'button'; remove.className = 'ghost ui-danger-action'; remove.dataset.wordpressConnectionRemove = 'true'; remove.textContent = '삭제';
    const verify = document.createElement('button');
    verify.type = 'button'; verify.className = 'secondary'; verify.dataset.wordpressConnectionVerify = 'true'; verify.textContent = '연결 확인';
    verify.disabled = connection.verificationRunning === true;
    const editCredentials = document.createElement('button');
    editCredentials.type = 'button'; editCredentials.className = 'ghost'; editCredentials.dataset.wordpressCredentialsToggle = 'true'; editCredentials.textContent = '연결 정보 변경';
    controls.append(activeLabel, defaultLabel, verify, editCredentials, remove);
    const passwordEditor = document.createElement('div');
    passwordEditor.className = 'ui-settings-field settings-next-naver-connection-password settings-next-wordpress-credentials';
    passwordEditor.hidden = true;
    const userId = document.createElement('input');
    userId.type = 'text'; userId.autocomplete = 'username'; userId.placeholder = `새 사용자 ID (현재: ${connection.userId || '없음'})`; userId.dataset.wordpressUserIdInput = 'true';
    const password = document.createElement('input');
    password.type = 'password'; password.autocomplete = 'new-password'; password.placeholder = '새 앱 비밀번호 (선택)'; password.dataset.wordpressPasswordInput = 'true';
    const saveCredentials = document.createElement('button');
    saveCredentials.type = 'button'; saveCredentials.className = 'secondary'; saveCredentials.dataset.wordpressCredentialsSave = 'true'; saveCredentials.textContent = '변경 저장';
    const cancelCredentials = document.createElement('button');
    cancelCredentials.type = 'button'; cancelCredentials.className = 'ghost'; cancelCredentials.dataset.wordpressCredentialsCancel = 'true'; cancelCredentials.textContent = '취소';
    passwordEditor.append(userId, password, saveCredentials, cancelCredentials);
    row.append(heading, controls, passwordEditor);
    list.append(row);
  });
}

function settingsNextActiveConnectionCount(provider) {
  const listId = provider === 'wordpress' ? 'settings-next-wordpress-connections' : 'settings-next-naver-connections';
  const list = document.getElementById(listId);
  if (!list) return 0;
  return [...list.querySelectorAll('[data-connection-active]')].filter((input) => input.checked).length;
}

function settingsNextGuardConnectionActivation(event, provider, limit) {
  if (!event.target.matches('[data-connection-active]') || !event.target.checked) return false;
  if (settingsNextActiveConnectionCount(provider) <= limit) return false;
  event.target.checked = false;
  const title = provider === 'wordpress' ? '워드프레스' : '네이버';
  const feedbackId = provider === 'wordpress' ? 'settings-next-wordpress-feedback' : 'settings-next-naver-feedback';
  settingsNextSetFeedback(feedbackId, `현재 플랜에서는 ${title} 연결을 ${limit}개까지 활성화할 수 있습니다. 먼저 다른 연결을 비활성화하거나 플랜을 변경해 주세요.`, 'danger');
  return true;
}

async function settingsNextLoadWordPressConnections() {
  try {
    const data = await fetchJson('/api/v1/settings/wordpress-connections');
    settingsNextWordPressConnections = Array.isArray(data.connections) ? data.connections.map((item) => ({ ...item })) : [];
    settingsNextWordPressConnectionLimit = Number.isSafeInteger(data.connectionLimit) && data.connectionLimit >= 0 ? data.connectionLimit : 0;
    settingsNextRenderWordPressConnections();
  } catch (error) {
    settingsNextSetFeedback('settings-next-wordpress-feedback', error?.message || '워드프레스 연결을 불러오지 못했습니다.', 'danger');
  }
}

async function settingsNextSaveWordPressConnections() {
  const rows = [...(document.getElementById('settings-next-wordpress-connections')?.querySelectorAll('[data-connection-id]') || [])];
  const previousById = new Map(settingsNextWordPressConnections.map((connection) => [connection.id, connection]));
  const credentialsChangedIds = new Set();
  const connections = rows.map((row) => {
    const previous = previousById.get(row.dataset.connectionId) || {};
    const editedUserId = row.querySelector('[data-wordpress-user-id-input]')?.value.trim() || '';
    const editedAppPassword = row.querySelector('[data-wordpress-password-input]')?.value.trim() || '';
    const userId = editedUserId || previous.pendingUserId || previous.userId;
    if (previous.id && (userId !== previous.userId || editedAppPassword || previous.pendingAppPassword)) {
      credentialsChangedIds.add(previous.id);
    }
    return {
      id: previous.id,
      siteUrl: previous.siteUrl,
      userId,
      label: row.querySelector('[data-connection-field="label"]')?.value.trim() || '',
      active: row.querySelector('[data-connection-active]')?.checked === true,
      isDefault: row.querySelector('[data-connection-default]')?.checked === true,
      legacy: previous.legacy === true,
      createdAt: previous.createdAt || '',
      ...((editedAppPassword || previous.pendingAppPassword) ? { appPassword: editedAppPassword || previous.pendingAppPassword } : {})
    };
  });
  const defaultConnectionId = rows.find((row) => row.querySelector('[data-connection-default]')?.checked)?.dataset.connectionId || '';
  const data = await putJson('/api/v1/settings/wordpress-connections', { connections, defaultConnectionId });
  settingsNextWordPressConnections = (data.connections || []).map((connection) => {
    const previous = previousById.get(connection.id);
    if (!previous || credentialsChangedIds.has(connection.id)) return { ...connection };
    return {
      ...connection,
      verificationState: previous.verificationState,
      verificationMessage: previous.verificationMessage
    };
  });
  settingsNextRenderWordPressConnections();
  settingsNextClearScopeDirty('wordpress-connections');
  settingsNextSetFeedback('settings-next-wordpress-feedback', '워드프레스 연결 설정을 저장했습니다.', 'success');
}

async function settingsNextVerifyWordPressConnection(button) {
  const row = button.closest('[data-connection-id]');
  const connectionId = row?.dataset.connectionId;
  if (!connectionId) return;
  const connection = settingsNextWordPressConnections.find((item) => item.id === connectionId);
  if (!connection) return;
  connection.verificationRunning = true;
  connection.verificationMessage = '확인 중…';
  settingsNextRenderWordPressConnections();
  const activeRow = [...(document.getElementById('settings-next-wordpress-connections')?.querySelectorAll('[data-connection-id]') || [])]
    .find((item) => item.dataset.connectionId === connectionId);
  const verifyButton = activeRow?.querySelector('[data-wordpress-connection-verify]');
  if (verifyButton) verifyButton.disabled = true;
  try {
    const result = await postJson('/api/v1/session/wordpress-verify', { connectionId });
    settingsNextWordPressConnections = settingsNextWordPressConnections.map((item) => item.id === connectionId
      ? { ...item, verificationRunning: false, verificationState: result.success ? 'success' : 'failed', verificationMessage: result.message || (result.success ? '연결됨' : '연결 실패') }
      : item);
    settingsNextSetFeedback('settings-next-wordpress-feedback', result.message || (result.success ? '워드프레스 연결이 확인됐습니다.' : '워드프레스 연결 확인에 실패했습니다.'), result.success ? 'success' : 'danger');
  } catch (error) {
    settingsNextWordPressConnections = settingsNextWordPressConnections.map((item) => item.id === connectionId
      ? { ...item, verificationRunning: false, verificationState: 'failed', verificationMessage: '확인 실패' }
      : item);
    settingsNextSetFeedback('settings-next-wordpress-feedback', error?.message || '워드프레스 연결 확인에 실패했습니다.', 'danger');
  }
  settingsNextRenderWordPressConnections();
}

function settingsNextSetNaverLoginStatus(connectionId, status = {}) {
  const state = String(status.status || 'idle').toLowerCase();
  const labels = { success: '로그인 완료', expired: '로그인 만료', idle: '로그인 필요', unchecked: '확인 필요', running: '로그인 진행 중…', failed: '로그인 실패', check_failed: '로그인 확인 실패' };
  const loginStatus = labels[state] || '로그인 상태 확인 필요';
  settingsNextNaverConnections = settingsNextNaverConnections.map((connection) => connection.id === connectionId
    ? { ...connection, loginState: state, loginStatus }
    : connection);
  const row = [...(document.getElementById('settings-next-naver-connections')?.querySelectorAll('[data-connection-id]') || [])]
    .find((item) => item.dataset.connectionId === connectionId);
  if (!row) return;
  const statusElement = row.querySelector('[data-connection-status]');
  const loginButton = row.querySelector('[data-connection-login="start"]');
  const logoutButton = row.querySelector('[data-connection-login="logout"]');
  if (statusElement) {
    statusElement.textContent = settingsNextNaverConnections.find((item) => item.id === connectionId)?.limitPaused
      ? '플랜 한도로 일시 중지' : status.message && state === 'running' ? status.message : loginStatus;
    statusElement.dataset.state = state === 'success' ? 'success' : ['failed', 'check_failed', 'expired'].includes(state) ? 'warning' : 'neutral';
  }
  if (loginButton) loginButton.disabled = state === 'success' || state === 'running';
  if (logoutButton) logoutButton.disabled = !['success', 'expired', 'failed', 'check_failed', 'unchecked'].includes(state) || state === 'running';
  settingsNextRenderReadiness();
}

async function settingsNextLoadNaverConnections() {
  const version = ++settingsNextNaverLoadVersion;
  const list = document.getElementById('settings-next-naver-connections');
  if (list && !settingsNextNaverConnections.length) list.textContent = '저장된 계정을 불러오는 중…';
  try {
    const data = await fetchJson('/api/v1/settings/naver-connections/catalog');
    if (version !== settingsNextNaverLoadVersion) return;
    settingsNextNaverConnections = (Array.isArray(data.connections) ? data.connections : [])
      .map((item) => ({ ...item, loginState: 'checking', loginStatus: '로그인 확인 중…' }));
    settingsNextNaverConnectionLimit = null;
    settingsNextRenderNaverConnections();
    settingsNextRenderReadiness();

    // The license and session checks may contact external services. Keep them
    // independent of the locally stored account list and of each other.
    const ids = settingsNextNaverConnections.map((connection) => connection.id);
    void fetchJson('/api/v1/settings/naver-connections').then((limited) => {
      if (version !== settingsNextNaverLoadVersion) return;
      settingsNextNaverConnectionLimit = Number.isSafeInteger(limited.connectionLimit) && limited.connectionLimit >= 0
        ? limited.connectionLimit : null;
      const sameCatalog = ids.length === settingsNextNaverConnections.length
        && ids.every((id, index) => settingsNextNaverConnections[index]?.id === id);
      if (sameCatalog && !settingsNextDirtyScopes.has('naver-connections')) {
        const effective = new Map((limited.connections || []).map((item) => [item.id, item]));
        settingsNextNaverConnections = settingsNextNaverConnections.map((item) => {
          const applied = effective.get(item.id);
          if (!applied) return item;
          const row = [...(list?.querySelectorAll('[data-connection-id]') || [])]
            .find((element) => element.dataset.connectionId === item.id);
          const active = row?.querySelector('[data-connection-active]');
          const preferred = row?.querySelector('[data-connection-default]');
          if (active) active.checked = applied.active === true;
          if (preferred) preferred.checked = applied.isDefault === true;
          const badge = row?.querySelector('[data-connection-status]');
          if (badge) {
            badge.textContent = applied.limitPaused ? '플랜 한도로 일시 중지' : item.loginStatus || '로그인 필요';
            badge.dataset.state = applied.limitPaused ? 'neutral' : item.loginState === 'success' ? 'success'
              : ['failed', 'expired'].includes(item.loginState) ? 'warning' : 'neutral';
          }
          return { ...item, active: applied.active, isDefault: applied.isDefault, limitPaused: applied.limitPaused };
        });
      }
      const limit = document.getElementById('settings-next-naver-limit');
      const count = settingsNextNaverConnections.filter((item) => item.active).length;
      if (limit) limit.textContent = settingsNextNaverConnectionLimit === null
        ? `활성 ${count}개 · 플랜 한도 확인 실패` : `활성 ${count}개 · 플랜 한도 ${settingsNextNaverConnectionLimit}개`;
      settingsNextRenderReadiness();
    }).catch(() => {
      if (version !== settingsNextNaverLoadVersion) return;
      const limit = document.getElementById('settings-next-naver-limit');
      if (limit) limit.textContent = '플랜 한도 확인 실패';
    });

    await Promise.all(ids.map(async (id) => {
      let status;
      try {
        status = await fetchJson(`/api/v1/session/naver-login?connectionId=${encodeURIComponent(id)}&verify=true`);
      } catch (_error) { status = { status: 'check_failed' }; }
      if (version !== settingsNextNaverLoadVersion
        || settingsNextNaverConnections.find((item) => item.id === id)?.loginState !== 'checking') return;
      settingsNextSetNaverLoginStatus(id, status);
    }));
  } catch (error) {
    if (version !== settingsNextNaverLoadVersion) return;
    if (list && !settingsNextNaverConnections.length) list.textContent = '계정 목록을 불러오지 못했습니다.';
    settingsNextSetFeedback('settings-next-naver-feedback', error?.message || '네이버 연결을 불러오지 못했습니다.', 'danger');
  }
}

async function settingsNextSaveNaverConnections() {
  const rows = [...(document.getElementById('settings-next-naver-connections')?.querySelectorAll('[data-connection-id]') || [])];
  const connections = rows.map((row) => {
    const previous = settingsNextNaverConnections.find((item) => item.id === row.dataset.connectionId) || {};
    return {
      id: previous.id,
      userId: previous.userId,
      blogId: previous.blogId,
      label: previous.label || previous.blogId || previous.userId || '',
      active: row.querySelector('[data-connection-active]')?.checked === true,
      isDefault: row.querySelector('[data-connection-default]')?.checked === true,
      legacy: previous.legacy === true,
      createdAt: previous.createdAt || ''
    };
  });
    const defaultConnectionId = rows.find((row) => row.querySelector('[data-connection-default]')?.checked)?.dataset.connectionId || '';
  const data = await putJson('/api/v1/settings/naver-connections', { connections, defaultConnectionId });
  const previousLoginStatuses = new Map(settingsNextNaverConnections.map((connection) => [connection.id, {
    loginState: connection.loginState,
    loginStatus: connection.loginStatus
  }]));
  settingsNextNaverConnections = (data.connections || []).map((connection) => ({
    ...connection,
    ...(previousLoginStatuses.has(connection.id) ? previousLoginStatuses.get(connection.id) : {})
  }));
  settingsNextRenderNaverConnections();
  settingsNextSetFeedback('settings-next-naver-feedback', '네이버 연결 설정을 저장했습니다.', 'success');
}

async function settingsNextNaverConnectionLogin(button, action) {
  const row = button.closest('[data-connection-id]');
  const connectionId = row?.dataset.connectionId;
  if (!connectionId) return;
  const status = row.querySelector('[data-connection-status]');
  button.disabled = true;
  try {
    if (action === 'logout') {
      await postJson('/api/v1/session/naver-login/logout', { connectionId });
      settingsNextSetNaverLoginStatus(connectionId, { status: 'idle' });
      return;
    }
    settingsNextSetNaverLoginStatus(connectionId, { status: 'running' });
    await postJson('/api/v1/session/naver-login/start', { connectionId });
    for (let attempt = 0; attempt < 300; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      const current = await fetchJson(`/api/v1/session/naver-login?connectionId=${encodeURIComponent(connectionId)}`);
      settingsNextSetNaverLoginStatus(connectionId, current);
      if (!current.isRunning) {
        break;
      }
    }
  } catch (error) {
    settingsNextSetNaverLoginStatus(connectionId, { status: 'failed' });
    if (status) status.textContent = error?.message || '로그인 처리 실패';
  }
}

function settingsNextValidateScope(scope, values) {
  if (scope === 'content') {
    if (!values.GOOGLE_SHEET_URL) return 'Spreadsheet 주소를 입력해 주세요.';
    if (!settingsNextHasValidSheetUrl(values.GOOGLE_SHEET_URL)) {
      return 'Google Spreadsheet의 HTTPS 주소를 입력해 주세요.';
    }
  }
  if (scope === 'naver' && !values.NAVER_ID) return '네이버 ID를 입력해 주세요.';
  if (scope === 'wordpress') {
    if (!values.WORDPRESS_URL || !values.WORDPRESS_USER_ID
      || (!values.WORDPRESS_APP_PASSWORD && !settingsNextMajorFields.WORDPRESS_APP_PASSWORD_CONFIGURED)) {
      return '사이트 주소, 사용자 ID와 애플리케이션 비밀번호를 모두 입력해 주세요.';
    }
    try {
      const url = new URL(values.WORDPRESS_URL);
      if (!['http:', 'https:'].includes(url.protocol)) return '워드프레스 사이트 주소를 확인해 주세요.';
    } catch (_error) {
      return '올바른 워드프레스 사이트 주소를 입력해 주세요.';
    }
  }
  return '';
}

async function settingsNextSaveScope(scope) {
  if (settingsNextBusyScopes.has(scope)) return false;
  const values = settingsNextScopeValues(scope);
  const validationMessage = settingsNextValidateScope(scope, values);
  if (validationMessage) {
    settingsNextSetScopeFeedback(scope, validationMessage, 'danger');
    return false;
  }
  settingsNextSetScopeBusy(scope, true, 'apply');
  settingsNextSetScopeFeedback(scope, '');
  try {
    const data = await postJson('/api/v1/settings/core-connections', { scope, values });
    settingsNextClearScopeDirty(scope);
    settingsNextMajorFields = { ...(data?.fields || {}) };
    settingsNextApplyMajorFields(data);
    uiSheetsReady = false;
    return true;
  } catch (error) {
    settingsNextSetScopeFeedback(scope, error.message || '변경사항을 반영하지 못했습니다.', 'danger');
    return false;
  } finally {
    settingsNextSetScopeBusy(scope, false);
  }
}

async function settingsNextSubmitNaver(event) {
  event.preventDefault();
  if (settingsNextBusyScopes.has('naver')) return;
  const hadChanges = settingsNextDirtyScopes.has('naver');
  if (hadChanges && !await settingsNextSaveScope('naver')) return;
  settingsNextSetScopeBusy('naver', true, 'login');
  settingsNextSetScopeFeedback('naver', '');
  try {
    await postJson('/api/v1/session/naver-login/start', {});
    const result = await pollNaverLoginStatus();
    if (String(result?.status || '').trim().toLowerCase() !== 'success') {
      throw new Error(result?.error || result?.message || '로그인 완료를 확인하지 못했습니다.');
    }
    const status = await fetchJson('/api/v1/session/naver?force=1');
    settingsNextRenderNaverStatus(status);
    settingsNextSetScopeFeedback('naver', '');
    void settingsNextLoadStatuses({ force: true });
  } catch (error) {
    const prefix = hadChanges ? 'ID는 반영되었습니다. ' : '';
    settingsNextSetScopeFeedback('naver', `${prefix}${error.message || '로그인하지 못했습니다.'}`, 'danger');
    void settingsNextLoadStatuses({ force: true });
  } finally {
    settingsNextSetScopeBusy('naver', false);
  }
}

async function settingsNextLogoutNaver() {
  if (settingsNextBusyScopes.has('naver')) return;
  const confirmed = await showUiConfirm('이 기기의 네이버 로그인 정보를 지우고 로그아웃할까요?', {
    title: '네이버 로그아웃',
    confirmText: '로그아웃',
    cancelText: '취소'
  });
  if (!confirmed) return;
  settingsNextSetScopeBusy('naver', true, 'logout');
  settingsNextSetScopeFeedback('naver', '');
  try {
    await postJson('/api/v1/session/naver-login/logout', {});
    settingsNextRenderNaverStatus({ valid: false, reason: 'logged_out', message: '로그인 정보가 없습니다.' });
    settingsNextSetScopeFeedback('naver', '');
    void settingsNextLoadStatuses({ force: true });
  } catch (error) {
    settingsNextSetScopeFeedback('naver', error.message || '로그아웃하지 못했습니다.', 'danger');
  } finally {
    settingsNextSetScopeBusy('naver', false);
  }
}

async function settingsNextSubmitWordpress(event) {
  event.preventDefault();
  if (settingsNextBusyScopes.has('wordpress')) return;
  const values = settingsNextScopeValues('wordpress');
  const hadChanges = settingsNextDirtyScopes.has('wordpress');
  if (hadChanges && !await settingsNextSaveScope('wordpress')) return;
  settingsNextSetScopeBusy('wordpress', true, 'verify');
  settingsNextSetScopeFeedback('wordpress', '');
  try {
    const result = await postJson('/api/v1/session/wordpress-verify', {
      wordpressUrl: values.WORDPRESS_URL,
      wordpressUserId: values.WORDPRESS_USER_ID,
      wordpressAppPassword: values.WORDPRESS_APP_PASSWORD
    });
    if (!result?.success) throw new Error(result?.message || '워드프레스 연결을 확인하지 못했습니다.');
    settingsNextSetFeedback('settings-next-wordpress-feedback', '');
    settingsNextSetStatus('settings-next-wordpress-status', '연결됨', 'success');
    void settingsNextLoadStatuses({ force: true });
  } catch (error) {
    const prefix = hadChanges ? '입력값은 반영되었습니다. ' : '';
    settingsNextSetFeedback('settings-next-wordpress-feedback', `${prefix}${error.message || '워드프레스 연결을 확인하지 못했습니다.'}`, 'danger');
    settingsNextSetStatus('settings-next-wordpress-status', '확인 실패', 'danger');
  } finally {
    settingsNextSetScopeBusy('wordpress', false);
  }
}

async function confirmDiscardUnsavedSettingsNext() {
  if (!hasPendingSettingsNextChanges()) return true;
  const changed = settingsNextDirtyLabels();
  const choice = await showUiThreeWayChoice(`아직 반영하지 않은 변경사항이 있습니다: ${changed}\n이 화면을 떠나면 변경사항이 사라집니다.`, {
    title: '설정 변경사항',
    saveText: '저장 후 이동',
    discardText: '변경사항 버리고 이동',
    stayText: '계속 편집'
  });
  if (choice === 'stay') return false;
  if (choice === 'save') {
    const saved = await saveAllDirtySettingsNext();
    if (!saved) return false;
  } else {
    const discarded = discardAllDirtySettingsNextChanges();
    if (!discarded) return false;
  }
  return true;
}

function initSettingsNext() {
  if (!settingsNextBound) {
    document.querySelectorAll('[data-settings-next-tab]').forEach((button) => {
      button.addEventListener('click', () => settingsNextActivateTab(button.dataset.settingsNextTab));
      button.addEventListener('keydown', (event) => void handleUiTabNavigationKeydown(event, {
        selector: '[data-settings-next-tab]',
        dataKey: 'settingsNextTab',
        activate: settingsNextActivateTab
      }));
    });
    document.querySelectorAll('[data-settings-next-core-tab]').forEach((button) => {
      button.addEventListener('click', () => settingsNextActivateCoreTab(button.dataset.settingsNextCoreTab));
      button.addEventListener('keydown', (event) => void handleUiTabNavigationKeydown(event, {
        selector: '[data-settings-next-core-tab]',
        dataKey: 'settingsNextCoreTab',
        activate: settingsNextActivateCoreTab
      }));
    });
    document.querySelectorAll('[data-settings-next-app-tab]').forEach((button) => {
      button.addEventListener('click', () => settingsNextActivateAppTab(button.dataset.settingsNextAppTab));
      button.addEventListener('keydown', (event) => void handleUiTabNavigationKeydown(event, {
        selector: '[data-settings-next-app-tab]',
        dataKey: 'settingsNextAppTab',
        activate: settingsNextActivateAppTab
      }));
    });
    document.querySelectorAll('[data-settings-next-legacy-tab]').forEach((button) => {
      button.addEventListener('click', () => void navigateTo('settings', button.dataset.settingsNextLegacyTab));
    });
    document.querySelectorAll('[data-settings-next-refresh]').forEach((button) => {
      button.addEventListener('click', () => {
        if (!settingsNextRefreshBusy) {
          settingsNextSetRefreshBusy(true);
          const refresh = button.dataset.settingsNextRefresh === 'hosting'
            ? settingsNextSiteHostingRefresh()
            : settingsNextLoadStatuses({ force: true });
          void refresh.finally(() => settingsNextSetRefreshBusy(false));
        }
      });
    });
    initUiSettingsCardPattern();
    initSettingsNextAi();
    initSettingsNextWriting();
    initSettingsNextOptionalServices();
    initSettingsNextExternalConnections();
    initSettingsNextSiteHosting();
    initSettingsNextAppEnvironment();
    const scopedInputs = {
      content: ['settings-next-google-sheet-url'],
      naver: ['settings-next-naver-id']
    };
    Object.entries(scopedInputs).forEach(([scope, ids]) => {
      ids.forEach((id) => document.getElementById(id)?.addEventListener('input', () => {
        if (scope === 'content') settingsNextSheetVerification = null;
        settingsNextSyncScopeDirty(scope);
      }));
    });
    document.getElementById('settings-next-google-sheet-create')?.addEventListener('click', () => {
      if (settingsNextGoogleFlowAction === 'create-sheet' && settingsNextGoogleFlowId) void settingsNextCancelGoogleFlow();
      else void settingsNextCreateSpreadsheet();
    });
    document.getElementById('settings-next-google-sheet-pick')?.addEventListener('click', () => {
      if (settingsNextGoogleFlowAction === 'pick-sheet' && settingsNextGoogleFlowId) void settingsNextCancelGoogleFlow();
      else void settingsNextPickSpreadsheet();
    });
    document.getElementById('settings-next-naver-form')?.addEventListener('submit', (event) => event.preventDefault());
    document.getElementById('settings-next-wordpress-form')?.addEventListener('submit', (event) => event.preventDefault());
    document.getElementById('settings-next-wordpress-add')?.addEventListener('click', () => {
      const siteUrl = document.getElementById('settings-next-wordpress-new-url')?.value.trim() || '';
      const userId = document.getElementById('settings-next-wordpress-new-user-id')?.value.trim() || '';
      const appPassword = document.getElementById('settings-next-wordpress-new-password')?.value.trim() || '';
      if (!siteUrl || !userId || !appPassword) {
        settingsNextSetFeedback('settings-next-wordpress-feedback', '사이트 주소, 사용자 ID와 애플리케이션 비밀번호를 입력해 주세요.', 'danger');
        return;
      }
      if (settingsNextActiveConnectionCount('wordpress') >= settingsNextWordPressConnectionLimit) {
        settingsNextSetFeedback('settings-next-wordpress-feedback', `현재 플랜에서는 워드프레스 연결을 ${settingsNextWordPressConnectionLimit}개까지 활성화할 수 있습니다. 먼저 기존 연결을 비활성화하거나 플랜을 변경해 주세요.`, 'danger');
        return;
      }
      const id = `wordpress-${globalThis.crypto?.randomUUID?.().replaceAll('-', '') || `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
      const isDefault = settingsNextWordPressConnections.length === 0;
      const previousConnections = settingsNextWordPressConnections;
      settingsNextWordPressConnections = [...previousConnections, {
        id, provider: 'wordpress', siteUrl, userId, label: siteUrl, active: true, isDefault, legacy: false,
        pendingAppPassword: appPassword
      }];
      settingsNextRenderWordPressConnections();
      void settingsNextSaveWordPressConnections().then(() => {
        document.getElementById('settings-next-wordpress-new-url').value = '';
        document.getElementById('settings-next-wordpress-new-user-id').value = '';
        document.getElementById('settings-next-wordpress-new-password').value = '';
      }).catch((error) => {
        settingsNextWordPressConnections = previousConnections;
        settingsNextRenderWordPressConnections();
        settingsNextSetFeedback('settings-next-wordpress-feedback', error?.message || '워드프레스 연결을 추가하지 못했습니다.', 'danger');
      });
    });
    document.getElementById('settings-next-wordpress-save-connections')?.addEventListener('click', () => {
      void settingsNextSaveWordPressConnections().catch((error) => settingsNextSetFeedback('settings-next-wordpress-feedback', error?.message || '워드프레스 연결 설정을 저장하지 못했습니다.', 'danger'));
    });
    document.getElementById('settings-next-wordpress-connections')?.addEventListener('click', async (event) => {
      const toggleCredentials = event.target.closest('[data-wordpress-credentials-toggle]');
      if (toggleCredentials) {
        const editor = toggleCredentials.closest('[data-connection-id]')?.querySelector('.settings-next-wordpress-credentials');
        if (editor) editor.hidden = !editor.hidden;
        return;
      }
      const saveCredentialsButton = event.target.closest('[data-wordpress-credentials-save]');
      if (saveCredentialsButton) {
        const row = saveCredentialsButton.closest('[data-connection-id]');
        const connectionId = row?.dataset.connectionId;
        const userId = row?.querySelector('[data-wordpress-user-id-input]')?.value.trim() || '';
        const password = row?.querySelector('[data-wordpress-password-input]')?.value.trim() || '';
        if (!connectionId || (!userId && !password)) {
          settingsNextSetFeedback('settings-next-wordpress-feedback', '변경할 사용자 ID 또는 새 앱 비밀번호를 입력해 주세요.', 'danger');
          return;
        }
        settingsNextWordPressConnections = settingsNextWordPressConnections.map((connection) => connection.id === connectionId
          ? { ...connection, ...(userId ? { pendingUserId: userId } : {}), ...(password ? { pendingAppPassword: password } : {}) }
          : connection);
        void settingsNextSaveWordPressConnections().then(() => {
          const editor = row?.querySelector('.settings-next-wordpress-credentials');
          if (editor) editor.hidden = true;
        }).catch((error) => settingsNextSetFeedback('settings-next-wordpress-feedback', error?.message || '연결 정보를 저장하지 못했습니다.', 'danger'));
        return;
      }
      const cancelCredentialsButton = event.target.closest('[data-wordpress-credentials-cancel]');
      if (cancelCredentialsButton) {
        const row = cancelCredentialsButton.closest('[data-connection-id]');
        const editor = row?.querySelector('.settings-next-wordpress-credentials');
        if (editor) {
          editor.querySelector('[data-wordpress-user-id-input]').value = '';
          editor.querySelector('[data-wordpress-password-input]').value = '';
          editor.hidden = true;
        }
        return;
      }
      const verifyButton = event.target.closest('[data-wordpress-connection-verify]');
      if (verifyButton) {
        void settingsNextVerifyWordPressConnection(verifyButton);
        return;
      }
      const button = event.target.closest('[data-wordpress-connection-remove]');
      if (!button) return;
      const row = button.closest('[data-connection-id]');
      const connection = settingsNextWordPressConnections.find((item) => item.id === row?.dataset.connectionId);
      if (!connection || await showUiConfirm(`${connection.label || connection.siteUrl} 연결을 삭제할까요?`, { title: '워드프레스 연결 삭제', confirmText: '삭제', cancelText: '취소' }) !== true) return;
      if (settingsNextWordPressConnections.length <= 1) {
        settingsNextSetFeedback('settings-next-wordpress-feedback', '워드프레스 연결은 하나 이상 유지해야 합니다.', 'danger');
        return;
      }
      const previousConnections = settingsNextWordPressConnections;
      settingsNextWordPressConnections = previousConnections.filter((item) => item.id !== connection.id);
      if (connection.isDefault) settingsNextWordPressConnections[0].isDefault = true;
      settingsNextRenderWordPressConnections();
      void settingsNextSaveWordPressConnections().catch((error) => {
        settingsNextWordPressConnections = previousConnections;
        settingsNextRenderWordPressConnections();
        settingsNextSetFeedback('settings-next-wordpress-feedback', error?.message || '워드프레스 연결을 삭제하지 못했습니다.', 'danger');
      });
    });
    ['input', 'change'].forEach((eventName) => {
      document.getElementById('settings-next-wordpress-connections')?.addEventListener(eventName, (event) => {
        const blockedActivation = eventName === 'change' && settingsNextGuardConnectionActivation(event, 'wordpress', settingsNextWordPressConnectionLimit);
        if (blockedActivation) return;
        if (event.target.matches('[data-connection-field="label"], [data-connection-active], [data-connection-default], [data-wordpress-user-id-input], [data-wordpress-password-input]')) {
          settingsNextMarkScopeDirty('wordpress-connections');
        }
      });
    });
    document.getElementById('settings-next-naver-add')?.addEventListener('click', () => {
      const userId = document.getElementById('settings-next-naver-new-user-id')?.value.trim() || '';
      const blogId = document.getElementById('settings-next-naver-new-blog-id')?.value.trim() || userId;
      if (!userId || !blogId) {
        settingsNextSetFeedback('settings-next-naver-feedback', '네이버 ID와 블로그 ID를 입력해 주세요.', 'danger');
        return;
      }
      if (settingsNextNaverConnectionLimit === null) {
        settingsNextSetFeedback('settings-next-naver-feedback', '플랜 한도를 확인한 후 연결을 추가해 주세요.', 'warning');
        return;
      }
      if (settingsNextActiveConnectionCount('naver') >= settingsNextNaverConnectionLimit) {
        settingsNextSetFeedback('settings-next-naver-feedback', `현재 플랜에서는 네이버 연결을 ${settingsNextNaverConnectionLimit}개까지 활성화할 수 있습니다. 먼저 기존 연결을 비활성화하거나 플랜을 변경해 주세요.`, 'danger');
        return;
      }
      const previousConnections = settingsNextNaverConnections;
      const generatedId = `naver-${globalThis.crypto?.randomUUID?.().replaceAll('-', '') || `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
      settingsNextNaverConnections = [...previousConnections, { id: generatedId, provider: 'naver', userId, blogId, label: blogId, active: true, isDefault: previousConnections.length === 0, legacy: false }];
      settingsNextRenderNaverConnections();
      void settingsNextSaveNaverConnections().then(() => {
        document.getElementById('settings-next-naver-new-user-id').value = '';
        document.getElementById('settings-next-naver-new-blog-id').value = '';
      }).catch((error) => {
        settingsNextNaverConnections = previousConnections;
        settingsNextRenderNaverConnections();
        settingsNextSetFeedback('settings-next-naver-feedback', error?.message || '네이버 연결을 추가하지 못했습니다.', 'danger');
      });
    });
    document.getElementById('settings-next-naver-save-connections')?.addEventListener('click', () => {
      void settingsNextSaveNaverConnections().catch((error) => settingsNextSetFeedback('settings-next-naver-feedback', error?.message || '네이버 연결을 저장하지 못했습니다.', 'danger'));
    });
    document.getElementById('settings-next-naver-connections')?.addEventListener('click', (event) => {
      const button = event.target.closest('[data-connection-login]');
      if (button) void settingsNextNaverConnectionLogin(button, button.dataset.connectionLogin);
      const removeButton = event.target.closest('[data-connection-remove]');
      if (removeButton) {
        const row = removeButton.closest('[data-connection-id]');
        const connection = settingsNextNaverConnections.find((item) => item.id === row?.dataset.connectionId);
        if (!connection || !window.confirm(`${connection.userId} 연결을 삭제할까요?`)) return;
        if (settingsNextNaverConnections.length === 1) {
          settingsNextSetFeedback('settings-next-naver-feedback', '네이버 연결은 하나 이상 유지해야 합니다.', 'danger');
          return;
        }
        const previousConnections = settingsNextNaverConnections;
        settingsNextNaverConnections = previousConnections.filter((item) => item.id !== connection.id);
        if (connection.isDefault) settingsNextNaverConnections[0].isDefault = true;
        settingsNextRenderNaverConnections();
        void settingsNextSaveNaverConnections().catch((error) => {
          settingsNextNaverConnections = previousConnections;
          settingsNextRenderNaverConnections();
          settingsNextSetFeedback('settings-next-naver-feedback', error?.message || '네이버 연결을 삭제하지 못했습니다.', 'danger');
        });
      }
    });
    document.getElementById('settings-next-naver-connections')?.addEventListener('change', (event) => {
      if (settingsNextGuardConnectionActivation(event, 'naver', settingsNextNaverConnectionLimit)) return;
      if (event.target.matches('[data-connection-active], [data-connection-default]')) settingsNextMarkScopeDirty('naver-connections');
    });
    initOpaqueSettingsSecretToggles(document.getElementById('view-settings-next'));
    document.getElementById('settings-next-open-google-sheet')?.addEventListener('click', () => {
      const raw = document.getElementById('settings-next-google-sheet-url')?.value || '';
      if (raw) window.open(buildGoogleSheetOpenUrl(raw), '_blank', 'noopener,noreferrer');
    });
    settingsNextBound = true;
  }
  settingsNextActivateTab(settingsNextActiveTab);
  settingsNextActivateCoreTab(settingsNextActiveCoreTab);
  settingsNextActivateAppTab(settingsNextActiveAppTab);
  void loadSettingsNextExternalConnections();
  loadSettingsNextAppEnvironment();
}
