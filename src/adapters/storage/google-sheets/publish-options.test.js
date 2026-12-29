const test = require('node:test');
const assert = require('node:assert/strict');

const {
    formatSheetImageModeValue,
    mergeShoppingSheetOptions,
    mergeTopicSheetOptions,
    parseSheetImageModeValue,
    resolveShoppingSheetState,
    resolveTopicSheetState
} = require('./publish-options');

test('topic sheet state keeps options settings while the subject column is canonical', () => {
    const resolved = resolveTopicSheetState({
        subject: '컬럼 제목',
        keywords: ['컬럼 키워드'],
        instruction: '컬럼 지시',
        referenceUrls: ['https://column.example.com'],
        category: 'N:컬럼네이버, W:컬럼워드',
        postStatus: 'draft',
        scheduleDate: '2026-03-30 09:00:00',
        imageGeneration: false,
        externalReference: true,
        options: JSON.stringify({
            title: '선택한 최종 제목',
            subject: '옵션 제목',
            keywords: ['옵션 키워드'],
            instruction: '옵션 지시',
            reference_urls: ['https://option.example.com'],
            category: 'N:옵션네이버, W:옵션워드',
            naver_category: '옵션네이버',
            wordpress_category: '옵션워드',
            post_status: 'publish',
            schedule_date: '2026-04-01 10:00:00',
            image_gen: true,
            image_mode: 'none',
            image_count: 5,
            external_reference: false,
            writing_strategy: 'discovery',
            writing_overrides: { length: 'long', opening: 'direct' }
        })
    });

    assert.equal(resolved.title, '선택한 최종 제목');
    assert.equal(resolved.subject, '컬럼 제목');
    assert.deepEqual(resolved.keywords, ['옵션 키워드']);
    assert.equal(resolved.instruction, '옵션 지시');
    assert.deepEqual(resolved.referenceUrls, ['https://option.example.com']);
    assert.equal(resolved.category, 'N:옵션네이버, W:옵션워드');
    assert.equal(resolved.postStatus, 'publish');
    assert.equal(resolved.scheduleDate, '2026-04-01 10:00:00');
    assert.equal(resolved.imageMode, 'none');
    assert.equal(resolved.imageGeneration, false);
    assert.equal(resolved.imageCount, 5);
    assert.equal(resolved.externalReference, false);
    assert.equal(resolved.writingStrategy, 'discovery');
    assert.deepEqual(resolved.writingOverrides, { length: 'long', opening: 'auto' });
    assert.equal(resolveTopicSheetState({ options: JSON.stringify({ subject: '이전 저장값' }) }).subject, '이전 저장값');
});

test('topic option merge syncs inline edits while preserving unrelated option keys', () => {
    const merged = mergeTopicSheetOptions({
        custom_flag: 'keep-me',
        post_status: 'publish',
        subject: '예전 제목',
        naver_category: '예전N',
        wordpress_category: '예전W'
    }, {
        title: '새 최종 제목',
        subject: '새 제목',
        keywords: '하나, 둘',
        instruction: '새 지시',
        referenceUrls: 'https://example.com/a, https://example.com/b',
        category: 'N:새네이버, W:새워드',
        postStatus: 'draft',
        scheduleDate: '2026-03-31 08:30:00',
        imageMode: 'prompt_only',
        imageCount: 3,
        externalReference: true,
        writingStrategy: 'search',
        writingOverrides: { development: 'comparison', ending: 'summary' }
    });

    assert.equal(merged.custom_flag, 'keep-me');
    assert.equal(merged.title, '새 최종 제목');
    assert.equal(merged.subject, undefined);
    assert.deepEqual(merged.keywords, ['하나', '둘']);
    assert.equal(merged.instruction, '새 지시');
    assert.deepEqual(merged.reference_urls, ['https://example.com/a', 'https://example.com/b']);
    assert.equal(merged.category, 'N:새네이버, W:새워드');
    assert.equal(merged.naver_category, '새네이버');
    assert.equal(merged.wordpress_category, '새워드');
    assert.equal(merged.post_status, 'draft');
    assert.equal(merged.schedule_date, '2026-03-31 08:30:00');
    assert.equal(merged.image_gen, false);
    assert.equal(merged.image_mode, 'prompt_only');
    assert.equal(merged.image_count, 3);
    assert.equal(merged.external_reference, true);
    assert.equal(merged.writing_strategy, 'search');
    assert.deepEqual(merged.writing_overrides, { development: 'comparison', ending: 'auto' });
});

