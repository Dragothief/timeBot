// Discord lookups shared by the stats commands: which IDs are bots (so they're
// left out of rankings) and what name to show for a user.

// A user's bot flag never changes, so remember it for the life of the process.
const botFlagCache = new Map();

async function getBotIds(client, userIds) {
  const botIds = new Set();
  await Promise.all(userIds.map(async userId => {
    if (!botFlagCache.has(userId)) {
      try {
        const user = await client.users.fetch(userId);
        botFlagCache.set(userId, user.bot);
      } catch {
        botFlagCache.set(userId, false); // unknown/deleted user: treat as a person
      }
    }
    if (botFlagCache.get(userId)) botIds.add(userId);
  }));
  return botIds;
}

// Server nickname if they're still in the server, otherwise their Discord
// display name, otherwise the name stored in durations.json.
async function getDisplayName(client, guild, userId, storedName) {
  if (guild) {
    try {
      const member = await guild.members.fetch(userId);
      return member.displayName;
    } catch { /* left the server: fall through */ }
  }
  try {
    const user = await client.users.fetch(userId);
    return user.globalName || user.username;
  } catch {
    return storedName || `Unknown user (${userId})`;
  }
}

async function getDisplayNames(client, guild, userIds, data) {
  const names = new Map();
  await Promise.all([...new Set(userIds)].map(async userId => {
    names.set(userId, await getDisplayName(client, guild, userId, data[userId] && data[userId].user));
  }));
  return names;
}

module.exports = { getBotIds, getDisplayNames };
