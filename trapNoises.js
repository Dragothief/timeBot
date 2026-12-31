// Circus noises for /trap, synthesized as 48 kHz 16-bit stereo PCM so there are no
// audio files to ship and the loudness is known exactly.
const { Readable } = require('node:stream');

const SAMPLE_RATE = 48000;
const FRAME_SAMPLES = 960; // 20 ms, the frame size Discord uses
const TAU = Math.PI * 2;

// Peak of each sound (1 = full scale). All the sounds always play, shared out
// between the bots, so the call is equally loud however many bots there are.
// 0.2 puts all ten together just under full scale, about as loud as loud music.
// Don't raise it: it would only add distortion and could hurt someone's ears.
const SOUND_PEAK = 0.2;

const pitch = note => 440 * 2 ** ((note - 69) / 12); // MIDI note number to Hz
const hiss = () => Math.random() * 2 - 1;

// An original tune in the style of a fast circus march: 8 bars of 8 eighth
// notes. "-" holds the previous note.
const EIGHTH = 0.12;
const MELODY = `
  79 78 79 80 79 -  76 -    79 78 79 80 79 -  72 -
  77 76 77 78 77 -  74 -    77 76 77 78 77 -  71 -
  72 76 79 84 83 82 81 80   79 78 77 76 75 -  76 -
  74 76 77 79 83 81 79 77   76 -  79 -  84 -  -  -
`.trim().split(/\s+/);
const C_CHORD = { bass: [48, 43], chord: [60, 64, 67] };
const G_CHORD = { bass: [43, 50], chord: [59, 62, 65] };
const BARS = [C_CHORD, C_CHORD, G_CHORD, G_CHORD, C_CHORD, C_CHORD, G_CHORD, C_CHORD];

// A steam organ playing the march over an oom-pah backing.
function march(t) {
  const position = (t / EIGHTH) % MELODY.length;
  const step = Math.floor(position);

  let noteStart = step;
  while (MELODY[noteStart] === '-') noteStart--;
  const held = (position - noteStart) * EIGHTH;
  const phase = TAU * pitch(Number(MELODY[noteStart])) * held + 0.15 * Math.sin(TAU * 6 * t);
  const organ = Math.min(1, held / 0.01) * Math.exp(-2 * held)
    * (Math.sin(phase) + 0.4 * Math.sin(2 * phase) + 0.2 * Math.sin(3 * phase));

  const { bass, chord } = BARS[Math.floor(step / 8)];
  const beat = Math.floor((step % 8) / 2); // 0 and 2 are "oom", 1 and 3 are "pah"
  const since = (position % 2) * EIGHTH;
  const envelope = Math.min(1, since / 0.01) * Math.exp(-9 * since);
  const backing = beat % 2 === 0
    ? 1.2 * Math.tanh(2 * Math.sin(TAU * pitch(bass[beat / 2]) * since))
    : 0.4 * chord.reduce((sum, note) => sum + Math.sin(TAU * pitch(note) * since), 0);

  return 0.4 * organ + 0.35 * envelope * backing;
}

// Clowns: two horn honks, a slide whistle going up then down, and a "boing".
function clowns(t) {
  const beat = t % 4;
  const honk = since => since < 0 || since > 0.3 ? 0
    : Math.min(1, since / 0.01) * Math.exp(-3 * since) * Math.tanh(3 * Math.sin(TAU * 260 * since - 6 * since));
  if (beat < 0.9) return honk(beat) + honk(beat - 0.4);
  if (beat >= 1 && beat < 2.4) {
    // Pitch sweeps 500 Hz -> 1700 Hz -> 500 Hz; the phase is its integral.
    const since = beat - 1;
    const sweep = 1100 * since - (600 * 1.4 / TAU) * Math.sin(TAU * since / 1.4);
    return 0.6 * Math.sin(Math.PI * since / 1.4) * Math.sin(TAU * sweep);
  }
  if (beat >= 2.7 && beat < 3.7) {
    const since = beat - 2.7;
    return Math.exp(-4 * since) * Math.sin(TAU * 150 * since + 5 * Math.sin(TAU * 14 * since));
  }
  return 0;
}

// Ringmaster's big moment: a building drum roll, a cymbal crash and "ta-da!".
function drumRoll(t) {
  const beat = t % 6;
  if (beat < 2.8) {
    const stroke = (beat * 22) % 1;
    return (0.25 + 0.55 * beat / 2.8) * Math.exp(-4 * stroke) * hiss();
  }
  if (beat < 3) return 0;
  const since = beat - 3;
  const crash = 0.35 * Math.exp(-2.5 * since) * hiss();
  const brass = (start, length) => {
    const s = since - start;
    if (s < 0 || s > length) return 0;
    const envelope = Math.min(1, s / 0.02, (length - s) / 0.05);
    return envelope * [60, 64, 67, 72].reduce((sum, note) => sum + Math.tanh(2 * Math.sin(TAU * pitch(note) * s)), 0) / 4;
  };
  return crash + 0.6 * (brass(0, 0.15) + brass(0.22, 1.3));
}

// Audience: a murmur that swells into cheers, with scattered clapping.
function crowd() {
  let low = 0;
  let lower = 0;
  let clap = 0;
  return t => {
    const swell = 0.35 + 0.65 * Math.sin(Math.PI * (t % 8) / 8) ** 2;
    const white = hiss();
    low += 0.12 * (white - low); // two low-pass filters; their difference
    lower += 0.03 * (low - lower); // keeps the voice-like middle range
    if (Math.random() < 40 * swell / SAMPLE_RATE) clap = 1;
    clap *= 0.997;
    return swell * (2.2 * (low - lower) + 0.4 * clap * white);
  };
}

