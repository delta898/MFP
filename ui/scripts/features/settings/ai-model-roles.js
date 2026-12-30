const settingsNextAiState = {
  bound: false,
  fields: {},
  presets: { text: [], image: [], providers: {} },
  profiles: { text: {}, image: {}, chat: {} },
  drafts: { text: {}, image: {}, chat: {} },
  verification: { text: null, image: null, chat: null },
  codex: { installed: false, connected: false, loginPending: false },
  claude: { installed: false, connected: false, loginPending: false },
  antigravity: { installed: false, connected: false, loginPending: false },
  verifiedSnapshot: {},
  busy: new Set()
};

function settingsNextAiPrefix(role) {
  return role === 'text' ? 'TEXT' : (role === 'image' ? 'IMAGE' : 'CHAT');
}

function settingsNextAiValue(role, name) {
  const prefix = settingsNextAiPrefix(role);
  return String(settingsNextAiState.fields[`${prefix}_MODEL_${name}`] || '');
}

function settingsNextAiSetText(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = String(value || '');
}

function settingsNextAiSetStatus(role, label, tone) {
  const el = document.getElementById(`settings-next-ai-${role}-status`);
  if (!el) return;
  el.textContent = label;
  el.dataset.state = tone;
}

function settingsNextAiSetFeedback(role, message = '', tone = 'neutral') {
  setUiSettingsCardFeedback(`settings-next-ai-${role}-feedback`, message, tone);
}

function settingsNextAiInvalidateVerification(role) {
  const stillVerified = settingsNextAiVerifiedSnapshotMatches(role);
  settingsNextAiState.verification[role] = stillVerified ? true : null;
  settingsNextAiSetFeedback(role);
  if (role === 'text' && (document.querySelector('input[name="settings-next-ai-chat-source"]:checked')?.value || 'writing') === 'writing') {
    settingsNextAiState.verification.chat = stillVerified ? true : null;
    settingsNextAiSetFeedback('chat');
  }
}

// Last verified connection values per `${role}:${provider}`. Provider switches
// (and reloads via server trust) keep 연결됨 when the form shows values
// identical to a verified set — no re-test needed.
function settingsNextAiSnapshotKey(role, provider) {
  return `${role}:${String(provider || '').trim()}`;
}

function settingsNextAiCaptureVerifiedSnapshot(role, values = {}) {
  const provider = String(values.provider || '').trim();
  if (!provider) return;
  settingsNextAiState.verifiedSnapshot[settingsNextAiSnapshotKey(role, provider)] = {
    presetCode: String(values.presetCode || ''),
    name: String(values.name || ''),
    baseUrl: String(values.baseUrl || ''),
    apiKey: String(values.apiKey || '')
  };
}

function settingsNextAiVerifiedSnapshotMatches(role) {
  const current = settingsNextAiReadRole(role);
  const snapshot = settingsNextAiState.verifiedSnapshot[settingsNextAiSnapshotKey(role, current.provider)];
  if (!snapshot) return false;
  // KIE validates the account, not a specific model: provider + key is enough.
  if (String(current.provider || '') === 'kie') {
    if (String(current.apiKey || '') === snapshot.apiKey) return true;
    return String(current.apiKey || '') === ''
      && snapshot.apiKey === ''
      && settingsNextAiHasConfiguredKey(role, current.provider);
  }
  const direct = String(current.provider || '') === 'direct';
  if (!direct && String(current.presetCode || '') !== snapshot.presetCode) return false;
  if (direct && String(current.name || '') !== snapshot.name) return false;
  if (String(current.baseUrl || '') !== snapshot.baseUrl) return false;
  if (String(current.apiKey || '') === snapshot.apiKey) return true;
  // Empty key input means "keep the saved key": matches only when the snapshot
  // was also taken with an untouched key and one is configured.
  return String(current.apiKey || '') === ''
    && snapshot.apiKey === ''
    && settingsNextAiHasConfiguredKey(role, current.provider);
}

function settingsNextAiDerivedBaseUrl(role, provider, code) {
  if (String(provider || '') === 'google') return 'https://generativelanguage.googleapis.com/v1beta';
  const model = settingsNextAiCatalog(role).find((item) => String(item?.code || '') === String(code || '')
    && String(item?.provider || '') === String(provider || ''));
  return String(model?.base_url || '');
}

// Snapshots for every trusted provider of this role (not just the saved one),
// so switching providers after a restart also keeps 연결됨 without re-testing.
function settingsNextAiCaptureHistorySnapshots(role, history = []) {
  (Array.isArray(history) ? history : []).forEach((entry) => {
    const provider = String(entry?.provider || '').trim();
    const code = String(entry?.code || '').trim();
    if (!provider || entry?.trusted !== true) return;
    const direct = provider === 'direct';
    if (!direct && !code) return;
    settingsNextAiState.verifiedSnapshot[settingsNextAiSnapshotKey(role, provider)] = {
      presetCode: direct ? '' : code,
      name: direct ? code : '',
      baseUrl: String(entry?.base_url || '') || settingsNextAiDerivedBaseUrl(role, provider, code),
      apiKey: ''
    };
  });
}

function settingsNextAiCatalog(role) {
  return Array.isArray(settingsNextAiState.presets?.[role === 'chat' ? 'text' : role])
    ? settingsNextAiState.presets[role === 'chat' ? 'text' : role]
    : [];
}

