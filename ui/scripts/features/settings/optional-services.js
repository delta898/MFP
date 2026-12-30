const SETTINGS_NEXT_EXTRAS_TABS = Object.freeze(['social', 'messaging', 'links']);
const settingsNextOptionalState = {
  bound: false,
  fields: {},
  verified: { buffer: null, 'sns-distribution': null, telegram: null, slack: null, bitly: null },
  bufferConnection: { organizations: [], organizationId: '', channels: [], workspacesLoaded: false },
  snsDistributionSavedSnapshot: null,
  snsDistributionSaveState: 'loading',
  telegramPairing: { username: '', sessionId: '', deepLink: '' },
  busy: new Set()
};

function settingsNextActivateExtrasTab(tabName) {
  const target = SETTINGS_NEXT_EXTRAS_TABS.includes(tabName) ? tabName : 'social';
  document.querySelectorAll('[data-settings-next-extras-tab]').forEach((button) => {
    const active = button.dataset.settingsNextExtrasTab === target;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', active ? 'true' : 'false');
    button.tabIndex = active ? 0 : -1;
  });
  document.querySelectorAll('.settings-next-extras-panel').forEach((panel) => {
    const active = panel.id === `settings-next-extras-panel-${target}`;
    panel.classList.toggle('active', active);
    panel.hidden = !active;
  });
}

function settingsNextOptionalSecretConfigured(scope) {
  return {
    buffer: settingsNextOptionalState.fields.BUFFER_API_KEY_CONFIGURED,
    telegram: settingsNextOptionalState.fields.NOTIFY_TELEGRAM_BOT_TOKEN_CONFIGURED,
    slack: settingsNextOptionalState.fields.NOTIFY_SLACK_WEBHOOK_URL_CONFIGURED,
    bitly: settingsNextOptionalState.fields.NOTIFY_BITLY_TOKEN_CONFIGURED
  }[scope] === true;
}

function settingsNextOptionalValues(scope) {
  if (scope === 'buffer') return {
    BUFFER_API_KEY: String(document.getElementById('settings-next-buffer-api-key')?.value || '').trim(),
    BUFFER_ORGANIZATION_ID: String(document.getElementById('settings-next-buffer-organization')?.value || '').trim()
  };
  if (scope === 'sns-distribution') return {
    SNS_PUBLISH_ENABLED: document.getElementById('settings-next-sns-distribution-enabled')?.checked === true,
    SNS_SOURCE_CONNECTION_IDS: Array.from(document.querySelectorAll('#settings-next-sns-source-connections input[type="checkbox"]:checked'), (input) => String(input.value || '').trim()).filter(Boolean),
    BUFFER_ORGANIZATION_ID: String(document.getElementById('settings-next-buffer-organization')?.value || '').trim(),
    BUFFER_CHANNELS: settingsNextSelectedBufferChannels()
  };
  if (scope === 'telegram') return {
    NOTIFY_TELEGRAM_BOT_TOKEN: String(document.getElementById('settings-next-telegram-token')?.value || '').trim(),
    NOTIFY_TELEGRAM_DELIVERY_ENABLED: document.getElementById('settings-next-telegram-delivery-enabled')?.checked === true
  };
  if (scope === 'slack') return {
    NOTIFY_SLACK_WEBHOOK_URL: String(document.getElementById('settings-next-slack-webhook')?.value || '').trim(),
    NOTIFY_SLACK_DELIVERY_ENABLED: document.getElementById('settings-next-slack-delivery-enabled')?.checked === true
  };
  return { NOTIFY_BITLY_TOKEN: String(document.getElementById('settings-next-bitly-token')?.value || '').trim() };
}

function settingsNextBufferChannel(channel = {}) {
  return {
    id: String(channel.id || channel.channelId || '').trim(),
    name: String(channel.name || channel.displayName || channel.display_name || '').trim(),
    displayName: String(channel.displayName || channel.display_name || channel.name || '').trim(),
    service: String(channel.service || '').trim().toLowerCase(),
    avatar: String(channel.avatar || '').trim(),
    limit: Number(channel.limit) || 0,
    max_assets: Number(channel.max_assets) || 0,
    image_required: channel.image_required === true
  };
}

function settingsNextPersistedBufferChannel(channel = {}) {
  const normalized = settingsNextBufferChannel(channel);
  return { id: normalized.id, name: normalized.name, displayName: normalized.displayName, service: normalized.service };
}

function settingsNextSelectedBufferChannels() {
  if (!settingsNextOptionalState.bufferConnection.workspacesLoaded) {
    return (Array.isArray(settingsNextOptionalState.fields.BUFFER_CHANNELS)
      ? settingsNextOptionalState.fields.BUFFER_CHANNELS
      : []).map(settingsNextPersistedBufferChannel).filter((channel) => channel.id);
  }
  const candidates = Array.isArray(settingsNextOptionalState.bufferConnection.channels) && settingsNextOptionalState.bufferConnection.channels.length
    ? settingsNextOptionalState.bufferConnection.channels
    : (Array.isArray(settingsNextOptionalState.fields.BUFFER_CHANNELS) ? settingsNextOptionalState.fields.BUFFER_CHANNELS : []);
  const selectedIds = new Set(Array.from(
    document.querySelectorAll('#settings-next-buffer-channel-list input[type="checkbox"]:checked'),
    (input) => String(input.dataset.channelId || '').trim()
  ));
  return candidates
    .filter((channel) => selectedIds.has(String(channel.id || channel.channelId || '').trim()))
    .map(settingsNextPersistedBufferChannel)
    .filter((channel) => channel.id);
}

