// cpu.js -- the CPU opponent's decision procedure, ported from the decompilation.
// (Classic script: shares one global scope with the other js/*.js files; see index.html for load order.)
//
// Sources (dcb_decomp): src/kawseg/cpu/kaw_cpu.c (KAW_simulateBattles),
//   kaw_cpu_attack.c (KAW_chooseAttack, KAW_chooseSupportCard), kaw_card_queries.c (card lists).
//
// What the CPU does -- and it is NOT guessing:
//  * It simulates, with the game's own battle code, each of ITS attacks against EVERY card in your hand
//    (plus the card you already played, or "no card") and all three of YOUR attacks.
//    It reads your hand. We can read its hand too (manual p.18), so the model needs both.
//  * Per attack it records an outcome:  -1 = some scenario loses,  1 = none loses but some leave both alive,
//    0 = it never loses and every scenario is a KO (the best class; the game's code just calls it 0).
//  * KAW_chooseAttack takes the best class that exists. Ties among attacks are broken at random with weights
//    O 2 : T 3 : X 5, and (unless the opponent deck's attack style is 2) half the time by comparing the HP
//    totals of the simulations first.
//  * KAW_chooseSupportCard then scores each of its cards against your possible replies: a card that kills, else one
//    that survives, else the least bad -- with a list of random fallbacks.
//
// Quirks that are reproduced on purpose, because they define what the CPU really does:
//  * The attack is chosen while BOTH attack choices are still "unchosen" (3). X-button abilities only fire for a
//    player whose choice is X, so none of them exist in the CPU's attack simulation: it plans as if no Digimon
//    had a special X effect.
//  * In its support simulation your hypothetical attack is varied over all three even though your real one is known.
//  * Simulated forced / redirected attacks change the number used, not the attack choice ("quiet" mode).
//
// Randomness is ENUMERATED, not sampled: every rand() in the original becomes a branch, so the result is an exact
// probability distribution.  The per-opponent-deck "style" numbers (cpuStyle in the deck data on the disc) are not
// known to us; leave them null to average over 0/1/2.

// ---- exhaustive "random" enumerator -----------------------------------------------------------------------
// fn(rand): rand(n) returns an integer in [0,n); fn returns a result key. Returns Map(key -> probability).
function enumerateChoices(fn){
  const dist = new Map(), picks = [], sizes = [];
  for(;;){
    let d = 0;
    const rand = n=>{
      if(n <= 1) return 0;
      if(d === picks.length){ picks.push(0); sizes.push(n); } else sizes[d] = n;
      return picks[d++];
    };
    const key = fn(rand);
    picks.length = d; sizes.length = d;
    let p = 1; sizes.forEach(n=>{ p /= n; });
    dist.set(key, (dist.get(key)||0) + p);
    let i = d - 1;
    while(i >= 0 && picks[i] + 1 >= sizes[i]) i--;
    if(i < 0) break;
    picks[i]++; picks.length = i + 1; sizes.length = i + 1;
  }
  return dist;
}

// ---- card classes the CPU recognises (by game card id == cards.json id) -------------------------------------
const CPU_PILE_EFFECT_IDS = new Set([0x6B,0x71,0x76,0x8B,0x99,0x9A,0x9B,0x9C,0x9D,0x9E,0x9F,0xA0,0xB6,0xBE,0xC9,0xD4,0xD5,0xD6,0xE1,0xF7,0xFF,0x101,0x123,0x124]);
const CPU_VOIDING_IDS     = new Set([0x50,0x98,0xA8,0xFD,0x121]);
const CPU_RECOVERY_IDS    = new Set([0x23,0x26,0x27,0x2F,0x30,0x34,0x37,0x46,0x4E,0x57,0x86,0x8E,0x93,0xA6,0xC5,0xCE,0xCF,0xD0,0xD1,0xD2,0xDD,0xDE,0xDF,0xE0,0xF2,0xF3,0xF4,0xF6,0xF8,0x103,0x10A,0x112,0x11E]);
const cpuIsPileCard     = c=> !!c && CPU_PILE_EFFECT_IDS.has(c.id);
const cpuIsVoidingCard  = c=> !!c && CPU_VOIDING_IDS.has(c.id);
const cpuIsRecoveryCard = c=> !!c && CPU_RECOVERY_IDS.has(c.id);
// Digivolve option cards are type 2 in the game: they can't be played as a battle support card.
const isDigivolveOptionCard = c=> !!c && c.type==='option' && /digivolve|devolve/i.test(c.name||'');
// KAW_checkSupportCard: an empty slot or a digivolve card is not a usable support card.
const cpuUsableCard = c=> !!c && !isDigivolveOptionCard(c);