function settingsNextAiProviders(role) {
  const type = role === 'chat' ? 'text' : role;
  const configured = Array.isArray(settingsNextAiState.presets?.providers?.[type])
    ? settingsNextAiState.presets.providers[type] : [];
  const savedCodex = settingsNextAiValue(role, 'PROVIDER') === 'openai-codex' || Boolean(settingsNextAiProfile(role, 'openai-codex'));
  const providers = [...new Set([...configured.map((item) => String(item?.id || item || '').trim()), ...settingsNextAiCatalog(role).map((item) => String(item?.provider || '').trim()), ...(savedCodex ? ['openai-codex'] : []), 'direct'])].filter(Boolean);
  return providers;
}

function settingsNextAiProviderLabel(role, provider) {
  const type = role === 'chat' ? 'text' : role;
  const configured = Array.isArray(settingsNextAiState.presets?.providers?.[type]) ? settingsNextAiState.presets.providers[type] : [];
  const item = configured.find((candidate) => String(candidate?.id || candidate || '') === provider);
  return String(uiAiProviderLabel(provider, item?.name || item?.display_name || ({ google: 'Google', openai: 'OpenAI', anthropic: 'Anthropic', kie: 'KIE.ai', direct: '직접 입력' }[provider])));
}

function settingsNextAiModelLabel(role, provider, code, directName = '') {
  if (String(provider || '') === 'direct') return String(directName || code || '선택 필요');
  const model = settingsNextAiCatalog(role).find((item) => String(item?.provider || '') === String(provider || '')
    && String(item?.code || '') === String(code || ''));
  return String(model?.name || model?.display_name || code || '선택 필요');
}

function settingsNextAiProfile(role, provider) {
  return settingsNextAiState.profiles?.[role]?.[provider] || null;
}

function settingsNextAiDraft(role, provider) {
  return settingsNextAiState.drafts?.[role]?.[provider] || null;
}

function settingsNextAiHasConfiguredKey(role, provider) {
  const entered = settingsNextAiGetField(role, 'apiKey')?.value.trim();
  const activeProvider = settingsNextAiValue(role, 'PROVIDER');
  return Boolean(
    entered
    || settingsNextAiDraft(role, provider)?.apiKey
    || settingsNextAiProfile(role, provider)?.api_key_configured
    || (provider === activeProvider && settingsNextAiState.fields[`${settingsNextAiPrefix(role)}_MODEL_API_KEY_CONFIGURED`])
  );
}

function settingsNextAiCaptureDraft(role, provider) {
  if (!provider) return;
  if (!settingsNextAiState.drafts[role]) settingsNextAiState.drafts[role] = {};
  settingsNextAiState.drafts[role][provider] = settingsNextAiReadRole(role);
}

function settingsNextAiDiscardRoleChanges(role) {
  if (!['text', 'image', 'chat'].includes(role)) return false;
  settingsNextAiState.drafts[role] = {};
  settingsNextAiRenderRoleFields(role, { provider: settingsNextAiValue(role, 'PROVIDER') });
  settingsNextAiState.verification[role] = settingsNextAiVerifiedSnapshotMatches(role) ? true : null;
  if (role === 'chat') {
    const source = String(settingsNextAiState.fields.CHAT_MODEL_SOURCE || 'writing');
    const radio = document.querySelector(`input[name="settings-next-ai-chat-source"][value="${source}"]`);
    if (radio) radio.checked = true;
  }
  settingsNextClearScopeDirty(`ai-${role}`);
  settingsNextAiSyncChatSource();
  settingsNextAiRenderStatuses();
  return true;
}

function settingsNextAiSetApiKeyPresentation(role, provider) {
  const apiKey = settingsNextAiGetField(role, 'apiKey');
  const hint = document.querySelector(`[data-settings-next-ai-fields="${role}"] [data-ai-key-hint]`);
  if (!apiKey || !hint) return;
  const label = settingsNextAiProviderLabel(role, provider);
  const configured = settingsNextAiHasConfiguredKey(role, provider);
  syncSettingsNextSecretRegistration({
    input: apiKey,
    hint,
    configured,
    label: `${label} API Key`,
    emptyPlaceholder: `${label} API Key 입력`,
    emptyHint: `${label} API Key를 입력한 뒤 연결을 확인하세요.`,
    configuredHint: `${label} API Key가 등록되어 있습니다. 변경할 때만 새 값을 입력하세요.`
  });
}

