'use strict';

const { EventEmitter } = require('node:events');
const { Bot } = require('node-telegram-bot-api');
const { Agent } = require('undici');
const { shouldRetryTelegramWithIpv4 } = require('./network-policy');

let ipv4Dispatcher;
async function telegramFetch(url, options) {
    try {
        return await fetch(url, options);
    } catch (error) {
        if (options?.signal?.aborted || !shouldRetryTelegramWithIpv4(error)) throw error;
        ipv4Dispatcher ||= new Agent({ connect: { family: 4 } });
        return fetch(url, { ...options, dispatcher: ipv4Dispatcher });
    }
}

// Translate the Telegram SDK's context and parameter objects at the channel boundary.
class TelegramClient extends EventEmitter {
    constructor(token, options = {}, deps = {}) {
        super();
        this.sdk = new (deps.Bot || Bot)(token, { fetch: telegramFetch, ...deps.transport });
        this.pollOptions = {
            timeout: options.polling?.params?.timeout || 10,
            retryDelayMs: options.polling?.interval || 1000,
            onError: error => this.emit('polling_error', error, { recoverable: true })
        };
        for (const [type, field] of [['message', 'message'], ['channel_post', 'channelPost'], ['callback_query', 'callbackQuery']]) {
            this.sdk.on(type, context => { this.emit(type, context[field]); });
        }
        const getUpdates = this.sdk.api.getUpdates.bind(this.sdk.api);
        this.sdk.api.getUpdates = async (...args) => {
            const result = await getUpdates(...args);
            this.emit('polling_success');
            return result;
        };
        this.polling = null;
    }

    setPollingDelay(ms) { this.pollOptions.retryDelayMs = ms; }

    async startPolling() {
        if (this.polling) return;
        await this.sdk.init();
        if (this.polling) return;
        this.polling = this.sdk.startPolling(undefined, this.pollOptions)
            .catch(error => { this.emit('polling_error', error, { recoverable: false }); })
            .finally(() => { this.polling = null; });
    }

    async stopPolling() {
        this.sdk.stop();
        await this.polling;
        await this.sdk.close();
    }

    sendMessage(chatId, text, options = {}) {
        return this.sdk.api.sendMessage({ ...options, chat_id: chatId, text });
    }

    deleteMessage(chatId, messageId) {
        return this.sdk.api.deleteMessage({ chat_id: chatId, message_id: messageId });
    }

    answerCallbackQuery(id, options = {}) {
        return this.sdk.api.answerCallbackQuery({ ...options, callback_query_id: id });
    }

    editMessageText(text, options = {}) {
        return this.sdk.api.editMessageText({ ...options, text });
    }

    editMessageReplyMarkup(markup, options = {}) {
        return this.sdk.api.editMessageReplyMarkup({ ...options, reply_markup: markup });
    }
}

module.exports = { TelegramClient };
