const { SlashCommandBuilder } = require('@discordjs/builders');
const { EmbedBuilder } = require('discord.js');
const durationsStore = require('../../durationsStore');
const {
  addPeriodOptions, periodFromInteraction, PeriodError, getUserStats, monthLabel, formatHours, formatDate,
} = require('../../timeStats');
const { getBotIds, getDisplayNames } = require('../../discordUsers');

module.exports = {
  data: addPeriodOptions(new SlashCommandBuilder()
    .setName('stats')
    .setDescription('Shows personal voice call stats.')
    .addUserOption(option => option.setName('user')
      .setDescription('Whose stats to show (default: you)'))),

  async execute(interaction, client) {
    let period;
    try {
      period = periodFromInteraction(interaction);
    } catch (error) {
      if (error instanceof PeriodError) return interaction.editReply(error.message);
      throw error;
    }

    const target = interaction.options.getUser('user') || interaction.user;
    const data = durationsStore.get();

    if (target.bot) return interaction.editReply('Bots don\'t get stats.');
    if (!data[target.id]) return interaction.editReply(`No call time recorded for ${target} yet.`);

    const excluded = await getBotIds(client, Object.keys(data));
    const stats = getUserStats(data, target.id, period, excluded);
    const name = (await getDisplayNames(client, interaction.guild, [target.id], data)).get(target.id);

    const embed = new EmbedBuilder()
      .setTitle(`📊 ${name} — ${period.label}`)
      .setThumbnail(target.displayAvatarURL())
      .setColor(0x5865F2);

    if (stats.total === 0 && stats.sessionCount === 0) {
      embed.setDescription('No call time in this period.');
    } else {
      const rank = stats.rank ? `#${stats.rank} of ${stats.rankedUsers}` : '—';
      const longest = stats.longestSession
        ? `${formatHours(stats.longestSession.duration)} (${formatDate(stats.longestSession.end)})`
        : '—';

      embed.addFields(
        { name: '⏱️ Total time', value: formatHours(stats.total), inline: true },
        { name: '🏅 Rank', value: rank, inline: true },
        { name: '📞 Sessions', value: stats.sessionCount.toLocaleString('en-US'), inline: true },
        { name: '📏 Average session', value: stats.sessionCount ? formatHours(stats.averageSession) : '—', inline: true },
        { name: '🏃 Longest session', value: longest, inline: true },
        { name: '💤 AFK', value: `${stats.afkPercent.toFixed(1)}%`, inline: true },
        { name: '📅 Most active day', value: stats.topWeekday || '—', inline: true },
        { name: '🔥 Current streak', value: `${stats.currentStreak} day${stats.currentStreak === 1 ? '' : 's'}`, inline: true },
        { name: '📈 Best streak (period)', value: `${stats.longestStreakInPeriod} day${stats.longestStreakInPeriod === 1 ? '' : 's'}`, inline: true },
      );
    }

    if (stats.championships.length) {
      const recent = stats.championships.slice(-3).reverse().map(monthLabel).join(', ');
      embed.addFields({
        name: `🏆 Monthly champion ×${stats.championships.length}`,
        value: stats.championships.length > 3 ? `Most recent: ${recent}` : recent,
      });
    }

    embed.setFooter({
      text: period.isAllTime
        ? 'Total includes all tracked time; other stats come from sessions recorded since Nov 2024'
        : 'From recorded sessions (Nov 2024 on); manual time edits only count in All time',
    });

    return interaction.editReply({ embeds: [embed] });
  },
};
