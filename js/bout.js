// bout.js -- BOUT ENGINE: resolves one O/T/X exchange.
// (Classic script: shares one global scope with the other js/*.js files; see index.html for load order.)
//
// This is a port of the game's own battle resolution, taken from the decompilation
// (dcb_decomp: src/kawseg/cpu/kaw_battle_sim.c -- KAW_resolveBattle, KAW_runSupportEffect,
// KAW_applySupportAction, KAW_applyCrossEffect, KAW_calcSupportValue).  What the game does:
//
//  1. Both players' attack numbers start as the Digimon's printed O / T / X.
//  2. Effects run in SPEED order, fast to slow (speed 3, then 2, then 1).  Within one speed:
//     option-card support (turn player first), Digimon-card support (turn player first),
//     then X-button "cross" effects (turn player first).
//       - A support card's conditions are all checked when ITS effect runs, against the state
//         at that moment (earlier effects may already have changed HP / specialty / attacks).
//       - Cross effects (xt) only fire if the owner's CURRENT attack choice is X.
//       - Cross-effect speeds are fixed by the game: Jamming 3; 1st Attack and Eat-up HP 2;
//         everything else (O/T/X to 0, counters, Crash, "foe x3") 1 -- so those always
//         see the final, fully boosted numbers.
//       - Support-card speed is the arrow on the card (blue 3 .. red 1).  It is not in
//         cards.json yet, so a card's optional `speed` field is used and 2 is assumed.
//  3. Order: the turn player strikes first unless the other player has 1st Attack (both
//     having it cancels).  "Counterattack (Attack Second)" -- ONE effect, also printed as
//     "attack second" -- moves its owner to second place, zeroes the first attacker's damage
//     and hits the first attacker with their OWN damage figure.  Both players having it zeroes
//     all damage.  A counter does not need the matching button unless the card says so.
//  4. First attacker strikes; a KO ends the bout.  Crash: the attacker's damage becomes its
//     current HP (NOT boosted) and its HP becomes 10 (against a counter the HP is reflected
//     instead).  Eat-up HP heals the damage dealt, capped by the HP the victim had left.
//  5. Numbers are capped at 9990; subtraction floors at 0; halving rounds down to a multiple
//     of 10 with a minimum of 10.
//
// Returns damage as executed, KO flags and the HP each side ends the bout on.

const STAT_CAP = 9990;
const ATK_KEYS = ['o','t','x'];
const ATK_IDX = {o:0, t:1, x:2};
const DEFAULT_SUPPORT_SPEED = 2;           // used when a card has no (valid) `speed`: 1 slow (red) .. 3 fast (blue)
const validSpeed = v => (v===1 || v===2 || v===3) ? v : null;
// Decomp: "Opponent's attack changes" (Disrupt Ray) also rewrites the attack choice the foe's
// cross effect keys on.  The solver was built on a play observation that it does NOT.
// Kept as observed; flip to true to follow the decompiled code instead.
const REDIRECT_UPDATES_CHOICE = false;

const capAdd = (a,b)=>Math.min(STAT_CAP, a+b);
const capSub = (a,b)=>Math.max(0, a-b);
const capMul = (a,b)=>Math.min(STAT_CAP, a*b);
// KAW_calcSupportValue op 3: a/b, minimum 10, truncated to a multiple of 10; 0 stays 0.
function gameDiv(a,b){ if(!a || !b) return 0; let r = Math.floor(a/b); if(r<10) r = 10; return Math.floor(r/10)*10; }
function scaleValue(v, mult){ return mult<1 ? gameDiv(v, Math.round(1/mult)) : capMul(v, mult); }

// The X-button ability of a card, with its speed. The game fixes the speed per ability (table above);
// a card's `xspeed` in cards.json overrides it if the game ever shows otherwise.
function crossEffectOf(card){
  const xt = (card.xt||'').trim(), over = validSpeed(card.xspeed);
  const mk = (o, dflt)=> Object.assign(o, {speed: over || dflt});
  if(isFirstStrikeXTag(xt)) return mk({kind:'first'}, 2);
  const neg = parseNegateTag(xt);    if(neg) return mk({kind:'negate',  slot:ATK_IDX[neg.toLowerCase()]}, 1);
  const ctr = parseCounterTag(xt);   if(ctr) return mk({kind:'counter', slot:ATK_IDX[ctr.toLowerCase()]}, 1);
  if(isCrashXTag(xt))                return mk({kind:'crash'}, 1);
  if(isEatUpHpXTag(xt))              return mk({kind:'eat'}, 2);
  if(xtGrantsJamming(xt))            return mk({kind:'jam'}, 3);
  const fm = parseFoeMultiplier(xt); if(fm) return mk({kind:'foeMult', spec:fm.spec, mult:fm.mult}, 1);
  return null;
}

