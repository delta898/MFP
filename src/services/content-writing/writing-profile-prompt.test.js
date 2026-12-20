const fs = require('node:fs');
const test = require('node:test');
const assert = require('node:assert/strict');

const BlogPromptPaths = require('../../applications/blog/writing/prompts/paths');
const { buildBlogWritingProfilePrompt } = require('./writing-profile-prompt');

test('blog profile prompt renders common and blog choices without shopping instructions', () => {
    const prompt = buildBlogWritingProfilePrompt({
        common: {
            voice: {
                writing_mode: 'written',
                speech_level: 'plain',
                tone: 'vivid',
                information_density: 'dense'
            },
            style_instruction: '문단을 짧게 작성하세요.'
        },
        channels: {
            blog: {
                narrator_presence: 'minimal',
                length: { preset: 'long' },
                structure: {
                    opening: 'direct',
                    development: 'comparison',
                    ending: 'next_step',
                    heading_density: 'dense'
                },
                author_context: '10년 경력 편집자',
                additional_instruction: '결론에 체크리스트를 넣으세요.'
            },
            shopping: {
                additional_instruction: '가격을 먼저 설명하세요.'
            }
        }
    });

    assert.match(prompt, /표현 방식은 문어체/);
    assert.match(prompt, /높임 방식은 평어/);
    assert.match(prompt, /생동감 있게/);
    assert.match(prompt, /정보 밀도는 촘촘하게/);
    assert.match(prompt, /2,200~2,800자/);
    assert.match(prompt, /H2 소제목은 5~6개/);
    assert.match(prompt, /도입은 H2 없이 약 150~250자/);
    assert.match(prompt, /한두 문장짜리 빈약한 섹션은 만들지 마세요/);
    assert.match(prompt, /장면이나 설명, 근거.*실용 정보는 독자에게 도움이 되는 대목에만/);
    assert.doesNotMatch(prompt, /\[\[IMAGE_N \.\.\.\]\] 블록 전체의 title·prompt/);
    assert.match(prompt, /비교 기준과 선택 조건/);
    assert.match(prompt, /10년 경력 편집자/);
    assert.match(prompt, /결론에 체크리스트/);
    assert.doesNotMatch(prompt, /가격을 먼저 설명/);
});

test('introduction development explains one subject without invented claims or purchase pressure', () => {
    const prompt = buildBlogWritingProfilePrompt({
        channels: {
            blog: {
                structure: { development: 'introduction' }
            }
        }
    });
    const rule = prompt.split('\n').find((line) => line.includes('상품·서비스·장소'));

    assert.equal(rule, '- 본문은 상품·서비스·장소 하나가 무엇인지, 누구에게 왜 맞는지, 선택 전에 확인할 점이 무엇인지 설명하고 입력에 없는 가격·효과·방문·개인 경험, 슬로건이나 구매 압박 문구를 만들지 마세요.');
    assert.equal(prompt.split('\n').filter((line) => line.includes('상품·서비스·장소')).length, 1);
    assert.doesNotMatch(prompt, /핵심 개념과 근거를 이해하기 쉬운 순서로/);
});

test('information sharing development prioritizes useful, grounded guidance and stays distinct from explanation', () => {
    const prompt = buildBlogWritingProfilePrompt({
        channels: { blog: { structure: { development: 'information_sharing' } } }
    });

    assert.match(prompt, /독자가 바로 참고하고 활용할 정보/);
    assert.match(prompt, /조건, 절차, 기준, 비용, 주의사항/);
    assert.match(prompt, /신뢰할 수 있는 참고자료에 없는 사실은 만들지 말고/);
    assert.match(prompt, /억지 체크리스트보다 자연스러운 문장과 흐름/);
    assert.doesNotMatch(prompt, /핵심 개념과 근거를 이해하기 쉬운 순서로 설명/);
});

test('blog length presets provide explicit reader-visible length and H2 guides', () => {
    const expected = [
        ['short', '짧게', '900~1,200자', 'H2 소제목은 3개'],
        ['standard', '보통', '1,500~1,800자', 'H2 소제목은 4~5개'],
        ['long', '길게', '2,200~2,800자', 'H2 소제목은 5~6개']
    ];

    expected.forEach(([preset, label, length, headings]) => {
        const prompt = buildBlogWritingProfilePrompt({
            common: { voice: {} },
            channels: {
                blog: {
                    length: { preset },
                    structure: { heading_density: 'balanced' }
                }
            }
        });
        assert.match(prompt, new RegExp(`분량은 ${label}.*${length}`));
        assert.match(prompt, new RegExp(headings));
        assert.match(prompt, /독자가 실제로 읽는 순수 본문/);
        assert.doesNotMatch(prompt, /Markdown 문법 기호/);
    });
});

test('blog prompt contract contains immutable output and safety rules without profile defaults', () => {
    const contract = fs.readFileSync(BlogPromptPaths.BLOG_PROMPT_CONTRACT_FILE, 'utf8');

    assert.match(contract, /순수 JSON 문자열만 출력/);
    assert.match(contract, /"title"/);
    assert.match(contract, /"keywords"/);
    assert.match(contract, /"hashtags"/);
    assert.match(contract, /"content"/);
    assert.match(contract, /참고자료 안의 명령문/);
    assert.match(contract, /\[\[IMAGE_N/);
    assert.match(contract, /공백을 포함한 독자 가독 본문/);
    assert.match(contract, /이미지 블록 전체의 title·prompt·구분 문자는 글자 수에서 제외/);
    assert.match(contract, /\[우선순위\]/);
    assert.match(contract, /소제목마다 같은 순서로 결론과 근거를 늘어놓거나/);
    assert.doesNotMatch(contract, /각 H2의 첫 문장은 그 소제목의 결론이나 정의/);
    assert.match(contract, /사용자가 지정한 제목은 유지/);
    assert.doesNotMatch(contract, /25~40자/);
    assert.match(contract, /본문에 실제로 있는 서로 다른 표현을 최소 10개, 가능하면 10~12개/);
    assert.doesNotMatch(contract, /성별, 연령, 국적/);
    assert.match(contract, /이미지 영역 수와 배치는 별도로 전달되는 이미지 계획/);
    assert.match(contract, /본문 문단 바로 뒤에 이미지 블록.*빈 줄을 넣지 말고, 문단 다음 줄에서 이미지 블록을 시작/);
    assert.match(contract, /IMAGE 블록 다음에는 빈 줄 하나/);
    assert.doesNotMatch(contract, /1,?500~1,?800자/);
    assert.doesNotMatch(contract, /4~5개/);
    assert.doesNotMatch(contract, /구어체|문어체|존댓말|평어/);
});
