// Runs /trap: a private voice channel holding one member and the noise bots.
// Each noise bot is a separate Discord bot account, because one account can
// only be in one voice channel per server. TimeBot itself doesn't join, so
// music keeps working during a trap.
const fs = require('node:fs');
const { once } = require('node:events');
const { Client, ChannelType, Events, GatewayIntentBits, OverwriteType, PermissionFlagsBits } = require('discord.js');
const {
  joinVoiceChannel,
  createAudioPlayer,
  createAudioResource,
  entersState,
  StreamType,
  VoiceConnectionStatus,
} = require('@discordjs/voice');
const { createNoiseStream, MAX_BOTS } = require('./trapNoises');

const TRAP_FILE = 'trap.json';
const CONNECT_TIMEOUT_MS = 20_000;
const REQUIRED_PERMISSIONS = ['ViewChannel', 'Connect', 'Speak', 'MoveMembers', 'ManageChannels'];

// Errors whose message is meant to be shown to the person using the command.
class TrapError extends Error {}

// --- Saved state: who opted out, and the trap channel to clean up after a crash ---

let saved = null;

function getSaved() {
  if (!saved) {
    saved = { optedOut: [], channelId: null };
    if (fs.existsSync(TRAP_FILE)) Object.assign(saved, JSON.parse(fs.readFileSync(TRAP_FILE, 'utf8')));
  }
  return saved;
}

function save() {
  fs.writeFileSync(TRAP_FILE, JSON.stringify(getSaved(), null, 2));
}

function isOptedOut(userId) {
  return getSaved().optedOut.includes(userId);
}

function setOptedOut(userId, optedOut) {
  const others = getSaved().optedOut.filter(id => id !== userId);
  getSaved().optedOut = optedOut ? [...others, userId] : others;
  save();
}

// --- The trap ---

// Only one trap at a time, since the noise bots can't be in two channels.
let active = null;

function getActive() {
  return active;
}

function getTokens() {
  const tokens = (process.env.TRAP_BOT_TOKENS || '').split(',').map(token => token.trim()).filter(Boolean);
  return [...new Set(tokens)].slice(0, MAX_BOTS);
}

async function logInNoiseBot(token, number, trap) {
  const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });
  client.on('error', error => console.error(`Noise bot ${number} error:`, error));
  trap.clients.push(client);
  try {
    await Promise.all([
      once(client, Events.ClientReady, { signal: AbortSignal.timeout(CONNECT_TIMEOUT_MS) }),
      client.login(token),
    ]);
  } catch (error) {
    console.error(`Noise bot ${number} failed to log in:`, error.message);
    throw new TrapError(`Noise bot ${number} couldn't log in. Check its token.`);
  }
  if (!client.guilds.cache.has(trap.guild.id)) {
    throw new TrapError(`Noise bot ${number} (${client.user.username}) hasn't been invited to this server.`);
  }
  return client;
}

async function startNoise(client, index, botCount, trap) {
  const connection = joinVoiceChannel({
    channelId: trap.channel.id,
    guildId: trap.guild.id,
    adapterCreator: client.guilds.cache.get(trap.guild.id).voiceAdapterCreator,
    group: client.user.id, // keeps each bot's connection separate, and apart from music
    selfDeaf: true,
  });
  connection.on('error', error => console.error(`${client.user.username} voice error:`, error));
  trap.connections.push(connection);
  try {
    await entersState(connection, VoiceConnectionStatus.Ready, CONNECT_TIMEOUT_MS);
  } catch (error) {
    console.error(`${client.user.username} never connected to voice:`, error.message);
    throw new TrapError(`${client.user.username} couldn't connect to the voice channel.`);
  }
  const player = createAudioPlayer();
  player.on('error', error => console.error(`${client.user.username} audio error:`, error));
  trap.players.push(player);
  connection.subscribe(player);
  player.play(createAudioResource(createNoiseStream(index, botCount), { inputType: StreamType.Raw }));
}

// Waits for every bot. Bots that fail are reported in `problems`, and the trap
// goes ahead with the rest as long as at least one worked.
async function keepWorking(promises, problems) {
  const results = await Promise.allSettled(promises);
  for (const { reason } of results.filter(result => result.status === 'rejected')) {
    if (!(reason instanceof TrapError)) throw reason;
    problems.push(reason.message);
  }
  const working = results.filter(result => result.status === 'fulfilled').map(result => result.value);
  if (working.length === 0) throw new TrapError(problems.join('\n'));
  return working;
}

function throwIfCancelled(trap) {
  if (trap.cancelled) throw new TrapError('The trap was called off before it started.');
}

function createTrapChannel(trap, noiseBots) {
  const { ViewChannel, Connect, Speak, MoveMembers, ManageChannels } = PermissionFlagsBits;
  const allowMember = (id, allow) => ({ id, type: OverwriteType.Member, allow });
  return trap.guild.channels.create({
    name: 'the-trap',
    type: ChannelType.GuildVoice,
    permissionOverwrites: [
      { id: trap.guild.id, type: OverwriteType.Role, deny: [ViewChannel, Connect] },
      allowMember(trap.guild.client.user.id, [ViewChannel, Connect, MoveMembers, ManageChannels]),
      allowMember(trap.target.id, [ViewChannel, Connect, Speak]),
      ...noiseBots.map(bot => allowMember(bot.user.id, [ViewChannel, Connect, Speak])),
    ],
  });
}

