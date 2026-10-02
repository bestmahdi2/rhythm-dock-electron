'use strict';
// Use node --env-file=/opt/prod/rythm_dock/.env deploy/configure-telegram.js.
// Never put tokens in arguments or output, and never poll alongside the service.
const {TelegramIntake} = require('../src/telegram');
async function configure(token, request = fetch) {
    if (!token) throw new Error('TELEGRAM_BOT_TOKEN is missing');
    const bot = new TelegramIntake({token, registry: {}, request});
    const identity = await bot.call('getMe', {});
    if (identity.username !== 'rhythemmusicbot') throw new Error('Unexpected bot identity');
    const webhook = await bot.call('getWebhookInfo', {});
    if (webhook.url) throw new Error('An existing webhook must be reviewed before enabling polling');
    const commands = [
        {command: 'start', description: 'How to connect your chat and send songs'},
        {command: 'help', description: 'Room pairing and queue instructions'},
        {command: 'pair', description: 'Connect this chat: /pair CODE'},
        {command: 'unpair', description: 'Disconnect this chat from its room'},
        {command: 'next', description: 'Send a link or audio caption to play after the current song'},
        {command: 'first', description: 'Send a link or audio caption to add at the top of the queue'},
    ];
    await bot.call('setMyCommands', {commands, scope: {type: 'all_private_chats'}});
    await bot.call('setMyDescription', {description: 'Listen together with Rhythm Dock. Start a room in the desktop app, choose Pair Telegram chat, then send /pair CODE here. Send audio up to 20 MB or a direct HTTPS audio/playlist link. The desktop host must stay online.'});
    await bot.call('setMyShortDescription', {short_description: 'Send songs to your shared Rhythm Dock queue. Pair your private chat with a room first.'});
    const actual = await bot.call('getMyCommands', {scope: {type: 'all_private_chats'}});
    if (JSON.stringify(actual) !== JSON.stringify(commands)) throw new Error('Bot command verification failed');
    return {username: identity.username, webhookConfigured: false, commandsVerified: actual.length,
        pendingUpdates: webhook.pending_update_count};
}
if (require.main === module) configure(process.env.TELEGRAM_BOT_TOKEN)
    .then(result => console.log(JSON.stringify(result)))
    .catch(() => { console.error('Telegram setup failed. Check identity, token, connectivity and webhook status.'); process.exitCode = 1; });
module.exports = {configure};
