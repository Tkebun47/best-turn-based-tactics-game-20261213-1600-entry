// Procedural WebAudio sound: every effect is synthesised from oscillators
// and filtered noise, so the game ships no audio files and makes no
// network requests. The context is created lazily on the first user
// gesture (browser autoplay rules) and stays silent in screenshot mode.

let context = null;
let masterGain = null;
let muted = false;

export function setMuted(value) {
  muted = value;
  if (masterGain) masterGain.gain.value = muted ? 0 : 0.5;
}

export function isMuted() {
  return muted;
}

export function unlockAudio() {
  if (context) {
    if (context.state === 'suspended') context.resume();
    return;
  }
  const AudioCtor = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtor) return;
  context = new AudioCtor();
  masterGain = context.createGain();
  masterGain.gain.value = muted ? 0 : 0.5;
  masterGain.connect(context.destination);
}

function tone({ freq, endFreq, type = 'sine', duration = 0.2, volume = 0.3, delay = 0 }) {
  if (!context || muted) return;
  const start = context.currentTime + delay;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(freq, start);
  if (endFreq) oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), start + duration);
  gain.gain.setValueAtTime(volume, start);
  gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
  oscillator.connect(gain).connect(masterGain);
  oscillator.start(start);
  oscillator.stop(start + duration + 0.02);
}

function noiseBurst({ duration = 0.2, volume = 0.25, filterFreq = 1200, delay = 0, type = 'lowpass' }) {
  if (!context || muted) return;
  const start = context.currentTime + delay;
  const frames = Math.max(1, Math.floor(context.sampleRate * duration));
  const buffer = context.createBuffer(1, frames, context.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < frames; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / frames);
  const source = context.createBufferSource();
  source.buffer = buffer;
  const filter = context.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = filterFreq;
  const gain = context.createGain();
  gain.gain.setValueAtTime(volume, start);
  gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
  source.connect(filter).connect(gain).connect(masterGain);
  source.start(start);
}

// One named effect per game event; main.js calls playSound('sword') etc.
const EFFECTS = {
  select() {
    tone({ freq: 660, endFreq: 880, type: 'triangle', duration: 0.09, volume: 0.16 });
  },
  step() {
    noiseBurst({ duration: 0.08, volume: 0.1, filterFreq: 500 });
  },
  sword() {
    noiseBurst({ duration: 0.16, volume: 0.3, filterFreq: 3200, type: 'highpass' });
    tone({ freq: 220, endFreq: 90, type: 'sawtooth', duration: 0.14, volume: 0.12 });
  },
  arrow() {
    noiseBurst({ duration: 0.22, volume: 0.16, filterFreq: 2400, type: 'bandpass' });
    tone({ freq: 1200, endFreq: 500, type: 'sine', duration: 0.18, volume: 0.08 });
  },
  fire() {
    noiseBurst({ duration: 0.45, volume: 0.32, filterFreq: 900 });
    tone({ freq: 160, endFreq: 60, type: 'sawtooth', duration: 0.4, volume: 0.14 });
  },
  ice() {
    tone({ freq: 1560, endFreq: 2100, type: 'triangle', duration: 0.25, volume: 0.14 });
    noiseBurst({ duration: 0.2, volume: 0.1, filterFreq: 5000, type: 'highpass' });
  },
  heal() {
    [523, 659, 784].forEach((freq, i) =>
      tone({ freq, type: 'sine', duration: 0.35, volume: 0.16, delay: i * 0.09 }),
    );
  },
  hurt() {
    tone({ freq: 180, endFreq: 70, type: 'square', duration: 0.16, volume: 0.14 });
  },
  miss() {
    noiseBurst({ duration: 0.14, volume: 0.1, filterFreq: 1800, type: 'bandpass' });
  },
  death() {
    tone({ freq: 320, endFreq: 40, type: 'sawtooth', duration: 0.55, volume: 0.2 });
    noiseBurst({ duration: 0.4, volume: 0.14, filterFreq: 700 });
  },
  turnHorn() {
    tone({ freq: 392, type: 'triangle', duration: 0.28, volume: 0.2 });
    tone({ freq: 587, type: 'triangle', duration: 0.4, volume: 0.2, delay: 0.16 });
  },
  enemyHorn() {
    tone({ freq: 196, type: 'sawtooth', duration: 0.4, volume: 0.14 });
    tone({ freq: 185, type: 'sawtooth', duration: 0.55, volume: 0.14, delay: 0.2 });
  },
  victory() {
    [523, 659, 784, 1046].forEach((freq, i) =>
      tone({ freq, type: 'triangle', duration: 0.55, volume: 0.22, delay: i * 0.16 }),
    );
  },
  defeat() {
    [392, 330, 262, 196].forEach((freq, i) =>
      tone({ freq, type: 'triangle', duration: 0.6, volume: 0.2, delay: i * 0.22 }),
    );
  },
};

export function playSound(name) {
  const effect = EFFECTS[name];
  if (effect) effect();
}