function settingsNextAiFieldMarkup(role) {
  return `<label class="ui-settings-field">공급자<span class="ui-select-shell"><select data-ai-field="provider"></select></span><small aria-hidden="true">&nbsp;</small></label>
    <label class="ui-settings-field" data-ai-preset-wrap>모델<span class="ui-select-shell"><select data-ai-field="presetCode"></select></span><small aria-hidden="true">&nbsp;</small></label>
    <label class="ui-settings-field" data-ai-codex-image hidden>모델<span class="ui-settings-static-value">Codex image</span><small aria-hidden="true">&nbsp;</small></label>
    <label class="ui-settings-field" data-ai-name-wrap hidden>모델 이름<input data-ai-field="name" type="text" placeholder="예: gpt-4.1-mini"><small>직접 입력 모델의 이름 또는 코드를 입력하세요.</small></label>
    <label class="ui-settings-field" data-ai-base-wrap>Base URL<input data-ai-field="baseUrl" type="url" placeholder="https://api.example.com/v1"><small data-ai-summary></small></label>
    <label class="ui-settings-field" data-ai-key-wrap>API Key<span class="settings-next-secret-input"><input id="settings-next-ai-${role}-api-key" data-ai-field="apiKey" type="password" autocomplete="new-password" placeholder="선택한 AI 모델의 API Key"><button class="settings-next-icon-button" type="button" data-settings-next-secret-toggle="settings-next-ai-${role}-api-key" aria-label="새 API Key 표시" aria-pressed="false" title="API Key 표시"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z"></path><circle cx="12" cy="12" r="2.5"></circle></svg></button></span><small data-ai-key-hint></small></label>
    <div class="settings-next-ai-codex-connect" data-claude-connection hidden>
      <div class="settings-next-ai-codex-version" data-cli-version-panel><p data-ai-claude-hint role="status"></p><p data-cli-version role="status" aria-live="polite"></p><code data-cli-update-command hidden></code><a href="https://code.claude.com/docs/en/setup" target="_blank" rel="noopener noreferrer" data-cli-install-guide hidden>Claude CLI 설치·업데이트 안내 ↗</a><button type="button" class="ui-text-action" data-cli-copy-upgrade hidden>업데이트 명령 복사</button></div>
      <div class="settings-next-ai-codex-controls">
        <div class="settings-next-ai-codex-actions">
          <button type="button" class="secondary" data-claude-action="login">Claude 계정 연결</button>
          <button type="button" class="secondary" data-claude-action="logout" hidden>연결 해제</button>
        </div>
      </div>
    </div>
    <div class="settings-next-ai-codex-connect" data-antigravity-connection hidden>
      <div class="settings-next-ai-codex-version" data-cli-version-panel><p data-ai-antigravity-hint role="status"></p><p data-cli-version role="status" aria-live="polite"></p><code data-cli-update-command hidden></code><a href="https://antigravity.google/docs/cli/reference/" target="_blank" rel="noopener noreferrer" data-cli-install-guide hidden>Antigravity CLI 설치·업데이트 안내 ↗</a><button type="button" class="ui-text-action" data-cli-copy-upgrade hidden>업데이트 명령 복사</button></div>
      <div class="settings-next-ai-codex-controls">
        <div class="settings-next-ai-codex-actions">
          <button type="button" class="secondary" data-antigravity-action="login">Google 계정 연결</button>
          <button type="button" class="secondary" data-antigravity-action="logout" hidden>연결 해제</button>
        </div>
      </div>
    </div>
    <div class="settings-next-ai-codex-connect" data-codex-connection hidden>
      <div class="settings-next-ai-codex-version"><p data-codex-version role="status" aria-live="polite"></p><code data-codex-update-command hidden></code><a href="https://learn.chatgpt.com/docs/cli" target="_blank" rel="noopener noreferrer" data-codex-install-guide hidden>Codex CLI 설치·업데이트 안내 ↗</a><button type="button" class="ui-text-action" data-codex-copy-upgrade hidden>업데이트 명령 복사</button></div>
      <div class="settings-next-ai-codex-controls"><div class="settings-next-ai-codex-actions"><button type="button" class="secondary" data-codex-action="login">ChatGPT 계정 연결</button><button type="button" class="secondary" data-codex-action="logout" hidden>연결 해제</button></div></div>
    </div>`;
}

function settingsNextAiGetField(role, name) {
  return document.querySelector(`[data-settings-next-ai-fields="${role}"] [data-ai-field="${name}"]`);
}

