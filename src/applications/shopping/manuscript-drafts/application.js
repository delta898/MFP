'use strict';

const { requireSinglePublishTarget } = require('../../../services/content-delivery/single-publish-target');

function validateShoppingDraftInput(input = {}) {
    const shortUrl = String(input.shortUrl || '').trim();
    let url;
    try { url = new URL(shortUrl); } catch (_) { }
    if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
        throw new Error('올바른 상품 URL을 입력해 주세요.');
    }
    const targets = requireSinglePublishTarget(input.targets || ['naver']);
    if (targets[0] === 'site-hosting') throw new Error('쇼핑 발행 대상을 확인해 주세요.');
    const instruction = String(input.instruction || '').trim();
    if (instruction.length > 1000) throw new Error('참고/지시사항은 1,000자 이내로 입력해 주세요.');
    return { shortUrl, targets, instruction };
}

function createShoppingManuscriptApplication({ buildPost, readFolder, createDraft, generation, relatedPostsEnabled }) {
    return {
        async generate(input = {}) {
            const { shortUrl, targets, instruction } = validateShoppingDraftInput(input);
            const result = await buildPost(shortUrl, {
                platform: targets[0], productName: String(input.product || '').trim(), instruction,
                writingStrategy: input.writingStrategy, contentFocus: input.contentFocus,
                textModelSelection: input.textModelSelection,
                headless: input.headless !== false, shoppingGenerationApplication: generation,
                enableRelatedPostsAutoLink: Boolean(relatedPostsEnabled)
            });
            const selectedFiles = readFolder(result.targetDir).map((file) => {
                if (targets[0] !== 'wordpress' || file.name !== 'contents.md') return file;
                // The shared manuscript editor represents image blocks as standalone blocks.
                const textContent = String(file.textContent || '').replace(
                    /\[(\[\[IMAGE_\d+\s*\n[\s\S]*?\n\]\])\]\((https?:\/\/[^\s)]+)\)/g,
                    '$1\n\n[상품 보기]($2)'
                );
                return { ...file, textContent };
            });
            return createDraft({ ...input, targets, folderName: result.title || '쇼핑 원고',
                selectedFiles }, { affiliateUrl: shortUrl });
        },
        createManual(input = {}) {
            const { shortUrl, targets } = validateShoppingDraftInput(input);
            const markdownText = String(input.markdownText || '').trim();
            if (!markdownText) throw new Error('원고를 입력해 주세요.');
            return createDraft({
                targets, folderName: '쇼핑 원고',
                selectedFiles: [{ name: 'contents.md', relativePath: 'contents.md', textContent: markdownText }]
            }, { affiliateUrl: shortUrl });
        }
    };
}

module.exports = { validateShoppingDraftInput, createShoppingManuscriptApplication };
