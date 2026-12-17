/* P!TCH how-to-play walkthrough: a swipeable deck of picture cards, one idea per card.
 * Opens over any screen (home, TV lobby) with P.tutorial.open(). */
(function (P) {
  const U = P.ui, C = P.content;
  const esc = U.esc;

  // little pictures built from the game's own pieces
  const av = (name, color, role) => '<div class="tut-who"><span class="av av-lg" style="--c:' + color + '">' + esc(name[0]) + '</span><b>' + esc(name) + '</b><span class="role-badge rb-' + role + '">' + esc(U.roleName(role)) + '</span></div>';
  const phone = (inner) => '<div class="tut-phone"><div class="tut-notch"></div>' + inner + '</div>';
  const bubble = (who, text, side) => '<div class="tut-bubble ' + (side || '') + '"><b>' + esc(who) + '</b>' + esc(text) + '</div>';

  const SLIDES = [
    { title: 'Welcome to P!TCH', art: () => U.logo('tut-logo'),
      lines: ['One player is the <b>Peddler</b>. You have a brilliant product design, but before you can bring it to market, the <b>Investors</b> say you have to <b>P!TCH</b> it to randomly chosen <b>Prospects</b> and win them over.', 'Everyone else plays on their phone as either a <b>Prospect</b>, the person being sold to, or an <b>Investor</b>, the person giving their money away. <b>Most money at the end wins.</b>'] },
    { title: 'Who’s who', art: () => '<div class="tut-row">' + av('Peddler', '#f0c35a', 'peddler') + av('Prospect', '#8d98f2', 'prospect') + av('Investor', '#82d69c', 'phil') + '</div>',
      lines: ['<b>Peddler:</b> invents, asks questions, pitches.', '<b>Prospect (one per round):</b> keeps their own first name and plays a brand-new character.', '<b>Investors (everyone else)</b> split in half: <b>Scorers</b> award money for what the Peddler learns and score the pitch; <b>Screwers</b> send SCREW!s and challenges.', 'Roles change every round. Before each round, the host can shuffle the table or tap a player to swap roles.'] },
    { title: '1 · Creation Lab', art: () => '<div class="tut-row tut-cards"><div class="deck deck-item"><span class="deck-k">Item</span><span class="deck-t">Hot tub</span></div><span class="tut-plus">+</span><div class="deck deck-func"><span class="deck-k">Function</span><span class="deck-t">Plays smooth jazz</span></div></div><p class="tut-result">= The Jazz-uzzi 3000</p>',
      lines: ['The Peddler picks an <b>Item</b> and a <b>Function</b>, names it and sketches it.', 'The Prospect draws their character. Their <b>fun fact is tied to the product</b>.'] },
    { title: '2 · The Pitch', art: () => '<div class="tut-chat">' + bubble('Prospect', 'I was a lifeguard, you know. Summer of ’94.', 'right') + bubble('Peddler', 'Why did you stop lifeguarding?') + bubble('Prospect', 'Oh, I just… rest my eyes near water.', 'right') + bubble('Peddler', 'I bet you napped on the job!') + '</div>' +
        phone('<div class="tut-btn mint">✓ Job: Lifeguard</div><div class="price-tag tut-tag"><span>Peddler</span><b>+$5</b></div>'),
      lines: ['Five minutes to <b>get to know the Prospect and sell to them</b>, all at once.', 'The Peddler only sees a first name and fun fact. Each hidden fact they find out (age, relationship, family, job, wants, worries) gets ticked off by the <b>Scorers: +$5</b>.'] },
    { title: 'SCREW!', art: () => '<div class="tut-row">' + U.screwIcon('tut-screw') + '</div>',
      lines: ['The Prospect can <b>SCREW!</b> the Peddler once, and the <b>Screwers</b> can vote SCREW!s onto them too: 15 seconds to answer, then the Screwers vote.', 'Screwers also send the Prospect <b>secret challenges</b> (“answer in a British accent”). Pull it off without the Peddler noticing: <b>+$10</b>.'] },
    { title: '3 · Objections + Close', art: () => '<div class="tut-objection"><span class="eyebrow">The Investors object!</span>“I object! My dog would hate this.”</div><div class="tut-chat">' + bubble('Peddler', 'It has a dog-calming mode. So, can I count you in today?') + '</div>',
      lines: ['<b>Every Investor votes</b> on the objection the Prospect has to raise. Most votes wins; ties are picked at random.', 'The Prospect says it in character. The Peddler <b>defends it</b> and <b>asks for the sale</b>.'] },
    { title: 'Bet + react', art: () => phone('<div class="tut-bet"><span class="tut-bet-q">Will they buy?</span><div class="tut-row"><span class="tut-btn mint">🤝 SOLD</span><span class="tut-btn red">🙅 NO SALE</span></div></div><div class="tut-reacts">🔥 😂 💸 🙄</div>') + '<div class="tut-hype"><span>HYPE</span><i></i></div>',
      lines: ['Every Investor can <b>bet</b> before the pitch ends: will the Prospect buy, <b>SOLD</b> or <b>NO SALE</b>? Each bet adds $50 to the pot, and the right calls split it.', 'During the pitch, Investors tap <b>🔥 😂 💸 🙄</b>. They fly across the big screen and fill the <b>hype meter</b> (🙄 drains it). Max it out and the Peddler gets <b>+$10</b>.'] },
    { title: 'How Scorers score', art: () => '<div class="tut-anchors">' + C.scoreAnchors.map((a, k) =>
        '<div class="tut-anchor a' + k + '"><b>$' + a.min + '–$' + a.max + '</b><span><strong>' + esc(a.name) + '</strong> ' + esc(a.desc) + '</span></div>').join('') + '</div>',
      lines: ['Scorers score <b>three categories</b>: The Invention, The Pitch and The Close.', 'Use the same scale for each one. Your phone shows the band as you slide.'] },
    { title: '4 · Money Reveal', art: () => '<div class="tut-bars">' + ['The Invention', 'The Pitch', 'The Close'].map((n, i) => '<div class="bar-row" style="--d:' + (0.2 * i) + 's"><span class="bar-name">' + n + '</span><span class="bar"><i style="--w:' + [80, 60, 90][i] + '%"></i></span></div>').join('') + '</div><div class="price-tag big-tag"><span>Peddler earns</span><b>$125</b></div>',
      lines: ['Scorers score three categories, $0–$50 each.', 'The Peddler earns the average plus <b>$5 per fact</b> (and <b>+$10</b> if the hype meter maxed). Investors who called <b>SOLD</b> or <b>NO SALE</b> right split the betting pot.'] },
    { title: 'Your phone shows the way', art: () => phone('<div class="tut-coach"><b>The Pitch, step by step</b><ol><li>Get to know them</li><li>Learn the facts</li><li>Sell it</li></ol></div><div class="tut-btn gold">I’m done pitching</div>'),
      lines: ['Every phone shows <b>your next step</b>.', 'The Peddler gets a game plan, paid <b>hints</b> (−$10) and a <b>Move on</b> button.'] }
  ];

  let el = null, i = 0, startX = null;

  function render() {
    const s = SLIDES[i];
    el.innerHTML = '<div class="tut" role="dialog" aria-modal="true" aria-label="How to play P!TCH">' +
      '<button class="tut-x" data-tut="close" aria-label="Close">✕</button>' +
      '<div class="tut-step">' + (i + 1) + ' / ' + SLIDES.length + '<button class="tut-vid" data-tut="video">▶ Watch the video</button></div>' +
      '<div class="tut-slide"><div class="tut-art">' + s.art() + '</div><h2>' + esc(s.title) + '</h2><ul class="tut-lines">' + s.lines.map((l) => '<li>' + l + '</li>').join('') + '</ul></div>' +
      '<div class="tut-dots">' + SLIDES.map((_, k) => '<button class="' + (k === i ? 'on' : '') + '" data-tut="go" data-k="' + k + '" aria-label="Card ' + (k + 1) + '"></button>').join('') + '</div>' +
      '<div class="tut-nav"><button class="btn ghost" data-tut="prev"' + (i === 0 ? ' disabled' : '') + '>‹ Back</button>' +
      (i < SLIDES.length - 1 ? '<button class="btn gold big" data-tut="next">Next ›</button>' : '<button class="btn gold big" data-tut="close">Let’s play!</button>') + '</div></div>';
  }
  function go(k) { i = Math.max(0, Math.min(SLIDES.length - 1, k)); render(); }
  function close() { if (el) { el.remove(); el = null; document.removeEventListener('keydown', onKey); } }
  function onKey(e) {
    if (el && el.classList.contains('vid-ov')) { if (e.key === 'Escape') close(); return; }
    if (e.key === 'ArrowRight') go(i + 1); else if (e.key === 'ArrowLeft') go(i - 1); else if (e.key === 'Escape') close();
  }

  P.tutorial = {
    count: SLIDES.length,
    open() {
      close();
      i = 0;
      el = document.createElement('div');
      el.className = 'overlay tut-ov';
      document.body.appendChild(el);
      el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-tut]');
        if (!b) { if (e.target === el) close(); return; }
        const a = b.dataset.tut;
        if (a === 'video') { close(); P.tutorial.video(); } else if (a === 'next') go(i + 1); else if (a === 'prev') go(i - 1); else if (a === 'go') go(Number(b.dataset.k)); else if (a === 'close') close();
      });
      // swipe left/right on phones
      el.addEventListener('pointerdown', (e) => { startX = e.clientX; });
      el.addEventListener('pointerup', (e) => { if (startX == null) return; const dx = e.clientX - startX; startX = null; if (Math.abs(dx) > 60) go(i + (dx < 0 ? 1 : -1)); });
      document.addEventListener('keydown', onKey);
      render();
    },
    close,
    /** The How to Play video, full screen with controls. */
    video() {
      close();
      const local = location.protocol.startsWith('http') && !P.config.artifact;
      const src = (local ? '' : P.config.pagesUrl) + 'media/how-to-play.mp4';
      el = document.createElement('div');
      el.className = 'overlay tut-ov vid-ov';
      el.innerHTML = '<div class="vid-box" role="dialog" aria-modal="true" aria-label="How to play P!TCH video">' +
        '<button class="tut-x" data-tut="close" aria-label="Close">✕</button>' +
        '<video src="' + esc(src) + '" controls autoplay playsinline preload="auto"></video>' +
        '<div class="vid-foot"><button class="btn ghost" data-tut="cards">See the picture cards</button><button class="btn gold" data-tut="close">Let’s play!</button></div></div>';
      document.body.appendChild(el);
      if (U.music) U.music.stop();
      el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-tut]');
        if (!b) { if (e.target === el) close(); return; }
        if (b.dataset.tut === 'cards') P.tutorial.open(); else close();
      });
      document.addEventListener('keydown', onKey);
    }
  };
})(window.PITCH = window.PITCH || {});
