// Alert sounds (a tone made in the page), notifications and the screen wake lock.
import { LIMITS } from './core.js';

let ctx = null, stopFlag = false, playing = false, onChange = () => {};
export const onPlayingChanged = (fn) => { onChange = fn; };

/** iOS only allows sound after a tap: call this from a tap handler. */
export function unlockAudio() {
  try {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state !== 'running') ctx.resume();
  } catch { /* no audio */ }
}
document.addEventListener('pointerdown', unlockAudio, { passive: true });

const hzFor = (setting, kind) => (setting.kind === 'tone' ? Math.min(Math.max(setting.toneHz, LIMITS.minTone), LIMITS.maxTone) : kind === 'tod' ? 880 : 660);

function beep(hz, seconds) {
  return new Promise((resolve) => {
    if (!ctx) return resolve();
    const osc = ctx.createOscillator(), gain = ctx.createGain(), t = ctx.currentTime;
    osc.frequency.value = hz; osc.type = 'sine';
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.6, t + 0.02);
    gain.gain.setValueAtTime(0.6, t + seconds - 0.05);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t); osc.stop(t + seconds + 0.02);
    osc.onended = resolve;
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Plays two short beeps `times` times, or until stop() when times is 0. */
export async function play(setting, kind) {
  stop();
  unlockAudio();
  stopFlag = false; playing = true; onChange(true);
  const hz = hzFor(setting, kind);
  let n = 0;
  while (!stopFlag && (setting.times === 0 || n < setting.times)) {
    await beep(hz, 0.3); if (stopFlag) break; await sleep(120);
    await beep(hz, 0.3); if (stopFlag) break; await sleep(700);
    n++;
    if (setting.times === 0 && n >= 60) break; // never longer than about a minute
  }
  playing = false; onChange(false);
}
export function stop() { stopFlag = true; }
export const isPlaying = () => playing;

export async function notify(title, body) {
  try {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) reg.showNotification(title, { body, tag: 'fsar-alert' }); else new Notification(title, { body });
  } catch { /* not available */ }
}
export async function askNotificationPermission() {
  try { if (typeof Notification !== 'undefined' && Notification.permission === 'default') await Notification.requestPermission(); } catch { /* ignore */ }
}

let lock = null;
/** Keeps the screen on while alerts are watching (the page can't run when the screen is off). */
export async function keepAwake(on) {
  try {
    if (!on) { if (lock) { await lock.release(); lock = null; } return; }
    if (lock || !('wakeLock' in navigator)) return;
    lock = await navigator.wakeLock.request('screen');
    lock.addEventListener('release', () => { lock = null; });
  } catch { lock = null; }
}
