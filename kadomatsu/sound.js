// 効果音はすべてその場で合成（音声ファイルなし）
let ac, out, probe, noise, muted = false, hushed = false, dead = false, woke = 0, seenT = -1;
export const hush = v => { hushed = v; };
export const setMuted = m => { muted = m; if (out) out.gain.value = m ? 0 : .8; };
function build() {
  const C = self.AudioContext || self.webkitAudioContext; if (!C) return;
  try { ac?.close()?.catch?.(() => {}); } catch { /* すでに閉じている */ }
  ac = new C(); dead = false; seenT = -1; out = ac.createGain(); out.gain.value = muted ? 0 : .8;
  const lim = ac.createDynamicsCompressor(); out.connect(lim); lim.connect(ac.destination); probe = ac.createAnalyser(); probe.fftSize = 32; lim.connect(probe);
  noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}
const resume = () => { try { ac.resume?.()?.catch?.(() => {}); } catch { /* 次の操作でもう一度 */ } };
export function unlock(only) { if (!ac) { if (only) return; build(); woke = performance.now(); } if (ac) resume(); }
// スマホは電話・画面オフ・別アプリで音声が止まる。再開は「指を離した時」しか許されないので、そのたびに起こす
const wake = () => { if (!ac) return; if (dead) build(); if (ac.state !== 'running') { woke = performance.now(); resume(); } };
for (const t of ['pointerup', 'touchend', 'click', 'keydown']) addEventListener(t, wake, { capture: true, passive: true });
const hide = () => { if (ac?.state === 'running') try { ac.suspend().catch(() => {}); } catch { /* 何もしない */ } seenT = -1; };
document.addEventListener('visibilitychange', () => { if (document.hidden) hide(); else if (ac) resume(); });
addEventListener('pagehide', hide); addEventListener('pageshow', () => { if (ac) resume(); });
// 起こしても戻らない・動いているふりで止まっている・出力が壊れた → 次に指を離した時に作り直す
const peek = new Float32Array(32);
setInterval(() => {
  if (!ac || document.hidden) return; const now = performance.now();
  if (ac.state !== 'running') { if (woke && now - woke > 900) dead = true; return; }
  if (ac.currentTime === seenT) dead = true; seenT = ac.currentTime; woke = 0;
  probe.getFloatTimeDomainData?.(peek); if (peek.some(v => !Number.isFinite(v))) dead = true;
}, 700);
const rnd3 = (a, b) => a + Math.random() * (b - a);
const env = (v, a, d, t) => { const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + a); g.gain.exponentialRampToValueAtTime(.0001, t + a + d); g.connect(out); return g; };
function hiss(f0, f1, q, v, a, d, w = 0, type = 'bandpass') {
  const t = ac.currentTime + w, s = ac.createBufferSource(), f = ac.createBiquadFilter(); s.buffer = noise; s.loop = true;
  f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + a + d);
  const e = env(v, a, d, t); s.onended = () => e.disconnect(); s.connect(f).connect(e); s.start(t, Math.random() * .5); s.stop(t + a + d + .05);
}
function tone(f0, f1, v, d, w = 0, type = 'sine', a = .002) {
  const t = ac.currentTime + w, o = ac.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + d * .6);
  const e = env(v, a, d, t); o.onended = () => e.disconnect(); o.connect(e); o.start(t); o.stop(t + d + .05);
}
function koto(f, w, v = .4) { // Karplus–Strong の撥弦
  const sr = ac.sampleRate, n = sr * 1.8 | 0, b = ac.createBuffer(1, n, sr), d = b.getChannelData(0), p = Math.round(sr / f);
  for (let i = 0; i < n; i++) d[i] = i < p ? Math.random() * 2 - 1 : (d[i - p] + d[i - p + 1]) * .498;
  const s = ac.createBufferSource(), g = ac.createGain(); s.buffer = b; g.gain.value = v; s.onended = () => g.disconnect(); s.connect(g).connect(out); s.start(ac.currentTime + w);
}
const S = {
  whoosh() { hiss(900, 3800, 1.4, .3, .03, .13); },
  creak() { tone(210, 260, .06, .12, 0, 'triangle'); tone(290, 240, .05, .1, .09, 'triangle'); },
  drop() { hiss(500, 260, 1, .12, .05, .4); },
  cut(q) { const p = 1 + Math.random() * .06; hiss(5200, 1800, .8, .6, .001, .09); tone(1180 * p, 1080 * p, .4, .13); tone(2350 * p, 2200 * p, .16, .07); tone(520 * p, 470 * p, .4, .1); if (q > .95) { tone(3520, 3515, .16, .9, .03); tone(5274, 5270, .08, .7, .03); } },
  kon(p = 1) { tone(620 * p, 560 * p, .55, .2); tone(1500 * p, 1400 * p, .16, .07); hiss(2000, 700, 1, .2, .001, .05); },
  thud() { tone(120, 48, .8, .25); hiss(700, 200, .7, .4, .002, .2, 0, 'lowpass'); },
  don(w = 0, v = 1) { tone(110, 52, v, .7, w); tone(190, 90, v * .4, .2, w); hiss(500, 120, .7, v * .5, .002, .12, w, 'lowpass'); },
  ka(w = 0) { tone(900, 700, .25, .06, w, 'square'); },
  pop(i = 0) { tone(520 + i * 60, 760 + i * 60, .16, .08); },
  suzu(w = 0) { for (let i = 0; i < 9; i++) for (const f of [4100, 5300, 6700]) tone(f + Math.random() * 300, f, .035, .22, w + i * .055 + Math.random() * .02); },
  koto(up = true, n = 8) { const m = [293.7, 311.1, 392, 440, 466.2, 587.3, 622.3, 784, 880, 932.3, 1174.7]; for (let i = 0; i < n; i++) koto(m[up ? i : n - 1 - i], i * .085, .38); },
  heart() { tone(62, 44, .9, .16); tone(56, 40, .7, .2, .17); },
  still() { tone(880, 878, .07, 2.2); tone(1318, 1316, .04, 2, .05); }, // 斬れた瞬間の静けさ
  gong() { for (const [f, v] of [[58, .7], [87, .35], [131, .2], [196, .1], [311, .06]]) tone(f, f * .985, v, 3.2, 0, 'sine', .006); hiss(3000, 400, .5, .5, .004, 1.4); },
  rise() { hiss(200, 5200, 1.2, .22, 1.5, .25); tone(110, 440, .12, 1.7, 0, 'triangle', 1.2); },
  coin() { const f = rnd3(2300, 3300); tone(f, f * .997, .06, .35); tone(f * 1.52, f * 1.51, .035, .25, .012); },
  shu() { hiss(1200, 3600, 3, .05, .3, .2); },
  sad() { koto(311.1, 0); koto(293.7, .35); koto(220, .8); },
  boom(w = 0) { hiss(240, 60, .6, .8, .003, .8, w, 'lowpass'); hiss(5000, 2500, .5, .07, .1, .8, w + .12); },
  caw() { for (const w of [0, .42]) { tone(620, 470, .14, .26, w, 'sawtooth', .03); tone(660, 500, .1, .26, w, 'square', .03); } }
};
export const sfx = (n, ...a) => { if (ac && !muted && !hushed && (ac.state === 'running' || performance.now() - woke < 600)) try { S[n](...a); } catch { /* 音が出なくても遊べる */ } };
