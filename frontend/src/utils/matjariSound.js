/**
 * Matjari Signature Sound Player ("Cha-Ching" Commercial Edition)
 *
 * يُشغّل الهوية الصوتية الأصلية لمنصة متجري (0.96s، نغمة "Cha-Ching" احترافية مملوكة تجارياً 100% لمتجري):
 * 1. يحاول تشغيل الملف الصوتي الأصلي المولّد خوارزمياً /sounds/matjari-signature.wav
 * 2. في حال تعذّر تحميل الملف (أوفلاين أو قيود المتصفح)، يُولّد نفس نغمة الـ Cha-Ching
 *    (نقرة العملات الميكانيكية + رنين جرس المبيعات المعدني المشرق E6/B6/E7) عبر Web Audio API فوراً.
 */

const SOUND_URL = '/sounds/matjari-signature.wav';
let cachedAudio = null;
let sharedAudioCtx = null;

function getAudioContext() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

export function synthesizeMatjariSignature() {
  const ctx = getAudioContext();
  if (!ctx) return false;

  const now = ctx.currentTime + 0.008;

  // 1. طبقة "Cha" (نقرة درج النقد المعدنية السريعة + نغمة تمهيدية خاطفة B5)
  try {
    if (typeof ctx.createBuffer === 'function' && typeof ctx.createBufferSource === 'function') {
      const sampleRate = ctx.sampleRate || 44100;
      const noiseLen = Math.floor(sampleRate * 0.065);
      const noiseBuffer = ctx.createBuffer(1, noiseLen, sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < noiseLen; i++) {
        const t = i / sampleRate;
        const burst = Math.exp(-t / 0.014) + (t > 0.022 ? 1.15 * Math.exp(-(t - 0.022) / 0.016) : 0);
        data[i] = (Math.random() * 2 - 1) * burst * 0.28;
      }
      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = noiseBuffer;

      if (typeof ctx.createBiquadFilter === 'function') {
        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(3400, now);
        filter.Q.setValueAtTime(1.8, now);
        noiseSrc.connect(filter);
        filter.connect(ctx.destination);
      } else {
        noiseSrc.connect(ctx.destination);
      }
      noiseSrc.start(now);
    }
  } catch {
    // تجاهل في بيئات الاختبار التي لا تدعم BufferSource الكامل
  }

  // 2. النغمات المعدنية لنقرة "Cha" ورنين الجرس المشرق "Ching!"
  const notes = [
    // نقرة "Cha" التمهيدية السريعة (B5 + توافقيات)
    { start: 0.004, freq: 987.77, duration: 0.075, gain: 0.24, type: 'triangle' },
    { start: 0.016, freq: 1975.53, duration: 0.055, gain: 0.14, type: 'sine' },
    // رنين الجرس "Ching!" (E6 + B6 + E7 + توافقيات الجرس المعدني غير الخطية)
    { start: 0.092, freq: 1318.51, duration: 0.78, gain: 0.34, type: 'sine' },
    { start: 0.095, freq: 1975.53, duration: 0.68, gain: 0.25, type: 'sine' },
    { start: 0.094, freq: 2637.02, duration: 0.52, gain: 0.17, type: 'sine' },
    { start: 0.092, freq: 3177.60, duration: 0.38, gain: 0.13, type: 'sine' },
    { start: 0.092, freq: 5274.04, duration: 0.18, gain: 0.09, type: 'sine' },
  ];

  notes.forEach(({ start, freq, duration, gain, type }) => {
    const osc = ctx.createOscillator();
    const harmonic = ctx.createOscillator();
    const noteGain = ctx.createGain();
    const harmonicGain = ctx.createGain();

    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, now + start);

    harmonic.type = 'triangle';
    harmonic.frequency.setValueAtTime(freq * 2, now + start);

    noteGain.gain.setValueAtTime(0.0001, now + start);
    noteGain.gain.linearRampToValueAtTime(gain, now + start + 0.003);
    noteGain.gain.exponentialRampToValueAtTime(0.0001, now + start + duration);

    harmonicGain.gain.setValueAtTime(0.0001, now + start);
    harmonicGain.gain.linearRampToValueAtTime(gain * 0.18, now + start + 0.0025);
    harmonicGain.gain.exponentialRampToValueAtTime(0.0001, now + start + duration * 0.4);

    osc.connect(noteGain);
    harmonic.connect(harmonicGain);
    harmonicGain.connect(noteGain);
    noteGain.connect(ctx.destination);

    osc.start(now + start);
    harmonic.start(now + start);
    osc.stop(now + start + duration + 0.02);
    harmonic.stop(now + start + duration + 0.02);
  });

  return true;
}

export async function playMatjariSignatureSound() {
  try {
    if (!cachedAudio) {
      cachedAudio = new Audio(SOUND_URL);
      cachedAudio.preload = 'auto';
      cachedAudio.volume = 0.92;
    }
    cachedAudio.currentTime = 0;
    await cachedAudio.play();
    return true;
  } catch {
    return synthesizeMatjariSignature();
  }
}

export function unlockMatjariAudio() {
  try {
    getAudioContext();
  } catch {
    // تجاهل في المتصفحات التي لا تدعم Web Audio
  }
}