function settingsNextSnsDistributionValuesSnapshot(values = settingsNextOptionalValues('sns-distribution')) {
  return {
    SNS_PUBLISH_ENABLED: values.SNS_PUBLISH_ENABLED === true,
    SNS_SOURCE_CONNECTION_IDS: [...new Set(values.SNS_SOURCE_CONNECTION_IDS || [])].sort(),
    BUFFER_ORGANIZATION_ID: String(values.BUFFER_ORGANIZATION_ID || '').trim(),
    BUFFER_CHANNEL_IDS: [...new Set((values.BUFFER_CHANNELS || []).map((channel) => String(channel?.id || channel?.channelId || '').trim()).filter(Boolean))].sort()
  };
}

function settingsNextSnsDistributionHasChanges() {
  if (!settingsNextOptionalState.snsDistributionSavedSnapshot) return false;
  return JSON.stringify(settingsNextSnsDistributionValuesSnapshot())
    !== JSON.stringify(settingsNextOptionalState.snsDistributionSavedSnapshot);
}

function settingsNextSyncSnsDistributionSaveState() {
  const dirty = settingsNextSnsDistributionHasChanges();
  if (dirty) {
    settingsNextMarkScopeDirty('optional-sns-distribution');
    if (settingsNextOptionalState.snsDistributionSaveState !== 'saving') {
      settingsNextOptionalState.snsDistributionSaveState = 'dirty';
    }
  } else {
    settingsNextClearScopeDirty('optional-sns-distribution');
    settingsNextOptionalState.snsDistributionSaveState = 'saved';
  }
  settingsNextRenderSnsDistributionSaveState();
}

function settingsNextRenderSnsDistributionSaveState() {
  const status = document.getElementById('settings-next-sns-distribution-status');
  const save = document.getElementById('settings-next-sns-distribution-save');
  const connected = settingsNextOptionalSecretConfigured('buffer');
  const saving = settingsNextOptionalState.busy.has('sns-distribution');
  const hasChanges = settingsNextSnsDistributionHasChanges();
  const labels = {
    loading: ['저장 상태 확인 중', 'neutral'],
    saved: ['저장됨', 'success'],
    dirty: ['변경됨', 'warning'],
    saving: ['저장 중...', 'neutral'],
    failed: ['저장 실패', 'danger']
  };
  const [label, tone] = labels[settingsNextOptionalState.snsDistributionSaveState] || labels.saved;
  if (status) {
    status.textContent = label;
    status.dataset.state = tone;
  }
  if (save) {
    save.disabled = !connected || saving || !hasChanges;
    save.textContent = saving ? '저장 중...' : '저장';
  }
}

