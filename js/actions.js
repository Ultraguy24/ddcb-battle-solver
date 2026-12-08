// actions.js -- App: click handlers and the turn-resolution flow for the battle tab.
// (Classic script: shares one global scope with the other js/*.js files; see index.html for load order.)

const App = {
  newDuel(){ if(confirm('Reset the whole duel (score, hand, DP totals)?')) newDuel(); },

  exportLog(){
    const text = JSON.stringify(buildLogExport(), null, 1);
    const stamp = new Date().toISOString().replace(/[:.]/g,'-').slice(0,19);
    const url = URL.createObjectURL(new Blob([text], {type:'application/json'}));
    const a = document.createElement('a');
    a.href = url; a.download = 'ddcb-battle-'+stamp+'.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(url), 1000);
  },
  copyLog(){
    const text = JSON.stringify(buildLogExport(), null, 1);
    const fallback = ()=>{
      const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
      try{ document.execCommand('copy'); alert('Log copied.'); }catch(e){ alert('Copy failed — use EXPORT LOG (JSON) instead.'); }
      ta.remove();
    };
    if(navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(()=>alert('Log copied.'), fallback); else fallback();
  },

  confirmDraw(){
    logEvent(`Hands confirmed. You: ${B.myHand.map(c=>c.name).join(', ')||'empty'}. Opponent: ${B.oppHand.map(c=>c.name).join(', ')||'empty'}.`);
    logData('draw.confirmed');
    B.phase = activeFor(B.turnPlayer) ? 'dp' : 'entrance';
    if(B.phase==='dp') B.dpStep = 'sacrifice';
    renderAll();
  },

  selectDeckForMatch(i){
    B.selectedDeckId = i;
    B.deckUsedThisMatch = {};
    logEvent(`Using deck: ${DECKS[i].name} (${deckTotalCount(DECKS[i].cards)} cards).`);
    logData('deck.selected', {slot:i, name:DECKS[i].name, cards:Object.keys(DECKS[i].cards).map(id=>{ const c = ALL_CARDS.find(x=>String(x.id)===String(id)); return {id:c?c.id:id, name:c?c.name:String(id), count:DECKS[i].cards[id]}; })});
    B.phase = 'kickoff';
    renderAll();
  },

  skipDeckSelection(){
    B.selectedDeckId = null;
    logData('deck.none');
    B.phase = 'kickoff';
    renderAll();
  },

  setKickoff(who){
    beginTurnPhaseFor(who);
    logEvent(who==='me' ? 'You go first this match.' : 'Opponent goes first this match.');
    logData('kickoff', {first:who});
    renderAll();
  },

  pickEntrance(cardId){
    const card = findInHand(B.myHand, cardId);
    if(!card) return;
    applyEntranceSelection(card);
  },

  // One-click: the CPU entered with a card from its forecast (fills the entrance form, then CONFIRM)
  pickForecastEntrance(uid){
    const card = findInHand(B.oppHand, uid);
    if(card) applyEntranceSelection(card);
  },

  confirmEntrance(){
    const picked = App._entrancePicked;
    if(!picked){ alert('Pick a Digimon first.'); return; }
    if(B.turnPlayer==='me'){
      removeFromHand(picked.raw._uid||picked.raw.id);
      B.myActive = picked.adjusted; B.myHp = picked.adjusted.hp;
      logEvent(`You enter with ${picked.adjusted.name}${picked.adjusted._entryPenalty?' ('+(picked.adjusted._entryPenalty==='quarter'?'1/4':'1/2')+' stats on entry)':''}.`);
    } else {
      let placeLearn = null;
      try{ placeLearn = cpuObservePlacement(picked.raw); }catch(e){ console.error('CPU placement learning failed:', e); }
      if(placeLearn) logData('cpu.observePlacement', placeLearn);
      removeFromOppHand(picked.raw._uid||picked.raw.id);
      B.oppActive = picked.adjusted; B.oppHp = picked.adjusted.hp;
      logEvent(`Opponent enters with ${picked.adjusted.name}.`);
    }
    logData('entrance', {who:B.turnPlayer, picked:cardBrief(picked.adjusted), recommended:(B.turnPlayer==='me'?App._lastEntrance:null), followed:(B.turnPlayer==='me' && App._lastEntrance && App._lastEntrance.length) ? String(App._lastEntrance[0].uid)===String(picked.raw._uid||picked.raw.id) : null});
    App._entrancePicked = null;
    B.phase = 'dp';
    B.dpStep = 'sacrifice';
    renderAll();
  },

  doSacrifice(id){
    const adv = App._lastSacrifice || null;
    if(!id){ logEvent('You chose not to sacrifice this turn.'); logData('dp.sacrifice', {who:'me', card:null, advisor:adv, followed:adv&&adv.length ? adv[0].id==='' : null}); B.dpStep = 'digivolve'; renderAll(); return; }
    const card = findInHand(B.myHand, id);
    if(!card) return;
    B.myDpTotal = addDp(B.myDpTotal, card.pp); B.myDpCount++;
    removeFromHand(card._uid||card.id);
    logEvent(`You sacrificed ${card.name} for +${card.pp||0} DP (total ${B.myDpTotal}).`);
    logData('dp.sacrifice', {who:'me', card:{id:card.id, name:card.name}, gain:card.pp||0, dpTotal:B.myDpTotal, advisor:adv, followed:adv&&adv.length ? String(adv[0].id)===String(card._uid||card.id) : null});
    B.dpStep = 'digivolve';
    renderAll();
  },

  skipDigivolveStep(){ logData('dp.skip', {step:'digivolve', advice:App._lastDigivolveAdvice||null}); B.dpStep = 'speedDigivolve'; renderAll(); },
  skipSpeedDigivolveStep(){ logData('dp.skip', {step:'speedDigivolve', advice:App._lastDigivolveAdvice||null}); B.dpStep = 'done'; renderAll(); },

  // The opponent sacrificed a card from its tracked hand (tap it in the DP phase)
  oppSacrificeHandCard(uid){
    const card = findInHand(B.oppHand, uid);
    if(card){
      B.oppDpTotal = addDp(B.oppDpTotal, card.pp); B.oppDpCount++;
      removeFromOppHand(card._uid||card.id);
      logEvent(`Opponent sacrificed ${card.name} for +${card.pp||0} DP (total ${B.oppDpTotal}).`);
      logData('dp.sacrifice', {who:'opp', card:{id:card.id, name:card.name}, gain:card.pp||0, dpTotal:B.oppDpTotal});
    }
    renderDpPhase(document.getElementById('phasePanel')); renderStatePanel(); renderHeader();
  },
  // ... or a card that was not in its tracked hand (picked in the card browser)
  oppSacrificeOther(){
    openCardPicker({ title:'Which card did the opponent sacrifice?', type:'digimon', onPick:card=>{
      const gain = card.pp||0;
      removeFromOppHand(card.id);
      B.oppDpTotal = addDp(B.oppDpTotal, gain); B.oppDpCount++;
      logEvent(`Opponent sacrificed ${card.name} for +${gain} DP (total ${B.oppDpTotal}).`);
      logData('dp.sacrifice', {who:'opp', card:{id:card.id, name:card.name}, gain, dpTotal:B.oppDpTotal});
      renderDpPhase(document.getElementById('phasePanel')); renderStatePanel(); renderHeader();
    } });
  },
  oppDigivolveOther(){
    openCardPicker({ title:'What did the opponent digivolve into?', type:'digimon', onPick:card=>{
      B.oppActive = Object.assign({}, card); B.oppHp = card.hp;
      removeFromOppHand(card.id);
      B.oppDpTotal = 0; B.oppDpCount = 0;
      logEvent(`Opponent digivolved to ${card.name} (DP counter spent, reset to 0).`);
      logData('dp.digivolve', {who:'opp', via:'dp', to:cardBrief(card)});
      renderAll();
    } });
  },

  doOppDigivolve(cardId){
    const card = findInHand(B.oppHand, cardId);
    if(!card) return;
    removeFromOppHand(card._uid||card.id);
    B.oppActive = Object.assign({}, card);
    B.oppHp = card.hp;
    B.oppDpTotal = 0; B.oppDpCount = 0;
    logEvent(`Opponent digivolved to ${card.name} (DP counter spent, reset to 0).`);
    logData('dp.digivolve', {who:'opp', via:'dp', to:cardBrief(card)});
    renderAll();
  },

  doDigivolve(cardId){
    const card = findInHand(B.myHand, cardId);
    if(!card) return;
    removeFromHand(card._uid||card.id);
    const from = cardBrief(B.myActive), hpBefore = B.myHp, dpBefore = B.myDpTotal;
    B.myActive = Object.assign({}, card);
    B.myHp = card.hp;
    B.myDpTotal = 0; B.myDpCount = 0;
    logEvent(`You digivolved to ${card.name} (DP counter spent, reset to 0).`);
    logData('dp.digivolve', {who:'me', via:'dp', from, to:cardBrief(card), hp:{before:hpBefore, after:B.myHp}, dp:{before:dpBefore, after:0}, advice:App._lastDigivolveAdvice||null});
    B.dpStep = 'speedDigivolve';
    renderAll();
  },

  doSpeedDigivolve(cardId){
    const target = findInHand(B.myHand, cardId);
    const speedCard = findSpeedDigivolveCard(B.myHand);
    if(!target || !speedCard) return;
    removeFromHand(target._uid||target.id);
    removeFromHand(speedCard._uid||speedCard.id);
    const from = cardBrief(B.myActive), hpBefore = B.myHp;
    B.myActive = Object.assign({}, target);
    B.myHp = target.hp;
    logEvent(`You Speed Digivolved to ${target.name} using ${speedCard.name} (DP cost waived, DP total unchanged).`);
    logData('dp.digivolve', {who:'me', via:'speed', used:{id:speedCard.id, name:speedCard.name}, from, to:cardBrief(target), hp:{before:hpBefore, after:B.myHp}, dp:{before:B.myDpTotal, after:B.myDpTotal}, advice:App._lastDigivolveAdvice||null});
    B.dpStep = 'done';
    renderAll();
  },

  confirmDpDone(){
    logData('dp.done', {battle:!!(B.myActive && B.oppActive)});
    if(!B.myActive || !B.oppActive){
      logEvent(`${B.turnPlayer==='me'?'You have':'Opponent has'} no opposing active yet — battle phase skipped.`);
      endTurnAndAdvance();
      return;
    }
    B.phase = 'attack'; B.atkStep = 'pick';
    renderAll();
  },

  // Optional: naming the opponent lets the model remember what it learned about that CPU between matches.
  setOppName(name){
    name = (name||'').trim(); const oldKey = cpuBeliefKey();
    B.oppName = name;
    const key = cpuBeliefKey();
    if(key && !oldKey && !CPU_BELIEFS[key] && B.cpuMatchBelief){ CPU_BELIEFS[key] = B.cpuMatchBelief; }   // keep what this match already taught it
    if(key) saveCpuBeliefs();
    renderAttackPhase(document.getElementById('phasePanel'));
  },
  resetCpuBelief(){
    const key = cpuBeliefKey();
    if(key){ delete CPU_BELIEFS[key]; saveCpuBeliefs(); } else B.cpuMatchBelief = null;
    renderAttackPhase(document.getElementById('phasePanel'));
  },
  // CPU model settings (see cpu.js). value: boolean for 'enabled', '' / '0' / '1' / '2' for the styles.
  setCpuSetting(key, value){
    if(key==='enabled') CPU_SETTINGS.enabled = !!value;
    else CPU_SETTINGS[key] = (value===''||value==null) ? null : parseInt(value);
    saveCpuSettings();
    renderAttackPhase(document.getElementById('phasePanel'));
  },

  lockMyAttack(atk){
    B.myLockedAtk = atk;
    { const rec = App._lastAttackRec || null, nm = {o:'Circle', t:'Triangle', x:'Cross'};
      logEvent(`You locked in ${nm[B.myLockedAtk]}${rec && rec.best!==B.myLockedAtk ? ' (solver suggested '+nm[rec.best]+')' : (rec ? ' (as the solver suggested)' : '')}.`);
      logData('attack.locked', {attack:B.myLockedAtk, recommended:rec?rec.best:null, followed:rec?rec.best===B.myLockedAtk:null, solver:rec}); }
    if(B.turnPlayer==='me'){
      B.atkStep = 'awaitOppSupport';
    } else {
      B.atkStep = 'myBlindSupport';
    }
    renderAttackPhase(document.getElementById('phasePanel'));
  },

  // What did the opponent play as support? sel: '' (nothing) | '__random__' (a random draw) | a hand uid | a card object (picked from the browser).
  recordOppSupport(sel, timing){
    let card = null;
    if(sel==='__random__'){ card = {name:'(unknown/random card)', type:'unknown', note:'', effect:''}; }
    else if(sel && typeof sel==='object') card = sel;
    else if(sel) card = findInHand(B.oppHand, sel) || null;
    B.oppSupportRevealed = card;
    logData('attack.oppSupport', {timing, card:card?{id:card.id, name:card.name, type:card.type}:null});
    if(card){
      logEvent(timing==='before mine' ? `Opponent's support: ${card.name}.` : `Opponent's support (reacting to yours): ${card.name}.`);
      B.oppHandAtSupport = B.oppHand.slice();
      if(sel!=='__random__') removeFromOppHand(card._uid||card.id);
    }
  },
  confirmOppSupportReveal(sel){
    App.recordOppSupport(sel, 'before mine');
    B.atkStep = 'myReactiveSupport';
    renderAttackPhase(document.getElementById('phasePanel'));
    renderStatePanel();
  },
  // opens the card browser for a support card that is not in their tracked hand
  pickOtherOppSupport(which){
    openCardPicker({ title:'Which card did the opponent play as support?', onPick:c=>{ App[which||'confirmOppSupportReveal'](c); } });
  },
  // the "random card" turned out to be ... (picked in the card browser, then the resolve screen redraws)
  revealRandomCard(who){
    openCardPicker({ title: who==='me' ? 'What was your random card?' : 'What was the opponent\'s random card?', onPick:card=>{
      if(who==='me') App._myRandomRevealCard = card; else App._oppRandomRevealCard = card;
      logData('random.revealed', {who, card:{id:card.id, name:card.name}});
      renderAttackPhase(document.getElementById('phasePanel'));
    } });
  },

  pickMySupport(id){
    B.mySupportChoiceId = id || '';
    const name = id==='__random__' ? 'a random card from my deck' : (id ? (findInHand(B.myHand, id)||{}).name : 'no support');
    logEvent(`You committed support: ${name}.`);
    { const rec = App._lastSupport || null, picked = (id && id!=='__random__') ? findInHand(B.myHand, id) : null;
      logData('attack.mySupport', {choice: id==='__random__' ? 'random' : (picked ? {id:picked.id, name:picked.name} : null), ranking:rec, recommended:rec&&rec.length?{id:rec[0].id, name:rec[0].name}:null, followed:rec&&rec.length ? String(rec[0].id)===String(id||'') : null}); }
    if(B.turnPlayer==='me'){
      B.atkStep = 'resolve';
    } else {
      B.atkStep = 'awaitOppSupportInfo';
    }
    renderAttackPhase(document.getElementById('phasePanel'));
  },

  confirmOppSupportInfo(sel){
    App.recordOppSupport(sel, 'after mine');
    B.atkStep = 'resolve';
    renderAttackPhase(document.getElementById('phasePanel'));
    renderStatePanel();
  },

  resolveTurn(oppAtkPicked){
    let oppAtk = oppAtkPicked;
    const oppAtkEntered = oppAtk;
    const iAmTurnPlayer = B.turnPlayer==='me';

    // If a random card's identity was revealed after the fact, use its real tags.
    const mySupportCard = (B.mySupportChoiceId && B.mySupportChoiceId!=='__random__') ? findInHand(B.myHand, B.mySupportChoiceId) : null;
    const myRandomReveal = (B.mySupportChoiceId==='__random__') ? App._myRandomRevealCard : null;
    const mySupportTags = mySupportCard ? parseEffectTags(effectText(mySupportCard), mySupportCard) : (myRandomReveal ? parseEffectTags(effectText(myRandomReveal), myRandomReveal) : []);

    const oppWasRandom = B.oppSupportRevealed && B.oppSupportRevealed.type==='unknown';
    const oppRandomReveal = oppWasRandom ? App._oppRandomRevealCard : null;
    const oppSupportTags = (B.oppSupportRevealed && !oppWasRandom) ? parseEffectTags(effectText(B.oppSupportRevealed), B.oppSupportRevealed) : (oppRandomReveal ? parseEffectTags(effectText(oppRandomReveal), oppRandomReveal) : []);

    // Labels the button actually pressed alongside any redirect that changed
    // which NUMBER got used -- e.g. "O (redirected to T's value)" -- so the
    // log never silently shows "O" when the real damage came from elsewhere.
    // Shows the attack that really got used: a support effect that forces or locks an attack
    // (Darkrizamon's "Both players use O") changes it after you chose.
    function usedLabel(chosen, used, isMine){
      return used && used!==chosen ? chosen.toUpperCase()+' → '+used.toUpperCase()+' (forced by a support effect)' : attackLabel(chosen, isMine);
    }
    function attackLabel(chosenAtk, isMine){
      const relevantTags = isMine ? oppSupportTags : mySupportTags; // redirects always come from the OTHER side's card
      const redirect = relevantTags.find(t=>t.type==='redirectOtherAttackValue');
      if(redirect && redirect.map[chosenAtk]){
        return chosenAtk.toUpperCase()+' (redirected to '+redirect.map[chosenAtk].toUpperCase()+"'s value)";
      }
      return chosenAtk.toUpperCase();
    }

    let unknownNote = '';
    if(oppAtk==='__unknown__'){
      const options = ['o','t','x'].map(b=>computeCell(B.myActive, B.oppActive, B.myHp, B.oppHp, B.myLockedAtk, b, mySupportTags, oppSupportTags, 0, iAmTurnPlayer));
      const allSame = options.every(c=>c.myDmg===options[0].myDmg && c.oppDmg===options[0].oppDmg && c.myHpAfter===options[0].myHpAfter && c.oppHpAfter===options[0].oppHpAfter);
      if(allSame){
        oppAtk = 'o'; // doesn't matter which -- outcome is identical either way, confirmed below
        unknownNote = ' (outcome was the same regardless of their attack, since they never got to act)';
      } else {
        // Not actually invariant -- don't guess in their favor. Assume the worst case for the player.
        let worstIdx = 0, worstNet = Infinity;
        options.forEach((c,i)=>{ const net = cellScore(c); if(net<worstNet){ worstNet=net; worstIdx=i; } });
        oppAtk = ['o','t','x'][worstIdx];
        unknownNote = ' (their actual attack was unknown and the outcome WOULD have differed by choice -- assumed their worst-case attack against you as a conservative estimate; correct this manually if you later find out what they had queued)';
      }
    }

    // Teach the CPU model what this opponent really did (skipped when its attack was not seen).
    let cpuLearn = null;
    if(oppAtkEntered !== '__unknown__'){
      try{ cpuLearn = cpuObserveBout({oppAtk, myAtk:B.myLockedAtk, mySupport: B.mySupportChoiceId==='__random__' ? 'random' : mySupportCard, oppSupport:B.oppSupportRevealed}); }
      catch(e){ console.error('CPU learning failed:', e); }
      if(cpuLearn) logData('cpu.observe', Object.assign({forecast:(App._lastAttackRec||{}).cpuForecast||null}, cpuLearn));
    }
    const hpBefore = {me:B.myHp, opp:B.oppHp};
    const cell = computeCell(B.myActive, B.oppActive, B.myHp, B.oppHp, B.myLockedAtk, oppAtk, mySupportTags, oppSupportTags, 0, iAmTurnPlayer);
    // computeCell resolves the whole bout (support HP effects first, then the strikes in
    // order), so real HP comes straight from it -- the same numbers the solver ranked on,
    // so what's applied here can't drift away from what was recommended.
    B.myHp = cell.myHpAfter;
    B.oppHp = cell.oppHpAfter;
    if(mySupportCard) removeFromHand(mySupportCard._uid||mySupportCard.id);

    const mySupportLabel = mySupportCard ? ' + '+mySupportCard.name : (myRandomReveal ? ' + random card (revealed: '+myRandomReveal.name+')' : (B.mySupportChoiceId==='__random__' ? ' + random card (unknown effect)' : ''));
    const oppSupportLabel = B.oppSupportRevealed ? ' + '+(oppRandomReveal ? 'random card (revealed: '+oppRandomReveal.name+')' : B.oppSupportRevealed.name+(oppWasRandom?' (unknown effect)':'')) : '';
    const hpEffectNote = cell.hpNotes.length ? ' ('+cell.hpNotes.join(', ')+', applied and permanent)' : '';
    const boutText = `You: ${usedLabel(B.myLockedAtk, cell.myAtk, true)} (${cell.myDmg} dmg)${mySupportLabel} vs Opponent: ${usedLabel(oppAtk, cell.oppAtk, false)} (${cell.oppDmg} dmg)${oppSupportLabel}${unknownNote}${hpEffectNote}. HP now You ${B.myHp} / Opp ${B.oppHp}.`;
    logEvent(boutText);
    logData('bout.resolved', {
      iAmTurnPlayer,
      attacks:{ me:{chosen:B.myLockedAtk, used:cell.myAtk}, opp:{entered:oppAtkEntered, assumed:oppAtk, used:cell.oppAtk} },
      support:{
        me: mySupportCard ? {card:{id:mySupportCard.id, name:mySupportCard.name}, effects:tagsBrief(mySupportTags), unmodelled:mySupportTags.unmodelled||[]}
            : (B.mySupportChoiceId==='__random__' ? {random:true, revealed:myRandomReveal?{id:myRandomReveal.id, name:myRandomReveal.name}:null, effects:tagsBrief(mySupportTags), unmodelled:mySupportTags.unmodelled||[]} : null),
        opp: B.oppSupportRevealed ? {card:{id:B.oppSupportRevealed.id, name:B.oppSupportRevealed.name}, random:oppWasRandom, revealed:oppRandomReveal?{id:oppRandomReveal.id, name:oppRandomReveal.name}:null, effects:tagsBrief(oppSupportTags), unmodelled:oppSupportTags.unmodelled||[]} : null
      },
      result:{ myDmg:cell.myDmg, oppDmg:cell.oppDmg, koMe:cell.koMe, koOpp:cell.koOpp,
               hp:{me:{before:hpBefore.me, after:B.myHp}, opp:{before:hpBefore.opp, after:B.oppHp}}, notes:cell.hpNotes,
               effectsApplied:{me:cell.myTagsUsed, opp:cell.oppTagsUsed} },
      text:boutText
    });
    if((B.mySupportChoiceId==='__random__' && !myRandomReveal) || (oppWasRandom && !oppRandomReveal)){
      logEvent(`Note: a random/unknown card's identity is still unconfirmed — its effect wasn't modeled, so the damage above may not reflect what actually happened in-game.`);
    }
    App._myRandomRevealCard = null; App._oppRandomRevealCard = null;

    if(B.oppHp<=0 || B.myHp<=0){
      if(B.oppHp<=0 && B.myHp<=0){
        logEvent('Both Digimon KO\u2019d in the same bout — check your rulebook for the tie-break.');
        logData('round.end', {winner:'both', round:B.round});
        B.myActive=null; B.myHp=0; B.oppActive=null; B.oppHp=0;
      } else if(B.oppHp<=0){
        B.myScore++;
        logEvent(`${B.oppActive.name} is KO'd! You win round ${B.round}. Your ${B.myActive.name} carries ${B.myHp} HP into the next round.`);
        logData('round.end', {winner:'me', round:B.round, koed:B.oppActive.name, carries:{card:B.myActive.name, hp:B.myHp}});
        B.oppActive=null; B.oppHp=0;
      } else {
        B.oppScore++;
        logEvent(`${B.myActive.name} is KO'd! Opponent wins round ${B.round}. Their ${B.oppActive.name} carries ${B.oppHp} HP into the next round.`);
        logData('round.end', {winner:'opp', round:B.round, koed:B.myActive.name, carries:{card:B.oppActive.name, hp:B.oppHp}});
        B.myActive=null; B.myHp=0;
      }
      // A match is won by the first player to cause 3 KOs -- stop there instead of starting another round.
      if(B.myScore>=3 || B.oppScore>=3){
        const won = B.myScore>=3;
        B.phase = 'over'; B.matchWinner = won ? 'me' : 'opp';
        logEvent(`MATCH OVER — ${won ? 'you win' : 'the opponent wins'} ${B.myScore}–${B.oppScore} after ${B.round} round${B.round===1?'':'s'}.`);
        logData('match.end', {winner:B.matchWinner, score:{me:B.myScore, opp:B.oppScore}, rounds:B.round});
        B.myLockedAtk=null; B.mySupportChoiceId=''; B.oppSupportRevealed=null; B.oppHandAtSupport=null;
        renderAll();
        return;
      }
      B.round++;
    }

    B.myLockedAtk=null; B.mySupportChoiceId=''; B.oppSupportRevealed=null; B.oppHandAtSupport=null;
    endTurnAndAdvance();
  }
};
