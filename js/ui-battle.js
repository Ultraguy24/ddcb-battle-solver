// ui-battle.js -- Battle tab rendering: versus bar, the two boards (active card + hand), and the setup / draw /
// entrance / DP phases. Everything is tap-to-pick: cards are shown as card faces (see cards-ui.js) and chosen with
// the visual picker (picker.js); there is nothing to type.
// (Classic script: shares one global scope with the other js/*.js files; see index.html for load order.)

function partnerBadge(card){
  return card && card.isPartner ? '<span class="badge" style="background:#008000;border-color:#000" title="Partner Digimon: can gain EXP, equip Digi-Parts, Armor Digivolve with a Digi-Egg">PARTNER</span>' : '';
}
const LEVEL_NAME = { R:'Rookie', C:'Champion', U:'Ultimate / Mega', A:'Armor' };

// ---- versus bar ---------------------------------------------------------------------------------------------------
const pipsHtml = n => `<div class="pips" title="Rounds won (first to 3)">${[0,1,2].map(i=>`<span class="pip${i<n?' on':''}"></span>`).join('')}</div>`;
function dpSlotsHtml(count, total){
  let h = '';
  for(let i=0;i<8;i++) h += `<img src="img/cardback.png" class="${i<count?'on':''}" alt="">`;
  return `<div class="dpslots" title="DP slot: ${count} of 8 cards, ${total} DP (capped at 90)">${h}<span class="dpnum">${total} DP</span></div>`;
}
function renderHeader(){
  const el = document.getElementById('battleHeader');
  const meTurn = B.turnPlayer==='me';
  const badge = first => `<img class="turn" src="img/${first?'first':'second'}.png" alt="${first?'1st':'2nd'} turn" title="${first?'Attacks first this turn (unless a card steals it)':'Attacks second this turn'}" style="${first?'':'opacity:.55'}">`;
  el.innerHTML = `
    <div class="vs-bar">
      <div class="pl me">${badge(meTurn)}<div><div class="pn">YOU</div>${pipsHtml(B.myScore)}${dpSlotsHtml(B.myDpCount, B.myDpTotal)}</div></div>
      <div class="vs-mid"><span class="rnd">ROUND ${B.round}</span><span class="vs">VS</span></div>
      <div class="pl opp">${badge(!meTurn)}<div><div class="pn">OPPONENT${B.oppName ? ' \u2014 '+B.oppName : ''}</div>${pipsHtml(B.oppScore)}${dpSlotsHtml(B.oppDpCount, B.oppDpTotal)}</div></div>
    </div>
    <div class="flex-between" style="margin-top:10px">
      <div class="steps">
        ${['draw','entrance','dp','attack'].map(s=>`<div class="step ${s===B.phase?'current':''}">${s.toUpperCase()}</div>`).join('')}
      </div>
      <button class="btn secondary small" onclick="App.newDuel()">RESET DUEL</button>
    </div>`;
}