function settingsNextRenderSnsDistribution() {
  const fields = settingsNextOptionalState.fields;
  const connected = settingsNextOptionalSecretConfigured('buffer');
  const form = document.getElementById('settings-next-sns-distribution-form');
  const enabledInput = document.getElementById('settings-next-sns-distribution-enabled');
  const fieldsRoot = document.getElementById('settings-next-sns-distribution-fields');
  const pickerRoot = document.getElementById('settings-next-buffer-publishing-picker');
  if (!form || !enabledInput || !fieldsRoot || !pickerRoot) return;

  const organizations = Array.isArray(settingsNextOptionalState.bufferConnection.organizations)
    ? settingsNextOptionalState.bufferConnection.organizations
    : [];
  const selectedOrganizationId = String(fields.BUFFER_ORGANIZATION_ID || settingsNextOptionalState.bufferConnection.organizationId || '').trim();
  const availableChannels = settingsNextOptionalState.bufferConnection.workspacesLoaded
    ? (Array.isArray(settingsNextOptionalState.bufferConnection.channels) ? settingsNextOptionalState.bufferConnection.channels : [])
    : [];
  const saving = settingsNextOptionalState.busy.has('sns-distribution');
  const sourcesRoot = document.getElementById('settings-next-sns-source-connections');
  const availableSources = Array.isArray(fields.SNS_AVAILABLE_SOURCE_CONNECTIONS) ? fields.SNS_AVAILABLE_SOURCE_CONNECTIONS : [];
  const selectedSourceIds = new Set(Array.isArray(fields.SNS_SOURCE_CONNECTION_IDS) ? fields.SNS_SOURCE_CONNECTION_IDS : []);
  if (sourcesRoot) {
    sourcesRoot.replaceChildren();
    const groups = [
      ['naver', '네이버'],
      ['wordpress', 'WordPress'],
      ['unknown', '연결 확인 필요']
    ];
    for (const [provider, title] of groups) {
      const connections = availableSources.filter((source) => source.provider === provider);
      if (!connections.length) continue;
      const group = document.createElement('div');
      group.className = 'settings-next-sns-source-provider';
      const heading = document.createElement('span');
      heading.className = 'settings-next-sns-source-provider-label';
      heading.textContent = title;
      group.append(heading);
      for (const source of connections) {
        const label = document.createElement('label');
        label.className = 'settings-next-sns-source-option';
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.value = String(source.id || '');
        input.checked = selectedSourceIds.has(input.value);
        input.disabled = !source.active && !source.unavailable;
        input.addEventListener('change', () => {
          settingsNextOptionalState.fields.SNS_SOURCE_CONNECTION_IDS = Array.from(
            document.querySelectorAll('#settings-next-sns-source-connections input[type="checkbox"]:checked'),
            (checkbox) => String(checkbox.value || '').trim()
          ).filter(Boolean);
          settingsNextSyncSnsDistributionSaveState();
        });
        const name = document.createElement('span');
        name.textContent = String(source.label || source.id || '블로그');
        if (source.unavailable) name.textContent += ' (연결을 찾을 수 없음)';
        else if (!source.active) name.textContent += ' (연결 중지)';
        label.append(input, name);
        group.append(label);
      }
      sourcesRoot.append(group);
    }
    if (!availableSources.length) {
      const empty = document.createElement('span');
      empty.className = 'muted';
      empty.textContent = '연결된 블로그가 없습니다.';
      sourcesRoot.append(empty);
    }
  }
  const selectedIds = new Set((Array.isArray(fields.BUFFER_CHANNELS) ? fields.BUFFER_CHANNELS : []).map((channel) => String(channel?.id || channel?.channelId || '').trim()));
  const normalized = availableChannels.map(settingsNextBufferChannel).filter((channel) => channel.id);
  BufferPublishingPicker.render(pickerRoot, {
    ids: { workspace: 'settings-next-buffer-organization', refresh: 'settings-next-buffer-workspaces-load', selectAll: 'settings-next-buffer-select-all', channelLimit: 'settings-next-buffer-channel-limit', channels: 'settings-next-buffer-channel-list' },
    organizations: settingsNextOptionalState.bufferConnection.workspacesLoaded ? organizations : [],
    selectedOrganizationId,
    selectedChannelIds: [...selectedIds],
    channels: normalized,
    configured: connected,
    loaded: settingsNextOptionalState.bufferConnection.workspacesLoaded,
    loading: settingsNextOptionalState.busy.has('buffer-workspaces'),
    disabled: saving,
    maxChannels: 3,
    helpUrl: 'https://m.blog.naver.com/amadejjs/223940980574',
    cardClassName: 'settings-next-sns-channel-option',
    emptyClassName: 'muted',
    emptyMessage: !connected
      ? 'Buffer 연결 후 채널을 불러와 선택할 수 있습니다.'
      : (!settingsNextOptionalState.bufferConnection.workspacesLoaded
        ? '작업 공간 불러오기를 눌러 SNS 채널을 확인해 주세요.'
        : (organizations.length > 1 && !selectedOrganizationId ? '작업 공간을 선택하면 SNS 채널이 표시됩니다.' : '선택한 작업 공간에 사용할 수 있는 SNS 채널이 없습니다.')),
    inputData: (channel) => ({ channelId: channel.id }),
    onWorkspaceChange: () => void settingsNextLoadBufferWorkspaces(),
    onRefresh: () => void settingsNextLoadBufferWorkspaces(),
    onSelectionChange: (ids) => {
      const selected = new Set(ids);
      settingsNextOptionalState.fields.BUFFER_CHANNELS = normalized.filter((channel) => selected.has(channel.id)).map(settingsNextPersistedBufferChannel);
      settingsNextSyncSnsDistributionSaveState();
    },
    onLimitReached: () => settingsNextSetFeedback('settings-next-sns-distribution-feedback', 'SNS 채널은 최대 3개까지 선택할 수 있습니다.', 'danger')
  });

  enabledInput.disabled = !connected || saving;
  document.querySelectorAll('#settings-next-sns-distribution-fields input').forEach((input) => { input.disabled = !connected || saving; });
  fieldsRoot.setAttribute('aria-disabled', connected ? 'false' : 'true');
  settingsNextRenderSnsDistributionSaveState();
}

async function settingsNextLoadBufferWorkspaces() {
  const organization = document.getElementById('settings-next-buffer-organization');
  const organizationId = String(organization?.value || settingsNextOptionalState.fields.BUFFER_ORGANIZATION_ID || '').trim();
  const previousOrganizationId = String(settingsNextOptionalState.fields.BUFFER_ORGANIZATION_ID || '').trim();
  if (settingsNextOptionalState.busy.has('buffer-workspaces')) return;
  settingsNextOptionalState.busy.add('buffer-workspaces');
  if (organization) organization.disabled = true;
  const button = document.getElementById('settings-next-buffer-workspaces-load');
  if (button) { button.disabled = true; button.textContent = '불러오는 중...'; }
  settingsNextSetFeedback('settings-next-sns-distribution-feedback', 'Buffer 작업 공간을 불러오는 중...');
  try {
    const result = await postJson('/api/v1/settings/optional-services/test', {
      scope: 'buffer', values: { BUFFER_API_KEY: '', BUFFER_ORGANIZATION_ID: organizationId }
    });
    const resolvedOrganizationId = String(result.organization_id || organizationId).trim();
    if (resolvedOrganizationId) {
      settingsNextOptionalState.fields = {
        ...settingsNextOptionalState.fields,
        BUFFER_ORGANIZATION_ID: resolvedOrganizationId,
        // Keep persisted channel selections when refreshing the same workspace.
        // A different workspace has a different channel set, so clear them.
        BUFFER_CHANNELS: resolvedOrganizationId === previousOrganizationId
          ? (Array.isArray(settingsNextOptionalState.fields.BUFFER_CHANNELS) ? settingsNextOptionalState.fields.BUFFER_CHANNELS : [])
          : []
      };
    }
    settingsNextOptionalState.bufferConnection = {
      organizations: Array.isArray(result.organizations) ? result.organizations : [],
      organizationId: resolvedOrganizationId,
      channels: Array.isArray(result.channels) ? result.channels : [],
      workspacesLoaded: true
    };
    const checkedAt = settingsNextBufferVerificationTime(result.verification?.checked_at);
    if (result.verification?.status === 'connected') {
      settingsNextOptionalState.verified.buffer = true;
      const organizations = Array.isArray(result.organizations) ? result.organizations.length : 0;
      const channels = Array.isArray(result.channels) ? result.channels.length : 0;
      setUiSettingsCardFooterDetail('settings-next-buffer-footer-detail',
        `최근 연결 확인됨 · ${checkedAt} · 조직 ${organizations}개${channels ? ` · 발행 채널 ${channels}개` : ''}`);
      settingsNextOptionalRenderStatuses();
    }
    if (typeof persistManualSnsWorkspaceCache === 'function') {
      persistManualSnsWorkspaceCache(settingsNextOptionalState.bufferConnection);
    }
    if (typeof invalidateManualSnsWorkspaceState === 'function') {
      invalidateManualSnsWorkspaceState({ preserveCache: true });
    }
    settingsNextSetFeedback('settings-next-sns-distribution-feedback', '');
    settingsNextRenderSnsDistribution();
  } catch (error) {
    settingsNextSetFeedback('settings-next-sns-distribution-feedback', error.message || 'SNS 채널을 불러오지 못했습니다.', 'danger');
  } finally {
    settingsNextOptionalState.busy.delete('buffer-workspaces');
    settingsNextRenderSnsDistribution();
  }
}