function settingsNextAiRenderRoleFields(role, options = {}) {
  const root = document.querySelector(`[data-settings-next-ai-fields="${role}"]`);
  if (!root) return;
  if (!root.innerHTML) root.innerHTML = settingsNextAiFieldMarkup(role);
  initOpaqueSettingsSecretToggles(root);
  const provider = settingsNextAiGetField(role, 'provider');
  const preset = settingsNextAiGetField(role, 'presetCode');
  const providerValue = options.provider || provider?.value || settingsNextAiValue(role, 'PROVIDER') || 'google';
  const providers = settingsNextAiProviders(role);
  provider.replaceChildren();
  appendAiProviderOptionGroups(provider, providers.map((id) => ({ id, name: settingsNextAiProviderLabel(role, id) })));
  provider.value = providers.includes(providerValue) ? providerValue : providers[0];
  provider.dataset.activeProvider = provider.value;
  const direct = provider.value === 'direct';
  const codex = provider.value === 'openai-codex';
  const antigravity = provider.value === 'google-antigravity';
  const claude = provider.value === 'anthropic-claude-cli';
  const codexImage = role === 'image' && codex;
  const profile = settingsNextAiProfile(role, provider.value);
  const draft = options.restore ? settingsNextAiDraft(role, provider.value) : null;
  const selection = draft || profile || null;
  const models = settingsNextAiCatalog(role).filter((item) => String(item?.provider || '') === provider.value);
  const selected = selection?.code || settingsNextAiValue(role, 'PRESET_CODE');
  preset.innerHTML = models.map((item) => `<option value="${item.code}">${item.name || item.code}</option>`).join('');
  if (models.some((item) => item.code === selected)) preset.value = selected;
  const name = settingsNextAiGetField(role, 'name');
  const baseUrl = settingsNextAiGetField(role, 'baseUrl');
  const apiKey = settingsNextAiGetField(role, 'apiKey');
  apiKey.value = selection?.apiKey || '';
  name.value = selection?.name || settingsNextAiValue(role, 'NAME');
  baseUrl.value = selection?.base_url || settingsNextAiValue(role, 'BASE_URL');
  root.querySelector('[data-ai-preset-wrap]').hidden = direct || codexImage;
  const codexImageLabel = root.querySelector('[data-ai-codex-image]');
  if (codexImageLabel) codexImageLabel.hidden = !codexImage;
  root.querySelector('[data-ai-name-wrap]').hidden = !direct;
  root.querySelector('[data-ai-base-wrap]').hidden = codex || antigravity || claude;
  root.querySelector('[data-ai-key-wrap]').hidden = codex || antigravity || claude;
  const antigravityHint = root.querySelector('[data-ai-antigravity-hint]');
  antigravityHint.hidden = !antigravity;
  antigravityHint.textContent = settingsNextAiState.antigravity.connected
    ? 'Antigravity 계정 연결됨. 이미지 생성은 내장 에이전트가 담당합니다.'
    : settingsNextAiState.antigravity.installed ? 'Google 계정을 연결해 주세요.' : 'Antigravity CLI 설치 후 설정을 다시 여세요.';
  const claudeHint = root.querySelector('[data-ai-claude-hint]');
  claudeHint.hidden = !claude;
  claudeHint.textContent = settingsNextAiState.claude.connected
    ? 'Claude 계정 연결됨.' : settingsNextAiState.claude.installed
      ? 'Claude 계정을 연결해 주세요.' : 'Claude CLI 설치 후 설정을 다시 여세요.';
  root.querySelector('[data-claude-connection]').hidden = !claude;
  root.querySelector('[data-codex-connection]').hidden = !codex;
  root.querySelector('[data-antigravity-connection]').hidden = !antigravity;
  const accountSubmitButton = document.querySelector(
    `#settings-next-ai-${role}-form [data-settings-next-ai-action="${role}"]`
  );
  const footer = document.querySelector(`#settings-next-ai-${role}-form .ui-settings-card-footer`);
  const submitContainer = codex ? root.querySelector('[data-codex-connection] .settings-next-ai-codex-controls')
    : claude ? root.querySelector('[data-claude-connection] .settings-next-ai-codex-controls')
    : antigravity ? root.querySelector('[data-antigravity-connection] .settings-next-ai-codex-controls') : footer;
  if (accountSubmitButton && submitContainer && accountSubmitButton.parentElement !== submitContainer) {
    submitContainer.append(accountSubmitButton);
  }
  preset.disabled = direct;
  name.disabled = !direct;
  if (!direct) {
    const model = models.find((item) => item.code === preset.value) || models[0];
    baseUrl.value = (codex || antigravity || claude) ? '' : provider.value === 'google'
      ? 'https://generativelanguage.googleapis.com/v1beta'
      : String(model?.base_url || '');
    baseUrl.readOnly = true;
    root.querySelector('[data-ai-summary]').textContent = '';
  } else {
    if (baseUrl.value === 'https://generativelanguage.googleapis.com/v1beta') baseUrl.value = '';
    baseUrl.readOnly = false;
    root.querySelector('[data-ai-summary]').textContent = 'OpenAI-compatible Base URL을 입력하세요.';
  }
  settingsNextAiSetApiKeyPresentation(role, provider.value);
  settingsNextAiRenderAction(role, provider.value);
  settingsNextAiRenderCodexStatus(root);
  settingsNextAiRenderAntigravityStatus(root);
  settingsNextAiRenderClaudeStatus(root);
}

function settingsNextAiRenderCliVersion(panel, state, name) {
  const version = panel.querySelector('[data-cli-version]');
  const command = panel.querySelector('[data-cli-update-command]');
  const guide = panel.querySelector('[data-cli-install-guide]');
  const copy = panel.querySelector('[data-cli-copy-upgrade]');
  if (version) version.textContent = state.versionStatus === 'not_installed'
    ? `${name} CLI를 찾을 수 없습니다${state.latestVersion ? ` · 최신 확인 버전 ${state.latestVersion}` : ''}. 설치 후 설정을 새로고침하세요.`
    : state.versionStatus === 'ahead_of_latest'
      ? `${name} CLI 설치 버전 ${state.currentVersion} · 공개 확인 버전 ${state.latestVersion}`
      : state.versionStatus === 'update_available'
      ? `${name} CLI 업데이트가 있습니다 · ${state.currentVersion} → ${state.latestVersion}`
      : state.versionStatus === 'up_to_date'
        ? `${name} CLI 최신 버전입니다 · ${state.currentVersion}`
        : `${name} CLI 최신 버전을 확인할 수 없습니다${state.currentVersion ? ` · 설치 버전 ${state.currentVersion}` : ''}`;
  if (command) {
    command.textContent = state.upgradeCommand || '';
    command.hidden = state.versionStatus !== 'update_available' || !state.upgradeCommand;
  }
  if (guide) guide.hidden = ['up_to_date', 'ahead_of_latest'].includes(state.versionStatus);
  if (copy) copy.hidden = state.versionStatus !== 'update_available' || !state.upgradeCommand;
}

function settingsNextAiRenderClaudeStatus(root = document) {
  root.querySelectorAll('[data-claude-connection]').forEach((panel) => {
    const state = settingsNextAiState.claude;
    settingsNextAiRenderCliVersion(panel, state, 'Claude');
    const login = panel.querySelector('[data-claude-action="login"]');
    login.hidden = state.connected;
    login.disabled = !state.installed || state.loginPending;
    login.textContent = state.loginPending ? '로그인 대기 중...' : 'Claude 계정 연결';
    panel.querySelector('[data-claude-action="logout"]').hidden = !state.connected;
  });
}