// ---- boards -------------------------------------------------------------------------------------------------------
function activeInfoHtml(card){
  if(!card) return '';
  const warn = card._entryPenalty ? `<div class="warn-box" style="margin:6px 0">Entered directly as ${LEVEL_NAME[card.lvl]}: HP and attacks at ${card._entryPenalty==='quarter'?'1/4':'1/2'} of base.</div>` : '';
  return `<div class="active-info">
      <div style="font-size:15px;font-weight:bold">${card.name}</div>
      <div>${LEVEL_NAME[card.lvl]||card.lvl} \u00B7 ${card.sp}${card.isPartner?' \u00B7 Partner':''}</div>
      ${card.xt && card.xt!=='none' ? `<div><b>X button:</b> ${card.xt}</div>` : ''}
      ${card.note ? `<div><b>Support effect:</b> ${card.note}</div>` : ''}
      <div>DP cost ${card.dp||0} \u00B7 gives ${card.pp||0} DP</div>${warn}
    </div>`;
}
function boardHtml(who){
  const isMe = who==='me';
  const active = isMe ? B.myActive : B.oppActive, hp = isMe ? B.myHp : B.oppHp, hand = isMe ? B.myHand : B.oppHand;
  const deck = isMe ? getSelectedDeck() : null;
  const remaining = deck ? getRemainingDeckList().reduce((s,r)=>s+r.count,0) : 0;
  return `
    <div class="board ${who}">
      <div class="bl"><span>${isMe ? 'Your active Digimon' : "Opponent\u2019s active Digimon"}</span></div>
      <div class="active-row">
        ${active ? cardFace(active, {size:'lg', hp}) + activeInfoHtml(active)
                 : `<div class="active-empty">No Digimon in the slot yet \u2014 it appears here after the Entrance step.</div>`}
      </div>
      <div class="bl" style="margin-top:12px"><span>${isMe ? 'Your hand' : "Opponent\u2019s hand (visible in the game \u2014 keep it in sync)"}</span><span>${hand.length} / 4 \u00B7 tap a slot to add</span></div>
      ${isMe && deck ? `<div class="small-note">Deck <b>${deck.name}</b>: ${remaining} of ${deckTotalCount(deck.cards)} cards not yet drawn.</div>` : ''}
      ${handSlots(hand, {size:'sm', max:4, addFn:`openHandPicker('${who}')`, addLabel:'Add a card to the hand', removeFn:c=>`removeCardFromHandUi('${who}','${c._uid}')`})}
    </div>`;
}
function renderStatePanel(){
  document.getElementById('statePanel').innerHTML = `<div class="boards">${boardHtml('me')}${boardHtml('opp')}</div>`;
}

// ---- hands ---------------------------------------------------------------------------------------------------------
function addCardToHand(who, card){
  const isMe = who==='me', hand = isMe ? B.myHand : B.oppHand;
  if(hand.length >= 4) return false;
  hand.push(withUid(card));
  if(isMe){
    if(getSelectedDeck()) B.deckUsedThisMatch[card.id] = (B.deckUsedThisMatch[card.id]||0) + 1;
    logData('hand.add', {who:'me', card:{id:card.id, name:card.name}});
    logEvent(`You added ${card.name} to your hand (now: ${B.myHand.map(c=>c.name).join(', ')}).`);
  } else {
    logData('hand.add', {who:'opp', card:{id:card.id, name:card.name}});
    logEvent(`Opponent's hand: ${B.oppHand.map(c=>c.name).join(', ')}.`);
  }
  renderStatePanel(); renderPhase();
  return true;
}
function removeCardFromHandUi(who, uid){
  if(who==='me'){
    const c = findInHand(B.myHand, uid); removeFromHand(uid);
    logData('hand.remove', {who:'me', card:c?{id:c.id, name:c.name}:null});
    logEvent(`You removed ${c?c.name:'a card'} from your hand (now: ${B.myHand.map(x=>x.name).join(', ')||'empty'}).`);
  } else {
    const c = findInHand(B.oppHand, uid); removeFromOppHand(uid);
    logData('hand.remove', {who:'opp', card:c?{id:c.id, name:c.name}:null});
    logEvent(`Opponent's hand: ${B.oppHand.map(x=>x.name).join(', ')||'empty'}.`);
  }
  renderStatePanel(); renderPhase();
}
// Fill a hand: the picker stays open until the hand is full (or you press DONE).
function openHandPicker(who){
  const isMe = who==='me', deck = isMe ? getSelectedDeck() : null;
  const list = ()=> isMe ? B.myHand : B.oppHand;
  if(list().length >= 4) return;
  openCardPicker({
    title: isMe ? 'Add the cards you drew to YOUR hand' : "Add the cards in the OPPONENT'S hand",
    deckOnly: isMe, multi:true,
    countFn: c=> (isMe && deck) ? `${deckRemaining(c.id)} left in deck` : null,
    onPick: c=> addCardToHand(who, c),
    full: ()=> list().length >= 4,
    tray: ()=> list(), trayRemove: uid=> removeCardFromHandUi(who, uid), trayMax:4
  });
}

// ---- phases --------------------------------------------------------------------------------------------------------
function renderPhase(){
  const el = document.getElementById('phasePanel');
  if(B.phase==='deckselect') return renderDeckSelectPhase(el);
  if(B.phase==='kickoff') return renderKickoffPhase(el);
  if(B.phase==='draw') return renderDrawPhase(el);
  if(B.phase==='entrance') return renderEntrancePhase(el);
  if(B.phase==='dp') return renderDpPhase(el);
  if(B.phase==='attack') return renderAttackPhase(el);
  if(B.phase==='over') return renderMatchOverPhase(el);
}

