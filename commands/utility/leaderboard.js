const { SlashCommandBuilder } = require('@discordjs/builders');
const { EmbedBuilder } = require('discord.js');
const durationsStore = require('../../durationsStore');
const { addPeriodOptions, periodFromInteraction, PeriodError, getLeaderboard, formatHours } = require('../../timeStats');
const { getBotIds, getDisplayNames } = require('../../discordUsers');

const TOP_COUNT = 10;
const MEDALS = ['🥇', '🥈', '🥉'];

module.exports = {
  data: addPeriodOptions(new SlashCommandBuilder()
    .setName('leaderboard')
    .setDescription('Shows who has spent the most time in voice calls.')),

  async execute(interaction, client) {
    let period;
    try {
      period = periodFromInteraction(interaction);
    } catch (error) {
      if (error instanceof PeriodError) return interaction.editReply(error.message);
      throw error;
    }

    const data = durationsStore.get();
    const excluded = await getBotIds(client, Object.keys(data));
    const board = getLeaderboard(data, period, excluded);

    if (board.length === 0) {
      return interaction.editReply(`Nobody has any recorded call time for **${period.label}**.`);
    }

    const callerId = interaction.user.id;
    const top = board.slice(0, TOP_COUNT);
    const callerIndex = board.findIndex(row => row.userId === callerId);
    const callerOutsideTop = callerIndex >= TOP_COUNT;

    const names = await getDisplayNames(client, interaction.guild,
      [...top.map(row => row.userId), ...(callerOutsideTop ? [callerId] : [])], data);

    const line = (row, index) => {
      const place = MEDALS[index] || `\`#${index + 1}\``;
      const name = row.userId === callerId ? `**${names.get(row.userId)}** (you)` : `**${names.get(row.userId)}**`;
      return `${place} ${name} — ${formatHours(row.total)}`;
    };

    const lines = top.map(line);
    if (callerOutsideTop) lines.push('…', line(board[callerIndex], callerIndex));

    const embed = new EmbedBuilder()
      .setTitle(`🏆 Leaderboard — ${period.label}`)
      .setDescription(lines.join('\n'))
      .setColor(0xF1C40F)
      .setFooter({
        text: period.isAllTime
          ? `${board.length} people ranked`
          : `${board.length} people ranked · From recorded sessions (Nov 2024 on); manual time edits only count in All time`,
      });

    return interaction.editReply({ embeds: [embed] });
  },
};
