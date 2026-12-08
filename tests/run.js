// Headless tests for the solver logic.  Run:  node tests/run.js
// Loads js/*.js (everything except main.js) into one shared global scope, exactly like the
// browser does with the <script> tags in index.html, then checks engine / parser / data rules.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const root = path.join(__dirname, '..');

// ---- load the app ----------------------------------------------------------------------
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const files = [...html.matchAll(/<script src="(js\/[^"]+)"><\/script>/g)].map(m => m[1]).filter(f => !/main\.js$/.test(f));
const dummy = () => new Proxy(function(){}, { get:(t,k)=> k==='style'?{}: k==='classList'?{add(){},remove(){}}: k==='dataset'?{}: k==='value'?'': dummy(), set:()=>true, apply:()=>dummy() });
const ctx = { console, setTimeout, alert(){}, navigator:{}, fetch:()=>Promise.reject(new Error('no network in tests')),
  localStorage:{getItem:()=>null,setItem(){}}, document:{getElementById:()=>dummy(),querySelectorAll:()=>[],createElement:()=>dummy()} };
vm.createContext(ctx);
files.forEach(f => vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f }));
const cardsJson = JSON.parse(fs.readFileSync(path.join(root, 'cards.json'), 'utf8'));
const ev = code => vm.runInContext(code, ctx);
ev(`SEED_CARDS = ${JSON.stringify(cardsJson)}; rebuildAllCards();`);
const T = ev(`({ ALL_CARDS, parseCollectionLine, findCardByName, parseEffectTags, effectText, computeCell,
  digivolveOptions, speedDigivolveOptions, digivolveTargets,
  rankSacrificeOptions, addDp, DP_CAP, ART_LIST, artSrc, artKey, cardFace, xtShort, handSlots, attackButton, enumerateChoices, cpuSimulate, cpuChooseAttackWith, cpuChooseSupportWith, cpuAttackForecast, cpuSupportForecast, isDigivolveOptionCard, validSpeed, crossEffectOf,
  cpuAttackDistFor, cpuPlacementDistFor, cpuPlacementForecast, cpuObservePlacement, cpuBayes, cpuObserveBout, cpuBeliefFor, cpuBeliefText, CPU_UNIFORM })`);
const by = n => { const c = T.ALL_CARDS.find(c => c.name === n); assert(c, 'card not found: ' + n); return c; };

// ---- tiny runner -----------------------------------------------------------------------
let pass = 0, fail = 0;
function test(name, fn){ try { fn(); pass++; console.log('  ok   ' + name); } catch(e){ fail++; console.log('  FAIL ' + name + '\n       ' + String(e.message).split('\n').join('\n       ')); } }

console.log('collection importer');
test('every card name survives an in-game menu line (incl. hyphenated names)', () => {
  const bad = [];
  T.ALL_CARDS.forEach(c => {
    const line = c.type==='digimon' ? `${String(c.id).padStart(3,'0')} - Lv ${c.lvl} - Type ${c.sp} - ${c.name} - 2 Cards`
                                    : `N/A - N/A - ${c.name} - 2 Cards`;
    const p = T.parseCollectionLine(line), m = p && T.findCardByName(p.name);
    if(!m || m.id !== c.id || p.count !== 2) bad.push(`${c.name} -> ${p && p.name}`);
  });
  assert.deepStrictEqual(bad, []);
});
test('L-ToyAgumon is not mistaken for ToyAgumon', () => {
  const p = T.parseCollectionLine('045 - Lv R - Type Fire - L-ToyAgumon - 3 Cards');
  assert.strictEqual(p.name, 'L-ToyAgumon'); assert.strictEqual(p.count, 3);
});
test('other input styles still work', () => {
  const eq = (line, name, count) => { const p = T.parseCollectionLine(line); assert.deepStrictEqual([p.name, p.count], [name, count], line); };
  eq('Tyrannomon x2', 'Tyrannomon', 2); eq('2 Tyrannomon', 'Tyrannomon', 2); eq('1. Tyrannomon', 'Tyrannomon', 1);
  eq('L-ToyAgumon x4', 'L-ToyAgumon', 4); eq('Tyrannomon', 'Tyrannomon', 1);
});

// ---- engine tests: every expectation below is what the decompiled battle code does ----------
const mk = (o={}) => Object.assign({id:-1, type:'digimon', name:'Test', lvl:'R', sp:'Fire', hp:1000, o:300, t:200, x:100, xt:'none', note:''}, o);
const tag = (type, extra={}) => Object.assign({type, fromOption:false}, extra);
const cell = (me, opp, a, b, myT=[], oppT=[], iTurn=true, buf=0, hpMe=1000, hpOpp=1000) => T.computeCell(me, opp, hpMe, hpOpp, a, b, myT, oppT, buf, iTurn);
const withSpeed = (tags, speed) => Object.assign(tags.slice(), {speed});

console.log('bout order');
test('default: the turn player strikes first (and a KO stops the other strike)', () => {
  const big = mk({o:1000}), small = mk({o:500});
  let r = cell(big, small, 'o', 'o', [], [], true);  assert(r.koOpp && !r.koMe && r.oppDmg === 0);
  r = cell(big, small, 'o', 'o', [], [], false);     assert(r.myDmg === 1000 && r.oppDmg === 500 && r.koOpp, 'non-turn player strikes second but survives 500');
});
test('1st Attack steals the first strike; both having it cancels', () => {
  const fast = mk({o:1000, x:1000, xt:'1st attack'}), slow = mk({o:1000});
  let r = cell(slow, fast, 'o', 'x', [], [], true);  assert(r.koMe && !r.koOpp, 'non-turn 1st Attack steals');
  r = cell(fast, fast, 'x', 'x', [], [], true);      assert(r.koOpp && !r.koMe, 'both 1st Attack: turn player stays first');
});
test('support "Attack first" tag does the same', () => {
  const a = mk({o:1000}), b = mk({o:1000});
  const r = cell(a, b, 'o', 'o', [], [tag('firstStrike')], true);
  assert(r.koMe && !r.koOpp);
});

