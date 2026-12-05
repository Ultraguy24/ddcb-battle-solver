// advice.js -- Entrance / digivolve / DP / sacrifice advice and open-information ranking.
// (Classic script: shares one global scope with the other js/*.js files; see index.html for load order.)

function halveToNearestTen(val){ return Math.floor(val/20)*10; }
function quarterToNearestTen(val){ return Math.floor(val/40)*10; }

function adjustForEntrance(card){
  if(card.lvl==='C'){
    return Object.assign({}, card, {
      hp:halveToNearestTen(card.hp), o:halveToNearestTen(card.o), t:halveToNearestTen(card.t), x:halveToNearestTen(card.x),
      _halved:true, _entryPenalty:'half'
    });
  }
  if(card.lvl==='U'){
    return Object.assign({}, card, {
      hp:quarterToNearestTen(card.hp), o:quarterToNearestTen(card.o), t:quarterToNearestTen(card.t), x:quarterToNearestTen(card.x),
      _halved:true, _entryPenalty:'quarter'
    });
  }
  return Object.assign({}, card, {_halved:false, _entryPenalty:null});
}

function effectQualityNote(card){
  let score = 0; const notes = [];
  const xt = (card.xt||'').trim();
  const counterLetter = parseCounterTag(xt);
  if(parseNegateTag(xt)){ score+=150; notes.push(`Cross negates the opponent's ${parseNegateTag(xt)} entirely.`); }
  else if(counterLetter){ score+=90; notes.push(`Cross counters the opponent's ${counterLetter} specifically — negates it and reflects their own ${counterLetter} power back at them (whiffs otherwise, hence X:0).`); }
  else if(isFirstStrikeXTag(xt)){ score+=100; notes.push('Cross grants first-attack priority (valuable if you end up as the non-turn player).'); }
  else if(parseFoeMultiplier(xt)){ const fm=parseFoeMultiplier(xt); score+=50; notes.push(`Cross triples damage vs ${fm.spec} opponents (situational).`); }
  else if(isEatUpHpXTag(xt)){ score+=70; notes.push('Cross heals you for exactly the damage it deals (lifesteal).'); }
  else if(isCrashXTag(xt)){ score+=40; notes.push('Cross deals damage equal to your current HP, then your HP becomes 10 — huge swing, huge risk.'); }
  else if(xtGrantsJamming(xt)){ score+=45; notes.push("Cross voids the opponent's Digimon-card support effect this bout (not Option cards)."); }
  else if(xt && xt.toLowerCase()!=='none'){ notes.push(`Cross effect: "${xt}" (situational, not auto-scored).`); }

  const txt = effectText(card);
  const supTags = parseEffectTags(txt, card);
  supTags.forEach(t=>{
    // A condition only sometimes holds, so a conditional effect counts for half.
    const w = t.condition ? 0.5 : 1, cond = t.condition ? ' (conditional)' : '';
    if(t.type==='zeroOppAttack'){ score+=100*w; notes.push('Support can zero an opponent attack outright'+cond+'.'); }
    if(t.type==='doubleOwnAttack'){ score+=70*w; notes.push('Support can double one of its own attacks'+cond+'.'); }
    if(t.type==='boostOwnAttack'){ score+=w*t.amount/5; notes.push(t.amount<0 ? `Support lowers all its attacks by ${-t.amount}${cond}.` : `Support boosts all attacks by +${t.amount}${cond}.`); }
    if(t.type==='boostOwnAttackSpecific'){ score+=w*t.amount/8; notes.push(`Support boosts its ${(t.attack||'?').toUpperCase()} by +${t.amount}${cond}.`); }
    if(t.type==='healSelf'){ score+=w*t.amount/6; notes.push(`Support heals +${t.amount} HP${cond}.`); }
    if(t.type==='halveSelfHp'){ score-=80*w; notes.push('Support halves own HP — risky'+cond+'.'); }
    if(t.type==='halveOppHp'){ score+=60*w; notes.push('Support halves opponent HP'+cond+'.'); }
    if(t.type==='zeroOwnAttack'){ score-=30*w; notes.push(`Support zeroes its own ${(t.attack||'?').toUpperCase()} attack${cond}.`); }
    if(t.type==='forceBothAttack'){ score+=20*w; notes.push(`Support forces both players onto ${(t.attack||'?').toUpperCase()} — situational${cond}.`); }
  });
  if(/draw \d* ?cards?/i.test(txt)){ score+=30; notes.push('Support draws a card — card advantage.'); }
  return {score, notes};
}

