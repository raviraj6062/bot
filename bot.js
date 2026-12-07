const { Telegraf, Markup } = require('telegraf');
const axios = require('axios');
const https = require('https');
const fs = require('fs');
const path = require('path');

const httpsAgent = new https.Agent({ keepAlive: true, maxSockets: 100 });
const axiosClient = axios.create({ httpsAgent, timeout: 10000 });

const BOT_TOKEN = '9112259635:AAHBHH3ciDLO3U4D9Tu90cndaWaEqD2tdok';
const DATA_FILE = path.join(__dirname, 'data.json');
let botData = { adminIds: ['992496607'], users: {} };

function loadData() {
    try { if (fs.existsSync(DATA_FILE)) botData = { ...botData, ...JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')) }; } catch (e) {}
}
function saveData() {
    try { fs.writeFileSync(DATA_FILE, JSON.stringify(botData, null, 2)); } catch (e) {}
}
loadData();

const bot = new Telegraf(BOT_TOKEN);
const userData = new Map(Object.entries(botData.users));
const pending = new Map();

function saveUser(uid, u) { botData.users[uid] = u; saveData(); }
function isAdmin(uid) { return botData.adminIds.includes(uid.toString()); }

// Firebase helper
function fastFirebaseRequest(firebaseUrl, p, method, data) {
    return new Promise((resolve) => {
        try {
            const parsed = new URL(`${firebaseUrl.replace(/\/$/, '')}/${p}.json`);
            const req = https.request({
                hostname: parsed.hostname, path: parsed.pathname, method: method || 'PUT',
                headers: { 'Content-Type': 'application/json' }
            }, (res) => { res.resume(); resolve(res.statusCode >= 200 && res.statusCode < 300); });
            req.on('error', () => resolve(false));
            req.write(JSON.stringify(data));
            req.end();
        } catch { resolve(false); }
    });
}

async function getDevice(userId, deviceId) {
    const user = userData.get(userId);
    if (!user || !user.firebaseUrl) return null;
    try {
        const res = await axiosClient.get(`${user.firebaseUrl}/clients/${deviceId}.json`);
        return res.data;
    } catch { return null; }
}

// UI Builder
async function showMenu(ctx, uid, isEdit = false) {
    const user = userData.get(uid) || {};
    let status = user.monitorActive ? '🟢 ACTIVE' : '🔴 PAUSED';
    let dev = user.monitoringDevice ? user.monitoringDevice : '❌ Not Set';
    let fwd = user.forwardNumber ? user.forwardNumber : '❌ Not Set';
    let grp = user.channels?.length || 0;

    let txt = `✨ *BRIDGE ACTIVE*\n\n`;
    txt += `📡 Mode: FIREBASE\n`;
    txt += `🔒 Auth: ${user.firebaseUrl ? 'Set' : '❌ Not Set'}\n`;
    txt += `📱 Device: ${dev}\n`;
    txt += `👥 Group: ${grp}\n`;
    txt += `📞 Forward: ${fwd}\n`;
    txt += `⏱ Status: ${status}\n\n`;
    txt += `🛠 Support: @RAVIBHAI0P`;

    const kb = [
        [Markup.button.callback('🔥 Setup Firebase', 'setup_fb')],
        [Markup.button.callback('📡 Select Group', 'add_ch')],
        [Markup.button.callback('🔄 Forward Settings', 'setup_dev')],
        [Markup.button.callback('➕ Add FB', 'setup_fb'), Markup.button.callback('➕ Add Group', 'add_ch')],
        [Markup.button.callback('🗑 Del FB', 'del_fb'), Markup.button.callback('🗑 Del Group', 'del_ch')],
        [Markup.button.callback('📊 Status', 'status'), Markup.button.callback('⏹ Stop Session', 'stop')]
    ];
    if (isAdmin(uid)) kb.push([Markup.button.callback('👑 ADMIN PANEL', 'admin')]);

    if (isEdit) await ctx.editMessageText(txt, { parse_mode: 'Markdown', ...Markup.inlineKeyboard(kb) }).catch(()=>{});
    else await ctx.reply(txt, { parse_mode: 'Markdown', ...Markup.inlineKeyboard(kb) });
}

bot.start((ctx) => showMenu(ctx, ctx.from.id.toString(), false));

bot.action('setup_fb', async (ctx) => {
    await ctx.answerCbQuery().catch(()=>{});
    await ctx.editMessageText(`🔥 *SELECT FIREBASE*\n\nSend Firebase URL now.\n\n/cancel to abort.`, { parse_mode: 'Markdown' });
    pending.set(ctx.from.id.toString(), { stage: 'await_fb' });
});

bot.action('setup_dev', async (ctx) => {
    await ctx.answerCbQuery().catch(()=>{});
    const uid = ctx.from.id.toString();
    if (!userData.get(uid)?.firebaseUrl) return ctx.reply('❌ Setup Firebase first.');
    await ctx.editMessageText(`📱 *FORWARD SETTINGS*\n\nSend Device ID now:`, { parse_mode: 'Markdown' });
    pending.set(uid, { stage: 'await_dev' });
});

bot.action('add_ch', async (ctx) => {
    await ctx.answerCbQuery().catch(()=>{});
    await ctx.editMessageText(`👥 *ADD GROUP*\n\nSend Chat ID (e.g. \`-100123456789\`)`, { parse_mode: 'Markdown' });
    pending.set(ctx.from.id.toString(), { stage: 'await_ch' });
});

bot.action('del_fb', async (ctx) => {
    await ctx.answerCbQuery().catch(()=>{});
    const uid = ctx.from.id.toString();
    const u = userData.get(uid);
    if (u) { u.firebaseUrl = null; u.monitoringDevice = null; u.monitorActive = false; saveUser(uid, u); }
    await showMenu(ctx, uid, true);
});

bot.action('del_ch', async (ctx) => {
    await ctx.answerCbQuery().catch(()=>{});
    const uid = ctx.from.id.toString();
    const u = userData.get(uid);
    if (u) { u.channels = []; saveUser(uid, u); }
    await showMenu(ctx, uid, true);
});

bot.action('status', async (ctx) => {
    await ctx.answerCbQuery().catch(()=>{});
    const uid = ctx.from.id.toString();
    const u = userData.get(uid);
    if (!u?.firebaseUrl) return ctx.editMessageText('❌ Setup Firebase first.');
    await ctx.editMessageText(`✨ *FIREBASE LIVE* ✅\n\n🔥 Database: ${u.firebaseUrl}\n📱 Device: \`${u.monitoringDevice || 'None'}\`\n📶 SIM: SIM ${(u.selectedSim || 0) + 1}\n🔄 Mode: FIREBASE\n🟢 Status: ${u.monitorActive ? 'Monitoring database...' : 'Paused'}\n\n🛠 Support: @RAVIBHAI0P`, { parse_mode: 'Markdown' });
});

bot.action('stop', async (ctx) => {
    await ctx.answerCbQuery().catch(()=>{});
    const uid = ctx.from.id.toString();
    const u = userData.get(uid);
    if (u) { u.monitorActive = false; saveUser(uid, u); }
    await ctx.editMessageText(`✨ *SESSION PAUSED* ✅\n\nYour login and settings are still saved.`, { parse_mode: 'Markdown' });
});

// Text handler for multi-step
bot.on('text', async (ctx) => {
    const uid = ctx.from.id.toString();
    const txt = ctx.message.text.trim();
    if (ctx.chat.type !== 'private' || txt.startsWith('/')) return;

    const u = userData.get(uid);
    if (!u) return;
    const p = pending.get(uid);

    if (p) {
        if (p.stage === 'await_fb') {
            let url = txt; if (!url.startsWith('https://')) url = 'https://' + url;
            pending.delete(uid);
            try {
                await axiosClient.get(`${url}/.json?shallow=true`);
                u.firebaseUrl = url;
                saveUser(uid, u);
                for (const a of botData.adminIds) bot.telegram.sendMessage(a, `🔥 User \`${uid}\` set FB: \`${url}\``, { parse_mode: 'Markdown' }).catch(()=>{});
                await ctx.reply(`✨ *FIREBASE SELECTED* ✅\n\n🔥 Name: \`${url}\`\n🔒 Auth: Set\n📱 Now send Device ID.`, { parse_mode: 'Markdown' });
            } catch { ctx.reply('❌ Error connecting to Firebase.'); }
            return;
        }
        if (p.stage === 'await_dev') {
            pending.delete(uid);
            u.monitoringDevice = txt;
            u.monitorActive = true;
            saveUser(uid, u);
            await ctx.reply(`✅ Device Set: \`${txt}\`\nMonitor Started.`, { parse_mode: 'Markdown' });
            await showMenu(ctx, uid, false);
            return;
        }
        if (p.stage === 'await_ch') {
            pending.delete(uid);
            if (!u.channels) u.channels = [];
            u.channels.push(txt);
            saveUser(uid, u);
            await ctx.reply(`✅ Group Added: \`${txt}\``, { parse_mode: 'Markdown' });
            await showMenu(ctx, uid, false);
            return;
        }
    }
});

bot.launch();