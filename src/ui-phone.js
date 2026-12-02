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
     *  (tap a row for a line to say), the secret, and one answering tip. Facts the Peddler found are ticked. */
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
      const secOpen = openTip === 'secret';
      const secret = pr.secret ? '<button type="button" class="sh-row sh-secret' + (secOpen ? ' open' : '') + (p.secretStatus === 'confirmed' ? ' got' : '') + '" data-act="tip" data-f="secret" aria-expanded="' + secOpen + '">' +
          '<span class="sh-k">🔒 Secret</span><span class="sh-v">' + esc(pr.secret) + '</span><span class="sh-s">' + (p.secretStatus === 'confirmed' ? '✓' : secOpen ? '−' : '?') + '</span></button>' +
          (secOpen ? '<div class="sh-tip"><p class="sh-say"><b>Never just say it.</b> Drop clues like:</p>' +
            (pr.secretHints && pr.secretHints.length ? '<ul>' + pr.secretHints.map((h) => '<li>' + esc(h) + '</li>').join('') + '</ul>' : '') +
            '<p class="sh-hint">When the Peddler says it out loud (close counts), tap <b>🔓 They found my secret!</b> at the bottom.</p></div>' : '') : '';
      return '<section class="sheet" data-key="sheet">' +
        '<div class="sh-who"><span class="eyebrow">You’re playing</span><h2>' + esc(pr.name) + '</h2>' +
        (pr.background ? '<p class="sh-fun"><b>Fun fact:</b> ' + esc(pr.background) + '</p>' : '<p class="story-wait">Your fun fact and secret appear when the Peddler picks an Item.</p>') + '</div>' +
        (pr.opener && ['brief', 'lab', 'pitch'].indexOf(ph) >= 0 ? '<p class="sh-open"><b>Open with:</b> “' + esc(pr.opener) + '”</p>' : '') +
        '<p class="sh-label">Your hidden facts <span>· tap one for what to say</span></p><div class="sh-rows">' + rows + secret + '</div>' +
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
     *  the secret, and tips. Details the Peddler already found out are marked. */
    function characterCards() {
      const p = st.priv, pr = p.profile, got = p.learned || {};
      if (!pr) return '';
      const cards = [];
      cards.push('<div class="ccard cc-who"><span class="eyebrow">You are</span><h2>' + esc(pr.name) + '</h2>' +
        (pr.background ? '<p class="cc-fun"><b>Fun fact</b> (everyone sees this)<br>' + esc(pr.background) + '</p>' : '<p class="story-wait"><b>Your fun fact and secret are on the way.</b> They appear the moment the Peddler picks an Item.</p>') +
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
      if (pr.secret) {
        cards.push('<div class="ccard cc-secret"><span class="eyebrow">Top secret · only you see this</span><div class="cc-big">' + esc(pr.secret) + '</div>' +
          '<p class="cc-worth">Worth <b>$25</b> to the Peddler if they guess it</p>' +
          '<p class="cc-q"><b>Your job:</b> leave clues, but never just say it.</p>' +
          (pr.secretHints && pr.secretHints.length ? '<ul class="cc-tips">' + pr.secretHints.map((h) => '<li>' + esc(h) + '</li>').join('') + '</ul>' : '') +
          '<p class="cc-rule">When the Peddler says it out loud (close enough counts), tap <b>🔓 They found my secret!</b> at the bottom of your screen.</p></div>');
      }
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
          (open ? '<p class="hint">Tapped by mistake? Tap it again to take it back. The secret isn’t on this list: guess it below.</p>' : '') + '</section>';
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
      const scoreCards = [['👀', 'Watch the Peddler', 'Your phone shows the Prospect’s hidden facts. Each one the Peddler finds out, tap it: <b>+$5</b> for them.']].concat(
        v.settings.sleuth ? [['🕵️', 'Secret Sleuth', 'Guess the Prospect’s secret for <b>$10</b>. Lock it in before the Peddler finds it!']] : [],
        [['💯', 'Score the pitch', 'Six categories, <b>$0–$50</b> each: Invention, Ingenuity, Fact-Finding, Objections, Overall Pitch, The Close.'],
          ['🎭', 'Reward the Prospect', 'Give the Prospect up to <b>$25</b> for great role-play.']]);
      const screwCards = [['🔩', 'Vote SCREW! cards', 'Throw a curveball at the Peddler, up to ' + E.INV_SCREW_MAX + ' times. They get ' + t.screw + ' seconds to roll with it.'],
        ['🤫', 'Send secret challenges', 'Like “answer in a British accent.” Up to ' + E.CHALLENGE_MAX + ' per round, straight to the Prospect’s phone.'],
        ['⚖️', 'Judge them', 'Did the Peddler nail the SCREW!? Did the Prospect pull off the challenge? (+' + U.money(E.CHALLENGE_BONUS) + ' to them.)'],
        ['🙅', 'Send objections', 'In Objections + Close, vote funny objections onto the Prospect’s phone. They act them out.']];
      const decks = {
        peddler: [['🧪', 'Creation Lab · ' + mm(t.lab), 'Spin for an <b>Item</b> and a <b>Function</b> (or pick your own), then name and sketch your invention.'],
          ['🎤', 'The Pitch · ' + mm(t.pitch), 'Get to know the Prospect and sell to them, all at once. You start with just their first name and a fun fact.'],
          ['💵', 'Facts pay', 'Every hidden fact you learn: <b>+$5</b>. Guess their secret: <b>+$25</b>. Stuck? A 💡 hint costs <b>$10</b>.'],
          ['🔩', 'SCREW!', 'The Prospect (once) and the Screwers (up to ' + E.INV_SCREW_MAX + ') can interrupt. You get <b>' + t.screw + ' seconds</b> to roll with it.'],
          ['🤝', 'Objections + Close · ' + mm(t.close), 'Answer every objection, then clearly ask for the sale.'],
          ['🏆', 'Get paid', 'The Scorers rate you in six categories, <b>$0–$50</b> each.']],
        prospect: [['🎭', 'Be yourself, with a twist', 'Same first name, brand-new life story. Your character sheet is below: tap a fact for a line to say.'],
          ['🧩', 'Make them work', 'Answer in character, one clue per question. Make the Peddler earn every fact.'],
          ['🔒', 'Your secret', 'Drop hints, never just say it. When they guess it, tap <b>They found my secret!</b>'],
          ['📱', 'Eyes up', 'Your phone only buzzes for a SCREW! card or a secret challenge (+' + U.money(E.CHALLENGE_BONUS) + ' if you pull it off).']],
        philScore: [['🟢', 'You’re a Scorer', 'You handle the money. The Screwers handle the trouble.']].concat(scoreCards),
        philScrew: [['🔴', 'You’re a Screwer', 'Your job is trouble. The Scorers handle the money, so relax during scoring.']].concat(screwCards),
        phil: [['💼', 'You’re an Investor', 'This round you keep score <b>and</b> make trouble.']].concat(scoreCards.slice(0, 1), screwCards, scoreCards.slice(1),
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

    // ---------- spin wheels for the Peddler's Item and Function ----------
    // st.wheelAng[deck] is where each wheel rests (degrees, clockwise); st.spin[deck] is a spin in flight.
    st.wheelAng = { item: 0, func: 0 }; st.spin = {};
    const WHEEL_N = () => (st.priv && st.priv.hand ? st.priv.hand.items.length : 6);
    const ease = (x) => 1 - Math.pow(1 - x, 3);
    function wheelAngle(deck) {
      const sp = st.spin[deck];
      if (!sp) return st.wheelAng[deck];
      return sp.from + (sp.to - sp.from) * ease(Math.min(1, (performance.now() - sp.t0) / sp.dur));
    }
    function underPointer(deck, ang) { const n = WHEEL_N(), w = 360 / n; return ((Math.round(((-ang % 360) + 360) % 360 / w) % n) + n) % n; }
    function wheelSVG(deck, ang) {
      const n = WHEEL_N(), w = 360 / n, cols = deck === 'item' ? ['#f0c35a', '#f7dc93'] : ['#8d98f2', '#bcc2fa'];
      let g = '';
      for (let i = 0; i < n; i++) {
        const a0 = (i * w - w / 2 - 90) * Math.PI / 180, a1 = (i * w + w / 2 - 90) * Math.PI / 180, am = (i * w - 90) * Math.PI / 180;
        g += '<path d="M0 0 L' + (96 * Math.cos(a0)).toFixed(1) + ' ' + (96 * Math.sin(a0)).toFixed(1) + ' A96 96 0 0 1 ' + (96 * Math.cos(a1)).toFixed(1) + ' ' + (96 * Math.sin(a1)).toFixed(1) + 'Z" fill="' + cols[i % 2] + '" stroke="#1a1230" stroke-width="3"/>' +
          '<text x="' + (62 * Math.cos(am)).toFixed(1) + '" y="' + (62 * Math.sin(am) + 9).toFixed(1) + '" text-anchor="middle" font-size="26" font-weight="800" fill="#1a1230">' + (i + 1) + '</text>';
      }
      return '<svg class="wh-disc" viewBox="-100 -100 200 200" style="transform:rotate(' + ang.toFixed(1) + 'deg)">' + g + '<circle r="14" fill="#1a1230"/></svg>';
    }
    /** One deck's wheel: a ticker showing the option under the pointer, the wheel, and a Spin button. */
    function wheel(deck, list, chosen, locked) {
      const ang = wheelAngle(deck), spinning = !!st.spin[deck];
      const shown = spinning ? list[underPointer(deck, ang)] : chosen != null ? list[chosen] : null;
      return '<div class="wheelbox sp-' + deck + (spinning ? ' turning' : '') + '" data-wheel="' + deck + '">' +
        '<div class="wh-ticker">' + (shown ? (spinning ? '' : '<b>✓</b> ') + esc(shown) : '<span class="muted">Spin the wheel, or tap a card below</span>') + '</div>' +
        '<div class="wh-row"><div class="wh">' + wheelSVG(deck, ang) + '<i class="wh-ptr"></i></div>' +
        '<button class="btn ' + (deck === 'item' ? 'gold' : 'sky') + ' wh-btn" data-act="spin" data-deck="' + deck + '"' + (spinning || locked ? ' disabled' : '') + '>🎡 ' + (chosen != null ? 'Spin again' : 'Spin') + '</button></div></div>';
    }
    function spin(deck, delay) {
      const n = WHEEL_N(), w = 360 / n, k = Math.floor(Math.random() * n), from = st.wheelAng[deck];
      const target = -k * w + (Math.random() - 0.5) * w * 0.6;
      const to = from + 360 * 5 + ((((target - from) % 360) + 360) % 360);
      st.spin[deck] = { from, to, k, t0: performance.now() + (delay || 0), dur: 3200 };
      tickWheels();
    }
    let wheelRaf = 0;
    function tickWheels() {
      if (wheelRaf) return;
      const step = () => {
        wheelRaf = 0;
        const now = performance.now();
        Object.keys(st.spin).forEach((deck) => {
          const sp = st.spin[deck], el = root.querySelector('[data-wheel="' + deck + '"]');
          const ang = wheelAngle(deck), list = deck === 'item' ? st.priv.hand.items : st.priv.hand.functions;
          if (el) {
            el.querySelector('.wh-disc').style.transform = 'rotate(' + ang.toFixed(1) + 'deg)';
            el.querySelector('.wh-ticker').textContent = list[underPointer(deck, ang)];
          }
          if (now - sp.t0 >= sp.dur) {
            st.wheelAng[deck] = sp.to % 360; delete st.spin[deck];
            st.priv.invention[deck] = sp.k; // optimistic, like tapping a card
            send({ type: 'invention', [deck]: sp.k });
            if (navigator.vibrate) navigator.vibrate(40);
            render();
          }
        });
        if (Object.keys(st.spin).length) wheelRaf = requestAnimationFrame(step);
      };
      wheelRaf = requestAnimationFrame(step);
    }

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
      const busy = Object.keys(st.spin).length > 0;
      return '<section class="lab-steps"><h2>Creation Lab</h2><p class="muted">Spin for one Item and one Function (or tap your own), name it, and sketch how it works.</p>' +
        '<button class="btn violet surprise" data-act="surprise"' + (busy || p.labDone ? ' disabled' : '') + '>🎲 Surprise me: spin both</button>' +
        '<h4>1. Item</h4>' + wheel('item', h.items, inv.item, p.labDone) +
        '<div class="hand">' + h.items.map((t, i) => card('item', 'Item ' + (i + 1), t, 'pick', i, inv.item === i)).join('') + '</div>' +
        '<h4>2. Function</h4>' + wheel('func', h.functions, inv.func, p.labDone) +
        '<div class="hand">' + h.functions.map((t, i) => card('func', 'Function ' + (i + 1), t, 'pick', i, inv.func === i)).join('') + '</div>' +
        '<h4>3. Name it</h4><label class="field"><span>Product name</span><input id="inv-name" maxlength="40" data-draft="' + k + '-name" data-sync="name" value="' + esc(name) + '" placeholder="The Toast-o-Tron 3000" autocomplete="off"></label>' +
        '<label class="field"><span>Slogan (optional)</span><input id="inv-slogan" maxlength="90" data-draft="' + k + '-slogan" data-sync="slogan" value="' + esc(slogan) + '" placeholder="Breakfast, but smarter." autocomplete="off"></label>' +
        '<h4>4. Sketch it</h4><p class="muted">Show how it works. Talent is not judged; using the drawing in your pitch is.</p><div class="pad-host" data-keep="' + k + '-sketch" data-pad="' + k + '-sketch"></div>' +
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
          : 'You’re a <b>Scorer</b>: tick off each fact the Peddler finds out, guess the secret, then score the pitch. The Screwers handle the trouble.';
      return '<section class="hello crew-' + esc(st.priv.crew || 'both') + '"><h2>' + text + '</h2><p>' + job + '</p></section>' + challengeVote() + objectBoard() + prospectFile() + investorMoves() + sleuthBlock() + (j.score && st.pub.phase === 'close' ? scorecard(false) : ''); // the scorecard preview waits until the close, to keep the pitch simple
    }

    /** A paid hint: the Prospect's opening question, hidden behind a button that costs $10 of this round's earnings. */
    function hintBox(id, pr) {
      if (pr.ask) return '<p class="try-q"><b>Hint:</b> try asking “' + esc(pr.ask) + '”</p>';
      if (st.confirm === 'hint-' + id) return '<div class="confirm hint-confirm"><span>Use a hint for −' + U.money(E.HINT_COST) + '?</span><button class="btn gold sm" data-act="hint" data-target="' + esc(id) + '">Yes, show it</button><button class="btn ghost sm" data-act="cancel">No</button></div>';
      return '<button class="btn ghost sm hint-btn" data-act="ask" data-ck="hint-' + esc(id) + '">💡 Hint · −' + U.money(E.HINT_COST) + '</button>';
    }
    /** Hint buttons for every Prospect whose secret is still hidden (used during the close). */
    function hintList() {
      const r = st.pub.round;
      const open = r.prospects.filter((id) => r.secrets[id] !== 'confirmed');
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
    function insiderUse() {
      const r = st.pub.round, p = st.priv;
      const peek = p.insider ? '<section class="nepo-use"><h3>INSIDE TRADING</h3><p>' + esc(playerName(p.insider.phil)) + ' thinks <b>' + esc(r.profiles[p.insider.target].name) + '</b>’s secret is:</p><p class="guess">“' + esc(p.insider.text) + '”</p><p class="muted">Only you can see this. Still confirm it with good questions!</p></section>' : '';
      if (!(p.wallet.inventory.insider > 0) || r.nepoUsed || !st.pub.settings.sleuth) return peek;
      if (st.chooser !== 'insider') return '<section class="nepo-use"><h3>INSIDE TRADING</h3><p class="muted">Peek at one Investor’s Secret Sleuth guess.</p><button class="btn violet" data-act="chooser" data-c="insider">Use it</button></section>';
      return '<section class="nepo-use"><h3>INSIDE TRADING</h3>' +
        '<label class="field"><span>Whose notes?</span><select id="it-phil" data-draft="it-phil">' + r.phils.map((id) => '<option value="' + esc(id) + '"' + (draft('it-phil', r.phils[0]) === id ? ' selected' : '') + '>' + esc(playerName(id)) + '</option>').join('') + '</select></label>' +
        '<label class="field"><span>Which Prospect?</span><select id="it-target" data-draft="it-target">' + r.prospects.map((id) => '<option value="' + esc(id) + '"' + (draft('it-target', r.prospects[0]) === id ? ' selected' : '') + '>' + esc(r.profiles[id].name) + '</option>').join('') + '</select></label>' +
        '<button class="btn violet" data-act="insiderGo">Peek</button> <button class="btn ghost" data-act="chooser" data-c="">Cancel</button></section>';
    }
    function playerName(id) { const x = st.pub.players.find((pl) => pl.id === id); return x ? x.name : 'Someone'; }
    function daddyUse() {
      const r = st.pub.round, p = st.priv;
      if (!(p.wallet.inventory.daddy > 0) || r.nepoUsed) return '';
      if (st.chooser !== 'daddy') return '<section class="nepo-use"><h3>DADDY MADE A CALL</h3><p class="muted">Make a Prospect do a brief, funny challenge.</p><button class="btn violet" data-act="chooser" data-c="daddy">Use it</button></section>';
      return '<section class="nepo-use"><h3>DADDY MADE A CALL</h3><p>Who gets the call?</p><div class="btn-col">' + r.prospects.map((id) => '<button class="btn violet" data-act="daddy" data-target="' + esc(id) + '">' + esc(r.profiles[id].name) + '</button>').join('') + '<button class="btn ghost" data-act="chooser" data-c="">Cancel</button></div></section>';
    }

    /** Top of the Prospect's screen once their secret is out. (The button itself is the bar pinned to the bottom.) */
    function foundSecret() {
      return st.priv.secretStatus === 'confirmed' ? '<section class="found-sec"><p class="ok center">🔓 Your secret is out. The Peddler earned $25.</p></section>' : '';
    }
    /** "They found my secret!" pinned to the bottom of the Prospect's phone from the pitch until the money is revealed. */
    function secretBar() {
      const v = st.pub, p = st.priv;
      if (!v || !p || p.role !== 'prospect' || ['pitch', 'close', 'scoring'].indexOf(v.phase) < 0 || p.secretStatus === 'confirmed') return '';
      return '<div class="secret-bar">' + (st.confirm === 'reveal'
        ? '<p><b>Did they really figure out your secret?</b></p><div class="confirm"><button class="btn mint" data-act="selfReveal">Yes, award them $25</button><button class="btn ghost" data-act="cancel">Not yet</button></div>'
        : '<button class="btn mint big found-btn" data-act="ask" data-ck="reveal">🔓 They found my secret! · +$25</button>') + '</div>';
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
        const pr = r.profiles[id], found = r.secrets[id] === 'confirmed';
        return '<section class="pros-card' + (found ? ' done' : '') + '" data-key="pf-' + esc(id) + '"><h3>' + esc(pr.name) + ' <span class="muted played">' + esc(playerName(id)) + '</span></h3>' +
          '<p class="bg"><b>Fun fact:</b> ' + esc(pr.background) + '</p>' +
          (found ? '<div class="secret unlocked"><span class="lbl">Secret unlocked +$25</span>' + esc(pr.secret || '') + '</div>'
            : '<p class="secret-clue">🔒 <b>Secret ($25):</b> it grows out of the fun fact and ties to your product. Listen for clues, then guess out loud.</p>' + hintBox(id, pr)) +
          knownDetails(pr) + '</section>';
      }).join('');
      return screw + coach('The Pitch, step by step', [
        { t: 'Let ' + esc(who) + ' say their opening line.' },
        { t: 'Get to know them: age, relationship, family, job, what they want, what worries them. The Investors award <b>+' + U.money(E.DETAIL_BONUS) + '</b> for each one you learn.' },
        { t: 'Spot the secret: ask about the fun fact, follow the clues, and guess out loud for <b>+$25</b>.' },
        { t: 'Sell it, using what you learned. Point at your sketch on the big screen.', try: 'Meet ' + inv.name + '! It ' + String(inv.func).charAt(0).toLowerCase() + String(inv.func).slice(1) + '.' },
        { t: 'Got SCREW!ed? Answer it in 15 seconds, then tap “I’m done responding.”' },
        { t: 'Finished? Tap “I’m done pitching” below.' }
      ]) + prospects + '<section><h2>' + esc(inv.name) + '</h2>' + (inv.slogan ? '<p class="slogan">“' + esc(inv.slogan) + '”</p>' : '') +
        '<div class="hand">' + '<div class="deck deck-item"><span class="deck-k">Item</span><span class="deck-t">' + esc(inv.item) + '</span></div><div class="deck deck-func"><span class="deck-k">Function</span><span class="deck-t">' + esc(inv.func) + '</span></div></div>' +
        (!r.activeScrew ? confirmBtn('pdone', 'I’m done pitching', 'pitchDone', {}, 'ghost') : '') + '</section>' + insiderUse() + daddyUse() + notes();
    }

    function prospectPitch() {
      const v = st.pub, r = v.round, p = st.priv;
      const t = v.timer.main;
      const remaining = t ? (t.running ? t.remaining - (Date.now() - st.recvAt) : t.remaining) : 0;
      if (p.screwPlayed) {
        const sv = (r.screwVotes || {})[p.pid], t = p.screwPlayed.tally;
        return foundSecret() + charSheet() + '<section class="screw-live">' + U.screwIcon() + '<div class="screw-word">SCREW!</div><h3>You played ' + esc(p.screwPlayed.card.t) + '</h3><p>' + esc(p.screwPlayed.card.d) + '</p>' +
          (p.screwPlayed.result ? '<p class="muted">The table says: ' + esc({ done: 'they nailed it', missed: 'they missed it', split: 'split decision', cancelled: 'cancelled with NOT TODAY!' }[p.screwPlayed.result]) + (t ? ' (' + t.done + '–' + t.missed + ')' : '') + '</p>'
            : sv && sv.open ? '<p class="muted">The Investors are voting… ' + sv.n + ' of ' + sv.of + ' in</p>' : '') + '</section>';
      }
      let why = '';
      if (r.activeScrew) why = 'Another SCREW! is in progress.';
      else if (v.hostPaused) why = 'The game is paused.';
      else if (remaining <= E.SCREW_LOCKOUT_MS) why = 'Too late: no SCREW! in the final 10 seconds.';
      return foundSecret() + charSheet() + screwChips(!why, why);
    }

    function prospectClose() {
      const p = st.priv, r = st.pub.round;
      const raised = !!r.objections[p.pid];
      return foundSecret() + charSheet() + '<section><h2>Objections + Close</h2>' + (raised ? '<p class="ok">You raised your objection ✓</p>' : '<p class="muted">Raise one final objection. The Peddler has to address it and ask for the sale.</p><button class="btn red big" data-act="objection">I have an objection!</button>') + '</section>' + verdictBlock();
    }
    function verdictBlock() {
      const p = st.priv;
      return '<section><h3>Would your character buy it?</h3><p class="muted">Revealed with the money. It doesn’t change the score.</p><div class="btn-row">' +
        '<button class="btn ' + (p.verdict === 'buy' ? 'mint' : 'ghost') + '" data-act="verdict" data-buy="1">Buy</button><button class="btn ' + (p.verdict === 'pass' ? 'red' : 'ghost') + '" data-act="verdict" data-buy="0">Pass</button></div></section>';
    }

    function scorecard(canSubmit) {
      const v = st.pub, r = v.round, p = st.priv;
      if (!r) return '';
      const k = 'sc-r' + r.n;
      const base = p.scorecard || { cats: {}, prospects: {} };
      const sc = st.drafts[k] || (st.drafts[k] = { cats: Object.assign(C.categories.reduce((o, c) => { o[c.id] = 25; return o; }, {}), base.cats), prospects: Object.assign({}, base.prospects) });
      const total = C.categories.reduce((s, c) => s + Number(sc.cats[c.id] || 0), 0);
      return '<section class="scorecard"><div class="sec-head"><h3>' + (canSubmit ? 'Your scorecard' : 'Scorecard (submit opens after the close)') + '</h3><span class="sc-total">' + U.money(total) + '<em>/ $300</em></span></div>' +
        '<details class="score-guide"><summary>Scoring guide</summary>' + C.scoreAnchors.map((a, k) => '<p><b class="sl-band b' + k + '">$' + a.min + '–$' + a.max + ' · ' + esc(a.name) + '</b> ' + esc(a.desc) + '</p>').join('') + '</details>' +
        C.categories.map((c) => '<label class="slider" data-key="sl-' + c.id + '"><span class="sl-top"><b>' + esc(c.name) + '</b><span class="sl-val">' + U.money(sc.cats[c.id]) + ' <em class="sl-band b' + C.scoreAnchors.indexOf(C.anchorFor(sc.cats[c.id])) + '">' + esc(C.anchorFor(sc.cats[c.id]).name) + '</em></span></span><span class="muted sl-hint">' + esc(c.hint) + '</span>' +
          '<input type="range" min="0" max="50" step="5" id="sc-' + c.id + '" data-score="cats.' + c.id + '" value="' + Number(sc.cats[c.id]) + '"></label>').join('') +
        '<h4>Prospect role-play awards (optional)</h4>' + r.prospects.map((id) => '<label class="slider" data-key="slp-' + esc(id) + '"><span class="sl-top"><b>' + esc(r.profiles[id].name) + '</b><span class="sl-val">' + U.money(sc.prospects[id] || 0) + '</span></span><span class="muted sl-hint">Stayed in character, believable, answered fairly, added fun.</span>' +
          '<input type="range" min="0" max="25" step="5" id="scp-' + esc(id) + '" data-score="prospects.' + esc(id) + '" value="' + Number(sc.prospects[id] || 0) + '"></label>').join('') +
        (canSubmit && v.settings.trimOutliers && r.phils.length >= E.OUTLIER_MIN_CARDS ? '<p class="hint">Score fairly: a scorecard more than ' + U.money(E.OUTLIER_GAP) + ' away from the rest of the room gets set aside.</p>' : '') +
        (canSubmit ? '<button class="btn gold big" data-act="submitScore">' + (p.scorecard ? 'Update my scorecard' : 'Submit scorecard') + '</button>' + (p.scorecard ? '<p class="ok center">Submitted ✓ You can change it until the reveal.</p>' : '') : '') + '</section>';
    }

    /** Secret Sleuth: during the pitch, pick the Prospect's secret from 4 options for +$10.
     *  A pick locks once that secret is uncovered, and all picks lock when the pitch ends. */
    function sleuthBlock() {
      const list = st.priv.sleuth, picks = st.priv.sleuthPicks || {};
      if (!list || !list.length || st.pub.phase === 'reveal') return '';
      const open = st.pub.phase === 'pitch';
      return '<section class="sleuth"><div class="sleuth-head"><span class="eyebrow">Secret Sleuth</span><b>' + U.money(E.SLEUTH_BONUS) + ' for each secret you guess right</b></div>' +
        '<p class="muted">' + (open ? 'Which one is the Prospect’s secret? Listen for clues. You can change your guess until the Peddler uncovers it.' : 'Guesses are locked. Results at the Money Reveal.') + '</p>' +
        list.map((t) => '<fieldset class="sleuth-q" data-key="sq-' + esc(t.pid) + '"><legend>' + esc(t.name) + (t.locked && open ? ' · locked' : '') + '</legend>' + t.options.map((o, i) =>
          '<button type="button" class="sleuth-opt' + (picks[t.pid] === i ? ' on' : '') + '" data-act="sleuthPick" data-pid="' + esc(t.pid) + '" data-idx="' + i + '" aria-pressed="' + (picks[t.pid] === i) + '"' + (t.locked ? ' disabled' : '') + '>' + esc(o) + '</button>').join('') + '</fieldset>').join('') + '</section>';
    }

    function sleuthResults() {
      const p = st.priv;
      if (!p.sleuth || !p.sleuth.length || !p.sleuthAnswers) return '';
      const mine = p.sleuthPicks || {};
      const res = p.sleuthResult || { correct: 0, of: p.sleuth.length, amount: 0 };
      return '<section class="sleuth"><div class="sleuth-head"><span class="eyebrow">Secret Sleuth</span><b>' + res.correct + ' of ' + res.of + ' right · +' + U.money2(res.amount) + '</b></div>' +
        p.sleuth.map((t) => {
          const pick = mine[t.pid], ans = p.sleuthAnswers[t.pid];
          if (ans === undefined) return '';
          return '<div class="sleuth-res" data-key="sr-' + esc(t.pid) + '"><b>' + esc(t.name) + '</b><span>' + esc(t.options[ans]) + '</span>' +
            (pick === undefined ? '<em class="muted">No pick</em>' : pick === ans ? '<em class="ok">You got it ✓</em>' : '<em class="err">You picked: ' + esc(t.options[pick]) + '</em>') + '</div>';
        }).join('') + '</section>';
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
        '<p>Tonight so far: <b>' + U.money2(p.earned) + '</b></p></section>' + sleuthResults() + hof + shop() + wallet();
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
      const objected = r.prospects.filter((id) => r.objections[id]).map((id) => r.profiles[id].name);
      return coach('Objections + Close', [
        { t: objected.length ? 'Answer each objection out loud: ' + objected.map(esc).join(', ') + '.' : 'Wait for objections. Prospects raise them on their phones.', done: false },
        { t: 'The Investors can send Prospects funny objections too. Answer those as well.' },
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

    /** Investors vote an objection onto a Prospect's phone during Objections + Close. */
    function objectBoard() {
      const b = st.priv.objectBoard;
      if (!b) return '';
      const need = Math.floor(b.voters / 2) + 1;
      if (b.sent >= b.max) return '<section class="object-board"><h3>Investor objections</h3><p class="muted">All ' + b.max + ' objections sent this round. Nice heckling.</p></section>';
      return '<section class="object-board"><div class="sec-head"><h3>Send an objection</h3><span class="muted">' + b.sent + ' of ' + b.max + ' sent</span></div>' +
        '<p class="muted">' + (need === 1 ? 'Tap one and it pops up' : 'Vote for one. When ' + need + ' Investors agree, it pops up') + ' on a Prospect’s phone, and they have to act it out.</p>' +
        b.options.map((o, i) => '<button type="button" class="object-opt' + (b.mine === i ? ' on' : '') + '" data-act="objectVote" data-idx="' + i + '"><span>' + esc(o) + '</span><b>' + b.counts[i] + '/' + need + '</b></button>').join('') +
        '<p class="hint">One every 20 seconds, up to ' + b.max + ' per round.</p></section>';
    }
    /** Investor moves: vote a SCREW! onto the Peddler, or a secret challenge onto the Prospect. A majority sends it. */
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
      return '<section class="inv-moves"><h3>Investor moves</h3><p class="muted">' + (need === 1 ? 'Tap a card to send it.' : 'Vote for a card. When ' + need + ' Investors agree, it’s sent.') + '</p>' +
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
      U.morph(root, '<div class="phone">' + header() + banners() + '<main class="ph-body" data-key="pb-' + (st.pub ? st.pub.phase + '-' + (st.priv && st.priv.role) : 'x') + '">' + body() + '</main>' + secretBar() + screwPop() + (objectPop() || challengePop()) + '</div>');
      mountPads();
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
      else if (a === 'spin') { if (!st.spin[d.deck]) spin(d.deck); }
      else if (a === 'surprise') { if (!st.spin.item && !st.spin.func) { spin('item'); spin('func', 700); } }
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
      else if (a === 'answer') send({ type: 'secretAnswer', yes: d.yes === '1' });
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
      else if (a === 'selfReveal') { send({ type: 'secretAnswer', yes: true }); st.confirm = null; }
      else if (a === 'vote') { st.priv.votes = Object.assign({}, st.priv.votes, { [d.cat]: d.key2 }); send({ type: 'vote', cat: d.cat, key: d.key2 }); }
      else if (a === 'briefed') { if (st.pub.round) { st.pub.round.briefed = Object.assign({}, st.pub.round.briefed, { [st.priv.pid]: true }); } send({ type: 'briefed' }); }
      else if (a === 'screw') { send({ type: 'screw', idx: Number(d.idx) }); st.confirm = null; U.vibrate(100); }
      else if (a === 'pitchDone') { send({ type: 'pitchDone' }); st.confirm = null; }
      else if (a === 'objection') send({ type: 'objection' });
      else if (a === 'verdict') { st.priv.verdict = d.buy === '1' ? 'buy' : 'pass'; send({ type: 'verdict', buy: d.buy === '1' }); }
      else if (a === 'submitScore') { const k = 'sc-r' + r.n; send({ type: 'scorecard', cats: st.drafts[k].cats, prospects: st.drafts[k].prospects }); U.toast('Scorecard sent'); }
      else if (a === 'sleuthPick') { st.priv.sleuthPicks = Object.assign({}, st.priv.sleuthPicks, { [d.pid]: Number(d.idx) }); send({ type: 'sleuthPick', target: d.pid, idx: Number(d.idx) }); }
      else if (a === 'insiderGo') { send({ type: 'nepo', card: 'insider', phil: draft('it-phil', r.phils[0]), target: draft('it-target', r.prospects[0]) }); st.chooser = null; }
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
