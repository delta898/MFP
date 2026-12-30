'use strict';

const MANUAL_SNS_AI_MODEL_KEY = 'bloggenius.sns.aiModels';
let manualSnsAiModelOptions = { text: [], image: [] };
let manualSnsAiModelsBound = false;

function getManualSnsAiModelSelection(kind) {
  const value = document.querySelector(`[data-sns-ai-model="${kind}"] [data-sns-ai-select]`)?.value;
  const selected = (manualSnsAiModelOptions[kind] || []).find((item) => JSON.stringify([item.provider, item.code]) === value);
  return selected ? { provider: selected.provider, code: selected.code } : null;
}

function isManualSnsImageAiAvailable() {
  return manualSnsConfig.image_ai?.available === true || Boolean(getManualSnsAiModelSelection('image'));
}

async function loadManualSnsAiModels() {
  const controls = [...document.querySelectorAll('[data-sns-ai-model]')];
  if (!controls.length || manualSnsAiModelsBound) return;
  manualSnsAiModelsBound = true;
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(MANUAL_SNS_AI_MODEL_KEY) || '{}') || {}; } catch (_) { }
  try {
    const data = await fetchJson('/api/v1/social/manual/models');
    manualSnsAiModelOptions = { text: data.text || [], image: data.image || [] };
    for (const control of controls) {
      const kind = control.dataset.snsAiModel;
      const providerSelect = control.querySelector('[data-sns-ai-provider]');
      const select = control.querySelector('[data-sns-ai-select]');
      const summary = control.querySelector('[data-sns-ai-summary]');
      const defaultLabel = data.defaultNames?.[kind] ? `기본 설정 · ${data.defaultNames[kind]}` : '기본 설정';
      const options = manualSnsAiModelOptions[kind];
      const previous = saved[kind];
      const preferred = previous && options.find((item) => item.provider === previous.provider && item.code === previous.code);
      fillAiModelProviders(providerSelect, options, { defaultLabel: defaultLabel, selectedProvider: preferred?.provider });
      const populateModels = (code = '') => fillAiModelsForProvider(select, options, providerSelect.value, {
        preferredCode: code, defaultLabel, valueFor: (item) => JSON.stringify([item.provider, item.code])
      });
      const update = () => {
        const selected = getManualSnsAiModelSelection(kind);
        summary.textContent = selected
          ? `${uiAiProviderLabel(selected.provider, providerSelect.selectedOptions[0]?.textContent)} · ${select.selectedOptions[0]?.textContent}`
          : defaultLabel;
        saved[kind] = selected;
        try { localStorage.setItem(MANUAL_SNS_AI_MODEL_KEY, JSON.stringify(saved)); } catch (_) { }
      };
      populateModels(preferred?.code);
      update();
      providerSelect.disabled = false;
      providerSelect.addEventListener('change', () => {
        populateModels();
        update();
        syncManualSnsComposerState();
      });
      select.addEventListener('change', () => {
        update();
        syncManualSnsComposerState();
      });
    }
    syncManualSnsComposerState();
  } catch (_) {
    controls.forEach((control) => { control.querySelector('[data-sns-ai-summary]').textContent = '목록 불러오기 실패'; });
    manualSnsAiModelsBound = false;
  }
  document.addEventListener('click', (event) => {
    controls.filter((control) => control.open && !control.contains(event.target)).forEach((control) => { control.open = false; });
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const open = controls.find((control) => control.open && control.contains(document.activeElement));
    if (open) { open.open = false; open.querySelector('summary')?.focus(); event.preventDefault(); }
  });
}