// Elephant: a rough trumpet call every three seconds.
function elephant(t) {
  const since = t % 3;
  if (since > 1.3) return 0;
  // Pitch arches 450 Hz -> 800 Hz -> 450 Hz; the phase is its integral.
  const sweep = 450 * since - (350 * 1.3 / Math.PI) * Math.cos(Math.PI * since / 1.3);
  const phase = TAU * sweep + 0.8 * Math.sin(TAU * 38 * t);
  return Math.sin(Math.PI * since / 1.3) ** 0.5 * (0.85 * Math.tanh(2.5 * Math.sin(phase)) + 0.15 * hiss());
}

// Carousel: a tinkling music box waltz that ignores the march's key and tempo.
const WALTZ = [90, 85, 82, 87, 85, 82, 89, 85, 80, 87, 84, 80];
function carousel(t) {
  const position = t / 0.17;
  const ring = offset => {
    // The current note plus the tails of the two before it.
    const step = Math.floor(position) - offset;
    if (step < 0) return 0;
    const since = (position - step) * 0.17;
    const frequency = pitch(WALTZ[step % WALTZ.length]);
    return Math.exp(-7 * since) * (Math.sin(TAU * frequency * since) + 0.3 * Math.sin(TAU * 2.76 * frequency * since));
  };
  return 0.7 * (ring(0) + ring(1) + ring(2));
}

// Laughing clown: "ha ha ha", falling in pitch, then again a little higher.
function laugh(t) {
  const beat = t % 1.8;
  const since = beat % 0.17;
  if (beat > 1.36 || since > 0.12) return 0;
  const base = (Math.floor(t / 1.8) % 2 ? 330 : 270) - 70 * Math.floor(beat / 0.17) / 8;
  const phase = TAU * (base * since - 200 * since * since);
  const voice = Math.sin(phase) + 0.8 * Math.sin(3 * phase) + 0.5 * Math.sin(4 * phase);
  return Math.sin(Math.PI * since / 0.12) * (0.4 * voice + 0.15 * hiss());
}

// Ringmaster: two blasts on a pea whistle, then two whip cracks.
function ringmaster(t) {
  const beat = t % 2.4;
  if (beat < 0.25 || (beat > 0.35 && beat < 0.9)) {
    return 0.7 * (0.65 + 0.35 * Math.sin(TAU * 32 * t)) * Math.sin(TAU * 2300 * t + 3 * Math.sin(TAU * 32 * t));
  }
  const crack = beat >= 1.8 ? beat - 1.8 : beat - 1.3;
  return crack < 0 ? 0 : Math.exp(-45 * crack) * hiss();
}

// Squeaky toys and popping balloons, at random moments.
function toys() {
  let start = -1;
  let isPop = false;
  let high = 0;
  return t => {
    const since = t - start;
    if (since > 0.22) {
      start = t;
      isPop = Math.random() < 0.3;
      high = 900 + 900 * Math.random();
      return 0;
    }
    if (isPop) return Math.exp(-60 * since) * hiss();
    if (since > 0.16) return 0;
    // Pitch arches up by 500 Hz and back; the phase is its integral.
    const sweep = high * since - (500 * 0.16 / Math.PI) * Math.cos(Math.PI * since / 0.16);
    return 0.8 * Math.sin(Math.PI * since / 0.16) * Math.tanh(2 * Math.sin(TAU * sweep));
  };
}

// Human cannonball: a rising whistle, then a boom.
function cannon(t) {
  const beat = t % 3.5;
  if (beat < 1.6) return 0.5 * (beat / 1.6) * Math.sin(TAU * (400 * beat + 450 * beat * beat));
  const since = beat - 1.6;
  const thump = Math.sin(TAU * (45 * since - 6 * Math.exp(-12 * since)));
  return 0.7 * Math.exp(-4 * since) * thump + 0.3 * Math.exp(-7 * since) * hiss();
}

// The circus. Each entry creates a function that maps time in seconds to a
// value between -1 and 1.
const noises = [
  () => march, () => clowns, () => drumRoll, crowd, () => elephant,
  () => carousel, () => laugh, () => ringmaster, toys, () => cannon,
];

// More bots than this would have nothing left to play.
const MAX_BOTS = noises.length;

function* frames(sounds) {
  for (let sample = 0; ; sample += FRAME_SAMPLES) {
    const frame = Buffer.alloc(FRAME_SAMPLES * 4);
    for (let i = 0; i < FRAME_SAMPLES; i++) {
      const t = (sample + i) / SAMPLE_RATE;
      let level = 0;
      for (const sound of sounds) level += Math.max(-1, Math.min(1, sound(t)));
      const value = Math.round(Math.max(-1, Math.min(1, level * SOUND_PEAK)) * 32767);
      frame.writeInt16LE(value, i * 4);
      frame.writeInt16LE(value, i * 4 + 2);
    }
    yield frame;
  }
}

// An endless stream of the sounds that bot number `index` out of `botCount`
// plays. Ten bots play one each; three bots play three or four each.
function createNoiseStream(index, botCount) {
  const sounds = noises.filter((_, i) => i % botCount === index).map(create => create());
  return Readable.from(frames(sounds), { objectMode: false });
}

module.exports = { createNoiseStream, MAX_BOTS, SOUND_PEAK };