// ======================= DIGIVOLVE PATHS, ENTRANCE AND DP ADVICE =======================
// Digivolving swaps your HP for the new form's FULL HP and restores its full stats (manual p.16),
// so a Digimon with a route up has a built-in refill to fall back on. These helpers put a number
// on that route so entrance, sacrifice and digivolve advice can all see it. Units are the same
// "heuristic points" as the rest of the entrance score (10 HP or 5 attack power = 1 point).
function avgAtkOf(c){ return Math.round(((c.o||0)+(c.t||0)+(c.x||0))/3); }
// How much a path is trusted: ready now, covered by a Speed-Digivolve, one more sacrifice away, or further off.
const PATH_RELIABILITY = { now:1, speed:1, near:0.6, far:0.4 };
// With a real matchup the entrance score is in HP-swing units, so one path point is worth this much swing.
const PATH_SWING = 5;
function digivolvePath(card, hand, dp){
  const none = {value:0, target:null, reach:'none', gap:0};
  const order = {R:0,C:1,U:2};
  if(!card || !(card.lvl in order) || card.lvl==='U') return none;
  const speed = hasSpeedDigivolveCard(hand);
  let best = none;
  hand.forEach(c=>{
    if(c.type!=='digimon' || c.sp!==card.sp || !(c.lvl in order) || order[c.lvl]!==order[card.lvl]+1) return;
    const gap = Math.max(0, (c.dp||0) - (dp||0));
    const reach = gap===0 ? 'now' : (speed ? 'speed' : 'later');
    const rel = reach==='later' ? (gap<=20 ? PATH_RELIABILITY.near : PATH_RELIABILITY.far) : 1;
    const value = Math.round(rel * (c.hp/10 + Math.max(0, avgAtkOf(c)-avgAtkOf(card))/5));
    if(value>best.value) best = {value, target:c, reach, gap};
  });
  return best;
}
function pathNote(path){
  const how = path.reach==='now' ? 'you already have the DP' : (path.reach==='speed' ? 'Speed-Digivolve covers the DP' : `needs ${path.gap} more DP`);
  return `Route up: ${path.target.name} (${how}) — digivolving refills you to ${path.target.hp} HP with full stats.`;
}

// ---- sacrifice advisor tuning. A sacrificed card is replaced by a draw (your hand refills to 4, and
// the CPU sacrifices nearly every turn), so what it costs is only how much better it is than a typical
// replacement -- not its whole value.
const SAC = { costWeight:0.6, fallbackBaseline:130 };
function cardValue(c){ return Math.round(c.hp/10 + avgAtkOf(c)/5 + effectQualityNote(c).score); }
function replacementBaseline(){
  const rem = getRemainingDeckList().filter(r=>r.card.type==='digimon');
  if(!rem.length) return SAC.fallbackBaseline;
  let sum = 0, n = 0;
  rem.forEach(r=>{ sum += cardValue(r.card)*r.count; n += r.count; });
  return Math.round(sum/n);
}