function settingsNextOptionalPayload(scope) {
  return { scope, values: settingsNextOptionalValues(scope) };
}

function settingsNextOptionalSetStatus(scope, label, tone) {
  settingsNextSetStatus(`settings-next-${scope}-status`, label, tone);
  if (!['telegram', 'slack'].includes(scope)) return;
  settingsNextSetText(`settings-next-${scope}-readiness`, label);
  settingsNextSetDot(document.getElementById(`settings-next-${scope}-readiness-dot`), tone);
}

function settingsNextBufferVerificationTime(checkedAt) {
  const date = new Date(String(checkedAt || ''));
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' });
}

function settingsNextRenderBufferVerificationDetail(verification = null) {
  const checkedAt = settingsNextBufferVerificationTime(verification?.checked_at);
  if (!checkedAt) {
    setUiSettingsCardFooterDetail('settings-next-buffer-footer-detail', '');
  } else if (verification.status === 'failed') {
    setUiSettingsCardFooterDetail('settings-next-buffer-footer-detail', `마지막 연결 확인 실패 · ${checkedAt}${verification.message ? ` · ${verification.message}` : ''}`, 'danger');
  } else if (verification.trusted === true) {
    setUiSettingsCardFooterDetail('settings-next-buffer-footer-detail', `최근 연결 확인됨 · ${checkedAt}`);
  } else {
    setUiSettingsCardFooterDetail('settings-next-buffer-footer-detail', `마지막 연결 확인 · ${checkedAt} · 다시 확인해 주세요.`);
  }
}

function settingsNextOptionalRenderStatuses() {
  ['buffer', 'telegram', 'slack', 'bitly'].forEach((scope) => {
    const enteredSecret = {
      buffer: document.getElementById('settings-next-buffer-api-key')?.value,
      telegram: document.getElementById('settings-next-telegram-token')?.value,
      slack: document.getElementById('settings-next-slack-webhook')?.value,
      bitly: document.getElementById('settings-next-bitly-token')?.value
    }[scope];
    const hasSecret = settingsNextOptionalSecretConfigured(scope) || Boolean(String(enteredSecret || '').trim());
    const configured = hasSecret
      && (scope !== 'telegram' || settingsNextOptionalState.fields.NOTIFY_TELEGRAM_CHAT_PAIRED === true);
    const verified = settingsNextOptionalState.verified[scope];
    if (!hasSecret) settingsNextOptionalSetStatus(scope, '미설정', 'neutral');
    else if (!configured) settingsNextOptionalSetStatus(scope, '확인 필요', 'warning');
    else if (verified === false) settingsNextOptionalSetStatus(scope, '확인 실패', 'danger');
    else if (verified === true) settingsNextOptionalSetStatus(scope, scope === 'buffer' ? '최근 확인됨' : '연결됨', 'success');
    else settingsNextOptionalSetStatus(scope, '확인 필요', 'warning');
  });
  settingsNextRenderSnsDistribution();
}