// ---- KAW_simulateBattles --------------------------------------------------------------------------------------
// sit (everything from the CPU's own point of view; "self" = CPU, "opp" = the player):
//   selfActive, oppActive          cards in the battle slots (stats as the engine takes them)
//   selfHp, oppHp                  their current HP
//   selfHand, oppHand              arrays of up to 4 cards (null = empty slot)
//   selfPlayed, oppPlayed          support card already played this bout (card) or null
//   selfIsTurn                     true when the CPU is the turn player
//   selfChoice, oppChoice          the REAL attack choice 0/1/2, or 3 = not chosen yet (default 3)
//   selfWins, oppWins              rounds won (for the support logic)
//   selfDeckCount                  cards left in the CPU's online deck, or null = unknown
//   oppTopCard                     the top card of YOUR online deck if the CPU has seen it, else null
const CPU_ATK = ['o','t','x'];
function cpuTags(card){ return card ? parseEffectTags(effectText(card), card) : []; }

function cpuSimulate(sit){
  if(!sit.selfActive || !sit.oppActive) return null;
  const selfChoice = sit.selfChoice==null ? 3 : sit.selfChoice, oppChoice = sit.oppChoice==null ? 3 : sit.oppChoice;
  const slot = (hand, i, played)=> i===4 ? (played || null) : ((hand||[])[i] || null);
  // The game's simulation leaves the hands untouched when it "plays" a card, so the hand-size operand still counts it.
  const filled = h=> (h||[]).filter(Boolean).length;
  const simCounts = {hand:[filled(sit.selfHand), filled(sit.oppHand)], dp:[sit.selfDpCount||0, sit.oppDpCount||0]};
  const sims = [0,1,2].map(()=>({outcome:0, wins:0, losses:0, totalOwn:0, totalOpp:0, cards:[]}));
  for(let attack=0; attack<3; attack++){
    const sim = sims[attack];
    if(selfChoice !== 3 && selfChoice !== attack) continue;
    for(let card=0; card<5; card++){
      const own = slot(sit.selfHand, card, sit.selfPlayed);
      if(card !== 4 && !cpuUsableCard(own)) continue;
      const row = sim.cards[card] = {damage:[[],[],[],[],[]]};
      const ownTags = cpuTags(own);
      for(let oppCard=0; oppCard<5; oppCard++){
        const theirs = slot(sit.oppHand, oppCard, sit.oppPlayed);
        if(oppCard !== 4 && !cpuUsableCard(theirs)) continue;
        const theirTags = cpuTags(theirs);
        for(let oppAttack=0; oppAttack<3; oppAttack++){
          const cell = computeCell(sit.selfActive, sit.oppActive, sit.selfHp, sit.oppHp, CPU_ATK[attack], CPU_ATK[oppAttack],
                                   ownTags, theirTags, 0, !!sit.selfIsTurn, {choice:[selfChoice, oppChoice], quiet:true, counts:simCounts});
          const o = cell.myHpAfter, p = cell.oppHpAfter;
          row.damage[oppCard][oppAttack] = {own:o, opp:p};
          sim.totalOwn += o; sim.totalOpp += p;
          if(p <= 0) sim.wins++;
          else if(o <= 0){ sim.losses++; sim.outcome = -1; }
          else if(sim.outcome === 0) sim.outcome = 1;
        }
      }
    }
  }
  return sims;
}

// ---- KAW_chooseAttack ------------------------------------------------------------------------------------------
// style: the opponent deck's attack style (0/1/2) or null = unknown. Returns 0/1/2 (O/T/X).
function cpuChooseAttackWith(sims, selfIsTurn, style, rand){
  if(style == null) style = rand(3);
  const S = i=>sims[i];
  let draws = 0, wins = 0;
  for(let i=0;i<3;i++){ if(S(i).outcome===0) draws++; if(S(i).outcome===1) wins++; }
  // 2 : 3 : 5 weighted pick among the attacks of one outcome class
  const weighted = cls=>{
    let weight = 0;
    if(S(0).outcome===cls) weight += 2; if(S(1).outcome===cls) weight += 3; if(S(2).outcome===cls) weight += 5;
    const pick = weight !== 0 ? rand(weight) : 0;
    if(S(0).outcome===cls){ if(pick < 2) return 0; if(S(1).outcome===cls && pick < 5) return 1; return 2; }
    if(S(1).outcome===cls && pick < 3) return 1;
    return 2;
  };
  // "half the time compare the simulated HP totals": the turn player maximises its own total, the other
  // minimises the opponent's. Returns {result, same} where same = how many attacks share that total.
  const compareTotals = ()=>{
    let r = 0, same = 0;
    if(selfIsTurn){
      if(S(0).totalOwn < S(1).totalOwn) r = 1;
      if(r===0){ if(S(0).totalOwn < S(2).totalOwn) r = 2; } else if(S(1).totalOwn < S(2).totalOwn) r = 2;
      for(let i=0;i<3;i++) if(S(i).totalOwn === S(r).totalOwn) same++;
    } else {
      if(S(0).totalOpp > S(1).totalOpp) r = 1;
      if(r===0){ if(S(0).totalOpp > S(2).totalOpp) r = 2; } else if(S(1).totalOpp > S(2).totalOpp) r = 2;
      for(let i=0;i<3;i++) if(S(i).totalOpp === S(r).totalOpp) same++;
    }
    return {result:r, same};
  };
  let result = 0;
  if(draws !== 0){
    if(draws === 1){ for(let i=0;i<3;i++) if(S(i).outcome===0) return i; return 0; }
    return weighted(0);
  }
  if(wins !== 0){
    if(wins === 1){ for(let i=0;i<3;i++) if(S(i).outcome===1) return i; return 0; }
    let same = 3;
    if(style !== 2 && rand(2)===1){ const c = compareTotals(); result = c.result; same = c.same; }
    if(same >= 2) result = weighted(1);
    return result;
  }
  let same = 3;
  if(style !== 2 && rand(2)===1){ const c = compareTotals(); result = c.result; same = c.same; }
  if(same >= 2) result = rand(3);
  return result;
}

