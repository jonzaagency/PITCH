/* P!TCH narrator: short recorded host lines on the TV at big moments.
 * Files live in docs/vox/ (copied there by build.js from src/vox/).
 *   U.narrator.say(line, opts)   queue a line (opts.delay ms, opts.drop: skip it if something is already queued)
 *   U.narrator.clear()           forget anything still queued (a phase moved on)
 *   U.narrator.isOn(), U.narrator.setOn(bool) */
(function (P) {
  const U = P.ui;

  // lines with two recorded takes pick one at random so they don't get stale
  const LINES = {
    welcome: ['welcome'], newround: ['newround'], lab: ['lab'], pitch: ['pitch1', 'pitch2'], close: ['close'],
    scoring: ['scoring'], money: ['money'], thirty: ['thirty'], timeup: ['timeup'], betslocked: ['betslocked'],
    screw: ['screw1', 'screw2'], nailed: ['nailed'], missed: ['missed'], secret: ['secret'], objection: ['objection'],
    fire: ['fire'], nepo: ['nepo'], sold: ['sold1', 'sold2'], nosale: ['nosale'], bank: ['bank'],
    tiny: ['nextround'], topseller: ['topseller'], goodbye: ['goodbye']
  };
  const GAP_MS = 250; // breath between queued lines
  const MAX_QUEUE = 3;

  const buffers = {}, loading = {};
  const queue = [];
  let playing = null, timer = null;
  let on = U.store.get('pitch.narrator', true) !== false;

  function ctx() { return U.audioCtx(); }
  function load(file) {
    const c = ctx();
    if (!c || buffers[file] || loading[file]) return loading[file] || Promise.resolve(buffers[file]);
    loading[file] = fetch('vox/' + file + '.m4a')
      .then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
      .then((data) => new Promise((ok, bad) => c.decodeAudioData(data, ok, bad)))
      .then((buf) => { buffers[file] = buf; loading[file] = null; return buf; })
      .catch(() => { loading[file] = null; return null; }); // offline copy or blocked: stay quiet
    return loading[file];
  }
  /** Fetch every line once audio is unlocked, so the first SCREW! isn't late. */
  function preload() { Object.keys(LINES).forEach((k) => LINES[k].forEach(load)); }

  function next() {
    timer = null;
    if (playing || !queue.length) return;
    const item = queue.shift();
    const wait = item.at - Date.now();
    if (wait > 0) { queue.unshift(item); timer = setTimeout(next, wait); return; }
    const c = ctx();
    if (!c || !on || U.muted) { queue.length = 0; return; }
    playing = 'loading'; // hold the queue while the file loads
    load(item.file).then((buf) => {
      if (!buf || !on || U.muted) { playing = null; setTimeout(next, 0); return; }
      if (c.state === 'suspended') c.resume();
      const src = c.createBufferSource(), g = c.createGain();
      g.gain.value = 1;
      src.buffer = buf; src.connect(g); g.connect(c.destination);
      playing = src;
      if (U.music && U.music.voice) U.music.voice(true);
      src.onended = () => {
        if (playing === src) playing = null;
        if (U.music && U.music.voice) U.music.voice(false);
        timer = setTimeout(next, GAP_MS);
      };
      src.start();
    });
  }

  U.narrator = {
    say(line, opts) {
      const takes = LINES[line];
      if (!takes || !on || U.muted || !ctx()) return;
      opts = opts || {};
      if (opts.drop && (playing || queue.length)) return;
      if (queue.length >= MAX_QUEUE) return;
      queue.push({ file: takes[Math.floor(Math.random() * takes.length)], at: Date.now() + (opts.delay || 0) });
      if (!playing && !timer) next();
    },
    clear() { queue.length = 0; if (timer && !playing) { clearTimeout(timer); timer = null; } },
    preload,
    isOn: () => on,
    setOn(v) { on = !!v; U.store.set('pitch.narrator', on); if (!on) { queue.length = 0; if (playing && playing.stop) { try { playing.stop(); } catch (e) { /* done */ } } } }
  };
})(window.PITCH = window.PITCH || {});
