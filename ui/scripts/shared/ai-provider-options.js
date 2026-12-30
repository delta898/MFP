'use strict';

const UI_CLI_PROVIDER_ORDER = Object.freeze(['openai-codex', 'anthropic-claude-cli', 'google-antigravity']);
const UI_PROVIDER_LABELS = Object.freeze({
  'openai-codex': 'Codex (OpenAI)',
  'anthropic-claude-cli': 'Claude CLI (Anthropic)',
  'google-antigravity': 'Antigravity (Google)',
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  google: 'Google',
  kie: 'KIE.ai',
  direct: '직접 입력'
});

function uiAiProviderLabel(id, fallback = '') {
  return UI_PROVIDER_LABELS[id] || fallback || id;
}

function appendAiProviderOptionGroups(select, providers = []) {
  const unique = [...new Map(providers.filter((item) => item?.id)
    .map((item) => [item.id, item])).values()];
  const api = unique.filter((item) => !UI_CLI_PROVIDER_ORDER.includes(item.id) && item.id !== 'direct');
  const direct = unique.filter((item) => item.id === 'direct');
  const cli = UI_CLI_PROVIDER_ORDER.flatMap((id) => unique.filter((item) => item.id === id));
  for (const [label, items] of [['API 연동', [...api, ...direct]], ['CLI 연동', cli]]) {
    if (!items.length) continue;
    const group = document.createElement('optgroup');
    group.label = label;
    for (const item of items) group.append(new Option(uiAiProviderLabel(item.id, item.name), item.id));
    select.append(group);
  }
}

// Shared dependent selectors. Each workflow owns its default and persistence.
function fillAiModelProviders(select, options, { defaultLabel, selectedProvider = '' } = {}) {
  select.replaceChildren();
  if (defaultLabel) select.add(new Option(defaultLabel, ''));
  const providers = [...new Map(options.filter((item) => item?.provider)
    .map((item) => [item.provider, { id: item.provider, name: uiAiProviderLabel(item.provider, item.provider_name || item.provider) }])).values()];
  appendAiProviderOptionGroups(select, providers);
  if (!providers.length && !defaultLabel) select.add(new Option('연결된 공급자 없음', ''));
  if (providers.some((item) => item.id === selectedProvider)) select.value = selectedProvider;
  else if (defaultLabel) select.value = '';
  else select.value = providers[0]?.id || '';
  select.disabled = !providers.length;
}

function fillAiModelsForProvider(select, options, provider, {
  preferredCode = '', defaultSelection = null, defaultLabel = '기본 모델',
  valueFor = (item) => item.code, labelFor = (item) => item.name || item.code
} = {}) {
  select.replaceChildren();
  const models = options.filter((item) => item.provider === provider);
  if (!provider || !models.length) {
    select.add(new Option(defaultLabel, ''));
    select.disabled = true;
    return null;
  }
  models.forEach((item) => select.add(new Option(labelFor(item), valueFor(item))));
  const selected = models.find((item) => item.code === preferredCode)
    || models.find((item) => item.provider === defaultSelection?.provider && item.code === defaultSelection?.code)
    || models[0];
  select.value = valueFor(selected);
  select.disabled = false;
  return selected;
}