console.log('counterattack / "attack second" (one effect in the game)');
test('counter: owner goes second, takes nothing, and the attacker is hit by their own figure', () => {
  const me = mk({o:200}), opp = mk({o:700});
  const r = cell(me, opp, 'o', 'o', [tag('counterAttack')], [], true);
  assert.strictEqual(r.oppDmg, 0, 'the first attacker\'s damage is zeroed');
  assert.strictEqual(r.myDmg, 700, 'reflects the attacker\'s figure, not my own 200');
  assert.strictEqual(r.oppHpAfter, 300);
});
test('counter reflects the attacker\'s FINAL number (their boosts included), not mine', () => {
  const me = mk({o:200}), opp = mk({o:700});
  const r = cell(me, opp, 'o', 'o', [tag('counterAttack'), tag('boostOwnAttack',{amount:500})], [tag('boostOwnAttack',{amount:100})], true);
  assert.strictEqual(r.myDmg, 800);
});
test('both players countering: the effect that runs LAST wins (setting yours clears theirs)', () => {
  const me = mk({o:300}), opp = mk({o:700});
  let r = cell(me, opp, 'o', 'o', [tag('counterAttack')], [tag('counterAttack')], true);   // I am the turn player, so mine runs first
  assert.strictEqual(r.myDmg, 0); assert.strictEqual(r.oppDmg, 300, 'their counter reflects my figure');
  r = cell(me, opp, 'o', 'o', withSpeed([tag('counterAttack')],1), [tag('counterAttack')], true);   // slow card: mine now runs last
  assert.strictEqual(r.oppDmg, 0); assert.strictEqual(r.myDmg, 700);
});
test('"O counter attack, attack second" only counters an O attack', () => {
  const [t] = T.parseEffectTags('O counter attack, attack second.', by('MegaSeadramon'));
  assert.strictEqual(t.type, 'counterAttack'); assert.strictEqual(t.onFoeAttack, 'o');
  const me = mk({o:200,t:200}), opp = mk({o:700,t:700});
  assert.strictEqual(cell(me, opp, 'o', 'o', [t], [], true).myDmg, 700, 'opponent used O: counter');
  assert.strictEqual(cell(me, opp, 'o', 't', [t], [], true).oppDmg, 700, 'opponent used T: no counter, they hit normally');
});
test('every counter / attack-second card text parses to a single counterAttack tag, none unmodelled', () => {
  ['Panjyamon','MegaSeadramon','Magnadramon','MetalEtemon','Sylphymon','Golden Banana'].forEach(n => {
    const c = by(n), tags = T.parseEffectTags(T.effectText(c), c);
    assert.strictEqual(tags.filter(t => t.type === 'counterAttack').length, 1, n);
    assert(!tags.unmodelled.some(u => /counter|second/i.test(u)), n + ' leaves counter/second unmodelled');
  });
});
test('X-button counter cards: matching button reflects, otherwise a plain (X:0) whiff', () => {
  const ctr = mk({x:0, xt:'O counter'}), opp = mk({o:600,t:600,x:600});
  assert.strictEqual(cell(ctr, opp, 'x', 'o').myDmg, 600);
  assert.strictEqual(cell(ctr, opp, 'x', 't').myDmg, 0);
});

console.log('X-button abilities');
test('Crash: damage is the HP (support boosts do not add), HP drops to 10', () => {
  const crash = mk({hp:900, x:50, xt:'crash'}), foe = mk({hp:2000, o:0});
  const r = cell(crash, foe, 'x', 'o', [tag('boostOwnAttack',{amount:500})], [], true, 0, 900, 2000);
  assert.strictEqual(r.myDmg, 900); assert.strictEqual(r.myHpAfter, 10); assert.strictEqual(r.mySetHp, 10);
});
test('Crash beats "O/T/X to 0" negation and support zeroing (it writes the number at the end)', () => {
  const crash = mk({hp:900, x:50, xt:'crash'}), neg = mk({xt:'X to 0', x:0});
  assert.strictEqual(cell(crash, neg, 'x', 'x', [], [], true, 0, 900, 2000).myDmg, 900);
  assert.strictEqual(cell(crash, mk(), 'x', 'o', [], [tag('zeroOppAttack')], true, 0, 900, 2000).myDmg, 900);
});
test('X to 0 negates only the named button', () => {
  const neg = mk({xt:'O to 0', x:0}), foe = mk({o:500,t:500});
  assert.strictEqual(cell(neg, foe, 'x', 'o', [], [], false).oppDmg, 0);
  assert.strictEqual(cell(neg, foe, 'x', 't', [], [], false).oppDmg, 500);
});
test('Eat-up HP heals what was dealt, capped by the HP the victim had left', () => {
  const eat = mk({hp:500, x:900, xt:'eat up hp'}), foe = mk({o:0, hp:300});
  const r = cell(eat, foe, 'x', 'o', [], [], true, 0, 500, 300);
  assert.strictEqual(r.myDmg, 900); assert.strictEqual(r.myHpAfter, 800, '500 + only the 300 HP the victim had');
});
test('"<Specialty> foe x3" triples the X number AFTER support boosts', () => {
  const f3 = mk({x:400, xt:'fire foe x3'}), foe = mk({sp:'Fire'});
  assert.strictEqual(cell(f3, foe, 'x', 'o', [], []).myDmg, 1200);
  assert.strictEqual(cell(f3, foe, 'x', 'o', [tag('boostOwnAttack',{amount:100})], []).myDmg, 1500, '(400+100)x3, not 400x3+100');
  assert.strictEqual(cell(f3, mk({sp:'Water'}), 'x', 'o', [], []).myDmg, 400);
});
test('Jamming (speed 3) voids the foe\'s Digimon-card support but not an option card', () => {
  const jam = mk({xt:'jamming', x:100}), foe = mk({o:100});
  const boost = [tag('boostOwnAttack',{amount:500})];
  assert.strictEqual(cell(jam, foe, 'x', 'o', [], boost, false).oppDmg, 100, 'voided');
  assert.strictEqual(cell(jam, foe, 'x', 'o', [], [tag('boostOwnAttack',{amount:500, fromOption:true})], false).oppDmg, 600, 'option card still works');
});

