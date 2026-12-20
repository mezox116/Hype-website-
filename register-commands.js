// Registers the bot's slash commands with Discord. Run once (and again if you edit them):
//   node register-commands.js
// Needs in .env:  DISCORD_APP_ID  and  DISCORD_BOT_TOKEN
'use strict';
const fs = require('fs');
const path = require('path');

const envFile = path.join(__dirname, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/i);
    if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) process.env[m[1]] = /^["']/.test(m[2]) ? m[2].replace(/^["']|["']$/g, '') : m[2].replace(/\s+#.*$/, '');
  }
}
const { DISCORD_APP_ID: APP, DISCORD_BOT_TOKEN: TOKEN } = process.env;
if (!APP || !TOKEN) { console.error('Set DISCORD_APP_ID and DISCORD_BOT_TOKEN in .env first.'); process.exit(1); }

const commands = [
  { name: 'servers', description: 'Show the Hype Bombsquad servers: IP, port and live players' },
  {
    name: 'broadcast', description: 'Staff: show a message inside a game server',
    options: [
      { type: 3, name: 'server', description: 'Which server', required: true,
        choices: [
          { name: 'Hype Soccer 1', value: 'soccer1' },
          { name: 'Hype private', value: 'private' },
          { name: 'Hype teams', value: 'teams' },
        ] },
      { type: 3, name: 'message', description: 'The message', required: true, max_length: 200 },
    ],
  },
];

fetch(`https://discord.com/api/v10/applications/${APP}/commands`, {
  method: 'PUT',
  headers: { Authorization: `Bot ${TOKEN}`, 'Content-Type': 'application/json' },
  body: JSON.stringify(commands),
}).then(async (r) => {
  const t = await r.text();
  console.log(r.ok ? `Registered ${commands.length} commands ✓` : `Failed (${r.status}): ${t}`);
  process.exit(r.ok ? 0 : 1);
});
