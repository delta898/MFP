'use strict';

function createWordPressPublisherAdapter(options = {}) {
    if (typeof options.executeOperation !== 'function') {
        throw new TypeError('WordPress Publisher adapter requires executeOperation().');
    }
    const executeOperation = options.executeOperation;
    return Object.freeze({
        inspectConnection(input = {}, executionContext = {}) {
            return executeOperation('wordpress-publisher', 'connection.inspect', input, executionContext);
        },
        uploadMedia(asset, executionContext = {}) {
            return executeOperation('wordpress-publisher', 'media.upload', {
                ...(executionContext.wordpressConnectionId ? { connectionId: executionContext.wordpressConnectionId } : {}),
                bytesBase64: asset.bytes.toString('base64'),
                filename: asset.filename,
                mimeType: asset.mimeType,
                altText: asset.altText || ''
            }, executionContext);
        },
        listCategories(search = '', executionContext = {}) {
            return executeOperation('wordpress-publisher', 'categories.list', {
                ...(executionContext.wordpressConnectionId ? { connectionId: executionContext.wordpressConnectionId } : {}),
                search: typeof search === 'string' ? search.trim() : ''
            }, executionContext);
        },
        createPost(request, executionContext = {}) {
            return executeOperation('wordpress-publisher', 'posts.create', {
                ...(executionContext.wordpressConnectionId ? { connectionId: executionContext.wordpressConnectionId } : {}),
                ...request
            }, executionContext);
        }
    });
}

module.exports = { createWordPressPublisherAdapter };
