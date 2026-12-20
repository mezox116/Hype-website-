// Hype BombSquad — backend (Node 18+, zero dependencies)
// Run:  node server.js
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/* ------------------------------------------------------------------ */
/* .env loader                                                         */
/* ------------------------------------------------------------------ */
(function loadEnv() {
  const f = path.join(__dirname, '.env');
  if (!fs.existsSync(f)) return;
  for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/i);
    if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) {
      process.env[m[1]] = /^["']/.test(m[2]) ? m[2].replace(/^["']|["']$/g, '') : m[2].replace(/\s+#.*$/, '');
    }
  }
})();

const PORT = Number(process.env.PORT || 3000);
const SITE_URL = (process.env.SITE_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const DATA = path.join(__dirname, 'data');
const PUBLIC = path.join(__dirname, 'public');
fs.mkdirSync(DATA, { recursive: true });

/* Secrets are generated once and kept in /data */
function persistentSecret(name, envName) {
  if (process.env[envName]) return process.env[envName];
  const f = path.join(DATA, name);
  if (!fs.existsSync(f)) fs.writeFileSync(f, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
  return fs.readFileSync(f, 'utf8').trim();
}
const SESSION_SECRET = persistentSecret('session-secret.txt', 'SESSION_SECRET');
const BRIDGE_KEY = persistentSecret('bridge-key.txt', 'BRIDGE_KEY');
const STAFF_PASSWORD = process.env.STAFF_PASSWORD || 'Bshype-staff-2019';

const LINKS = {
  discord: process.env.DISCORD_LINK || 'https://dsc.gg/bshype',
  telegram: process.env.TELEGRAM_LINK || 'https://t.me/joinchat/TyPm5Q8VPzgzRvc2',
};

const OAUTH = {
  google: {
    id: process.env.GOOGLE_CLIENT_ID, secret: process.env.GOOGLE_CLIENT_SECRET,
    auth: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    user: 'https://openidconnect.googleapis.com/v1/userinfo',
    scope: 'openid profile',
  },
  discord: {
    id: process.env.DISCORD_CLIENT_ID, secret: process.env.DISCORD_CLIENT_SECRET,
    auth: 'https://discord.com/oauth2/authorize',
    token: 'https://discord.com/api/oauth2/token',
    user: 'https://discord.com/api/users/@me',
    scope: 'identify',
  },
};
const oauthEnabled = (p) => Boolean(OAUTH[p] && OAUTH[p].id && OAUTH[p].secret);

/* Discord BOT (slash commands via Interactions endpoint + channel alerts) */
const list = (v) => String(v || '').split(',').map((s) => s.trim()).filter(Boolean);
const BOT = {
  publicKey: process.env.DISCORD_PUBLIC_KEY || '',        // Developer Portal -> General Information
  token: process.env.DISCORD_BOT_TOKEN || '',             // Developer Portal -> Bot
  alertChannel: process.env.DISCORD_ALERT_CHANNEL || '',  // channel id for online/offline alerts
  staffRoles: list(process.env.DISCORD_STAFF_ROLE_IDS),   // who may use /broadcast
  staffUsers: list(process.env.DISCORD_STAFF_USER_IDS),
};

/* ------------------------------------------------------------------ */
/* tiny JSON "database"                                                */
/* ------------------------------------------------------------------ */
function readJSON(name, fallback) {
  try { return JSON.parse(fs.readFileSync(path.join(DATA, name), 'utf8')); }
  catch { return fallback; }
}
function writeJSON(name, obj) {
  const f = path.join(DATA, name);
  fs.writeFileSync(f + '.tmp', JSON.stringify(obj, null, 2));
  fs.renameSync(f + '.tmp', f);
}

const DEFAULT_SERVERS = [
  { id: 'soccer1', name: 'Hype Soccer 1', ip: '', port: '' },
  { id: 'private', name: 'Hype private', ip: '', port: '' },
  { id: 'teams',   name: 'Hype teams',   ip: '', port: '' },
];
let servers = readJSON('servers.json', null) || DEFAULT_SERVERS;
if (!fs.existsSync(path.join(DATA, 'servers.json'))) writeJSON('servers.json', servers);
let users = readJSON('users.json', []);

/* live status pushed by the BombSquad server plugin (memory only) */
const live = {};      // id -> { players:[], max, lastSeen, map, mode }
const commands = {};  // id -> [ 'message', ... ]  (staff -> game server)

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};

const b64u = (b) => Buffer.from(b).toString('base64url');
function sign(payload) {
  const body = b64u(JSON.stringify(payload));
  const mac = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `${body}.${mac}`;
}
function verify(token) {
  if (!token || !token.includes('.')) return null;
  const [body, mac] = token.split('.');
  const good = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  const a = Buffer.from(mac), b = Buffer.from(good);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    return p.exp > Date.now() ? p : null;
  } catch { return null; }
}
function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach((c) => {
    const i = c.indexOf('=');
    if (i > 0) out[c.slice(0, i).trim()] = decodeURIComponent(c.slice(i + 1).trim());
  });
  return out;
}
const isHttps = SITE_URL.startsWith('https://');
function cookie(name, value, maxAgeSec) {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${isHttps ? '; Secure' : ''}`;
}
function getSession(req) { return verify(parseCookies(req).hype_s); }
function setSession(res, data) {
  const days = 14;
  const tok = sign({ ...data, exp: Date.now() + days * 864e5 });
  addCookie(res, cookie('hype_s', tok, days * 86400));
}
function addCookie(res, c) {
  const prev = res.getHeader('Set-Cookie');
  res.setHeader('Set-Cookie', prev ? [].concat(prev, c) : [c]);
}
function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}
function redirect(res, to) { res.writeHead(302, { Location: to }); res.end(); }
function readBody(req, limit = 50_000) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {}); }
      catch { reject(new Error('bad json')); }
    });
  });
}
function readRaw(req, limit = 100_000) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
const safeEq = (a, b) => {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
};

/* naive rate limit: 10 tries / 10 min per ip+bucket */
const hits = new Map();
function limited(req, bucket, max = 10) {
  const ip = req.socket.remoteAddress || '?';
  const k = bucket + ip, now = Date.now();
  const arr = (hits.get(k) || []).filter((t) => now - t < 600_000);
  arr.push(now); hits.set(k, arr);
  return arr.length > max;
}

function hashPw(pw, salt = crypto.randomBytes(16).toString('hex')) {
  return { salt, hash: crypto.scryptSync(pw, salt, 64).toString('hex') };
}
function checkPw(pw, u) {
  const h = crypto.scryptSync(pw, u.salt, 64);
  return crypto.timingSafeEqual(h, Buffer.from(u.hash, 'hex'));
}

function publicServer(s) {
  const l = live[s.id];
  const online = Boolean(l && Date.now() - l.lastSeen < 90_000);
  return {
    id: s.id, name: s.name, ip: s.ip, port: s.port,
    online, players: online ? l.players.length : 0, max: online ? l.max : 0,
    names: online ? l.players.slice(0, 30) : [], map: online ? l.map : '', mode: online ? l.mode : '',
  };
}

/* ------------------------------------------------------------------ */
/* OAuth                                                               */
/* ------------------------------------------------------------------ */
async function oauthStart(req, res, provider) {
  if (!oauthEnabled(provider)) return redirect(res, `/login.html?err=${provider}_not_configured`);
  const o = OAUTH[provider];
  const state = crypto.randomBytes(16).toString('hex');
  addCookie(res, cookie('hype_o', state, 600));
  const q = new URLSearchParams({
    client_id: o.id, redirect_uri: `${SITE_URL}/auth/${provider}/callback`,
    response_type: 'code', scope: o.scope, state,
  });
  redirect(res, `${o.auth}?${q}`);
}
async function oauthCallback(req, res, provider, url) {
  const o = OAUTH[provider];
  const cs = parseCookies(req).hype_o;
  const state = url.searchParams.get('state'), code = url.searchParams.get('code');
  if (!o || !code || !cs || state !== cs) return redirect(res, '/login.html?err=oauth_failed');
  try {
    const tr = await fetch(o.token, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: o.id, client_secret: o.secret, grant_type: 'authorization_code',
        code, redirect_uri: `${SITE_URL}/auth/${provider}/callback`,
      }),
    });
    const tok = await tr.json();
    if (!tok.access_token) throw new Error('no token');
    const ur = await fetch(o.user, { headers: { Authorization: `Bearer ${tok.access_token}` } });
    const prof = await ur.json();
    const pid = String(prof.sub || prof.id);
    const display = prof.global_name || prof.username || prof.name || 'Player';
    let u = users.find((x) => x.provider === provider && x.pid === pid);
    if (!u) {
      u = { id: crypto.randomUUID(), provider, pid, name: display, created: Date.now() };
      users.push(u); writeJSON('users.json', users);
    }
    const prev = getSession(req);
    setSession(res, { uid: u.id, name: u.name, provider, staff: Boolean(prev && prev.staff) });
    addCookie(res, cookie('hype_o', '', 0));
    redirect(res, '/');
  } catch (e) {
    console.error('oauth error', provider, e.message);
    redirect(res, '/login.html?err=oauth_failed');
  }
}

/* ------------------------------------------------------------------ */
/* Discord bot                                                         */
/* ------------------------------------------------------------------ */
const SPKI_ED25519 = Buffer.from('302a300506032b6570032100', 'hex');
function verifyDiscord(req, raw) {
  try {
    const sig = req.headers['x-signature-ed25519'], ts = req.headers['x-signature-timestamp'];
    if (!BOT.publicKey || !sig || !ts) return false;
    const key = crypto.createPublicKey({
      key: Buffer.concat([SPKI_ED25519, Buffer.from(BOT.publicKey, 'hex')]), format: 'der', type: 'spki',
    });
    return crypto.verify(null, Buffer.from(ts + raw), key, Buffer.from(sig, 'hex'));
  } catch { return false; }
}

function serversEmbed() {
  return {
    title: 'Server Hype Bombsquad', url: SITE_URL, color: 0x2f8cff,
    footer: { text: '@Hype since 2019' },
    fields: servers.map(publicServer).map((s) => ({
      name: `${s.online ? '🟢' : '⚫'} ${s.name}`,
      value: `IP: \`${s.ip || 'coming soon'}\`\nPort: \`${s.port || '-'}\`\n` +
        (s.online ? `Players: **${s.players}${s.max ? '/' + s.max : ''}**${s.map ? ' · ' + s.map : ''}` : 'Offline'),
      inline: true,
    })),
  };
}