function renderMatchOverPhase(el){
  const won = B.matchWinner==='me';
  el.innerHTML = `
    <h2>\u25B8 MATCH OVER \u2014 ${won ? 'YOU WIN' : 'YOU LOSE'} ${B.myScore}\u2013${B.oppScore}</h2>
    <div class="reason">${won ? 'Three KOs \u2014 the match is yours.' : 'The opponent reached three KOs.'} Export the log if you want it analysed, then start a new duel.</div>
    <button class="btn" style="margin-top:12px" onclick="App.newDuel()">NEW DUEL</button>
    <button class="btn secondary" style="margin-top:12px" onclick="App.exportLog()">EXPORT LOG (JSON)</button>
  `;
}

// Say what was picked after the picker closes (used for "the random card turned out to be ...").
function revealStatus(card){
  return card ? `<span style="color:var(--nature)">\u2714 Applied: <b>${card.name}</b></span> \u2014 its effect is used when you resolve.` : 'Nothing entered yet \u2014 it will be treated as an unknown card with no effect.';
}

function renderDrawPhase(el){
  const isMe = B.turnPlayer==='me';
  el.innerHTML = `
    <h2>\u25B8 PREP PHASE: DRAW (${isMe?'YOUR':"OPPONENT'S"} TURN)</h2>
    <div class="small-note">Tap the empty card slots above to fill both hands (the opponent\u2019s hand is visible in the game \u2014 you can look at it). Your hand: <b>${B.myHand.length}</b> / 4 \u00B7 theirs: <b>${B.oppHand.length}</b> / 4.</div>
    <div class="pickline">
      ${B.myHand.length<4 ? `<button class="pick-btn" onclick="openHandPicker('me')"><img src="img/cardback.png" alt="">FILL MY HAND</button>` : ''}
      ${B.oppHand.length<4 ? `<button class="pick-btn" onclick="openHandPicker('opp')"><img src="img/cardback.png" alt="">FILL THE OPPONENT\u2019S HAND</button>` : ''}
    </div>
    <button class="btn" style="margin-top:10px" onclick="App.confirmDraw()">CONTINUE \u2192</button>
  `;
}

function renderDeckSelectPhase(el){
  if(!anyDeckConfigured()){
    el.innerHTML = `
      <h2>\u25B8 WHICH DECK?</h2>
      <div class="small-note">No decks are set up yet (see the Deck Builder tab), so hand suggestions won't be filtered or scored against deck contents this match. You can still play normally.</div>
      <button class="btn" style="margin-top:10px" onclick="App.skipDeckSelection()">CONTINUE \u2192</button>
    `;
    return;
  }
  el.innerHTML = `
    <h2>\u25B8 WHICH DECK ARE YOU USING?</h2>
    <div class="small-note">Picking a deck lets the tool offer only cards that are really in it and score \u201Cplay a random card\u201D from what is left.</div>
    <div class="kick">
      ${[0,1,2].map(i=>{
        const d = DECKS[i]; if(!d || deckTotalCount(d.cards)===0) return '';
        return `<button onclick="App.selectDeckForMatch(${i})"><img src="img/cardback.png" alt="" style="width:84px"><span>${d.name}</span><span class="small-note">${deckTotalCount(d.cards)} cards</span></button>`;
      }).join('')}
    </div>
    <button class="btn secondary small" onclick="App.skipDeckSelection()">DON'T TRACK A DECK THIS MATCH</button>
  `;
}

// In the game you flip a face-down card to learn who goes first: tap the one you got.
function renderKickoffPhase(el){
  el.innerHTML = `
    <h2>\u25B8 WHO GOES FIRST?</h2>
    <div class="small-note">In the game you pick a face-down card to decide turn order. Tap what yours turned out to be.</div>
    <div class="kick">
      <button onclick="App.setKickoff('me')"><img src="img/first.png" alt="1st Turn"><span>I GO FIRST</span></button>
      <button onclick="App.setKickoff('opp')"><img src="img/second.png" alt="2nd Turn"><span>I GO SECOND</span></button>
    </div>
  `;
}

