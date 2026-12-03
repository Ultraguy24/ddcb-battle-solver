// bout.js -- BOUT ENGINE: resolves one O/T/X exchange (support effects, order, damage, KOs).
// (Classic script: shares one global scope with the other js/*.js files; see index.html for load order.)

// ======================= BOUT ENGINE =======================
// Own-attack modifiers run in tag order on a running value; effects aimed at the other
// player's attack are a second pass. Order matches the original solver: my aimed effects
// hit the opponent's number BEFORE their own boosts apply, theirs hit mine AFTER.
function applyOwnMods(tags, atk, v){
  tags.forEach(t=>{
    switch(t.type){
      case 'boostOwnAttack': v += t.amount; break;
      case 'boostOwnAttackSpecific': if(t.attack===atk) v += t.amount; break;
      case 'doubleOwnAttack': if(t.attack===atk) v *= 2; break;
      case 'multiplyOwnAttack': if(!t.attack || t.attack===atk) v *= t.mult; break;
      case 'setOwnAttack': v = t.value; break;
      case 'zeroOwnAttack': if(t.attack===atk) v = 0; break;
    }
  });
  return v;
}
function applyAimedMods(tags, victimAtk, v){
  tags.forEach(t=>{
    const hit = !t.attack || t.attack===victimAtk;
    switch(t.type){
      case 'zeroOppAttack': if(hit) v = 0; break;
      case 'setOppAttack': if(hit) v = t.value; break;
      case 'capOppAttack': if(hit) v = Math.min(v, t.value); break;
      case 'lowerOppAttack': if(hit) v = Math.max(0, v - t.amount); break;
      case 'scaleOppAttack': v *= t.mult; break;
    }
  });
  return v;
}

// One bout, resolved the way the game plays it:
//  1. Conditional support effects are checked against the cards/HP/attacks as chosen.
//  2. Voids / jamming, forced attacks and specialty changes are applied.
//  3. Support effects that change HP (heal, halve, "HP becomes", HP swap) land BEFORE
//     the attacks, so a heal can lift a Digimon out of KO range and a halving can drop
//     it into it (support effects resolve before the bout begins -- confirmed by play).
//  4. The first attacker strikes; if that KOs the other Digimon it never gets to attack.
//     Eat-up HP heals and Crash's "HP becomes 10" happen as part of the attacker's own
//     strike, so Crash leaves the attacker on 10 HP for whatever hits it next.
// Returns damage as executed, KO flags and the HP each side ends the bout on.
// Who strikes first in a bout. Returns true (me), false (opponent) or null (undecidable
// because it is not known who the turn player is).
//   me / opp = { first: has "1st Attack" this bout, second: has "Attack second" this bout }
// Default: the turn player attacks first. Rules (the ones marked * are an assumption by
// symmetry, not yet confirmed in game -- change them HERE only):
//   - the non-turn player steals the first strike with "1st Attack", UNLESS the turn player
//     also has "1st Attack" (official: having it yourself voids a foe's steal attempt)
//   - * the turn player gives up the first strike with "Attack second", UNLESS the non-turn
//     player also has "Attack second" (mirror of the rule above) -- then the default stands
function resolveBoutOrder(iAmTurnPlayer, me, opp){
  if(iAmTurnPlayer===undefined || iAmTurnPlayer===null){
    // turn player unknown: each of these makes me / the opponent first whichever seat they are in
    const meUp  = (me.first  && !opp.first) || (opp.second && !me.second);
    const oppUp = (opp.first && !me.first)  || (me.second  && !opp.second);
    return meUp && !oppUp ? true : (oppUp && !meUp ? false : null);
  }
  const T = iAmTurnPlayer ? me : opp, N = iAmTurnPlayer ? opp : me;
  const nonTurnFirst = (N.first && !T.first) || (T.second && !N.second);
  return iAmTurnPlayer ? !nonTurnFirst : nonTurnFirst;
}