console.log('effect order and numbers');
test('numbers cap at 9990 and halving rounds down to a multiple of 10 (min 10)', () => {
  assert.strictEqual(cell(mk({o:9900}), mk(), 'o', 'o', [tag('boostOwnAttack',{amount:500})], []).myDmg, 9990);
  assert.strictEqual(cell(mk(), mk({hp:1550}), 't', 'o', [tag('halveOppHp')], [], true, 0, 1000, 1550).oppHpBefore, 1550);
  const r = cell(mk({o:0,t:0,x:0}), mk({o:0,t:0,x:0}), 'o', 'o', [tag('halveOppHp')], [], true, 0, 1000, 1550);
  assert.strictEqual(r.oppHpAfter, 770);
  assert.strictEqual(cell(mk({o:690}), mk(), 'o', 'o', [tag('multiplyOwnAttack',{mult:0.5})], []).myDmg, 340);
});
test('conditions are read when the effect runs: the turn player\'s support goes first at equal speed', () => {
  const cond = tag('boostOwnAttack', {amount:300, condition:{kind:'foeSpec', specs:['Water'], not:false}});
  const flip = tag('setOwnSpec', {spec:'Water'});
  const me = mk({o:100}), opp = mk({sp:'Fire', o:0});
  assert.strictEqual(cell(me, opp, 'o', 'o', [cond], [flip], true).myDmg, 100,  'I run first: foe is still Fire');
  assert.strictEqual(cell(me, opp, 'o', 'o', [cond], [flip], false).myDmg, 400, 'they run first: foe is Water by then');
});
test('card speed decides the order instead (3 = fast)', () => {
  const cond = tag('boostOwnAttack', {amount:300, condition:{kind:'foeSpec', specs:['Water'], not:false}});
  const flip = tag('setOwnSpec', {spec:'Water'});
  const me = mk({o:100}), opp = mk({sp:'Fire', o:0});
  assert.strictEqual(cell(me, opp, 'o', 'o', [cond], withSpeed([flip],3), true).myDmg, 400, 'their speed-3 effect lands first');
  assert.strictEqual(cell(me, opp, 'o', 'o', withSpeed([cond],3), [flip], false).myDmg, 100, 'my speed-3 effect lands first');
});
test('unknown turn player is evaluated pessimistically', () => {
  const r = T.computeCell(mk({o:1000}), mk({o:1000}), 1000, 1000, 'o', 'o', [], [], 0, null);
  assert(r.koMe && !r.koOpp, 'the worse seating for me: they strike first');
});

console.log('engine details');
test('hiddenBuffer does not leak through a negated attack', () => {
  const neg = mk({xt:'O to 0', x:0}), opp = mk({o:500});
  assert.strictEqual(cell(neg, opp, 'x', 'o', [], [], false, 0).oppDmg, 0);
  assert.strictEqual(cell(neg, opp, 'x', 'o', [], [], false, 200).oppDmg, 0, 'buffer leaked through negation');
});
test('hiddenBuffer still pads an ordinary attack, and not a counter\'s reflection', () => {
  const me = mk(), opp = mk({o:500});
  assert.strictEqual(cell(me, opp, 'o', 'o', [], [], true, 200).oppDmg - cell(me, opp, 'o', 'o', [], [], true, 0).oppDmg, 200);
  assert.strictEqual(cell(me, opp, 'o', 'o', [tag('counterAttack')], [], true, 200).oppDmg, 0);
});
test("a Digimon's own note (its Support effect) is not an active trait", () => {
  // Birdramon's note is "Attack first." -- only relevant when played from the hand as support
  const bird = by('Birdramon'), plain = mk({o:1000});
  assert.strictEqual(cell(plain, bird, 'o', 'o', [], [], true).oppDmg, 0, 'turn player still strikes first');
});

console.log('digivolve');
test('Armor Digivolve follows the game\'s partner/armor table (any specialty, own armors only)', () => {
  const veemon = by('Veemon'), raid = by('Raidramon'), digmon = by('Digmon'), hawk = by('Hawkmon'), shuri = by('Shurimon');
  assert(T.digivolveOptions(veemon, 0, [raid]).includes(raid), 'Veemon (Fire) -> Raidramon (Darkness) is allowed');
  assert(!T.digivolveOptions(veemon, 0, [digmon]).includes(digmon), 'Digmon belongs to Armadillomon');
  assert(T.digivolveOptions(hawk, 0, [shuri]).includes(shuri), 'Hawkmon (Nature) -> Shurimon (Rare)');
});
test('Armor Digivolve needs a Rookie Partner', () => {
  const flame = by('Flamedramon'), veemon = by('Veemon');
  assert(T.digivolveOptions(veemon, 0, [flame]).includes(flame), 'Veemon should reach Flamedramon');
  assert(T.speedDigivolveOptions(veemon, [flame]).includes(flame));
  const nonPartner = Object.assign({}, T.ALL_CARDS.find(c => c.type==='digimon' && c.lvl==='R' && c.sp==='Fire' && !c.isPartner));
  assert(!T.digivolveOptions(nonPartner, 999, [flame]).includes(flame), 'non-partner Rookie must not Armor Digivolve');
  const ult = T.ALL_CARDS.find(c => c.type==='digimon' && c.lvl==='U' && c.sp==='Fire');
  assert(!T.digivolveOptions(ult, 999, [flame]).includes(flame), 'an Ultimate must not Armor Digivolve');
});

