// Circus noises for /trap, synthesized as 48 kHz 16-bit stereo PCM so there are no
// audio files to ship and the loudness is known exactly.
const { Readable } = require('node:stream');

const SAMPLE_RATE = 48000;
const FRAME_SAMPLES = 960; // 20 ms, the frame size Discord uses
const TAU = Math.PI * 2;

// Highest combined peak of all bots playing at once (1 = full scale). It is
// split between the bots, so adding more bots doesn't make the call louder.
const MAX_COMBINED_PEAK = 0.3;

const pitch = note => 440 * 2 ** ((note - 69) / 12); // MIDI note number to Hz
const hiss = () => Math.random() * 2 - 1;

// An original tune in the style of a fast circus march: 8 bars of 8 eighth
// notes. "-" holds the previous note.
const EIGHTH = 0.14;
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

// Elephant: a rough trumpet call every five seconds.
function elephant(t) {
  const since = t % 5;
  if (since > 1.3) return 0;
  // Pitch arches 450 Hz -> 800 Hz -> 450 Hz; the phase is its integral.
  const sweep = 450 * since - (350 * 1.3 / Math.PI) * Math.cos(Math.PI * since / 1.3);
  const phase = TAU * sweep + 0.8 * Math.sin(TAU * 38 * t);
  return Math.sin(Math.PI * since / 1.3) ** 0.5 * (0.85 * Math.tanh(2.5 * Math.sin(phase)) + 0.15 * hiss());
}

// Circus sounds, in the order the bots take them. Each entry creates a function
// that maps time in seconds to a value between -1 and 1.
const noises = [() => march, () => clowns, () => drumRoll, crowd, () => elephant];

function* frames(noise, peak) {
  for (let sample = 0; ; sample += FRAME_SAMPLES) {
    const frame = Buffer.alloc(FRAME_SAMPLES * 4);
    for (let i = 0; i < FRAME_SAMPLES; i++) {
      const level = Math.max(-1, Math.min(1, noise((sample + i) / SAMPLE_RATE)));
      const value = Math.round(level * peak * 32767);
      frame.writeInt16LE(value, i * 4);
      frame.writeInt16LE(value, i * 4 + 2);
    }
    yield frame;
  }
}

// An endless noise stream for bot number `index` out of `botCount`.
function createNoiseStream(index, botCount) {
  const noise = noises[index % noises.length]();
  return Readable.from(frames(noise, MAX_COMBINED_PEAK / botCount), { objectMode: false });
}

module.exports = { createNoiseStream, MAX_COMBINED_PEAK };