function settingsNextOptionalApply(data = {}) {
  settingsNextOptionalState.fields = { ...(data.fields || {}) };
  const fields = settingsNextOptionalState.fields;
  const enabledInput = document.getElementById('settings-next-sns-distribution-enabled');
  if (enabledInput) enabledInput.checked = fields.SNS_PUBLISH_ENABLED === true;
  settingsNextOptionalState.snsDistributionSavedSnapshot = settingsNextSnsDistributionValuesSnapshot({
    SNS_PUBLISH_ENABLED: fields.SNS_PUBLISH_ENABLED,
    SNS_SOURCE_CONNECTION_IDS: fields.SNS_SOURCE_CONNECTION_IDS,
    BUFFER_ORGANIZATION_ID: fields.BUFFER_ORGANIZATION_ID,
    BUFFER_CHANNELS: fields.BUFFER_CHANNELS
  });
  settingsNextOptionalState.snsDistributionSaveState = 'saved';
  const bufferVerification = fields.BUFFER_CONNECTION_VERIFICATION;
  settingsNextOptionalState.verified.buffer = bufferVerification?.status === 'failed'
    ? false
    : (bufferVerification?.status === 'connected' && bufferVerification.trusted === true ? true : null);
  const repairButton = document.getElementById('settings-next-telegram-repair');
  if (repairButton) repairButton.hidden = fields.NOTIFY_TELEGRAM_CHAT_PAIRED !== true;
  const verifyButton = document.getElementById('settings-next-telegram-verify');
  if (verifyButton) verifyButton.textContent = fields.NOTIFY_TELEGRAM_CHAT_PAIRED === true ? '연결 확인' : 'Bot Token 확인';
  const telegramVerification = fields.TELEGRAM_CONNECTION_VERIFICATION;
  settingsNextOptionalState.verified.telegram = telegramVerification?.status === 'failed'
    ? false
    : (telegramVerification?.status === 'connected' && telegramVerification.trusted === true ? true : null);
  setUiSettingsCardFooterDetail('settings-next-buffer-footer-detail', '');
  setUiSettingsCardFooterDetail('settings-next-sns-distribution-footer-detail', '');
  setUiSettingsCardFooterDetail('settings-next-slack-footer-detail', '');
  setUiSettingsCardFooterDetail('settings-next-bitly-footer-detail', '');
  [
    ['telegram', 'NOTIFY_TELEGRAM_DELIVERY_ENABLED'],
    ['slack', 'NOTIFY_SLACK_DELIVERY_ENABLED']
  ].forEach(([scope, field]) => {
    const input = document.getElementById(`settings-next-${scope}-delivery-enabled`);
    if (!input) return;
    const configured = scope === 'telegram'
      ? settingsNextOptionalSecretConfigured(scope) && fields.NOTIFY_TELEGRAM_CHAT_PAIRED === true
      : settingsNextOptionalSecretConfigured(scope);
    input.checked = fields[field] === true;
    input.disabled = !configured;
  });
  ['buffer-api-key', 'telegram-token', 'slack-webhook', 'bitly-token'].forEach((suffix) => {
    const input = document.getElementById(`settings-next-${suffix}`);
    if (input) { input.value = ''; input.type = 'password'; }
  });
  [
    ['buffer', 'Buffer API Key', '새 API Key 입력'],
    ['telegram', 'Telegram Bot Token', '새 Bot Token 입력'],
    ['slack', 'Slack Webhook URL', '새 Webhook URL 입력'],
    ['bitly', 'Bitly Access Token', '새 Access Token 입력']
  ].forEach(([scope, label, emptyPlaceholder]) => {
    const hint = document.getElementById(`settings-next-${scope}-secret-help`);
    const input = document.getElementById({
      buffer: 'settings-next-buffer-api-key',
      telegram: 'settings-next-telegram-token',
      slack: 'settings-next-slack-webhook',
      bitly: 'settings-next-bitly-token'
    }[scope]);
    const fallback = scope === 'bitly' ? ' 연결되지 않으면 원본 URL을 사용합니다.' : '';
    syncSettingsNextSecretRegistration({
      input,
      hint,
      configured: settingsNextOptionalSecretConfigured(scope),
      label,
      emptyPlaceholder,
      emptyHint: `${label}은 등록 후 표시하지 않습니다.`,
      configuredHint: `${label}${scope === 'buffer' ? '가' : '이'} 등록되어 있습니다. 변경할 때만 새 값을 입력하세요.`,
      suffix: fallback
    });
  });
  ['buffer', 'sns-distribution', 'telegram', 'slack', 'bitly'].forEach((scope) => settingsNextClearScopeDirty(`optional-${scope}`));
  settingsNextRenderBufferVerificationDetail(bufferVerification);
  settingsNextOptionalRenderStatuses();
}

async function loadSettingsNextOptionalServices() {
  try {
    settingsNextOptionalApply(await fetchJson('/api/v1/settings/optional-services'));
    settingsNextSetFeedback('settings-next-extras-load-feedback', '');
    // Restore the saved workspace and channel checks when this panel opens.
    // Keep it asynchronous so a Buffer outage does not block the rest of Settings.
    if (settingsNextOptionalSecretConfigured('buffer')
      && String(settingsNextOptionalState.fields.BUFFER_ORGANIZATION_ID || '').trim()) {
      void settingsNextLoadBufferWorkspaces();
    }
  } catch (error) {
    settingsNextSetFeedback('settings-next-extras-load-feedback', error.message || '부가 서비스 설정을 불러오지 못했습니다.', 'danger');
    throw error;
  }
}

function settingsNextOptionalValidate(scope, values) {
  if (scope === 'buffer' && !values.BUFFER_API_KEY && !settingsNextOptionalSecretConfigured(scope)) return 'API Key를 입력해 주세요.';
  if (scope === 'sns-distribution' && values.SNS_PUBLISH_ENABLED) {
    if (!settingsNextOptionalSecretConfigured('buffer')) return 'Buffer 연결을 먼저 완료해 주세요.';
    if (!values.BUFFER_ORGANIZATION_ID) return 'Buffer 작업 공간을 선택해 주세요.';
    if (!values.BUFFER_CHANNELS.length) return '공유할 SNS 채널을 1개 이상 선택해 주세요.';
    if (!values.SNS_SOURCE_CONNECTION_IDS.length) return '공유할 블로그를 1개 이상 선택해 주세요.';
  }
  if (scope === 'telegram' && (!values.NOTIFY_TELEGRAM_BOT_TOKEN && !settingsNextOptionalSecretConfigured(scope))) return 'Bot Token을 입력해 주세요.';
  if (scope === 'slack' && !values.NOTIFY_SLACK_WEBHOOK_URL && !settingsNextOptionalSecretConfigured(scope)) return 'Webhook URL을 입력해 주세요.';
  if (scope === 'bitly' && !values.NOTIFY_BITLY_TOKEN && !settingsNextOptionalSecretConfigured(scope)) return 'Access Token을 입력해 주세요.';
  return '';
}

