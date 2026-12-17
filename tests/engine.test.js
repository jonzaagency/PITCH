// P!TCH engine tests: drives the game rules directly, no browser needed.
//   node tests/engine.test.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');

global.window = global;
global.PITCH = {};
for (const f of ['config.js', 'content.js', 'engine.js']) {
  vm.runInThisContext(fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8'), { filename: f });
}
const C = PITCH.content, E = PITCH.engine;

// Older checks predate the Scorer/Screwer split, so every Investor does both jobs unless a test turns on real crews.
const realAssignCrew = E.Game.prototype.assignCrew;
let REAL_CREWS = false;
E.Game.prototype.assignCrew = function () {
  if (REAL_CREWS) return realAssignCrew.call(this);
  this.s.round.crew = {};
  this.s.round.phils.forEach((id) => { this.s.round.crew[id] = 'both'; });
};

let passed = 0, failed = 0;
const ok = (cond, msg) => { if (cond) passed++; else { failed++; console.log('FAIL ' + msg); } };
const section = (name) => console.log('- ' + name);

/** A started game with n players, advanced to the given phase. */
function game(n, phase, setup) {
  const g = new E.Game({ code: 'TEST' }), s = g.s;
  for (let i = 0; i < n; i++) g.act('p' + i, { type: 'join', name: 'N' + i });
  if (setup) setup(g);
  g.host('start'); g.host('begin');
  let guard = 0;
  while (s.phase !== phase && guard++ < 20) g.host('next');
  return g;
}

section('Peddler hand');
{
  let boringCounts = new Set(), bad = 0;
  for (let t = 0; t < 40; t++) {
    const g = game(6, 'lab'), h = g.s.round.hand;
    const boring = h.functions.filter((f) => C.boringFunctions.indexOf(f) >= 0).length;
    boringCounts.add(boring);
    if (h.items.length !== E.HAND_SIZE || h.functions.length !== E.HAND_SIZE || boring < 1 || boring > 2 || new Set(h.functions).size !== E.HAND_SIZE) bad++;
  }
  ok(bad === 0, 'every hand has ' + E.HAND_SIZE + ' Items and ' + E.HAND_SIZE + ' Functions, with 1-2 boring Functions');
  ok(boringCounts.has(1) && boringCounts.has(2), 'some hands get 1 boring Function, some get 2');
  const g = game(6, 'lab'), r = g.s.round;
  ok(g.act(r.peddler, { type: 'invention', item: 5, func: 5 }).ok && r.invention.item === 5 && r.invention.func === 5, 'the 6th card can be picked');
}

section('Product-tied stories');
{
  const g = game(7, 'lab'), s = g.s, r = s.round;
  ok(r.prospects.every((id) => !r.profiles[id].background), 'no story before the Peddler picks an Item');
  g.act(r.peddler, { type: 'invention', item: 0 });
  const mine = (item, pr) => C.storiesFor(item).some((t) => t.fact === pr.background && t.open === pr.opener);
  const first = r.prospects.map((id) => r.profiles[id].background);
  ok(first.every(Boolean) && new Set(first).size === first.length, 'picking an Item gives every Prospect a different story');
  ok(r.prospects.every((id) => mine(r.hand.items[0], r.profiles[id])), 'every story belongs to that exact Item');
  g.act(r.peddler, { type: 'invention', item: 1 });
  ok(r.prospects.every((id) => mine(r.hand.items[1], r.profiles[id])), 'switching the Item re-deals that Item’s stories');
  ok(C.items.every((i) => C.storiesFor(i).length === 3), 'every Item has 3 stories of its own');
  ok(C.items.every((i) => C.themes.filter((t) => t.items.indexOf(i) >= 0).length === 1), 'every Item belongs to exactly one category');
  let bad = 0;
  for (let t = 0; t < 30; t++) {
    const g2 = game(7, 'lab'), r2 = g2.s.round;
    if (t % 2) g2.act(r2.peddler, { type: 'invention', item: 2 }); // half the time the Peddler never picks
    g2.host('next');
    const item = r2.hand.items[r2.invention.item];
    r2.prospects.forEach((id) => {
      const pr = r2.profiles[id];
      if (!mine(item, pr) || !pr.opener || !pr.ask) bad++;
    });
  }
  ok(bad === 0, 'every Prospect’s story comes from the final product');
}

section('One Prospect, everyone else invests');
{
  [3, 4, 6, 10, 20].forEach((n) => {
    const g = game(n, 'lab'), r = g.s.round;
    ok(r.prospects.length === 1 && r.phils.length === n - 2, n + ' players: 1 Peddler, 1 Prospect, ' + (n - 2) + ' Investors');
  });
  const g = new E.Game({ code: 'TEST' });
  for (let i = 0; i < 6; i++) g.act('p' + i, { type: 'join', name: 'N' + i });
  g.host('start');
  const pr = g.s.proposal, extra = pr.phils[0];
  g.host('setRole', { pid: extra, role: 'prospect' });
  ok(g.s.proposal.prospects.length === 1 && g.s.proposal.prospects[0] === extra, 'making someone the Prospect swaps out the old one');
  ok(!g.validateProposal(g.s.proposal), 'the table is still valid');
}

section('Fact-Finding is part of the pitch');
{
  const g = game(5, 'lab'), s = g.s;
  g.host('next');
  ok(s.phase === 'pitch' && s.timer.main.total === 300000, 'the Creation Lab goes straight to a 5-minute pitch');
  g.host('next');
  ok(s.phase === 'close', 'then Objections + Close');
  const sv = JSON.parse(JSON.stringify(game(5, 'lab').s));
  sv.settings.timers.fact = 150; sv.settings.timers.pitch = 90; sv.settings.maxProspects = 3; sv.phase = 'fact';
  const g2 = new E.Game({ saved: { state: sv, assets: {} } });
  ok(g2.s.phase === 'pitch' && g2.s.settings.timers.pitch === 300 && g2.s.settings.timers.fact === undefined && g2.s.settings.maxProspects === 1, 'an older saved game moves to the new pitch');
}

section('Relationship status variety');
{
  const g = new E.Game({ code: 'TEST' }), seen = [];
  for (let i = 0; i < C.marital.length; i++) seen.push(g.makeProfile([]).marital);
  ok(new Set(seen).size === C.marital.length, 'no repeats until every status has been dealt (' + C.marital.length + ')');
  ok(!C.marital.some((m) => /third/i.test(m)) && C.marital.indexOf('Engaged') >= 0 && C.marital.indexOf('Recently divorced') >= 0 && C.marital.indexOf('Second marriage') >= 0, 'married, engaged, recently divorced, second marriage…');
}

section('No secret');
{
  const g = new E.Game({ code: 'TEST' }), s = g.s;
  for (let i = 0; i < 6; i++) g.act('p' + i, { type: 'join', name: 'N' + i });
  s.players.p0.wallet.cash = 500;
  g.host('start');
  ok(!C.nepo.insider && !g.act('p0', { type: 'buy', card: 'insider' }).ok, 'INSIDE TRADING is gone from the shop');
  g.host('settings', { sleuth: true });
  ok(s.settings.sleuth === false, 'Secret Sleuth cannot be turned back on');
  g.host('begin'); while (s.phase !== 'lab') g.host('next');
  const r = s.round, phil = r.phils[0], pro = r.prospects[0];
  g.act(r.peddler, { type: 'invention', item: 0 });
  g.host('next');
  ok(s.phase === 'pitch' && !r.sleuth && !g.privateView(phil).sleuth, 'no Secret Sleuth during the pitch');
  ok(!r.profiles[pro].secret && !g.privateView(pro).profile.secret && JSON.stringify(g.publicView()).indexOf('"secret"') < 0, 'the Prospect has no secret, on any screen');
  ok(!g.act(pro, { type: 'secretAnswer', yes: true }).ok && !g.act(r.peddler, { type: 'secretClaim', target: pro }).ok && r.secrets[pro] !== 'confirmed', 'nobody can award a secret');
  while (s.phase !== 'scoring') g.host('next');
  r.phils.forEach((id) => g.act(id, { type: 'scorecard', cats: {}, prospects: {} }));
  if (s.phase === 'scoring') g.host('reveal');
  ok(r.results.bonus === 0 && !r.results.sleuth, 'no secret money at the reveal');
  const sv = JSON.parse(JSON.stringify(s)); sv.settings.sleuth = true;
  ok(new E.Game({ saved: { state: sv, assets: {} } }).s.settings.sleuth === false, 'an older saved game turns Secret Sleuth off');
}

section('Three scoring categories');
{
  ok(C.categories.length === 3 && C.categories.map((c) => c.id).join() === 'invention,pitch,close', 'The Invention, The Pitch, The Close');
  const res = E.computeEarnings([{ cats: { invention: 50, pitch: 50, close: 50 } }], 0, []);
  ok(res.base === 150, 'a perfect scorecard is $150');
  ok(E.OUTLIER_GAP === 50, 'outliers are $50 from the middle (a third of the max)');
}

section('Investor bets: SOLD or NO SALE');
{
  const g = game(6, 'lab'), s = g.s, r = s.round, [a, b, c] = r.phils, pro = r.prospects[0];
  ok(!g.act(r.peddler, { type: 'bet', side: 'sold' }).ok && !g.act(pro, { type: 'bet', side: 'sold' }).ok, 'only Investors bet');
  ok(!g.act(a, { type: 'bet', side: 'maybe' }).ok, 'SOLD or NO SALE only');
  ok(g.act(a, { type: 'bet', side: 'nosale' }).ok && g.act(a, { type: 'bet', side: 'sold' }).ok && r.bets[a] === 'sold', 'a bet can be changed while bets are open');
  g.act(b, { type: 'bet', side: 'sold' }); g.act(c, { type: 'bet', side: 'nosale' });
  ok(g.privateView(a).bet === 'sold' && g.privateView(a).betOpen, 'an Investor sees their own bet');
  const pub = JSON.stringify(g.publicView().round.bets);
  ok(g.publicView().round.bets.placed === 3 && pub.indexOf('nosale') < 0, 'the room only sees how many have bet, not which way');
  g.host('next'); g.host('next');
  ok(s.phase === 'close' && !g.act(a, { type: 'bet', side: 'nosale' }).ok, 'bets lock when the close starts');
  g.act(pro, { type: 'verdict', buy: true });
  while (s.phase !== 'scoring') g.host('next');
  const before = [a, b, c].map((id) => s.players[id].session.earned);
  g.host('reveal');
  const bets = r.results.bets;
  ok(bets.outcome === 'sold' && bets.pot === 150 && bets.winners.length === 2 && bets.each === 75, 'SOLD: 2 right calls split the $150 pot');
  ok(s.players[a].session.earned - before[0] === 75 && s.players[c].session.earned - before[2] === 0, 'winners get paid, the wrong call gets nothing');
  ok(g.privateView(a).myBetResult.won === 75 && g.privateView(c).myBetResult.won === 0, 'each phone shows its bet result');
}
{
  const g = game(5, 'pitch'), s = g.s, r = s.round, [a] = r.phils;
  g.act(a, { type: 'bet', side: 'sold' });
  while (s.phase !== 'scoring') g.host('next');
  g.host('reveal');
  ok(r.results.bets.outcome === 'nosale' && r.results.bets.winners.length === 0, 'no decision counts as NO SALE');
}

section('Live reactions');
{
  let t = 1000;
  const g = new E.Game({ code: 'TEST', now: () => t }), s = g.s;
  for (let i = 0; i < 5; i++) g.act('p' + i, { type: 'join', name: 'N' + i });
  g.host('start'); g.host('begin'); while (s.phase !== 'pitch') g.host('next');
  const r = s.round, inv = r.phils[0];
  ok(!g.act(r.peddler, { type: 'react', e: '🔥' }).ok, 'the Peddler cannot react');
  ok(!g.act(inv, { type: 'react', e: '💩' }).ok, 'only the four reactions');
  g.act(inv, { type: 'react', e: '🔥' }); g.act(inv, { type: 'react', e: '😂' });
  ok(r.reacts.length === 1, 'a short cooldown stops spamming');
  t += 1000; g.act(inv, { type: 'react', e: '😂' });
  ok(g.publicView().round.reacts.length === 2 && g.publicView().round.reactCount['🔥'] === 1, 'the big screen gets each reaction');
  for (let i = 0; i < 50; i++) { t += 1000; g.act(inv, { type: 'react', e: '💸' }); }
  ok(r.reacts.length === E.REACT_KEEP && r.reacts[r.reacts.length - 1].n === 52, 'only the latest reactions are kept');
}

section('Hype meter');
{
  let t = 1000;
  const g = new E.Game({ code: 'TEST', now: () => t }), s = g.s;
  for (let i = 0; i < 6; i++) g.act('p' + i, { type: 'join', name: 'N' + i });
  g.host('start'); g.host('begin'); while (s.phase !== 'pitch') g.host('next');
  const r = s.round, [a, b] = r.phils;
  const hype = () => g.publicView().round.hype.now;
  g.act(a, { type: 'react', e: '🔥' });
  ok(hype() === E.HYPE['🔥'], 'a 🔥 fills the meter');
  t += 700; g.act(a, { type: 'react', e: '🔥' });
  ok(r.reacts.length === 2 && Math.abs(hype() - (E.HYPE['🔥'] - E.HYPE_DECAY * 0.7)) < 0.2, 'fast taps still float but only count toward hype every 1.5s');
  t += 10000;
  ok(hype() === 0, 'the meter drains when the room goes quiet');
  g.act(b, { type: 'react', e: '🙄' });
  ok(hype() === 0, 'an eye-roll drags it down (never below zero)');
  let n = 0;
  while (!r.hypeMaxed && n < 200) { t += 1500; r.phils.forEach((id) => g.act(id, { type: 'react', e: '💸' })); n++; }
  ok(r.hypeMaxed && hype() <= 100, 'a cheering room maxes the meter');
  ok(s.feed.some((f) => f.kind === 'hype' && f.big), 'the big screen announces HYPE MAXED');
  while (s.phase !== 'scoring') g.host('next');
  r.phils.forEach((id) => g.act(id, { type: 'scorecard', cats: { invention: 20, pitch: 20, close: 20 }, prospects: {} }));
  if (s.phase === 'scoring') g.host('reveal');
  ok(r.results.hypeBonus === E.HYPE_BONUS && r.results.hypePeak === 100, 'maxing the hype pays the Peddler +$' + E.HYPE_BONUS);
  ok(r.results.total === 60 + E.HYPE_BONUS + (r.results.detailBonus || 0), 'the hype bonus is in the Peddler’s total');
}
{
  const g = game(6, 'pitch'), s = g.s, r = s.round;
  while (s.phase !== 'scoring') g.host('next');
  r.phils.forEach((id) => g.act(id, { type: 'scorecard', cats: {}, prospects: {} }));
  if (s.phase === 'scoring') g.host('reveal');
  ok(r.results.hypeBonus === 0, 'no hype, no bonus');
}

section('Hidden Prospect details');
{
  const g = game(6, 'pitch'), s = g.s, r = s.round, pro = r.prospects[0], pr = r.profiles[pro], inv = r.phils[0];
  const pub = () => g.publicView().round.profiles[pro];
  ok(pub().name === pr.name.split(' ')[0] && pub().background === pr.background, 'public: first name and general situation');
  ok(C.detailFields.every((f) => pub()[f.id] === undefined), 'public: age, status, family, job, motivation, objection all hidden');
  ok(pr.motive && pr.concern, 'every Prospect has a buying motivation and an objection');
  ok(!g.act(r.peddler, { type: 'learned', field: 'age' }).ok && !g.act(pro, { type: 'learned', field: 'age' }).ok, 'the Peddler and the Prospect cannot award details');
  const file = g.privateView(inv).prospectFiles;
  ok(file && file.length === 1 && file[0].details.length === C.detailFields.length && file[0].details.find((d) => d.id === 'age').text === String(pr.age), 'Investors see the Prospect’s hidden facts');
  ok(!g.privateView(r.peddler).prospectFiles && !g.privateView(pro).prospectFiles, 'the Peddler and the Prospect do not get the file');
  ok(g.act(inv, { type: 'learned', target: pro, field: 'age' }).ok && pub().age === pr.age && pub().learned === 1, 'an Investor awards a detail and it shows on screen');
  g.act(r.phils[1], { type: 'learned', target: pro, field: 'age' });
  ok(pub().learned === 1, 'two Investors tapping the same fact count it once');
  g.act(inv, { type: 'learned', target: pro, field: 'job' }); g.act(inv, { type: 'learned', target: pro, field: 'motive' });
  g.act(inv, { type: 'learned', target: pro, field: 'motive', on: false });
  ok(pub().motive === undefined && pub().learned === 2, 'a mis-tap can be taken back');
  ok(g.privateView(pro).learned.age && g.privateView(pro).learned.job, 'the Prospect sees what the Peddler has learned');
  ok(!g.act(inv, { type: 'learned', target: pro, field: 'shoeSize' }).ok, 'unknown details are rejected');
  while (s.phase !== 'scoring') g.host('next');
  const before = s.players[r.peddler].session.earned;
  r.phils.forEach((id) => g.act(id, { type: 'scorecard', cats: {}, prospects: {} }));
  if (s.phase === 'scoring') g.host('reveal');
  ok(r.results.details === 2 && r.results.detailBonus === 2 * E.DETAIL_BONUS, '2 details learned = $' + 2 * E.DETAIL_BONUS);
  ok(Math.abs(s.players[r.peddler].session.earned - before - r.results.total) < 0.001 && r.results.total === Math.round((r.results.base + r.results.bonus + r.results.detailBonus) * 100) / 100, 'the detail bonus is paid to the Peddler');
  ok(g.publicView().round.profiles[pro].concern === pr.concern, 'everything is revealed at the Money Reveal');
}

section('Paid hints');
{
  const g = game(6, 'pitch'), s = g.s, r = s.round, [a] = r.prospects;
  const pub = (id) => g.publicView().round.profiles[id];
  ok(pub(a).ask === undefined && !pub(a).hinted, 'the hint question is hidden until bought');
  ok(!g.act(a, { type: 'hint', target: a }).ok, 'only the Peddler can buy hints');
  ok(g.act(r.peddler, { type: 'hint', target: a }).ok && pub(a).ask === r.profiles[a].ask && pub(a).hinted, 'buying a hint reveals that Prospect’s question');
  g.act(r.peddler, { type: 'hint', target: a });
  g.act(r.phils[0], { type: 'learned', target: a, field: 'age' });
  while (s.phase !== 'scoring') g.host('next');
  r.phils.forEach((id) => g.act(id, { type: 'scorecard', cats: { invention: 40, ingenuity: 40, factFinding: 40, objections: 40, pitch: 40, close: 40 }, prospects: {} }));
  if (s.phase === 'scoring') g.host('reveal');
  ok(r.results.hints === 1 && r.results.hintCost === E.HINT_COST, 'one hint (bought twice) costs $' + E.HINT_COST + ' once');
  ok(r.results.total === Math.round((r.results.base + r.results.bonus + r.results.detailBonus - r.results.hintCost) * 100) / 100, 'the hint comes off the Peddler’s total');
  const g2 = game(6, 'pitch'), r2 = g2.s.round;
  r2.prospects.forEach((id) => g2.act(r2.peddler, { type: 'hint', target: id }));
  while (g2.s.phase !== 'scoring') g2.host('next');
  g2.host('reveal');
  ok(r2.results.total === 0 && r2.results.hintCost === 0, 'hints never push earnings below $0');
}

section('SCREW! voting');
{
  const g = game(7, 'pitch'), s = g.s, r = s.round;
  const [a] = r.prospects;
  ok(g.act(a, { type: 'screw', idx: 0 }).ok, 'the Prospect plays a SCREW!');
  ok(!g.act(a, { type: 'screw', idx: 1 }).ok, 'only one SCREW! per round');
  const voters = r.phils;
  ok(voters.every((id) => (g.privateView(id).screwVotes || []).some((x) => x.by === a)), 'the Investors get the vote');
  ok(!(g.privateView(a).screwVotes || []).length && !g.privateView(r.peddler).screwVotes, 'the Prospect and the Peddler do not vote');
  ok(!g.act(voters[0], { type: 'screwVote', by: a, result: 'done' }).ok, 'no voting while the Peddler responds');
  ok(g.act(r.peddler, { type: 'screwDone' }).ok && !r.activeScrew, 'the Peddler can end the response early');
  voters.forEach((id, i) => g.act(id, { type: 'screwVote', by: a, result: i === 0 ? 'missed' : 'done' }));
  ok(r.screwPlayed[a].result === 'done' && r.screwPlayed[a].tally.done === voters.length - 1, 'majority decides');
  ok(!g.publicView().round.screwVotes[a].votes, 'the TV sees counts, not who voted what');
  const g2 = game(7, 'pitch'), r2 = g2.s.round, [b] = r2.prospects;
  g2.s.players[r2.peddler].wallet.inventory.notToday = 1;
  g2.act(b, { type: 'screw', idx: 0 });
  ok(g2.act(r2.peddler, { type: 'nepo', card: 'notToday' }).ok && r2.screwPlayed[b].result === 'cancelled' && !r2.screwVotes[b], 'NOT TODAY! cancels the vote');
  const g3 = game(7, 'pitch'), r3 = g3.s.round, [c] = r3.prospects;
  g3.act(c, { type: 'screw', idx: 0 }); g3.host('screwEnd');
  g3.host('next');
  ok(!r3.screwVotes[c].open, 'open votes close when the pitch ends');
}

section('Investors SCREW! the Peddler');
{
  let clock = Date.now();
  const g = game(7, 'pitch', (g) => { g.now = () => clock; }), s = g.s, r = s.round, inv = r.phils, pro = r.prospects[0];
  const b = () => g.privateView(inv[0]).invBoard;
  ok(b() && b().screw.options.length === 3 && b().challenge.options.length === 3, 'Investors see 3 SCREW! cards and 3 challenges');
  ok(!g.privateView(pro).invBoard && !g.privateView(r.peddler).invBoard, 'only Investors get the board');
  ok(!g.act(pro, { type: 'investorVote', deck: 'screw', idx: 0 }).ok, 'the Prospect cannot vote Investor cards');
  const card = s.round.invBoards.screw.options[1];
  g.act(inv[0], { type: 'investorVote', deck: 'screw', idx: 1 });
  ok(!r.activeScrew, 'one vote is not a majority of ' + inv.length);
  inv.forEach((id) => g.act(id, { type: 'investorVote', deck: 'screw', idx: 1 }));
  ok(r.activeScrew && r.activeScrew.by === 'investors-1' && r.activeScrew.card.t === card.t && r.activeScrew.from === 'The Investors', 'a majority sends the SCREW! to the Peddler');
  ok(!s.timer.main.endsAt && s.timer.screw, 'the pitch clock pauses');
  ok(g.privateView(inv[1]).screwVotes[0].name === 'The Investors' && !(g.privateView(pro).screwVotes || []).length, 'Investors judge it; the Prospect keeps their eyes up');
  g.host('screwEnd');
  inv.forEach((id) => g.act(id, { type: 'screwVote', by: 'investors-1', result: 'done' }));
  ok(r.screwPlayed['investors-1'].result === 'done', 'the Investors’ vote settles it');
  ok(!g.act(inv[0], { type: 'investorVote', deck: 'screw', idx: 0 }).ok, 'a short wait between Investor SCREW!s');
  clock += E.INV_COOLDOWN_MS + 1;
  inv.forEach((id) => g.act(id, { type: 'investorVote', deck: 'screw', idx: 0 })); g.host('screwEnd');
  clock += E.INV_COOLDOWN_MS + 1;
  ok(!g.act(inv[0], { type: 'investorVote', deck: 'screw', idx: 0 }).ok && Object.keys(r.screwPlayed).filter((k) => k.indexOf('investors-') === 0).length === E.INV_SCREW_MAX, 'at most ' + E.INV_SCREW_MAX + ' Investor SCREW!s per round');
  ok(g.act(pro, { type: 'screw', idx: 0 }).ok, 'the Prospect still has their own SCREW!');
}

section('Screwers tie: the game picks at random');
REAL_CREWS = true;
{
  const g = game(6, 'pitch'), s = g.s, r = s.round;
  const sw = g.crew('screw');
  ok(sw.length === 2, '6 players: 2 Screwers');
  const opts = r.invBoards.challenge.options.slice();
  g.act(sw[0], { type: 'investorVote', deck: 'challenge', idx: 0 });
  ok(!(r.challenges || []).length, 'nothing goes until both have voted');
  g.act(sw[1], { type: 'investorVote', deck: 'challenge', idx: 1 });
  ok(r.challenges.length === 1 && [opts[0], opts[1]].indexOf(r.challenges[0].text) >= 0, 'a 1–1 tie still sends one of the two picks');
  ok(s.feed.some((f) => f.kind === 'tie'), 'the room hears it was a tie');
  const sopts = r.invBoards.screw.options.slice();
  g.act(sw[0], { type: 'investorVote', deck: 'screw', idx: 2 });
  g.act(sw[1], { type: 'investorVote', deck: 'screw', idx: 0 });
  ok(r.activeScrew && [sopts[2].t, sopts[0].t].indexOf(r.activeScrew.card.t) >= 0, 'same for SCREW! cards');
}
{
  const g = game(8, 'pitch'), r = g.s.round, sw = g.crew('screw');
  ok(sw.length === 3, '8 players: 3 Screwers');
  const opts = r.invBoards.challenge.options.slice();
  g.act(sw[0], { type: 'investorVote', deck: 'challenge', idx: 1 });
  g.act(sw[1], { type: 'investorVote', deck: 'challenge', idx: 1 });
  ok(r.challenges.length === 1 && r.challenges[0].text === opts[1], 'a real majority still wins outright');
}
{
  const g = game(8, 'pitch'), r = g.s.round, sw = g.crew('screw');
  const opts = r.invBoards.challenge.options.slice();
  sw.forEach((id, i) => g.act(id, { type: 'investorVote', deck: 'challenge', idx: i }));
  ok(r.challenges.length === 1 && opts.indexOf(r.challenges[0].text) >= 0, 'a three-way split picks one of the three');
}
{
  const seen = new Set();
  for (let k = 0; k < 40; k++) {
    const g = game(6, 'pitch'), r = g.s.round, sw = g.crew('screw'), opts = r.invBoards.challenge.options.slice();
    g.act(sw[0], { type: 'investorVote', deck: 'challenge', idx: 0 }); g.act(sw[1], { type: 'investorVote', deck: 'challenge', idx: 1 });
    seen.add(opts.indexOf(r.challenges[0].text));
  }
  ok(seen.has(0) && seen.has(1) && seen.size === 2, 'over many ties, either pick can win (and never the one nobody chose)');
}
REAL_CREWS = false;

section('Secret challenges for the Prospect');
{
  let clock = Date.now();
  const g = game(6, 'pitch', (g) => { g.now = () => clock; }), s = g.s, r = s.round, inv = r.phils, pro = r.prospects[0];
  ok(C.prospectChallenges.length >= 25 && C.prospectChallenges.some((c) => /British accent/.test(c)) && C.prospectChallenges.some((c) => /eye contact/.test(c)), 'a deck of challenges (British accent, eye contact…)');
  const text = r.invBoards.challenge.options[2];
  inv.forEach((id) => g.act(id, { type: 'investorVote', deck: 'challenge', idx: 2 }));
  ok(r.challenges.length === 1 && r.challenges[0].text === text, 'a majority sends the challenge');
  ok(g.privateView(pro).challenge && g.privateView(pro).challenge.text === text, 'it pops up on the Prospect’s phone');
  ok(g.publicView().round.challenges[0].text === null, 'the big screen (and the Peddler) don’t see it while it’s in play');
  ok(!g.privateView(r.peddler).challenge && !g.privateView(r.peddler).challengeVote, 'the Peddler’s phone doesn’t either');
  ok(g.act(pro, { type: 'challengeSeen' }).ok && !g.privateView(pro).challenge, 'one tap and it’s gone');
  clock += E.INV_COOLDOWN_MS + 1;
  ok(!g.act(inv[0], { type: 'investorVote', deck: 'challenge', idx: 0 }).ok, 'no new challenge until this one is judged');
  ok(!g.act(pro, { type: 'challengeVote', result: 'done' }).ok, 'the Prospect cannot judge their own challenge');
  ok(g.privateView(inv[0]).challengeVote.text === text, 'Investors see what they are judging');
  g.act(inv[0], { type: 'challengeVote', result: 'missed' });
  inv.slice(1).forEach((id) => g.act(id, { type: 'challengeVote', result: 'done' }));
  ok(r.challenges[0].result === 'done' && g.publicView().round.challenges[0].text === text, 'majority says pulled it off; the screen reveals it');
  inv.forEach((id) => g.act(id, { type: 'investorVote', deck: 'challenge', idx: 0 }));
  g.host('next'); // to the close
  ok(r.challenges.length === 2 && r.challenges[1].open, 'a second challenge goes out');
  while (s.phase !== 'scoring') g.host('next');
  ok(!r.challenges[1].open && r.challenges[1].result === 'missed', 'unjudged challenges close as missed when scoring opens');
  const before = s.players[pro].session.earned;
  r.phils.forEach((id) => g.act(id, { type: 'scorecard', cats: {}, prospects: {} }));
  if (s.phase === 'scoring') g.host('reveal');
  ok(r.results.challenges[pro].done === 1 && r.results.challenges[pro].of === 2 && Math.abs(s.players[pro].session.earned - before - E.CHALLENGE_BONUS) < 0.001, 'the Prospect earns $' + E.CHALLENGE_BONUS + ' per challenge pulled off');
  ok(g.privateView(pro).myEarnings === E.CHALLENGE_BONUS, 'and sees it on their phone');
  const g2 = game(3, 'pitch'), r2 = g2.s.round;
  g2.act(r2.phils[0], { type: 'investorVote', deck: 'challenge', idx: 0 });
  ok(r2.challenges && r2.challenges.length === 1, 'with one Investor, a single tap sends it');
}

section('Peddler moves the round on');
{
  const g = game(6, 'brief'), s = g.s, r = s.round;
  ok(!g.act(r.prospects[0], { type: 'peddlerNext' }).ok, 'a Prospect cannot advance');
  ['lab', 'pitch', 'close', 'scoring'].forEach((want) => ok(g.act(r.peddler, { type: 'peddlerNext' }).ok && s.phase === want, 'Peddler advances to ' + want));
  ok(!g.act(r.peddler, { type: 'peddlerNext' }).ok, 'the Peddler cannot reveal the money');
}

section('Investors vote on the objection');
{
  const gp = game(8, 'pitch');
  ok(!gp.privateView(gp.s.round.phils[0]).objectBoard && !gp.act(gp.s.round.phils[0], { type: 'objectVote', idx: 0 }).ok, 'no objection vote during the pitch');
  REAL_CREWS = true;
  const g = game(7, 'close'), s = g.s, r = s.round, inv = r.phils;
  ok(r.prospects.length === 1 && inv.length === 5, '7 players: 1 Prospect, 5 Investors');
  ok(inv.every((id) => g.privateView(id).objectBoard && g.privateView(id).objectBoard.options.length === 3), 'every Investor (Scorers and Screwers) sees the same 3 objections');
  ok(!g.act(r.prospects[0], { type: 'objectVote', idx: 0 }).ok && !g.act(r.peddler, { type: 'objectVote', idx: 0 }).ok, 'the Prospect and the Peddler don’t vote');
  const opts = r.objectBoard.options.slice();
  g.act(inv[0], { type: 'objectVote', idx: 2 }); g.act(inv[1], { type: 'objectVote', idx: 2 });
  ok(!r.investorObjections.length && g.publicView().round.objectVote.votes === 2, '2 of 5 is not a majority yet; the big screen shows the count');
  g.act(inv[2], { type: 'objectVote', idx: 2 });
  const sent = r.investorObjections[0];
  ok(sent && sent.text === opts[2] && sent.to === r.prospects[0], '3 of 5 agree: it goes to the Prospect');
  ok(g.privateView(sent.to).investorObjection.text === sent.text, 'it pops up on the Prospect’s phone');
  ok(g.publicView().round.objectVote.sent[0].text === sent.text, 'the big screen shows it so the Peddler can defend it');
  ok(!g.act(inv[3], { type: 'objectVote', idx: 0 }).ok && r.investorObjections.length === 1, 'one objection per Prospect');
  ok(g.act(sent.to, { type: 'objectionDone' }).ok && r.objections[sent.to] && !g.privateView(sent.to).investorObjection, 'the Prospect taps Done once they’ve said it');
}
{
  const g = game(7, 'close'), r = g.s.round, inv = r.phils, opts = r.objectBoard.options.slice();
  [0, 0, 1, 1, 2].forEach((k, i) => g.act(inv[i], { type: 'objectVote', idx: k }));
  ok(r.investorObjections.length === 1 && [opts[0], opts[1]].indexOf(r.investorObjections[0].text) >= 0, 'everyone voted, 2–2–1: one of the two leaders goes at random');
}
{
  let clock = Date.now();
  const g = game(7, 'close', (g) => { g.now = () => clock; }), s = g.s, r = s.round, inv = r.phils, opts = r.objectBoard.options.slice();
  g.act(inv[0], { type: 'objectVote', idx: 1 });
  clock += 5000; g.tick();
  ok(!r.investorObjections.length, 'still open 5 seconds in');
  clock += E.OBJECT_VOTE_SEC * 1000; g.tick();
  ok(r.investorObjections.length === 1 && r.investorObjections[0].text === opts[1], 'after ' + E.OBJECT_VOTE_SEC + ' seconds the top pick goes, even without a majority');
}
{
  let clock = Date.now();
  const g = game(7, 'close', (g) => { g.now = () => clock; }), r = g.s.round, opts = r.objectBoard.options.slice();
  clock += E.OBJECT_VOTE_SEC * 1000 + 1; g.tick();
  ok(r.investorObjections.length === 1 && opts.indexOf(r.investorObjections[0].text) >= 0, 'nobody voted: the game picks one so there is always an objection');
  REAL_CREWS = false;
}

section('Next round starts by itself');
if (E.AUTO_NEXT_SEC) {
  const toReveal = (g) => {
    const s = g.s;
    while (s.phase !== 'scoring') g.host('next');
    s.round.phils.forEach((id) => g.act(id, { type: 'scorecard', cats: { invention: 30, ingenuity: 30, factFinding: 30, objections: 30, pitch: 30, close: 30 }, prospects: {} }));
    if (s.phase === 'scoring') g.host('reveal');
  };
  let clock = Date.now();
  const g = game(6, 'pitch', (g) => { g.now = () => clock; });
  const s = g.s;
  toReveal(g);
  ok(s.phase === 'reveal' && s.timer.main && g.remaining(s.timer.main) === E.AUTO_NEXT_SEC * 1000, 'the Money Reveal shows a ' + E.AUTO_NEXT_SEC + '-second countdown');
  let saved = 0; g.on('roundOver', () => { saved++; });
  const n = s.round.n, oldPeddler = s.round.peddler;
  clock += 15000; g.tick();
  ok(s.phase === 'reveal', 'nothing happens before the countdown ends');
  g.host('pause'); clock += 60000; g.tick();
  ok(s.phase === 'reveal', 'Hold stops the countdown');
  g.host('resume'); clock += 15001; g.tick();
  ok(s.phase === 'roles' && s.proposal && s.proposal.peddler !== oldPeddler, 'then the table for the next round comes up, with a new Peddler');
  ok(s.timer.main && g.remaining(s.timer.main) === E.ROLES_SEC * 1000, 'the table shows a ' + E.ROLES_SEC + '-second countdown');
  ok(saved === 1, 'Hall of Fame votes are saved before the round is replaced');
  clock += E.ROLES_SEC * 1000 + 1; g.tick();
  ok(s.round.n === n + 1 && ['brief', 'lab'].indexOf(s.phase) >= 0, 'the next round starts by itself');
  const g2 = game(6, 'pitch');
  toReveal(g2);
  ok(g2.host('startNow').ok && g2.s.phase === 'roles' && g2.s.timer.main, 'Next round goes to the table, with the countdown');
}

section('Change roles before any round');
{
  let clock = Date.now();
  const g = game(6, 'pitch', (g) => { g.now = () => clock; });
  const s = g.s;
  for (let round = 1; round <= 3; round++) {
    while (s.phase !== 'scoring') g.host('next');
    s.round.phils.forEach((id) => g.act(id, { type: 'scorecard', cats: { invention: 30, pitch: 30, close: 30 }, prospects: {} }));
    if (s.phase === 'scoring') g.host('reveal');
    clock += E.AUTO_NEXT_SEC * 1000 + 1; g.tick();
    ok(s.phase === 'roles', 'round ' + (round + 1) + ': the countdown stops on the table');
    const pick = s.proposal.phils[0];
    ok(g.host('setRole', { pid: pick, role: 'peddler' }).ok && s.proposal.peddler === pick, 'round ' + (round + 1) + ': the Host makes an Investor the Peddler');
    ok(!s.timer.main, 'moving a player stops the countdown');
    clock += 60000; g.tick();
    ok(s.phase === 'roles', 'the round waits for the Host');
    ok(g.host('begin').ok && s.round.peddler === pick, 'round ' + (round + 1) + ' starts with the Host’s Peddler');
    while (s.phase !== 'pitch') g.host('next');
  }
  const g5 = game(6, 'pitch'); while (g5.s.phase !== 'scoring') g5.host('next'); g5.host('reveal');
  g5.host('startNow'); ok(g5.host('holdTable').ok && !g5.s.timer.main && g5.s.phase === 'roles', 'Hold stops the table countdown');
  const g6 = game(6, 'pitch'); while (g6.s.phase !== 'scoring') g6.host('next'); g6.host('reveal');
  g6.host('startNow'); g6.host('shuffle'); ok(!g6.s.timer.main, 'Shuffle stops the table countdown too');
}
{
  const toReveal = (g) => { const s = g.s; while (s.phase !== 'scoring') g.host('next'); s.round.phils.forEach((id) => g.act(id, { type: 'scorecard', cats: { invention: 30, pitch: 30, close: 30 }, prospects: {} })); if (s.phase === 'scoring') g.host('reveal'); };
  const g3 = game(6, 'pitch', (g) => g.host('settings', { autoNext: false }));
  toReveal(g3);
  ok(!g3.s.timer.main, 'the countdown can be turned off in Settings');
  const g4 = game(6, 'pitch', (g) => g.host('settings', { rounds: 1 }));
  toReveal(g4);
  ok(!g4.s.timer.main && g4.s.phase === 'reveal', 'no countdown after the last planned round');
}

section('Prospect keeps their own first name');
{
  const g = new E.Game({ code: 'TEST' });
  ['Heather Berg', 'Sam', 'Ava', 'Ben'].forEach((n, i) => g.act('p' + i, { type: 'join', name: n }));
  g.host('start');
  const pr = g.s.proposal;
  pr.phils = pr.phils.concat(pr.prospects).filter((x) => x !== 'p0'); pr.prospects = ['p0'];
  if (pr.peddler === 'p0') { pr.peddler = pr.phils.shift(); }
  pr.phils = pr.phils.filter((x) => x !== pr.peddler);
  g.host('begin');
  const prof = g.s.round.profiles.p0;
  ok(prof && prof.name.split(' ')[0] === 'Heather', 'the Prospect’s first name is the player’s own (' + (prof && prof.name) + ')');
  ok(prof && C.lastNames.indexOf(prof.name.split(' ').slice(1).join(' ')) >= 0, 'with a fun last name');
  ok(g.publicView().round.profiles.p0.full === prof.name, 'the TV gets the full name');
}

section('Investors split into Scorers and Screwers');
{
  REAL_CREWS = true;
  const crews = null;
  const g = game(12, 'pitch', crews), s = g.s, r = s.round;
  const by = (k) => r.phils.filter((id) => r.crew[id] === k);
  ok(r.phils.length === 10 && by('screw').length === 5 && by('score').length === 5, '10 Investors: 5 Screwers and 5 Scorers');
  const g9 = game(11, 'lab', crews), r9 = g9.s.round;
  ok(r9.phils.filter((id) => r9.crew[id] === 'score').length === 5 && r9.phils.filter((id) => r9.crew[id] === 'screw').length === 4, '9 Investors: the odd one out scores');
  const g1 = game(3, 'lab', crews);
  ok(g1.s.round.crew[g1.s.round.phils[0]] === 'both', 'a lone Investor does both jobs');
  const sc = by('score')[0], sw = by('screw')[0], pro = r.prospects[0];
  ok(!g.act(sw, { type: 'learned', target: pro, field: 'age' }).ok, 'Screwers can’t award facts');
  ok(g.act(sc, { type: 'learned', target: pro, field: 'age' }).ok, 'Scorers award facts');
  ok(!g.act(sc, { type: 'investorVote', deck: 'screw', idx: 0 }).ok, 'Scorers can’t send SCREW!s');
  ok(g.act(sw, { type: 'investorVote', deck: 'screw', idx: 0 }).ok, 'Screwers vote on SCREW!s');
  const vs = g.privateView(sw), vc = g.privateView(sc);
  ok(vs.invBoard && !vs.prospectFiles && vs.crew === 'screw', 'a Screwer’s phone shows the SCREW! and challenge decks only');
  ok(!vc.invBoard && vc.prospectFiles && vc.crew === 'score', 'a Scorer’s phone shows the fact file only');
  ok(vs.invBoard.voters === 5, 'only the 5 Screwers count toward a majority');
  by('screw').slice(1, 3).forEach((id) => g.act(id, { type: 'investorVote', deck: 'screw', idx: 0 }));
  ok(g.investorScrews().length === 1, '3 of 5 Screwers send the SCREW!');
  // scoring
  const gs = game(8, 'scoring', crews), rs = gs.s.round;
  const scorers = rs.phils.filter((id) => rs.crew[id] === 'score'), screwers = rs.phils.filter((id) => rs.crew[id] === 'screw');
  const card = { cats: C.categories.reduce((o, c) => { o[c.id] = 30; return o; }, {}), prospects: {} };
  ok(!gs.act(screwers[0], Object.assign({ type: 'scorecard' }, card)).ok, 'Screwers don’t score');
  scorers.forEach((id) => gs.act(id, Object.assign({ type: 'scorecard' }, card)));
  ok(gs.s.phase === 'reveal', 'the reveal starts once every Scorer has scored');
  // a whole crew drops out: the others cover
  const gd = game(6, 'pitch', crews), rd = gd.s.round;
  const lone = rd.phils.filter((id) => rd.crew[id] === 'screw');
  lone.forEach((id) => gd.disconnect(id));
  const left = rd.phils.filter((id) => rd.crew[id] === 'score' && gd.s.players[id].connected)[0];
  ok(gd.privateView(left).invBoard, 'if every Screwer drops out, the Scorers can send SCREW!s');
  REAL_CREWS = false;
}

console.log(`${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