// ---- digivolve timing. You only get a DP phase every other bout, and the opponent strikes in both bouts
// before your next one, so the question is whether they can KO you inside that window.
function threatOf(oppActive, myActive){
  if(!oppActive || !myActive) return 0;
  return Math.max.apply(null, ['o','t','x'].map(a=>effectiveDamage(oppActive, a, myActive, a)));
}
function digivolveAdvice(active, hp, oppActive, target){
  if(!oppActive) return { now:null, text:"Their Digimon isn't known yet, so there's nothing to weigh against. Digivolving refills you to the new form's full HP, which is worth the most when you're low." };
  const threat = threatOf(oppActive, active), refill = target ? ` ${target.name} would refill you to ${target.hp}.` : '';
  if(hp<=threat)   return { now:true,  threat, text:`Their strongest attack (${threat}) can KO you from ${hp} HP — digivolve now.${refill}` };
  if(hp<=2*threat) return { now:true,  threat, text:`Two of their hits (${threat} each) would KO you from ${hp} HP before your next DP phase — digivolving now is the safe play.${refill}` };
  return { now:false, threat, text:`You can take two of their hits (${threat} each) from ${hp} HP before your next DP phase — holding keeps the refill for when you're low.${refill}` };
}
function adviceHtml(adv, holdLabel){
  if(!adv) return '';
  const head = adv.now===null ? '' : (adv.now ? 'Recommended: <b>digivolve now</b>. ' : 'Recommended: <b>'+(holdLabel||'hold')+'</b>. ');
  return `<div class="reason">${head}${adv.text}</div>`;
}

// oppForecast (optional): [{card, p}] -- what the CPU is predicted to enter with when it has not entered yet.
function rankEntranceCandidates(hand, oppActive, oppHp, dp, oppForecast){
  if(dp==null) dp = (typeof B!=='undefined' && B) ? (B.myDpTotal||0) : 0;
  const candidates = hand.filter(c=>c.type==='digimon').map(c=>adjustForEntrance(c));
  return candidates.map(card=>{
    const uid = String(card._uid||card.id);
    const rest = hand.filter(c=>String(c._uid||c.id)!==uid);
    const path = digivolvePath(card, rest, dp);
    const eff = effectQualityNote(card);
    let matchupVal = null, matchupKey = null, mu = null;
    if(oppActive){
      const grid = computeMatrix(card, oppActive, card.hp, (oppHp!=null?oppHp:oppActive.hp), [], 0, true);
      mu = maximin(grid); matchupVal = mu.bestVal; matchupKey = mu.bestKey + path.value*PATH_SWING;
    } else if(oppForecast && oppForecast.length){
      // no opponent in the slot yet: average the matchup over what the CPU is predicted to enter with
      let val = 0, key = 0, top = null;
      oppForecast.forEach(f=>{
        const o = adjustForEntrance(f.card);
        const m = maximin(computeMatrix(card, o, card.hp, o.hp, [], 0, true));
        val += f.p*m.bestVal; key += f.p*m.bestKey;
        if(!top || f.p > top.p) top = {p:f.p, m};
      });
      mu = Object.assign({}, top.m, {bestVal:val, bestKey:key});
      matchupVal = val; matchupKey = key + path.value*PATH_SWING;
    }
    const avgAtk = avgAtkOf(card);
    const heuristic = Math.round(card.hp/10 + avgAtk/5 + eff.score + path.value);
    const notes = eff.notes.slice();
    if(path.target) notes.unshift(pathNote(path));
    return { card, matchupVal, matchupKey, matchupSwing:mu&&mu.bestSwing, matchupKoMe:mu&&mu.bestKoMe, matchupKoOpp:mu&&mu.bestKoOpp,
             heuristic, notes, avgAtk, path:{value:path.value, target:path.target?path.target.name:null, reach:path.reach, gap:path.gap} };
  }).sort((a,b)=>{
    if(a.matchupKey!==null && b.matchupKey!==null) return b.matchupKey-a.matchupKey;
    return b.heuristic-a.heuristic;
  });
}

function rankSupportOptionsOpenInfo(myCard, oppCard, myHp, oppHp, fixedA, myHand, oppHandCards, iAmTurnPlayer){
  const st = koStakes();
  const myCandidates = [{id:'', name:'— none —', tags:[]}].concat(
    myHand.map(c=>({id:String(c._uid||c.id), name:c.name + (c.type==='option'?' (option)':''), tags:parseEffectTags(effectText(c), c)}))
  );
  const oppSupportCandidates = [[]].concat(
    (oppHandCards||[]).map(c=>parseEffectTags(effectText(c), c))
  );
  return myCandidates.map(cand=>{
    const cells = [], wts = [];
    ['o','t','x'].forEach(b=>{
      oppSupportCandidates.forEach(oppTags=>{
        cells.push(computeCell(myCard, oppCard, myHp, oppHp, fixedA, b, cand.tags, oppTags, 0, iAmTurnPlayer));
        wts.push(OPP_ATTACK_WEIGHTS[b] / oppSupportCandidates.length);
      });
    });
    return Object.assign({ id:cand.id, name:cand.name, partial:!!(cand.tags.unmodelled||[]).length }, outcomeOf(cells, st, wts));
  }).sort((x,y)=>y.key-x.key);
}