async function settingsNextAiClaudeAction(action, button) {
  if (button?.disabled) return;
  if (button) button.disabled = true;
  try {
    settingsNextAiState.claude = { ...settingsNextAiState.claude, ...(await postJson('/api/v1/settings/claude-cli', { action })) };
    settingsNextAiRenderClaudeStatus();
    if (action === 'login') {
      for (let attempt = 0; attempt < 60 && !settingsNextAiState.claude.connected; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        settingsNextAiState.claude = await fetchJson('/api/v1/settings/claude-cli');
        settingsNextAiRenderClaudeStatus();
        if (!settingsNextAiState.claude.loginPending && !settingsNextAiState.claude.connected) break;
      }
      if (!settingsNextAiState.claude.connected) {
        throw new Error('Claude 연결을 완료하지 못했습니다. 다시 연결하거나 터미널에서 claude auth login을 실행해 주세요.');
      }
    }
    const data = await fetchJson('/api/v1/settings/ai-roles');
    if (data.aiPresets) settingsNextAiState.presets = data.aiPresets;
    ['text', 'chat'].forEach((role) => {
      const provider = settingsNextAiGetField(role, 'provider')?.value;
      if (provider === 'anthropic-claude-cli') settingsNextAiRenderRoleFields(role, { provider });
    });
    settingsNextAiRenderStatuses();
  } catch (error) {
    const role = button?.closest('[data-settings-next-ai-fields]')?.dataset.settingsNextAiFields || 'text';
    setUiSettingsCardFeedback(`settings-next-ai-${role}-feedback`, error.message || 'Claude 계정 연결에 실패했습니다.', 'danger');
  } finally {
    if (button) button.disabled = false;
    settingsNextAiRenderClaudeStatus();
  }
}

function settingsNextAiRenderAntigravityStatus(root = document) {
  root.querySelectorAll('[data-antigravity-connection]').forEach((panel) => {
    const state = settingsNextAiState.antigravity;
    settingsNextAiRenderCliVersion(panel, state, 'Antigravity');
    const login = panel.querySelector('[data-antigravity-action="login"]');
    const logout = panel.querySelector('[data-antigravity-action="logout"]');
    login.hidden = state.connected;
    login.disabled = !state.installed || state.loginPending;
    login.textContent = state.loginPending ? '로그인 대기 중...' : 'Google 계정 연결';
    logout.hidden = !state.connected;
  });
}

async function settingsNextAiAntigravityAction(action, button) {
  if (button?.disabled) return;
  if (button) button.disabled = true;
  try {
    settingsNextAiState.antigravity = { ...settingsNextAiState.antigravity, ...(await postJson('/api/v1/settings/antigravity', { action })) };
    settingsNextAiRenderAntigravityStatus();
    if (action === 'login') {
      for (let attempt = 0; attempt < 60 && !settingsNextAiState.antigravity.connected; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        settingsNextAiState.antigravity = await fetchJson('/api/v1/settings/antigravity');
        settingsNextAiRenderAntigravityStatus();
        if (!settingsNextAiState.antigravity.loginPending && !settingsNextAiState.antigravity.connected) break;
      }
    }
    const data = await fetchJson('/api/v1/settings/ai-roles');
    if (data.aiPresets) settingsNextAiState.presets = data.aiPresets;
    ['text', 'image', 'chat'].forEach((role) => {
      const provider = settingsNextAiGetField(role, 'provider')?.value;
      if (provider !== 'google-antigravity') return;
      const code = settingsNextAiGetField(role, 'presetCode')?.value;
      settingsNextAiRenderRoleFields(role, { provider });
      const preset = settingsNextAiGetField(role, 'presetCode');
      if (code && Array.from(preset?.options || []).some((option) => option.value === code)) preset.value = code;
    });
    settingsNextAiRenderStatuses();
  } catch (error) {
    const role = button?.closest('[data-settings-next-ai-fields]')?.dataset.settingsNextAiFields || 'text';
    setUiSettingsCardFeedback(`settings-next-ai-${role}-feedback`, error.message || 'Antigravity 계정 연결에 실패했습니다.', 'danger');
  } finally {
    if (button) button.disabled = false;
    settingsNextAiRenderAntigravityStatus();
  }
}

function settingsNextAiRenderAction(role, provider = settingsNextAiGetField(role, 'provider')?.value) {
  const button = document.querySelector(`[data-settings-next-ai-action="${role}"]`);
  if (button) button.textContent = ['openai-codex', 'google-antigravity', 'anthropic-claude-cli'].includes(provider) ? '모델 저장' : '연결 확인';
}

