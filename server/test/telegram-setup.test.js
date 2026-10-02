'use strict';
const assert = require('node:assert/strict');
const {configure} = require('../deploy/configure-telegram');
(async () => {
    const calls = [];
    let commands = [];
    let webhook = '';
    const request = async (url, options) => {
        const method = url.split('/').at(-1), body = JSON.parse(options.body);
        calls.push(method);
        let result = true;
        if (method === 'getMe') result = {username: 'rhythemmusicbot'};
        if (method === 'getWebhookInfo') result = {url: webhook, pending_update_count: 0};
        if (method === 'setMyCommands') commands = body.commands;
        if (method === 'getMyCommands') result = commands;
        return {ok: true, json: async () => ({ok: true, result})};
    };
    const result = await configure('fixture-token', request);
    assert.equal(result.commandsVerified, 6);
    assert.ok(!JSON.stringify(result).includes('fixture-token'));
    assert.ok(!calls.includes('getUpdates'), 'setup must never compete with a running poller');
    calls.length = 0; webhook = 'https://existing-service.example/webhook';
    await assert.rejects(configure('fixture-token', request), /existing webhook/);
    assert.deepEqual(calls, ['getMe', 'getWebhookInfo'], 'an existing integration cannot be overwritten');
    console.log('PASS: Telegram setup verifies identity/commands, preserves webhooks and avoids competing polling');
})().catch(() => { console.error('Telegram setup test failed'); process.exitCode = 1; });