test('an Armor Digimon cannot digivolve normally (level code 1 is excluded in the game)', () => {
  const flame = by('Flamedramon'), champ = T.ALL_CARDS.find(c => c.type==='digimon' && c.lvl==='C' && c.sp===flame.sp);
  assert.deepStrictEqual(T.digivolveOptions(flame, 999, [champ]), []);
});
test('option-card digivolve rules (Warp / Mutant / Special / Download / ArmorCrash / Speed)', () => {
  const sp = 'Fire', mkc = (lvl, s, dp) => ({type:'digimon', lvl, sp:s, dp, name:lvl+s+dp});
  const R = mkc('R',sp,0), C = mkc('C',sp,40), U = mkc('U',sp,80), Cw = mkc('C','Water',40), Uw = mkc('U','Water',80), A = mkc('A',sp,0), R2 = mkc('R',sp,0);
  const hand = [C, U, Cw, Uw, R2];
  const names = (m, act, dp, h=hand, o) => T.digivolveTargets(m, act, dp, h, o).map(c => c.name).sort();
  assert.deepStrictEqual(names('normal', R, 40), [C.name]);
  assert.deepStrictEqual(names('normal', R, 39), []);
  assert.deepStrictEqual(names('special', R, 20), [C.name, Cw.name].sort(), 'Special: any specialty, +20 DP');
  assert.deepStrictEqual(names('warp', R, 80), [U.name], 'Warp: Rookie to same-specialty Ultimate');
  assert.deepStrictEqual(names('warp', C, 80), [], 'Warp only works from a Rookie');
  assert.deepStrictEqual(names('mutant', R, 0), [R2.name], 'Mutant: same level, any specialty');
  assert.strictEqual(names('download', R, 0).length, hand.length);
  assert.deepStrictEqual(names('armorcrash', A, 80), [U.name, C.name].sort(), 'ArmorCrash: Armor to C or U, same specialty');
  assert.deepStrictEqual(names('speed', R, 0), [C.name], 'Speed: no DP needed');
  assert.deepStrictEqual(names('speed', R, 0, hand, {penalized:true}), [], 'Speed refuses a stat-penalised Digimon');
});
test('level codes follow the game (R<A<C<U) for "own level is lower" conditions', () => {
  const [t] = T.parseEffectTags('If own level is lower, switch HP with opponent.', by('Hacking'));
  assert(t && t.condition && t.condition.kind === 'levelBelow');
});