function settingsNextAiRenderCodexStatus(root = document) {
  root.querySelectorAll('[data-codex-connection]').forEach((panel) => {
    const login = panel.querySelector('[data-codex-action="login"]');
    const logout = panel.querySelector('[data-codex-action="logout"]');
    const state = settingsNextAiState.codex;
    const version = panel.querySelector('[data-codex-version]');
    const command = panel.querySelector('[data-codex-update-command]');
    const installGuide = panel.querySelector('[data-codex-install-guide]');
    const copyUpgrade = panel.querySelector('[data-codex-copy-upgrade]');
    if (version) {
      version.textContent = state.versionStatus === 'not_installed'
        ? `Codex CLI를 찾을 수 없습니다${state.latestVersion ? ` · 설치 가능 버전 ${state.latestVersion}` : ''}. 설치 후 설정을 새로고침하세요.`
        : state.versionStatus === 'update_available'
          ? `Codex CLI 업데이트가 있습니다 · ${state.currentVersion} → ${state.latestVersion}`
          : state.versionStatus === 'up_to_date'
            ? `Codex CLI 최신 버전입니다 · ${state.currentVersion}`
            : `Codex CLI 최신 버전을 확인할 수 없습니다${state.currentVersion ? ` · 설치 버전 ${state.currentVersion}` : ''}`;
    }
    if (command) {
      command.textContent = state.upgradeCommand || '';
      command.hidden = state.versionStatus !== 'update_available' || !state.upgradeCommand;
    }
    if (installGuide) installGuide.hidden = state.versionStatus === 'up_to_date';
    if (copyUpgrade) copyUpgrade.hidden = state.versionStatus !== 'update_available' || !state.upgradeCommand;
    if (login) { login.hidden = state.connected; login.disabled = !state.installed || state.loginPending; login.textContent = state.loginPending ? '로그인 대기 중...' : 'ChatGPT 계정 연결'; }
    if (logout) logout.hidden = !state.connected;
  });
}

async function settingsNextAiRefreshCodexStatus() {
  settingsNextAiState.codex = await fetchJson('/api/v1/settings/codex');
  settingsNextAiRenderCodexStatus();
  settingsNextAiRenderStatuses();
}

async function settingsNextAiCodexAction(action, button) {
  if (button?.disabled) return;
  if (button) button.disabled = true;
  try {
    settingsNextAiState.codex = { ...settingsNextAiState.codex, ...(await postJson('/api/v1/settings/codex', { action })) };
    settingsNextAiRenderCodexStatus();
    if (action === 'login') {
      for (let attempt = 0; attempt < 60 && !settingsNextAiState.codex.connected; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        await settingsNextAiRefreshCodexStatus();
      }
    }
  } catch (error) {
    const role = button?.closest('[data-settings-next-ai-fields]')?.dataset.settingsNextAiFields || 'text';
    setUiSettingsCardFeedback(`settings-next-ai-${role}-feedback`, error.message || 'Codex 계정 연결에 실패했습니다.', 'danger');
  } finally {
    if (button) button.disabled = false;
    settingsNextAiRenderCodexStatus();
  }
}

function settingsNextAiReadRole(role) {
  const provider = settingsNextAiGetField(role, 'provider')?.value || '';
  return {
    provider,
    presetCode: settingsNextAiGetField(role, 'presetCode')?.value || '',
    name: settingsNextAiGetField(role, 'name')?.value || '',
    baseUrl: settingsNextAiGetField(role, 'baseUrl')?.value || '',
    apiKey: settingsNextAiGetField(role, 'apiKey')?.value || ''
  };
}

function settingsNextAiRenderStatuses() {
  ['text', 'image'].forEach((role) => {
    const value = settingsNextAiReadRole(role);
    const verified = settingsNextAiState.verification[role] === true;
    const readiness = settingsNextAiReadiness(value, role, verified);
    settingsNextAiSetText(`settings-next-ai-${role}-readiness`, readiness.readiness);
    const dot = document.getElementById(`settings-next-ai-${role}-readiness-dot`);
    if (dot) dot.dataset.tone = readiness.tone;
    settingsNextAiSetStatus(role, readiness.status, readiness.tone);
  });
  const source = document.querySelector('input[name="settings-next-ai-chat-source"]:checked')?.value || 'writing';
  const chat = settingsNextAiReadRole('chat');
  const readiness = source === 'writing'
    ? { readiness: '글쓰기 모델 사용', status: '글쓰기 모델 사용', tone: settingsNextAiState.verification.text === true ? 'success' : 'neutral' }
    : settingsNextAiReadiness(chat, 'chat', settingsNextAiState.verification.chat === true);
  settingsNextAiSetText('settings-next-ai-chat-readiness', readiness.readiness);
  const dot = document.getElementById('settings-next-ai-chat-readiness-dot');
  if (dot) dot.dataset.tone = readiness.tone;
  settingsNextAiSetStatus('chat', readiness.status, readiness.tone);
}

function settingsNextAiSyncChatSource() {
  const source = document.querySelector('input[name="settings-next-ai-chat-source"]:checked')?.value || 'writing';
  const fields = document.querySelector('[data-settings-next-ai-fields="chat"]');
  if (fields) fields.hidden = source !== 'dedicated';
  const writing = settingsNextAiReadRole('text');
  const writingLabel = settingsNextAiModelLabel('text', writing.provider, writing.presetCode, writing.name);
  settingsNextAiSetText('settings-next-ai-chat-inherited', source === 'writing'
    ? `현재 글쓰기 모델 · ${writingLabel}`
    : '글쓰기 모델과 별도로 설정합니다.');
  settingsNextAiRenderStatuses();
}

function settingsNextAiValidateValues(role, selected) {
  if (!(selected.provider === 'direct' ? selected.name && selected.baseUrl : selected.presetCode)) {
    settingsNextAiSetFeedback(role, selected.provider === 'direct'
      ? '직접 입력 모델의 이름과 Base URL을 입력해 주세요.'
      : '사용할 모델을 선택해 주세요.', 'danger');
    return false;
  }
  return true;
}

function settingsNextAiHasSelectedModel(values) {
  return values.provider === 'direct'
    ? Boolean(values.name && values.baseUrl)
    : Boolean(values.presetCode);
}

