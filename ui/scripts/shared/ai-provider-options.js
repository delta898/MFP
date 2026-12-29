'use strict';

const UI_CLI_PROVIDER_ORDER = Object.freeze(['openai-codex', 'anthropic-claude-cli', 'google-antigravity']);
const UI_PROVIDER_LABELS = Object.freeze({
  'openai-codex': 'Codex (OpenAI)',
  'anthropic-claude-cli': 'Claude CLI (Anthropic)',
  'google-antigravity': 'Antigravity (Google)'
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