// Expected value of playing a random card from what's actually left in your
// selected deck -- weighted by remaining count, using worst-case-vs-opponent
// for each possible random draw (randomness on your side => expectation is
// the right lens; the opponent's response is still treated adversarially).
// oppSupportSets: either a single known tag array, or an array of possible
// tag arrays (e.g. from their tracked hand) to treat as opponent options too.
function randomCardExpectedValue(myCard, oppCard, myHp, oppHp, fixedA, oppSupportSets, hiddenBuffer, iAmTurnPlayer){
  const remaining = getRemainingDeckList();
  if(!remaining.length) return null;
  const st = koStakes();
  const sets = (oppSupportSets.length && Array.isArray(oppSupportSets[0])) ? oppSupportSets : [oppSupportSets||[]];
  const total = remaining.reduce((s,r)=>s+r.count, 0);
  let sumScore = 0, sumSwing = 0, sumMean = 0, koMeCount = 0;
  remaining.forEach(({card, count})=>{
    const tags = parseEffectTags(effectText(card), card);
    const cells = [], wts = [];
    ['o','t','x'].forEach(b=>{
      sets.forEach(oppTags=>{
        cells.push(computeCell(myCard, oppCard, myHp, oppHp, fixedA, b, tags, oppTags, hiddenBuffer||0, iAmTurnPlayer));
        wts.push(OPP_ATTACK_WEIGHTS[b] / sets.length);
      });
    });
    const o = outcomeOf(cells, st, wts);
    sumScore += o.worst * count; sumSwing += o.swing * count; sumMean += o.mean * count; if(o.koMe) koMeCount += count;
  });
  const ev = sumScore/total, evMean = sumMean/total;
  return { ev: Math.round(ev), evMean: Math.round(evMean), key: ev + evMean*1e-6, evSwing: Math.round(sumSwing/total), koMeShare: koMeCount/total, poolSize: total };
}


// Armor Digivolve (manual p.11 / p.14; table from the decomp, card_db.c): a Rookie PARTNER in the battle slot can
// Armor-digivolve, in the Preparation Phase and without DP, into ITS OWN armors only -- the specialty need not match
// (Veemon reaches the Darkness Raidramon). Game card ids == cards.json ids.
const PARTNER_CARD_IDS  = [0xAF, 0xB6, 0xBE, 0xB8, 0xB7, 0xBB];        // Veemon, Hawkmon, Armadillomon, Gatomon, Patamon, Wormmon
const PARTNER_ARMOR_IDS = [[0xAC,0xB9,0xAD], [0xB3,0xBC], [0xBD,0xB0], [0xB5,0xB2], [0xB4,0xAE], [0xBA,0xB1]];
function armorDigivolveAllowed(myCard, armorCard){
  if(myCard.lvl !== 'R') return false;
  const i = PARTNER_CARD_IDS.indexOf(myCard.id);
  return i >= 0 && PARTNER_ARMOR_IDS[i].includes(armorCard.id);
}