// ---- KAW_chooseSupportCard -------------------------------------------------------------------------------------
// Returns 'card:<slot 0-3>' | 'none' | 'gamble' (draw from the online deck, all-or-nothing). `sims` must come from
// cpuSimulate with sit.selfChoice set to the CPU's real attack (0/1/2).
// style: the deck's support style 0/1/2 or null = unknown.
function cpuChooseSupportWith(sit, sims, style, rand){
  if(style == null) style = rand(3);
  const attack = sit.selfChoice, sim = sims[attack];
  const selfWins = sit.selfWins||0, oppWins = sit.oppWins||0;
  const selfOk = i=> i===4 || cpuUsableCard((sit.selfHand||[])[i]);
  const oppOk  = j=> j===4 || cpuUsableCard((sit.oppHand||[])[j]);
  const scores = [0,1,2,3,4].map(()=>({own:0, opp:0, kills:0, survives:0, dies:0}));
  const tally = (i, d)=>{
    const sc = scores[i];
    if(d.own > 0) sc.survives++; else sc.dies++;
    if(d.opp <= 0) sc.kills++;
    sc.own += d.own; sc.opp += d.opp;
  };
  for(let i=0;i<5;i++){
    if(!selfOk(i)) continue;
    const row = sim.cards[i]; if(!row) continue;
    if(sit.oppPlayed){ for(let k=0;k<3;k++) tally(i, row.damage[4][k]); }       // they already committed: only that column
    else for(let j=0;j<5;j++){ if(!oppOk(j)) continue; for(let k=0;k<3;k++) tally(i, row.damage[j][k]); }
  }
  const hasTop = !!sit.oppTopCard;
  // the game plays hand[i]; an empty slot, a digivolve card (never played) and hand[4] all mean "no card"
  const handCard = i=> (i < 4 && cpuUsableCard((sit.selfHand||[])[i])) ? 'card:'+i : 'none';
  const deckLess = k=> sit.selfDeckCount == null ? rand(2)===0 : sit.selfDeckCount < k;
  const pileIn = field=>{ for(let i=0;i<4;i++) if(scores[i][field] !== 0 && cpuIsPileCard((sit.selfHand||[])[i])) return handCard(i); return null; };
  const minOpp = field=>{ let j = 10000; for(let i=0;i<5;i++) if(scores[i][field] !== 0 && scores[i].opp < j) j = scores[i].opp; return j; };
  const lastWith = field=>{ let n = 0, j = -1; for(let i=0;i<5;i++) if(scores[i][field] !== 0){ n++; j = i; } return {n, j}; };

  let kills = 0, survives = 0;
  scores.forEach(s=>{ kills += s.kills; survives += s.survives; });

  if(kills !== 0){
    if(kills === 1){ for(let i=0;i<4;i++) if(scores[i].kills !== 0) return handCard(i); return 'none'; }
    if(hasTop){ const r = pileIn('kills'); if(r) return r; }
    let j = 0;
    for(let i=0;i<5;i++) if(scores[i].kills !== 0 && j < scores[i].own) j = scores[i].own;
    for(let i=0;i<5;i++) if(scores[i].kills !== 0 && scores[i].own !== j) scores[i].kills = 0;
    const L = lastWith('kills');
    if(L.n === 1) return handCard(L.j);
    if(scores[4].kills !== 0) return 'none';
    const start = rand(5);
    for(let i=start; i<start+5; i++) if(scores[i%5].kills !== 0) return handCard(i%5);
    return 'gamble';
  }

  if(survives !== 0){
    switch(style){
      case 0: {
        if(hasTop){ const r = pileIn('survives'); if(r) return r; }
        const j = minOpp('survives');
        for(let i=0;i<5;i++) if(scores[i].survives !== 0 && scores[i].opp !== j) scores[i].survives = 0;
        const L = lastWith('survives');
        if(L.n === 1) return handCard(L.j);
        const wins = selfWins;
        if(deckLess((3 - wins) * 2) || (wins === 2 && oppWins === 0)){
          const start = rand(4);
          for(let i=start; i<start+4; i++) if(scores[i%4].survives !== 0) return handCard(i%4);
          return 'none';
        }
        return 'gamble';
      }
      case 1: {
        let best = 0;
        for(let i=0;i<5;i++) if(scores[i].survives !== 0 && best < scores[i].own) best = scores[i].own;
        // (the original clears `kills` here, not `survives`: the filter does nothing, so neither do we)
        let L = lastWith('survives');
        if(L.n === 1) return handCard(L.j);
        const j = minOpp('survives');
        for(let i=0;i<5;i++) if(scores[i].survives !== 0 && scores[i].opp !== j) scores[i].survives = 0;
        L = lastWith('survives');
        if(L.n === 1) return handCard(L.j);
        if(hasTop){
          for(let i=0;i<4;i++) if(scores[i].survives !== 0 && cpuIsVoidingCard((sit.selfHand||[])[i])){
            return (cpuIsRecoveryCard(sit.oppTopCard) || cpuIsPileCard(sit.oppTopCard)) ? handCard(i) : 'none';   // original leaves the result stale otherwise
          }
        }
        break;
      }
      default: break;
    }
  } else {
    switch(style){
      case 0: {
        if(hasTop && selfWins !== 2){ const r = pileIn('dies'); if(r) return r; }
        const j = minOpp('dies');
        // (the original clears `survives` here, not `dies`: no effect)
        const L = lastWith('dies');
        if(L.n === 1) return handCard(L.j);
        if(!deckLess((3 - selfWins) * 2)) return 'gamble';
        const start = rand(5);
        // the original reads scores[i] for i up to start+4 (past the array); out-of-range slots are treated as empty
        for(let i=start; i<start+5; i++) if(i < 5 && scores[i].dies !== 0) return handCard(i%5);
        return 'none';
      }
      case 1: {
        const j = minOpp('dies');
        const L = lastWith('dies');
        if(L.n === 1) return handCard(L.j);
        if(hasTop){ const r = pileIn('dies'); if(r) return r; }
        break;
      }
      default: break;
    }
  }
  const r = rand(6) - 2;                   // the fallback: -2 gamble, -1 none, 0..3 a hand slot
  if(r === -2) return 'gamble';
  if(r === -1) return 'none';
  return handCard(r);
}

