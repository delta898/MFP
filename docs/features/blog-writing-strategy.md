# Blog Writing Strategy

## Overview

BlogGenius의 AI 블로그 글은 플랫폼과 관계없이 두 가지 작성 전략을 지원한다.

- `검색 중심` (`search`): 검색 의도와 핵심 정보를 명확하게 전달한다.
- `발견 중심 (피드)` (`discovery`): 피드에서 우연히 글을 만난 독자의 관심과 읽기 흐름을 고려한다.

작성 전략은 글의 목적과 구성 우선순위를 바꾸는 기능이다. 검색 결과 또는 피드 노출을 보장하거나 예측하지 않는다.

## Settings

기본값은 블로그와 쇼핑 콘텐츠가 공유하는 선택 글쓰기 프로필에 저장한다.

```json
{
  "common": {
    "writing_strategy": "search"
  }
}
```

프로필 파일이 아직 없는 설치에서는 기존 `content.writing_strategy`와 `content.blog.writing_strategy`를 한 번 읽어 기본 프로필 override의 초기값으로 사용한다. 선택 프로필이 이후 런타임의 단일 원천이며, 호환 소비자를 위해 `CONFIG.CONTENT_WRITING_STRATEGY`와 `CONFIG.BLOG_WRITING_STRATEGY`에는 선택 프로필의 같은 값이 노출된다.

## Per-post Override

빠른 포스팅의 AI 생성 모드는 설정 화면과 동일한 세그먼트 선택 버튼을 제공한다.

- 검색 중심
- 발견 중심 (피드)

화면을 열거나 입력을 초기화하면 현재 선택 프로필의 전략을 선택 상태로 표시한다. 사용자가 다른 전략을 고르면 해당 빠른 글에만 적용하며 프로필은 변경하지 않는다.

일괄 포스팅의 글감 편집 팝업에서는 다음을 선택할 수 있다.

- 기본 설정 사용
- 검색 중심
- 발견 중심 (피드)

빠른 포스팅은 화면에서 선택된 유효 전략을 글감에 저장한다. 일괄 포스팅 편집에서 명시적인 개별 선택만 글감 `options.writing_strategy`에 저장한다. `기본 설정 사용`을 선택하면 이 키를 삭제하므로 글이 실제로 생성되는 시점의 선택 프로필 값을 따른다. 어떤 개별 선택도 프로필을 변경하지 않는다.

자동 수집·자동 포스팅 글감은 기본적으로 선택 프로필을 상속한다. 원고 폴더와 원고 붙여넣기에는 적용하지 않는다.

쇼핑 콘텐츠는 별도 UI나 상품별 override 없이 선택 프로필의 공통 전략을 상속한다. 빠른 포스팅, 일괄 포스팅, 자동 포스팅이 모두 `ShoppingManager.buildPostFromShortUrl`을 통과하므로 같은 쇼핑 전용 전략 규칙이 적용된다.

## Resolution

전략값은 다음 순서로 결정한다.

1. 글감의 명시적인 `options.writing_strategy`
2. 선택 프로필의 `common.writing_strategy`
3. `search`

최종 프롬프트는 공통 출력 계약, 선택된 전략, 문체, 사용자 입력 순서로 조합한다. 사용자의 참고/지시사항이 전략과 충돌하면 명시적인 사용자 지시가 우선한다.

## Prompt Composition

블로그 원고와 제목 추천은 제목 작성 기준을 공유한다.

- `src/applications/blog/writing/prompts/contract.md`는 JSON 출력, 키워드 우선순위, 자연스러운 문장과 전개, 참고자료, 인용구와 `[[IMAGE_N ...]]` 이미지 문법을 정의한다.
- `src/applications/blog/writing/prompts/search.md`는 검색 의도에 맞는 도입과 정보 구성, 본문 키워드 배치를 정한다.
- `src/applications/blog/writing/prompts/discovery.md`는 피드 도입부와 읽기 흐름, 본문 키워드 배치를 정한다.
- `src/applications/blog/writing/blog-title-prompt.js`는 제목의 키워드 위치, 주제와 근거, 독자가 읽을 이유와 표현을 다룬다.

런타임은 공통 파일과 선택된 전략 파일 하나를 읽고 제목을 새로 만들 때만 제목 작성 기준을 결합한다. 문체 설정과 입력 데이터는 그 뒤에 붙인다.

### 제목

원고에 제목을 지정하면 해당 문구를 유지한다. 비워 두면 한 번의 원고 생성 요청 안에서 여러 관점을 비교해 제목 하나를 고른다. 제목의 질문과 비교 기준, 실제 경험을 도입에서 이어받고 본문에 답이나 근거를 담는다. 근거가 부족하면 자동 제목의 범위를 좁힌다.

- 검색 중심은 메인 키워드를 가능하면 첫 구절에 한 번 쓰고 독자가 찾는 답이나 판단 기준을 드러낸다. 짧은 조건을 먼저 두는 편이 자연스러우면 어순을 조절한다.
- 발견 중심은 실제 장면, 변화나 고민을 앞세우고 메인 키워드를 이어 쓴다. 문장이 어색하면 구체적인 대상명으로 주제를 드러낸다. 대상 숨기기와 미완성 문장을 강제하지 않는다.
- 두 전략 모두 메인이 넓은 범주라면 자료에 있는 구체적인 이름을 활용한다. 서브는 대상이나 범위를 분명하게 할 때 하나까지 쓴다. 공백 포함 25~40자는 앱의 권장 길이다.

