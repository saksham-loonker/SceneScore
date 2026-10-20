// Generate simple original instrumental pads for synthetic demo audio
// Uses only standard Buffer and no external libraries
const fs = require("fs");
const path = require("path");

function writeWav(fileName, durationSec, freq, gainFactor = 0.2) {
  const sampleRate = 44100;
  const numSamples = Math.floor(durationSec * sampleRate);
  const data = Buffer.alloc(numSamples * 2); // 16-bit mono
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    // Simple sine with gentle envelope
    const envelope = Math.min(1, t * 2) * Math.max(0, 1 - Math.max(0, t - durationSec + 1) / 1);
    const val = Math.sin(2 * Math.PI * freq * t) * envelope * gainFactor;
    const int16 = Math.max(-32768, Math.min(32767, Math.round(val * 32767)));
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
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28); // byte rate
  header.writeUInt16LE(2, 32); // block align
  header.writeUInt16LE(16, 34); // bits per sample
  header.write("data", 36);
  header.writeUInt32LE(data.length, 40);
  fs.mkdirSync(path.dirname(fileName) || ".", { recursive: true });
  fs.writeFileSync(fileName, Buffer.concat([header, data]));
  console.log("Generated", fileName, durationSec + "s");
}

const dir = path.resolve(__dirname, "../catalogue/demo-synthetic");
fs.mkdirSync(dir, { recursive: true });

// Documented synthesis algorithm: one sine wave with linear attack and release,
// different base frequencies per mood, 10-second duration, 16-bit 44.1kHz mono WAV.
const moods = [
  { name: "neutral", freq: 330, label: "neutral-pad.wav" },
  { name: "warm", freq: 440, label: "warm-pad.wav" },
  { name: "playful", freq: 660, label: "playful-pad.wav" },
  { name: "reflective", freq: 200, label: "reflective-pad.wav" },
  { name: "tense", freq: 220, label: "tense-pad.wav" },
  { name: "triumphant", freq: 880, label: "triumphant-pad.wav" },
  { name: "melancholy", freq: 250, label: "melancholy-pad.wav" },
];

moods.forEach((m) => writeWav(path.join(dir, m.label), 10, m.freq, 0.15));
console.log("Synthetic demo audio complete.");