// Save-only path (no connection test): used by "save and proceed" flows.
async function settingsNextPersistOptionalScope(scope) {
  if (settingsNextOptionalState.busy.has(scope)) return false;
  const payload = settingsNextOptionalPayload(scope);
  const errorMessage = settingsNextOptionalValidate(scope, payload.values);
  if (errorMessage) {
    settingsNextSetFeedback(`settings-next-${scope}-feedback`, errorMessage, 'danger');
    return false;
  }
  settingsNextOptionalState.busy.add(scope);
  try {
    const saved = await postJson('/api/v1/settings/optional-services', payload);
    settingsNextOptionalApply(saved);
    if (scope === 'buffer') {
      if (typeof clearManualSnsWorkspaceCache === 'function') clearManualSnsWorkspaceCache();
      if (typeof invalidateManualSnsWorkspaceState === 'function') invalidateManualSnsWorkspaceState();
    }
    settingsNextClearScopeDirty(`optional-${scope}`);
    settingsNextOptionalRenderStatuses();
    return true;
  } catch (error) {
    settingsNextSetFeedback(`settings-next-${scope}-feedback`, error.message || '저장하지 못했습니다.', 'danger');
    return false;
  } finally {
    settingsNextOptionalState.busy.delete(scope);
  }
}

async function settingsNextOptionalSubmit(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const scope = form.dataset.settingsNextOptionalScope;
  if (scope === 'telegram') return;
  if (settingsNextOptionalState.busy.has(scope)) return;
  const payload = settingsNextOptionalPayload(scope);
  const errorMessage = settingsNextOptionalValidate(scope, payload.values);
  if (errorMessage) { settingsNextSetFeedback(`settings-next-${scope}-feedback`, errorMessage, 'danger'); return; }
  const button = form.querySelector('button[type="submit"]');
  settingsNextOptionalState.busy.add(scope);
  form.setAttribute('aria-busy', 'true');
  const actionLabel = scope === 'sns-distribution' ? '저장' : '연결 확인';
  const busyLabel = scope === 'sns-distribution'
    ? '저장 중...'
    : scope === 'telegram'
      ? 'Bot·채팅·메시지 확인 중...'
      : '연결 확인 중...';
  if (button) { button.disabled = true; button.textContent = busyLabel; }
  if (scope === 'sns-distribution') {
    settingsNextOptionalState.snsDistributionSaveState = 'saving';
    settingsNextRenderSnsDistributionSaveState();
    document.getElementById('settings-next-sns-distribution-enabled').disabled = true;
    document.querySelectorAll('#settings-next-sns-distribution-fields input').forEach((input) => { input.disabled = true; });
    const organization = document.getElementById('settings-next-buffer-organization');
    const workspaceLoad = document.getElementById('settings-next-buffer-workspaces-load');
    if (organization) organization.disabled = true;
    if (workspaceLoad) workspaceLoad.disabled = true;
  }
  settingsNextSetFeedback(`settings-next-${scope}-feedback`, '');
    if (['buffer', 'sns-distribution', 'telegram', 'slack', 'bitly'].includes(scope)) setUiSettingsCardFooterDetail(`settings-next-${scope}-footer-detail`, '');
  let persisted = false;
  try {
    const saved = await postJson('/api/v1/settings/optional-services', payload);
    persisted = true;
    settingsNextOptionalApply(saved);
    if (scope === 'buffer') {
      if (typeof clearManualSnsWorkspaceCache === 'function') clearManualSnsWorkspaceCache();
      if (typeof invalidateManualSnsWorkspaceState === 'function') invalidateManualSnsWorkspaceState();
    }
    const tested = scope === 'sns-distribution'
      ? null
      : await postJson('/api/v1/settings/optional-services/test', settingsNextOptionalPayload(scope));
    if (scope === 'buffer') {
      settingsNextOptionalState.bufferConnection = {
        organizations: Array.isArray(tested.organizations) ? tested.organizations : [],
        organizationId: String(tested.organization_id || '').trim(),
        channels: Array.isArray(tested.channels) ? tested.channels : [],
        workspacesLoaded: true
      };
      if (typeof persistManualSnsWorkspaceCache === 'function') {
        persistManualSnsWorkspaceCache(settingsNextOptionalState.bufferConnection);
      }
      if (typeof invalidateManualSnsWorkspaceState === 'function') {
        invalidateManualSnsWorkspaceState({ preserveCache: true });
      }
      const organizations = Array.isArray(tested.organizations) ? tested.organizations.length : 0;
      const channels = Array.isArray(tested.channels) ? tested.channels.length : 0;
      const checkedAt = settingsNextBufferVerificationTime(tested.verification?.checked_at || new Date().toISOString());
      setUiSettingsCardFooterDetail(
        'settings-next-buffer-footer-detail',
        `최근 연결 확인됨 · ${checkedAt} · 조직 ${organizations}개${channels ? ` · 발행 채널 ${channels}개` : ''}`
      );
      settingsNextOptionalState.verified.buffer = tested.verification?.status === 'connected';
    }
    if (scope === 'telegram') setUiSettingsCardTransientFeedback('settings-next-telegram-feedback', tested?.message || '연결됨 · 테스트 메시지를 전송했습니다.');
    if (scope === 'slack') setUiSettingsCardFooterDetail('settings-next-slack-footer-detail', '테스트 메시지를 전송했습니다.');
    if (scope === 'bitly') setUiSettingsCardFooterDetail('settings-next-bitly-footer-detail', 'Bitly 연결을 확인했습니다.');
    settingsNextOptionalState.verified[scope] = true;
  } catch (error) {
    settingsNextOptionalState.verified[scope] = false;
    const message = error.message || '연결을 확인하지 못했습니다.';
    const resultMessage = persisted ? `입력값은 반영됨 · ${message}` : message;
    if (scope === 'sns-distribution') settingsNextOptionalState.snsDistributionSaveState = 'failed';
    if (scope === 'telegram') {
      settingsNextSetFeedback('settings-next-telegram-feedback', resultMessage, 'danger');
    } else if (['buffer', 'sns-distribution', 'slack', 'bitly'].includes(scope)) {
      setUiSettingsCardFooterDetail(`settings-next-${scope}-footer-detail`, resultMessage, 'danger');
    } else {
      settingsNextSetFeedback(`settings-next-${scope}-feedback`, resultMessage, 'danger');
    }
  } finally {
    settingsNextOptionalState.busy.delete(scope);
    form.setAttribute('aria-busy', 'false');
    if (button && scope !== 'sns-distribution') { button.disabled = false; button.textContent = actionLabel; }
    settingsNextOptionalRenderStatuses();
  }
}