function isDiscordStaff(it) {
  const m = it.member || {};
  const uid = (m.user && m.user.id) || (it.user && it.user.id);
  return BOT.staffUsers.includes(uid) || (m.roles || []).some((r) => BOT.staffRoles.includes(r));
}

async function discordInteraction(req, res) {
  const raw = await readRaw(req);
  if (!verifyDiscord(req, raw)) { res.writeHead(401); return res.end('invalid request signature'); }
  const it = JSON.parse(raw);
  const reply = (data) => json(res, 200, { type: 4, data });

  if (it.type === 1) return json(res, 200, { type: 1 });          // Discord's PING check
  if (it.type !== 2) return reply({ content: 'Unsupported', flags: 64 });

  const opts = Object.fromEntries(((it.data && it.data.options) || []).map((o) => [o.name, o.value]));
  switch (it.data.name) {
    case 'servers':
      return reply({ embeds: [serversEmbed()] });
    case 'broadcast': {
      if (!isDiscordStaff(it)) return reply({ content: '⛔ Staff only.', flags: 64 });
      const s = servers.find((x) => x.id === opts.server);
      const msg = String(opts.message || '').trim().slice(0, 200);
      if (!s || !msg) return reply({ content: 'Pick a server and write a message.', flags: 64 });
      (commands[s.id] = commands[s.id] || []).push(msg);
      return reply({ content: `✅ Queued for **${s.name}** (shows in-game within ~30s):\n> ${msg}`, flags: 64 });
    }
    default:
      return reply({ content: 'Unknown command', flags: 64 });
  }
}