// Digivolve rules, from the decompiled KAW_checkDigivolveTarget. Level codes in the game are
// R=0, A(rmor)=1, C=2, U=3. Which cards can be digivolved INTO, by what was played:
//   normal   no option card: not from Armor; same specialty; exactly one level up (R->C, C->U); DP >= cost
//   speed    Speed-Digivolve: as normal but no DP -- and not while the Digimon is stat-penalised
//   special  Special Digivolve: one level up, ANY specialty, with +20 DP added
//   warp     Warp Digivolve: a Rookie straight to an Ultimate (same specialty, DP >= cost)
//   mutant   Mutant Digivolve: the SAME level, any specialty, DP >= cost
//   download Download Digivolve: any Digimon card at all
//   armorcrash ArmorCrash Digivolve: an Armor Digimon to C or U (same specialty, DP >= cost)
const LVL_CODE = {R:0, A:1, C:2, U:3};
function digivolveTargets(mode, active, dp, hand, opts){
  opts = opts || {};
  const L = LVL_CODE[active.lvl], step = (L===0 ? 1 : L) + 1;
  return hand.filter(c=>{
    if(c.type!=='digimon') return false;
    const cl = LVL_CODE[c.lvl], same = c.sp===active.sp, cost = c.dp||0;
    switch(mode){
      case 'normal':     return L!==1 && same && cl===step && dp>=cost;
      case 'speed':      return L!==1 && !opts.penalized && same && cl===step;
      case 'special':    return L!==1 && cl===step && dp+20>=cost;
      case 'warp':       return L===0 && same && cl===3 && dp>=cost;
      case 'mutant':     return cl===L && dp>=cost;
      case 'download':   return true;
      case 'armorcrash': return L===1 && cl>=2 && same && dp>=cost;
    }
    return false;
  });
}

// The planner's two entry points: a normal digivolve (plus the Armor Digivolve a Rookie Partner can do) and a
// Speed-Digivolve. The other option cards are in digivolveTargets() but are not wired into the DP planner yet.
function digivolveOptions(myCard, myDp, hand){
  const armor = hand.filter(c=> c.type==='digimon' && c.lvl==='A' && armorDigivolveAllowed(myCard, c));
  return digivolveTargets('normal', myCard, myDp, hand).concat(armor);
}
// Speed Digivolve: same specialty/level-step requirement as a normal digivolve, but ignores the DP cost.
// Pass {penalized:true} for a Digimon that entered at half / quarter power -- the game refuses it then.
function speedDigivolveOptions(myCard, hand, opts){
  const armor = hand.filter(c=> c.type==='digimon' && c.lvl==='A' && armorDigivolveAllowed(myCard, c));
  return digivolveTargets('speed', myCard, 0, hand, opts).concat(armor);
}
function hasSpeedDigivolveCard(hand){
  return hand.some(c=> /disregard DP when digivolving/i.test(effectText(c)) || /^Speed-?\s*digivolve$/i.test((c.name||'').trim()));
}
function findSpeedDigivolveCard(hand){
  return hand.find(c=> /disregard DP when digivolving/i.test(effectText(c)) || /^Speed-?\s*digivolve$/i.test((c.name||'').trim()));
}



// DP banked now isn't wasted just because nothing in hand can spend it THIS
// turn -- it still moves you toward whatever you draw next. Weighted toward a
// typical Champion-tier cost (based on observed data), tapering off once
// you're already past that threshold since the marginal value of extra
// banked DP drops once you can already afford most things.
function bankingBonus(currentDp, ppGained){
  if(ppGained<=0) return 0;
  const benchmark = 30;
  if(currentDp >= benchmark) return Math.round(ppGained*0.3);
  const remaining = benchmark - currentDp;
  const effective = Math.min(ppGained, remaining);
  const overflow = Math.max(0, ppGained-remaining);
  return Math.round(effective*1.2 + overflow*0.3);
}

// Digivolving resets your active to the new form's full HP -- so when your
// current active is already low, banked DP isn't just progress toward a
// bigger body someday, it's a live escape hatch from a likely KO next hit.
// Scale the banking bonus up sharply as HP gets dangerous.
function urgencyMultiplier(myHp, myMaxHp){
  if(!myMaxHp || myHp==null) return 1;
  const pct = myHp/myMaxHp;
  if(pct<=0.15) return 3.0;
  if(pct<=0.3) return 2.2;
  if(pct<=0.5) return 1.5;
  return 1.0;
}

// DP rules from the decompilation (sumDigivolvePoints / KAW_chargeDpCard): the DP slot holds at most 8 cards and
// the US game caps the DP total at 90, so anything sacrificed beyond that is wasted.
const DP_CAP = 90, DP_SLOTS = 8;
const addDp = (total, pp)=> Math.min(DP_CAP, (total||0) + (pp||0));

