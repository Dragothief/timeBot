# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

timeBot is a Discord bot (discord.js v14, CommonJS) that tracks how long each member spends in voice channels (minus AFK time), records habits, and plays music. A separate, early-stage React/Vite dashboard lives in `web/`.

## Commands

Bot (repo root):
- `npm install`, then `npm start` (runs `node index.js`)
- `node deploy-commands.js` registers slash commands with the guild. Re-run it whenever a command's `data` (name, options, description) changes; changes to `execute` alone don't need it.
- There are no tests or linting for the bot.

Web dashboard (`web/`):
- `npm run dev`, `npm run build`, `npm run lint` (ESLint), `npm run preview`

## Configuration

All IDs and secrets come from `.env` (loaded with dotenv): `BOT_TOKEN`, `CLIENT_ID`, `GUILD_ID`, `BOT_COMMANDS_CHANNEL_ID`, `TEST_COMMANDS_CHANNEL_ID`, `AFK_CHANNEL_ID`, `VOICE_ANNOUNCE_CHANNEL_ID`, `REPORT_RECIPIENT_USER_ID`, `ADMIN_USER_ID`, and optional `ANNOUNCE_JOINS` (set to `false` to turn off the @everyone join ping) and `TRAP_BOT_TOKENS` (comma-separated tokens of the noise bots for `/trap`). Don't hardcode channel or user IDs.

**Deployment:** prod runs on the owner's home server, reached over SSH, from a git clone of this repo. To update it, commit on `main`, push, then `git pull` on the server and restart the bot. `discloud.config` is left over from a previous host and isn't used.

**The local checkout is not isolated.** It uses the same bot token, Discord server and channels as prod, and there's no separate test bot yet. Running the bot locally while prod runs means both handle every event. `node deploy-commands.js` changes the **real** server's command list, so only run it from code that matches what prod runs or is about to run. Local `.env` should have `ANNOUNCE_JOINS=false`.

Music requires the `yt-dlp` binary on PATH (spawned as a child process). The `/updateytdlp` admin command self-updates it.

Planned work (logging, SQLite, stats features) is in `ROADMAP.md`.

## Architecture

**`index.js`** holds almost all of the bot logic:
- It loads every `.js` file under `commands/<folder>/` into `client.commands`. Each command module must export `data` (a SlashCommandBuilder) and `execute(interaction, client)`, and may export `autocomplete(interaction)`. `deploy-commands.js` uses the same discovery loop.
- **Interactions are deferred centrally.** `index.js` calls `interaction.deferReply()` before `execute`, so commands must answer with `interaction.editReply()` or `followUp()`, not `reply()`.
- **Voice time tracking** runs in the `voiceStateUpdate` handler and uses in-memory Maps: `voiceCallStartTimes`, `formattedVoiceCallStartTimes`, `afkTimeMap` (AFK stint in progress), and `afkTimePostMap` (accumulated AFK time this session). Joining from no channel starts a session. Leaving all channels calls `calculateDuration`, which subtracts AFK time, adds the result to `durations.json` (`duration`, `lastLoggedInTime`, `sessions[]`), updates `durations.xlsx` through `excel.js`, and posts a summary to the test channel.
- **Crash resilience:** every change to those Maps is mirrored to `activeSessions.json` through `saveActiveSessions()`, and `loadActiveSessions()` restores them at startup. Any new state that changes a session must call `saveActiveSessions()`.
- **Join announcements:** an `@everyone` ping goes to the announce channel unless the user's `lastLoggedInTime` is within `JOIN_ANNOUNCEMENT_COOLDOWN_MS` (5 min). With `ANNOUNCE_JOINS=false`, the same message is posted without the ping.
- **AFK handling** only reacts when `oldState.channelId !== newState.channelId`. `voiceStateUpdate` also fires for mute, deafen and stream changes, and treating those as AFK entries or exits corrupts the AFK totals.
- **Daily report:** a node-cron job at 20:00 DMs `durations.xlsx` and `durations.json` to `REPORT_RECIPIENT_USER_ID`.
- The first line, `dns.setDefaultResultOrder('ipv4first')`, is deliberate. It fixes voice connections on the host.

**Persistence is flat files in the working directory.** No database. They are gitignored runtime data, not source: `durations.json`, `durations.xlsx`, `habits.json`, `habits.xlsx`, `activeSessions.json`.
- **All access to `durations.json` goes through `durationsStore.js`.** `get()` returns the single shared in-memory object, and `save()` writes it to disk. Never read or write the file directly from a command: a separate copy would be overwritten by the next `save()`. For the same reason, replacing `durations.json` while the bot runs doesn't work. Stop the bot, swap the file, then start it again.
- `excel.js` (exceljs) holds the spreadsheet helpers. `durations.xlsx` has one row per user ID (column A) and one column per date (row 1). A date column must already exist or the update is skipped ("Date not found"). In `habits.xlsx`, each user's worksheet is named after their user ID.

**Music** (`commands/utility/musicBot.js`, `queue.js`, `skipMusic.js`): one shared module-level queue and player in `state.js`, so playback is effectively single-guild. Audio streams from `yt-dlp -o -` stdout straight into `createAudioResource`. Plain keywords become `ytsearch1:` queries.

**Trap** (`commands/utility/trap.js`, `trap.js`, `trapNoises.js`): `/trap start` puts a member in a temporary private voice channel with the noise bots and pulls them back if they switch channels. Each noise bot is its own Discord account, logged in only while a trap runs. TimeBot itself never joins, so music isn't affected. One trap runs at a time. `trap.json` (gitignored) stores who opted out and the channel to delete if the bot stopped mid-trap. The ten circus sounds are synthesized and shared out between the bots (at most ten), each at a fixed `SOUND_PEAK`, so the call is equally loud with any number of bots. `voiceStateUpdate` in `index.js` skips bots so the noise bots aren't announced or tracked.

**The habit feature is unused and will eventually be removed.** It consists of the `habit*.js` commands, `habit.js`, `habits.json`, `habits.xlsx`, and the habit helpers in `excel.js`. Don't invest in fixing or extending it. Their known bugs (they call `reply()` after the central defer) are not worth fixing.

**`web/`** is a React 19 + Vite scaffold for a live voice-time dashboard. It currently renders placeholder data and isn't connected to the bot. Commented-out `notifyClients(...)` calls in `index.js` mark where live events were meant to be pushed. The old CRA app in `frontend/my-frontend/` is being deleted.