// ---- entrance ------------------------------------------------------------------------------------------------------
function applyEntranceSelection(card){
  const adjusted = adjustForEntrance(card);
  App._entrancePicked = { raw: card, adjusted };
  const pv = document.getElementById('entrancePreview');
  if(pv){
    pv.innerHTML = `<div class="who-line" style="margin-top:10px">${cardFace(adjusted, {size:'md', hp:adjusted.hp})}
      <div class="small-note" style="max-width:340px"><b>${card.name}</b> selected.${adjusted._entryPenalty ? `<div class="warn-box" style="margin-top:6px">Entered directly as ${card.lvl} \u2014 HP and all attacks reduced to ${adjusted._entryPenalty==='quarter'?'1/4 (Ultimate penalty)':'1/2 (Champion penalty)'} of base.</div>` : ''}</div></div>`;
  }
  const btn = document.getElementById('entranceConfirmBtn'); if(btn) btn.disabled = false;
}
function pickAnyDigimonForEntrance(){
  openCardPicker({ title: B.turnPlayer==='me' ? 'Pick a Digimon to enter with' : 'Which Digimon did the opponent enter with?', type:'digimon', onPick: applyEntranceSelection });
}

function renderEntrancePhase(el){
  const isMe = B.turnPlayer==='me';
  const oppKnown = isMe ? B.oppActive : null;
  const placeFc = cpuPlacementForecastNow();           // what the CPU is expected to enter with (null when the model is off)
  const useFc = isMe && !oppKnown && placeFc;
  const ranked = isMe ? rankEntranceCandidates(B.myHand, oppKnown, B.oppHp, B.myDpTotal, useFc ? placeFc : null) : [];
  if(isMe) App._lastEntrance = ranked.map(r=>({uid:r.card._uid||r.card.id, id:r.card.id, name:r.card.name, heuristic:r.heuristic, score:r.matchupVal, key:r.matchupKey==null?null:Math.round(r.matchupKey), swing:r.matchupSwing, koMe:r.matchupKoMe, koOpp:r.matchupKoOpp}));
  const fcCards = placeFc ? `<div class="choices" style="margin:8px 4px 4px">${placeFc.map(f=>`<div class="choice">${cardFace(f.card, {size:'sm', badge:fmtPct(f.p), onclick: isMe ? '' : `App.pickForecastEntrance('${f.card._uid||f.card.id}')`})}${isMe ? '' : '<div class="ch-note">tap if it entered with this</div>'}</div>`).join('')}</div>` : '';
  el.innerHTML = `
    <h2>\u25B8 PREP PHASE: ENTRANCE (${isMe?'YOUR':"OPPONENT'S"} TURN)</h2>
    <div class="small-note">Entering directly with a Champion or Ultimate (instead of digivolving up later) halves / quarters its HP and all three attacks.</div>
    ${placeFc && (useFc || !isMe) ? `<div class="cpu-box"><b>${isMe ? 'The CPU is expected to enter with:' : 'The CPU most likely entered with:'}</b>${fcCards}<div class="small-note">From the game\u2019s own placement rule: a Partner card first, else its lowest-level Digimon, with ties broken by things it can see and we can\u2019t (its remaining deck).</div></div>` : ''}
    ${isMe ? `
      <label style="margin-top:10px">YOUR OPTIONS ${oppKnown ? '(real matchup vs '+oppKnown.name+')' : (useFc ? '(matchup against the CPU\u2019s predicted entry)' : '(no opponent active known yet \u2014 ranked on HP / damage / effect quality)')} \u2014 tap one</label>
      ${ranked.length ? `<div class="choices">${ranked.map((r,i)=>choiceTile(r.card, {
          top:i===0, size:'md', onclick:`App.pickEntrance('${r.card._uid||r.card.id}')`,
          score: r.matchupVal!==null ? fmtOutcome(r.matchupSwing, r.matchupKoMe, r.matchupKoOpp) : 'score '+r.heuristic,
          note: (r.card._entryPenalty ? (r.card._entryPenalty==='quarter'?'1/4':'1/2')+' stats on entry. ' : '') + r.notes.join(' ')
        })).join('')}</div>` : '<div class="small-note">No Digimon cards in your hand to enter with.</div>'}
    ` : ''}
    <div class="pickline"><button class="pick-btn" onclick="pickAnyDigimonForEntrance()">${isMe ? 'BROWSE ALL DIGIMON\u2026' : 'IT WAS SOMETHING ELSE\u2026'}</button></div>
    <div id="entrancePreview"></div>
    <button class="btn" style="margin-top:12px" id="entranceConfirmBtn" disabled onclick="App.confirmEntrance()">CONFIRM \u2192</button>
  `;
}