function settingsNextTelegramPairingFeedback(message, tone = '') {
  if (tone === 'success') {
    setUiSettingsCardTransientFeedback('settings-next-telegram-feedback', message, tone);
    return;
  }
  settingsNextSetFeedback('settings-next-telegram-feedback', message, tone);
}

async function settingsNextVerifyTelegramToken(changeTarget = false) {
  const button = document.getElementById('settings-next-telegram-verify');
  const token = String(document.getElementById('settings-next-telegram-token')?.value || '').trim();
  button.disabled = true;
  settingsNextTelegramPairingFeedback('Bot Token을 확인하고 Telegram 연결을 준비하고 있습니다.');
  try {
    const result = await postJson('/api/v1/settings/telegram-pairing', { action: 'start', botToken: token, changeTarget });
    if (result.paired) {
      settingsNextOptionalApply(await fetchJson('/api/v1/settings/optional-services'));
      settingsNextOptionalState.verified.telegram = true;
      settingsNextOptionalRenderStatuses();
      document.getElementById('settings-next-telegram-pairing').hidden = true;
      settingsNextTelegramPairingFeedback(result.message || '기존 Telegram 연결을 확인했습니다.', 'success');
      return;
    }
    settingsNextOptionalState.telegramPairing = { ...result };
    document.getElementById('settings-next-telegram-pairing').hidden = false;
    document.getElementById('settings-next-telegram-bot-identity').textContent = `연결할 봇: @${result.username}${result.firstName ? ` · ${result.firstName}` : ''}`;
    const link = document.getElementById('settings-next-telegram-deep-link');
    link.href = result.deepLink;
    link.hidden = false;
    document.getElementById('settings-next-telegram-pairing-code').hidden = false;
    document.getElementById('settings-next-telegram-complete-pairing').hidden = false;
    document.getElementById('settings-next-telegram-cancel-pairing').hidden = false;
    link.focus({ preventScroll: true });
    settingsNextTelegramPairingFeedback('봇을 확인했습니다. 연결 코드는 5분 후 만료됩니다.', 'success');
  } catch (error) {
    settingsNextTelegramPairingFeedback(error.message || 'Bot Token을 확인하지 못했습니다.', 'danger');
  } finally {
    button.disabled = false;
  }
}

async function settingsNextCompleteTelegramPairing() {
  const button = document.getElementById('settings-next-telegram-complete-pairing');
  const code = String(document.getElementById('settings-next-telegram-pairing-code')?.value || '').trim();
  button.disabled = true;
  settingsNextTelegramPairingFeedback('연결 코드를 확인하고 테스트 메시지를 보내고 있습니다.');
  try {
    const result = await postJson('/api/v1/settings/telegram-pairing', {
      action: 'complete', sessionId: settingsNextOptionalState.telegramPairing.sessionId, code
    });
    settingsNextOptionalApply(await fetchJson('/api/v1/settings/optional-services'));
    settingsNextOptionalState.verified.telegram = result.warning ? false : true;
    settingsNextOptionalRenderStatuses();
    document.getElementById('settings-next-telegram-pairing').hidden = true;
    settingsNextTelegramPairingFeedback(result.message || 'Telegram 연결과 테스트 메시지 전송을 완료했습니다.', result.warning ? 'danger' : 'success');
  } catch (error) {
    settingsNextTelegramPairingFeedback(error.message || '연결 코드를 확인하지 못했습니다.', 'danger');
    button.disabled = false;
  }
}