function settingsNextAiReadiness(values, role, verified) {
  const selected = settingsNextAiHasSelectedModel(values);
  if (values.provider === 'anthropic-claude-cli') {
    return settingsNextAiState.claude.connected && selected
      ? { readiness: '계정 연결됨', status: '계정 연결됨', tone: 'success' }
      : { readiness: 'Claude 연결 필요', status: '연결 필요', tone: 'warning' };
  }
  if (values.provider === 'google-antigravity') {
    return settingsNextAiState.antigravity.connected && selected
      ? { readiness: '계정 연결됨', status: '계정 연결됨', tone: 'success' }
      : { readiness: 'Antigravity 연결 필요', status: '연결 필요', tone: 'warning' };
  }
  if (values.provider === 'openai-codex' && selected && !settingsNextAiState.codex.connected) return { readiness: 'ChatGPT 계정 연결 필요', status: '계정 연결 필요', tone: 'warning' };
  if (values.provider === 'openai-codex' && selected && settingsNextAiState.codex.connected) return { readiness: 'ChatGPT 계정 연결됨', status: '계정 연결됨', tone: 'success' };
  if (verified) return { readiness: '연결됨', status: '연결됨', tone: 'success' };
  const configured = selected && (values.provider === 'direct' || values.provider === 'openai-codex' || settingsNextAiHasConfiguredKey(role, values.provider));
  if (configured) return { readiness: '연결 확인 필요', status: '확인 필요', tone: 'warning' };
  if (selected) return { readiness: 'API Key 필요', status: 'API Key 필요', tone: 'danger' };
  return { readiness: '모델 설정 필요', status: '미설정', tone: 'neutral' };
}

// Save-only path (no connection test): used by "save and proceed" flows so a
// quit/navigation save never triggers paid model checks.
async function settingsNextPersistAiRoleValues(role, values) {
  const saved = await postJson('/api/v1/settings/ai-roles', { scope: role, values });
  settingsNextAiState.fields = { ...(saved?.fields || settingsNextAiState.fields) };
  settingsNextAiState.profiles = saved?.aiProviderProfiles || settingsNextAiState.profiles;
  delete settingsNextAiState.drafts?.[role]?.[values.provider];
  settingsNextAiRenderRoleFields(role, { provider: values.provider, restore: true });
  settingsNextClearScopeDirty(`ai-${role}`);
  return true;
}

async function settingsNextPersistAiRole(role, values) {
  const source = role === 'chat'
    ? (String(values.CHAT_MODEL_SOURCE || '') || document.querySelector('input[name="settings-next-ai-chat-source"]:checked')?.value || 'writing')
    : '';
  const selected = role === 'chat' && source === 'writing' ? settingsNextAiReadRole('text') : values;
  if (!settingsNextAiValidateValues(role, selected)) return false;
  if (settingsNextAiState.busy.has(role)) return false;
  await settingsNextPersistAiRoleValues(role, values);
  return true;
}

async function settingsNextAiSubmit(role, event) {
  event.preventDefault();
  if (settingsNextAiState.busy.has(role)) return;
  const source = role === 'chat' ? (document.querySelector('input[name="settings-next-ai-chat-source"]:checked')?.value || 'writing') : '';
  const values = settingsNextAiReadRole(role);
  if (role === 'chat') values.CHAT_MODEL_SOURCE = source;
  const selected = role === 'chat' && source === 'writing' ? settingsNextAiReadRole('text') : values;
  const selectedRole = role === 'chat' && source === 'writing' ? 'text' : role;
  if (!settingsNextAiValidateValues(role, selected)) return;
  settingsNextAiState.busy.add(role);
  document.getElementById(`settings-next-ai-${role}-form`)?.setAttribute('aria-busy', 'true');
  const button = document.querySelector(`[data-settings-next-ai-action="${role}"]`);
  const codex = selected.provider === 'openai-codex';
  const wasVerified = settingsNextAiState.verification[role] === true;
  if (button) { button.disabled = true; button.textContent = codex ? '저장 중...' : '연결 확인 중...'; }
  settingsNextAiSetFeedback(role, '');
  try {
    await settingsNextPersistAiRoleValues(role, values);
    if (['google-antigravity', 'anthropic-claude-cli'].includes(selected.provider)) {
      settingsNextAiState.verification[role] = null;
      settingsNextAiSetFeedback(role, '모델 선택을 저장했습니다.', 'success');
      settingsNextClearScopeDirty(`ai-${role}`);
      return;
    }
    if (codex) {
      settingsNextAiState.verification[role] = null;
      const message = settingsNextAiState.codex.connected
        ? '모델 선택을 저장했습니다.'
        : '모델 선택을 저장했습니다. 사용하려면 ChatGPT 계정을 연결하세요.';
      settingsNextAiSetFeedback(role, message, 'success');
      settingsNextClearScopeDirty(`ai-${role}`);
      return;
    }
    const result = await postJson('/api/v1/settings/ai-roles/test', { scope: role });
    settingsNextAiState.verification[role] = Boolean(result);
    if (result) settingsNextAiCaptureVerifiedSnapshot(selectedRole, selected);
    settingsNextAiSetFeedback(role, '');
    settingsNextClearScopeDirty(`ai-${role}`);
  } catch (error) {
    if (error.code === 'AI_MODEL_CREDENTIAL_INVALID') {
      settingsNextAiState.verification[role] = false;
      delete settingsNextAiState.verifiedSnapshot[settingsNextAiSnapshotKey(role, selected.provider)];
      if (role === 'text' && (document.querySelector('input[name="settings-next-ai-chat-source"]:checked')?.value || 'writing') === 'writing') {
        settingsNextAiState.verification.chat = false;
        delete settingsNextAiState.verifiedSnapshot[settingsNextAiSnapshotKey('chat', selected.provider)];
      }
    } else {
      settingsNextAiState.verification[role] = wasVerified ? true : null;
    }
    settingsNextAiSetFeedback(role, error.message || '연결을 확인하지 못했습니다.', 'danger');
  } finally {
    settingsNextAiState.busy.delete(role);
    document.getElementById(`settings-next-ai-${role}-form`)?.setAttribute('aria-busy', 'false');
    if (button) { button.disabled = false; settingsNextAiRenderAction(role); }
    settingsNextAiRenderStatuses();
  }
}