console.log('CPU opponent model (cpu.js)');
const dist = (map, keys) => keys.map(k => +(map.get(k)||0).toFixed(6));
const near = (a, b) => a.every((x, i) => Math.abs(x - b[i]) < 1e-9);
const attackDist = (sims, style, turn=true) => { const d = T.enumerateChoices(rand => T.cpuChooseAttackWith(sims, turn, style, rand)); return [0,1,2].map(k => d.get(k)||0); };
const fakeSims = (outcomes, totalOwn=[0,0,0], totalOpp=[0,0,0]) => outcomes.map((o,i) => ({outcome:o, totalOwn:totalOwn[i], totalOpp:totalOpp[i]}));
test('the enumerator turns every rand() into an exact branch', () => {
  const d = T.enumerateChoices(rand => rand(6) % 2);
  assert.deepStrictEqual(dist(d, [0,1]), [0.5, 0.5]);
  const d2 = T.enumerateChoices(rand => { const a = rand(3); return a === 0 ? 'x' : 'y' + rand(2); });
  assert(Math.abs([...d2.values()].reduce((x,y)=>x+y,0) - 1) < 1e-12);
  assert(Math.abs(d2.get('x') - 1/3) < 1e-12 && Math.abs(d2.get('y1') - 1/3) < 1e-12);
});
test('attack choice: a single best-class attack is taken for certain', () => {
  assert(near(attackDist(fakeSims([-1,0,-1]), 0), [0,1,0]), 'one attack that always KOs');
  assert(near(attackDist(fakeSims([-1,1,0].map((x,i)=>i===2?-1:x)), 0).map(x=>x), [0,1,0]), 'one attack that never loses');
});
test('attack choice: several best-class attacks are picked O 2 : T 3 : X 5', () => {
  assert(near(attackDist(fakeSims([0,0,0]), 0), [.2,.3,.5]));
  assert(near(attackDist(fakeSims([0,-1,0]), 0), [2/7,0,5/7]));
  assert(near(attackDist(fakeSims([-1,0,0]), 0), [0,3/8,5/8]));
  assert(near(attackDist(fakeSims([1,1,-1]), 2), [2/5,3/5,0]), 'two never-lose attacks, style 2: no HP comparison');
});
test('attack choice: classes are ranked 0 (always KOs) > 1 (never loses) > -1 (can lose)', () => {
  assert(near(attackDist(fakeSims([1,1,0]), 0), [0,0,1]));
  assert(near(attackDist(fakeSims([1,-1,-1]), 0), [1,0,0]));
});
test('attack choice, nothing safe: style 2 is uniform; other styles often compare simulated HP totals', () => {
  assert(near(attackDist(fakeSims([-1,-1,-1]), 2), [1/3,1/3,1/3]));
  // turn player maximises its own total HP: attack T has the highest -> half the time it is chosen outright
  const d = attackDist(fakeSims([-1,-1,-1], [100,900,300]), 0, true);
  assert(near(d, [1/6, 1/6 + 1/2, 1/6]));
  // non-turn player minimises the opponent's total: attack X has the lowest
  const d2 = attackDist(fakeSims([-1,-1,-1], [0,0,0], [500,700,100]), 0, false);
  assert(near(d2, [1/6, 1/6, 1/6 + 1/2]));
});
test('the CPU picks its attack with no X-button abilities in play (both choices are still "unchosen")', () => {
  const ctr = mk({hp:1000, o:0, t:0, x:0, xt:'O counter'}), foe = mk({hp:1000, o:800, t:0, x:0});
  const base = {selfActive:ctr, oppActive:foe, selfHp:1000, oppHp:1000, selfHand:[], oppHand:[], selfIsTurn:false};
  const attackSim = T.cpuSimulate(Object.assign({selfChoice:3, oppChoice:3}, base));
  const supportSim = T.cpuSimulate(Object.assign({selfChoice:2, oppChoice:0}, base));
  const vsO = sims => { const d = sims[2].cards[4].damage[4][0]; return [d.own, d.opp]; };   // (own HP, foe HP) after
  assert.deepStrictEqual(vsO(attackSim), [200, 1000], 'attack-choice sim: the counter never fires');
  assert.deepStrictEqual(vsO(supportSim), [1000, 200], 'support sim, real X choice: it does');
});
test('simulation skips empty slots and digivolve cards, and always includes "no card"', () => {
  const dig = {id:297, type:'option', name:'Warp Digivolve', effect:'Digivolve.'}, boost = mk({name:'Booster', note:'Boost own attack power by +500.'});
  assert(T.isDigivolveOptionCard(dig) && !T.isDigivolveOptionCard(boost));
  const sims = T.cpuSimulate({selfActive:mk(), oppActive:mk(), selfHp:1000, oppHp:1000, selfHand:[dig, null, boost, null], oppHand:[], selfIsTurn:true});
  assert.deepStrictEqual(Object.keys(sims[0].cards).sort(), ['2','4']);
});
test('support choice: the one card that always kills is played', () => {
  const weak = mk({o:100, t:100, x:100}), foe = mk({hp:1000, o:0, t:0, x:0});
  const killer = mk({name:'Killer', note:'Boost own attack power by +5000.'}), dud = mk({name:'Dud', note:''});
  assert(T.parseEffectTags(T.effectText(killer), killer).some(t => t.type === 'boostOwnAttack'));
  const sit = {selfActive:weak, oppActive:foe, selfHp:1000, oppHp:1000, selfHand:[dud, killer, null, null], oppHand:[], selfIsTurn:true, selfChoice:0, oppChoice:3};
  const d = T.cpuSupportForecast(sit, {supportStyle:0});
  assert.strictEqual(d.length, 1); assert.strictEqual(d[0].key, 'card:1'); assert.strictEqual(d[0].card, killer);
});
test('support choice: with nothing special the fallback is rand()%6-2 (gamble / none / a hand slot)', () => {
  const a = mk({o:100}), b = mk({o:100});
  const sit = {selfActive:a, oppActive:b, selfHp:1000, oppHp:1000, selfHand:[null,null,null,null], oppHand:[], selfIsTurn:true, selfChoice:0, oppChoice:3};
  const d = new Map(T.cpuSupportForecast(sit, {supportStyle:2}).map(x => [x.key, x.p]));
  assert(Math.abs(d.get('gamble') - 1/6) < 1e-9 && Math.abs(d.get('none') - 5/6) < 1e-9);
});
test('support choice: when every card loses, style 0 gambles on the online deck if it still has plenty of cards', () => {
  const tiny = mk({hp:100, o:0, t:0, x:0}), big = mk({hp:1000, o:5000, t:5000, x:5000});
  const sit = {selfActive:tiny, oppActive:big, selfHp:100, oppHp:1000, selfHand:[mk({name:'c1'}), null, null, null], oppHand:[], selfIsTurn:false, selfChoice:0, oppChoice:3, selfWins:0, selfDeckCount:20};
  const d = T.cpuSupportForecast(sit, {supportStyle:0});
  assert.strictEqual(d.length, 1); assert.strictEqual(d[0].key, 'gamble');
});
test('the CPU\'s special-card lists (by game id) line up with the card texts', () => {
  const textOf = id => (cardsJson[id].note || cardsJson[id].effect || '');
  [0x50,0x98,0xA8,0xFD,0x121].forEach(id => assert(/voided/i.test(textOf(id)), 'voiding card ' + id + ' ' + cardsJson[id].name));
  [0x6B,0x71,0x76,0x8B,0x99,0x9A,0x9B,0x9C,0x9D,0x9E,0x9F,0xA0,0xB6,0xBE,0xC9,0xD4,0xD5,0xD6,0xE1,0xF7,0xFF,0x101,0x123,0x124]
    .forEach(id => assert(/discard|deck|draw|return|move|shuffle|pile|top/i.test(textOf(id)), 'pile card ' + id + ' ' + cardsJson[id].name));
});

console.log('DP rules (decomp: sumDigivolvePoints, KAW_chargeDpCard)');
test('DP total is capped at 90 and the slot holds 8 cards', () => {
  assert.strictEqual(T.addDp(80, 60), 90); assert.strictEqual(T.DP_CAP, 90);
  const active = mk({lvl:'R', sp:'Fire'}), hand = [mk({id:9301, name:'Big', pp:60, lvl:'R'}), mk({id:9302, name:'Next', lvl:'C', dp:90, sp:'Fire'})];
  const atCap = T.rankSacrificeOptions(active, 90, hand, 1000, 3).find(r => r.name === 'Big');
  assert(/cap/i.test(atCap.note) && /adds nothing/i.test(atCap.note), atCap.note);
  const full = T.rankSacrificeOptions(active, 40, hand, 1000, 8);
  assert.strictEqual(full.length, 1, 'a full DP slot leaves only "sacrifice nothing"'); assert(/full/i.test(full[0].note));
});

