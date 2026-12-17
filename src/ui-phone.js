/* P!TCH the phone controller. One per player. Sends actions, renders the private view. */
(function (P) {
  const U = P.ui, E = P.engine, C = P.content;
  const esc = U.esc;

  function create(root, opts) {
    // opts: send(action), profile, onProfile(profile), onLeave(), practice
    const st = { pub: null, priv: null, recvAt: Date.now(), assets: {}, drafts: {}, pads: {}, confirm: null, host: true, conn: 'online', lastErr: 0, sent: {}, tab: null, chooser: null, cardIdx: 0 };
    const send = (a) => opts.send(a);
    const draft = (k, d) => (k in st.drafts ? st.drafts[k] : d);

    // ---------- drawing pads (kept alive across re-renders) ----------
    function pad(key, kind) {
      if (!st.pads[key]) {
        let tmr = null;
        st.pads[key] = new U.DrawPad({
          onChange: (p) => { clearTimeout(tmr); tmr = setTimeout(() => sendDrawing(key), 2500); }
        });
        st.pads[key].kind = kind;
      }
      return st.pads[key];
    }
    function sendDrawing(key) {
      const p = st.pads[key];
      if (!p || !p.dirty) return;
      p.dirty = false;
      send({ type: 'drawing', data: p.export() });
    }
    function mountPads() {
      root.querySelectorAll('[data-pad]').forEach((host) => {
        const p = st.pads[host.getAttribute('data-pad')];
        if (p && p.el.parentNode !== host) { host.innerHTML = ''; host.appendChild(p.el); }
      });
    }

    // ---------- small pieces ----------
    const roleBadge = (r) => r ? '<span class="role-badge rb-' + r + '">' + esc(U.roleName(r)) + '</span>' : '';
    function header() {
      const p = st.priv, v = st.pub;
      const t = v && v.timer ? (v.timer.screw || v.timer.main) : null;
      return '<header class="ph-top">' + (p ? U.avatar(p) + '<span class="ph-name">' + esc(p.name) + '</span>' + (p.role === 'phil' && p.crew ? '<span class="role-badge rb-phil crew-badge">' + esc(crewName(p.crew)) + '</span>' : roleBadge(p.role)) : U.wordmark()) +
        '<span class="grow"></span>' + (t ? U.timerHTML(t, st.recvAt, 'ph-timer') : '') +
        (p ? '<span class="cash" title="Available cash">' + U.money(p.wallet.cash) + '</span>' : '') + '</header>';
    }
    function banners() {
      let b = '';
      if (st.conn !== 'online') b += '<div class="banner warn">Reconnecting…</div>';
      else if (!st.host) b += '<div class="banner warn">Waiting for the Host’s screen to come back…</div>';
      if (st.pub && st.pub.hostPaused) b += '<div class="banner">Paused by the Host</div>';
      return b;
    }
    function card(kind, label, text, act, idx, on) {
      return '<button class="deck deck-' + kind + (on ? ' on' : '') + '" data-act="' + act + '" data-deck="' + kind + '" data-idx="' + idx + '"><span class="deck-k">' + label + '</span><span class="deck-t">' + esc(text) + '</span>' + (on ? '<span class="pick">Picked</span>' : '') + '</button>';
    }
    /** The Prospect's whole character on one screen: name, fun fact, opening line, each hidden fact as one row
     *  (tap a row for a line to say), and one answering tip. Facts the Peddler found are ticked. */
    function charSheet() {
      const p = st.priv, pr = p.profile, got = p.learned || {};
      if (!pr) return '';
      const ph = st.pub.phase, openTip = st.tipOpen;
      const tipIdx = (st.pub.round ? st.pub.round.n : 0) % C.answerTips.length;
      const rows = C.detailFields.map((f) => {
        const on = openTip === f.id, found = !!got[f.id], tip = C.detailTips[f.id] || { tips: [] };
        return '<button type="button" class="sh-row' + (found ? ' got' : '') + (on ? ' open' : '') + '" data-act="tip" data-f="' + f.id + '" aria-expanded="' + on + '">' +
          '<span class="sh-k">' + esc(C.detailShort[f.id] || f.name) + '</span><span class="sh-v">' + esc(C.detailText(f.id, pr)) + '</span>' +
          '<span class="sh-s">' + (found ? '✓' : on ? '−' : '?') + '</span></button>' +
          (on ? '<div class="sh-tip">' + (tip.q ? '<p class="sh-q">If they ask <i>“' + esc(tip.q) + '”</i></p>' : '') +
            '<p class="sh-say"><b>Say something like:</b> “' + esc(C.sayLine(f.id, pr)) + '”</p>' +
            (tip.tips[0] ? '<p class="sh-hint">' + esc(tip.tips[0]) + '</p>' : '') + (found ? '<p class="ok">✓ The Peddler found this one.</p>' : '') + '</div>' : '');
      }).join('');
      return '<section class="sheet" data-key="sheet">' +
        '<div class="sh-who"><span class="eyebrow">You’re playing</span><h2>' + esc(pr.name) + '</h2>' +
        (pr.background ? '<p class="sh-fun"><b>Fun fact:</b> ' + esc(pr.background) + '</p>' : '<p class="story-wait">Your fun fact appears when the Peddler picks an Item.</p>') + '</div>' +
        (pr.opener && ['brief', 'lab', 'pitch'].indexOf(ph) >= 0 ? '<p class="sh-open"><b>Open with:</b> “' + esc(pr.opener) + '”</p>' : '') +
        '<p class="sh-label">Your hidden facts <span>· tap one for what to say</span></p><div class="sh-rows">' + rows + '</div>' +
        '<p class="sh-tipline">💡 ' + esc(C.answerTips[tipIdx]) + '</p></section>';
    }
    /** The Prospect's SCREW! cards, small: tap a title to see it and play it. */
    function screwChips(canPlay, why) {
      const p = st.priv;
      return '<section class="sc-chips"><div class="sec-head"><h3>Your SCREW! cards</h3><span class="muted">play one</span></div>' + (why ? '<p class="warn-text">' + esc(why) + '</p>' : '') +
        p.screws.map((c, i) => {
          const on = st.screwOpen === i;
          return '<div class="sc-chip' + (on ? ' open' : '') + '" data-key="sc-' + i + '"><button type="button" class="sc-t" data-act="screwOpen" data-idx="' + i + '">' + esc(c.t) + '<span>' + (on ? '−' : '+') + '</span></button>' +
            (on ? '<p>' + esc(c.d) + '</p>' + (canPlay ? confirmBtn('screw-' + i, 'Play this SCREW!', 'screw', { idx: i }, 'red') : '') : '') + '</div>';
        }).join('') + '</section>';
    }
    /** The Prospect's character as swipeable cards: who you are, one card per hidden detail (with how to play it),
     *  and tips. Details the Peddler already found out are marked. */
    function characterCards() {
      const p = st.priv, pr = p.profile, got = p.learned || {};
      if (!pr) return '';
      const cards = [];
      cards.push('<div class="ccard cc-who"><span class="eyebrow">You are</span><h2>' + esc(pr.name) + '</h2>' +
        (pr.background ? '<p class="cc-fun"><b>Fun fact</b> (everyone sees this)<br>' + esc(pr.background) + '</p>' : '<p class="story-wait"><b>Your fun fact is on the way.</b> It appears the moment the Peddler picks an Item.</p>') +
        (pr.opener ? '<div class="opener"><span class="lbl">Your opening line</span><p>“' + esc(pr.opener) + '”</p><span class="hint">Say it when the pitch starts.</span></div>' : '') +
        '<p class="cc-next">Swipe to see the details the Peddler has to find out →</p></div>');
      C.detailFields.forEach((f) => {
        const tip = C.detailTips[f.id] || { tips: [] };
        cards.push('<div class="ccard cc-detail' + (got[f.id] ? ' known' : '') + '"><span class="eyebrow">Hidden · ' + esc(f.name) + '</span>' +
          '<div class="cc-big">' + esc(C.detailText(f.id, pr)) + '</div>' +
          (got[f.id] ? '<p class="cc-known">✓ The Peddler found this out</p>' : '<p class="cc-worth">Worth +' + U.money(E.DETAIL_BONUS) + ' to the Peddler when they figure it out</p>') +
          (tip.q ? '<p class="cc-q">They might ask: <i>“' + esc(tip.q) + '”</i></p>' : '') +
          '<ul class="cc-tips">' + tip.tips.map((t) => '<li>' + esc(t) + '</li>').join('') + '</ul></div>');
      });
      cards.push('<div class="ccard cc-tipsc"><span class="eyebrow">How to be a great Prospect</span><ul class="cc-tips big">' +
        ['Answer questions, but make the Peddler work for it. One clue per question.', 'Stay in character the whole time: voice, attitude, opinions.',
          'Bring up your biggest objection, more than once.', 'Play your SCREW! card when the pitch gets comfortable.',
          'Investors can award you up to $25 for great role-play.'].map((t) => '<li>' + esc(t) + '</li>').join('') + '</ul></div>');
      const n = cards.length, idx = Math.min(st.cardIdx, n - 1);
      return '<div class="cards-wrap"><div class="cards-head"><span class="eyebrow">Your character · swipe</span><span class="cards-count">' + (idx + 1) + ' / ' + n + '</span></div>' +
        '<div class="swipe" data-swipe="1" data-key="swipe-' + (st.pub.round ? st.pub.round.n : 0) + '">' + cards.join('') + '</div>' +
        '<div class="cards-nav"><button type="button" class="btn ghost sm" data-act="cardGo" data-dir="-1" aria-label="Previous card"' + (idx ? '' : ' disabled') + '>‹</button>' +
        '<div class="dots">' + cards.map((_, i) => '<i class="' + (i === idx ? 'on' : '') + '"></i>').join('') + '</div>' +
        '<button type="button" class="btn ghost sm" data-act="cardGo" data-dir="1" aria-label="Next card"' + (idx < n - 1 ? '' : ' disabled') + '>›</button></div></div>';
    }
    /** Bottom of the Prospect's screen: what the Investors have ticked off so far (read-only). */
    function learnedList() {
      const got = st.priv.learned || {};
      const n = C.detailFields.filter((f) => got[f.id]).length;
      return '<section class="learn-list"><div class="sec-head"><h3>What has the Peddler learned?</h3><span class="muted">' + n + ' of ' + C.detailFields.length + ' · +' + U.money(n * E.DETAIL_BONUS) + '</span></div>' +
        '<p class="muted">The Investors tick these off as the Peddler finds them out.</p><ul class="learned-ro">' +
        C.detailFields.map((f) => '<li class="' + (got[f.id] ? 'on' : '') + '"><span>' + esc(f.name) + '</span><em>' + (got[f.id] ? '✓ Learned' : 'Not yet') + '</em></li>').join('') + '</ul></section>';
    }
    /** The Investors' main job during the pitch: award +$5 each time the Peddler learns a hidden fact. */
    function prospectFile() {
      const files = st.priv.prospectFiles;
      if (!files || !files.length) return '';
      const open = ['pitch', 'close'].indexOf(st.pub.phase) >= 0;
      return files.map((f) => {
        const n = f.details.filter((d) => f.learned[d.id]).length;
        return '<section class="pfile" data-key="pfile-' + esc(f.pid) + '"><div class="sec-head"><h3>' + esc(f.name) + '’s file</h3><span class="muted">' + n + ' of ' + f.details.length + ' · +' + U.money(n * E.DETAIL_BONUS) + '</span></div>' +
          '<p class="muted">' + (open ? 'Your job: listen. The moment the Peddler finds out one of these, tap it to award <b>+' + U.money(E.DETAIL_BONUS) + '</b>. It flips open on the big screen.' : 'Awards are closed.') + '</p>' +
          f.details.map((d) => '<button type="button" class="learn-row' + (f.learned[d.id] ? ' on' : '') + '" data-act="learned" data-target="' + esc(f.pid) + '" data-field="' + d.id + '" data-on="' + (f.learned[d.id] ? '0' : '1') + '" aria-pressed="' + !!f.learned[d.id] + '"' + (open ? '' : ' disabled') + '>' +
            '<span><small>' + esc(d.name) + '</small><b>' + esc(d.text) + '</b></span><em>' + (f.learned[d.id] ? '✓ Awarded' : '+' + U.money(E.DETAIL_BONUS)) + '</em></button>').join('') +
          (open ? '<p class="hint">Tapped by mistake? Tap it again to take it back.</p>' : '') + '</section>';
      }).join('');
    }
    function confirmBtn(key, label, act, data, cls) {
      const attrs = Object.keys(data || {}).map((k) => ' data-' + k + '="' + esc(data[k]) + '"').join('');
      if (st.confirm === key) return '<div class="confirm"><button class="btn ' + (cls || 'gold') + '" data-act="' + act + '"' + attrs + '>Yes, ' + esc(label.toLowerCase()) + '</button><button class="btn ghost" data-act="cancel">Cancel</button></div>';
      return '<button class="btn ' + (cls || 'gold') + '" data-act="ask" data-ck="' + esc(key) + '">' + esc(label) + '</button>';
    }
    function nepoCards() {
      const inv = st.priv.wallet.inventory;
      return Object.values(C.nepo).filter((c) => inv[c.id] > 0);
    }

    // ---------- shop + profile (between rounds) ----------
    function shop() {
      const w = st.priv.wallet;
      return '<section class="shop"><div class="sec-head"><h3>NEPO BABY! shop</h3><span class="muted">Available cash <b>' + U.money2(w.cash) + '</b></span></div>' +
        Object.values(C.nepo).map((c) => '<div class="nepo" data-key="nepo-' + c.id + '"><div><b>' + esc(c.name) + '</b><span class="price">' + U.money(c.price) + '</span><p>' + esc(c.effect) + '</p><p class="muted">Use: ' + esc(c.when) + ' · You own ' + w.inventory[c.id] + '</p></div>' +
          (w.cash >= c.price ? confirmBtn('buy-' + c.id, 'Buy', 'buy', { card: c.id }, 'violet') : '<button class="btn ghost" disabled>Need ' + U.money(c.price - w.cash) + ' more</button>') + '</div>').join('') +
        '<p class="hint">Power Cards are used when you are the Peddler, one per pitch. They never force a score or a sale.</p></section>';
    }
    function prefs() {
      const p = st.priv;
      return '<section><div class="sec-head"><h3>Roles I’m up for</h3></div><div class="prefs">' + E.ROLES.map((r) => '<label class="set-row toggle' + (p.excluded[r] ? ' dim' : '') + '"><span>' + U.roleName(r) +
        (p.excluded[r] ? ' <em class="muted">(Host turned off)</em>' : '') + '</span><input type="checkbox" id="pref-' + r + '" data-act="pref" data-role="' + r + '"' + (p.prefs[r] ? ' checked' : '') + '></label>').join('') + '</div></section>';
    }
    function wallet() {
      const w = st.priv.wallet, prof = opts.profile;
      return '<section class="wallet"><div class="sec-head"><h3>My wallet</h3></div><div class="w-grid"><div><span>Tonight</span><b>' + U.money2(st.priv.earned) + '</b></div><div><span>Available cash</span><b>' + U.money2(w.cash) +
        '</b></div><div><span>Career earnings</span><b>' + U.money2(w.career) + '</b></div></div>' +
        (prof && prof.inventions.length ? '<details><summary>My invention collection (' + prof.inventions.length + ')</summary><div class="coll">' + prof.inventions.map((x) => '<div class="coll-i">' + (x.image ? '<img alt="" src="' + x.image + '">' : '') + '<b>' + esc(x.name) + '</b><span class="muted">' + esc([x.item, x.func].filter(Boolean).join(' + ')) + ' · ' + U.money2(x.earned) + '</span></div>').join('') + '</div></details>' : '') + '</section>';
    }

    // ---------- screens ----------
    /** Role briefing: what this player does this round, as a short deck of cards to flip through
     *  (swipe, tap a card, or use the arrows). The Host can turn briefings off for veterans. */
    function briefScreen() {
      const v = st.pub, p = st.priv, r = v.round, t = v.settings.timers;
      const mm = (sec) => U.fmtTime(sec * 1000);
      const done = r.briefed && r.briefed[p.pid];
      const objCard = ['🙅', 'Pick the objection', 'In Objections + Close, every Investor votes on the objection the Prospect has to raise. Then watch the Peddler defend it.'];
      const betCards = [objCard, ['💰', 'Bet on it', 'Will the Prospect buy? Call <b>SOLD</b> or <b>NO SALE</b> before the pitch ends. The right calls split the pot.'], ['🔥', 'React live', 'Tap 🔥 😂 💸 🙄 during the pitch and they fly across the big screen and fill the hype meter. Max it out and the Peddler gets +$10. 🙄 drains it.']];
      const scoreCards = [['👀', 'Watch the Peddler', 'Your phone shows the Prospect’s hidden facts. Each one the Peddler finds out, tap it: <b>+$5</b> for them.']].concat(
        [['💯', 'Score the pitch', 'Three categories, <b>$0–$50</b> each: The Invention, The Pitch, The Close.'],
          ['🎭', 'Reward the Prospect', 'Give the Prospect up to <b>$25</b> for great role-play.']]);
      const screwCards = [['🔩', 'Vote SCREW! cards', 'Throw a curveball at the Peddler, up to ' + E.INV_SCREW_MAX + ' times. They get ' + t.screw + ' seconds to roll with it.'],
        ['🤫', 'Send secret challenges', 'Like “answer in a British accent.” Up to ' + E.CHALLENGE_MAX + ' per round, straight to the Prospect’s phone.'],
        ['⚖️', 'Judge them', 'Did the Peddler nail the SCREW!? Did the Prospect pull off the challenge? (+' + U.money(E.CHALLENGE_BONUS) + ' to them.)']];
      const decks = {
        peddler: [['🧪', 'Creation Lab · ' + mm(t.lab), 'Line up an <b>Item</b> and a <b>Function</b> on the reels (scroll, tap or spin), then name and sketch your invention.'],
          ['🎤', 'The Pitch · ' + mm(t.pitch), 'Get to know the Prospect and sell to them, all at once. You start with just their first name and a fun fact.'],
          ['💵', 'Facts pay', 'Every hidden fact you learn: <b>+$5</b>. Stuck? A 💡 hint costs <b>$10</b>.'],
          ['🔩', 'SCREW!', 'The Prospect (once) and the Screwers (up to ' + E.INV_SCREW_MAX + ') can interrupt. You get <b>' + t.screw + ' seconds</b> to roll with it.'],
          ['🤝', 'Objections + Close · ' + mm(t.close), 'The Investors vote on one objection for the Prospect to raise. Defend it, then clearly ask for the sale.'],
          ['🏆', 'Get paid', 'The Scorers rate you in three categories, <b>$0–$50</b> each. Investors are betting on whether you close the sale!'],
          ['🔥', 'Get the room going', 'Investors send live reactions. If they max out the <b>hype meter</b> on the big screen, you get <b>+$10</b>.']],
        prospect: [['🎭', 'Be yourself, with a twist', 'Same first name, brand-new life story. Your character sheet is below: tap a fact for a line to say.'],
          ['🧩', 'Make them work', 'Answer in character, one clue per question. Make the Peddler earn every fact.'],
          ['📱', 'Eyes up', 'Your phone only buzzes for a SCREW! card or a secret challenge (+' + U.money(E.CHALLENGE_BONUS) + ' if you pull it off).'],
          ['🙅', 'The objection', 'In the close, the Investors vote on an objection. It pops up on your phone: say it in character and make the Peddler defend it.']],
        philScore: [['🟢', 'You’re a Scorer', 'You handle the money. The Screwers handle the trouble.']].concat(scoreCards, betCards),
        philScrew: [['🔴', 'You’re a Screwer', 'Your job is trouble. The Scorers handle the money, so relax during scoring.']].concat(screwCards, betCards),
        phil: [['💼', 'You’re an Investor', 'This round you keep score <b>and</b> make trouble.']].concat(scoreCards.slice(0, 1), screwCards, scoreCards.slice(1), betCards,
          v.settings.trimOutliers && r.phils.length >= E.OUTLIER_MIN_CARDS ? [['⚖️', 'Score fairly', 'A scorecard way out of line with the room gets set aside.']] : [])
      };
      const deck = decks[p.role === 'phil' && p.crew === 'score' ? 'philScore' : p.role === 'phil' && p.crew === 'screw' ? 'philScrew' : p.role];
      if (!deck) return '<section class="hello"><h2>Sitting out this round</h2><p>Enjoy the show. You’ll be in the next one.</p></section>';
      const title = p.role === 'phil' ? (p.crew === 'score' ? 'a Scorer' : p.crew === 'screw' ? 'a Screwer' : 'an Investor') : { peddler: 'the Peddler', prospect: 'the Prospect' }[p.role];
      const n = deck.length, idx = Math.min(st.cardIdx, n - 1), tone = p.role === 'phil' ? 'crew-' + (p.crew || 'both') : 'rc-' + p.role;
      const cards = deck.map((c, i) => '<div class="ccard rcard ' + tone + '" data-act="cardGo" data-dir="' + (i < n - 1 ? 1 : 0) + '"><span class="rc-n">' + (i + 1) + ' / ' + n + '</span>' +
        '<div class="rc-icon">' + c[0] + '</div><h3>' + c[1] + '</h3><p>' + c[2] + '</p>' + (i < n - 1 ? '<span class="cc-next">Tap or swipe ›</span>' : '<span class="cc-next">That’s it!</span>') + '</div>');
      return '<section class="brief-card rb-bg-' + p.role + '"><span class="eyebrow">This round you are</span><h2>' + title + '</h2>' +
        '<div class="cards-wrap"><div class="swipe" data-swipe="1" data-key="brief-' + r.n + '">' + cards.join('') + '</div>' +
        '<div class="cards-nav"><button type="button" class="btn ghost sm" data-act="cardGo" data-dir="-1" aria-label="Previous card"' + (idx ? '' : ' disabled') + '>‹</button>' +
        '<div class="dots">' + deck.map((_, i) => '<i class="' + (i === idx ? 'on' : '') + '"></i>').join('') + '</div>' +
        '<button type="button" class="btn ghost sm" data-act="cardGo" data-dir="1" aria-label="Next card"' + (idx < n - 1 ? '' : ' disabled') + '>›</button></div></div>' +
        (done ? '<p class="ok center">Ready ✓ Waiting for the others…</p>' : '<button class="btn gold big" data-act="briefed">Got it</button>') + '</section>' +
        (p.role === 'prospect' && p.profile ? charSheet() : '');
    }

    function lobbyScreen() {
      return '<section class="hello"><h2>You’re in!</h2><p>Watch the big screen. The Host starts the game when everyone has joined.</p></section>' + prefs() + shop() + wallet();
    }
    function rolesScreen() {
      const v = st.pub, p = st.priv;
      let top = '';
      if (v.need && v.need.role !== 'players' && !p.excluded[v.need.role] && p.volunteer !== v.need.role) {
        top = '<section class="vol"><h3>Volunteer needed</h3><p>Nobody available opted in as <b>' + esc(U.roleName(v.need.role)) + '</b>. Want to play it this round?</p><button class="btn gold" data-act="volunteer" data-role="' + v.need.role + '">Volunteer as ' + esc(U.roleName(v.need.role)) + '</button></section>';
      }
      const nr = p.nextRole;
      return top + (nr ? '<section class="next-role rb-bg-' + nr + '"><span class="eyebrow">Next round you are</span><h2>' + (nr === 'sitout' ? 'Sitting out' : 'the ' + esc(U.roleName(nr))) + '</h2><p class="muted">The Host can still change this.</p></section>' : '') + shop() + prefs() + wallet();
    }

    // ---------- Price-is-Right style reels for the Peddler's Item and Function ----------
    // Two vertical reels side by side. Whatever sits in the centre band is the pick. Scroll or drag a reel,
    // tap a row, or spin it. Each reel repeats its six cards so it can spin through several loops.
    const REEL_ROW = 64, REEL_COPIES = 7, reelInit = new WeakSet();
    st.spin = {};
    const reelList = (deck) => (deck === 'item' ? st.priv.hand.items : st.priv.hand.functions);
    function reel(deck, list, locked) {
      const rows = [];
      for (let c = 0; c < REEL_COPIES; c++) list.forEach((t, i) => rows.push('<div class="reel-row" data-act="reelTap" data-deck="' + deck + '" data-i="' + (c * list.length + i) + '"><span>' + esc(t) + '</span></div>'));
      return '<div class="reel-col rc-' + deck + '"><div class="reel-k">' + (deck === 'item' ? 'Item' : 'Function') + '</div>' +
        '<div class="reel-win"><div class="reel" data-reel="' + deck + '" data-key="reel-' + deck + '-' + st.pub.round.n + '">' + rows.join('') + '</div><i class="reel-band"></i></div>' +
        '<button class="btn sm ' + (deck === 'item' ? 'gold' : 'sky') + '" data-act="spin" data-deck="' + deck + '"' + (locked ? ' disabled' : '') + '>🎡 Spin</button></div>';
    }
    function markMid(el) { const i = Math.round(el.scrollTop / REEL_ROW); for (let j = 0; j < el.children.length; j++) el.children[j].classList.toggle('mid', j === i); }
    /** Put each reel on the current pick the first time it appears, and keep the centre row lit after redraws. */
    function mountReels() {
      root.querySelectorAll('[data-reel]').forEach((el) => {
        if (!reelInit.has(el)) {
          reelInit.add(el);
          const deck = el.dataset.reel, n = reelList(deck).length, k = st.priv.invention[deck];
          el.scrollTop = (Math.floor(REEL_COPIES / 2) * n + (k == null ? Math.floor(Math.random() * n) : k)) * REEL_ROW;
        }
        markMid(el);
      });
    }
    /** A reel came to rest: re-centre it on the middle copy and send the pick. */
    function settle(el) {
      const deck = el.dataset.reel, n = reelList(deck).length, raw = Math.round(el.scrollTop / REEL_ROW), k = ((raw % n) + n) % n;
      const mid = Math.floor(REEL_COPIES / 2) * n + k;
      if (raw !== mid) { el.style.scrollSnapType = 'none'; el.scrollTop = mid * REEL_ROW; el.style.scrollSnapType = ''; }
      markMid(el);
      if (st.priv.labDone || st.priv.invention[deck] === k) return;
      st.priv.invention[deck] = k; // optimistic
      send({ type: 'invention', [deck]: k });
      if (navigator.vibrate) navigator.vibrate(30);
      render();
    }
    const el0 = (deck) => root.querySelector('[data-reel="' + deck + '"]');
    function spin(deck, delay) {
      const el = root.querySelector('[data-reel="' + deck + '"]');
      if (!el || st.spin[deck]) return;
      const n = reelList(deck).length, k = Math.floor(Math.random() * n), curK = ((Math.round(el.scrollTop / REEL_ROW) % n) + n) % n;
      const from = (n + curK) * REEL_ROW, to = (4 * n + k) * REEL_ROW, t0 = performance.now() + (delay || 0), dur = 2600;
      st.spin[deck] = true;
      el.style.scrollSnapType = 'none'; el.scrollTop = from;
      const step = (now) => {
        const x = Math.max(0, Math.min(1, (now - t0) / dur));
        el.scrollTop = from + (to - from) * (1 - Math.pow(1 - x, 3));
        markMid(el);
        if (x < 1) requestAnimationFrame(step);
        else { el.style.scrollSnapType = ''; delete st.spin[deck]; settle(el); }
      };
      requestAnimationFrame(step);
    }
    root.addEventListener('scroll', (e) => {
      const el = e.target;
      if (!el.dataset || !el.dataset.reel || st.spin[el.dataset.reel]) return;
      markMid(el);
      clearTimeout(el._settle); el._settle = setTimeout(() => settle(el), 180);
    }, true);

    function peddlerLab() {
      const p = st.priv, inv = p.invention, h = p.hand;
      const k = 'r' + st.pub.round.n;
      const name = draft(k + '-name', inv.name || ''), slogan = draft(k + '-slogan', inv.slogan || '');
      pad(k + '-sketch', 'sketch');
      let nepo = '';
      if (p.wallet.inventory.knowPeople > 0 && !st.pub.round.nepoUsed) {
        const r = st.pub.round;
        const pool = st.pub.players.filter((x) => x.connected && x.id !== p.pid && r.prospects.indexOf(x.id) < 0 && x.prefs.prospect && !x.excluded.prospect);
        nepo = '<section class="nepo-use"><h3>I KNOW PEOPLE</h3><p class="muted">Before the pitch, swap the Prospect for another player.</p>' +
          (st.chooser === 'know' ? '<label class="field"><span>Replace</span><select id="kp-out" data-draft="kp-out">' + r.prospects.map((id) => '<option value="' + esc(id) + '"' + (draft('kp-out', r.prospects[0]) === id ? ' selected' : '') + '>' + esc(r.profiles[id] ? r.profiles[id].name : '') + ' (' + esc(st.pub.players.find((x) => x.id === id).name) + ')</option>').join('') + '</select></label>' +
            '<label class="field"><span>With</span><select id="kp-in" data-draft="kp-in">' + pool.map((x) => '<option value="' + esc(x.id) + '"' + (draft('kp-in', pool[0] && pool[0].id) === x.id ? ' selected' : '') + '>' + esc(x.name) + '</option>').join('') + '</select></label>' +
            (pool.length ? '<button class="btn violet" data-act="knowGo">Make the call</button>' : '<p class="muted">Nobody else has opted in as a Prospect.</p>') + ' <button class="btn ghost" data-act="chooser" data-c="">Cancel</button>'
            : '<button class="btn violet" data-act="chooser" data-c="know">Use I KNOW PEOPLE</button>') + '</section>';
      }
      const busy = Object.keys(st.spin).length > 0, it = inv.item != null ? h.items[inv.item] : null, fn = inv.func != null ? h.functions[inv.func] : null;
      return '<section class="lab-steps"><h2>Creation Lab</h2><p class="muted">Scroll, tap or spin the reels to match an Item with a Function. Then name it and sketch how it works.</p>' +
        '<h4>1. Build your product</h4><div class="reels">' + reel('item', h.items, p.labDone) + reel('func', h.functions, p.labDone) + '</div>' +
        '<div class="combo">' + (it && fn ? '<b>' + esc(it) + '</b> that <i>' + esc(fn.charAt(0).toLowerCase() + fn.slice(1)) + '</i>' : '<span class="muted">Line them up in the middle band.</span>') + '</div>' +
        '<button class="btn violet surprise" data-act="surprise"' + (busy || p.labDone ? ' disabled' : '') + '>🎲 Surprise me: spin both</button>' +
        '<h4>2. Name it</h4><label class="field"><span>Product name</span><input id="inv-name" maxlength="40" data-draft="' + k + '-name" data-sync="name" value="' + esc(name) + '" placeholder="The Toast-o-Tron 3000" autocomplete="off"></label>' +
        '<label class="field"><span>Slogan (optional)</span><input id="inv-slogan" maxlength="90" data-draft="' + k + '-slogan" data-sync="slogan" value="' + esc(slogan) + '" placeholder="Breakfast, but smarter." autocomplete="off"></label>' +
        '<h4>3. Sketch it</h4><p class="muted">Show how it works. Talent is not judged; using the drawing in your pitch is.</p><div class="pad-host" data-keep="' + k + '-sketch" data-pad="' + k + '-sketch"></div>' +
        (p.labDone ? '<p class="ok center">Ready ✓ Waiting for the others…</p><button class="btn ghost" data-act="unready">Keep editing</button>' : '<button class="btn gold big" data-act="labDone">I’m ready</button>') + '</section>' + nepo;
    }

    function prospectLab() {
      const p = st.priv;
      const k = 'r' + st.pub.round.n;
      pad(k + '-portrait', 'portrait');
      return charSheet() +
        '<section><h3>Draw your character</h3><p class="muted">A playful portrait. It goes on the big screen.</p><div class="pad-host" data-keep="' + k + '-portrait" data-pad="' + k + '-portrait"></div>' +
        (p.labDone ? '<p class="ok center">Ready ✓</p>' : '<button class="btn gold big" data-act="labDone">I’m ready</button>') + '</section>' +
        screwChips(false, '');
    }

    /** Which Investor crew this phone is on: 'score', 'screw' or 'both'. */
    function crewName(c) { return { score: 'Scorer', screw: 'Screwer', both: 'Scorer + Screwer' }[c] || 'Investor'; }
    function philWait(text) {
      const j = st.priv.jobs || { score: true, screw: true };
      const job = j.score && j.screw ? 'You’re a <b>Scorer and a Screwer</b> this round: tick off facts, make trouble, then score.'
        : j.screw ? 'You’re a <b>Screwer</b>: vote SCREW! cards onto the Peddler and secret challenges onto the Prospect, then judge them. The Scorers handle the money.'
          : 'You’re a <b>Scorer</b>: tick off each fact the Peddler finds out, then score the pitch. The Screwers handle the trouble.';
      return '<section class="hello crew-' + esc(st.priv.crew || 'both') + '"><h2>' + text + '</h2><p>' + job + '</p></section>' + betBlock() + challengeVote() + objectBoard() + prospectFile() + investorMoves() + (j.score && st.pub.phase === 'close' ? scorecard(false) : ''); // the scorecard preview waits until the close, to keep the pitch simple
    }

    /** Investor bet: will the Prospect buy? Open until the close starts; the right calls split the pot. */
    function betBlock() {
      const v = st.pub, p = st.priv, r = v.round, b = r && r.bets;
      if (!b) return '';
      const pro = r.prospects.map((id) => (r.profiles[id] || {}).name || 'The Prospect').join(' and ');
      const pot = b.stake * Math.max(1, b.placed);
      if (!p.betOpen) {
        return '<section class="bet-box locked"><span class="eyebrow">Your bet</span><p class="bet-mine">' + (p.bet ? (p.bet === 'sold' ? '🤝 SOLD' : '🙅 NO SALE') + ' · locked' : 'You didn’t bet this round.') + '</p><p class="muted">Winners split the pot at the Money Reveal.</p></section>';
      }
      return '<section class="bet-box"><div class="sec-head"><h3>💰 Bet on it</h3><span class="muted">' + b.placed + ' of ' + b.of + ' in · pot ' + U.money(pot) + '</span></div>' +
        '<p class="muted">Will <b>' + esc(pro) + '</b> buy it? Everyone who bets adds ' + U.money(b.stake) + ' (on the house) to the pot. The right calls split it. Change your mind until the pitch ends.</p>' +
        '<div class="bet-btns"><button class="btn big ' + (p.bet === 'sold' ? 'mint on' : 'ghost') + '" data-act="bet" data-side="sold" aria-pressed="' + (p.bet === 'sold') + '">🤝 SOLD</button>' +
        '<button class="btn big ' + (p.bet === 'nosale' ? 'red on' : 'ghost') + '" data-act="bet" data-side="nosale" aria-pressed="' + (p.bet === 'nosale') + '">🙅 NO SALE</button></div></section>';
    }
    /** Live reaction buttons pinned to the bottom of an Investor's phone during the pitch and the close. */
    function reactBar() {
      const v = st.pub, p = st.priv;
      if (!v || !p || p.role !== 'phil' || ['pitch', 'close'].indexOf(v.phase) < 0) return '';
      return '<div class="react-bar" role="group" aria-label="Live reactions">' + E.REACTIONS.map((e) => '<button type="button" class="react-btn" data-act="react" data-e="' + e + '" aria-label="React ' + e + '">' + e + '</button>').join('') + '</div>';
    }

    /** A paid hint: the Prospect's opening question, hidden behind a button that costs $10 of this round's earnings. */
    function hintBox(id, pr) {
      if (pr.ask) return '<p class="try-q"><b>Hint:</b> try asking “' + esc(pr.ask) + '”</p>';
      if (st.confirm === 'hint-' + id) return '<div class="confirm hint-confirm"><span>Use a hint for −' + U.money(E.HINT_COST) + '?</span><button class="btn gold sm" data-act="hint" data-target="' + esc(id) + '">Yes, show it</button><button class="btn ghost sm" data-act="cancel">No</button></div>';
      return '<button class="btn ghost sm hint-btn" data-act="ask" data-ck="hint-' + esc(id) + '">💡 Hint · −' + U.money(E.HINT_COST) + '</button>';
    }
    /** Hint buttons for every Prospect (used during the close). */
    function hintList() {
      const r = st.pub.round;
      const open = r.prospects;
      if (!open.length) return '';
      return '<section class="hint-list-sec"><h3>Stuck? Hints</h3><p class="muted">A question to try on a Prospect. ' + U.money(E.HINT_COST) + ' off this round’s earnings.</p>' +
        open.map((id) => '<div class="hint-row" data-key="hr-' + esc(id) + '"><b>' + esc(r.profiles[id].name) + '</b>' + hintBox(id, r.profiles[id]) + '</div>').join('') + '</section>';
    }
    /** What the Peddler has learned about a Prospect so far: learned details filled in, the rest as "?". */
    function knownDetails(pr) {
      return '<p class="lbl learn-count">Learned ' + (pr.learned || 0) + ' of ' + C.detailFields.length + ' · +' + U.money((pr.learned || 0) * E.DETAIL_BONUS) + '</p><ul class="facts known">' +
        C.detailFields.map((f) => pr[f.id] != null ? '<li><b>' + esc(f.name) + '</b> ' + esc(C.detailText(f.id, pr)) + '</li>' : '<li class="unknown"><b>' + esc(f.name) + '</b> ?</li>').join('') + '</ul>';
    }
    /** The Peddler's step-by-step card for the current phase. Steps: { t: text, try: optional line, done: bool }. */
    function coach(title, steps) {
      return '<section class="coach"><h3>' + esc(title) + '</h3><ol>' + steps.map((s) =>
        '<li class="' + (s.done ? 'done' : '') + '"><span>' + s.t + '</span>' + (s.try ? '<em>Try: “' + esc(s.try) + '”</em>' : '') + '</li>').join('') + '</ol></section>';
    }
    function notes() {
      return '<section><h3>My notes</h3><textarea id="notes" rows="4" data-draft="notes" placeholder="Things you learned. Only you can see this.">' + esc(draft('notes', '')) + '</textarea></section>';
    }
    function playerName(id) { const x = st.pub.players.find((pl) => pl.id === id); return x ? x.name : 'Someone'; }
    function daddyUse() {
      const r = st.pub.round, p = st.priv;
      if (!(p.wallet.inventory.daddy > 0) || r.nepoUsed) return '';
      if (st.chooser !== 'daddy') return '<section class="nepo-use"><h3>DADDY MADE A CALL</h3><p class="muted">Make a Prospect do a brief, funny challenge.</p><button class="btn violet" data-act="chooser" data-c="daddy">Use it</button></section>';
      return '<section class="nepo-use"><h3>DADDY MADE A CALL</h3><p>Who gets the call?</p><div class="btn-col">' + r.prospects.map((id) => '<button class="btn violet" data-act="daddy" data-target="' + esc(id) + '">' + esc(r.profiles[id].name) + '</button>').join('') + '<button class="btn ghost" data-act="chooser" data-c="">Cancel</button></div></section>';
    }


    function peddlerPitch() {
      const v = st.pub, r = v.round, p = st.priv, inv = r.invention;
      let screw = '';
      if (r.activeScrew) {
        screw = '<section class="screw-live">' + U.screwIcon() + '<div class="screw-word">SCREW!</div><h3>' + esc(r.activeScrew.card.t) + '</h3><p>' + esc(r.activeScrew.card.d) + '</p><p class="muted">You have 15 seconds. The pitch clock is paused. The Investors vote on how you did.</p>' +
          '<div class="btn-row"><button class="btn gold" data-act="screwDone">I’m done responding</button>' +
          (p.wallet.inventory.notToday > 0 && !r.nepoUsed ? '<button class="btn violet big" data-act="notToday">Play NOT TODAY!</button>' : '') + '</div></section>';
      }
      const who = r.prospects.map((id) => r.profiles[id].name).join(' and ');
      const prospects = r.prospects.map((id) => {
        const pr = r.profiles[id];
        return '<section class="pros-card" data-key="pf-' + esc(id) + '"><h3>' + esc(pr.name) + ' <span class="muted played">' + esc(playerName(id)) + '</span></h3>' +
          '<p class="bg"><b>Fun fact:</b> ' + esc(pr.background) + '</p>' +
          hintBox(id, pr) +
          knownDetails(pr) + '</section>';
      }).join('');
      return screw + coach('The Pitch, step by step', [
        { t: 'Let ' + esc(who) + ' say their opening line.' },
        { t: 'Get to know them: age, relationship, family, job, what they want, what worries them. The Investors award <b>+' + U.money(E.DETAIL_BONUS) + '</b> for each one you learn.' },
        { t: 'Sell it, using what you learned. Point at your sketch on the big screen.', try: 'Meet ' + inv.name + '! It ' + String(inv.func).charAt(0).toLowerCase() + String(inv.func).slice(1) + '.' },
        { t: 'Got SCREW!ed? Answer it in 15 seconds, then tap “I’m done responding.”' },
        { t: 'Finished? Tap “I’m done pitching” below.' }
      ]) + prospects + '<section><h2>' + esc(inv.name) + '</h2>' + (inv.slogan ? '<p class="slogan">“' + esc(inv.slogan) + '”</p>' : '') +
        '<div class="hand">' + '<div class="deck deck-item"><span class="deck-k">Item</span><span class="deck-t">' + esc(inv.item) + '</span></div><div class="deck deck-func"><span class="deck-k">Function</span><span class="deck-t">' + esc(inv.func) + '</span></div></div>' +
        (!r.activeScrew ? confirmBtn('pdone', 'I’m done pitching', 'pitchDone', {}, 'ghost') : '') + '</section>' + daddyUse() + notes();
    }

    function prospectPitch() {
      const v = st.pub, r = v.round, p = st.priv;
      const t = v.timer.main;
      const remaining = t ? (t.running ? t.remaining - (Date.now() - st.recvAt) : t.remaining) : 0;
      if (p.screwPlayed) {
        const sv = (r.screwVotes || {})[p.pid], t = p.screwPlayed.tally;
        return charSheet() + '<section class="screw-live">' + U.screwIcon() + '<div class="screw-word">SCREW!</div><h3>You played ' + esc(p.screwPlayed.card.t) + '</h3><p>' + esc(p.screwPlayed.card.d) + '</p>' +
          (p.screwPlayed.result ? '<p class="muted">The table says: ' + esc({ done: 'they nailed it', missed: 'they missed it', split: 'split decision', cancelled: 'cancelled with NOT TODAY!' }[p.screwPlayed.result]) + (t ? ' (' + t.done + '–' + t.missed + ')' : '') + '</p>'
            : sv && sv.open ? '<p class="muted">The Investors are voting… ' + sv.n + ' of ' + sv.of + ' in</p>' : '') + '</section>';
      }
      let why = '';
      if (r.activeScrew) why = 'Another SCREW! is in progress.';
      else if (v.hostPaused) why = 'The game is paused.';
      else if (remaining <= E.SCREW_LOCKOUT_MS) why = 'Too late: no SCREW! in the final 10 seconds.';
      return charSheet() + screwChips(!why, why);
    }

    function prospectClose() {
      const p = st.priv, r = st.pub.round;
      const raised = !!r.objections[p.pid];
      const ov = r.objectVote, mine = ov && ov.sent.find((o) => o.to === p.pid);
      return charSheet() + '<section><h2>Objections + Close</h2>' + (raised ? '<p class="ok">You raised the objection ✓</p><p class="muted">“' + esc(mine ? mine.text : '') + '” Push back if the Peddler dodges it.</p>'
        : mine ? '<p class="muted">Say the Investors’ objection out loud, in character, then tap Done.</p>'
          : '<p class="muted">The Investors are voting on the objection you have to raise' + (ov ? ' (' + ov.votes + ' of ' + ov.of + ' voted)' : '') + '. Get ready to say it in character.</p>') + '</section>' + verdictBlock();
    }
    function verdictBlock() {
      const p = st.priv;
      return '<section><h3>Would your character buy it?</h3><p class="muted">The Investors are betting on this! Revealed with the money. It doesn’t change the score.</p><div class="btn-row">' +
        '<button class="btn ' + (p.verdict === 'buy' ? 'mint' : 'ghost') + '" data-act="verdict" data-buy="1">Buy</button><button class="btn ' + (p.verdict === 'pass' ? 'red' : 'ghost') + '" data-act="verdict" data-buy="0">Pass</button></div></section>';
    }

    function scorecard(canSubmit) {
      const v = st.pub, r = v.round, p = st.priv;
      if (!r) return '';
      const k = 'sc-r' + r.n;
      const base = p.scorecard || { cats: {}, prospects: {} };
      const sc = st.drafts[k] || (st.drafts[k] = { cats: Object.assign(C.categories.reduce((o, c) => { o[c.id] = 25; return o; }, {}), base.cats), prospects: Object.assign({}, base.prospects) });
      const total = C.categories.reduce((s, c) => s + Number(sc.cats[c.id] || 0), 0);
      return '<section class="scorecard"><div class="sec-head"><h3>' + (canSubmit ? 'Your scorecard' : 'Scorecard (submit opens after the close)') + '</h3><span class="sc-total">' + U.money(total) + '<em>/ ' + U.money(E.CATEGORY_MAX * C.categories.length) + '</em></span></div>' +
        '<details class="score-guide"><summary>Scoring guide</summary>' + C.scoreAnchors.map((a, k) => '<p><b class="sl-band b' + k + '">$' + a.min + '–$' + a.max + ' · ' + esc(a.name) + '</b> ' + esc(a.desc) + '</p>').join('') + '</details>' +
        C.categories.map((c) => '<label class="slider" data-key="sl-' + c.id + '"><span class="sl-top"><b>' + esc(c.name) + '</b><span class="sl-val">' + U.money(sc.cats[c.id]) + ' <em class="sl-band b' + C.scoreAnchors.indexOf(C.anchorFor(sc.cats[c.id])) + '">' + esc(C.anchorFor(sc.cats[c.id]).name) + '</em></span></span><span class="muted sl-hint">' + esc(c.hint) + '</span>' +
          '<input type="range" min="0" max="50" step="5" id="sc-' + c.id + '" data-score="cats.' + c.id + '" value="' + Number(sc.cats[c.id]) + '"></label>').join('') +
        '<h4>Prospect role-play awards (optional)</h4>' + r.prospects.map((id) => '<label class="slider" data-key="slp-' + esc(id) + '"><span class="sl-top"><b>' + esc(r.profiles[id].name) + '</b><span class="sl-val">' + U.money(sc.prospects[id] || 0) + '</span></span><span class="muted sl-hint">Stayed in character, believable, answered fairly, added fun.</span>' +
          '<input type="range" min="0" max="25" step="5" id="scp-' + esc(id) + '" data-score="prospects.' + esc(id) + '" value="' + Number(sc.prospects[id] || 0) + '"></label>').join('') +
        (canSubmit && v.settings.trimOutliers && r.phils.length >= E.OUTLIER_MIN_CARDS ? '<p class="hint">Score fairly: a scorecard more than ' + U.money(E.OUTLIER_GAP) + ' away from the rest of the room gets set aside.</p>' : '') +
        (canSubmit ? '<button class="btn gold big" data-act="submitScore">' + (p.scorecard ? 'Update my scorecard' : 'Submit scorecard') + '</button>' + (p.scorecard ? '<p class="ok center">Submitted ✓ You can change it until the reveal.</p>' : '') : '') + '</section>';
    }



    function revealScreen() {
      const v = st.pub, p = st.priv, r = v.round;
      const mine = p.myEarnings;
      let hof = '';
      if (p.role === 'peddler' || p.role === 'prospect') {
        hof = '<section><h3>Hall of Fame</h3><p class="muted">Feature your ' + (p.role === 'peddler' ? 'invention and sketch' : 'character portrait') + ' in the Host’s Hall of Fame?</p><div class="btn-row">' +
          '<button class="btn ' + (p.hofChoice === true ? 'mint' : 'ghost') + '" data-act="hof" data-yes="1">Yes, feature it</button><button class="btn ' + (p.hofChoice === false ? 'red' : 'ghost') + '" data-act="hof" data-yes="0">No thanks</button></div></section>';
      }
      return '<section class="hello">' + (mine != null ? '<span class="eyebrow">You earned this round</span><div class="price-tag big-tag"><b>' + U.money2(mine) + '</b></div>' : '<h2>Money reveal</h2>') +
        '<p>Tonight so far: <b>' + U.money2(p.earned) + '</b></p></section>' + betResult() + hof + shop() + wallet();
    }

    /** An Investor's bet at the Money Reveal. */
    function betResult() {
      const b = st.priv.myBetResult;
      if (!b) return '';
      const call = b.outcome === 'sold' ? '🤝 SOLD!' : '🙅 NO SALE';
      if (!b.side) return '<section class="bet-box"><span class="eyebrow">The verdict</span><p class="bet-mine">' + call + '</p><p class="muted">You didn’t bet this round. Next time, call it!</p></section>';
      return '<section class="bet-box ' + (b.won ? 'won' : 'lost') + '"><span class="eyebrow">The verdict</span><p class="bet-mine">' + call + '</p><p>' + (b.won ? 'You called it! <b>+' + U.money2(b.won) + '</b> from the pot.' : 'Wrong call. Better luck next pitch.') + '</p></section>';
    }
    function awardsScreen() {
      const v = st.pub, p = st.priv, aw = v.awards;
      if (!aw) return '';
      const mine = p.votes || {};
      const img = (c) => (c.image && st.assets[c.image.id] ? '<img alt="" src="' + st.assets[c.image.id] + '">' : '');
      return '<section class="hello"><span class="eyebrow">End-of-night awards</span><h2>Cast your votes</h2><p class="muted">Tap one nominee in each category. You can change your mind until the winners are revealed.</p></section>' +
        aw.cats.map((c) => '<section class="vote-cat" data-key="vc-' + c.id + '"><h3>' + esc(c.title) + '</h3><div class="vote-list">' + c.candidates.map((x) => {
          const self = x.owner === p.pid;
          return '<button class="vote-opt' + (mine[c.id] === x.key ? ' on' : '') + '" data-act="vote" data-cat="' + c.id + '" data-key2="' + esc(x.key) + '"' + (self ? ' disabled' : '') + '>' + img(x) +
            '<span><b>' + esc(x.label) + '</b><em>' + (self ? 'That’s you' : esc(x.sub)) + '</em></span></button>';
        }).join('') + '</div></section>').join('');
    }
    function myTrophies() {
      const v = st.pub, p = st.priv;
      const res = v.awards && v.awards.results;
      if (!res) return '';
      const won = res.filter((r) => r.winners.some((w) => w.owner === p.pid));
      return won.length ? '<section class="trophy-mine"><span class="eyebrow">You won</span>' + won.map((r) => '<h3>' + esc(r.title) + '</h3>').join('') + '</section>' : '';
    }

    function finalScreen() {
      const v = st.pub, p = st.priv;
      const rank = v.standings.findIndex((x) => x.id === p.pid) + 1;
      const me = v.standings.find((x) => x.id === p.pid);
      return '<section class="hello"><span class="eyebrow">Final results</span><h2>' + (me && me.winner ? 'You’re the session champion!' : 'You finished #' + rank) + '</h2><div class="price-tag big-tag"><b>' + U.money2(p.earned) + '</b></div><p class="muted">Your cash and Power Cards are saved on this device for next time.</p></section>' + myTrophies() + shop() + wallet();
    }

    /** The Peddler's "move on" button, with a confirm tap. Pitch has its own "I'm done pitching". */
    function closeCoach() {
      const r = st.pub.round;
      const sent = (r.objectVote && r.objectVote.sent) || [];
      return coach('Objections + Close', [
        { t: sent.length ? 'Defend this objection: ' + sent.map((o) => '“' + esc(o.text) + '”').join(' and ') : 'The Investors are voting on the objection the Prospect will raise. Get ready to defend it.', done: false },
        { t: 'Be direct and confident. No dodging.' },
        { t: 'Ask for the sale, clearly.', try: 'So, can I count you in today?' },
        { t: 'Then tap “Open scoring ›” below.' }
      ]);
    }

    function peddlerNext() {
      const v = st.pub;
      const label = { brief: 'Start the Creation Lab ›', lab: 'Start the Pitch ›', close: 'Open scoring ›' }[v.phase];
      if (!label || st.priv.role !== 'peddler') return '';
      const btn = st.confirm === 'pnext'
        ? '<div class="confirm"><button class="btn gold" data-act="peddlerNext">Yes, move on</button><button class="btn ghost" data-act="cancel">Not yet</button></div>'
        : '<button class="btn gold" data-act="ask" data-ck="pnext">' + esc(label) + '</button>';
      const when = {
        brief: 'Everyone read their role? Start the lab.',
        lab: 'Picked an Item and Function, named it and sketched it? Move on.',
        close: 'Every objection answered and you asked for the sale? Open scoring.'
      }[v.phase];
      return '<section class="ped-next">' + btn + '<p class="hint center"><b>When to move on:</b> ' + when + '</p></section>';
    }

    function body() {
      const v = st.pub, p = st.priv;
      if (!v || !p) return '<section class="hello"><h2>Connecting…</h2></section>';
      if (p.removed) return '<section class="hello"><h2>You’re not in this game</h2><p>' + esc(p.error || 'The Host removed you from the room.') + '</p><button class="btn gold" data-act="leave">Back</button></section>';
      const ph = v.phase, role = p.role;
      if (ph === 'lobby') return lobbyScreen();
      if (ph === 'roles') return rolesScreen();
      if (ph === 'reveal') return revealScreen();
      if (ph === 'final') return finalScreen();
      if (ph === 'awards') return awardsScreen();
      if (role === 'sitout' || !role) return '<section class="hello"><h2>Sitting out this round</h2><p>Enjoy the show. You’ll be in the next one.</p></section>';
      if (ph === 'brief') return briefScreen() + peddlerNext();
      if (ph === 'lab') return role === 'peddler' ? peddlerLab() + peddlerNext() : role === 'prospect' ? prospectLab() : philWait(esc((st.pub.players.find((x) => x.id === st.pub.round.peddler) || { name: 'The Peddler' }).name) + ' is inventing…');
      if (ph === 'pitch') return role === 'peddler' ? peddlerPitch() : role === 'prospect' ? prospectPitch() : philWait('The Pitch');
      if (ph === 'close') return role === 'peddler' ? closeCoach() + peddlerNext() + hintList() + notes()
        : role === 'prospect' ? prospectClose() : philWait('Objections + Close');
      if (ph === 'scoring') return role === 'phil' ? ((p.jobs && !p.jobs.score) ? '<section class="hello"><h2>The Scorers are scoring</h2><p>Nice work making trouble. Watch the big screen for the Money Reveal.</p></section>' : scorecard(true)) : role === 'prospect' ? '<section class="hello"><h2>The Investors are scoring</h2></section>' + (p.verdict ? '' : verdictBlock())
        : '<section class="hello"><h2>The Investors are deciding your fate</h2><p>Sit tight.</p></section>';
      return '';
    }

    /** Every Investor votes on the objection the Prospect has to raise during Objections + Close. */
    function objectBoard() {
      const b = st.priv.objectBoard;
      if (!b) return '';
      if (b.done) return '<section class="object-board"><h3>The objection</h3>' + (b.sent ? '<p class="object-text">' + esc(b.sent) + '</p>' : '') + '<p class="muted">Now watch the Peddler defend it.</p></section>';
      const need = Math.floor(b.voters / 2) + 1, secs = Math.ceil(b.closesIn / 1000);
      return '<section class="object-board"><div class="sec-head"><h3>Pick the objection</h3><span class="muted">' + b.counts.reduce((x, y) => x + y, 0) + ' of ' + b.voters + ' voted</span></div>' +
        '<p class="muted">Which objection does the Prospect have to raise? The Peddler has to defend it. ' + (need === 1 ? 'Tap one.' : need + ' votes sends it; otherwise the top pick goes in about ' + secs + ' seconds (ties are picked at random).') + '</p>' +
        b.options.map((o, i) => '<button type="button" class="object-opt' + (b.mine === i ? ' on' : '') + '" data-act="objectVote" data-idx="' + i + '"><span>' + esc(o) + '</span><b>' + b.counts[i] + '</b></button>').join('') + '</section>';
    }
    /** Investor moves: vote a SCREW! onto the Peddler, or a secret challenge onto the Prospect. A majority sends it; a full-vote tie sends one of the tied cards at random. */
    function investorMoves() {
      const b = st.priv.invBoard;
      if (!b || (!b.screw && !b.challenge)) return '';
      const need = Math.floor(b.voters / 2) + 1;
      const deck = (kind, title, blurb, d) => {
        if (!d) return '';
        const done = d.sent >= d.max;
        return '<div class="inv-deck inv-' + kind + '" data-key="invd-' + kind + '"><div class="sec-head"><h4>' + title + '</h4><span class="muted">' + d.sent + ' of ' + d.max + ' sent</span></div><p class="muted">' + blurb + '</p>' +
          (done ? '' : d.options.map((o, i) => '<button type="button" class="object-opt' + (d.mine === i ? ' on' : '') + '" data-act="invVote" data-deck="' + kind + '" data-idx="' + i + '"' + (d.blocked ? ' disabled' : '') + '><span>' + esc(o) + '</span><b>' + d.counts[i] + '/' + need + '</b></button>').join('')) +
          (d.blocked ? '<p class="hint">' + esc(d.blocked) + '</p>' : '') + '</div>';
      };
      return '<section class="inv-moves"><h3>Investor moves</h3><p class="muted">' + (need === 1 ? 'Tap a card to send it.' : 'Vote for a card. When ' + need + ' Investors agree, it’s sent. If everyone votes and it’s a tie, one of the tied cards goes at random.') + '</p>' +
        deck('screw', 'SCREW! the Peddler', 'A curveball for the Peddler. The pitch clock pauses while they answer, then you vote.', b.screw) +
        deck('challenge', 'Challenge the Prospect', 'A secret challenge pops up on the Prospect’s phone. Then you judge it: pulled off = +' + U.money(E.CHALLENGE_BONUS) + ' for them.', b.challenge) + '</section>';
    }
    /** Investors judge the challenge in play. */
    function challengeVote() {
      const c = st.priv.challengeVote;
      if (!c) return '';
      return '<section class="ch-vote" data-key="chv-' + c.n + '"><span class="eyebrow">🎭 Challenge in play</span><p class="ch-text">“' + esc(c.text) + '”</p>' +
        '<p class="muted">' + (c.seen ? esc(c.name) + ' has it. Watch closely!' : 'Waiting for ' + esc(c.name) + ' to read it…') + ' ' + c.votes + ' of ' + c.of + ' voted.</p>' +
        '<p><b>Did ' + esc(c.name) + ' pull it off?</b></p><div class="btn-row"><button class="btn ' + (c.mine === 'done' ? 'mint' : 'ghost') + '" data-act="challengeVote" data-result="done">Pulled it off</button>' +
        '<button class="btn ' + (c.mine === 'missed' ? 'red' : 'ghost') + '" data-act="challengeVote" data-result="missed">Missed it</button></div></section>';
    }
    /** The Prospect's pop-up when the Investors send them a secret challenge. One tap and back to the game. */
    function challengePop() {
      const c = st.priv && st.priv.challenge;
      if (!c) return '';
      return '<div class="overlay object-ov" role="alertdialog" aria-label="Secret challenge"><div class="object-pop challenge-pop"><div class="eyebrow">🎭 Secret challenge from the Investors</div>' +
        '<p class="object-text">' + esc(c.text) + '</p><p class="ch-small">Don’t tell the Peddler. Pull it off and the Investors pay you <b>+' + U.money(E.CHALLENGE_BONUS) + '</b>.</p>' +
        '<button class="btn gold big" data-act="challengeSeen">Got it</button></div></div>';
    }
    /** A Prospect's pop-up when the Investors send them an objection. */
    function objectPop() {
      const o = st.priv && st.priv.investorObjection;
      if (!o) return '';
      return '<div class="overlay object-ov" role="alertdialog" aria-label="Investor objection"><div class="object-pop"><div class="eyebrow">The Investors object!</div>' +
        '<h3>Say this out loud, in character:</h3><p class="object-text">' + esc(o.text) + '</p><button class="btn gold big" data-act="objectionDone">Done</button></div></div>';
    }

    /** SCREW! vote pop-up for Investors and the other Prospects. Buttons open once the Peddler's response time ends. */
    function screwPop() {
      const v = st.pub, p = st.priv;
      if (!v || !p || !v.round || v.phase !== 'pitch') return '';
      const list = (p.screwVotes || []).filter((x) => !x.mine);
      if (!list.length) return '';
      const sv = list[0], live = v.round.activeScrew && v.round.activeScrew.by === sv.by;
      const ped = playerName(v.round.peddler);
      return '<div class="overlay screw-ov screw-pop-wrap" role="alertdialog" aria-label="SCREW! vote"><div class="screw-pop">' + U.screwIcon() +
        '<div class="screw-word">SCREW!</div><p class="by">' + esc(sv.name) + (sv.name === 'The Investors' ? ' play' : ' plays') + '</p><h3>' + esc(sv.card.t) + '</h3><p>' + esc(sv.card.d) + '</p>' +
        (live ? '<p class="pop-q">Watch ' + esc(ped) + ' respond…</p>' + U.timerHTML(v.timer.screw, st.recvAt, 'screw-timer') : '<p class="pop-q">Did ' + esc(ped) + ' nail it?</p>') +
        '<div class="btn-row pop-btns"><button class="btn mint big" data-act="screwVote" data-by="' + esc(sv.by) + '" data-result="done"' + (live ? ' disabled' : '') + '>Nailed it</button>' +
        '<button class="btn ghost big" data-act="screwVote" data-by="' + esc(sv.by) + '" data-result="missed"' + (live ? ' disabled' : '') + '>Missed it</button></div></div></div>';
    }

    function render() {
      U.morph(root, '<div class="phone">' + header() + banners() + '<main class="ph-body" data-key="pb-' + (st.pub ? st.pub.phase + '-' + (st.priv && st.priv.role) : 'x') + '">' + body() + '</main>' + reactBar() + screwPop() + (objectPop() || challengePop()) + '</div>');
      mountPads(); mountReels();
      // keep the character cards on the card the player was reading (a new phase, or the page moving
      // things around, would otherwise snap them back to the first card)
      root.querySelectorAll('[data-swipe]').forEach((el) => {
        const w = el.clientWidth;
        if (w && Math.round(el.scrollLeft / w) !== st.cardIdx) el.scrollTo({ left: st.cardIdx * w, behavior: 'instant' });
      });
    }

    // ---------- updates from the Host ----------
    function onPublic(v, at) {
      const prev = st.pub;
      st.pub = v; st.recvAt = at || Date.now();
      if (prev && prev.round && v.round && prev.round.n !== v.round.n) st.cardIdx = 0;
      if (prev && prev.phase !== v.phase) {
        // leaving the lab: send any unsent drawing right away
        if (prev.phase === 'lab') Object.keys(st.pads).forEach(sendDrawing);
        st.confirm = null; st.chooser = null;
        if (st.priv && st.priv.role && v.phase !== 'scoring') U.vibrate(60);
      }
      const sc = v.round && v.round.activeScrew;
      if (sc && !(prev && prev.round && prev.round.activeScrew) && st.priv && st.priv.role === 'peddler') U.vibrate([80, 60, 80]);
      render();
    }
    function onPrivate(p) {
      const prev = st.priv;
      st.priv = p;
      const fresh = (p.screwVotes || []).some((x) => !(prev && prev.screwVotes || []).some((y) => y.by === x.by)) ||
        (p.investorObjection && !(prev && prev.investorObjection && prev.investorObjection.text === p.investorObjection.text)) ||
        (p.challenge && !(prev && prev.challenge && prev.challenge.n === p.challenge.n)) ||
        (p.challengeVote && !(prev && prev.challengeVote && prev.challengeVote.n === p.challengeVote.n));
      if (fresh) U.vibrate([120, 60, 120]);
      if (p.lastError && p.lastError.at !== st.lastErr) {
        if (st.lastErr) U.toast(p.lastError.error, 'warn');
        st.lastErr = p.lastError.at;
      }
      if (opts.profile && p.wallet && !p.removed) {
        opts.profile.wallet = p.wallet; opts.profile.name = p.name;
        // save this round's invention to the player's own collection
        if (st.pub && st.pub.phase === 'reveal' && p.role === 'peddler' && st.pub.round && st.pub.round.invention && !st.sent['coll-' + st.pub.round.n]) {
          const inv = st.pub.round.invention, pd = st.pads['r' + st.pub.round.n + '-sketch'];
          st.sent['coll-' + st.pub.round.n] = true;
          opts.profile.inventions.unshift({ name: inv.name, slogan: inv.slogan, item: inv.item, func: inv.func, earned: p.myEarnings || 0, date: Date.now(), image: pd && !pd.isEmpty() ? pd.export() : null });
          opts.profile.inventions = opts.profile.inventions.slice(0, 30);
        }
        opts.onProfile && opts.onProfile(opts.profile);
      }
      if (prev && !prev.role && p.role) U.vibrate(80);
      render();
    }

    // ---------- events ----------
    let syncTimer = null;
    root.addEventListener('input', (e) => {
      const el = e.target;
      if (el.dataset.score) {
        const k = 'sc-r' + st.pub.round.n;
        const [grp, id] = el.dataset.score.split('.');
        st.drafts[k][grp][id] = Number(el.value);
        render();
        return;
      }
      if (el.dataset.draft) st.drafts[el.dataset.draft] = el.value;
      if (el.dataset.sync) {
        clearTimeout(syncTimer);
        syncTimer = setTimeout(() => {
          const k = 'r' + st.pub.round.n;
          send({ type: 'invention', name: draft(k + '-name', ''), slogan: draft(k + '-slogan', '') });
        }, 500);
      }
    });
    // swiping the character cards: keep the counter and dots in step without a full redraw
    root.addEventListener('scroll', (e) => {
      const el = e.target;
      if (!el.dataset || !el.dataset.swipe || !el.clientWidth) return;
      const i = Math.round(el.scrollLeft / el.clientWidth);
      if (i === st.cardIdx) return;
      st.cardIdx = i;
      const wrap = el.closest('.cards-wrap');
      if (!wrap) return;
      const n = el.children.length;
      wrap.querySelectorAll('.dots i').forEach((d, k) => d.classList.toggle('on', k === i));
      const cnt = wrap.querySelector('.cards-count'); if (cnt) cnt.textContent = (i + 1) + ' / ' + n;
      const nav = wrap.querySelectorAll('[data-act="cardGo"]');
      if (nav[0]) nav[0].disabled = i === 0;
      if (nav[1]) nav[1].disabled = i >= n - 1;
    }, true);
    root.addEventListener('change', (e) => {
      const el = e.target;
      if (el.dataset.draft) st.drafts[el.dataset.draft] = el.value;
      if (el.dataset.act === 'pref') {
        const prefs = Object.assign({}, st.priv.prefs, { [el.dataset.role]: el.checked });
        if (opts.profile) { opts.profile.prefs = prefs; opts.onProfile && opts.onProfile(opts.profile); }
        send({ type: 'prefs', prefs });
      }
    });
    root.addEventListener('click', (e) => {
      const el = e.target.closest('[data-act]');
      if (!el || !root.contains(el) || el.tagName === 'INPUT') return;
      const d = el.dataset, a = d.act;
      const r = st.pub && st.pub.round;
      if (a === 'ask') st.confirm = d.ck;
      else if (a === 'cancel') st.confirm = null;
      else if (a === 'chooser') st.chooser = d.c || null;
      else if (a === 'spin') { spin(d.deck); return; }
      else if (a === 'surprise') { spin('item'); spin('func', 500); return; }
      else if (a === 'reelTap') { const el = el0(d.deck); if (el && !st.spin[d.deck]) el.scrollTo({ top: Number(d.i) * REEL_ROW, behavior: 'smooth' }); return; }
      else if (a === 'pick') {
        const field = { item: 'item', func: 'func' }[d.deck];
        if (st.spin[field]) return;
        st.priv.invention[field] = Number(d.idx); // optimistic
        send({ type: 'invention', [field]: Number(d.idx) });
      } else if (a === 'labDone') {
        Object.keys(st.pads).forEach((k) => { if (st.pads[k].dirty) sendDrawing(k); });
        if (st.priv.role === 'peddler') {
          const k = 'r' + r.n;
          send({ type: 'invention', name: draft(k + '-name', st.priv.invention.name || ''), slogan: draft(k + '-slogan', st.priv.invention.slogan || '') });
        }
        send({ type: 'labDone' });
      } else if (a === 'unready') send({ type: 'labDone', done: false });
      else if (a === 'knowGo') { send({ type: 'nepo', card: 'knowPeople', target: draft('kp-out', r.prospects[0]), replacement: draft('kp-in', (root.querySelector('#kp-in') || {}).value) }); st.chooser = null; }
      else if (a === 'daddy') { send({ type: 'nepo', card: 'daddy', target: d.target }); st.chooser = null; }
      else if (a === 'notToday') send({ type: 'nepo', card: 'notToday' });
      else if (a === 'screwDone') send({ type: 'screwDone' });
      else if (a === 'objectVote') { if (st.priv.objectBoard) st.priv.objectBoard.mine = Number(d.idx); send({ type: 'objectVote', idx: Number(d.idx) }); }
      else if (a === 'invVote') { const b = st.priv.invBoard && st.priv.invBoard[d.deck]; if (b) b.mine = Number(d.idx); send({ type: 'investorVote', deck: d.deck, idx: Number(d.idx) }); }
      else if (a === 'challengeVote') { if (st.priv.challengeVote) st.priv.challengeVote.mine = d.result; send({ type: 'challengeVote', result: d.result }); }
      else if (a === 'challengeSeen') { st.priv.challenge = null; send({ type: 'challengeSeen' }); }
      else if (a === 'objectionDone') { st.priv.investorObjection = null; send({ type: 'objectionDone' }); }
      else if (a === 'peddlerNext') { send({ type: 'peddlerNext' }); st.confirm = null; }
      else if (a === 'screwVote') { (st.priv.screwVotes || []).forEach((x) => { if (x.by === d.by) x.mine = d.result; }); send({ type: 'screwVote', by: d.by, result: d.result }); U.toast('Vote in ✓'); }
      else if (a === 'learned') {
        (st.priv.prospectFiles || []).forEach((f) => { if (f.pid === d.target) { f.learned = Object.assign({}, f.learned); if (d.on === '1') f.learned[d.field] = st.priv.pid; else delete f.learned[d.field]; } });
        send({ type: 'learned', target: d.target, field: d.field, on: d.on === '1' });
        if (d.on === '1') U.vibrate(30);
      } else if (a === 'tip') { st.tipOpen = st.tipOpen === d.f ? null : d.f; }
      else if (a === 'screwOpen') { const i = Number(d.idx); st.screwOpen = st.screwOpen === i ? null : i; st.confirm = null; }
      else if (a === 'cardGo') {
        const sw = root.querySelector('[data-swipe]');
        if (sw && Number(d.dir)) sw.scrollBy({ left: Number(d.dir) * sw.clientWidth, behavior: 'smooth' });
        return;
      }
      else if (a === 'hint') { send({ type: 'hint', target: d.target }); st.confirm = null; }
      else if (a === 'vote') { st.priv.votes = Object.assign({}, st.priv.votes, { [d.cat]: d.key2 }); send({ type: 'vote', cat: d.cat, key: d.key2 }); }
      else if (a === 'briefed') { if (st.pub.round) { st.pub.round.briefed = Object.assign({}, st.pub.round.briefed, { [st.priv.pid]: true }); } send({ type: 'briefed' }); }
      else if (a === 'screw') { send({ type: 'screw', idx: Number(d.idx) }); st.confirm = null; U.vibrate(100); }
      else if (a === 'pitchDone') { send({ type: 'pitchDone' }); st.confirm = null; }
      else if (a === 'objection') send({ type: 'objection' });
      else if (a === 'bet') { st.priv.bet = d.side; send({ type: 'bet', side: d.side }); }
      else if (a === 'react') { send({ type: 'react', e: d.e }); el.classList.remove('popped'); void el.offsetWidth; el.classList.add('popped'); if (navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) navigator.vibrate(8); return; }
      else if (a === 'verdict') { st.priv.verdict = d.buy === '1' ? 'buy' : 'pass'; send({ type: 'verdict', buy: d.buy === '1' }); }
      else if (a === 'submitScore') { const k = 'sc-r' + r.n; send({ type: 'scorecard', cats: st.drafts[k].cats, prospects: st.drafts[k].prospects }); U.toast('Scorecard sent'); }
      else if (a === 'hof') send({ type: 'hof', yes: d.yes === '1' });
      else if (a === 'volunteer') send({ type: 'volunteer', role: d.role });
      else if (a === 'buy') { send({ type: 'buy', card: d.card }); st.confirm = null; }
      else if (a === 'leave') { opts.onLeave && opts.onLeave(); return; }
      render();
    });

    return {
      public: onPublic, private: onPrivate,
      asset: (id, data) => { st.assets[id] = data; },
      host: (on) => { st.host = on; render(); },
      connection: (c) => { st.conn = c; render(); },
      render,
      state: st
    };
  }

  P.phone = { create };
})(window.PITCH = window.PITCH || {});