function boutValueForMe(r){ return (r.koOpp?1e6:0) - (r.koMe?1e6:0) + (r.myDmg - r.oppDmg); }

// opts (optional): { choice:[mine, theirs], quiet:true }  -- used by the CPU model (cpu.js).
//   choice: the attack CHOICE each side has really made (0/1/2, or 3 = not chosen yet), which is what
//           X-button abilities key on; `a`/`b` then only say which damage number is used. Default: same as a/b.
//   quiet:  the game's "simulation" mode: forcing / redirecting an attack changes the number used but not the choice
//           and discards do not happen.
//   counts: { hand:[mine, theirs], dp:[mine, theirs] } -- cards in hand / DP slot as the effects see them. Default: read
//           from the live battle state B, minus the support card being played (it has already left the hand).
function computeCell(myCard, oppCard, myHp, oppHp, a, b, mySupportTags, oppSupportTags, hiddenBuffer, iAmTurnPlayer, opts){
  if(iAmTurnPlayer===undefined || iAmTurnPlayer===null){
    // Turn player unknown: assume the seating that is worse for me.
    const r1 = computeCell(myCard, oppCard, myHp, oppHp, a, b, mySupportTags, oppSupportTags, hiddenBuffer, true, opts);
    const r2 = computeCell(myCard, oppCard, myHp, oppHp, a, b, mySupportTags, oppSupportTags, hiddenBuffer, false, opts);
    return boutValueForMe(r1) <= boutValueForMe(r2) ? r1 : r2;
  }
  hiddenBuffer = hiddenBuffer || 0; opts = opts || {};
  const quiet = !!opts.quiet;
  const inList = (list, card)=> !!card && (list||[]).some(c=> c===card || (c._uid!=null && c._uid===card._uid));
  const defCount = (list, tags)=> Math.max(0, (list||[]).length - (inList(list, tags.card) ? 1 : 0));
  const cnt = opts.counts || (typeof B !== 'undefined' ? {
    hand:[defCount(B.myHand, mySupportTags||[]), defCount(B.oppHand, oppSupportTags||[])],
    dp:[B.myDpCount||0, B.oppDpCount||0] } : {hand:[0,0], dp:[0,0]});
  const counts = { hand:cnt.hand.slice(), dp:cnt.dp.slice() };
  const countOf = (source, s)=> counts[source==='hand' ? 'hand' : 'dp'][s];
  const cards = [myCard, oppCard];                       // side 0 = me, side 1 = opponent
  const tagLists = [mySupportTags||[], oppSupportTags||[]];
  const S = {
    hp:  [myHp, oppHp],
    dmg: [[myCard.o, myCard.t, myCard.x], [oppCard.o, oppCard.t, oppCard.x]],
    used: [ATK_IDX[a], ATK_IDX[b]],
    choice: opts.choice ? opts.choice.map(c=> typeof c==='string' ? ATK_IDX[c] : c) : [ATK_IDX[a], ATK_IDX[b]],
    spec: [myCard.sp, oppCard.sp],
    voided: [0,0],                                       // bit0: Digimon-card support voided, bit1: option support voided
    first: [false,false], counter: [false,false], crash: [false,false], eat: [false,false],
    noBuf: [false,false]                                 // attack was explicitly zeroed: the hidden-support padding must not apply
  };
  const tagsUsed = [[],[]], heal = [0,0], halved = [false,false], hpNotes = [];
  const who = s=> s===0 ? 'your' : "opponent's";
  const withSpec = s=> S.spec[s]===cards[s].sp ? cards[s] : Object.assign({}, cards[s], {sp:S.spec[s]});
  const condCtx = s=> ({own:withSpec(s), foe:withSpec(1-s), ownHp:S.hp[s], foeHp:S.hp[1-s],
                        ownAtk:ATK_KEYS[S.used[s]], foeAtk:ATK_KEYS[S.used[1-s]],
                        ownHandCount:counts.hand[s], foeHandCount:counts.hand[1-s], ownDpCount:counts.dp[s], foeDpCount:counts.dp[1-s]});
  const slotsOf = atk=> atk ? [ATK_IDX[atk]] : [0,1,2];
  const setHp = (s, v)=>{ S.hp[s] = Math.max(0, Math.min(STAT_CAP, v)); };

  function applyTag(s, t){
    const o = 1-s, slots = slotsOf(t.attack);
    switch(t.type){
      // --- specialty
      case 'setOwnSpec':  S.spec[s] = t.spec; break;
      case 'setOppSpec':  S.spec[o] = t.spec; break;
      case 'setBothSpec': S.spec[0] = S.spec[1] = t.spec; break;
      case 'swapSpec':    { const x = S.spec[0]; S.spec[0] = S.spec[1]; S.spec[1] = x; break; }
      case 'copyOwnSpecToOpp': S.spec[o] = S.spec[s]; break;
      // --- HP
      case 'swapHp':      { const x = S.hp[0]; S.hp[0] = S.hp[1]; S.hp[1] = x; hpNotes.push('HP was swapped'); break; }
      case 'setSelfHp':   setHp(s, t.amount); hpNotes.push(`${who(s)} HP became ${S.hp[s]}`); break;
      case 'setOppHp':    setHp(o, t.amount); hpNotes.push(`${who(o)} HP became ${S.hp[o]}`); break;
      case 'copyOppHpToSelf': setHp(s, S.hp[o]); hpNotes.push(`${who(s)} HP became ${S.hp[s]}`); break;
      case 'copySelfHpToOpp': setHp(o, S.hp[s]); hpNotes.push(`${who(o)} HP became ${S.hp[o]}`); break;
      case 'halveSelfHp': setHp(s, gameDiv(S.hp[s], 2)); halved[s] = true; hpNotes.push(`${who(s)} HP was halved`); break;
      case 'halveOppHp':  setHp(o, gameDiv(S.hp[o], 2)); halved[o] = true; hpNotes.push(`${who(o)} HP was halved`); break;
      case 'doubleOppHp': setHp(o, capMul(S.hp[o], 2)); hpNotes.push(`${who(o)} HP was doubled`); break;
      case 'healSelf': { const before = S.hp[s]; setHp(s, capAdd(S.hp[s], t.amount)); heal[s] += S.hp[s]-before; hpNotes.push(`${s===0?'you':'opponent'} recovered ${t.amount} HP`); break; }
      case 'healOpp':  { const before = S.hp[o]; setHp(o, capAdd(S.hp[o], t.amount)); heal[o] += S.hp[o]-before; hpNotes.push(`${o===0?'you':'opponent'} recovered ${t.amount} HP`); break; }
      // --- own attack numbers
      case 'boostOwnAttack':         slots.forEach(k=>{ S.dmg[s][k] = t.amount>=0 ? capAdd(S.dmg[s][k], t.amount) : capSub(S.dmg[s][k], -t.amount); }); break;
      case 'boostOwnAttackSpecific': S.dmg[s][ATK_IDX[t.attack]] = t.amount>=0 ? capAdd(S.dmg[s][ATK_IDX[t.attack]], t.amount) : capSub(S.dmg[s][ATK_IDX[t.attack]], -t.amount); break;
      case 'doubleOwnAttack':        slots.forEach(k=>{ S.dmg[s][k] = capMul(S.dmg[s][k], 2); }); break;
      case 'multiplyOwnAttack':      slots.forEach(k=>{ S.dmg[s][k] = scaleValue(S.dmg[s][k], t.mult); }); break;
      case 'setOwnAttack':           [0,1,2].forEach(k=>{ S.dmg[s][k] = t.value; }); break;
      case 'zeroOwnAttack':          slots.forEach(k=>{ S.dmg[s][k] = 0; }); S.noBuf[s] = true; break;
      // --- scaling with hand size / DP slot / HP (operands evaluated now); discards only really happen outside the simulation
      case 'boostOwnAttackPerCount': { const n = countOf(t.source, s) * t.per; [0,1,2].forEach(k=>{ S.dmg[s][k] = capAdd(S.dmg[s][k], n); }); break; }
      case 'boostOwnHpPerCount':     { const before = S.hp[s]; setHp(s, capAdd(S.hp[s], countOf(t.source, s) * t.per)); heal[s] += S.hp[s]-before; hpNotes.push(`${who(s)} HP +${S.hp[s]-before}`); break; }
      case 'boostOwnAttackByHp':     [0,1,2].forEach(k=>{ S.dmg[s][k] = capAdd(S.dmg[s][k], S.hp[s]); }); break;
      case 'copyOppAttackToSelf':    [0,1,2].forEach(k=>{ S.dmg[s][k] = S.dmg[o][k]; }); break;
      case 'copyOppSpecToSelf':      S.spec[s] = S.spec[o]; break;
      case 'multiplyOwnAttackByCount': { const n = countOf(t.source, s); [0,1,2].forEach(k=>{ S.dmg[s][k] = capMul(S.dmg[s][k], n); }); if(t.discard && !quiet) counts[t.source==='hand'?'hand':'dp'][s] = 0; break; }
      case 'healSelfPerCount':       { const n = countOf(t.source, s), before = S.hp[s]; setHp(s, capAdd(S.hp[s], n * t.per)); heal[s] += S.hp[s]-before; hpNotes.push(`you recovered ${S.hp[s]-before} HP`.replace('you', s===0?'you':'opponent')); if(t.discard && !quiet) counts[t.source==='hand'?'hand':'dp'][s] = 0; break; }
      case 'ownAttackEqualsHp':      // evaluated NOW, from the HP at this point of the effect order (not at strike time)
        slots.forEach(k=>{ S.dmg[s][k] = S.hp[s]; });
        if(t.thenHalve){ setHp(s, gameDiv(S.hp[s], 2)); halved[s] = true; }
        break;
      // --- the other player's attack numbers
      case 'zeroOppAttack':  slots.forEach(k=>{ S.dmg[o][k] = 0; }); S.noBuf[o] = true; break;
      case 'setOppAttack':   slots.forEach(k=>{ S.dmg[o][k] = t.value; }); break;
      case 'capOppAttack':   slots.forEach(k=>{ S.dmg[o][k] = Math.min(S.dmg[o][k], t.value); }); break;
      case 'lowerOppAttack': slots.forEach(k=>{ S.dmg[o][k] = capSub(S.dmg[o][k], t.amount); }); break;
      case 'scaleOppAttack': [0,1,2].forEach(k=>{ S.dmg[o][k] = scaleValue(S.dmg[o][k], t.mult); }); break;
      // --- both
      case 'boostBothAttack': [0,1].forEach(p=>[0,1,2].forEach(k=>{ S.dmg[p][k] = t.amount>=0 ? capAdd(S.dmg[p][k], t.amount) : capSub(S.dmg[p][k], -t.amount); })); break;
      case 'zeroBothAttack':  [0,1].forEach(p=>{ S.dmg[p] = [0,0,0]; S.noBuf[p] = true; }); break;
      // --- which attack is used
      case 'forceOppAttack':  S.used[o] = ATK_IDX[t.attack]; if(!quiet) S.choice[o] = S.used[o]; break;
      case 'lockOwnAttack':   S.used[s] = ATK_IDX[t.attack]; if(!quiet) S.choice[s] = S.used[s]; break;
      case 'forceBothAttack': S.used[0] = S.used[1] = ATK_IDX[t.attack]; if(!quiet) S.choice[0] = S.choice[1] = S.used[0]; break;
      case 'redirectOtherAttackValue': { S.used[o] = ATK_IDX[t.map[ATK_KEYS[S.used[o]]]]; if(REDIRECT_UPDATES_CHOICE && !quiet) S.choice[o] = S.used[o]; break; }
      // --- order / flags
      case 'firstStrike':   S.first[s] = true; break;
      case 'counterAttack': S.counter[s] = true; S.counter[o] = false; break;   // setting yours clears theirs (decomp case 52)
      case 'eatUpHp':       S.eat[s] = true; break;
      case 'voidOppSupport': S.voided[o] |= (t.options ? 3 : 1); break;
    }
  }

  function runSupport(s, tags, isOption){
    if(S.voided[s] & (isOption ? 2 : 1)) return;           // voided by a faster effect
    const ctx = condCtx(s);                                // conditions are read when the effect runs
    tags.filter(t=> tagActive(t, ctx) && (!t.onFoeAttack || ctx.foeAtk===t.onFoeAttack))
        .forEach(t=>{ applyTag(s, t); tagsUsed[s].push(t.type); });
  }
  function runCross(s){
    const ce = crossEffectOf(cards[s]); if(!ce || S.choice[s] !== 2) return;
    const o = 1-s;
    switch(ce.kind){
      case 'first':   S.first[s] = true; break;
      case 'negate':  S.dmg[o][ce.slot] = 0; if(S.used[o]===ce.slot) S.noBuf[o] = true; break;
      case 'counter': if(S.used[o]===ce.slot){ S.counter[s] = true; S.counter[o] = false; } break;
      case 'crash':   S.crash[s] = true; break;
      case 'eat':     S.eat[s] = true; break;
      case 'jam':     S.voided[o] |= 1; break;
      case 'foeMult': if(S.spec[o]===ce.spec) S.dmg[s][2] = capMul(S.dmg[s][2], ce.mult); break;
    }
  }

  // ---- 2. effects, in game order
  const T = iAmTurnPlayer ? 0 : 1;
  const entries = [];
  [0,1].forEach(s=>{
    const tg = tagLists[s];
    if(tg.length){
      const isOption = tg.some(t=>t.fromOption);
      const speed = Math.max(1, Math.min(3, tg.speed || DEFAULT_SUPPORT_SPEED));
      entries.push({speed, k:(isOption?0:2) + (s===T?0:1), run:()=>runSupport(s, tg, isOption)});
    }
    const ce = crossEffectOf(cards[s]);
    if(ce) entries.push({speed:ce.speed, k:4 + (s===T?0:1), run:()=>runCross(s)});
  });
  for(let sp=3; sp>=1; sp--) for(let k=0; k<6; k++) entries.filter(e=>e.speed===sp && e.k===k).forEach(e=>e.run());

  // ---- 3. who strikes first (KAW_resolveBattle)
  let att = T, def = 1-T;
  if(S.first[def]){ if(!S.first[att]){ const x = att; att = def; def = x; } else { S.first[att] = S.first[def] = false; } }
  if(S.counter[att]){
    if(!S.counter[def]){ S.first[att] = false; const x = att; att = def; def = x; }
    else { [0,1].forEach(p=>{ S.dmg[p] = [0,0,0]; S.noBuf[p] = true; }); }      // both counter: nobody hurts anybody
  }
  if(S.counter[def]){                                      // the counterer hits back with the figure that was aimed at it
    S.dmg[def][S.used[def]] = S.dmg[att][S.used[att]]; S.noBuf[def] = true;
    S.dmg[att] = [0,0,0]; S.noBuf[att] = true;
  }

  // ---- 4. the exchange
  const hp = S.hp.slice();
  const dealt = [0,0], gain = [0,0], crashHp = [null,null];
  const dmgOf = s=> S.dmg[s][S.used[s]] + ((s===1 && hiddenBuffer && !S.noBuf[1] && !S.counter[1]) ? hiddenBuffer : 0);
  if(S.crash[att]){
    if(S.counter[def]) S.dmg[def][S.used[def]] = hp[att]; else S.dmg[att][2] = hp[att];
    hp[att] = 10; crashHp[att] = 10;
  }
  const d1 = dmgOf(att); dealt[att] = d1;
  if(S.eat[att]){ const g = Math.min(hp[def], d1); gain[att] += g; hp[att] = Math.min(STAT_CAP, hp[att] + g); }
  hp[def] = Math.max(0, hp[def] - d1);
  if(hp[def] > 0){
    if(S.crash[def]){ if(!S.counter[def]) S.dmg[def][2] = hp[def]; if(S.dmg[def][2] !== 0){ hp[def] = 10; crashHp[def] = 10; } }
    const d2 = dmgOf(def); dealt[def] = d2;
    if(S.eat[def]){ const g = Math.min(hp[att], d2); gain[def] += g; hp[def] = Math.min(STAT_CAP, hp[def] + g); }
    hp[att] = Math.max(0, hp[att] - d2);
  }
  if(gain[0]) hpNotes.push(`you recovered ${gain[0]} HP (Eat-up HP)`);
  if(gain[1]) hpNotes.push(`opponent recovered ${gain[1]} HP (Eat-up HP)`);
  if(crashHp[0]!=null) hpNotes.push(`your HP became ${crashHp[0]} (Crash)`);
  if(crashHp[1]!=null) hpNotes.push(`opponent's HP became ${crashHp[1]} (Crash)`);

  return {
    myDmg:dealt[0], oppDmg:dealt[1], koOpp:hp[1]<=0, koMe:hp[0]<=0, myAtk:ATK_KEYS[S.used[0]], oppAtk:ATK_KEYS[S.used[1]],
    myTagsUsed:tagsUsed[0], oppTagsUsed:tagsUsed[1],
    myHpBefore:myHp, oppHpBefore:oppHp, myHpAfter:hp[0], oppHpAfter:hp[1],
    myHealAmt:heal[0]+gain[0], oppHealAmt:heal[1]+gain[1], myHalve:halved[0], oppHalve:halved[1],
    mySetHp:crashHp[0], oppSetHp:crashHp[1], hpNotes
  };
}

function computeMatrix(myCard, oppCard, myHp, oppHp, mySupportTags, hiddenBuffer, iAmTurnPlayer){
  const atks=['o','t','x'];
  const grid = {};
  atks.forEach(a=>{ grid[a]={}; atks.forEach(b=>{
    grid[a][b] = computeCell(myCard, oppCard, myHp, oppHp, a, b, mySupportTags, [], hiddenBuffer, iAmTurnPlayer);
  }); });
  return grid;
}
