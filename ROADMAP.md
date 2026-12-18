# timeBot roadmap

Future work, roughly in priority order.

## 1. Stats features: built and tested, not shipped
On branch `feature/stats-commands`:
- `/leaderboard [period] [from] [to]`: top 10 with medals plus the caller's own rank. Uses server nicknames and leaves out bots.
- `/stats [@user] [period] [from] [to]`: personal card with total, rank, number of sessions, average and longest session, AFK percentage, most active weekday, current streak, best streak and monthly titles.
- `/champions`: hall of fame with the #1 for every month since Nov 2024.
- Monthly champion: at noon Eastern on the 1st, posts last month's top 3 and pings only the winner. Optionally moves a champion role.
- Shared helpers: `timeStats.js` for period math, with all boundaries in `America/New_York`, and `discordUsers.js` for names and bot filtering.

**To ship:**
1. Merge into `main`, push, then `git pull` on the server and restart.
2. Run `node deploy-commands.js`.
3. Optionally create a champion role and set `CHAMPION_ROLE_ID` in `.env`. The bot needs Manage Roles, and its own role must be above the champion role.

**Notes:**
- On its first start, prod posts last month's champion unless `championState.json` already records that month.
- Every period other than All time is calculated from recorded sessions (Nov 2024 on). `/timemanipulation` edits only count in All time until the SQLite move (section 3) adds dated adjustments.

## 2. Logging
- New `logger.js` with `info`, `warn`, `error` and `debug`.
- Line format: `[2026-12-18 00:10:05 ET] INFO  message`. Writes to the console and to `logs/timebot-YYYY-MM-DD.log`.
- Deletes log files older than `LOG_RETENTION_DAYS` (14). `debug` lines only appear with `LOG_LEVEL=debug`.
- One line per command, replacing `console.log("hello")`: `Evan Garcia used /leaderboard period:month`. Autocomplete lookups are logged at debug level.
- Voice join, leave and AFK lines go to info. Remove the debug noise (`typeof userId`, `FormatStartTime…`, raw numbers).
- `process.on('unhandledRejection')` logs the error instead of crashing. This fixes the crash when an Excel write fails, since that write isn't awaited. `uncaughtException` logs and exits so the process manager restarts the bot.
- Add `logs/` to `.gitignore`.

## 3. Move data to SQLite
**Why:**
- `durations.json` (1.7 MB and growing) is rewritten in full on every leave, and a crash mid-write can corrupt it.
- The data is spread across several files.
- The planned stats features need far more rows than a JSON file handles well.

**Choices:**
- **Library:** `better-sqlite3`. Its synchronous API fits the current code. Node's built-in `node:sqlite` is the fallback.
- **File:** `timebot.db` in WAL mode, path from `DB_PATH`.

```sql
users           (id TEXT PRIMARY KEY, name TEXT, baseline_ms INTEGER NOT NULL DEFAULT 0, last_seen TEXT)
sessions        (id INTEGER PRIMARY KEY, user_id TEXT NOT NULL, start_time TEXT, end_time TEXT NOT NULL,
                 duration_ms INTEGER NOT NULL, afk_ms INTEGER NOT NULL DEFAULT 0)
adjustments     (id INTEGER PRIMARY KEY, user_id TEXT NOT NULL, amount_ms INTEGER NOT NULL,
                 admin_id TEXT, created_at TEXT NOT NULL)
active_sessions (user_id TEXT PRIMARY KEY, start_time INTEGER, afk_start INTEGER, afk_total_ms INTEGER)
kv              (key TEXT PRIMARY KEY, value TEXT)
CREATE INDEX sessions_user_end ON sessions(user_id, end_time);
```
- **All-time total** = `baseline_ms` (time tracked before session history began) + sessions + adjustments. With dated adjustments, `/timemanipulation` edits count in every period.
- **Automatic one-time import.** On the first start, if `users` is empty, the bot imports `durations.json`, `activeSessions.json` and `championState.json` in one transaction and logs the counts. The JSON files are kept as a backup.
- **`db.js` API:** `ensureUser`, `getLastSeen`, `recordSession` (inserts the session and updates `last_seen` in one transaction), `addAdjustment`, `saveActiveSession` / `deleteActiveSession` / `loadActiveSessions`, `kvGet` / `kvSet`, `backupTo(path)`, and `getStatsData()`. `getStatsData()` returns the shape `timeStats.js` already uses, plus `adjustments[]`.
- **Remove:** `durationsStore.js`, the duration-spreadsheet code in `excel.js` (it needs a pre-made date column and keeps logging "Date not found"), and `durations.xlsx`.
- **8 pm DM:** `db.backupTo('backups/timebot-YYYY-MM-DD.db')`, then DM that file. Keep 7 backups. This is also how to get production data for local testing or recovery.
- **`.gitignore`:** add `timebot.db*` and `backups/`.

