// Monthly champion: on the 1st, announce last month's top 3 and move the
// champion role to the new #1. Runs from a cron job and also once at startup
// (so a month isn't skipped if the bot was offline on the 1st). The month
// last announced is saved in championState.json so it never posts twice.
const fs = require('fs');
const { EmbedBuilder } = require('discord.js');
const durationsStore = require('./durationsStore');
const { writeFileAtomic } = require('./atomicWrite');
const { getMonthlyChampions, previousMonthKey, monthLabel, formatHours } = require('./timeStats');
const { getBotIds, getDisplayNames } = require('./discordUsers');

const STATE_FILE = 'championState.json';
const MEDALS = ['🥇', '🥈', '🥉'];

function loadState() {
  try {
    return fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) : {};
  } catch (error) {
    console.error('Failed to read champion state:', error);
    return {};
  }
}

function saveState(state) {
  writeFileAtomic(STATE_FILE, JSON.stringify(state, null, 2));
}

async function updateChampionRole(guild, previousId, winnerId) {
  const roleId = process.env.CHAMPION_ROLE_ID;
  if (!roleId) return;
  try {
    if (previousId && previousId !== winnerId) {
      const previous = await guild.members.fetch(previousId).catch(() => null);
      if (previous) await previous.roles.remove(roleId, 'No longer monthly champion');
    }
    const winner = await guild.members.fetch(winnerId).catch(() => null);
    if (winner) await winner.roles.add(roleId, 'Monthly voice time champion');
  } catch (error) {
    // Usually: the bot lacks Manage Roles, or the champion role is above the bot's role.
    console.error('Failed to update champion role:', error);
  }
}

async function announceMonthlyChampion(client) {
  const lastMonth = previousMonthKey();
  const state = loadState();
  if (state.month === lastMonth) return; // already announced

  const channelId = process.env.CHAMPION_CHANNEL_ID || process.env.VOICE_ANNOUNCE_CHANNEL_ID;
  const channel = client.channels.cache.get(channelId);
  if (!channel) {
    console.error('Champion announcement channel not found; set CHAMPION_CHANNEL_ID in .env.');
    return;
  }

  const data = durationsStore.get();
  const excluded = await getBotIds(client, Object.keys(data));
  const result = getMonthlyChampions(data, excluded).find(m => m.month === lastMonth);

  if (!result) {
    // Nobody was in a call last month; remember that so we don't keep checking.
    saveState({ ...state, month: lastMonth });
    return;
  }

  const winnerId = result.top[0].userId;
  const names = await getDisplayNames(client, channel.guild, result.top.map(r => r.userId), data);

  const embed = new EmbedBuilder()
    .setTitle(`🏆 ${monthLabel(lastMonth)} Champion: ${names.get(winnerId)}`)
    .setDescription(result.top
      .map((row, i) => `${MEDALS[i]} **${names.get(row.userId)}** — ${formatHours(row.total)}`)
      .join('\n'))
    .setColor(0xF1C40F)
    .setFooter({ text: 'See every month with /champions' });

  // Mention the winner in the message text (pings only them, not the server).
  await channel.send({ content: `Congrats <@${winnerId}>!`, embeds: [embed] });
  await updateChampionRole(channel.guild, state.userId, winnerId);

  saveState({ month: lastMonth, userId: winnerId });
  console.log(`Announced ${lastMonth} champion: ${names.get(winnerId)}`);
}

module.exports = { announceMonthlyChampion };
