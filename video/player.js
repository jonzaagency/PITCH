/* Shared video player: scene timeline, ?at=T frame preview, ?t=T playback, ?rec=1 recording (see record.sh). */

const scenes = [...document.querySelectorAll('section')];
const END = Math.max(...scenes.map(s => +s.dataset.t + +s.dataset.len));
window.VIDEO_LENGTH = END;
let t0 = null, cur = null;
function show(t) {
  const s = scenes.find(x => t >= +x.dataset.t && t < +x.dataset.t + +x.dataset.len) || scenes[scenes.length - 1];
  if (s !== cur) { if (cur) cur.classList.remove('on'); cur = s; void s.offsetWidth; s.classList.add('on'); }
  const pg = document.getElementById('prog'); if (pg) pg.style.width = Math.min(100, t / END * 100) + '%';
  // drive every CSS animation from the video clock, so a hidden or busy tab still lands on the right frame
  const local = (t - +cur.dataset.t) * 1000;
  document.getAnimations().forEach(a => { if (a.playState !== 'paused') a.pause(); a.currentTime = local; });
}
function loop(now) { const t = (now - t0) / 1000; show(t); if (t < END + 0.5) { if (q.has('rec')) setTimeout(() => loop(performance.now()), 16); else requestAnimationFrame(loop); } else window.VIDEO_DONE = true; }
// Music: loops under the whole video and fades out at the end.
async function music(ctx, dest) {
  const buf = await ctx.decodeAudioData(await (await fetch('../src/music/groovy-saturday.m4a')).arrayBuffer());
  const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
  const g = ctx.createGain(); g.gain.value = 0.8;
  g.gain.setValueAtTime(0.8, ctx.currentTime + END - 3); g.gain.linearRampToValueAtTime(0, ctx.currentTime + END);
  src.connect(g); g.connect(dest); src.start();
}
window.play = async function (dest) {
  const ctx = new AudioContext(); await music(ctx, dest ? dest(ctx) : ctx.destination);
  await document.fonts.ready;
  t0 = performance.now() - (+q.get('from') || 0) * 1000; loop(performance.now());
};
const q = new URLSearchParams(location.search);
// ?at=T freezes the video at second T (for checking frames)
if (q.has('at')) { const T = +q.get('at'); show(T); requestAnimationFrame(() => show(T)); }
if (q.has('t')) { t0 = performance.now() - (+q.get('t')) * 1000; requestAnimationFrame(loop); }
if (q.has('rec')) (async () => {
  try {
    await document.fonts.ready;
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30, width: 1920, height: 1080 }, audio: false, preferCurrentTab: true });
    let audioDest;
    await new Promise(r => setTimeout(r, 500));
    const tracks = [...stream.getVideoTracks()];
    await window.play((ctx) => { audioDest = ctx.createMediaStreamDestination(); tracks.push(...audioDest.stream.getAudioTracks()); return audioDest; });
    const mt = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4'].find(m => MediaRecorder.isTypeSupported(m));
    const rec = new MediaRecorder(new MediaStream(tracks), { mimeType: mt, videoBitsPerSecond: 10e6, audioBitsPerSecond: 192e3 });
    const chunks = []; rec.ondataavailable = e => chunks.push(e.data);
    rec.onstop = async () => { await fetch('/raw.mp4', { method: 'POST', body: new Blob(chunks) }); await fetch('/log.txt', { method: 'POST', body: 'done ' + mt }); };
    rec.start(1000);
    const stopAt = q.has('len') ? performance.now() + +q.get('len') * 1000 : Infinity;
    const wait = () => (window.VIDEO_DONE || performance.now() > stopAt) ? (rec.stop(), fetch('/dbg.txt', { method: 'POST', body: JSON.stringify({ cur: cur && cur.id, w: innerWidth, h: innerHeight, vis: document.visibilityState, set: tracks[0].getSettings() }) })) : setTimeout(wait, 100); wait();
  } catch (e) { fetch('/log.txt', { method: 'POST', body: 'ERR ' + e }); }
})();
