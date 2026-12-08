// Generate original instrumental pads for synthetic demo audio.
// Pure additive synthesis, standard library only, deterministic output.
// Each pad is a warm, slowly-evolving multi-harmonic chord with a gentle
// attack/release envelope — musical enough to demo the app without any
// licensed or downloaded material.
const fs = require("fs");
const path = require("path");

const SAMPLE_RATE = 44100;

// Equal-tempered semitone offset from a base frequency.
const semi = (base, n) => base * Math.pow(2, n / 12);

// A pad = base frequency + a set of chord intervals (semitones) + relative gains.
// Lower, close intervals read as calm/heavy; wide, bright intervals read as
// playful/triumphant; suspended intervals read as reflective/tense.
const MOODS = [
  { name: "neutral", base: 261.63, intervals: [0, 7, 12], gains: [1, 0.7, 0.5], detune: 0.15, trem: 0.05 },
  { name: "warm", base: 293.66, intervals: [0, 4, 7, 11], gains: [1, 0.8, 0.6, 0.35], detune: 0.12, trem: 0.06 },
  { name: "playful", base: 329.63, intervals: [0, 4, 9, 12], gains: [1, 0.8, 0.6, 0.5], detune: 0.2, trem: 0.12 },
  { name: "reflective", base: 220.0, intervals: [0, 5, 7, 14], gains: [1, 0.7, 0.55, 0.3], detune: 0.1, trem: 0.04 },
  { name: "tense", base: 246.94, intervals: [0, 1, 6, 13], gains: [1, 0.6, 0.55, 0.3], detune: 0.25, trem: 0.1 },
  { name: "triumphant", base: 392.0, intervals: [0, 4, 7, 12, 16], gains: [1, 0.85, 0.7, 0.5, 0.3], detune: 0.18, trem: 0.1 },
  { name: "melancholy", base: 233.08, intervals: [0, 3, 7, 10], gains: [1, 0.75, 0.55, 0.3], detune: 0.12, trem: 0.05 },
];

function writePad(fileName, durationSec, mood) {
  const numSamples = Math.floor(durationSec * SAMPLE_RATE);
  const data = Buffer.alloc(numSamples * 2); // 16-bit mono

  // Pre-compute partials: each note contributes a fundamental + soft harmonics.
  const partials = [];
  for (let i = 0; i < mood.intervals.length; i++) {
    const freq = semi(mood.base, mood.intervals[i]);
    const gain = mood.gains[i];
    partials.push({ freq, gain: gain * 1.0, phase: 0 });
    partials.push({ freq: freq * 2, gain: gain * 0.28, phase: 1.1 });
    partials.push({ freq: freq * 3, gain: gain * 0.12, phase: 2.3 });
    // Slight detuned twin for width/movement.
    partials.push({ freq: freq * (1 + mood.detune / 1200), gain: gain * 0.4, phase: 0.6 });
  }

  const attack = 1.2;
  const release = 1.6;
  for (let i = 0; i < numSamples; i++) {
    const t = i / SAMPLE_RATE;
    // Smooth attack/release envelope (equal-power-ish cosine ramps).
    let env = 1;
    if (t < attack) env = 0.5 - 0.5 * Math.cos((t / attack) * Math.PI);
    else if (t > durationSec - release) env = 0.5 - 0.5 * Math.cos(((durationSec - t) / release) * Math.PI);
    // Slow tremolo for gentle motion.
    const trem = 1 - mood.trem + mood.trem * (0.5 + 0.5 * Math.sin(2 * Math.PI * 0.15 * t));

    let sample = 0;
    for (let p = 0; p < partials.length; p++) {
      const part = partials[p];
      sample += Math.sin(2 * Math.PI * part.freq * t + part.phase) * part.gain;
    }
    // Normalise partial sum and apply envelope + tremolo, keep headroom.
    sample = (sample / 6) * env * trem * 0.32;
    const int16 = Math.max(-32768, Math.min(32767, Math.round(sample * 32767)));
    data.writeInt16LE(int16, i * 2);
  }

  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16); // subchunk size
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(SAMPLE_RATE * 2, 28); // byte rate
  header.writeUInt16LE(2, 32); // block align
  header.writeUInt16LE(16, 34); // bits per sample
  header.write("data", 36);
  header.writeUInt32LE(data.length, 40);
  fs.mkdirSync(path.dirname(fileName) || ".", { recursive: true });
  fs.writeFileSync(fileName, Buffer.concat([header, data]));
  console.log("Generated", path.basename(fileName), durationSec + "s");
}

const dir = path.resolve(__dirname, "../catalogue/demo-synthetic");
fs.mkdirSync(dir, { recursive: true });

// Documented synthesis: additive multi-harmonic chord per mood, slow tremolo,
// cosine attack/release, 10-second duration, 16-bit 44.1kHz mono WAV.
for (const mood of MOODS) {
  writePad(path.join(dir, mood.name + "-pad.wav"), 10, mood);
}
console.log("Synthetic demo audio complete.");