// ---- forecasts -------------------------------------------------------------------------------------------------
// The CPU's style numbers are hidden, so every forecast is a MIXTURE over the three styles, weighted by what we have
// learned about this opponent (see "learning" below). settings: { attackWeights:[w0,w1,w2], supportWeights:[...] },
// or a fixed { attackStyle, supportStyle }; nothing given = uniform.
const CPU_UNIFORM = [1/3, 1/3, 1/3];
function cpuStyleWeights(fixed, weights){
  if(fixed != null) return [0,1,2].map(i=> i===fixed ? 1 : 0);
  return weights || CPU_UNIFORM;
}
function cpuAttackDistFor(sims, selfIsTurn, style){
  const d = enumerateChoices(rand=> cpuChooseAttackWith(sims, selfIsTurn, style, rand));
  return [d.get(0)||0, d.get(1)||0, d.get(2)||0];
}
function cpuAttackForecast(sit, settings){
  settings = settings || {};
  const sims = cpuSimulate(Object.assign({}, sit, {selfChoice:3, oppChoice:3, selfPlayed:null, oppPlayed:null}));
  if(!sims) return null;
  const w = cpuStyleWeights(settings.attackStyle, settings.attackWeights), out = [0,0,0];
  [0,1,2].forEach(st=>{ if(!(w[st] > 0)) return; cpuAttackDistFor(sims, !!sit.selfIsTurn, st).forEach((p,i)=>{ out[i] += w[st]*p; }); });
  return {o:out[0], t:out[1], x:out[2], sims};
}
// Distribution over what the CPU plays as support, given its (real) attack choice. sit.selfChoice must be 0/1/2.
// Returns [{key:'card:2'|'none'|'gamble', card:<card|null>, p}] sorted by probability.
function cpuSupportDistFor(sit, sims, style){
  return enumerateChoices(rand=> cpuChooseSupportWith(sit, sims, style, rand));
}
function cpuSupportForecast(sit, settings){
  settings = settings || {};
  const sims = cpuSimulate(sit);
  if(!sims) return [];
  const w = cpuStyleWeights(settings.supportStyle, settings.supportWeights), mix = new Map();
  [0,1,2].forEach(st=>{ if(!(w[st] > 0)) return; cpuSupportDistFor(sit, sims, st).forEach((p,key)=> mix.set(key, (mix.get(key)||0) + w[st]*p)); });
  return [...mix.entries()].map(([key,p])=>({key, p, card: key.startsWith('card:') ? ((sit.selfHand||[])[+key.slice(5)]||null) : null}))
                           .sort((a,b)=>b.p-a.p);
}