// ---- DP phase ------------------------------------------------------------------------------------------------------
function skipTile(label, onclick, big){
  return `<div class="choice skip"><button class="skip-btn" onclick="${onclick}"><span class="big">${big||'\u21B7'}</span>${label}</button></div>`;
}

function renderDpPhase(el){
  const isMe = B.turnPlayer==='me';
  const active = activeFor(B.turnPlayer);
  const dpTotal = isMe ? B.myDpTotal : B.oppDpTotal;

  if(!isMe){
    const oppEvoPreview = active ? digivolveOptions(active, dpTotal, B.oppHand) : [];
    const sacCards = B.oppHand.filter(c=>c.type==='digimon');
    el.innerHTML = `
      <h2>\u25B8 DP PHASE (OPPONENT'S TURN)</h2>
      <div class="small-note">Sacrificing for DP and digivolving in the same turn are both allowed. Tap what happened; tap CONTINUE when they are done.</div>
      <label style="margin-top:8px">DID THE OPPONENT SACRIFICE A CARD FOR DP? (tap it)</label>
      <div class="choices">
        ${sacCards.map(c=>choiceTile(c, {size:'sm', onclick:`App.oppSacrificeHandCard('${c._uid}')`, note:`+${c.pp||0} DP`})).join('')}
        <div class="choice"><button class="skip-btn" onclick="App.oppSacrificeOther()"><span class="big">\uFF0B</span>A card not in their tracked hand\u2026</button></div>
      </div>
      <label style="margin-top:6px">DID THE OPPONENT DIGIVOLVE? (${dpTotal} DP banked)</label>
      ${oppEvoPreview.length ? `<div class="choices">${oppEvoPreview.map(c=>choiceTile(c, {size:'sm', onclick:`App.doOppDigivolve('${c._uid}')`, note:`needs ${c.dp} DP \u2014 tap if they did`})).join('')}
        <div class="choice"><button class="skip-btn" onclick="App.oppDigivolveOther()"><span class="big">\uFF0B</span>A different form\u2026</button></div></div>`
        : `<div class="small-note">Nothing in their tracked hand is eligible at ${dpTotal} DP.</div><div class="pickline"><button class="pick-btn" onclick="App.oppDigivolveOther()">THEY DIGIVOLVED INTO\u2026</button></div>`}
      <button class="btn" style="margin-top:14px" onclick="App.confirmDpDone()">CONTINUE \u2192</button>
    `;
    return;
  }

  if(!B.dpStep) B.dpStep = 'sacrifice';
  if(B.dpStep==='digivolve' && !digivolveOptions(active, dpTotal, B.myHand).length) B.dpStep = 'speedDigivolve';
  if(B.dpStep==='speedDigivolve'){
    const sc = findSpeedDigivolveCard(B.myHand);
    const opts = sc ? speedDigivolveOptions(active, B.myHand.filter(c=>c._uid!==sc._uid)) : [];
    if(!sc || !opts.length) B.dpStep = 'done';
  }

  if(B.dpStep==='sacrifice') return renderDpSacrificeStep(el, active, dpTotal);
  if(B.dpStep==='digivolve') return renderDpDigivolveStep(el, active, dpTotal);
  if(B.dpStep==='speedDigivolve') return renderDpSpeedDigivolveStep(el, active, dpTotal);
  return renderDpDoneStep(el, active, dpTotal);
}