async function settingsNextCancelTelegramPairing() {
  const button = document.getElementById('settings-next-telegram-cancel-pairing');
  button.disabled = true;
  const completeButton = document.getElementById('settings-next-telegram-complete-pairing');
  const previousLabel = button.textContent;
  button.textContent = '취소 중…';
  if (completeButton) completeButton.disabled = true;
  try {
    await postJson('/api/v1/settings/telegram-pairing', { action: 'cancel' });
    button.disabled = false;
    button.textContent = previousLabel;
    document.getElementById('settings-next-telegram-pairing').hidden = true;
    document.getElementById('settings-next-telegram-pairing-code').value = '';
    settingsNextOptionalState.telegramPairing = { username: '', sessionId: '', deepLink: '' };
    settingsNextTelegramPairingFeedback('Telegram 연결을 취소했습니다.', 'success');
  } catch (error) {
    button.disabled = false;
    button.textContent = previousLabel;
    if (completeButton) completeButton.disabled = false;
    settingsNextTelegramPairingFeedback(error.message || 'Telegram 연결을 취소하지 못했습니다. 다시 시도해 주세요.', 'danger');
  }
}

async function settingsNextOptionalToggleDelivery(scope, input) {
  if (settingsNextOptionalState.busy.has(scope)) return;
  const field = scope === 'telegram' ? 'NOTIFY_TELEGRAM_DELIVERY_ENABLED' : 'NOTIFY_SLACK_DELIVERY_ENABLED';
  const previous = settingsNextOptionalState.fields[field] === true;
  settingsNextOptionalState.busy.add(scope);
  input.disabled = true;
  settingsNextSetFeedback(`settings-next-${scope}-feedback`, '');
  try {
    const saved = await postJson('/api/v1/settings/optional-services', settingsNextOptionalPayload(scope));
    settingsNextOptionalState.fields = { ...(saved.fields || {}) };
    settingsNextClearScopeDirty(`optional-${scope}`);
    settingsNextOptionalRenderStatuses();
  } catch (error) {
    input.checked = previous;
    settingsNextSetFeedback(`settings-next-${scope}-feedback`, error.message || '알림 사용 여부를 반영하지 못했습니다.', 'danger');
  } finally {
    settingsNextOptionalState.busy.delete(scope);
    input.disabled = false;
  }
}

function initSettingsNextOptionalServices() {
  if (settingsNextOptionalState.bound) return;
  document.querySelectorAll('[data-settings-next-extras-tab]').forEach((button) => {
    button.addEventListener('click', () => settingsNextActivateExtrasTab(button.dataset.settingsNextExtrasTab));
    button.addEventListener('keydown', (event) => void handleUiTabNavigationKeydown(event, { selector: '[data-settings-next-extras-tab]', dataKey: 'settingsNextExtrasTab', activate: settingsNextActivateExtrasTab }));
  });
  document.querySelectorAll('[data-settings-next-optional-scope]').forEach((form) => {
    const scope = form.dataset.settingsNextOptionalScope;
    form.addEventListener('submit', settingsNextOptionalSubmit);
    form.addEventListener('input', (event) => {
      if (event.target.matches('[data-settings-next-delivery-toggle]')) return;
      settingsNextMarkScopeDirty(`optional-${scope}`);
      settingsNextOptionalState.verified[scope] = null;
      if (['buffer', 'sns-distribution', 'telegram', 'slack', 'bitly'].includes(scope)) setUiSettingsCardFooterDetail(`settings-next-${scope}-footer-detail`, '');
      settingsNextSetFeedback(`settings-next-${scope}-feedback`, '');
      if (scope === 'sns-distribution') {
        if (settingsNextOptionalState.snsDistributionSaveState === 'failed') settingsNextOptionalState.snsDistributionSaveState = 'dirty';
        settingsNextSyncSnsDistributionSaveState();
        return;
      }
      settingsNextOptionalRenderStatuses();
    });
    form.addEventListener('change', (event) => {
      if (event.target.matches('[data-settings-next-delivery-toggle]')) return;
      settingsNextMarkScopeDirty(`optional-${scope}`);
      settingsNextOptionalState.verified[scope] = null;
      if (['buffer', 'sns-distribution', 'telegram', 'slack', 'bitly'].includes(scope)) setUiSettingsCardFooterDetail(`settings-next-${scope}-footer-detail`, '');
      if (scope === 'sns-distribution') {
        if (settingsNextOptionalState.snsDistributionSaveState === 'failed') settingsNextOptionalState.snsDistributionSaveState = 'dirty';
        settingsNextSyncSnsDistributionSaveState();
        return;
      }
      settingsNextOptionalRenderStatuses();
    });
  });
  document.querySelectorAll('[data-settings-next-delivery-toggle]').forEach((input) => {
    input.addEventListener('change', () => void settingsNextOptionalToggleDelivery(input.dataset.settingsNextDeliveryToggle, input));
  });
  document.getElementById('settings-next-telegram-repair')?.addEventListener('click', () => void settingsNextVerifyTelegramToken(true));
  document.getElementById('settings-next-telegram-verify')?.addEventListener('click', () => void settingsNextVerifyTelegramToken());
  document.getElementById('settings-next-telegram-pairing-code')?.addEventListener('input', (event) => {
    event.currentTarget.value = event.currentTarget.value.replace(/\s+/g, '').toUpperCase().slice(0, 8);
  });
  document.getElementById('settings-next-telegram-complete-pairing')?.addEventListener('click', () => void settingsNextCompleteTelegramPairing());
  document.getElementById('settings-next-telegram-cancel-pairing')?.addEventListener('click', () => void settingsNextCancelTelegramPairing());
  initOpaqueSettingsSecretToggles(document.getElementById('settings-next-panel-extras'));
  settingsNextActivateExtrasTab('social');
  settingsNextOptionalState.bound = true;
}