**To verify:**
- After the import, every user's all-time total and session count match the JSON.
- The stats commands return the same numbers as before.
- A session survives stopping the bot mid-call.
- The backup DM file opens and contains the right data.

## 4. Event log and more stats
- Store raw voice events: `{ t, type: join | leave | move | mute | deafen | stream | song, user, channel, othersInChannel }`. Stats can then be worked out later from history that's already recorded.
- **Stat ideas:**
  - Best duos: pairs who spend the most time together.
  - Opener and closer: who usually starts a call and who's last to leave.
  - Time alone in a call.
  - Lurker score: time spent deafened.
  - Top streamer.
  - A peak-hours heatmap and the record for most people in a call at once.
  - Music history: top songs and top DJ. This needs real song titles stored instead of `ytsearch1:` queries.
- **Optional:** presence data (games and Spotify) needs the privileged `GuildPresences` intent. Tell the server what's tracked, and consider a `/privacy` opt-out.

## 5. Bugs and cleanup from the code review
- **`/timemanipulation`:** use a User option instead of the name text and autocomplete. Today a name with no match goes to a `data["undefined"]` entry, and new users have no `user` name, so they never appear in autocomplete. Also block totals from going negative.
- **Excel write:** `getDateUpdateCellDuration` isn't awaited, so its errors crash the bot. Parallel writes can also lose updates. Section 3 removes this code.
- **Music:** the queue gets stuck if connecting fails. A failed stream skips two songs (both `error` and `Idle` move the queue forward). Handlers keep the first command's voice and text channel.
- **Bots tracked:** voice tracking records bots, including timeBot itself. Return early when `member.user.bot`.
- **Restoring after downtime:** compare restored sessions with who's actually in voice at startup. A user who left while the bot was offline gets the whole gap counted.
- **Missing-file crash:** startup crashes if `habits.json` is missing (it's read by `index.js` and never used).
- **`/leaderboard` and `/lastlogin`:** they'll hit the 2000-character message limit and print `name#0`. `/leaderboard` is fixed on the stats branch; `/lastlogin` isn't.
- **Daily cron:** it reads `botCommandsChannel` only once, at startup.
- **Cleanup:**
  - Unused imports in `index.js` (`Discord`, `userData`, `habitData`, `diagnostics_channel`, the voice imports).
  - Unused `new Client()` instances in `leaderboard.js` and `lastlogin.js`.
  - `formatDuration` copied in more than one file.
  - Names like `temp2`–`temp5`.
  - Accidental globals in `excel.js`.
  - Leftover files: `tempCodeRunnerFile.exe`, `MyExcelFile.xlsx`, `newDurations.json`.

## 6. Infrastructure
- **Separate test bot and test server.** The local checkout currently shares prod's token and server, so running both at once duplicates every event.
- **Remove the habit feature:** the `habit*.js` commands, `habit.js`, `habits.*` and the habit helpers in `excel.js`.
- **Delete `discloud.config`** (not used).
- **Commit or discard** the deleted `frontend/my-frontend/` app and the new `web/` dashboard scaffold.