console.log('CPU Digimon placement (kaw_cpu_placement.c)');
const place = (hand, style=0) => Array.from(T.cpuPlacementDistFor(hand, style), x => +x.toFixed(6));
const R = (name, sp='Fire', o={}) => mk(Object.assign({id:8000 + name.length*7 + sp.length, name, lvl:'R', sp, note:'Boost own attack power by +100.'}, o));
const noSup = (c) => Object.assign({}, c, {note:''});
test('a Partner card in hand is entered first, whatever else is there', () => {
  const veemon = by('Veemon');
  assert.deepStrictEqual(place([R('A'), mk({lvl:'C', id:8100}), veemon, R('B','Water')]), [0,0,1,0]);
  assert.deepStrictEqual(place([veemon, by('Hawkmon'), null, null], 2), [1,0,0,0], 'first partner by hand slot, even for style 2');
});
test('it enters its LOWEST level: Rookie before Champion before Ultimate', () => {
  const champ = mk({lvl:'C', id:8101, name:'Champ'}), ult = mk({lvl:'U', id:8102, name:'Ult'}), rook = R('Rook');
  assert.deepStrictEqual(place([ult, champ, rook, null]), [0,0,1,0]);
  assert.deepStrictEqual(place([ult, champ, null, null]), [0,1,0,0], 'no Rookie: the Champion, not the Ultimate');
});
test('Rookies: prefers one WITHOUT a support effect; equal cards are a coin flip', () => {
  const withSup = R('Sup'), plain = noSup(R('Plain', 'Fire', {id:8200}));
  assert.deepStrictEqual(place([withSup, plain, null, null]), [0,1,0,0]);
  const a = R('X1'), b = Object.assign({}, a, {id:8201, name:'X2'});
  assert.deepStrictEqual(place([a, b, null, null]), [.5,.5,0,0]);
});
test('Rookies of different specialties: the unseen deck decides -- modelled as an even split over specialties', () => {
  const f = R('Fire1', 'Fire'), f2 = R('Fire2', 'Fire', {id:8301}), w = R('Water1', 'Water');
  assert.deepStrictEqual(place([f, f2, w, null]), [.25,.25,.5,0], 'each specialty equally likely to win, then random within it');
});
test('Champions/Ultimates (no Rookie): ties go to the highest DP cost', () => {
  const lo = mk({lvl:'C', id:8401, name:'Lo', dp:40, sp:'Fire', note:''}), hi = mk({lvl:'C', id:8402, name:'Hi', dp:70, sp:'Fire', note:''});
  assert.deepStrictEqual(place([lo, hi, null, null]), [0,1,0,0]);
});
test('style 2 enters a random card of its lowest level', () => {
  const a = R('S1'), b = R('S2', 'Water'), champ = mk({lvl:'C', id:8501});
  assert.deepStrictEqual(place([a, b, champ, null], 2), [.5,.5,0,0]);
});
test('the forecast mixes over the learned style and learning moves toward the style that predicted the entry', () => {
  const a = R('P1', 'Fire'), b = noSup(R('P2', 'Fire', {id:8600}));
  const hand = [a, b, null, null];
  // style 0/1 always enters the card without a support effect (slot 1); style 2 is a coin flip
  assert.deepStrictEqual(place(hand, 0), [0,1,0,0]); assert.deepStrictEqual(place(hand, 2), [.5,.5,0,0]);
  const f = T.cpuPlacementForecast(hand, {placeWeights:[1/3,1/3,1/3]});
  assert(Math.abs(f[0].p - (2/3 + 1/6)) < 1e-9 && f[0].slot === 1);
  ctx.__h = hand; ev('B.oppHand = __h; B.oppName=""; B.cpuMatchBelief=null; CPU_SETTINGS.enabled=true;');
  const rep = T.cpuObservePlacement(b);
  assert(rep && rep.lik[0] > rep.lik[2]);
  assert(T.cpuBeliefFor(null).place[2] < 1/3, 'seeing the non-random choice lowers P(style 2)');
  ev('B.oppHand=[]; B.cpuMatchBelief=null;');
});

console.log('count-based effects (hand size / DP slot / HP)');
const withCounts = (hand, dp) => ({counts:{hand, dp}});
const cellC = (me, opp, myT, oppT, iTurn, counts) => T.computeCell(me, opp, 1000, 1000, 'o', 'o', myT, oppT, 0, iTurn, counts);
test('"+100 per card in hand" / "+100 per DP card" scale with the live counts', () => {
  const me = mk({o:100}), foe = mk({o:0, hp:9000});
  assert.strictEqual(cellC(me, foe, [tag('boostOwnAttackPerCount',{source:'hand',per:100})], [], true, withCounts([3,0],[0,0])).myDmg, 400);
  assert.strictEqual(cellC(me, foe, [tag('boostOwnAttackPerCount',{source:'dp',per:100})], [], true, withCounts([0,0],[5,0])).myDmg, 600);
});
test('hand-size conditions read the count when the effect runs', () => {
  const cond = kind => tag('zeroOppAttack', {condition:{kind, n:3}});
  const me = mk({o:0}), foe = mk({o:500});
  assert.strictEqual(cellC(me, foe, [cond('ownHandAtLeast')], [], true, withCounts([3,0],[0,0])).oppDmg, 0);
  assert.strictEqual(cellC(me, foe, [cond('ownHandAtLeast')], [], true, withCounts([2,0],[0,0])).oppDmg, 500);
  assert.strictEqual(cellC(me, foe, [tag('zeroOppAttack',{condition:{kind:'foeDpOver', n:2}})], [], true, withCounts([0,0],[0,3])).oppDmg, 0);
});
test('the played support card is taken out of the hand count (the game removes it before the effect runs)', () => {
  const played = mk({id:9001, name:'Played'}), other = mk({id:9002, name:'Other'});
  ctx.__hand = [played, other, mk({id:9003}), mk({id:9004})];
  ev('B.myHand = __hand; B.oppHand = [];');
  const tags = T.parseEffectTags('Add number of cards in hand x100 to own Attack power.', played);   // card = played
  const r = T.computeCell(mk({o:0}), mk({o:0}), 1000, 1000, 'o', 'o', tags, [], 0, true);
  assert.strictEqual(r.myDmg, 300, '4 cards in the tracked hand, minus the one being played');
  ev('B.myHand = []; B.oppHand = [];');
});
test('discard effects: attack x number discarded, HP +100 per discarded DP card; Grand Sevens / Data Copy / Nefertimon', () => {
  const me = mk({o:200, hp:1000}), foe = mk({o:0, hp:9000, sp:'Water', t:700});
  assert.strictEqual(cellC(me, foe, [tag('multiplyOwnAttackByCount',{source:'dp',discard:true})], [], true, withCounts([0,0],[3,0])).myDmg, 600);
  assert.strictEqual(cellC(me, foe, [tag('healSelfPerCount',{source:'dp',per:100,discard:true})], [], false, withCounts([0,0],[4,0])).myHpAfter, 1400 - 0);
  assert.strictEqual(cellC(me, foe, [tag('boostOwnAttackByHp')], [], true, withCounts([0,0],[0,0])).myDmg, 1200);
  const copy = cellC(me, foe, [tag('copyOppAttackToSelf'), tag('copyOppHpToSelf'), tag('copyOppSpecToSelf')], [], true, withCounts([0,0],[0,0]));
  assert.strictEqual(copy.myDmg, 0, 'own O becomes the foe O (0)'); assert.strictEqual(copy.myHpBefore, 1000);
  const nef = T.parseEffectTags(T.effectText(by('Nefertimon')), by('Nefertimon'));
  assert.deepStrictEqual(Array.from(nef, t => t.type), ['multiplyOwnAttack', 'healSelf']);
});
test('all 13 count / copy / discard card texts are now modelled', () => {
  [0,2,37,39,122,151,165,166,181,228,229,256,288].forEach(id => {
    const c = cardsJson[id], tags = T.parseEffectTags(T.effectText(by(c.name)), by(c.name));
    assert(tags.length && !tags.unmodelled.length, c.name);
  });
});

