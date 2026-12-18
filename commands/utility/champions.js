const { SlashCommandBuilder } = require('@discordjs/builders');
const { EmbedBuilder } = require('discord.js');
const durationsStore = require('../../durationsStore');
const { getMonthlyChampions, monthLabel, formatHours } = require('../../timeStats');
const { getBotIds, getDisplayNames } = require('../../discordUsers');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('champions')
    .setDescription('Hall of fame: the #1 in voice call time for every month.'),

  async execute(interaction, client) {
    const data = durationsStore.get();
    const excluded = await getBotIds(client, Object.keys(data));
    const months = getMonthlyChampions(data, excluded).reverse(); // newest first

    if (months.length === 0) {
      return interaction.editReply('No completed months with call time yet.');
    }

    const names = await getDisplayNames(client, interaction.guild, months.map(m => m.top[0].userId), data);

    const wins = new Map();
    for (const m of months) wins.set(m.top[0].userId, (wins.get(m.top[0].userId) || 0) + 1);
    const mostWins = [...wins.entries()].sort((a, b) => b[1] - a[1])[0];

    const lines = months.map(m =>
      `**${monthLabel(m.month)}** — 🏆 ${names.get(m.top[0].userId)} (${formatHours(m.top[0].total)})`);

    const embed = new EmbedBuilder()
      .setTitle('🏛️ Hall of Fame — Monthly Champions')
      .setDescription(lines.join('\n'))
      .setColor(0xF1C40F)
      .setFooter({ text: `Most titles: ${names.get(mostWins[0])} ×${mostWins[1]} · Based on sessions recorded since Nov 2024` });

    return interaction.editReply({ embeds: [embed] });
  },
};