// ---- learning the opponent's hidden style numbers ------------------------------------------------------------------
// Each CPU opponent deck has fixed attack / support "style" numbers (0-2) that we cannot see. After every bout we know
// what the CPU really did, and the model can say exactly how likely that was under each style -- so a Bayesian update
// sharpens the belief bout by bout, with no setup. Likelihoods are floored so one odd observation (a data typo, a hand
// we mis-tracked) can never rule a style out for good.
const CPU_LIK_FLOOR = 0.03;
const cpuInformative = lik=> Math.max(...lik) - Math.min(...lik) > 1e-9;
const cpuNormalize = a=>{ const t = a.reduce((x,y)=>x+y, 0); return t > 0 ? a.map(x=>x/t) : CPU_UNIFORM.slice(); };
function cpuBayes(prior, lik){ return cpuNormalize(prior.map((p,i)=> p * Math.max(lik[i], CPU_LIK_FLOOR))); }
function cpuNewBelief(){ return {attack:CPU_UNIFORM.slice(), support:CPU_UNIFORM.slice(), place:CPU_UNIFORM.slice(), nAttack:0, nSupport:0, nPlace:0}; }
function cpuUpgradeBelief(b){ if(!b.place){ b.place = CPU_UNIFORM.slice(); b.nPlace = 0; } return b; }
const CPU_BELIEFS = {};      // opponent name (lower case) -> belief, persisted

function cpuBeliefKey(){ const n = (typeof B!=='undefined' && B.oppName || '').trim().toLowerCase(); return n || null; }
function cpuBeliefFor(key){
  if(key){ return cpuUpgradeBelief(CPU_BELIEFS[key] || (CPU_BELIEFS[key] = cpuNewBelief())); }
  return cpuUpgradeBelief(B.cpuMatchBelief || (B.cpuMatchBelief = cpuNewBelief()));      // no name given: learn for this match only
}
function cpuSettingsNow(){
  const b = cpuBeliefFor(cpuBeliefKey());
  return { attackStyle:CPU_SETTINGS.attackStyle, supportStyle:CPU_SETTINGS.supportStyle, placeStyle:CPU_SETTINGS.placeStyle,
           attackWeights:b.attack, supportWeights:b.support, placeWeights:b.place };
}
// likelihood of the observed choice under each style, from the situation the CPU actually faced
function cpuAttackLikelihoods(sit, actualIdx){
  const sims = cpuSimulate(Object.assign({}, sit, {selfChoice:3, oppChoice:3, selfPlayed:null, oppPlayed:null}));
  if(!sims) return null;
  return [0,1,2].map(st=> cpuAttackDistFor(sims, !!sit.selfIsTurn, st)[actualIdx]);
}
function cpuSupportLikelihoods(sit, observedKey){
  const sims = cpuSimulate(sit);
  if(!sims) return null;
  return [0,1,2].map(st=> cpuSupportDistFor(sit, sims, st).get(observedKey) || 0);
}

// ---- glue to the live battle state ------------------------------------------------------------------------------
// attackStyle / supportStyle null = learn them automatically (recommended); a number forces that style
const CPU_SETTINGS = { enabled:true, attackStyle:null, supportStyle:null, placeStyle:null };
const CPU_ATK_IDX = {o:0, t:1, x:2};
// The situation seen from the CPU's side. myPlayed = the support card I have committed (null if none yet).
function cpuSituationFromBattle(extra){
  extra = extra || {};
  const four = h=> (h||[]).slice(0,4);
  // The CPU decided with its FULL hand: once it has played a support card the app removes that card from the tracked hand,
  // so prefer the snapshot taken just before (B.oppHandAtSupport).
  return Object.assign({
    selfActive:B.oppActive, oppActive:B.myActive, selfHp:B.oppHp, oppHp:B.myHp,
    selfHand:four(B.oppHandAtSupport || B.oppHand), oppHand:four(B.myHand),
    selfPlayed:null, oppPlayed:null,
    selfIsTurn: B.turnPlayer!=='me',
    selfChoice:3, oppChoice:3,
    selfWins:B.oppScore||0, oppWins:B.myScore||0, selfDpCount:B.oppDpCount||0, oppDpCount:B.myDpCount||0,
    selfDeckCount:null, oppTopCard:null
  }, extra);
}
function cpuModelUsable(){ return !!(CPU_SETTINGS.enabled && B.myActive && B.oppActive); }

// The ranking code weighs the opponent's three attacks with OPP_ATTACK_WEIGHTS. With the CPU model on, those
// weights are the forecast and the key becomes the expected score (see OPP_MODEL in scoring.js).
function applyCpuWeights(w){
  if(w){ OPP_ATTACK_WEIGHTS.o = w.o; OPP_ATTACK_WEIGHTS.t = w.t; OPP_ATTACK_WEIGHTS.x = w.x; OPP_MODEL.mode = 'cpu'; }
  else { OPP_ATTACK_WEIGHTS.o = OPP_ATTACK_WEIGHTS.t = OPP_ATTACK_WEIGHTS.x = 1; OPP_MODEL.mode = 'worst'; }
}
const fmtPct = p=> Math.round(p*100) + '%';