function computeCell(myCard, oppCard, myHp, oppHp, a, b, mySupportTags, oppSupportTags, hiddenBuffer, iAmTurnPlayer){
  mySupportTags = mySupportTags||[]; oppSupportTags = oppSupportTags||[]; hiddenBuffer = hiddenBuffer||0;
  const origA = a, origB = b, myHp0 = myHp, oppHp0 = oppHp;

  // 1. conditions
  const myX  = {own:myCard,  foe:oppCard, ownHp:myHp0,  foeHp:oppHp0, ownAtk:origA, foeAtk:origB};
  const oppX = {own:oppCard, foe:myCard,  ownHp:oppHp0, foeHp:myHp0,  ownAtk:origB, foeAtk:origA};
  let myT  = mySupportTags.filter(t=>tagActive(t, myX));
  let oppT = oppSupportTags.filter(t=>tagActive(t, oppX));

  // 2a. voids -- "support effect" voids Digimon-card supports only, "support and option" voids both
  const myVoid = myT.filter(t=>t.type==='voidOppSupport'), oppVoid = oppT.filter(t=>t.type==='voidOppSupport');
  if(oppVoid.length) myT  = oppVoid.some(v=>v.options) ? [] : myT.filter(t=>t.fromOption);
  if(myVoid.length)  oppT = myVoid.some(v=>v.options)  ? [] : oppT.filter(t=>t.fromOption);
  // Jamming: "Opponent's Support Effect is Voided. Can't Void Option Effect." Only triggers
  // when its owner presses Cross, like every other xt ability.
  if(a==='x' && xtGrantsJamming(myCard.xt))  oppT = oppT.filter(t=>t.fromOption);
  if(b==='x' && xtGrantsJamming(oppCard.xt)) myT  = myT.filter(t=>t.fromOption);

  // 2b. forced / locked attacks
  myT.concat(oppT).forEach(t=>{ if(t.type==='forceBothAttack'){ a = t.attack; b = t.attack; } });
  myT.forEach(t=>{  if(t.type==='forceOppAttack') b = t.attack; if(t.type==='lockOwnAttack') a = t.attack; });
  oppT.forEach(t=>{ if(t.type==='forceOppAttack') a = t.attack; if(t.type==='lockOwnAttack') b = t.attack; });

  // 2c. specialty changes (feed the "<Specialty> foe x3" Cross bonuses)
  let mySp = myCard.sp, oppSp = oppCard.sp;
  [[myT,true],[oppT,false]].forEach(([tags, mine])=>{
    tags.forEach(t=>{
      if(t.type==='setOwnSpec'){ if(mine) mySp = t.spec; else oppSp = t.spec; }
      else if(t.type==='setOppSpec'){ if(mine) oppSp = t.spec; else mySp = t.spec; }
      else if(t.type==='setBothSpec'){ mySp = t.spec; oppSp = t.spec; }
      else if(t.type==='swapSpec'){ const tmp = mySp; mySp = oppSp; oppSp = tmp; }
      else if(t.type==='copyOwnSpecToOpp'){ if(mine) oppSp = mySp; else mySp = oppSp; }
    });
  });
  const myE  = mySp===myCard.sp   ? myCard  : Object.assign({}, myCard,  {sp:mySp});
  const oppE = oppSp===oppCard.sp ? oppCard : Object.assign({}, oppCard, {sp:oppSp});

  // 3. support effects that change HP, before any attack
  let hpMe = myHp0, hpOpp = oppHp0, myHalve = false, oppHalve = false;
  const hpNotes = [], ops = [];
  [[myT,'me'],[oppT,'opp']].forEach(([tags, who])=>{
    const foe = who==='me' ? 'opp' : 'me';
    tags.forEach(t=>{
      switch(t.type){
        case 'swapHp':          ops.push({k:0}); break;
        case 'setSelfHp':       ops.push({k:1, who, v:t.amount}); break;
        case 'setOppHp':        ops.push({k:1, who:foe, v:t.amount}); break;
        case 'copyOppHpToSelf': ops.push({k:2, to:who, from:foe}); break;
        case 'copySelfHpToOpp': ops.push({k:2, to:foe, from:who}); break;
        case 'halveSelfHp':     ops.push({k:3, who, f:0.5}); break;
        case 'halveOppHp':      ops.push({k:3, who:foe, f:0.5}); break;
        case 'doubleOppHp':     ops.push({k:3, who:foe, f:2}); break;
        case 'healSelf':        ops.push({k:4, who, v:t.amount}); break;
        case 'healOpp':         ops.push({k:4, who:foe, v:t.amount}); break;
      }
    });
  });
  const who2 = w=>w==='me' ? 'your' : "opponent's";
  ops.filter(o=>o.k===0).forEach(()=>{ const t = hpMe; hpMe = hpOpp; hpOpp = t; hpNotes.push('HP was swapped'); });
  ops.filter(o=>o.k===1).forEach(o=>{ if(o.who==='me') hpMe = o.v; else hpOpp = o.v; hpNotes.push(`${who2(o.who)} HP became ${o.v}`); });
  ops.filter(o=>o.k===2).forEach(o=>{ const v = o.from==='me' ? hpMe : hpOpp; if(o.to==='me') hpMe = v; else hpOpp = v; hpNotes.push(`${who2(o.to)} HP became ${v}`); });
  ops.filter(o=>o.k===3).forEach(o=>{
    if(o.who==='me'){ hpMe = Math.floor(hpMe*o.f); if(o.f<1) myHalve = true; } else { hpOpp = Math.floor(hpOpp*o.f); if(o.f<1) oppHalve = true; }
    hpNotes.push(`${who2(o.who)} HP ${o.f<1 ? 'was halved' : 'was doubled'}`);
  });
  let myHealAmt = 0, oppHealAmt = 0;
  ops.filter(o=>o.k===4).forEach(o=>{
    if(o.who==='me'){ hpMe += o.v; myHealAmt += o.v; hpNotes.push(`you recovered ${o.v} HP`); }
    else { hpOpp += o.v; oppHealAmt += o.v; hpNotes.push(`opponent recovered ${o.v} HP`); }
  });

  // 4. attack numbers
  let bothBoost = 0, zeroBoth = false;
  myT.concat(oppT).forEach(t=>{ if(t.type==='boostBothAttack') bothBoost += t.amount; if(t.type==='zeroBothAttack') zeroBoth = true; });

  // Value-only redirects (e.g. Disrupt Ray): change which damage NUMBER is used without
  // changing which attack was actually "pressed" -- own-attack-triggered abilities
  // (negation, foe multipliers, first strike) still key off a/b as-is.
  let aVal = a, bVal = b;
  myT.forEach(t=>{  if(t.type==='redirectOtherAttackValue') bVal = t.map[b]; });
  oppT.forEach(t=>{ if(t.type==='redirectOtherAttackValue') aVal = t.map[a]; });

  // Counter Attack: "If Opponent uses [X] Attack, it will miss. Then you counter with
  // opponent's [X] attack power." Only live when its owner presses Cross (hence these
  // cards print X:0 -- that's the whiff fallback when the opponent doesn't pick the match).
  const myCounter = a==='x' ? parseCounterTag(myCard.xt) : null;
  const oppCounter = b==='x' ? parseCounterTag(oppCard.xt) : null;
  const myCountering = !!myCounter && myCounter.toLowerCase()===b;
  const oppCountering = !!oppCounter && oppCounter.toLowerCase()===a;

  // HP-based attacks use the attacker's HP at the moment it strikes: Crash ("Attack Power
  // becomes same as HP. HP becomes 10."), "attack power is same as HP", Mega Hand.
  const myCrashing = a==='x' && isCrashXTag(myCard.xt);
  const oppCrashing = b==='x' && isCrashXTag(oppCard.xt);
  const myHpTag  = myT.find(t=>t.type==='ownAttackEqualsHp' && (!t.attack || t.attack===a));
  const oppHpTag = oppT.find(t=>t.type==='ownAttackEqualsHp' && (!t.attack || t.attack===b));
  const myHpBased = !myCountering && (myCrashing || !!myHpTag);
  const oppHpBased = !oppCountering && (oppCrashing || !!oppHpTag);
  const myEatUp  = (a==='x' && isEatUpHpXTag(myCard.xt))  || myT.some(t=>t.type==='eatUpHp');
  const oppEatUp = (b==='x' && isEatUpHpXTag(oppCard.xt)) || oppT.some(t=>t.type==='eatUpHp');

  const baseMy  = myCountering  ? baseVal(oppE, b) : effectiveDamage(myE,  a, oppE, aVal);
  const baseOpp = oppCountering ? baseVal(myE,  a) : effectiveDamage(oppE, b, myE,  bVal);

  // Final zeroes: a counter makes the matching attack miss, "O/T/X to 0" negation, Shogun's Order
  let myNeg = false, oppNeg = false;
  if(a==='x'){ const neg = parseNegateTag(myCard.xt);  if(neg && neg.toLowerCase()===b) oppNeg = true; }
  if(b==='x'){ const neg = parseNegateTag(oppCard.xt); if(neg && neg.toLowerCase()===a) myNeg = true; }
  const oppFinalZero = zeroBoth || myCountering || oppNeg;
  const myFinalZero  = zeroBoth || oppCountering || myNeg;
  const fin = v=>Math.max(0, Math.round(v));
  const myDmgFor  = base=> myFinalZero  ? 0 : fin(applyAimedMods(oppT, a, applyOwnMods(myT,  a, base + bothBoost)));
  // hiddenBuffer (padding for an unseen opponent support card) is added here, AFTER the
  // negation check, so a negated / countered attack stays at 0 instead of leaking the buffer.
  const oppDmgFor = base=> oppFinalZero ? 0 : fin(applyOwnMods(oppT, b, applyAimedMods(myT, b, base + bothBoost))) + hiddenBuffer;

  // Order of attack -- see resolveBoutOrder() above computeCell().
  const myGoesFirst = resolveBoutOrder(iAmTurnPlayer,
    { first: activeGrantsFirstStrike(myCard, a)   || myT.some(t=>t.type==='firstStrike'),
      second: myT.some(t=>t.type==='attackSecond') },
    { first: activeGrantsFirstStrike(oppCard, b)  || oppT.some(t=>t.type==='firstStrike'),
      second: oppT.some(t=>t.type==='attackSecond') });

  // 5. the exchange
  const hp = {me:hpMe, opp:hpOpp};
  let dealtMe = 0, dealtOpp = 0, lifeMe = 0, lifeOpp = 0, crashMe = null, crashOpp = null;
  function afterStrike(att, dmg){
    const me = att==='me';
    if(me ? myEatUp : oppEatUp){ hp[att] += dmg; if(me) lifeMe += dmg; else lifeOpp += dmg; }
    if(me ? myCrashing : oppCrashing){ hp[att] = 10; if(me) crashMe = 10; else crashOpp = 10; }
    else if((me ? myHpTag : oppHpTag) && (me ? myHpTag : oppHpTag).thenHalve){ hp[att] = Math.floor(hp[att]/2); }
  }
  function strike(att, hpAtStrike){
    const me = att==='me';
    const base = (me ? myHpBased : oppHpBased) ? hpAtStrike : (me ? baseMy : baseOpp);
    let dmg = me ? myDmgFor(base) : oppDmgFor(base);
    if(me){ hp.opp = Math.max(0, hp.opp - dmg); dealtMe = dmg; } else { hp.me = Math.max(0, hp.me - dmg); dealtOpp = dmg; }
    afterStrike(att, dmg);
  }
  if(myGoesFirst===null){
    // Order unknown: both strikes land from the same starting HP.
    const sm = hp.me, so = hp.opp;
    const dm = myDmgFor(myHpBased ? sm : baseMy), dop = oppDmgFor(oppHpBased ? so : baseOpp);
    hp.opp = Math.max(0, so - dm); hp.me = Math.max(0, sm - dop); dealtMe = dm; dealtOpp = dop;
    afterStrike('me', dm); afterStrike('opp', dop);
  } else {
    const order = myGoesFirst ? ['me','opp'] : ['opp','me'];
    strike(order[0], hp[order[0]]);
    if(hp[order[1]] > 0) strike(order[1], hp[order[1]]);
  }
  if(lifeMe) hpNotes.push(`you recovered ${lifeMe} HP (Eat-up HP)`);
  if(lifeOpp) hpNotes.push(`opponent recovered ${lifeOpp} HP (Eat-up HP)`);
  if(crashMe!=null) hpNotes.push(`your HP became ${crashMe} (Crash)`);
  if(crashOpp!=null) hpNotes.push(`opponent's HP became ${crashOpp} (Crash)`);

  return {
    myDmg:dealtMe, oppDmg:dealtOpp, koOpp:hp.opp<=0, koMe:hp.me<=0, myAtk:a, oppAtk:b,
    myTagsUsed:myT.map(t=>t.type), oppTagsUsed:oppT.map(t=>t.type),
    myHpBefore:myHp0, oppHpBefore:oppHp0, myHpAfter:hp.me, oppHpAfter:hp.opp,
    myHealAmt:myHealAmt+lifeMe, oppHealAmt:oppHealAmt+lifeOpp, myHalve, oppHalve, mySetHp:crashMe, oppSetHp:crashOpp, hpNotes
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