async function discordPost(payload) {
  if (!BOT.token || !BOT.alertChannel) return;
  try {
    const r = await fetch(`https://discord.com/api/v10/channels/${BOT.alertChannel}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bot ${BOT.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!r.ok) console.error('discord alert failed', r.status, await r.text());
  } catch (e) { console.error('discord alert error', e.message); }
}

/* post to the alert channel only when a server changes state */
const announced = {};
function noteStatus(id, online) {
  if (announced[id] === online) return;
  const first = announced[id] === undefined;
  announced[id] = online;
  if (first && !online) return;
  const s = servers.find((x) => x.id === id);
  discordPost({ embeds: [{
    color: online ? 0x3dff9a : 0xff5566,
    description: `**${s ? s.name : id}** is now ${online ? 'online 🟢' : 'offline 🔴'}`,
  }] });
}
setInterval(() => {
  for (const s of servers) {
    const l = live[s.id];
    if (l && Date.now() - l.lastSeen >= 90_000) noteStatus(s.id, false);
  }
}, 30_000);

/* ------------------------------------------------------------------ */
/* API                                                                 */
/* ------------------------------------------------------------------ */
async function api(req, res, url) {
  const p = url.pathname, m = req.method;
  const sess = getSession(req);

  if (p === '/api/config' && m === 'GET') {
    return json(res, 200, {
      links: LINKS, website: 'https://bshype.netlify.app',
      oauth: { google: oauthEnabled('google'), discord: oauthEnabled('discord') },
    });
  }

  if (p === '/api/register' && m === 'POST') {
    if (limited(req, 'reg', 8)) return json(res, 429, { error: 'Too many attempts, try later' });
    const b = await readBody(req);
    const name = String(b.username || '').trim(), pw = String(b.password || '');
    if (!/^[A-Za-z0-9_.-]{3,20}$/.test(name)) return json(res, 400, { error: 'Username: 3-20 letters, numbers, _ . -' });
    if (pw.length < 6 || pw.length > 100) return json(res, 400, { error: 'Password must be at least 6 characters' });
    if (users.some((u) => u.provider === 'local' && u.name.toLowerCase() === name.toLowerCase()))
      return json(res, 409, { error: 'Username already taken' });
    const u = { id: crypto.randomUUID(), provider: 'local', name, ...hashPw(pw), created: Date.now() };
    users.push(u); writeJSON('users.json', users);
    setSession(res, { uid: u.id, name: u.name, provider: 'local', staff: false });
    return json(res, 200, { ok: true });
  }

  if (p === '/api/login' && m === 'POST') {
    if (limited(req, 'login', 10)) return json(res, 429, { error: 'Too many attempts, try later' });
    const b = await readBody(req);
    const name = String(b.username || '').trim().toLowerCase(), pw = String(b.password || '');
    const u = users.find((x) => x.provider === 'local' && x.name.toLowerCase() === name);
    if (!u || !checkPw(pw, u)) return json(res, 401, { error: 'Wrong username or password' });
    setSession(res, { uid: u.id, name: u.name, provider: 'local', staff: Boolean(sess && sess.staff) });
    return json(res, 200, { ok: true });
  }

  if (p === '/api/logout' && m === 'POST') {
    addCookie(res, cookie('hype_s', '', 0));
    return json(res, 200, { ok: true });
  }

  if (p === '/api/staff/login' && m === 'POST') {
    if (limited(req, 'staff', 6)) return json(res, 429, { error: 'Too many attempts, try later' });
    const b = await readBody(req);
    if (!safeEq(b.password || '', STAFF_PASSWORD)) return json(res, 401, { error: 'Wrong password' });
    setSession(res, {
      uid: sess ? sess.uid : 'staff', name: sess ? sess.name : 'Staff',
      provider: sess ? sess.provider : 'staff', staff: true,
    });
    return json(res, 200, { ok: true });
  }

  /* ---- bridge: BombSquad server -> website (key protected) ---- */
  if (p === '/api/bridge/status' && m === 'POST') {
    if (!safeEq(req.headers['x-bridge-key'] || '', BRIDGE_KEY)) return json(res, 401, { error: 'bad key' });
    const b = await readBody(req, 100_000);
    const s = servers.find((x) => x.id === b.server);
    if (!s) return json(res, 404, { error: 'unknown server id' });
    live[s.id] = {
      players: (Array.isArray(b.players) ? b.players : []).slice(0, 64).map((n) => String(n).slice(0, 40)),
      max: Number(b.max) || 0, map: String(b.map || '').slice(0, 40), mode: String(b.mode || '').slice(0, 40),
      lastSeen: Date.now(),
    };
    noteStatus(s.id, true);
    const cmds = commands[s.id] || []; commands[s.id] = [];
    return json(res, 200, { ok: true, commands: cmds });
  }

  /* ---- everything below needs a logged-in user ---- */
  if (!sess) return json(res, 401, { error: 'Not logged in' });

  if (p === '/api/me' && m === 'GET') {
    return json(res, 200, { name: sess.name, provider: sess.provider, staff: Boolean(sess.staff) });
  }
  if (p === '/api/servers' && m === 'GET') {
    return json(res, 200, { servers: servers.map(publicServer) });
  }

  /* ---- staff only ---- */
  if (p.startsWith('/api/staff/')) {
    if (!sess.staff) return json(res, 403, { error: 'Staff only' });

    if (p === '/api/staff/overview' && m === 'GET') {
      return json(res, 200, {
        servers: servers.map(publicServer),
        users: users.map((u) => ({ name: u.name, provider: u.provider, created: u.created })).reverse().slice(0, 200),
        userCount: users.length, bridgeKey: BRIDGE_KEY, siteUrl: SITE_URL,
        bot: { commands: Boolean(BOT.publicKey), alerts: Boolean(BOT.token && BOT.alertChannel) },
      });
    }
    if (p === '/api/staff/servers' && m === 'PUT') {
      const b = await readBody(req);
      if (!Array.isArray(b.servers)) return json(res, 400, { error: 'bad body' });
      for (const inc of b.servers) {
        const s = servers.find((x) => x.id === inc.id);
        if (!s) continue;
        s.ip = String(inc.ip || '').trim().slice(0, 100);
        s.port = String(inc.port || '').trim().slice(0, 6);
      }
      writeJSON('servers.json', servers);
      return json(res, 200, { ok: true });
    }
    if (p === '/api/staff/broadcast' && m === 'POST') {
      const b = await readBody(req);
      const msg = String(b.message || '').trim().slice(0, 200);
      if (!msg || !servers.some((s) => s.id === b.server)) return json(res, 400, { error: 'bad request' });
      (commands[b.server] = commands[b.server] || []).push(msg);
      return json(res, 200, { ok: true });
    }
  }

  return json(res, 404, { error: 'Not found' });
}

/* ------------------------------------------------------------------ */
/* static files + gate                                                 */
/* ------------------------------------------------------------------ */
const OPEN_FILES = new Set(['/login.html']);
const OPEN_PREFIX = ['/css/', '/js/', '/img/'];

function serveStatic(req, res, url) {
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  const clean = path.normalize(rel).replace(/^(\.\.[/\\])+/, '');
  const file = path.join(PUBLIC, clean);
  if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }

  const isOpen = OPEN_FILES.has(clean) || OPEN_PREFIX.some((x) => clean.startsWith(x));
  const sess = getSession(req);
  if (!isOpen && !sess) return redirect(res, '/login.html');
  if (clean === '/staff.html' && !(sess && sess.staff)) return redirect(res, '/login.html?staff=1');

  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('404 — Not found');
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': clean.endsWith('.html') ? 'no-store' : 'public, max-age=300',
      'X-Content-Type-Options': 'nosniff',
    });
    fs.createReadStream(file).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, SITE_URL);
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    const mo = url.pathname.match(/^\/auth\/(google|discord)(\/callback)?$/);
    if (mo) return mo[2] ? await oauthCallback(req, res, mo[1], url) : await oauthStart(req, res, mo[1]);
    if (url.pathname === '/discord/interactions' && req.method === 'POST') return await discordInteraction(req, res);
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
    serveStatic(req, res, url);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) json(res, 500, { error: 'Server error' }); else res.end();
  }
});

server.listen(PORT, () => {
  console.log(`\n  HYPE site running on ${SITE_URL}  (port ${PORT})`);
  console.log(`  Bridge key (for the BombSquad plugin): ${BRIDGE_KEY}\n`);
});