// P(CPU attack) from the battle state; null when the model can't run.
function cpuForecastNow(){
  if(!cpuModelUsable()) return null;
  const f = cpuAttackForecast(cpuSituationFromBattle(), cpuSettingsNow());
  return f ? {o:f.o, t:f.t, x:f.x} : null;
}

// After the CPU's support card has been seen: P(CPU attack | it played `card`), given that I locked `myAtk`.
// `card` null = it played nothing. Returns {o,t,x} (sums to 1) or null.
function cpuAttackPosterior(card, myAtk, myPlayed){
  if(!cpuModelUsable()) return null;
  const prior = cpuForecastNow(); if(!prior) return null;
  const post = {o:0, t:0, x:0};
  ['o','t','x'].forEach(b=>{
    if(!prior[b]) return;
    const sit = cpuSituationFromBattle({selfChoice:CPU_ATK_IDX[b], oppChoice:CPU_ATK_IDX[myAtk], oppPlayed:myPlayed||null,
                                        oppHand:(B.myHand||[]).filter(c=>c!==myPlayed).slice(0,4)});
    const dist = cpuSupportForecast(sit, cpuSettingsNow());
    let like = 0;
    dist.forEach(d=>{ if(card ? (d.card && (d.card===card || d.card.id===card.id)) : d.key==='none') like += d.p; });
    post[b] = prior[b] * like;
  });
  const tot = post.o + post.t + post.x;
  if(tot <= 0) return prior;                      // the CPU did something the model says it never would: keep the prior
  return {o:post.o/tot, t:post.t/tot, x:post.x/tot};
}

// Rank MY support options when I must commit first (the CPU then answers). For every option and every CPU attack
// the CPU's support reply is the model's distribution instead of "the worst card it owns".
// Returns rows like rankSupportOptionsOpenInfo, plus the chance of a KO either way.
function rankSupportOptionsCpu(myCard, oppCard, myHp, oppHp, myAtk, myHand, iAmTurnPlayer, atkProb){
  const st = koStakes();
  const cands = [{id:'', name:'\u2014 none \u2014', card:null, tags:[]}].concat(
    myHand.map(c=>({id:String(c._uid||c.id), name:c.name + (c.type==='option'?' (option)':''), card:c, tags:parseEffectTags(effectText(c), c)})));
  return cands.map(cand=>{
    let sum = 0, tot = 0, koOpp = 0, koMe = 0, worst = Infinity, worstCell = null;
    ['o','t','x'].forEach(b=>{
      const pb = atkProb[b]; if(!(pb > 0)) return;
      const sit = cpuSituationFromBattle({selfChoice:CPU_ATK_IDX[b], oppChoice:CPU_ATK_IDX[myAtk], oppPlayed:cand.card,
                                          oppHand:myHand.filter(c=>c!==cand.card).slice(0,4)});
      const replies = cpuSupportForecast(sit, cpuSettingsNow());
      replies.forEach(r=>{
        const cell = computeCell(myCard, oppCard, myHp, oppHp, myAtk, b, cand.tags, r.card ? cpuTags(r.card) : [], 0, iAmTurnPlayer);
        const w = pb * r.p, sc = cellScore(cell, st);
        sum += sc*w; tot += w; if(cell.koOpp) koOpp += w; if(cell.koMe) koMe += w;
        if(sc < worst){ worst = sc; worstCell = cell; }
      });
    });
    const mean = tot ? sum/tot : 0;
    return { id:cand.id, name:cand.name, partial:!!(cand.tags.unmodelled||[]).length, worst, mean, key:mean + worst*1e-6,
             swing: tot ? Math.round(mean) : 0, koMe: koMe/tot > 0.5, koOpp: koOpp/tot > 0.5, pKoOpp: tot ? koOpp/tot : 0, pKoMe: tot ? koMe/tot : 0, cpu:true };
  }).sort((x,y)=>y.key-x.key);
}