function rankSacrificeOptions(myActive, myDpTotal, hand, myHp, myDpCount){
  const slotFull = (myDpCount||0) >= DP_SLOTS;
  const digimonCandidates = slotFull ? [] : hand.filter(c=>c.type==='digimon');
  const results = [];
  const baselineEvo = myActive ? digivolveOptions(myActive, myDpTotal, hand) : [];
  const urgency = myActive ? urgencyMultiplier(myHp, myActive.hp) : 1;
  // An Ultimate has nowhere left to digivolve, so banked DP is dead weight for it.
  const canUseDp = !!myActive && myActive.lvl!=='U';
  const pathNow = digivolvePath(myActive, hand, myDpTotal);
  const baseline = replacementBaseline();
  // Standing still has a real cost when you're endangered AND have no path to
  // digivolve right now -- staying a fragile low-tier form while low on HP is
  // itself a risk, not a neutral default.
  const standStillPenalty = (canUseDp && !baselineEvo.length && urgency>1) ? Math.round(-20*urgency) : 0;
  results.push({
    id:'', name:'— sacrifice nothing —',
    note: baselineEvo.length ? `You already have ${baselineEvo.length} eligible digivolve target(s) at your current ${myDpTotal} DP.` :
      (standStillPenalty ? `No eligible digivolve targets, and your HP is low enough that staying put carries real risk (${standStillPenalty} for doing nothing).` : `No eligible digivolve targets yet at your current ${myDpTotal} DP.`),
    score: standStillPenalty
  });
  if(slotFull) results[0].note = `Your DP slot is full (${DP_SLOTS} cards) -- nothing more can be sacrificed. ` + results[0].note;

  digimonCandidates.forEach(card=>{
    const uid = String(card._uid||card.id);
    const remainingHand = hand.filter(c=>String(c._uid||c.id)!==uid);
    const newDp = addDp(myDpTotal, card.pp);
    const wasted = newDp === myDpTotal;                       // already at the cap: this card adds nothing
    const beforeEvo = myActive ? digivolveOptions(myActive, myDpTotal, remainingHand) : [];
    const afterEvo = myActive ? digivolveOptions(myActive, newDp, remainingHand) : [];
    const newlyUnlocked = afterEvo.filter(e=>!beforeEvo.some(b=>String(b.id)===String(e.id)));
    const eff = effectQualityNote(card);
    const value = cardValue(card);
    const cost = Math.round(Math.max(0, value - baseline) * SAC.costWeight);
    const pathAfter = digivolvePath(myActive, remainingHand, newDp);
    const pathDelta = pathAfter.value - pathNow.value; // up when the DP closes the gap, down when this card IS the route up
    let score = -cost + pathDelta;
    let note = wasted ? `Your DP is already at the ${DP_CAP} cap, so this adds nothing.` : `+${newDp-myDpTotal} DP (would bring your total to ${newDp}${newDp-myDpTotal < (card.pp||0) ? `, capped at ${DP_CAP}` : ''}).`;
    if(!canUseDp){
      score -= 5;
      note += ' Your active is already Ultimate, so banked DP has nowhere to go.';
    } else if(newlyUnlocked.length){
      score += 200;
      note += ` Unlocks digivolving into ${newlyUnlocked.map(e=>e.name).join(', ')} THIS turn.`;
    } else {
      const bonus = wasted ? 0 : Math.round(bankingBonus(myDpTotal, newDp-myDpTotal) * urgency);
      if(bonus>0){
        score += bonus;
        note += urgency>1
          ? ` No immediate target, but your HP is low enough that banked DP is a real escape hatch — digivolving refreshes to full HP (+${bonus} urgent banking value, ${urgency}x).`
          : ` No immediate target, but banks progress toward a future digivolve (+${bonus} banking value).`;
      }
    }
    if(pathNow.target && String(pathNow.target._uid||pathNow.target.id)===uid) note += ` This is your route up (${card.name}) — sacrificing it gives that up.`;
    note += ` Replacing it with a typical draw costs about ${cost} (this card ~${value} vs ~${baseline}).`;
    if(eff.notes.length) note += ' Giving up: ' + eff.notes.join(' ');
    results.push({ id:uid, name:card.name, note, score });
  });
  return results.sort((a,b)=>b.score-a.score);
}
