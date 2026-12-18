const test = require('node:test');
const assert = require('node:assert/strict');

const BlogPromptPaths = require('./prompts/paths');
const { buildBlogSystemPrompt, resolvePromptPaths } = require('./blog-prompt');
const { buildBlogTitleRules } = require('./blog-title-prompt');

const promptConfig = {
    BLOG_PROMPT_CONTRACT_PATH: BlogPromptPaths.BLOG_PROMPT_CONTRACT_FILE,
    BLOG_PROMPT_COMMON_PATH: BlogPromptPaths.BLOG_PROMPT_COMMON_FILE,
    BLOG_PROMPT_SEARCH_PATH: BlogPromptPaths.BLOG_PROMPT_SEARCH_FILE,
    BLOG_PROMPT_DISCOVERY_PATH: BlogPromptPaths.BLOG_PROMPT_DISCOVERY_FILE
};

test('search and discovery prompts share the output and image contracts', () => {
    const searchPrompt = buildBlogSystemPrompt({
        strategy: 'search',
        config: promptConfig,
        promptPaths: BlogPromptPaths
    });
    const discoveryPrompt = buildBlogSystemPrompt({
        strategy: 'discovery',
        config: promptConfig,
        promptPaths: BlogPromptPaths
    });

    for (const prompt of [searchPrompt, discoveryPrompt]) {
        assert.match(prompt, /순수 JSON 문자열만 출력/);
        assert.match(prompt, /첫 번째 키워드가 메인이고 나머지는 입력 순서대로 서브/);
        assert.match(prompt, /입력 키워드는 모두 본문/);
        assert.match(prompt, /keywords는 메인을 첫 항목에 두고 입력한 서브를 순서대로/);
        assert.match(prompt, /제목, 해시태그, 이미지 블록은 제외/);
        assert.match(prompt, /메인을 각 서브보다 자주.*자동 선택 포함.*직접 입력한 서브에만/);
        assert.match(prompt, /자연스러운 문장과 전개가 횟수보다 우선/);
        assert.match(prompt, /글쓴이의 말투와 관점/);
        assert.match(prompt, /없던 경험이나 감정을 보태지/);
        assert.match(prompt, /기계적인 반복과 어색한 문단 연결/);
        assert.doesNotMatch(prompt, /본문 전체에서는 4회를 넘기지|가장 정확히 나타내는 하나를 핵심 키워드로/);
        assert.match(prompt, /"title"/);
        assert.match(prompt, /"keywords"/);
        assert.match(prompt, /"hashtags"/);
        assert.match(prompt, /서로 다른 표현을 최소 10개, 가능하면 10~12개/);
        assert.match(prompt, /띄어쓰기 없이 하나의 태그/);
        assert.match(prompt, /"content"/);
        assert.match(prompt, /\[\[IMAGE_N/);
        assert.match(prompt, /4:3 AR/);
        assert.match(prompt, /본문 문단 바로 뒤에 이미지 블록.*빈 줄을 넣지 말고, 문단 다음 줄에서 이미지 블록을 시작/);
        assert.match(prompt, /IMAGE 블록 다음에는 빈 줄 하나/);
        assert.doesNotMatch(prompt, /분량은 1500~1800자/);
        assert.doesNotMatch(prompt, /이미지 블록은 4~5개/);
    }
});

test('each strategy selects only its own writing rules', () => {
    const searchPrompt = buildBlogSystemPrompt({
        strategy: 'search',
        config: promptConfig,
        promptPaths: BlogPromptPaths
    });
    const discoveryPrompt = buildBlogSystemPrompt({
        strategy: 'discovery',
        config: promptConfig,
        promptPaths: BlogPromptPaths
    });

    assert.match(searchPrompt, /전략: 검색 중심/);
    assert.match(searchPrompt, /검색 의도/);
    assert.match(searchPrompt, /문장을 여는 방식은 프로필의 도입 규칙/);
    assert.match(searchPrompt, /메인 키워드는 도입 첫 2~3문장.*중간 본문과 마무리/);
    assert.match(searchPrompt, /짧게\(메인 3~4회, 서브 각각 1~2회\).*보통\(메인 4~5회, 서브 각각 2~3회\).*길게\(메인 5~6회, 서브 각각 3~4회\)/);
    assert.match(searchPrompt, /하위 질문, 대상명, 조건, 장단점/);
    assert.match(searchPrompt, /Requested Final Title이 있으면.*제목을 바꾸지 마세요/);
    assert.doesNotMatch(searchPrompt, /전략: 발견 중심/);

    assert.match(discoveryPrompt, /전략: 발견 중심 \(피드\)/);
    assert.match(discoveryPrompt, /피드에서 우연히/);
    assert.doesNotMatch(discoveryPrompt, /전략: 검색 중심/);
    assert.match(discoveryPrompt, /문장을 여는 방식은 프로필의 도입 규칙/);
    assert.match(discoveryPrompt, /메인 키워드는 이야기 초반.*소제목과 마무리에는 흐름에 어울릴 때만/);
    assert.match(discoveryPrompt, /짧게\(메인 2~3회, 서브 각각 1회\).*보통\(메인 3~4회, 서브 각각 1~2회\).*길게\(메인 4~5회, 서브 각각 2~3회\)/);
    assert.doesNotMatch(discoveryPrompt, /도입 첫 2~3문장|메인 5~6회/);
    assert.doesNotMatch(discoveryPrompt, /유사·서브 키워드 중 2~4개/);
    assert.doesNotMatch(discoveryPrompt, /제목 앞 10자|5~10회/);
    assert.doesNotMatch(discoveryPrompt, /네이버|워드프레스/);
});

test('each title strategy makes the topic clear and requires support in the manuscript', () => {
    const searchPrompt = buildBlogSystemPrompt({
        strategy: 'search',
        config: promptConfig,
        promptPaths: BlogPromptPaths
    });
    const discoveryPrompt = buildBlogSystemPrompt({
        strategy: 'discovery',
        config: promptConfig,
        promptPaths: BlogPromptPaths
    });

    for (const [mode, prompt] of [['search', searchPrompt], ['discovery', discoveryPrompt]]) {
        assert.ok(prompt.includes(buildBlogTitleRules(mode)));
        assert.match(prompt, /제목만 읽어도 무엇에 관한 글/);
        assert.match(prompt, /공백 포함 25~40자를 권장/);
        assert.match(prompt, /검색어를 나열하지 마세요/);
        assert.match(prompt, /확인할 수 없는 수치.*경험은 질문으로도 암시하지/);
        assert.match(prompt, /제목에서 독자가 기대할 내용을 도입에서 바로 이어받되/);
        assert.match(prompt, /근거가 부족하면 자동으로 만든 제목의 범위를 좁히세요/);
        assert.doesNotMatch(prompt, /대상 감추기|가능하면 세 가지를 함께 적용|문장을 완결된 설명으로 닫지 말고/);
    }

    assert.match(searchPrompt, /검색 중심에서는 메인 키워드를 앞부분에 한 번/);
    assert.match(searchPrompt, /도입 안에서 독자가 찾는 답이나 핵심 관찰/);
    assert.match(discoveryPrompt, /발견 중심에서는 실제 장면이나 변화.*구체적인 대상명/);
    assert.match(discoveryPrompt, /제목에서 눈길을 끈 장면이나 고민을 도입에서 구체화/);
    assert.doesNotMatch(discoveryPrompt, /검색 중심에서는/);
});

test('invalid strategies safely select the search prompt', () => {
    const paths = resolvePromptPaths({
        strategy: 'invalid',
        config: promptConfig,
        promptPaths: BlogPromptPaths
    });

    assert.equal(paths.normalizedStrategy, 'search');
    assert.equal(paths.strategyPath, BlogPromptPaths.BLOG_PROMPT_SEARCH_FILE);
});

test('missing prompt files fail with a clear contract error', () => {
    assert.throws(
        () => buildBlogSystemPrompt({
            strategy: 'search',
            config: {
                BLOG_PROMPT_COMMON_PATH: '/missing/common.md',
                BLOG_PROMPT_SEARCH_PATH: '/missing/search.md'
            },
            promptPaths: {},
            fileSystem: {
                existsSync: () => false,
                readFileSync: () => ''
            }
        }),
        /블로그 출력·사실성 계약 프롬프트 파일이 없습니다/
    );
});
