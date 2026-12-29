const CARD_NEWS_TEXT_MODEL_STORAGE_KEY = 'bloggenius.cardNews.textModelSelection';
let cardNewsTextModelOptions = null;

function readCardNewsTextModelSelection() {
  try {
    const saved = JSON.parse(localStorage.getItem(CARD_NEWS_TEXT_MODEL_STORAGE_KEY) || 'null');
    return saved && typeof saved.provider === 'string' && typeof saved.code === 'string' ? saved : null;
  } catch (_) { return null; }
}

function getCardNewsTextModelSelection() {
  return readCardNewsTextModelSelection();
}

function renderCardNewsTextModelControls() {
  const saved = readCardNewsTextModelSelection();
  const options = cardNewsTextModelOptions?.options || [];
  const selected = saved || cardNewsTextModelOptions?.default;
  const providers = [...new Map(options.map((model) => [model.provider, model.provider_name])).entries()];
  const matching = options.find((model) => model.provider === selected?.provider && model.code === selected?.code);
  document.querySelectorAll('[data-card-news-text-model-control]').forEach((control) => {
    const provider = control.querySelector('[data-card-news-text-provider]');
    const model = control.querySelector('[data-card-news-text-model]');
    const summary = control.querySelector('[data-card-news-text-summary]');
    const note = control.querySelector('[data-card-news-text-note]');
    provider.replaceChildren(new Option('기본 설정', ''));
    appendAiProviderOptionGroups(provider, providers.map(([id, name]) => ({ id, name })));
    if (saved && !matching) provider.add(new Option('사용할 수 없는 모델', '__unavailable__'));
    provider.value = saved ? (matching ? saved.provider : '__unavailable__') : '';
    model.replaceChildren();
    const models = options.filter((item) => item.provider === provider.value);
    if (!provider.value) model.add(new Option(cardNewsTextModelOptions?.default?.name || '기본 텍스트 모델', ''));
    else if (!matching && provider.value === '__unavailable__') model.add(new Option(saved?.code || '', ''));
    else models.forEach((item) => model.add(new Option(item.name, item.code)));
    if (matching && saved) model.value = saved.code;
    provider.disabled = !cardNewsTextModelOptions || Boolean(cardNewsViewState.generating);
    model.disabled = Boolean(cardNewsViewState.generating) || !provider.value || provider.value === '__unavailable__';
    summary.textContent = saved && !matching ? '사용할 수 없음' : matching
      ? `${saved ? '' : '기본 · '}${matching.provider_name} · ${matching.name}`
      : '기본 설정';
    note.textContent = saved && !matching ? '설정에서 모델 연결을 확인해 주세요.' : '카드 구성 생성에 적용됩니다.';
  });
}

async function loadCardNewsTextModels() {
  const control = document.querySelector('[data-card-news-text-model-control]');
  const slot = document.getElementById('card-news-result-image-model-slot');
  if (!control || !slot) return;
  if (!slot.querySelector('[data-card-news-text-model-control]')) {
    slot.prepend(control.cloneNode(true));
    document.querySelectorAll('[data-card-news-text-model-control]').forEach((item) => {
      item.addEventListener('change', (event) => {
        const provider = item.querySelector('[data-card-news-text-provider]');
        const model = item.querySelector('[data-card-news-text-model]');
        if (provider.value === '__unavailable__') return;
        const code = event.target === provider
          ? cardNewsTextModelOptions.options.find((entry) => entry.provider === provider.value)?.code
          : model.value;
        try {
          if (!provider.value) localStorage.removeItem(CARD_NEWS_TEXT_MODEL_STORAGE_KEY);
          else if (code) localStorage.setItem(CARD_NEWS_TEXT_MODEL_STORAGE_KEY, JSON.stringify({ provider: provider.value, code }));
        } catch (_) { }
        renderCardNewsTextModelControls();
      });
      item.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') { item.open = false; item.querySelector('summary')?.focus(); }
      });
    });
    document.addEventListener('pointerdown', (event) => {
      document.querySelectorAll('[data-card-news-text-model-control][open]').forEach((item) => {
        if (!item.contains(event.target)) item.open = false;
      });
    });
  }
  try {
    cardNewsTextModelOptions = await fetchJson('/api/v1/card-news/text-models');
    renderCardNewsTextModelControls();
  } catch (_) {
    document.querySelectorAll('[data-card-news-text-model-control]').forEach((item) => {
      item.querySelector('[data-card-news-text-summary]').textContent = '목록 불러오기 실패';
      item.querySelector('[data-card-news-text-note]').textContent = '모델 목록을 불러오지 못했습니다.';
    });
  }
}