console.log('CPU style learning');
test('an observation every style agrees on teaches nothing and is not counted', () => {
  const my = mk({hp:1000,o:300}), cpu = mk({hp:1000,o:300});
  ctx.__s = {my, cpu, hand:[T.ALL_CARDS.find(c => c.name==='Veemon')]};
  ev(`B.myActive=__s.my; B.oppActive=__s.cpu; B.oppName=''; B.cpuMatchBelief=null; B.oppHand=__s.hand;`);
  T.cpuObservePlacement(__s_hand());
  function __s_hand(){ return ctx.__s.hand[0]; }
  const b = T.cpuBeliefFor(null);
  assert.strictEqual(b.nPlace, 0, 'a Partner is entered whatever the style'); assert.strictEqual(T.cpuBeliefText(), null);
  ev('B.cpuMatchBelief=null; B.oppHand=[];');
});
test('Bayes update: favours the style that predicted the observation, never rules one out', () => {
  const p = T.cpuBayes(T.CPU_UNIFORM, [0.9, 0.1, 0.1]);
  assert(p[0] > 0.6 && p[1] < 0.2);
  const q = T.cpuBayes(T.CPU_UNIFORM, [0, 1, 1]);
  assert(q[0] > 0 && q[0] < 0.05, 'a zero likelihood is floored, not fatal');
  assert(Math.abs(p.reduce((a, b) => a + b, 0) - 1) < 1e-12);
});
test('attack styles are distinguishable only where they differ (HP-total tie-break vs none)', () => {
  const sims = fakeSims([-1,-1,-1], [100,900,300]);            // nothing safe; attack T leaves the most HP
  const best = style => T.cpuAttackDistFor(sims, true, style)[1];
  assert(Math.abs(best(2) - 1/3) < 1e-9 && Math.abs(best(0) - 2/3) < 1e-9 && Math.abs(best(1) - 2/3) < 1e-9);
  // seeing the CPU pick T three times in this spot makes "style 2" much less likely
  let belief = T.CPU_UNIFORM;
  for(let i = 0; i < 3; i++) belief = T.cpuBayes(belief, [0,1,2].map(st => T.cpuAttackDistFor(sims, true, st)[1]));
  assert(belief[2] < 0.15, 'P(style 2) = ' + belief[2]);
});
test('cpuObserveBout learns from a finished bout and reports what it did', () => {
  const my = mk({hp:1000,o:300}), cpu = mk({hp:1000,o:300}), hand = [mk({id:9101,name:'H1',note:'Boost own attack power by +500.'}), mk({id:9102,name:'H2'}), null, null].filter(Boolean);
  ctx.__s = {my, cpu, hand, mine:[mk({id:9201,name:'M1'}), mk({id:9202,name:'M2'})]};
  ev(`B.myActive=__s.my; B.oppActive=__s.cpu; B.myHp=1000; B.oppHp=1000; B.turnPlayer='me'; B.myHand=__s.mine; B.oppHand=__s.hand; B.oppHandAtSupport=null; B.oppName=''; B.cpuMatchBelief=null; B.myScore=0; B.oppScore=0; B.oppDpCount=0; B.myDpCount=0;`);
  const rep = T.cpuObserveBout({oppAtk:'o', myAtk:'o', mySupport:null, oppSupport:null});
  assert(rep && rep.attackLik && rep.after, 'no report');
  const b = T.cpuBeliefFor(null);
  assert(Math.abs(b.attack.reduce((x, y) => x + y, 0) - 1) < 1e-12);
  assert(b.nAttack <= 1 && b.nSupport <= 1, 'at most one observation each, and only counted when the styles disagree about it');
  ev('B.cpuMatchBelief=null; B.myHand=[]; B.oppHand=[];');
});