// Starts a trap. Resolves to { botCount, problems } once the target is inside.
// `onEnd(reason)` is called when a trap that started has been cleaned up.
async function start({ target, startedById, minutes, onEnd }) {
  if (active) throw new TrapError('A trap is already running.');
  const tokens = getTokens();
  if (tokens.length === 0) throw new TrapError('No noise bots are set up. Add their tokens to TRAP_BOT_TOKENS in .env.');

  const { guild } = target;
  const missing = guild.members.me.permissions.missing(REQUIRED_PERMISSIONS);
  if (missing.length > 0) throw new TrapError(`TimeBot is missing these server permissions: ${missing.join(', ')}.`);

  const trap = {
    guild, target, startedById, onEnd,
    homeChannelId: target.voice.channelId,
    starting: true, cancelled: false, channel: null, timer: null,
    clients: [], connections: [], players: [], listeners: [],
  };
  active = trap;

  try {
    const problems = [];
    const noiseBots = await keepWorking(tokens.map((token, i) => logInNoiseBot(token, i + 1, trap)), problems);
    throwIfCancelled(trap);

    trap.channel = await createTrapChannel(trap, noiseBots);
    getSaved().channelId = trap.channel.id;
    save();

    const playing = await keepWorking(noiseBots.map((bot, i) => startNoise(bot, i, noiseBots.length, trap)), problems);
    throwIfCancelled(trap);

    if (!target.voice.channelId) throw new TrapError(`${target.displayName} left voice before the trap was ready.`);
    trap.homeChannelId = target.voice.channelId;
    await target.voice.setChannel(trap.channel, 'Trapped with /trap');
    throwIfCancelled(trap);

    watch(trap);
    trap.timer = setTimeout(() => end('Time is up.'), minutes * 60_000);
    trap.starting = false;
    return { botCount: playing.length, problems };
  } catch (error) {
    await cleanUp(trap);
    throw error;
  }
}

// Pulls the target back when they switch channels. Discord can't stop anyone
// hanging up, so in that case they're pulled back when they next join voice.
function watch(trap) {
  const listen = (event, handler) => {
    trap.guild.client.on(event, handler);
    trap.listeners.push([event, handler]);
  };
  const pullBack = voice => {
    if (!voice.channelId || voice.channelId === trap.channel.id) return;
    voice.setChannel(trap.channel, 'Still trapped')
      .catch(error => console.error('Could not pull the trapped member back:', error.message));
  };
  listen(Events.VoiceStateUpdate, (oldState, newState) => {
    if (newState.id === trap.target.id) pullBack(newState);
  });
  listen(Events.ChannelDelete, channel => {
    if (channel.id === trap.channel.id) end('The trap channel was deleted.');
  });
  // They may have moved between being pulled in and the listener starting.
  pullBack(trap.target.voice);
}

// Ends the running trap. During setup, start() notices and cleans up itself.
async function end(reason) {
  const trap = active;
  if (!trap || trap.cancelled) return;
  trap.cancelled = true;
  if (trap.starting) return;
  await cleanUp(trap);
  trap.onEnd(reason);
}

async function cleanUp(trap) {
  clearTimeout(trap.timer);
  // Stop listening first, or moving the target out would pull them back in.
  for (const [event, handler] of trap.listeners) trap.guild.client.off(event, handler);

  if (trap.channel && trap.target.voice.channelId === trap.channel.id) {
    // If this fails, deleting the channel disconnects them instead.
    await trap.target.voice.setChannel(trap.homeChannelId, 'Trap over')
      .catch(error => console.error('Could not return the trapped member:', error.message));
  }
  for (const player of trap.players) player.stop(true);
  for (const connection of trap.connections) {
    if (connection.state.status !== VoiceConnectionStatus.Destroyed) connection.destroy();
  }
  if (trap.channel) await deleteChannel(trap.guild.client, trap.channel.id);
  await Promise.allSettled(trap.clients.map(client => client.destroy()));
  active = null;
}

// Forgets the saved channel only once it's gone, so a failed delete is retried
// at the next startup.
async function deleteChannel(client, channelId) {
  try {
    await client.rest.delete(`/channels/${channelId}`);
  } catch (error) {
    if (error.code !== 10003) { // 10003: Unknown Channel, already deleted
      console.error('Could not delete the trap channel:', error.message);
      return;
    }
  }
  getSaved().channelId = null;
  save();
}

// Removes a trap channel left behind if the bot stopped during a trap.
async function cleanUpAfterRestart(client) {
  if (getSaved().channelId) await deleteChannel(client, getSaved().channelId);
}

module.exports = { TrapError, isOptedOut, setOptedOut, getActive, start, end, cleanUpAfterRestart };
