const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('Blog Beta manuscript workspaces expose live counts and keep all formatting actions accessible', () => {
  const ai = read('ui/partials/views/blog-next.html');
  const inputs = read('ui/scripts/features/blog/draft-inputs.js');
  const css = read('ui/styles/features/continuous-publishing-drafts.css');

  for (const [source, type] of [[ai, 'ai']]) {
    assert.match(source, new RegExp(`data-manuscript-counts="${type}"`));
    assert.match(source, /data-count-title/);
    assert.match(source, /data-count-body/);
    assert.match(source, /data-count-keywords/);
    assert.doesNotMatch(source, /data-count-words/);
    assert.match(source, /manuscript-editor-counts-summary/);
  }
  for (const source of [ai]) {
    const toolbarIndex = source.indexOf('class="manuscript-editor-toolbar"');
    const countsIndex = source.indexOf('class="manuscript-editor-counts"', toolbarIndex);
    const modeIndex = source.indexOf('class="manuscript-editor-mode"', countsIndex);
    assert.ok(toolbarIndex >= 0 && toolbarIndex < countsIndex && countsIndex < modeIndex);
    const toolbar = source.slice(toolbarIndex, countsIndex);
    assert.doesNotMatch(toolbar, /<button(?![^>]*\baria-label=|[^>]*\bdata-tooltip=)[^>]*>/);
  }
  assert.match(inputs, /function stripBlogNextMarkdownForCounts/);
  assert.ok(inputs.includes(".replace(/^\\s*\\[\\[IMAGE"));
  assert.match(inputs, /function countBlogNextKeywordOccurrences/);
  assert.match(inputs, /preview\?\.generatedKeywords/);
  assert.match(inputs, /displayedKeywords\.slice\(0, 2\)/);
  assert.match(inputs, /updateBlogNextManuscriptCounts\('ai'/);
  assert.doesNotMatch(inputs, /updateBlogNextManuscriptCounts\('(folder|paste)'/);
  assert.match(css, /\.manuscript-editor-counts-summary\s*\{/);
  assert.match(css, /button\[data-tooltip\]:focus-visible::after/);
});

test('count helpers exclude the article title and complete image metadata blocks', () => {
  const source = read('ui/scripts/features/blog/draft-inputs.js');
  const context = {};
  vm.runInNewContext(`${source}\nglobalThis.countHelpers = { strip: stripBlogNextMarkdownForCounts, keyword: countBlogNextKeywordOccurrences };`, context);
  const body = context.countHelpers.strip('# 제목은 별도\n\n첫 문단 **키워드** 포함\n\n[[IMAGE_0\ntitle: 이미지 제목 키워드\nprompt: 키워드가 든 긴 프롬프트\n]]\n\n둘째 문단 키워드\n\n\n#키워드 #태그');

  assert.equal(body, '첫 문단 키워드 포함\n\n둘째 문단 키워드');
  assert.equal(context.countHelpers.keyword(body, '키워드'), 2);
  assert.equal(context.countHelpers.keyword(body, ' 키워드 '), 2);
});

test('Blog Beta counts follow the current input order and fall back to generated keywords only for empty input', () => {
  const field = { value: '속초맛집, 청초수물회' };
  const keywords = { setAttribute(name, value) { this[name] = value; } };
  const container = { querySelector: (selector) => selector === '[data-count-keywords]' ? keywords : {} };
  const context = {
    document: { querySelector: () => container },
    getBlogNextSettingsElement: () => field
  };
  const source = read('ui/scripts/features/blog/draft-inputs.js');
  vm.runInNewContext(`${source}\nglobalThis.state = blogNextDraftState.ai;`, context);
  context.state.preview = {
    generationInputKeywords: ['속초맛집', '청초수물회'],
    generatedKeywords: ['청초수물회', '속초맛집', '물회']
  };
  const markdown = '# 속초맛집 청초수물회\n\n## 속초 맛집\n청초수물회에서 먹은 물회. 청초수물회에 또 갔다.\n\n#속초맛집 #청초수물회';
  const update = () => context.updateBlogNextManuscriptCounts('ai', markdown);
  update();
  assert.equal(keywords.textContent, '속초맛집 (1회) · 청초수물회 (2회)');
  assert.equal(keywords['aria-label'], keywords.textContent);

  field.value = '청초호';
  update();
  assert.equal(keywords.textContent, '청초호 (0회)');
  field.value = '  ,  ';
  update();
  assert.equal(keywords.textContent, '청초수물회 (2회) · 속초맛집 (1회)');
  context.state.generating = true;
  update();
  assert.equal(keywords.hidden, true);
});