console.log('effect speeds in cards.json');
test('every card carries speed (and Digimon an xspeed); unfilled ones default to "normal"', () => {
  cardsJson.forEach(c => { assert('speed' in c, c.name + ' has no speed key'); if(c.type === 'digimon') assert('xspeed' in c, c.name + ' has no xspeed key'); });
  assert.strictEqual(T.validSpeed(null), null); assert.strictEqual(T.validSpeed(0), null); assert.strictEqual(T.validSpeed(3), 3);
  assert.strictEqual(T.parseEffectTags('Boost own attack power by +100.', mk()).speed, 2, 'null speed = normal (2)');
  assert.strictEqual(T.parseEffectTags('Boost own attack power by +100.', mk({speed:3})).speed, 3);
});
test('xspeed defaults match the game\'s fixed table and can be overridden per card', () => {
  const sp = xt => T.crossEffectOf(mk({xt})).speed;
  assert.deepStrictEqual(['jamming','1st attack','eat up hp','crash','O to 0','T counter','fire foe x3'].map(sp), [3,2,2,1,1,1,1]);
  assert.strictEqual(T.crossEffectOf(mk({xt:'crash', xspeed:3})).speed, 3);
  cardsJson.filter(c => c.type === 'digimon').forEach(c => { if(c.xt !== 'none') assert([1,2,3].includes(c.xspeed), c.name); });
});
test('a card speed changes who wins a speed-sensitive interaction (fast cross effects see slow support)', () => {
  // jamming has xspeed 1 here -> it runs AFTER the foe's speed-2 support, which therefore already took effect
  const jam = mk({xt:'jamming', x:100}), foe = mk({o:100}), boost = [tag('boostOwnAttack',{amount:500})];
  assert.strictEqual(cell(Object.assign({}, jam, {xspeed:1}), foe, 'x', 'o', [], boost, false).oppDmg, 600);
  assert.strictEqual(cell(jam, foe, 'x', 'o', [], boost, false).oppDmg, 100, 'default speed 3: jams first');
});

console.log('visual UI (cards-ui.js)');
test('art-list.js matches the PNG files in img/ (re-run tools/make-art-list.js after adding art)', () => {
  const files = fs.readdirSync(path.join(root, 'img')).filter(f => /\.png$/i.test(f)).map(f => f.replace(/\.png$/i, '')).filter(n => !['cardback','first','second'].includes(n)).sort();
  assert.deepStrictEqual(Array.from(T.ART_LIST), files);
});
test('art lookup: known art is used, other cards fall back to a tile, aliases map to the game file names', () => {
  assert.strictEqual(T.artSrc(by('Agumon')), 'img/Agumon.png');
  assert.strictEqual(T.artSrc(by('Attack Disk Circle')), 'img/AttackDiskO.png');
  assert.strictEqual(T.artSrc(by('Speed-Digivolve')), 'img/SpeedDigivolve.png');
  assert.strictEqual(T.artSrc(by('Imperialdramon')), null);
  assert.strictEqual(T.artKey(by('L-ToyAgumon')), 'LToyAgumon');
});
test('card faces: Digimon show level, HP and the three attacks; options show their effect; art only when it exists', () => {
  const a = T.cardFace(by('Agumon'), {size:'md'}), imp = T.cardFace(by('Imperialdramon'), {size:'md'}), opt = T.cardFace(by('Disrupt Ray'), {size:'sm'});
  assert(/lv-R/.test(a) && /<img src="img\/Agumon\.png"/.test(a) && />380</.test(a), 'Agumon');
  assert(!/<img src=/.test(imp) && /cf-fb/.test(imp), 'no art: fallback tile only');
  assert(/sp-option/.test(opt) && /Circle/.test(opt) && /img\/DisruptRay\.png/.test(opt));
  assert(/role="button"/.test(T.cardFace(by('Agumon'), {onclick:'x()'})) && !/role="button"/.test(a));
});
test('X-effect labels are short and readable', () => {
  assert.deepStrictEqual(['O counter','X to 0','crash','jamming','1st attack','eat up hp','fire foe x3','none'].map(T.xtShort),
    ['O counter','X \u2192 0','Crash','Jamming','1st Attack','Eat-up HP','Fire \u00D73','']);
});
test('the live-battle screens need no typing and no dropdowns', () => {
  ['ui-battle.js','ui-attack.js'].forEach(f => {
    const src = fs.readFileSync(path.join(root, 'js', f), 'utf8');
    assert(!/<select/.test(src), f + ' still has a dropdown');
    assert(!/<textarea/.test(src), f + ' still has a text area');
    assert((src.match(/<input/g)||[]).length <= 1, f + ' has typed inputs (only the optional opponent-name box is allowed)');
  });
  ['ui-battle.js','ui-attack.js','ui-decks.js','ui-collection.js','actions.js'].forEach(f => assert(!/wireSearchBox/.test(fs.readFileSync(path.join(root, 'js', f), 'utf8')), f + ' still uses the typed card search'));
  assert(!/data-tab="help"/.test(html), 'the How-it-works tab should be gone');
});

console.log('card data');
test('ids are sequential and names unique', () => {
  cardsJson.forEach((c, i) => assert.strictEqual(c.id, i, 'id gap at index ' + i));
  const names = cardsJson.map(c => c.name); assert.strictEqual(new Set(names).size, names.length);
});
test('stats are multiples of 10; counter cards print X:0', () => {
  cardsJson.filter(c => c.type==='digimon').forEach(c => {
    ['hp','o','t','x'].forEach(k => assert.strictEqual(c[k] % 10, 0, `${c.name}.${k}=${c[k]}`));
    if(/counter/i.test(c.xt)) assert.strictEqual(c.x, 0, `${c.name} is a counter card but X=${c.x}`);
  });
});
test('Omnimon (Water) matches the verified values', () => {
  const o = by('Omnimon (Water)'); assert.strictEqual(o.hp, 1800); assert.strictEqual(o.o, 560);
});
test('support-effect parser coverage does not regress', () => {
  const BASELINE = 0; // cards whose effect text still has an unmodelled part
  const n = T.ALL_CARDS.filter(c => { const t = T.effectText(c); return t && !/^none$/i.test(t) && T.parseEffectTags(t, c).unmodelled.length; }).length;
  console.log('       (unmodelled effect texts: ' + n + ')');
  assert(n <= BASELINE, `unmodelled effect texts went up: ${n} > ${BASELINE}`);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);