키워드 분석 창의 AI 제목 추천은 주제와 선택한 키워드를 사용한다. 별도로 참고 본문을 받은 경우에만 그 내용을 근거로 삼는다. 검색 의도형, 상황 공감형, 구체 범위형 중 요청한 수만큼 서로 다른 관점을 골라 가장 적합한 후보부터 제시한다. 전략을 따로 지정하지 않는 호출의 기본값은 기존과 같이 균형 중심이다.

제목의 명확성과 반복 방지는 [네이버 콘텐츠 마크업](https://searchadvisor.naver.com/guide/markup-content)과 [Google 제목 링크 권장사항](https://developers.google.com/search/docs/appearance/title-link?hl=ko)을 참고했다. 독자의 질문에 직접 답하고 경험에서 얻은 구체적인 단서를 살리는 원칙은 [Google 생성형 AI 검색 가이드](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide?hl=ko)와 [디스커버 권장사항](https://developers.google.com/search/docs/appearance/google-discover?hl=ko)을 참고했다. 키워드 위치와 권장 길이는 제품의 편집 기준이며 노출이나 클릭을 보장하지 않는다.

### 블로그 본문과 키워드

두 전략 모두 첫 입력어를 메인으로, 나머지를 입력 순서대로 서브로 다룬다. 입력이 비어 있을 때만 검색 지표가 있는 후보에서 메인을 고른다. 후보도 없으면 주제와 자료에서 고른다. 출력 `keywords`는 메인과 서브 순서를 지키며 최대 5개를 담고 남는 자리는 본문의 관련 표현으로 채운다. 사용자가 정한 제목은 그대로 유지한다.

| 본문 분량 | 검색 메인 | 검색 서브 각각 | 발견 메인 | 발견 서브 각각 |
| --- | --- | --- | --- | --- |
| 짧게 (900~1,200자) | 3~4회 | 1~2회 | 2~3회 | 1회 |
| 보통 (1,500~1,800자) | 4~5회 | 2~3회 | 3~4회 | 1~2회 |
| 길게 (2,200~2,800자) | 5~6회 | 3~4회 | 4~5회 | 2~3회 |

자동 구성에서도 선택한 분량에 따라 메인과 직접 입력한 서브에만 권장 횟수를 적용한다. 검색 중심은 메인을 도입 첫 2~3문장, 중간, 마무리에 분산한다. 관련 소제목 1~2개에도 어울리면 쓴다. 발견 중심은 초반에 메인을 소개하고 장면이나 생각이 바뀔 때 다시 언급한다. 소제목과 마무리에는 흐름에 맞을 때 쓴다.

두 전략 모두 글쓴이의 말투와 실제 경험, 문장과 문단의 자연스러운 연결을 횟수보다 우선한다. 생성 과정에서 누락과 반복을 점검하되 횟수를 맞추기 위한 자동 삽입이나 추가 생성은 하지 않는다.

블로그 Beta 편집기는 현재 입력 순서로 앞의 두 키워드까지 표시한다. 입력이 비면 생성 결과의 순서를 따른다. 소제목을 포함한 본문에서 공백과 대소문자를 무시하고 세며 제목, 끝의 해시태그와 이미지 블록은 제외한다.

### 쇼핑

쇼핑은 위 블로그 전략 파일을 읽지 않는다. 독립된 `shopping_prompt.md`의 상품 사실·리뷰·출력 계약을 유지하면서 `buildShoppingWritingStrategyPrompt`가 다음 규칙만 주입한다.

- 검색 중심: 상품 식별 키워드와 가격·혜택·배송·용도 등 검색 의도를 빠르게 해소
- 발견 중심 (피드): 사용 상황이나 고민으로 관심을 열고 장면 → 근거 → 선택 기준으로 전개
- 공통 안전장치: 근거 없는 어그로, 긴급성, 과장 및 열린 결말형 제목 금지

## Code Ownership

- `src/services/content-writing/writing-strategy.js`: 값 정규화, 상속 해석 및 설명
- `src/services/content-writing/writing-preferences.js`: 프로필 마이그레이션을 위한 기존 콘텐츠 설정 fallback 해석
- `src/applications/blog/writing/blog-prompt.js`: 공통·전략 프롬프트 경로 선택, 검증 및 조합
- `src/applications/blog/writing/prompts/*.md`: AI가 따르는 공통 계약과 전략별 작성 규칙
- `src/adapters/storage/google-sheets/publish-options.js`: Google Sheets에 저장되는 글별 명시적 오버라이드의 인코딩·복원
- `src/host/configuration/runtime-config.js`: Host가 시작 시점의 설정 스냅샷과 선택 프로필 결과를 조립해 Composition에 제공한다.
- `src/applications/shopping/content-preparation/application.js`: 공통 프로필 값을 쇼핑 전용 문체·전략 규칙으로 변환. 상품 수집·이미지 처리 구현도 아직 함께 있어 후속 분해 대상이다.
- Writing-profile service/repository: 프로필 영속화, 기존 전역값 마이그레이션 및 실행 중 설정 반영
