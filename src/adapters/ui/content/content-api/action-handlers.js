const {
    buildPublishQuotaPreflight,
    createPublishOperationId,
    hasSuccessfulPlatformResult,
    settlePublishQuota
} = require('../../../../services/licensing/publish-quota');
const { parseImageCount } = require('../../../../applications/blog/writing/blog-image-plan');
const { parseBlogImageMode, generatesBlogImages } = require('../../../../applications/blog/writing/blog-image-mode');
const { normalizePublishTargets } = require('../../../../services/content-delivery/single-publish-target');
const { getScheduleDateIssue } = require('../../../../applications/blog/queue-management/topic-capture');
const { diagnoseQueueReadiness } = require('../../../../applications/blog/queue-management/queue-readiness');
const {
    LIVE_PUBLISH_BLOCKED_CODE,
    LIVE_PUBLISH_BLOCKED_MESSAGE,
    MANUAL_PUBLISH_BLOCKED_CODE,
    MANUAL_PUBLISH_BLOCKED_MESSAGE,
    isLivePublishAllowed,
    isManualPublishAllowed,
    isContinuousAutomationAllowed
} = require('../../../../services/runtime-environment/effects');

const { validateConnectionId } = require('../../../../services/publishing-connections/connection-catalog');

function createContentActionHandlers(deps = {}) {
    const {
        path,
        CONFIG,
        GoogleSheets,
        blogPostingApplication,
        shoppingGenerationApplication,
        blogPublishingApplication,
        License,
        ShoppingManager,
        ensureSheetsReadyForUi,
        parseIntSafe,
        normalizeBool,
        checkAuthSessionValid,
        toFeatureMap,
        getFeatureBool,
        isCommandEnabled,
        getBlogAutoSettingsSnapshot,
        processMultiPlatformPublish,
        presentBlogImageGenerationProgress,
        clearAllBlogRuntimeLogs,
        setBlogRuntimeLog,
        clearAllShoppingRuntimeLogs,
        setShoppingRuntimeLog,
        recordActivityLifecycle = async () => null
    } = deps;

    async function publishNaver(directory, request = {}) {
        if (typeof blogPublishingApplication?.publishNaver !== 'function') {
            throw new TypeError('Blog Publishing Application does not provide Naver publishing.');
        }
        return blogPublishingApplication.publishNaver(directory, request);
    }

    async function publishWordPressManuscript(directory, request = {}) {
        if (typeof blogPublishingApplication?.publishWordPressManuscript !== 'function') {
            throw new TypeError('Blog Publishing Application does not provide WordPress manuscript publishing.');
        }
        return blogPublishingApplication.publishWordPressManuscript(directory, request);
    }

    async function recordShoppingSelection({ operationId, subject, source, rowIndex, targets }) {
        return recordActivityLifecycle({
            domain: 'shopping',
            stage: 'selected',
            subject,
            source,
            entity_ref: `shopping-row-${rowIndex}`,
            evidence_id: `${operationId}:shopping:selected`,
            metadata: {
                row_index: rowIndex,
                targets: Array.isArray(targets) ? targets.slice() : []
            }
        });
    }

    async function recordShoppingTerminalResults({ operationId, subject, source, rowIndex, postStatus, results }) {
        const normalizedStatus = String(postStatus || '').trim().toLowerCase();
        const stage = normalizedStatus === 'draft'
            ? 'drafted'
            : normalizedStatus === 'publish'
                ? 'published'
                : '';
        if (!stage) return [];

        const recorded = [];
        for (const [platform, result] of Object.entries(results || {})) {
            if (result?.success !== true) continue;
            recorded.push(await recordActivityLifecycle({
                domain: 'shopping',
                stage,
                subject,
                source,
                entity_ref: `shopping-row-${rowIndex}`,
                platform,
                result_ref: result.postUrl || '',
                evidence_id: `${operationId}:shopping:${platform}:${stage}`,
                metadata: {
                    row_index: rowIndex,
                    post_status: normalizedStatus,
                    reused: result.reused === true
                }
            }));
        }
        return recorded;
    }

    function parseUniqueRowIndices(rawValue) {
        const rowValues = Array.isArray(rawValue) ? rawValue : [];
        return Array.from(new Set(
            rowValues
                .map((value) => parseIntSafe(value, null, 0))
                .filter((value) => value !== null)
        ));
    }

    function getCompletionStatusLabel(postStatus) {
        const normalized = String(postStatus || '').trim().toLowerCase();
        if (normalized === 'draft') return '임시 저장 완료';
        if (normalized === 'schedule') return '예약 포스팅 등록 완료';
        return '발행 완료';
    }

    async function deleteSheetRows(rowIndices, sheetName) {
        const sortedIndices = [...rowIndices].sort((a, b) => b - a);
        const spreadsheetId = CONFIG.GOOGLE_SHEET_ID;
        const sheetId = await GoogleSheets.getSheetIdByName(spreadsheetId, sheetName);

        if (sheetId === null) {
            return { success: false, code: 'SHEET_NOT_FOUND', message: `대상 시트(${sheetName})를 찾지 못했습니다.` };
        }

        const requests = sortedIndices.map((index) => ({
            deleteDimension: {
                range: {
                    sheetId,
                    dimension: 'ROWS',
                    startIndex: index + 1,
                    endIndex: index + 2
                }
            }
        }));

        const updateUrl = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`;
        const response = await GoogleSheets.googleSheetPost(updateUrl, { requests });
        if (!response.spreadsheetId) {
            throw new Error('시트 삭제 응답이 유효하지 않습니다.');
        }

        return {
            success: true,
            data: {
                deletedCount: rowIndices.length
            }
        };
    }

    async function executeBlogRowAction(requestBody, options = {}) {
        const action = String(requestBody?.action || '').trim().toLowerCase();
        const rowIndex = parseIntSafe(requestBody?.rowIndex, null, 0);
        const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;
        const emitProgress = (message) => {
            if (!onProgress) return;
            try {
                onProgress(String(message || ''));
            } catch (_error) { }
        };

        if (!['gen', 'batch'].includes(action)) {
            return { success: false, code: 'INVALID_ACTION', message: '지원하지 않는 action입니다. (gen|batch)' };
        }
        const manualTrigger = options.manualTrigger === true;
        const continuousAutomation = options.continuousAutomation === true;
        if (action === 'batch' && !continuousAutomation) {
            const allowed = manualTrigger ? isManualPublishAllowed(CONFIG) : isLivePublishAllowed(CONFIG);
            if (!allowed) {
                return {
                    success: false,
                    code: manualTrigger ? MANUAL_PUBLISH_BLOCKED_CODE : LIVE_PUBLISH_BLOCKED_CODE,
                    message: manualTrigger ? MANUAL_PUBLISH_BLOCKED_MESSAGE : LIVE_PUBLISH_BLOCKED_MESSAGE
                };
            }
        }
        if (rowIndex === null) {
            return { success: false, code: 'INVALID_ROW_INDEX', message: 'rowIndex는 0 이상의 정수여야 합니다.' };
        }

        const topics = await GoogleSheets.readGoogleSheetTopicsAll({ limit: 100000, offset: 0 });
        const topicData = (topics.items || []).find((item) => item.rowIndex === rowIndex);
        if (!topicData) {
            return { success: false, code: 'TOPIC_NOT_FOUND', message: `대상 rowIndex(${rowIndex})를 찾지 못했습니다.` };
        }
        if (requestBody?.requireReadyStatus === true && String(topicData.status || '').trim() !== '발행 준비 완료') {
            return {
                success: false,
                code: 'TOPIC_NOT_READY',
                message: '이 글감은 더 이상 발행 준비 상태가 아닙니다.'
            };
        }

        const rowOptions = topicData.options || {};
        const requiresQueueReadiness = action === 'batch'
            && (requestBody?.requireReadyStatus === true || continuousAutomation);
        const queueReadiness = requiresQueueReadiness
            ? diagnoseQueueReadiness(topicData)
            : null;
        if (queueReadiness && !queueReadiness.ready) {
            return {
                success: false,
                code: queueReadiness.issues[0]?.code || 'QUEUE_ITEM_NOT_READY',
                message: queueReadiness.issues.map((issue) => issue.message).join(' '),
                issues: queueReadiness.issues
            };
        }
        const postStatus = String(topicData.postStatus || rowOptions.post_status || 'publish').trim().toLowerCase();
        const publishAllowed = continuousAutomation
            ? isContinuousAutomationAllowed(CONFIG, { postStatus })
            : true;
        if (action === 'batch' && !publishAllowed) {
            return {
                success: false,
                code: manualTrigger ? MANUAL_PUBLISH_BLOCKED_CODE : LIVE_PUBLISH_BLOCKED_CODE,
                message: manualTrigger ? MANUAL_PUBLISH_BLOCKED_MESSAGE : LIVE_PUBLISH_BLOCKED_MESSAGE
            };
        }

        const precheck = await License.checkLicenseStatus();
        if (!precheck.success) {
            return { success: false, code: 'LICENSE_STATUS_FAILED', message: precheck.message };
        }
        const features = toFeatureMap(precheck.features);
        const enableRelatedPostsAutoLink = getFeatureBool(features, 'enable_related_posts_auto_link', false);

        const getVal = (key, fallback) => {
            if (rowOptions[key] !== undefined && rowOptions[key] !== null && rowOptions[key] !== '') return rowOptions[key];
            return fallback;
        };

        const effectiveTargets = queueReadiness
            ? queueReadiness.plan.targets
            : normalizePublishTargets(getVal('platforms', Array.isArray(requestBody?.targets) ? requestBody.targets : ['naver']));
        if (effectiveTargets.length !== 1) {
            return {
                success: false,
                code: 'MULTIPLE_PUBLISH_TARGETS',
                message: '이 글감에는 여러 발행 대상이 저장되어 있습니다. 글감을 편집해 하나만 선택해 주세요.'
            };
        }
        const effectiveTitle = getVal('title', '');
        const effectiveSubject = getVal('subject', topicData.subject);
        const effectiveKeywords = getVal('keywords', topicData.keywords || []);
        const effectiveInstruction = getVal('instruction', topicData.content_guide?.additional_instructions || '');
        const effectiveRefUrls = getVal('reference_urls', topicData.content_guide?.reference_urls || []);
        const effectiveCategory = getVal('category', topicData.category || '');
        const requestedPostStatus = String(requestBody?.postStatus || '').trim().toLowerCase();
        const effectivePostStatus = queueReadiness
            ? queueReadiness.plan.postStatus
            : requestedPostStatus || getVal('post_status', topicData.postStatus || 'publish');
        const effectiveScheduleDate = getVal('schedule_date', topicData.scheduleDate || '');
        const effectiveWritingStrategy = getVal('writing_strategy', topicData.writing_strategy || '');
        const effectiveImageMode = parseBlogImageMode(topicData.image_mode || topicData.image_options?.mode, {
            legacyGenerate: topicData.image_gen === true,
            fallback: 'prompt_only'
        });
        const effectiveImgCountRaw = getVal('image_count', topicData.image_count);
        let effectiveImgCount;
        try {
            effectiveImgCount = parseImageCount(effectiveImgCountRaw) ?? undefined;
        } catch (error) {
            return { success: false, code: error.code || 'INVALID_BLOG_IMAGE_COUNT', message: error.message };
        }
        const effectiveExtRef = topicData.external_reference === true;
        const effectiveImgGen = generatesBlogImages(effectiveImageMode);

        const autoSettingsSnapshot = getBlogAutoSettingsSnapshot();
        const resolvedHeadless = typeof requestBody?.headless === 'boolean'
            ? requestBody.headless
            : autoSettingsSnapshot.BLOG_AUTO_HEADLESS;

        let naverCat = getVal('naver_category', '');
        let wpCat = getVal('wordpress_category', '');

        if (!naverCat || !wpCat) {
            if (effectiveCategory.includes('N:') || effectiveCategory.includes('W:')) {
                const nMatch = effectiveCategory.match(/N:([^,]*)/);
                const wMatch = effectiveCategory.match(/W:([^,]*)/);
                if (!naverCat) naverCat = nMatch ? nMatch[1].trim() : '';
                if (!wpCat) wpCat = wMatch ? wMatch[1].trim() : '';
            }
            if (!naverCat) naverCat = effectiveCategory;
            if (!wpCat) wpCat = effectiveCategory;
        }

        const publishParams = {
            context: {
                title: effectiveTitle,
                subject: effectiveSubject,
                keywords: effectiveKeywords,
                instruction: effectiveInstruction,
                referenceUrls: effectiveRefUrls,
                useExternalRef: effectiveExtRef,
                imageOptions: {
                    mode: effectiveImageMode,
                    generate: effectiveImgGen,
                    count: effectiveImgCount
                },
                category: effectiveCategory,
                naverCategory: naverCat,
                wordpressCategory: wpCat,
                postStatus: effectivePostStatus,
                scheduleDate: effectiveScheduleDate,
                writingStrategy: effectiveWritingStrategy
            },
            targets: effectiveTargets,
            headless: resolvedHeadless,
            features,
            enableRelatedPostsAutoLink
        };

        try {
            if (action === 'gen') {
                emitProgress('원고 작성 중...');
                const targetPlatform = Array.isArray(effectiveTargets) && effectiveTargets.length > 0 ? effectiveTargets[0] : 'naver';
                const topic = {
                    ...publishParams.context,
                    use_external_ref: publishParams.context.useExternalRef,
                    content_guide: {
                        additional_instructions: publishParams.context.instruction || '',
                        reference_urls: publishParams.context.referenceUrls || []
                    },
                    image_options: {
                        mode: effectiveImageMode,
                        generate: effectiveImgGen,
                        count: publishParams.context.imageOptions?.count
                    }
                };
                const result = await blogPostingApplication.preparePost(topic, {
                    workspaceDir: null,
                    enableRelatedPostsAutoLink,
                    platform: targetPlatform,
                    imageGenerationEnabled: effectiveImgGen,
                    onImageProgress(progress) {
                        const message = presentBlogImageGenerationProgress(progress, targetPlatform);
                        if (message) emitProgress(message);
                    },
                    onStage(stage) {
                        if (stage === 'images') emitProgress('이미지 준비 중...');
                    }
                });

                emitProgress('시트 상태 반영 중...');
                await GoogleSheets.updateGoogleSheetStatus(rowIndex, '발행 준비 완료', `생성 완료 (${targetPlatform}): ${path.basename(result.targetDir)}`);
                return {
                    success: true,
                    data: {
                        action,
                        rowIndex,
                        rowNumber: rowIndex + 2,
                        status: '발행 준비 완료',
                        targetDir: result.targetDir
                    }
                };
            }

            if (!isCommandEnabled(features, 'batch')) {
                await GoogleSheets.updateGoogleSheetStatus(rowIndex, '발행 준비 완료', '플랜 정책으로 발행 불가(cmd_batch=false)');
                return { success: false, code: 'FEATURE_DISABLED', message: '현재 플랜에서 batch 기능이 비활성화되어 있습니다. (cmd_batch=false)' };
            }

            if (requiresQueueReadiness) {
                const finalReadiness = diagnoseQueueReadiness(topicData);
                if (!finalReadiness.ready) {
                    return {
                        success: false,
                        code: finalReadiness.issues[0]?.code || 'QUEUE_ITEM_NOT_READY',
                        message: finalReadiness.issues.map((issue) => issue.message).join(' '),
                        issues: finalReadiness.issues
                    };
                }
            }

            emitProgress('사전 검증 중...');
            await GoogleSheets.updateGoogleSheetStatus(rowIndex, '발행 중', '프로세스 시작');

            const requiresNaverSession = Array.isArray(effectiveTargets) && effectiveTargets.includes('naver');
            if (requiresNaverSession) {
                const session = await checkAuthSessionValid();
                if (!session.ok) {
                    await GoogleSheets.updateGoogleSheetStatus(rowIndex, '발행 준비 완료', '네이버 세션 만료');
                    return {
                        success: false,
                        code: 'NAVER_SESSION_INVALID',
                        message: '네이버 로그인 후 다시 시도해 주세요.'
                    };
                }
            }

            emitProgress('발행 처리 시작...');
            const publishRes = await processMultiPlatformPublish(publishParams, {
                onProgress: emitProgress,
                beforePlatformPost: effectivePostStatus === 'schedule'
                    ? async ({ target } = {}) => {
                        const issue = getScheduleDateIssue(effectiveScheduleDate);
                        if (!issue) return { success: true };
                        emitProgress(`예약 시각이 지나 ${target && target !== 'preflight' ? `${target} ` : ''}포스팅을 건너뜁니다.`);
                        return { success: false, code: issue.code, message: '예약 시각이 지나 포스팅하지 않았습니다. 예약 설정을 수정해 주세요.' };
                    }
                    : undefined,
                isLast: options.isLast === true,
                source: options.isAutoCycle === true ? 'auto-publish' : 'sheet-publish',
                stableKey: `topics-row-${rowIndex}`,
                operationId: options.operationId
            });

            if (!publishRes.success) {
                await GoogleSheets.updateGoogleSheetStatus(rowIndex, '발행 준비 완료', publishRes.message || '발행 실패');
                return { success: false, code: publishRes.code || 'PUBLISH_FAILED', message: publishRes.message };
            }

            const naverPubSuccess = publishRes.results.naver.success;
            const wpPubSuccess = publishRes.results.wordpress.success;
            const naverDir = publishRes.results.naver.targetDir;
            const wpDir = publishRes.results.wordpress.targetDir;

            emitProgress('시트 상태 반영 중...');
            const logArr = [];
            if (naverPubSuccess) {
                const nUrl = publishRes.results.naver.postUrl;
                logArr.push(nUrl ? `네이버 완료(${nUrl})` : '네이버 완료');
            }
            if (wpPubSuccess) {
                logArr.push('워드프레스 완료');
            }

            const finalStatus = (naverPubSuccess || wpPubSuccess) ? getCompletionStatusLabel(effectivePostStatus) : '실패';
            const finalLog = logArr.length > 0 ? logArr.join('/') : (publishRes.message || '실패');
            await GoogleSheets.updateGoogleSheetStatus(rowIndex, finalStatus, finalLog);

            emitProgress('완료');
            return {
                success: true,
                data: {
                    action,
                    rowIndex,
                    rowNumber: rowIndex + 2,
                    status: finalStatus,
                    postStatus: effectivePostStatus,
                    targetDir: naverDir || wpDir,
                    title: publishRes.results.finalSubject || topicData.subject,
                    results: publishRes.results
                }
            };
        } catch (error) {
            await GoogleSheets.updateGoogleSheetStatus(rowIndex, '실패', error.message);
            return { success: false, code: 'BLOG_ACTION_FAILED', message: error.message };
        }
    }

    async function executeBlogTopicsDelete(requestBody) {
        const rowIndices = parseUniqueRowIndices(requestBody?.rowIndices);
        if (rowIndices.length === 0) {
            return { success: false, code: 'INVALID_ROW_INDICES', message: '삭제할 rowIndices 배열이 필요합니다.' };
        }

        try {
            await ensureSheetsReadyForUi();
            const result = await deleteSheetRows(rowIndices, CONFIG.GOOGLE_TOPICS_SHEET || 'topics');
            if (!result.success) return result;
            return {
                success: true,
                data: {
                    deletedCount: rowIndices.length,
                    message: `${rowIndices.length}개의 글감이 삭제되었습니다.`
                }
            };
        } catch (error) {
            return { success: false, code: 'TOPICS_DELETE_FAILED', message: `삭제 실패: ${error.message}` };
        }
    }

    async function executeShoppingTopicsDelete(requestBody) {
        const rowIndices = parseUniqueRowIndices(requestBody?.rowIndices);
        if (rowIndices.length === 0) {
            return { success: false, code: 'INVALID_ROW_INDICES', message: '삭제할 rowIndices 배열이 필요합니다.' };
        }

        try {
            await ensureSheetsReadyForUi();
            const result = await deleteSheetRows(rowIndices, CONFIG.GOOGLE_SHOPPING_SHEET || 'shopping');
            if (!result.success) return result;
            GoogleSheets.clearSheetCache?.('shopping');
            return {
                success: true,
                data: {
                    deletedCount: rowIndices.length,
                    message: `${rowIndices.length}개의 쇼핑 상품이 삭제되었습니다.`
                }
            };
        } catch (error) {
            return { success: false, code: 'SHOPPING_DELETE_FAILED', message: `삭제 실패: ${error.message}` };
        }
    }

    async function executeBlogBatchRowsAction(requestBody) {
        try {
            await ensureSheetsReadyForUi();
        } catch (error) {
            return { success: false, code: 'SHEETS_NOT_READY', message: `필수 시트 준비 실패: ${error.message}` };
        }

        const rowIndices = parseUniqueRowIndices(requestBody?.rowIndices);
        if (rowIndices.length === 0) {
            return { success: false, code: 'INVALID_ROW_INDICES', message: 'rowIndices는 0 이상의 정수 배열이어야 합니다.' };
        }

        clearAllBlogRuntimeLogs();
        rowIndices.forEach((rowIndex) => {
            setBlogRuntimeLog(rowIndex, '요청 접수');
        });

        const precheck = await License.checkLicenseStatus();
        if (!precheck.success) {
            rowIndices.forEach((rowIndex) => {
                setBlogRuntimeLog(rowIndex, `중단: ${precheck.message || '라이선스 확인 실패'}`);
            });
            return { success: false, code: 'LICENSE_STATUS_FAILED', message: precheck.message };
        }

        const features = toFeatureMap(precheck.features);
        if (!isCommandEnabled(features, 'batch')) {
            rowIndices.forEach((rowIndex) => {
                setBlogRuntimeLog(rowIndex, '중단: 현재 플랜에서 batch 사용 불가');
            });
            return { success: false, code: 'FEATURE_DISABLED', message: '현재 플랜에서 batch 기능이 비활성화되어 있습니다. (cmd_batch=false)' };
        }

        const initialSession = await checkAuthSessionValid();
        if (!initialSession.ok) {
            rowIndices.forEach((rowIndex) => {
                setBlogRuntimeLog(rowIndex, '중단: 네이버 로그인 세션이 유효하지 않습니다.');
            });
            return {
                success: false,
                code: 'NAVER_SESSION_INVALID',
                message: '네이버 로그인 세션이 유효하지 않습니다. 먼저 login을 다시 실행해 주세요.'
            };
        }

        const quotaPreflight = buildPublishQuotaPreflight(rowIndices.length, precheck);
        const targetRowIndices = rowIndices.slice(0, quotaPreflight.executable);
        if (targetRowIndices.length === 0) {
            rowIndices.forEach((rowIndex) => setBlogRuntimeLog(rowIndex, `중단: ${quotaPreflight.message}`));
            return { success: false, code: 'QUOTA_EXHAUSTED', message: quotaPreflight.message, data: { quotaPreflight } };
        }
        const headless = typeof requestBody?.headless === 'boolean' ? requestBody.headless : null;
        const targets = normalizePublishTargets(Array.isArray(requestBody?.targets) ? requestBody.targets : ['naver']);
        const requestedPostStatus = String(requestBody?.postStatus || '').trim().toLowerCase();
        if (requestedPostStatus && !['publish', 'draft', 'schedule'].includes(requestedPostStatus)) {
            return { success: false, code: 'INVALID_POST_STATUS', message: `postStatus 값이 올바르지 않습니다: ${requestedPostStatus}` };
        }

        const results = [];
        let successCount = 0;
        let failCount = 0;
        const batchOperationId = String(requestBody?.operationId || '').trim()
            || createPublishOperationId({ scope: 'blog-batch', postStatus: requestedPostStatus || 'publish' });

        targetRowIndices.forEach((rowIndex, index) => {
            setBlogRuntimeLog(rowIndex, `대기열 등록 (${index + 1}/${targetRowIndices.length})`);
        });
        rowIndices.slice(targetRowIndices.length).forEach((rowIndex) => {
            setBlogRuntimeLog(rowIndex, `건너뜀: ${quotaPreflight.message}`);
        });

        for (let index = 0; index < targetRowIndices.length; index += 1) {
            const rowIndex = targetRowIndices[index];
            setBlogRuntimeLog(rowIndex, `처리 시작 (${index + 1}/${targetRowIndices.length})`);
            const result = await executeBlogRowAction(
                { action: 'batch', rowIndex, headless, targets, postStatus: requestedPostStatus, isLast: index === targetRowIndices.length - 1 },
                {
                    onProgress: (message) => setBlogRuntimeLog(rowIndex, message),
                    isAutoCycle: requestBody?.isAutoCycle === true,
                    operationId: `${batchOperationId}:row-${rowIndex}`
                }
            );

            if (result.success) {
                successCount += 1;
                results.push({ rowIndex, success: true, data: result.data });
                setBlogRuntimeLog(rowIndex, '완료');
                continue;
            }

            failCount += 1;
            setBlogRuntimeLog(rowIndex, `실패: ${result.message || 'unknown error'}`);
            results.push({
                rowIndex,
                success: false,
                code: result.code || 'BLOG_ACTION_FAILED',
                message: result.message || '블로그 발행 처리에 실패했습니다.'
            });

            const shouldStop = ['QUOTA_EXHAUSTED', 'QUOTA_RESERVE_FAILED', 'LICENSE_STATUS_FAILED', 'NAVER_SESSION_INVALID'].includes(result.code);
            if (shouldStop) {
                const remaining = targetRowIndices.slice(index + 1);
                for (const restRowIndex of remaining) {
                    setBlogRuntimeLog(restRowIndex, '중단: 이전 치명 오류로 실행 중단');
                    results.push({
                        rowIndex: restRowIndex,
                        success: false,
                        code: 'SKIPPED_AFTER_FATAL_ERROR',
                        message: '이전 치명 오류로 인해 실행이 중단되었습니다.'
                    });
                }
                break;
            }
        }

        return {
            success: true,
            data: {
                requestedCount: rowIndices.length,
                attemptedCount: targetRowIndices.length,
                quotaPreflight,
                skippedCount: rowIndices.length - targetRowIndices.length,
                successCount,
                failCount,
                results
            }
        };
    }

    async function executeShoppingRowAction(requestBody, options = {}) {
        const rowIndex = parseIntSafe(requestBody?.rowIndex, null, 0);
        const targets = Array.isArray(requestBody?.targets) ? requestBody.targets : ['naver'];
        if (rowIndex === null) {
            return { success: false, code: 'INVALID_ROW_INDEX', message: 'rowIndex는 0 이상의 정수여야 합니다.' };
        }
        if (targets.length !== 1) {
            return { success: false, code: 'MULTIPLE_PUBLISH_TARGETS', message: '하나의 쇼핑 원고에는 발행 대상을 하나만 선택해 주세요.' };
        }

        let features = options.features ? toFeatureMap(options.features) : null;
        if (!features) {
            const precheck = await License.checkLicenseStatus();
            if (!precheck.success) {
                return { success: false, code: 'LICENSE_STATUS_FAILED', message: precheck.message };
            }
            features = toFeatureMap(precheck.features);
        }
        if (!isCommandEnabled(features, 'shopping')) {
            return { success: false, code: 'FEATURE_DISABLED', message: '현재 플랜에서 쇼핑커넥트 실행 기능을 사용할 수 없습니다.' };
        }

        const progress = typeof options.onProgress === 'function' ? options.onProgress : null;
        const report = (message) => {
            if (progress) progress(String(message || '').trim());
        };

        const results = {
            naver: { success: false, message: '', targetDir: null },
            wordpress: { success: false, message: '', targetDir: null }
        };
        const operationId = String(requestBody?.operationId || '').trim() || createPublishOperationId({
            scope: 'shopping-publish',
            postStatus: requestBody?.postStatus || 'publish'
        });
        let quotaReserved = false;

        try {
            const shoppingResult = await GoogleSheets.readGoogleSheetShoppingAll({ limit: 100000, offset: 0 });
            const allItems = Array.isArray(shoppingResult.items) ? shoppingResult.items : [];
            const target = allItems.find((item) => item.rowIndex === rowIndex);
            if (!target) {
                return { success: false, code: 'SHOPPING_ROW_NOT_FOUND', message: `shopping row(${rowIndex + 2})를 찾지 못했습니다.` };
            }
            if (requestBody?.requireReadyStatus === true && String(target.status || '').trim() !== '발행 준비 완료') {
                return { success: false, code: 'SHOPPING_ROW_NOT_READY', message: '이 글감은 더 이상 발행 준비 상태가 아닙니다.' };
            }
            const shortUrl = String(target.shortUrl || '').trim();
            const productName = String(target.product || '').trim();
            const instruction = String(target.instruction || target.options?.instruction || '').trim();
            const writingStrategy = String(target.writingStrategy || target.options?.writing_strategy || '').trim();
            const contentFocus = String(target.contentFocus || target.options?.content_focus || 'auto').trim();
            if (!shortUrl) {
                return { success: false, code: 'INVALID_SHOPPING_URL', message: '쇼핑 URL이 비어 있습니다.' };
            }
            if (instruction.length > 1000) {
                return { success: false, code: 'INVALID_SHOPPING_INSTRUCTION', message: '참고/지시사항은 1,000자 이내로 입력해 주세요.' };
            }
            let naverConnectionId, wordpressConnectionId;
            try {
                naverConnectionId = validateConnectionId(requestBody?.naverConnectionId ?? target.options?.naver_connection_id);
                wordpressConnectionId = validateConnectionId(requestBody?.wordpressConnectionId ?? target.options?.wordpress_connection_id);
            } catch (error) {
                return { success: false, code: error.code, message: error.message };
            }
            if (targets.includes('naver')) {
                const session = await checkAuthSessionValid({ connectionId: naverConnectionId });
                if (!session.ok) {
                    return { success: false, code: 'NAVER_SESSION_INVALID', message: '선택한 네이버 연결의 로그인 세션이 유효하지 않습니다. 다시 로그인해 주세요.' };
                }
            }
            const lifecycleSource = String(options.lifecycleSource || 'shopping-row').trim();
            const postStatus = target.postStatus || 'publish';
            await recordShoppingSelection({
                operationId,
                subject: productName || shortUrl,
                source: lifecycleSource,
                rowIndex,
                targets
            });

            report('상태 업데이트: 발행 중');
            await GoogleSheets.updateGoogleSheetShoppingStatus(rowIndex, '발행 중', false);

            const blogAutoSettings = getBlogAutoSettingsSnapshot();
            const publishHeadless = typeof requestBody?.headless === 'boolean'
                ? requestBody.headless
                : blogAutoSettings.BLOG_AUTO_HEADLESS;
            const scrapingHeadless = true;
            const enableRelatedPostsAutoLink = getFeatureBool(features, 'enable_related_posts_auto_link', false);

            let preScrapedData = null;
            if (targets.length > 0) {
                report('쇼핑 상품 데이터 수집 시작');
                preScrapedData = await ShoppingManager.scrapeShoppingProduct(shortUrl, {
                    headless: scrapingHeadless,
                    productName
                });
            }

            if (targets.includes('naver')) {
                report('네이버 쇼핑 콘텐츠 생성 중');
                const naverBuildResult = await ShoppingManager.buildPostFromShortUrl(shortUrl, {
                    shoppingGenerationApplication,
                    enableRelatedPostsAutoLink,
                    platform: 'naver',
                    headless: publishHeadless,
                    productName,
                    instruction,
                    writingStrategy,
                    contentFocus,
                    preScrapedData
                });
                results.naver.targetDir = naverBuildResult.targetDir;
            }

            if (targets.includes('wordpress')) {
                report('워드프레스 쇼핑 콘텐츠 생성 중');
                const wpBuildResult = await ShoppingManager.buildPostFromShortUrl(shortUrl, {
                    shoppingGenerationApplication,
                    enableRelatedPostsAutoLink,
                    platform: 'wordpress',
                    headless: publishHeadless,
                    productName,
                    instruction,
                    writingStrategy,
                    contentFocus,
                    preScrapedData
                });
                results.wordpress.targetDir = wpBuildResult.targetDir;
            }

            report('라이선스 사용량 예약 중');
            const reservation = await License.reservePublishQuota(operationId, {
                source: 'shopping-publish',
                row_index: rowIndex,
                post_status: target.postStatus || 'publish',
                targets
            });
            if (!reservation.success) {
                await GoogleSheets.updateGoogleSheetShoppingStatus(rowIndex, '발행 준비 완료');
                return { success: false, code: reservation.code || 'QUOTA_RESERVE_FAILED', message: reservation.message };
            }
            quotaReserved = true;
            const previouslySuccessfulTargets = Array.isArray(reservation?.metadata?.successful_targets)
                ? reservation.metadata.successful_targets
                : [];
            previouslySuccessfulTargets.forEach((targetName) => {
                if (!targets.includes(targetName) || !results[targetName]) return;
                results[targetName].success = true;
                results[targetName].message = '이전 시도에서 완료';
                results[targetName].reused = true;
            });
            const executionTargets = targets.filter((targetName) => !previouslySuccessfulTargets.includes(targetName));

            if (executionTargets.includes('naver') && results.naver.targetDir) {
                report('네이버 발행 단계 진행 중');
                const pubRes = await publishNaver(results.naver.targetDir, {
                    naverConnectionId,
                    affiliateUrl: shortUrl,
                    requireAffiliateUrl: true,
                    headless: publishHeadless,
                    postStatus: target.postStatus || 'publish',
                    scheduleDate: target.scheduleDate || '',
                    isLast: requestBody.isLast === true
                }) || { success: false, message: '네이버 포스팅 응답이 비어 있습니다.' };
                results.naver.success = pubRes.success === true;
                results.naver.message = pubRes.message || (pubRes.success ? '네이버 완료' : '네이버 실패');
                results.naver.postUrl = pubRes.postUrl || '';
            }

            if (executionTargets.includes('wordpress') && results.wordpress.targetDir) {
                report('워드프레스 발행 단계 진행 중');
                const pubRes = await publishWordPressManuscript(results.wordpress.targetDir, {
                    wordpressConnectionId,
                    category: target.wordpressCategory || target.category || 'Shopping',
                    postStatus: target.postStatus || 'publish',
                    wpScheduleDate: target.scheduleDate || null,
                    headless: publishHeadless
                });
                results.wordpress.success = pubRes.success;
                results.wordpress.message = pubRes.message || (pubRes.success ? '워드프레스 완료' : '워드프레스 실패');
                results.wordpress.postUrl = pubRes.postUrl || '';
            }

            const quotaSettlement = await settlePublishQuota({
                License,
                operationId,
                results,
                metadata: { successful_targets: Object.keys(results).filter((targetName) => results[targetName]?.success) }
            });
            quotaReserved = false;
            if (!quotaSettlement.success) {
                report(`사용량 동기화 실패: ${quotaSettlement.message}`);
            }
            await recordShoppingTerminalResults({
                operationId,
                subject: productName || shortUrl,
                source: lifecycleSource,
                rowIndex,
                postStatus,
                results
            });

            const anySuccess = hasSuccessfulPlatformResult(results);
            const finalStatus = anySuccess ? getCompletionStatusLabel(postStatus) : '실패';
            const logArr = [];
            if (targets.includes('naver') && results.naver.success) logArr.push('네이버 완료');
            if (targets.includes('wordpress') && results.wordpress.success) logArr.push('워드프레스 완료');
            const finalLog = logArr.length > 0 ? logArr.join('/') : '발행 실패';
            await GoogleSheets.updateGoogleSheetShoppingStatus(rowIndex, finalStatus, false, finalLog);

            return {
                success: anySuccess,
                data: {
                    rowIndex,
                    rowNumber: rowIndex + 2,
                    status: finalStatus,
                    postStatus,
                    shortUrl,
                    targetDir: results.naver.targetDir || results.wordpress.targetDir,
                    results,
                    operationId,
                    quotaSettlement
                }
            };
        } catch (error) {
            if (quotaReserved) {
                await settlePublishQuota({ License, operationId, results, metadata: { error: error.message } });
            }
            await GoogleSheets.updateGoogleSheetShoppingStatus(rowIndex, '실패');
            return { success: false, code: 'SHOPPING_ACTION_FAILED', message: error.message };
        }
    }

    async function executeShoppingBatchRowsAction(requestBody = {}) {
        const manualTrigger = requestBody?.manualTrigger === true;
        const batchAllowed = manualTrigger ? isManualPublishAllowed(CONFIG) : isLivePublishAllowed(CONFIG);
        if (!batchAllowed) {
            return {
                success: false,
                code: manualTrigger ? MANUAL_PUBLISH_BLOCKED_CODE : LIVE_PUBLISH_BLOCKED_CODE,
                message: manualTrigger ? MANUAL_PUBLISH_BLOCKED_MESSAGE : LIVE_PUBLISH_BLOCKED_MESSAGE
            };
        }
        try {
            await ensureSheetsReadyForUi();
        } catch (error) {
            return { success: false, code: 'SHEETS_NOT_READY', message: `필수 시트 준비 실패: ${error.message}` };
        }

        const rowIndices = parseUniqueRowIndices(requestBody?.rowIndices);
        if (rowIndices.length === 0) {
            return { success: false, code: 'INVALID_ROW_INDICES', message: 'rowIndices는 0 이상의 정수 배열이어야 합니다.' };
        }

        clearAllShoppingRuntimeLogs();
        rowIndices.forEach((rowIndex) => {
            setShoppingRuntimeLog(rowIndex, '요청 접수');
        });

        const precheck = await License.checkLicenseStatus();
        if (!precheck.success) {
            rowIndices.forEach((rowIndex) => {
                setShoppingRuntimeLog(rowIndex, `중단: ${precheck.message || '라이선스 확인 실패'}`);
            });
            return { success: false, code: 'LICENSE_STATUS_FAILED', message: precheck.message };
        }

        const features = toFeatureMap(precheck.features);
        if (!isCommandEnabled(features, 'shopping')) {
            rowIndices.forEach((rowIndex) => {
                setShoppingRuntimeLog(rowIndex, '중단: 현재 플랜에서 shopping 사용 불가');
            });
            return { success: false, code: 'FEATURE_DISABLED', message: '현재 플랜에서 shopping 기능이 비활성화되어 있습니다. (cmd_shopping=false)' };
        }
        if (!isCommandEnabled(features, 'batch')) {
            rowIndices.forEach((rowIndex) => {
                setShoppingRuntimeLog(rowIndex, '중단: 현재 플랜에서 batch 사용 불가');
            });
            return { success: false, code: 'FEATURE_DISABLED', message: '현재 플랜에서 일괄·자동 발행 기능을 사용할 수 없습니다.' };
        }

        const targets = Array.isArray(requestBody?.targets) ? requestBody.targets : ['naver'];
        const quotaPreflight = buildPublishQuotaPreflight(rowIndices.length, precheck);
        const targetRowIndices = rowIndices.slice(0, quotaPreflight.executable);
        if (targetRowIndices.length === 0) {
            rowIndices.forEach((rowIndex) => setShoppingRuntimeLog(rowIndex, `중단: ${quotaPreflight.message}`));
            return { success: false, code: 'QUOTA_EXHAUSTED', message: quotaPreflight.message, data: { quotaPreflight } };
        }
        const enableRelatedPostsAutoLink = getFeatureBool(features, 'enable_related_posts_auto_link', false);
        const headless = typeof requestBody?.headless === 'boolean' ? requestBody.headless : null;

        targetRowIndices.forEach((rowIndex, index) => {
            setShoppingRuntimeLog(rowIndex, `대기열 등록 (${index + 1}/${targetRowIndices.length})`);
        });
        rowIndices.slice(targetRowIndices.length).forEach((rowIndex) => {
            setShoppingRuntimeLog(rowIndex, `건너뜀: ${quotaPreflight.message}`);
        });

        const results = [];
        let successCount = 0;
        let failCount = 0;
        const batchOperationId = String(requestBody?.operationId || '').trim()
            || createPublishOperationId({ scope: 'shopping-batch', postStatus: 'publish' });

        for (let index = 0; index < targetRowIndices.length; index += 1) {
            const rowIndex = targetRowIndices[index];
            setShoppingRuntimeLog(rowIndex, `처리 시작 (${index + 1}/${targetRowIndices.length})`);
            const result = await executeShoppingRowAction(
                {
                    rowIndex,
                    targets,
                    naverConnectionId: requestBody?.naverConnectionId,
                    wordpressConnectionId: requestBody?.wordpressConnectionId,
                    headless,
                    requireReadyStatus: requestBody?.requireReadyStatus === true,
                    isLast: index === targetRowIndices.length - 1,
                    operationId: `${batchOperationId}:row-${rowIndex}`
                },
                {
                    features,
                    enableRelatedPostsAutoLink,
                    lifecycleSource: String(requestBody?.source || 'shopping-batch').trim(),
                    onProgress: (message) => setShoppingRuntimeLog(rowIndex, message)
                }
            );

            if (result.success) {
                successCount += 1;
                results.push({ rowIndex, success: true, data: result.data });
                setShoppingRuntimeLog(rowIndex, '완료');
                continue;
            }

            failCount += 1;
            setShoppingRuntimeLog(rowIndex, `실패: ${result.message || 'unknown error'}`);
            results.push({
                rowIndex,
                success: false,
                code: result.code || 'SHOPPING_ACTION_FAILED',
                message: result.message || '쇼핑 발행 처리에 실패했습니다.'
            });

            const shouldStop = ['QUOTA_EXHAUSTED', 'QUOTA_RESERVE_FAILED', 'LICENSE_STATUS_FAILED', 'NAVER_SESSION_INVALID'].includes(result.code);
            if (shouldStop) {
                const remaining = targetRowIndices.slice(index + 1);
                for (const restRowIndex of remaining) {
                    setShoppingRuntimeLog(restRowIndex, '중단: 이전 치명 오류로 실행 중단');
                    results.push({
                        rowIndex: restRowIndex,
                        success: false,
                        code: 'SKIPPED_AFTER_FATAL_ERROR',
                        message: '이전 치명 오류로 인해 실행이 중단되었습니다.'
                    });
                }
                break;
            }
        }

        return {
            success: true,
            data: {
                requestedCount: rowIndices.length,
                attemptedCount: targetRowIndices.length,
                quotaPreflight,
                skippedCount: rowIndices.length - targetRowIndices.length,
                successCount,
                failCount,
                results
            }
        };
    }

    async function executeShoppingRowUpdate(requestBody = {}) {
        const rowIndex = parseIntSafe(requestBody?.rowIndex, null, 0);
        if (rowIndex === null) {
            return { success: false, code: 'INVALID_ROW_INDEX', message: 'rowIndex는 0 이상의 정수여야 합니다.' };
        }

        const product = requestBody?.product !== undefined ? String(requestBody.product || '').trim() : undefined;
        const shortUrl = requestBody?.shortUrl !== undefined ? String(requestBody.shortUrl || '').trim() : undefined;
        const instruction = requestBody?.instruction !== undefined ? String(requestBody.instruction || '').trim() : undefined;
        const status = requestBody?.status !== undefined ? String(requestBody.status || '').trim() : undefined;
        const category = requestBody?.category !== undefined ? String(requestBody.category || '').trim() : undefined;
        const postStatus = requestBody?.postStatus !== undefined ? String(requestBody.postStatus || '').trim() : undefined;
        const scheduleDate = requestBody?.scheduleDate !== undefined ? String(requestBody.scheduleDate || '').trim() : undefined;
        const writingStrategy = requestBody?.writingStrategy !== undefined ? String(requestBody.writingStrategy || '').trim() : undefined;
        const contentFocus = requestBody?.contentFocus !== undefined ? String(requestBody.contentFocus || '').trim() : undefined;
        const targets = requestBody?.targets !== undefined
            ? Array.from(new Set((Array.isArray(requestBody.targets) ? requestBody.targets : String(requestBody.targets || '').split(','))
                .map((target) => String(target || '').trim().toLowerCase())
                .filter((target) => ['naver', 'wordpress'].includes(target))))
            : undefined;

        const allowedStatus = new Set(['준비', '발행 준비 완료', '발행 중', '발행 완료', '임시 저장 완료', '예약 포스팅 등록 완료', '실패']);

        if (shortUrl && !/^https?:\/\//i.test(shortUrl)) {
            return { success: false, code: 'INVALID_SHOPPING_URL', message: 'URL 형식이 올바르지 않습니다. (http/https)' };
        }
        if (instruction !== undefined && instruction.length > 1000) {
            return { success: false, code: 'INVALID_SHOPPING_INSTRUCTION', message: '참고/지시사항은 1,000자 이내로 입력해 주세요.' };
        }
        if (status && !allowedStatus.has(status)) {
            return { success: false, code: 'INVALID_STATUS', message: '상태 값이 올바르지 않습니다.' };
        }
        if (postStatus && !['publish', 'draft', 'private', 'future', 'schedule'].includes(postStatus)) {
            // schedule is often used as a synonym for future in this app
        }

        try {
            await GoogleSheets.updateGoogleSheetShoppingEditableFields(rowIndex, {
                product,
                shortUrl,
                instruction,
                status,
                category,
                postStatus,
                scheduleDate,
                writingStrategy,
                contentFocus,
                targets,
                naverConnectionId: requestBody.naverConnectionId === undefined ? undefined : validateConnectionId(requestBody.naverConnectionId),
                wordpressConnectionId: requestBody.wordpressConnectionId === undefined ? undefined : validateConnectionId(requestBody.wordpressConnectionId)
            });
            return {
                success: true,
                data: {
                    rowIndex,
                    rowNumber: rowIndex + 2,
                    message: '수정 완료'
                }
            };
        } catch (error) {
            return {
                success: false,
                code: 'SHOPPING_ROW_UPDATE_FAILED',
                message: error.message
            };
        }
    }

    async function executeBlogTopicUpdate(requestBody) {
        const rowIndex = parseIntSafe(requestBody?.rowIndex, null, 0);
        if (rowIndex === null) {
            return { success: false, code: 'INVALID_ROW_INDEX', message: 'rowIndex는 0 이상의 정수여야 합니다.' };
        }

        const subject = String(requestBody?.subject || '').trim();
        if (!subject) {
            return { success: false, code: 'INVALID_SUBJECT', message: 'Subject는 비워둘 수 없습니다.' };
        }

        const writingStrategy = String(requestBody?.writingStrategy || '').trim().toLowerCase();
        if (writingStrategy && !['inherit', 'search', 'discovery'].includes(writingStrategy)) {
            return { success: false, code: 'INVALID_WRITING_STRATEGY', message: '글 작성 전략 값이 올바르지 않습니다.' };
        }

        const referenceUrl = String(requestBody?.referenceUrl || '').trim();
        const rawStatus = String(requestBody?.status || '').trim();
        const statusAliases = {
            '블로그 발행 준비 완료': '발행 준비 완료',
            '블로그 발행 완료': '발행 완료',
            '블로그 임시 저장 완료': '임시 저장 완료',
            '블로그 예약 포스팅 등록 완료': '예약 포스팅 등록 완료'
        };
        const status = statusAliases[rawStatus] || rawStatus;
        const allowedStatus = new Set(['대기', '발행 준비 완료', '발행 중', '발행 완료', '임시 저장 완료', '예약 포스팅 등록 완료', '실패']);
        if (referenceUrl) {
            const urls = referenceUrl
                .split(',')
                .map((value) => String(value || '').trim())
                .filter(Boolean);
            const invalid = urls.find((value) => !/^https?:\/\//i.test(value));
            if (invalid) {
                return { success: false, code: 'INVALID_REFERENCE_URL', message: `참고 URL 형식이 올바르지 않습니다: ${invalid}` };
            }
        }
        if (status && !allowedStatus.has(status)) {
            return { success: false, code: 'INVALID_STATUS', message: '상태 값이 올바르지 않습니다.' };
        }

        try {
            const allowedPostStatus = new Set(['publish', 'draft', 'schedule', '']);
            const postStatusRaw = String(requestBody?.postStatus || '').trim();
            if (postStatusRaw && !allowedPostStatus.has(postStatusRaw)) {
                return { success: false, code: 'INVALID_POST_STATUS', message: `post_status 값이 올바르지 않습니다: ${postStatusRaw}` };
            }

            const naverCat = String(requestBody?.naverCategory || '').trim();
            const wpCat = String(requestBody?.wordpressCategory || '').trim();
            const finalCategory = (naverCat || wpCat) ? `N:${naverCat}, W:${wpCat}` : String(requestBody?.category || '').trim();

            const imageMode = parseBlogImageMode(requestBody?.imageMode, {
                legacyGenerate: typeof requestBody?.imageGeneration === 'boolean'
                    ? requestBody.imageGeneration
                    : undefined,
                fallback: 'prompt_only'
            });

            await GoogleSheets.updateGoogleSheetTopicEditableFields(rowIndex, {
                category: finalCategory,
                postStatus: postStatusRaw,
                scheduleDate: String(requestBody?.scheduleDate || '').trim(),
                subject,
                keywords: String(requestBody?.keywords || '').trim(),
                instruction: String(requestBody?.instruction || '').trim(),
                referenceUrl,
                status,
                imageMode,
                imageGeneration: generatesBlogImages(imageMode),
                externalReference: normalizeBool(requestBody?.externalReference, true),
                writingStrategy
            });

            return {
                success: true,
                data: {
                    rowIndex,
                    rowNumber: rowIndex + 2,
                    message: '수정 완료'
                }
            };
        } catch (error) {
            return {
                success: false,
                code: 'TOPIC_UPDATE_FAILED',
                message: error.message
            };
        }
    }

    return {
        executeBlogBatchRowsAction,
        executeBlogRowAction,
        executeBlogTopicUpdate,
        executeBlogTopicsDelete,
        executeShoppingBatchRowsAction,
        executeShoppingRowAction,
        executeShoppingRowUpdate,
        executeShoppingTopicsDelete
    };
}

module.exports = {
    createContentActionHandlers
};