function loadSettingsNextAi(data = {}) {
  settingsNextAiState.fields = { ...(data?.fields || {}) };
  settingsNextAiState.presets = data?.aiPresets || settingsNextAiState.presets;
  settingsNextAiState.profiles = data?.aiProviderProfiles || settingsNextAiState.profiles;
  settingsNextAiState.codex = data?.codex || settingsNextAiState.codex;
  settingsNextAiState.claude = data?.claude || settingsNextAiState.claude;
  settingsNextAiState.antigravity = data?.antigravity || settingsNextAiState.antigravity;
  const serverVerification = data?.verification || {};
  ['text', 'image', 'chat'].forEach((role) => {
    if (serverVerification[role]?.trusted === true) settingsNextAiState.verification[role] = true;
  });
  ['text', 'image', 'chat'].forEach((role) => settingsNextClearScopeDirty(`ai-${role}`));
  ['text', 'image', 'chat'].forEach(settingsNextAiRenderRoleFields);
  // Snapshot after render: derived values (e.g. preset base URLs) must match
  // what the compare reads from the DOM later. apiKey stays '' (untouched).
  ['text', 'image', 'chat'].forEach((role) => {
    settingsNextAiCaptureHistorySnapshots(role, serverVerification[role]?.history);
    if (settingsNextAiState.verification[role] === true && serverVerification[role]?.trusted === true) {
      settingsNextAiCaptureVerifiedSnapshot(role, { ...settingsNextAiReadRole(role), apiKey: '' });
    }
  });
  const source = String(settingsNextAiState.fields.CHAT_MODEL_SOURCE || 'writing');
  const radio = document.querySelector(`input[name="settings-next-ai-chat-source"][value="${source}"]`);
  if (radio) radio.checked = true;
  settingsNextAiSyncChatSource();
}

function initSettingsNextAi() {
  if (settingsNextAiState.bound) return;
  document.querySelectorAll('[data-settings-next-ai-role]').forEach((form) => form.addEventListener('submit', (event) => void settingsNextAiSubmit(form.dataset.settingsNextAiRole, event)));
  document.querySelectorAll('[data-settings-next-ai-fields]').forEach((root) => {
    const invalidate = (event) => {
      if (!event.target.matches('[data-ai-field]')) return;
      const role = root.dataset.settingsNextAiFields;
      settingsNextMarkScopeDirty(`ai-${role}`);
      if (event.type === 'change' && event.target.matches('[data-ai-field="provider"]')) {
        settingsNextAiCaptureDraft(role, event.target.dataset.activeProvider);
        settingsNextAiRenderRoleFields(role, { provider: event.target.value, restore: true });
      }
      if (event.target.matches('[data-ai-field="apiKey"]')) settingsNextAiSetApiKeyPresentation(role, settingsNextAiGetField(role, 'provider')?.value || '');
      settingsNextAiInvalidateVerification(role);
      if (role === 'text' && (document.querySelector('input[name="settings-next-ai-chat-source"]:checked')?.value || 'writing') === 'writing') {
        settingsNextAiSyncChatSource();
      } else {
        settingsNextAiRenderStatuses();
      }
    };
    root.addEventListener('input', invalidate);
    root.addEventListener('change', invalidate);
  });
  document.querySelectorAll('[data-settings-next-ai-fields]').forEach((root) => root.addEventListener('click', (event) => {
    const claudeButton = event.target.closest('[data-claude-action]');
    if (claudeButton) void settingsNextAiClaudeAction(claudeButton.dataset.claudeAction, claudeButton);
    const antigravityButton = event.target.closest('[data-antigravity-action]');
    if (antigravityButton) void settingsNextAiAntigravityAction(antigravityButton.dataset.antigravityAction, antigravityButton);
    const button = event.target.closest('[data-codex-action]');
    if (button) void settingsNextAiCodexAction(button.dataset.codexAction, button);
    const copyButton = event.target.closest('[data-codex-copy-upgrade], [data-cli-copy-upgrade]');
    if (copyButton) {
      const command = copyButton.closest('[data-codex-connection], [data-cli-version-panel]')?.querySelector('[data-codex-update-command], [data-cli-update-command]')?.textContent || '';
      if (command && navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(command).then(() => {
          const label = copyButton.textContent;
          copyButton.textContent = '복사했습니다';
          setTimeout(() => { copyButton.textContent = label; }, 1600);
        }).catch(() => { copyButton.textContent = '명령을 직접 복사해 주세요'; });
      }
    }
  }));
  document.querySelectorAll('input[name="settings-next-ai-chat-source"]').forEach((input) => input.addEventListener('change', () => {
    settingsNextMarkScopeDirty('ai-chat');
    settingsNextAiInvalidateVerification('chat');
    settingsNextAiSyncChatSource();
  }));
  settingsNextAiState.bound = true;
}