test('sheet image mode accepts canonical labels and legacy Yes No values', () => {
    assert.equal(parseSheetImageModeValue('이미지 생성'), 'generate');
    assert.equal(parseSheetImageModeValue('프롬프트 포함'), 'prompt_only');
    assert.equal(parseSheetImageModeValue('미포함'), 'none');
    assert.equal(parseSheetImageModeValue('Yes'), 'generate');
    assert.equal(parseSheetImageModeValue('No'), 'prompt_only');
    assert.equal(formatSheetImageModeValue('none'), '미포함');
    assert.equal(resolveTopicSheetState({
        imageMode: 'none',
        options: JSON.stringify({ image_mode: 'generate', image_gen: true })
    }).imageMode, 'none');
});

test('inherited writing strategy removes the explicit option', () => {
    const merged = mergeTopicSheetOptions({
        custom_flag: 'keep-me',
        writing_strategy: 'discovery'
    }, {
        writingStrategy: 'inherit'
    });

    assert.equal(merged.custom_flag, 'keep-me');
    assert.equal(merged.writing_strategy, undefined);
});

test('topic option merge stores a normalized site target and removes it when cleared', () => {
    const merged = mergeTopicSheetOptions({ custom_flag: 'keep-me' }, {
        platforms: ['site-hosting'],
        siteTarget: {
            projectId: ' project-1 ', siteId: ' site-1 ', kind: 'vault', destinationPath: 'travel\\jeju'
        }
    });
    assert.equal(merged.custom_flag, 'keep-me');
    assert.deepEqual(merged.site_target, {
        project_id: 'project-1', site_id: 'site-1', kind: 'vault', destination_path: 'travel/jeju'
    });

    const cleared = mergeTopicSheetOptions(merged, { siteTarget: null });
    assert.equal(cleared.site_target, undefined);
});

test('shopping sheet state also applies options override for visible publish fields', () => {
    const resolved = resolveShoppingSheetState({
        instruction: '컬럼 지시',
        category: 'N:컬럼네이버, W:컬럼워드',
        postStatus: 'draft',
        scheduleDate: '2026-03-30 09:00:00',
        options: JSON.stringify({
            instruction: '옵션 지시',
            category: 'N:옵션네이버, W:옵션워드',
            naver_category: '옵션네이버',
            wordpress_category: '옵션워드',
            post_status: 'publish',
            schedule_date: '2026-04-02 07:00:00',
            platforms: ['wordpress'],
            writing_strategy: 'discovery',
            content_focus: 'comparison'
        })
    });

    assert.equal(resolved.instruction, '옵션 지시');
    assert.equal(resolved.category, 'N:옵션네이버, W:옵션워드');
    assert.equal(resolved.postStatus, 'publish');
    assert.equal(resolved.scheduleDate, '2026-04-02 07:00:00');
    assert.deepEqual(resolved.targets, ['wordpress']);
    assert.equal(resolved.writingStrategy, 'discovery');
    assert.equal(resolved.contentFocus, 'comparison');
});

test('shopping option merge keeps options column in sync with inline publish edits', () => {
    const merged = mergeShoppingSheetOptions({
        custom_flag: 'keep-me',
        post_status: 'publish'
    }, {
        instruction: '초보자 관점으로 작성',
        category: 'N:쇼핑네이버, W:쇼핑워드',
        postStatus: 'draft',
        scheduleDate: '2026-03-31 11:00:00',
        targets: ['naver', 'wordpress', 'naver'],
        writingStrategy: 'search',
        contentFocus: 'usage'
    });

    assert.equal(merged.custom_flag, 'keep-me');
    assert.equal(merged.instruction, '초보자 관점으로 작성');
    assert.equal(merged.category, 'N:쇼핑네이버, W:쇼핑워드');
    assert.equal(merged.naver_category, '쇼핑네이버');
    assert.equal(merged.wordpress_category, '쇼핑워드');
    assert.equal(merged.post_status, 'draft');
    assert.equal(merged.schedule_date, '2026-03-31 11:00:00');
    assert.deepEqual(merged.platforms, ['naver', 'wordpress']);
    assert.equal(merged.writing_strategy, 'search');
    assert.equal(merged.content_focus, 'usage');
});

test('shopping connection choices survive option edits and can be cleared', () => {
    const options = mergeShoppingSheetOptions({ other: 'keep' }, {
        naverConnectionId: 'naver-two', wordpressConnectionId: 'wordpress-two'
    });
    const edited = mergeShoppingSheetOptions(JSON.stringify(options), { instruction: '수정' });
    assert.equal(edited.naver_connection_id, 'naver-two');
    assert.equal(edited.wordpress_connection_id, 'wordpress-two');
    assert.equal(edited.other, 'keep');
    assert.equal(mergeShoppingSheetOptions(edited, { naverConnectionId: '' }).naver_connection_id, undefined);
});