// ---- observing a finished bout ----------------------------------------------------------------------------------------
// Call once per bout, BEFORE the hands / HP are updated. o = { oppAtk:'o'|'t'|'x', myAtk, mySupport: card | null | 'random',
// oppSupport: B.oppSupportRevealed (card | null = none | {type:'unknown'} = it drew a random card) }.
// Returns a small report (also what the log gets), or null when the model could not run.
function cpuObserveBout(o){
  if(!cpuModelUsable() || !o || !CPU_ATK_IDX.hasOwnProperty(o.oppAtk)) return null;
  const belief = cpuBeliefFor(cpuBeliefKey()), report = {key:cpuBeliefKey(), before:{attack:belief.attack.slice(), support:belief.support.slice()}};
  const four = h=> (h||[]).slice(0,4);
  const cpuHand = four(B.oppHandAtSupport || B.oppHand);             // the hand it chose from (the played card is back in it)
  const base = {selfHand:cpuHand};
  // attack decision
  const actualIdx = CPU_ATK_IDX[o.oppAtk];
  const la = cpuAttackLikelihoods(cpuSituationFromBattle(base), actualIdx);
  if(la){ belief.attack = cpuBayes(belief.attack, la); if(cpuInformative(la)) belief.nAttack++; report.attackLik = la; }
  // support decision (needs to know which hand slot the card came from, and what the CPU saw of my play)
  if(o.mySupport !== 'random' && CPU_ATK_IDX.hasOwnProperty(o.myAtk)){
    let key = null;
    const seen = o.oppSupport;
    if(!seen) key = 'none';
    else if(seen.type === 'unknown') key = 'gamble';
    else { const i = cpuHand.findIndex(c=> c && (c===seen || (c._uid!=null && c._uid===seen._uid) || (c._uid==null && c.id===seen.id))); if(i >= 0) key = 'card:'+i; }
    if(key){
      const iCommittedFirst = B.turnPlayer !== 'me';                  // the non-turn player commits support first
      const myPlayed = iCommittedFirst ? (o.mySupport || null) : null;
      const sit = cpuSituationFromBattle(Object.assign({}, base, {selfChoice:actualIdx, oppChoice:CPU_ATK_IDX[o.myAtk], oppPlayed:myPlayed,
        oppHand:(B.myHand||[]).filter(c=>c!==myPlayed).slice(0,4)}));
      const ls = cpuSupportLikelihoods(sit, key);
      if(ls){ belief.support = cpuBayes(belief.support, ls); if(cpuInformative(ls)) belief.nSupport++; report.supportLik = ls; report.supportKey = key; }
    }
  }
  report.after = {attack:belief.attack.slice(), support:belief.support.slice()};
  if(cpuBeliefKey()) saveCpuBeliefs();
  return report;
}
// What has been learned, in words (null until there is something to say)
function cpuBeliefText(){
  const b = cpuBeliefFor(cpuBeliefKey()), parts = [];
  const best = (w, n, label)=>{
    if(!n) return;
    const i = w.indexOf(Math.max(...w)), pct = Math.round(w[i]*100);
    parts.push(pct >= 60 ? `${label} style ${i} (${pct}% sure)` : `${label} style still unclear`);
  };
  // attack styles 0 and 1 behave identically, so only "2 or not" is ever learnable
  if(b.nAttack){ const p2 = b.attack[2]; parts.push(p2 >= 0.6 ? `attack style 2 (${Math.round(p2*100)}% sure)` : (1-p2 >= 0.8 ? `attack style 0/1 (${Math.round((1-p2)*100)}% sure)` : 'attack style still unclear')); }
  best(b.support, b.nSupport, 'support');
  if(b.nPlace){ const p2 = b.place[2]; parts.push(p2 >= 0.6 ? `entry/DP style 2 (${Math.round(p2*100)}% sure)` : (1-p2 >= 0.8 ? `entry/DP style 0/1 (${Math.round((1-p2)*100)}% sure)` : 'entry style still unclear')); }
  return parts.length ? `Learned so far (${Math.max(b.nAttack, b.nSupport, b.nPlace)} observation${Math.max(b.nAttack, b.nSupport, b.nPlace)===1?'':'s'}): ${parts.join(', ')}.` : null;
}

