const { SlashCommandBuilder } = require('@discordjs/builders');
const trap = require('../../trap');

const DEFAULT_MINUTES = 2;
const MAX_MINUTES = 10; // stays under the 15 minutes Discord allows for followUp()

module.exports = {
  data: new SlashCommandBuilder()
    .setName('trap')
    .setDescription('Trap someone in a private voice call with noisy bots.')
    .addSubcommand(sub => sub
      .setName('start')
      .setDescription('Trap someone who has opted in.')
      .addUserOption(option => option
        .setName('user')
        .setDescription('Who to trap. They must be in a voice channel.')
        .setRequired(true))
      .addIntegerOption(option => option
        .setName('minutes')
        .setDescription(`How long the trap lasts (default ${DEFAULT_MINUTES}).`)
        .setMinValue(1)
        .setMaxValue(MAX_MINUTES)))
    .addSubcommand(sub => sub
      .setName('stop')
      .setDescription('End the trap early (whoever started it, or the admin).'))
    .addSubcommand(sub => sub
      .setName('optin')
      .setDescription('Allow others to trap you.'))
    .addSubcommand(sub => sub
      .setName('optout')
      .setDescription('Stop others trapping you. Also frees you if you are trapped now.')),

  async execute(interaction) {
    const subcommand = interaction.options.getSubcommand();
    const userId = interaction.user.id;
    const running = trap.getActive();

    if (subcommand === 'optin') {
      trap.setOptedIn(userId, true);
      return interaction.editReply('You can now be trapped. Use `/trap optout` to change your mind, even while trapped.');
    }

    if (subcommand === 'optout') {
      trap.setOptedIn(userId, false);
      if (running?.target.id === userId) await trap.end('They opted out.');
      return interaction.editReply('You can no longer be trapped.');
    }

    if (subcommand === 'stop') {
      if (!running) return interaction.editReply('No trap is running.');
      if (userId !== running.startedById && userId !== process.env.ADMIN_USER_ID) {
        return interaction.editReply('Only whoever started the trap or the admin can stop it. If you are the one trapped, use `/trap optout`.');
      }
      await trap.end('It was stopped early.');
      return interaction.editReply('Trap stopped.');
    }

    const target = interaction.options.getMember('user');
    const minutes = interaction.options.getInteger('minutes') ?? DEFAULT_MINUTES;
    if (!target || target.user.bot) return interaction.editReply('Pick a person who is in this server.');
    if (!trap.isOptedIn(target.id)) {
      return interaction.editReply(`${target.displayName} hasn't opted in. They need to run \`/trap optin\` first.`);
    }
    if (!target.voice.channelId) return interaction.editReply(`${target.displayName} needs to be in a voice channel first.`);

    try {
      const { botCount, problems } = await trap.start({
        target,
        startedById: userId,
        minutes,
        onEnd: reason => interaction.followUp(`${target.displayName} is free. ${reason}`)
          .catch(error => console.error("Couldn't announce the end of the trap:", error.message)),
      });
      const summary = `${target.displayName} is trapped with ${botCount} noisy bot${botCount === 1 ? '' : 's'} for ${minutes} minute${minutes === 1 ? '' : 's'}.`;
      return interaction.editReply([summary, ...problems].join('\n'));
    } catch (error) {
      if (!(error instanceof trap.TrapError)) throw error;
      return interaction.editReply(error.message);
    }
  },
};
