// Noises for /trap, synthesized as 48 kHz 16-bit stereo PCM so there are no
// audio files to ship and the loudness is known exactly.
const { Readable } = require('node:stream');

const SAMPLE_RATE = 48000;
const FRAME_SAMPLES = 960; // 20 ms, the frame size Discord uses
const TAU = Math.PI * 2;

// Highest combined peak of all bots playing at once (1 = full scale). It is
// split between the bots, so adding more bots doesn't make the call louder.
const MAX_COMBINED_PEAK = 0.3;

// Each noise maps time in seconds to a value between -1 and 1.
const noises = [
  // Alarm clock: four short beeps, then a pause.
  t => {
    const beat = t % 1;
    return beat < 0.5 && beat % 0.125 < 0.07 ? Math.sin(TAU * 1000 * t) : 0;
  },
  // Mosquito: a thin whine that drifts up and down in pitch.
  t => {
    const phase = TAU * 620 * t + 45 * Math.sin(TAU * 0.4 * t);
    return 0.7 * Math.sin(phase) + 0.3 * Math.sin(3 * phase);
  },
  // Clown horn: two honks every two seconds.
  t => {
    const beat = t % 2;
    const start = beat < 0.5 ? 0 : 0.5;
    const since = beat - start;
    if (beat >= 1 || since > 0.35) return 0;
    const phase = TAU * (start ? 220 : 290) * since;
    return Math.exp(-3 * since) * Math.tanh(3 * Math.sin(phase));
  },
  // Dripping tap: a falling "bloop" at a slightly uneven pace.
  t => {
    const beat = t % 1.7;
    const since = beat < 0.9 ? beat : beat - 0.9;
    return Math.exp(-18 * since) * Math.sin(TAU * (900 * since + 1500 * since * since));
  },
  // Siren: slides between two pitches.
  t => Math.sin(TAU * 700 * t - 400 * Math.cos(TAU * 0.5 * t)),
];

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
  const noise = noises[index % noises.length];
  return Readable.from(frames(noise, MAX_COMBINED_PEAK / botCount), { objectMode: false });
}

module.exports = { createNoiseStream, MAX_COMBINED_PEAK };
