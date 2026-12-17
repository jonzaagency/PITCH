/* P!TCH the TV / Host screen. Shows the shared stage and the Host controls.
 * Reads straight from the engine (the Host device runs the game). */
(function (P) {
  const U = P.ui, E = P.engine, C = P.content;
  const esc = U.esc;

  const PHASE_TITLE = {
    lobby: 'Lobby', roles: 'Up Next', brief: 'Role Briefing', lab: 'Creation Lab', pitch: 'The Pitch',
    close: 'Objections + Close', scoring: 'Scoring', reveal: 'Money Reveal', awards: 'Awards', final: 'Final Results'
  };
  // the numbered round sequence (fact-finding happens inside the pitch)
  const STEPS = [['lab', 'Creation Lab'], ['pitch', 'The Pitch'], ['close', 'Objections + Close'], ['scoring', 'Money Reveal']];

  function create(root, opts) {
    const game = opts.game;
    const ui = { manage: null, settings: false, rulings: false, peek: {}, hof: false, confirm: null, menu: false };
    let lastFeed = null, lastPhase = null, lastScrew = null, recvAt = Date.now(), view = null;

    function host(cmd, args) {
      if (cmd === 'nextRound' || cmd === 'startNow' || cmd === 'end') saveHof();
      const res = game.host(cmd, args);
      if (res && !res.ok && res.error) U.toast(res.error, 'warn');
      return res;
    }
    function saveHof() { saveHofList(game.hofEntries()); }
    game.on('roundOver', saveHof); // the automatic next round
    function saveHofList(add) {
      if (!add.length) return;
      const list = U.store.get('pitch.hof', []);
      add.forEach((e) => { if (!list.some((x) => x.key === e.key)) list.unshift(e); });
      while (list.length > 40) list.pop();
      if (!U.store.set('pitch.hof', list)) { list.forEach((x, i) => { if (i > 12) x.image = null; }); U.store.set('pitch.hof', list); }
    }

    const asset = (ref) => (ref && game.assets[ref.id]) || null;
    const player = (id) => game.s.players[id] || { name: '(left)', color: '#777', id };

    // ---------- pieces ----------
    function stepper(phase) {
      const idx = STEPS.findIndex((s) => s[0] === phase || (s[0] === 'scoring' && (phase === 'reveal')));
      if (idx < 0) return '';
      return '<ol class="steps">' + STEPS.map((s, i) => '<li class="' + (i < idx ? 'done' : i === idx ? 'now' : '') + '"><span class="n">' + (i + 1) + '</span>' + esc(s[1]) + '</li>').join('') + '</ol>';
    }
    function chip(p, extra) {
      return '<span class="chip' + (p.connected === false ? ' off' : '') + '">' + U.avatar(p) + '<span class="chip-name">' + esc(p.name) + '</span>' + (extra || '') + '</span>';
    }
    function deckCard(kind, label, text) {
      return '<div class="deck deck-' + kind + '"><span class="deck-k">' + label + '</span><span class="deck-t">' + esc(text || '?') + '</span></div>';
    }
    function portrait(r, id, size) {
      const img = asset(r.portraits[id]);
      return '<div class="portrait ' + (size || '') + '">' + (img ? '<img alt="Portrait of ' + esc(r.profiles[id].name) + '" src="' + img + '">' : '<span class="portrait-empty">?</span>') + '</div>';
    }
    /** The Prospect portfolio: portrait, fun fact, and the hidden details. Each detail flips open when an Investor awards it. */
    function portfolio(v, id, extra) {
      const r = v.round, pr = r.profiles[id], n = pr.learned || 0;
      return '<article class="portfolio" data-key="pf-' + esc(id) + '"><div class="eyebrow">Prospect portfolio</div>' +
        '<div class="pf-top">' + portrait(game.s.round, id) + '<div class="pf-id"><h2>' + esc(pr.full || pr.name) + '</h2>' +
        '<p class="bg"><b>Fun fact:</b> ' + esc(pr.background) + '</p></div></div>' +
        '<div class="pf-head"><h3>Hidden facts</h3><span class="pf-count">' + n + ' of ' + C.detailFields.length + ' found · +' + U.money(n * E.DETAIL_BONUS) + '</span></div>' +
        '<div class="pf-grid">' + C.detailFields.map((f) => pr[f.id] != null
          ? '<div class="pf-fact open" data-key="pff-' + f.id + '"><span>' + esc(f.name) + '</span><b>' + esc(C.detailText(f.id, pr)) + '</b></div>'
          : '<div class="pf-fact" data-key="pff-' + f.id + '"><span>' + esc(f.name) + '</span><b>?</b><em>+' + U.money(E.DETAIL_BONUS) + '</em></div>').join('') + '</div>' +
        (extra || '') + '</article>';
    }
    function leaderboard(v, limit) {
      const list = v.standings.slice(0, limit || 8);
      if (!list.length) return '';
      return '<ol class="board">' + list.map((p, i) => '<li data-key="lb-' + esc(p.id) + '"' + (p.connected ? '' : ' class="off"') + '><span class="rank">' + (i + 1) + '</span>' + U.avatar(p) +
        '<span class="nm">' + esc(p.name) + '</span><span class="amt">' + U.money(p.earned) + '</span></li>').join('') + '</ol>';
    }
    function inventionShow(v, compact) {
      const r = game.s.round, inv = v.round.invention;
      const img = asset(r.invention.sketch);
      return '<div class="showcase' + (compact ? ' compact' : '') + '">' +
        '<div class="sketch">' + (img ? '<img alt="Sketch of ' + esc(inv.name) + '" src="' + img + '">' : '<span class="portrait-empty">No sketch</span>') + '</div>' +
        '<div class="show-info"><div class="eyebrow">' + esc(player(r.peddler).name) + ' presents</div><h2 class="prod">' + esc(inv.name) + '</h2>' +
        (inv.slogan ? '<p class="slogan">“' + esc(inv.slogan) + '”</p>' : '') +
        '<div class="decks">' + deckCard('item', 'Item', inv.item) + deckCard('func', 'Function', inv.func) + '</div></div></div>';
    }

    // ---------- phases ----------
    function lobby(v) {
      const url = opts.joinUrl || '';
      const shortUrl = url.replace(/^https?:\/\//, '').replace(/\?.*$/, '').replace(/\/$/, '');
      const qr = opts.practice ? '' : U.qr(url + (url.indexOf('?') < 0 ? '?' : '&') + 'room=' + v.code);
      const players = v.players;
      return '<section class="lobby">' +
        (opts.practice ? '<div class="join-card practice-note">' + U.logo('lobby') + '<div class="eyebrow">Practice mode</div><h2>Everyone plays on this screen</h2><p>Use the phone panel to act as each player. Turn on bots to let the other players act on their own.</p><button class="btn ghost" data-act="tutorial">▶ How to play</button></div>' :
          '<div class="join-card">' + U.logo('lobby') + '<div class="eyebrow">Join on your phone</div><p class="join-url">' + esc(shortUrl) + '</p>' +
          '<div class="code-tag" aria-label="Room code ' + esc(v.code.split('').join(' ')) + '">' + esc(v.code) + '</div>' +
          (qr ? '<div class="qr">' + qr + '</div>' : '') + '<p class="muted">3 to 20+ players. Phones are the controllers; this screen is the stage.</p><button class="btn ghost" data-act="tutorial">▶ How to play</button></div>') +
        '<div class="lobby-main"><div class="lobby-head"><h2>Players <span class="count">' + players.filter((p) => p.connected).length + '</span></h2>' +
        '<button class="btn gold big" data-act="start"' + (players.filter((p) => p.connected).length < 3 ? ' disabled' : '') + '>Start the game</button></div>' +
        (players.length ? '<div class="pgrid">' + players.map((p) => '<button class="pcard' + (p.connected ? '' : ' off') + '" data-key="pc-' + esc(p.id) + '" data-act="manage" data-pid="' + esc(p.id) + '">' + U.avatar(p, 'lg') +
          '<span class="pc-name">' + esc(p.name) + '</span><span class="pc-roles">' + E.ROLES.filter((r) => p.prefs[r] && !p.excluded[r]).map((r) => '<i class="dot dot-' + r + '" title="' + U.roleName(r) + '"></i>').join('') + '</span></button>').join('') + '</div>'
          : '<div class="empty"><p>Waiting for players…</p><p class="muted">You need at least 3 to start.</p></div>') +
        settingsPanel(v, true) + '</div></section>';
    }

    function settingsPanel(v, inline) {
      if (!inline && !ui.settings) return '';
      const st = v.settings;
      const num = (k, label) => '<label class="set-num"><span>' + label + '</span><input type="number" min="5" max="900" step="5" id="set-' + k + '" data-set="timers.' + k + '" value="' + st.timers[k] + '"><em>sec</em></label>';
      return '<div class="settings' + (inline ? ' inline' : ' panel') + '"><div class="set-head"><h3>Game settings</h3>' + (inline ? '' : '<button class="btn ghost sm" data-act="settings">Close</button>') + '</div>' +
        '<div class="set-grid">' + num('brief', 'Role briefing') + num('lab', 'Creation Lab') + num('pitch', 'The Pitch') + num('close', 'Objections + Close') + num('screw', 'SCREW! response') + '</div>' +
        '<div class="set-row"><span>Rounds</span><div class="seg">' + [0, 3, 5, 8].map((n) => '<button data-act="setRounds" data-n="' + n + '" class="' + (st.rounds === n ? 'on' : '') + '">' + (n ? n : 'Everyone pitches once') + '</button>').join('') + '</div></div>' +
        '<label class="set-row toggle"><span>Move on automatically when time runs out or everyone is done</span><input type="checkbox" id="set-auto" data-set="autoAdvance"' + (st.autoAdvance ? ' checked' : '') + '></label>' +
        '<label class="set-row toggle"><span>Set aside a scorecard that is way out of line (more than ' + U.money(E.OUTLIER_GAP) + ' from the middle, with 4+ Investors)</span><input type="checkbox" id="set-trim" data-set="trimOutliers"' + (st.trimOutliers ? ' checked' : '') + '></label>' +
        '<label class="set-row toggle"><span>Keep the game moving: ' + E.AUTO_NEXT_SEC + ' seconds after the Money Reveal, show the next table of roles, then start the round ' + E.ROLES_SEC + ' seconds later (tap a player to stop and change roles)</span><input type="checkbox" id="set-autonext" data-set="autoNext"' + (st.autoNext !== false ? ' checked' : '') + '></label>' +
        '<label class="set-row toggle"><span>Role briefing at the start of each round (turn off for veteran players)</span><input type="checkbox" id="set-brief" data-set="briefing"' + (st.briefing ? ' checked' : '') + '></label>' +
        '<label class="set-row toggle"><span>End-of-night awards vote before the final results</span><input type="checkbox" id="set-awards" data-set="awards"' + (st.awards ? ' checked' : '') + '></label>' +
        '<label class="set-row"><span>Background music volume</span><input type="range" min="0" max="100" step="5" id="set-musicvol" data-set="musicVol" value="' + U.music.volume() + '"></label>' +
        '<label class="set-row toggle"><span>Narrator voice (host lines at big moments)</span><input type="checkbox" id="set-narrator" data-set="narrator"' + (U.narrator && U.narrator.isOn() ? ' checked' : '') + '></label>' +
        '<label class="set-row toggle"><span>Sound effects on this screen</span><input type="checkbox" id="set-sound" data-set="sound"' + (!U.muted ? ' checked' : '') + '></label></div>';
    }

    function roles(v) {
      const pr = v.proposal;
      const need = v.need;
      let banner = '';
      if (need) {
        banner = need.role === 'players'
          ? '<div class="banner warn">Waiting for ' + need.count + ' more player' + (need.count > 1 ? 's' : '') + ' to connect.</div>'
          : '<div class="banner warn"><b>We need a volunteer ' + esc(U.roleName(need.role)) + '!</b> Nobody available has opted in. Tap “Volunteer” on your phone.</div>';
      }
      const col = (title, ids, role) => '<div class="rcol rcol-' + role + '"><h3>' + title + '</h3>' + (ids && ids.length ? ids.map((id) =>
        '<button class="rplayer" data-key="rp-' + esc(id) + '" data-act="manage" data-pid="' + esc(id) + '">' + U.avatar(player(id), role === 'peddler' ? 'xl' : 'lg') + '<span>' + esc(player(id).name) + '</span></button>').join('') : '<p class="muted">Nobody</p>') + '</div>';
      return '<section class="roles">' + banner +
        '<div class="round-title"><div class="eyebrow">Round ' + (v.roundNo + 1) + '</div><h2>Here is the table</h2><p class="muted">Tap a player to move them. Roles respect everyone’s opt-outs.</p>' +
          (v.timer.main ? '<p class="banner">The round starts by itself when the timer runs out. Tap a player or <b>Shuffle</b> to stop the timer and change roles.</p>' : '') + '</div>' +
        (pr ? '<div class="rcols">' + col('Peddler', [pr.peddler], 'peddler') + col('Prospect', pr.prospects, 'prospect') + col('Investors', pr.phils, 'phil') + (pr.sitOut.length ? col('Sitting out', pr.sitOut, 'sitout') : '') + '</div>' : '') +
        '<div class="actions">' + '<button class="btn ghost" data-act="shuffle">Shuffle roles</button>' +
        '<button class="btn gold big" data-act="begin"' + (v.proposalError ? ' disabled' : '') + '>Start the round</button></div>' +
        (v.proposalError && pr ? '<p class="err center">' + esc(v.proposalError) + '</p>' : '') +
        '<p class="center muted shop-note">The <b>NEPO BABY!</b> shop is open on everyone’s phone until the round starts.</p>' +
        (v.roundNo ? '<div class="side-board"><h3>Session money</h3>' + leaderboard(v, 10) + '</div>' : '') + '</section>';
    }

    /** The Investors on one crew ('score' or 'screw'); a lone Investor is on both. */
    function crewIds(r, kind) { return r.phils.filter((id) => (r.crew || {})[id] === kind || (r.crew || {})[id] === 'both' || !(r.crew || {})[id]); }
    function brief(v) {
      const r = v.round, st = v.settings.timers;
      const who = (ids, role, title) => '<div class="rcol rcol-' + role + '"><h3>' + (title || (role === 'peddler' ? 'Peddler' : role === 'prospect' ? 'Prospect' : 'Investors')) + '</h3>' +
        ids.map((id) => '<div class="rplayer" data-key="br-' + esc(id) + '">' + U.avatar(player(id), 'lg') + '<span>' + esc(player(id).name) + '</span>' + (r.briefed[id] ? '<span class="ok">Ready ✓</span>' : '') + '</div>').join('') + '</div>';
      const mm = (sec) => U.fmtTime(sec * 1000);
      return '<section class="brief"><div class="round-title"><h2>Check your phone for your role</h2><p class="muted">Read it, then tap “Got it.”</p></div>' +
        '<div class="rcols">' + who([r.peddler], 'peddler') + who(r.prospects, 'prospect') +
          (r.phils.length > 1 ? who(crewIds(r, 'score'), 'phil', 'Scorers') + who(crewIds(r, 'screw'), 'phil rcol-screw', 'Screwers') : who(r.phils, 'phil', 'Investor')) + '</div>' +
        '<ol class="brief-steps"><li><b>Creation Lab</b> ' + mm(st.lab) + '<span>The Peddler invents; the Prospect draws their character.</span></li>' +
        '<li><b>The Pitch</b> ' + mm(st.pitch) + '<span>The Peddler gets to know the Prospect and sells to them. Scorers award ' + U.money(E.DETAIL_BONUS) + ' for every hidden fact learned; the secret is $25.' + (v.settings.sleuth ? ' Scorers also guess the secret.' : '') + ' Screwers SCREW! the Peddler and send the Prospect secret challenges.</span></li>' +
        '<li><b>Objections + Close</b> ' + mm(st.close) + '<span>The Investors vote on the objection the Prospect raises; the Peddler defends it and asks for the sale.</span></li>' +
        '<li><b>Money Reveal</b><span>Scorers score three categories, $0–$50 each. Investors who called SOLD or NO SALE right split the pot.</span></li></ol></section>';
    }

    function lab(v) {
      const r = v.round;
      return '<section class="lab"><div class="lab-ped">' + U.avatar(player(r.peddler), 'xl') + '<div><div class="eyebrow">Peddler</div><h2>' + esc(player(r.peddler).name) + ' is inventing' + '</h2>' +
        '<p>' + (r.labDone[r.peddler] ? '<span class="ok">Ready ✓</span>' : 'Choosing an Item and a Function, then sketching it.') + '</p></div></div>' +
        '<div class="lab-pros"><h3>The Prospect is drawing their character</h3><div class="lab-grid">' + r.prospects.map((id) =>
          '<div class="lab-p" data-key="lp-' + esc(id) + '">' + U.avatar(player(id), 'lg') + '<span>' + esc(player(id).name) + '</span>' + (r.labDone[id] ? '<span class="ok">Ready ✓</span>' : '<span class="muted">Drawing…</span>') + '</div>').join('') + '</div></div>' +
        '<p class="center muted">Scorers: watch for facts. Screwers: get your SCREW! cards ready.</p></section>';
    }


    /** SCREW! status for a Prospect, shown under their portfolio. */
    function screwTag(v, id) {
      const r = v.round, pl = r.screwPlayed[id];
      if (!pl) return '<div class="pf-tags"><span class="tag">SCREW! in hand</span></div>';
      const sv = (r.screwVotes || {})[id], t = pl.tally;
      return '<div class="pf-tags"><span class="tag red">' + esc(pl.card.t) + ({ done: ' · nailed it', missed: ' · missed it', split: ' · split decision', cancelled: ' · NOT TODAY!' }[pl.result] || '') + (t ? ' (' + t.done + '–' + t.missed + ')' : '') + '</span>' +
        (sv && sv.open && !(r.activeScrew && r.activeScrew.by === id) ? '<span class="tag">Investors voting · ' + sv.n + ' of ' + sv.of + '</span>' : '') + '</div>';
    }

    /** Secret challenges sent to a Prospect: hidden while in play, revealed once the Investors have judged them. */
    function challengeTags(v, id) {
      const list = (v.round.challenges || []).filter((c) => c.to === id);
      if (!list.length) return '';
      return '<div class="pf-tags ch-tags">' + list.map((c) => c.open
        ? '<span class="tag violet" data-key="cht-' + c.n + '">🎭 Secret challenge in play · ' + c.votes + ' of ' + c.of + ' judged</span>'
        : '<span class="tag ' + (c.result === 'done' ? 'ok' : '') + '" data-key="cht-' + c.n + '">🎭 “' + esc(c.text) + '” · ' + (c.result === 'done' ? 'pulled it off +' + U.money(E.CHALLENGE_BONUS) : 'missed it') + '</span>').join('') + '</div>';
    }
    /** SCREW! cards the Investors sent the Peddler. */
    function investorScrewTags(v) {
      const r = v.round, ids = Object.keys(r.screwPlayed).filter((by) => by.indexOf('investors-') === 0);
      if (!ids.length) return '';
      return '<div class="pf-tags">' + ids.map((by) => {
        const pl = r.screwPlayed[by], sv = (r.screwVotes || {})[by], t = pl.tally;
        return '<span class="tag red" data-key="ist-' + by + '">Investor SCREW!: ' + esc(pl.card.t) + ({ done: ' · nailed it', missed: ' · missed it', split: ' · split decision', cancelled: ' · NOT TODAY!' }[pl.result] || '') + (t ? ' (' + t.done + '–' + t.missed + ')' : '') +
          (sv && sv.open && !(r.activeScrew && r.activeScrew.by === by) ? ' · voting ' + sv.n + ' of ' + sv.of : '') + '</span>';
      }).join('') + '</div>';
    }

    /** The Pitch: Prospect portfolio on the left, the Peddler's product on the right. */
    function pitch(v) {
      const r = v.round;
      return '<section class="pitch duo">' +
        '<div class="duo-left">' + r.prospects.map((id) => portfolio(v, id, screwTag(v, id) + challengeTags(v, id))).join('') + '</div>' +
        '<div class="duo-right">' + inventionShow(v) + investorScrewTags(v) +
        '<p class="duo-call"><b>' + esc(player(r.peddler).name) + ':</b> get to know ' + esc(r.prospects.map((id) => r.profiles[id].name).join(', ')) + ', then sell it to them. ' +
        '<b>Scorers:</b> tap each fact the moment the Peddler learns it (+' + U.money(E.DETAIL_BONUS) + ').' + ' <b>Screwers:</b> vote SCREW!s and secret challenges onto the table.</p>' +
        betPill(v) + '</div></section>';
    }

    /** How many Investors have bet, and the pot (never which way). */
    function betPill(v) {
      const b = v.round && v.round.bets;
      if (!b || !b.of) return '';
      return '<p class="center"><span class="tv-bets">💰 ' + b.placed + ' of ' + b.of + ' Investors bet · pot ' + U.money(b.stake * b.placed) + (b.open ? ' · bets close when the pitch ends' : ' · bets locked') + '</span></p>';
    }

    function close(v) {
      const r = v.round;
      const tags = (id) => '<div class="pf-tags">' + (r.objections[id] ? '<span class="tag red">Objection raised</span>' : '<span class="tag">No objection yet</span>') +
        (r.verdicts[id] ? '<span class="tag ok">Decided</span>' : '') + '</div>' + challengeTags(v, id);
      return '<section class="close duo">' +
        '<div class="duo-left">' + r.prospects.map((id) => portfolio(v, id, tags(id))).join('') + '</div>' +
        '<div class="duo-right">' + objectionQuotes(v) + inventionShow(v, true) +
        objectionShow(v) + betPill(v) + '</div></section>';
    }

    /** The objection the Investors picked, big at the top of the close screen. */
    function objectionQuotes(v) {
      const r = v.round, sent = (r.objectVote && r.objectVote.sent) || [];
      return sent.map((o) => '<p class="tv-objection"><span class="eyebrow">The objection · ' + esc(r.profiles[o.to].name) + '</span>' + esc(o.text) + '</p>').join('');
    }
    /** The Investors' objection vote, then the objection itself for the Peddler to defend. */
    function objectionShow(v) {
      const r = v.round, ov = r.objectVote, ped = esc(player(r.peddler).name);
      const sent = (ov && ov.sent) || [];
      const voting = ov && ov.open ? '<p class="center"><span class="tv-bets">🗳️ Investors are voting on the objection · ' + ov.votes + ' of ' + ov.of + ' voted</span></p>' : '';
      return voting + '<p class="duo-call">' + (sent.length ? 'Prospect: raise the objection, in character. ' + ped + ': defend it and <b>ask for the sale</b>.' : 'The Investors are picking the objection. ' + ped + ': get ready to defend it, then <b>ask for the sale</b>.') + '</p>';
    }

    function scoring(v) {
      const r = v.round;
      const live = (id) => (v.players.find((x) => x.id === id) || {}).connected;
      let scorers = crewIds(r, 'score').filter(live);
      if (!scorers.length) scorers = r.phils;
      const inN = scorers.filter((id) => r.scorecardsIn.indexOf(id) >= 0).length;
      return '<section class="scoring"><div class="round-title"><div class="eyebrow">Scorers</div><h2>Score the pitch on your phone</h2><p class="muted">Three categories, $0 to $50 each. Score what you saw, not who you like.</p>' +
        '</div>' +
        '<div class="phil-grid">' + scorers.map((id) => '<div class="phil' + (r.scorecardsIn.indexOf(id) >= 0 ? ' in' : '') + '" data-key="ph-' + esc(id) + '">' + U.avatar(player(id), 'lg') + '<span>' + esc(player(id).name) + '</span>' +
          (r.scorecardsIn.indexOf(id) >= 0 ? '<span class="ok">Scored ✓</span>' : '<span class="muted">Scoring…</span>') + '</div>').join('') + '</div>' +
        '<p class="center">Hidden facts found: <b>' + r.prospects.reduce((n, id) => n + (r.profiles[id].learned || 0), 0) + ' of ' + C.detailFields.length + '</b></p>' +
        '<div class="actions"><button class="btn gold big" data-act="reveal">Reveal the money' + (inN < scorers.length ? ' now (' + inN + '/' + scorers.length + ' in)' : '') + '</button></div></section>';
    }

    function reveal(v) {
      const r = v.round, res = r.results;
      const gr = game.s.round;
      const bars = C.categories.map((c, i) => '<div class="bar-row" style="--d:' + (0.25 * i).toFixed(2) + 's"><span class="bar-name">' + esc(c.name) + '</span><span class="bar"><i style="--w:' + ((res.catAvg[c.id] / 50) * 100).toFixed(1) + '%"></i></span><span class="bar-amt">' + U.money(res.catAvg[c.id]) + '</span></div>').join('');
      const bt = res.bets;
      const vibe = Object.keys(res.reactCount || {}).filter((e) => res.reactCount[e]).map((e) => e + ' ' + res.reactCount[e]).join('   ');
      const betLine = bt ? '<div class="verdict-banner ' + bt.outcome + '">' + (bt.outcome === 'sold' ? '🤝 SOLD!' : '🙅 NO SALE') + '</div>' +
        (bt.pot ? (bt.winners.length ? '<p class="center">Called it: the ' + U.money(bt.pot) + ' pot goes to</p><div class="bet-winners">' + bt.winners.map((id) => '<span class="tag ok">' + esc(player(id).name) + ' +' + U.money2(bt.each) + '</span>').join('') + '</div>'
          : '<p class="center muted">Nobody called it. The ' + U.money(bt.pot) + ' pot goes back to the house.</p>') : '') : '';
      return '<section class="reveal"><div class="rv-main">' + betLine + '<div class="eyebrow">' + esc(player(r.peddler).name) + '’s pitch</div><h2 class="prod">' + esc(r.invention.name) + '</h2>' +
        '<div class="bars">' + bars + '</div>' +
        '<div class="math"><div><span>Average scorecard</span><b>' + U.money2(res.base) + '</b><em>' + res.scorecards + ' scorecard' + (res.scorecards === 1 ? '' : 's') + '</em></div>' +
        '<div class="plus">+</div><div><span>Details learned</span><b>' + U.money2(res.detailBonus || 0) + '</b><em>' + (res.details || 0) + ' × ' + U.money(E.DETAIL_BONUS) + '</em></div>' +
        (res.hypeBonus ? '<div class="plus">+</div><div><span>Hype maxed</span><b>' + U.money2(res.hypeBonus) + '</b><em>🔥 the room went wild</em></div>' : '') +
        (res.hints ? '<div class="plus">−</div><div><span>Hints used</span><b>' + U.money2(res.hintCost) + '</b><em>' + res.hints + ' × ' + U.money(E.HINT_COST) + '</em></div>' : '') + '<div class="plus">=</div>' +
        '<div class="price-tag big-tag"><span>Peddler earns</span><b>' + U.money2(res.total) + '</b></div></div>' +
        (vibe ? '<p class="vibe">Room vibe: ' + vibe + '</p>' : '') +
        (res.setAside && res.setAside.length ? '<p class="set-aside">' + res.setAside.map((x) => 'One ' + U.money(x.total) + ' scorecard was set aside for being way ' + (x.side === 'low' ? 'below' : 'above') + ' the rest of the room.').join(' ') + '</p>' : '') + '</div>' +
        '<div class="rv-side"><h3>The Prospect</h3>' + r.prospects.map((id) => '<div class="rv-pro" data-key="rv-' + esc(id) + '">' + portrait(gr, id, 'sm') + '<div><span><b>' + esc(r.profiles[id].name) + '</b><span class="muted"> · ' + esc(player(id).name) + '</span></span>' +
          '<span class="stamp ' + (r.verdicts[id] === 'buy' ? 'buy' : 'pass') + '">' + (r.verdicts[id] === 'buy' ? 'Would buy' : r.verdicts[id] === 'pass' ? 'Pass' : 'Undecided') + '</span>' +
          '<span class="award">Role-play award ' + U.money2(res.prospectAwards[id]) + '</span>' +
          (res.challenges && res.challenges[id] && res.challenges[id].of ? '<span class="award">Challenges ' + res.challenges[id].done + ' of ' + res.challenges[id].of + ' · +' + U.money2(res.challenges[id].amount) + '</span>' : '') +
          '</div></div>').join('') +
        '<h3>Session money</h3>' + leaderboard(v, 8) + '</div></section>';
    }


    function nomineeImg(c) {
      const src = c.image ? game.assets[c.image.id] : null;
      return src ? '<img alt="" src="' + src + '">' : '';
    }
    function awards(v) {
      const aw = v.awards;
      const voters = v.players.filter((p) => p.connected);
      return '<section class="awards"><div class="round-title"><div class="eyebrow">End-of-night awards</div><h2>Vote on your phone</h2><p class="muted">You can’t vote for yourself. Bragging rights only: no money changes hands.</p></div>' +
        aw.cats.map((c) => '<div class="award-cat" data-key="ac-' + c.id + '"><h3 class="trophy-title">' + esc(c.title) + '</h3><div class="nominees">' +
          c.candidates.map((x) => '<div class="nominee" data-key="nm-' + esc(x.key) + '">' + nomineeImg(x) + '<b>' + esc(x.label) + '</b><span class="muted">' + esc(x.sub) + '</span></div>').join('') + '</div></div>').join('') +
        '<div class="phil-grid">' + voters.map((p) => '<div class="phil' + (aw.voted.indexOf(p.id) >= 0 ? ' in' : '') + '" data-key="av-' + esc(p.id) + '">' + U.avatar(p) + '<span>' + esc(p.name) + '</span>' +
          (aw.voted.indexOf(p.id) >= 0 ? '<span class="ok">Voted ✓</span>' : '<span class="muted">Voting…</span>') + '</div>').join('') + '</div></section>';
    }
    function trophies(v) {
      const res = v.awards && v.awards.results;
      if (!res || !res.length) return '';
      return '<div class="trophies">' + res.map((r) => '<div class="trophy" data-key="tr-' + r.id + '"><span class="eyebrow">' + esc(r.title) + '</span>' +
        (r.winners.length ? r.winners.map((w) => nomineeImg(w) + '<b>' + esc(w.label) + '</b><span class="muted">' + esc(w.sub) + '</span>').join('<hr>') + '<span class="votes">' + r.votes + ' vote' + (r.votes === 1 ? '' : 's') + (r.winners.length > 1 ? ' each · tie' : '') + '</span>'
          : '<span class="muted">No votes</span>') + '</div>').join('') + '</div>';
    }

    function final(v) {
      const st = v.standings;
      const winners = st.filter((p) => p.winner);
      const pod = st.slice(0, 3);
      const tro = trophies(v);
      return '<section class="final"><div class="final-top' + (tro ? ' with-awards' : '') + '"><div class="final-left"><div class="eyebrow">Session champion' + (winners.length > 1 ? 's' : '') + '</div>' +
        '<h2 class="champ">' + (winners.length ? winners.map((w) => esc(w.name)).join(' & ') : 'Nobody earned money yet') + '</h2>' +
        (winners.length > 1 ? '<p class="muted">A tie! Declare co-winners, or run a quick tiebreaker pitch.</p>' : '') +
        '<div class="podium">' + pod.map((p, i) => '<div class="pod pod-' + (i + 1) + '" data-key="pod-' + esc(p.id) + '">' + U.avatar(p, 'xl') + '<b>' + esc(p.name) + '</b><span class="price-tag"><b>' + U.money2(p.earned) + '</b></span><span class="pod-block">' + (i + 1) + '</span></div>').join('') + '</div></div>' +
        (tro ? '<div class="final-right"><div class="eyebrow">End-of-night awards</div>' + tro + '</div>' : '') + '</div>' +
        (st.length > 3 ? '<div class="side-board"><h3>Everyone</h3>' + leaderboard(v, 40) + '</div>' : '') +
        (v.history.length ? '<div class="hist"><h3>Tonight’s inventions</h3><div class="hist-grid">' + v.history.map((h) => '<div class="hist-card" data-key="hc-' + h.n + '">' +
          (h.sketch && game.assets[h.sketch.id] ? '<img alt="Sketch of ' + esc(h.name) + '" src="' + game.assets[h.sketch.id] + '">' : '') + '<b>' + esc(h.name) + '</b><span class="muted">' + esc(h.peddlerName) + ' · ' + U.money2(h.total) + '</span></div>').join('') + '</div></div>' : '') +
        '<div class="actions"><button class="btn ghost" data-act="hof">Hall of Fame</button><button class="btn gold big" data-act="newGame">Play again with these players</button></div></section>';
    }

    // ---------- overlays ----------
    function screwOverlay(v) {
      const r = v.round;
      if (!r || !r.activeScrew) return '';
      const a = r.activeScrew;
      return '<div class="overlay screw-ov" role="alert"><div class="screw-card">' + U.screwIcon() + '<div class="screw-word">SCREW!</div><p class="by">' + esc(a.from || (r.profiles[a.by] || {}).name || 'The Investors') + ' play' + (a.from === 'The Investors' ? '' : 's') + '</p>' +
        '<h2>' + esc(a.card.t) + '</h2><p class="desc">' + esc(a.card.d) + '</p>' + U.timerHTML(v.timer.screw, recvAt, 'screw-timer', true) +
        '<p class="muted">Pitch clock paused. ' + esc(player(r.peddler).name) + ' has ' + v.settings.timers.screw + ' seconds. Then the Screwers vote on their phones: nailed it or missed it?</p>' +
        '<button class="btn ghost" data-act="screwEnd">Response done ›</button></div></div>';
    }
    function daddyOverlay(v) {
      const r = v.round;
      if (!r || !r.daddy) return '';
      return '<div class="overlay daddy-ov" role="alert"><div class="daddy-card"><div class="eyebrow">NEPO BABY! · DADDY MADE A CALL</div><h2>' + esc(r.profiles[r.daddy.target] ? r.profiles[r.daddy.target].name : '') + '</h2>' +
        '<p class="desc">' + esc(r.daddy.text) + '</p><button class="btn gold big" data-act="daddyDone">Done</button></div></div>';
    }
    function manageOverlay(v) {
      if (!ui.manage) return '';
      const p = v.players.find((x) => x.id === ui.manage);
      if (!p) { ui.manage = null; return ''; }
      const inRoles = v.phase === 'roles';
      const elig = (r) => p.prefs[r] || p.volunteer === r;
      return '<div class="overlay" data-act="closeManage"><div class="sheet" data-stop="1"><div class="sheet-head">' + U.avatar(p, 'lg') + '<h3>' + esc(p.name) + '</h3><button class="btn ghost sm" data-act="closeManage">Close</button></div>' +
        (inRoles ? '<p class="muted">Role for the coming round</p><div class="seg wrap">' + ['peddler', 'prospect', 'phil', 'sitout'].map((r) => '<button data-act="setRole" data-pid="' + esc(p.id) + '" data-role="' + r + '"' +
          (r !== 'sitout' && (!elig(r) || p.excluded[r]) ? ' disabled title="Opted out"' : '') + '>' + U.roleName(r) + '</button>').join('') + '</div>' : '') +
        '<p class="muted">Roles this player may get (Host setting)</p><div class="elig">' + E.ROLES.map((r) => '<label class="set-row toggle"><span>' + U.roleName(r) + (p.prefs[r] ? '' : ' <em class="muted">(player opted out)</em>') + '</span>' +
          '<input type="checkbox" id="ex-' + r + '" data-act="exclude" data-pid="' + esc(p.id) + '" data-role="' + r + '"' + (!p.excluded[r] ? ' checked' : '') + '></label>').join('') + '</div>' +
        (ui.confirm === 'kick-' + p.id ? '<div class="confirm"><span>Remove ' + esc(p.name) + ' from the room?</span><button class="btn red" data-act="kick" data-pid="' + esc(p.id) + '">Remove</button><button class="btn ghost" data-act="cancelConfirm">Keep</button></div>'
          : '<button class="btn ghost red-text" data-act="askKick" data-pid="' + esc(p.id) + '">Remove from room</button>') + '</div></div>';
    }
    function hofOverlay() {
      if (!ui.hof) return '';
      const list = U.store.get('pitch.hof', []);
      return '<div class="overlay" data-act="hof"><div class="sheet wide-sheet" data-stop="1"><div class="sheet-head"><h3>Hall of Fame</h3><button class="btn ghost sm" data-act="hof">Close</button></div>' +
        (list.length ? '<div class="hof-grid">' + list.map((e) => '<div class="hof-card">' + (e.image ? '<img alt="' + esc(e.name) + '" src="' + e.image + '">' : '') + '<span class="eyebrow">' + (e.kind === 'invention' ? 'Invention' : 'Prospect') + '</span><b>' + esc(e.name) + '</b>' +
          (e.slogan ? '<em>“' + esc(e.slogan) + '”</em>' : '') + '<span class="muted">by ' + esc(e.creator) + ' · ' + U.money2(e.earned) + '</span></div>').join('') + '</div>'
          : '<p class="muted">Nothing here yet. After a round, the Peddler and Prospects can opt in from their phones to feature their drawings.</p>') + '</div></div>';
    }
    function menuOverlay(v) {
      if (!ui.menu) return '';
      return '<div class="overlay" data-act="menu"><div class="sheet" data-stop="1"><div class="sheet-head"><h3>Host menu</h3><button class="btn ghost sm" data-act="menu">Close</button></div>' +
        '<div class="menu-list"><button class="btn ghost" data-act="settings">Game settings</button><button class="btn ghost" data-act="hof">Hall of Fame</button>' +
        (['reveal', 'roles', 'lobby'].indexOf(v.phase) >= 0 && v.roundNo ? '<button class="btn ghost" data-act="end">Final results</button>' : '') +
        (ui.confirm === 'close' ? '<div class="confirm"><span>' + (opts.practice ? 'Leave practice mode?' : 'Close the room for everyone?') + '</span><button class="btn red" data-act="closeRoom">' + (opts.practice ? 'Leave' : 'Close room') + '</button><button class="btn ghost" data-act="cancelConfirm">Stay</button></div>'
          : '<button class="btn ghost red-text" data-act="askClose">' + (opts.practice ? 'Leave practice mode' : 'Close room and exit') + '</button>') + '</div></div></div>';
    }

    function dock(v) {
      const timed = ['brief', 'lab', 'pitch', 'close'].indexOf(v.phase) >= 0;
      const nextLabel = { brief: 'Start the Creation Lab', lab: 'Start the Pitch', pitch: 'End pitch', close: 'Open scoring' }[v.phase];
      return '<div class="dock">' +
        (timed ? (v.hostPaused ? '<button class="btn gold" data-act="resume">Resume</button>' : '<button class="btn ghost" data-act="pause">Pause</button>') +
          '<button class="btn ghost" data-act="addTime">+30s</button><button class="btn ghost" data-act="next">' + nextLabel + ' ›</button>' : '') +
        (v.phase === 'scoring' ? '<button class="btn gold" data-act="reveal">Reveal the money</button>' : '') +
        (v.phase === 'awards' ? '<button class="btn gold" data-act="finishAwards">Reveal the winners (' + v.awards.voted.length + ' voted)</button>' : '') +
        (v.phase === 'reveal' ? (v.roundsDone ? '<button class="btn ghost" data-act="nextRound">One more round</button><button class="btn gold" data-act="end">Final results</button>'
          : v.timer.main
            ? '<button class="btn ghost" data-act="end">End game now</button>' + (v.hostPaused ? '<button class="btn ghost" data-act="resume">Resume countdown</button>' : '<button class="btn ghost" data-act="pause">Hold</button>') +
              '<button class="btn gold" data-act="startNow">Next round: pick roles ›</button>'
            : '<button class="btn ghost" data-act="end">End game now</button><button class="btn gold" data-act="nextRound">Next round: pick roles ›</button>') : '') +
        (v.phase === 'roles' && v.timer.main ? '<button class="btn ghost" data-act="holdTable">Hold: I want to change roles</button>' : '') +
        '<button class="btn ghost icon" data-act="music" aria-label="' + (U.music.isOn() ? 'Turn music off' : 'Turn music on') + '">' + (U.music.isOn() && !U.muted ? '♪ Music on' : '♪ Music off') + '</button>' +
        '<button class="btn ghost icon" data-act="mute" aria-label="' + (U.muted ? 'Turn sound on' : 'Mute') + '">' + (U.muted ? 'Sound off' : 'Sound on') + '</button>' +
        '<button class="btn ghost" data-act="menu">Menu</button></div>';
    }

    function strip(v) {
      if (v.phase === 'lobby') return '';
      return '<div class="strip">' + v.players.map((p) => '<div class="sp' + (p.connected ? '' : ' off') + (p.role ? ' role-' + p.role : '') + '" data-key="sp-' + esc(p.id) + '">' + U.avatar(p) +
        '<span class="sp-name">' + esc(p.name) + '</span><span class="sp-amt">' + U.money(p.earned) + '</span></div>').join('') + '</div>';
    }

    function render() {
      const v = view = game.publicView();
      recvAt = Date.now();
      const ph = v.phase;
      const body = { lobby, roles, brief, lab, pitch, close, scoring, reveal, final, awards }[ph](v);
      const timer = v.timer.main && !v.round?.activeScrew ? U.timerHTML(v.timer.main, recvAt, 'main-timer', true) : (v.timer.main ? U.timerHTML(v.timer.main, recvAt, 'main-timer paused-by-screw') : '');
      const hype = v.round && v.round.hype && (ph === 'pitch' || ph === 'close');
      const html = '<div class="tv phase-' + ph + (hype ? ' has-hype' : '') + '">' +
        '<header class="tv-top">' + U.wordmark() +
        '<div class="tv-phase">' + (v.round && ['lobby', 'final', 'roles', 'awards'].indexOf(ph) < 0 ? '<span class="eyebrow">Round ' + v.round.n + '</span>' : '') + '<span class="ph-name">' + PHASE_TITLE[ph] + '</span>' + stepper(ph) + '</div>' +
        '<div class="tv-right">' + (v.hostPaused ? '<span class="tag red">Paused</span>' : '') + (v.expired && !v.settings.autoAdvance ? '<span class="tag red">Time!</span>' : '') + timer + '</div></header>' +
        '<main class="tv-stage" data-key="stage-' + ph + '">' + body + '</main>' +
        (hype ? '<div class="hype-meter' + (v.round.hype.maxed ? ' maxed' : '') + '" data-key="hype"><span class="hype-label">HYPE</span><div class="hype-tube"><i></i></div><span class="hype-goal">Max it: +' + U.money(v.round.hype.bonus) + '</span></div>' : '') +
        '<footer class="tv-bottom">' + strip(v) + dock(v) + '</footer>' +
        settingsPanel(v, false) + screwOverlay(v) + daddyOverlay(v) + manageOverlay(v) + hofOverlay() + menuOverlay(v) + '</div>';
      U.morph(root, html);
      effects(v);
    }

    /** The narrator: recorded host lines at phase changes and big moments (TV only). */
    let nPhase = null, nFeed = null, nRound = null, nThirty = null, nPreloaded = false;
    function narrate(v) {
      const N = U.narrator;
      if (!N) return;
      if (!nPreloaded && U.audioCtx()) { nPreloaded = true; N.preload(); }
      const maxId = v.feed.length ? v.feed[v.feed.length - 1].id : 0;
      const fresh = nFeed === null ? [] : v.feed.filter((f) => f.id > nFeed);
      nFeed = Math.max(nFeed || 0, maxId);
      // time's up comes before whatever the next phase says
      if (fresh.some((f) => f.kind === 'time') && ['lab', 'pitch', 'close'].indexOf(nPhase) >= 0) N.say('timeup');
      if (nPhase !== v.phase) {
        const from = nPhase;
        nPhase = v.phase;
        if (from !== null) {
          const r = v.round;
          if (v.phase === 'roles') N.say(from === 'lobby' ? 'welcome' : 'newround');
          else if (v.phase === 'lab') N.say('lab');
          else if (v.phase === 'pitch') N.say('pitch');
          else if (v.phase === 'close') { N.say('close'); if (r && r.bets && r.bets.placed) N.say('betslocked'); }
          else if (v.phase === 'scoring') N.say('scoring');
          else if (v.phase === 'reveal' && r && r.results) {
            const res = r.results;
            N.say('money');
            if (res.bets) N.say(res.bets.outcome === 'sold' ? 'sold' : 'nosale', { delay: 1600 });
            if (res.total >= 150) N.say('bank', { delay: 2600 });
            else if (res.total < 40) N.say('tiny', { delay: 2600 });
          } else if (v.phase === 'final') { N.say('topseller', { delay: 600 }); N.say('goodbye', { delay: 5000 }); }
        }
      }
      fresh.forEach((f) => {
        const t = f.text || '';
        if (f.kind === 'screw' && /^SCREW!/.test(t)) N.say('screw');
        else if (f.kind === 'screw' && /NAILED IT/.test(t)) N.say('nailed');
        else if (f.kind === 'screw' && /MISSED IT/.test(t)) N.say('missed');
        else if (f.kind === 'challenge' && / sent /.test(t)) N.say('secret');
        else if (f.kind === 'objection') N.say('objection');
        else if (f.kind === 'hype') N.say('fire');
        else if (f.kind === 'nepo') N.say('nepo');
      });
      // "Thirty seconds!" during the pitch
      const t = v.timer.main, key = v.phase + (v.round ? v.round.n : '');
      if (nRound !== key) { nRound = key; clearTimeout(nThirty); nThirty = null; }
      const live = v.phase === 'pitch' && t && t.running && !v.hostPaused;
      if (!live) { clearTimeout(nThirty); nThirty = null; } // paused: re-arm when it runs again
      else if (t.remaining > 30200) {
        // re-aim at the 30-second mark (the clock may have been paused or given +30s)
        clearTimeout(nThirty);
        nThirty = setTimeout(() => { nThirty = 'done'; if (view && view.phase === 'pitch' && !view.hostPaused) N.say('thirty'); }, t.remaining - 30000);
      }
    }

    function effects(v) {
      narrate(v);
      if (lastPhase !== v.phase) {
        if (lastPhase !== null) U.sound(v.phase === 'reveal' || v.phase === 'final' ? 'cash' : 'start');
        if (lastPhase !== null && v.phase === 'final') saveHofList(game.awardHofEntries());
        lastPhase = v.phase;
      }
      const sc = v.round && v.round.activeScrew ? v.round.activeScrew.by + v.round.activeScrew.card.t : null;
      // background music: a mood per phase, quieter during SCREW! and while paused
      U.music.setMood(U.music.moodFor(v.phase));
      U.music.duck(!!sc || !!v.hostPaused);
      if (sc && sc !== lastScrew) U.sound('buzz');
      lastScrew = sc;
      const maxId = v.feed.length ? v.feed[v.feed.length - 1].id : 0;
      if (lastFeed === null) lastFeed = maxId;
      v.feed.forEach((f) => {
        if (f.id <= lastFeed) return;
        if (f.kind === 'join') U.sound('join');
        if (f.kind === 'secret' && f.big) U.sound('ding');
        if (f.kind === 'time') U.sound('time');
        if (['screw', 'money', 'join', 'leave', 'round', 'shop'].indexOf(f.kind) < 0) U.toast(f.text, f.big ? 'big' : '');
      });
      lastFeed = Math.max(lastFeed, maxId);
      floatReacts(v);
      hypeMeter(v);
    }

    /** Live reactions: each new one floats up the big screen from a random spot. */
    let lastReactKey = null;
    function floatReacts(v) {
      const r = v.round;
      const key = r ? r.n : null;
      const list = (r && r.reacts) || [];
      const top = list.length ? list[list.length - 1].n : 0;
      if (lastReactKey === null || lastReactKey.round !== key) { lastReactKey = { round: key, n: top }; return; }
      const fresh = list.filter((x) => x.n > lastReactKey.n).slice(-12);
      lastReactKey.n = Math.max(lastReactKey.n, top);
      if (!fresh.length || ['pitch', 'close'].indexOf(v.phase) < 0) return;
      if (!root.getClientRects().length) return; // the TV is hidden (practice mode's phone tabs)
      let layer = document.querySelector('.react-layer');
      if (!layer) { layer = document.createElement('div'); layer.className = 'react-layer'; document.body.appendChild(layer); }
      fresh.forEach((x, i) => {
        const el = document.createElement('span');
        el.className = 'float-react';
        el.textContent = x.e;
        el.style.left = (8 + Math.random() * 84) + '%';
        el.style.setProperty('--dx1', (Math.random() * 40 - 20).toFixed(0) + 'px');
        el.style.setProperty('--dx2', (Math.random() * 120 - 60).toFixed(0) + 'px');
        el.style.animationDelay = (i * 0.12).toFixed(2) + 's';
        el.style.fontSize = (52 + Math.random() * 28).toFixed(0) + 'px';
        layer.appendChild(el);
        setTimeout(() => el.remove(), 3400 + i * 120);
      });
    }

    /** The hype meter: a tall bar on the right edge during the pitch, fed by reactions and draining when the room goes quiet. */
    let hypeState = { round: null, maxed: false };
    function hypeMeter(v) {
      const r = v.round;
      const el = root.querySelector('.hype-meter');
      if (!el || !r || !root.getClientRects().length) return;
      const fill = el.querySelector('i'), h = r.hype;
      // jump to the current level, then drain smoothly to zero at the engine's rate
      fill.style.transition = 'none';
      fill.style.height = h.now + '%';
      void fill.offsetHeight;
      fill.style.transition = 'height ' + (h.now / h.decay).toFixed(2) + 's linear';
      fill.style.height = '0%';
      el.classList.toggle('hot', h.now >= 70);
      clearTimeout(hypeState.cool);
      if (h.now >= 70) hypeState.cool = setTimeout(() => el.classList.remove('hot'), (h.now - 70) / h.decay * 1000);
      if (hypeState.round !== r.n) hypeState = { round: r.n, maxed: !!h.maxed, cool: hypeState.cool };
      if (h.maxed && !hypeState.maxed) {
        hypeState.maxed = true;
        const boom = document.createElement('div');
        boom.className = 'hype-boom';
        boom.textContent = '🔥 HYPE MAXED! 🔥';
        document.body.appendChild(boom);
        setTimeout(() => boom.remove(), 1800);
        U.sound('ding');
      }
    }

    // ---------- events ----------
    root.addEventListener('click', (e) => {
      const stop = e.target.closest('[data-stop]');
      const el = e.target.closest('[data-act]');
      if (!el || !root.contains(el)) return;
      if (stop && !stop.contains(el)) return;
      if (el.classList.contains('overlay') && e.target !== el) return; // only backdrop clicks close
      if (el.tagName === 'INPUT') return; // handled on change
      U.unlockAudio();
      const d = el.dataset, a = d.act;
      const simple = ['holdTable', 'start', 'shuffle', 'begin', 'next', 'pause', 'resume', 'reveal', 'nextRound', 'end', 'newGame', 'daddyDone', 'finishAwards', 'screwEnd', 'startNow'];
      if (simple.indexOf(a) >= 0) { host(a); if (a === 'end' || a === 'newGame') ui.menu = false; }
      else if (a === 'tutorial') { P.tutorial.open(); return; }
      else if (a === 'addTime') host('addTime', { sec: 30 });
      else if (a === 'setRole') { host('setRole', { pid: d.pid, role: d.role }); ui.manage = null; }
      else if (a === 'kick') { host('kick', { pid: d.pid }); ui.manage = null; ui.confirm = null; }
      else if (a === 'askKick') ui.confirm = 'kick-' + d.pid;
      else if (a === 'askClose') ui.confirm = 'close';
      else if (a === 'cancelConfirm') ui.confirm = null;
      else if (a === 'closeRoom') { ui.confirm = null; U.music.stop(); opts.onExit && opts.onExit(); return; }
      else if (a === 'manage') { ui.manage = d.pid; ui.confirm = null; if (view && view.phase === 'roles' && view.timer.main) host('holdTable'); }
      else if (a === 'closeManage') { ui.manage = null; ui.confirm = null; }
      else if (a === 'settings') { ui.settings = !ui.settings; ui.menu = false; }
      else if (a === 'menu') { ui.menu = !ui.menu; ui.confirm = null; }
      else if (a === 'hof') { ui.hof = !ui.hof; ui.menu = false; }
      else if (a === 'peek') ui.peek[d.pid] = true;
      else if (a === 'mute') { U.muted = !U.muted; U.store.set('pitch.muted', U.muted); U.music.refresh(); }
      else if (a === 'music') U.music.setOn(!U.music.isOn());
      else if (a === 'setRounds') host('settings', { rounds: Number(d.n) });
      render();
    });
    root.addEventListener('input', (e) => { if (e.target.dataset.set === 'musicVol') U.music.setVolume(Number(e.target.value)); });
    root.addEventListener('change', (e) => {
      const el = e.target;
      if (el.dataset.act === 'exclude') { host('exclude', { pid: el.dataset.pid, role: el.dataset.role, excluded: !el.checked }); render(); return; }
      const k = el.dataset.set;
      if (!k) return;
      if (k === 'sound') { U.muted = !el.checked; U.store.set('pitch.muted', U.muted); U.music.refresh(); }
      else if (k === 'narrator') U.narrator.setOn(el.checked);
      else if (k === 'musicVol') { U.music.setVolume(Number(el.value)); if (!U.music.isOn() && Number(el.value) > 0) U.music.setOn(true); }
      else if (k === 'autoAdvance') host('settings', { autoAdvance: el.checked });
      else if (k === 'trimOutliers') host('settings', { trimOutliers: el.checked });
      else if (k === 'briefing') host('settings', { briefing: el.checked });
      else if (k === 'awards') host('settings', { awards: el.checked });
      else if (k === 'autoNext') host('settings', { autoNext: el.checked });
      else if (k.indexOf('timers.') === 0) host('settings', { timers: { [k.slice(7)]: Number(el.value) } });
      render();
    });

    return { render };
  }

  P.tv = { create };
})(window.PITCH = window.PITCH || {});