function renderDpSacrificeStep(el, active, dpTotal){
  const sacRanked = rankSacrificeOptions(active, dpTotal, B.myHand, B.myHp, B.myDpCount);
  App._lastSacrifice = sacRanked.map(r=>({id:r.id, name:r.name, score:r.score}));
  const skip = sacRanked.find(r=>!r.id), cards = sacRanked.filter(r=>r.id);
  const bestIsSkip = !!(sacRanked[0] && !sacRanked[0].id);
  el.innerHTML = `
    <h2>\u25B8 DP PHASE \u2014 STEP 1/3: SACRIFICE</h2>
    <div class="small-note">Tap a card to sacrifice it for DP, or skip. Either choice moves you to the next step. Ranked by DP gained vs. what you\u2019d give up.</div>
    <div class="choices">
      ${cards.map((r,i)=>{ const c = findInHand(B.myHand, r.id); return c ? choiceTile(c, {size:'md', top:i===0 && !bestIsSkip, onclick:`App.doSacrifice('${r.id}')`, note:r.note}) : ''; }).join('')}
      <div class="choice${bestIsSkip?' top':''}"><button class="skip-btn" onclick="App.doSacrifice('')" style="${bestIsSkip?'outline:3px solid #ffd84a':''}"><span class="big">\u21B7</span>${bestIsSkip?'\u2605 BEST: ':''}SKIP \u2014 sacrifice nothing</button><div class="ch-note">${skip ? skip.note : ''}</div></div>
    </div>`;
}

function renderDpDigivolveStep(el, active, dpTotal){
  const evoOptions = digivolveOptions(active, dpTotal, B.myHand);
  const adv = digivolveAdvice(active, B.myHp, B.oppActive, evoOptions.slice().sort((a,b)=>b.hp-a.hp)[0]);
  App._lastDigivolveAdvice = adv;
  el.innerHTML = `
    <h2>\u25B8 DP PHASE \u2014 STEP 2/3: DIGIVOLVE (banked DP: ${dpTotal})</h2>
    <div class="small-note">You can afford these. Tap one to digivolve, or skip.</div>
    ${adviceHtml(adv, 'hold (skip)')}
    <div class="choices">
      ${evoOptions.map(c=>choiceTile(c, {size:'md', onclick:`App.doDigivolve('${c._uid}')`, note:`needs ${c.dp} DP`})).join('')}
      ${skipTile('SKIP', 'App.skipDigivolveStep()')}
    </div>`;
}

function renderDpSpeedDigivolveStep(el, active, dpTotal){
  const sc = findSpeedDigivolveCard(B.myHand);
  const opts = speedDigivolveOptions(active, B.myHand.filter(c=>c._uid!==sc._uid));
  const adv = digivolveAdvice(active, B.myHp, B.oppActive, opts.slice().sort((a,b)=>b.hp-a.hp)[0]);
  App._lastDigivolveAdvice = adv;
  el.innerHTML = `
    <h2>\u25B8 DP PHASE \u2014 STEP 3/3: SPEED DIGIVOLVE</h2>
    <div class="who-line"><div class="small-note">${sc.name} is in your hand \u2014 DP cost waived. Tap a target, or skip.</div></div>
    ${adviceHtml(adv, 'hold (skip) and keep '+sc.name+' for when you need the refill')}
    <div class="choices">
      ${opts.map(c=>choiceTile(c, {size:'md', onclick:`App.doSpeedDigivolve('${c._uid}')`, note:'no DP needed'})).join('')}
      ${skipTile('SKIP \u2014 keep the card', 'App.skipSpeedDigivolveStep()')}
    </div>`;
}

function renderDpDoneStep(el, active, dpTotal){
  el.innerHTML = `
    <h2>\u25B8 DP PHASE COMPLETE</h2>
    <div class="small-note">Active: <b>${active.name}</b> \u2014 banked DP: <b>${dpTotal}</b></div>
    <button class="btn" style="margin-top:12px" onclick="App.confirmDpDone()">CONTINUE \u2192</button>
  `;
}

function renderLog(){
  const el = document.getElementById('logList');
  const tools = `<div style="margin-bottom:6px"><button class="btn small secondary" onclick="App.exportLog()">EXPORT LOG (JSON)</button> <button class="btn small secondary" onclick="App.copyLog()">COPY JSON</button> <span class="small-note">${B.events.length} events recorded</span></div>`;
  el.innerHTML = tools + (B.log.map(e=>`<div class="log-entry"><span class="tag">R${e.round}</span>${e.text}</div>`).join('') || '<div class="small-note">No events yet.</div>');
}

function renderAll(){ renderHeader(); renderStatePanel(); renderPhase(); renderLog(); }