// ---- which Digimon the CPU enters with (KAW_chooseDigimonToPlace, kaw_cpu_placement.c) ------------------------------
// A filter chain over its OWN hand -- it does not look at yours:
//  1. a Partner card in hand is entered at once (first one by hand slot);
//  2. otherwise the LOWEST level present (Rookie before Champion before Ultimate -- entering a Champion/Ultimate costs
//     half / quarter stats, so it only happens with no Rookie);
//  3. among those, style 0/1 narrow by: [Rookie] most same-specialty Armor-level cards in hand (a JP leftover that
//     is almost always 0), most cards of that specialty left in its online deck, then cards WITHOUT a support effect;
//     [Champion/Ultimate] fewest cards of that specialty left in its deck, then no support effect, then the highest
//     DP cost; any tie is random. Style 2 picks at random.
// We cannot see its online deck, so "how many of this specialty are left" is modelled as an unknown: each specialty in
// the candidate set is equally likely to win that comparison. (The game also leaves its support-effect counter
// uninitialised; it is treated as 0.)
const CPU_PARTNER_IDS = new Set(PARTNER_CARD_IDS);
function cpuPlacementWith(hand4, style, rand){
  if(style == null) style = rand(3);
  const slots = [0,1,2,3].map(i=> hand4[i] || null);
  const isDigi = c=> !!c && c.type==='digimon';
  const hasSupport = c=> { const t = effectText(c); return !!t && !/^none$/i.test(String(t).trim()); };
  for(let level=0; level<4; level++){
    if(!slots.some(c=> isDigi(c) && LVL_CODE[c.lvl]===level)) continue;
    let cands = [];
    for(let i=0;i<4;i++){
      const c = slots[i]; if(!isDigi(c)) continue;
      if(CPU_PARTNER_IDS.has(c.id)) return i;
      if(LVL_CODE[c.lvl] !== level) continue;
      cands.push({slot:i, sp:c.sp, dpCost:c.dp||0, supports:hasSupport(c)?1:0,
                  levelCount: slots.filter(o=> isDigi(o) && o.sp===c.sp && LVL_CODE[o.lvl]===1).length});
    }
    if(cands.length === 0) return -1;
    if(cands.length === 1) return cands[0].slot;
    const keep = f=> { cands = cands.filter(f); };
    const byDeck = ()=>{                                   // unknown deck counts: a random specialty group wins the comparison
      const groups = [...new Set(cands.map(c=>c.sp))];
      if(groups.length > 1){ const g = groups[rand(groups.length)]; keep(c=> c.sp===g); }
    };
    const noSupport = ()=>{ if(cands.some(c=>c.supports===0)) keep(c=> c.supports===0); };
    if(level === 1) continue;                              // Armor level: the game has no rule for it here
    if(style === 2) return cands[rand(cands.length)].slot;
    if(style !== 0 && style !== 1) return -1;
    if(level === 0){
      const best = Math.max(...cands.map(c=>c.levelCount)); keep(c=> c.levelCount >= best);
      if(cands.length === 1) return cands[0].slot;
      byDeck(); if(cands.length === 1) return cands[0].slot;
      noSupport(); if(cands.length === 1) return cands[0].slot;
      return cands[rand(cands.length)].slot;
    }
    byDeck(); if(cands.length === 1) return cands[0].slot;
    noSupport(); if(cands.length === 1) return cands[0].slot;
    const best = Math.max(...cands.map(c=>c.dpCost)); keep(c=> c.dpCost >= best);
    if(cands.length === 1) return cands[0].slot;
    return cands[rand(cands.length)].slot;
  }
  return -1;
}
function cpuPlacementDistFor(hand4, style){
  const d = enumerateChoices(rand=> cpuPlacementWith(hand4, style, rand));
  return [0,1,2,3].map(i=> d.get(i)||0);
}
// [{slot, card, p}] sorted by probability, mixing over the learned place style
function cpuPlacementForecast(hand, settings){
  settings = settings || {};
  const hand4 = (hand||[]).slice(0,4), w = cpuStyleWeights(settings.placeStyle, settings.placeWeights), out = [0,0,0,0];
  [0,1,2].forEach(st=>{ if(!(w[st] > 0)) return; cpuPlacementDistFor(hand4, st).forEach((p,i)=>{ out[i] += w[st]*p; }); });
  return out.map((p,slot)=>({slot, card:hand4[slot]||null, p})).filter(x=>x.card && x.p > 1e-9).sort((a,b)=>b.p-a.p);
}
// What the CPU will enter with, from the tracked hand (null when the model is off or nothing is known)
function cpuPlacementForecastNow(){
  if(!CPU_SETTINGS.enabled || !(B.oppHand||[]).some(c=>c && c.type==='digimon')) return null;
  const f = cpuPlacementForecast(B.oppHand, cpuSettingsNow());
  return f.length ? f : null;
}
// Learn from the CPU's real entry. Call BEFORE the card leaves the tracked hand.
function cpuObservePlacement(rawCard){
  if(!CPU_SETTINGS.enabled || !rawCard) return null;
  const hand4 = (B.oppHand||[]).slice(0,4);
  const slot = hand4.findIndex(c=> c && (c===rawCard || (c._uid!=null && c._uid===rawCard._uid) || (c._uid==null && c.id===rawCard.id)));
  if(slot < 0) return null;
  const belief = cpuBeliefFor(cpuBeliefKey());
  const lik = [0,1,2].map(st=> cpuPlacementDistFor(hand4, st)[slot]);
  belief.place = cpuBayes(belief.place, lik); if(cpuInformative(lik)) belief.nPlace++;
  if(cpuBeliefKey()) saveCpuBeliefs();
  return {slot, lik, after:belief.place.slice()};
}

// P(the CPU plays each card of its tracked hand / nothing / a random draw), averaged over its attack forecast.
// Shown as a badge on the cards when you are asked "what did the opponent play?".
function cpuSupportOdds(myAtk, myPlayed){
  if(!cpuModelUsable()) return null;
  const prior = cpuForecastNow(); if(!prior) return null;
  const out = {byUid:new Map(), none:0, gamble:0};
  ['o','t','x'].forEach(b=>{
    if(!prior[b]) return;
    const sit = cpuSituationFromBattle({selfChoice:CPU_ATK_IDX[b], oppChoice:CPU_ATK_IDX[myAtk], oppPlayed:myPlayed||null,
                                        oppHand:(B.myHand||[]).filter(c=>c!==myPlayed).slice(0,4)});
    cpuSupportForecast(sit, cpuSettingsNow()).forEach(d=>{
      const w = prior[b]*d.p;
      if(d.key==='none') out.none += w; else if(d.key==='gamble') out.gamble += w;
      else { const k = d.card._uid||d.card.id; out.byUid.set(k, (out.byUid.get(k)||0) + w); }
    });
  });
  return out;
}
