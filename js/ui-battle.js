// ui-battle.js -- Battle tab rendering: header, state panel, setup / draw / entrance / DP phases, log.
// (Classic script: shares one global scope with the other js/*.js files; see index.html for load order.)

function hpBar(cur, max){
  const pct = max>0 ? Math.max(0,Math.min(100, Math.round(cur/max*100))) : 0;
  return `<div class="hp-bar"><div class="hp-bar-fill" style="width:${pct}%"></div></div>`;
}
function partnerBadge(card){
  return card && card.isPartner ? '<span class="badge" style="background:#008000;border-color:#000" title="Partner Digimon: can gain EXP, equip Digi-Parts, Armor Digivolve with a Digi-Egg">PARTNER</span>' : '';
}
function cardMiniPreview(card, hp){
  if(!card) return `<div class="small-note">Not chosen yet.</div>`;
  return `
    <div class="card-preview">
      <div class="name">${card.name} <span class="badge ${specClass(card.sp)}">${card.sp}</span> <span class="badge" style="background:#000080;border-color:#000">${card.lvl}</span> ${partnerBadge(card)}</div>
      <div>HP ${hp} / ${card.hp}</div>
      ${hpBar(hp, card.hp)}
      <div class="atk-grid">
        <div class="atk-box"><div class="lbl">CIRCLE</div><div class="val">${card.o}</div></div>
        <div class="atk-box"><div class="lbl">TRIANGLE</div><div class="val">${card.t}</div></div>
        <div class="atk-box"><div class="lbl">CROSS</div><div class="val">${card.x}</div></div>
      </div>
      <div class="xnote">X-effect: ${card.xt}</div>
    </div>`;
}

function renderHeader(){
  const el = document.getElementById('battleHeader');
  el.innerHTML = `
    <div class="flex-between">
      <div class="scoreboard">
        <div class="score-badge">YOU <b>${B.myScore}</b></div>
        <div class="score-badge">OPPONENT <b>${B.oppScore}</b></div>
        <div class="score-badge">ROUND <b>${B.round}</b></div>
        <div class="score-badge">TURN <b>${B.turnPlayer==='me'?'YOURS':"OPPONENT'S"}</b></div>
        <div class="score-badge">MY DP <b>${B.myDpTotal}</b></div>
        <div class="score-badge">OPP DP <b>${B.oppDpTotal}</b></div>
      </div>
      <button class="btn secondary small" onclick="App.newDuel()">RESET DUEL</button>
    </div>
    <div class="steps">
      ${['draw','entrance','dp','attack'].map(s=>{
        const cls = s===B.phase ? 'current' : '';
        return `<div class="step ${cls}">${s.toUpperCase()}</div>`;
      }).join('')}
    </div>
  `;
}

function renderStatePanel(){
  const el = document.getElementById('statePanel');
  const deck = getSelectedDeck();
  const remainingList = deck ? getRemainingDeckList() : [];
  const remainingTotal = remainingList.reduce((s,r)=>s+r.count,0);
  el.innerHTML = `
    <div class="row">
      <div class="col"><label>YOUR ACTIVE</label>${cardMiniPreview(B.myActive, B.myHp)}</div>
      <div class="col"><label>OPPONENT'S ACTIVE</label>${cardMiniPreview(B.oppActive, B.oppHp)}</div>
    </div>
    <div class="row">
      <div class="col">
        <label>YOUR HAND (add cards as you draw them — duplicates are fine, e.g. two Agumon)</label>
        ${deck ? `<div class="small-note">Using <b>${deck.name}</b> — ${remainingTotal} of ${deckTotalCount(deck.cards)} cards not yet drawn.
          <label style="display:inline;margin:0 0 0 10px"><input type="checkbox" id="handIgnoreDeckFilter" style="width:auto;vertical-align:middle"> search all cards, not just this deck</label></div>` : ''}
        <div class="search-box">
          <input id="handSearch" placeholder="Type a card name..." autocomplete="off">
          <div class="suggest-list" id="handSearch_list"></div>
        </div>
        <div class="hand-chips" id="handChips">
          ${B.myHand.map(c=>`<span class="chip selected" data-remove="${c._uid}">${c.name}${c.type==='option'?' <span class="small-note">(opt)</span>':''} ✕</span>`).join('')}
        </div>
      </div>
      <div class="col">
        <label>OPPONENT'S HAND (visible — keep this in sync as they draw/play)</label>
        <div class="search-box">
          <input id="oppHandSearch" placeholder="Type a card name..." autocomplete="off">
          <div class="suggest-list" id="oppHandSearch_list"></div>
        </div>
        <div class="hand-chips" id="oppHandChips">
          ${B.oppHand.map(c=>`<span class="chip selected" data-oppremove="${c._uid}">${c.name}${c.type==='option'?' <span class="small-note">(opt)</span>':''} ✕</span>`).join('')}
        </div>
      </div>
    </div>
  `;
  const ignoreFilterBox = document.getElementById('handIgnoreDeckFilter');
  wireSearchBox('handSearch', { onlyInDeck: !!(deck && ignoreFilterBox && !ignoreFilterBox.checked) }, (card)=>{
    if(B.myHand.length>=4){ alert('Hand is already at 4 cards.'); return; }
    B.myHand.push(withUid(card));
    if(deck){ B.deckUsedThisMatch[card.id] = (B.deckUsedThisMatch[card.id]||0) + 1; }
    logData('hand.add', {who:'me', card:{id:card.id, name:card.name}});
    logEvent(`You added ${card.name} to your hand (now: ${B.myHand.map(c=>c.name).join(', ')}).`);
    renderStatePanel();
    renderPhase();
  });
  if(ignoreFilterBox) ignoreFilterBox.addEventListener('change', renderStatePanel);
  wireSearchBox('oppHandSearch', {}, (card)=>{
    if(B.oppHand.length>=4){ alert("Opponent's hand is already at 4 cards."); return; }
    B.oppHand.push(withUid(card));
    logData('hand.add', {who:'opp', card:{id:card.id, name:card.name}});
    logEvent(`Opponent's hand: ${B.oppHand.map(c=>c.name).join(', ')}.`);
    renderStatePanel();
    renderPhase();
  });
  document.querySelectorAll('#handChips [data-remove]').forEach(chip=>{
    chip.addEventListener('click', ()=>{ const c = findInHand(B.myHand, chip.dataset.remove); removeFromHand(chip.dataset.remove); logData('hand.remove', {who:'me', card:c?{id:c.id, name:c.name}:null}); logEvent(`You removed ${c?c.name:'a card'} from your hand (now: ${B.myHand.map(x=>x.name).join(', ')||'empty'}).`); renderStatePanel(); renderPhase(); });
  });
  document.querySelectorAll('#oppHandChips [data-oppremove]').forEach(chip=>{
    chip.addEventListener('click', ()=>{ const c = findInHand(B.oppHand, chip.dataset.oppremove); removeFromOppHand(chip.dataset.oppremove); logData('hand.remove', {who:'opp', card:c?{id:c.id, name:c.name}:null}); logEvent(`Opponent's hand: ${B.oppHand.map(x=>x.name).join(', ')||'empty'}.`); renderStatePanel(); renderPhase(); });
  });
}

function wireSearchBox(inputId, opts, onSelect){
  const input = document.getElementById(inputId);
  const list = document.getElementById(inputId+'_list');
  if(!input || !list) return;
  input.addEventListener('input', ()=>{
    const results = searchCards(input.value, opts);
    if(!input.value.trim()){ list.classList.remove('open'); list.innerHTML=''; return; }
    list.innerHTML = results.map(c=>{
      const rem = getSelectedDeck() ? deckRemaining(c.id) : null;
      const typeLabel = c.type==='option' ? 'OPTION CARD' : (c.sp+' · '+c.lvl);
      return `<div class="suggest-item" data-id="${c.id}"><span class="tname">${c.name}</span><span class="ttype">${typeLabel}${rem!=null?' · '+rem+' left in deck':''}</span></div>`;
    }).join('') || '<div class="suggest-item">No matches</div>';
    list.classList.add('open');
    list.querySelectorAll('.suggest-item[data-id]').forEach(item=>{
      item.addEventListener('click', ()=>{
        const id = item.dataset.id;
        const card = ALL_CARDS.find(c=>String(c.id)===String(id));
        if(card) onSelect(card);
        input.value=''; list.classList.remove('open'); list.innerHTML='';
      });
    });
  });
  input.addEventListener('blur', ()=> setTimeout(()=>list.classList.remove('open'), 200));
}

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
    <h2>▸ MATCH OVER — ${won ? 'YOU WIN' : 'YOU LOSE'} ${B.myScore}–${B.oppScore}</h2>
    <div class="reason">${won ? 'Three KOs — the match is yours.' : 'The opponent reached three KOs.'} Export the log if you want it analysed, then start a new duel.</div>
    <button class="btn" style="margin-top:12px" onclick="App.newDuel()">NEW DUEL</button>
    <button class="btn secondary" style="margin-top:12px" onclick="App.exportLog()">EXPORT LOG (JSON)</button>
  `;
}

// The search box clears itself after a pick, so say what was picked in plain text instead of
// leaving an empty-looking field.
function revealStatus(card){
  return card ? `<span style="color:var(--nature)">✔ Applied: <b>${card.name}</b></span> — its effect is used when you resolve.` : 'Nothing entered yet — it will be treated as an unknown card with no effect.';
}

function renderDrawPhase(el){
  const isMe = B.turnPlayer==='me';
  el.innerHTML = `
    <h2>▸ PREP PHASE: DRAW (${isMe?'YOUR':"OPPONENT'S"} TURN)</h2>
    ${isMe ? `
      <div class="small-note">Draw back up to 4 cards and add them in the "Your Hand" box above. You can redraw your whole hand instead if you'd rather — just clear and re-add. Take your time; recommendations below won't appear until you move on.</div>
      <div class="small-note" style="margin-top:6px">Current hand size: <b>${B.myHand.length}</b> / 4</div>
    ` : `
      <div class="small-note">Opponent draws back up to 4 cards (their hand isn't tracked here — you'll enter what they reveal as we go).</div>
    `}
    <button class="btn" style="margin-top:14px" onclick="App.confirmDraw()">CONTINUE →</button>
  `;
}

function renderDeckSelectPhase(el){
  if(!anyDeckConfigured()){
    el.innerHTML = `
      <h2>▸ WHICH DECK?</h2>
      <div class="small-note">No decks are set up yet (see the Deck Builder tab), so hand suggestions won't be filtered or scored against deck contents this match. You can still play normally.</div>
      <button class="btn" style="margin-top:10px" onclick="App.skipDeckSelection()">CONTINUE →</button>
    `;
    return;
  }
  el.innerHTML = `
    <h2>▸ WHICH DECK ARE YOU USING?</h2>
    <div class="small-note">Selecting a deck lets the tool filter hand suggestions to cards actually in it, and score "play a random card" using what's really left in your deck.</div>
    ${[0,1,2].map(i=>{
      const d = DECKS[i];
      if(!d || deckTotalCount(d.cards)===0) return '';
      return `<div class="suggestion-rank">
        <span><b>${d.name}</b> — ${deckTotalCount(d.cards)} cards</span>
        <button class="btn small" onclick="App.selectDeckForMatch(${i})">USE THIS DECK</button>
      </div>`;
    }).join('')}
    <button class="btn secondary small" style="margin-top:10px" onclick="App.skipDeckSelection()">DON'T TRACK A DECK THIS MATCH</button>
  `;
}

function renderKickoffPhase(el){
  el.innerHTML = `
    <h2>▸ WHO GOES FIRST?</h2>
    <div class="small-note">Turn order is random in the real game (pick a face-down card). Tell the tool who won it.</div>
    <div class="row" style="margin-top:10px">
      <button class="btn" onclick="App.setKickoff('me')">I GO FIRST</button>
      <button class="btn secondary" onclick="App.setKickoff('opp')">OPPONENT GOES FIRST</button>
    </div>
  `;
}

function applyEntranceSelection(card){
  const adjusted = adjustForEntrance(card);
  document.getElementById('entranceInput').value = card.name;
  document.getElementById('entrancePreview').innerHTML = cardMiniPreview(adjusted, adjusted.hp) +
    (adjusted._entryPenalty ? '<div class="warn-box">Entered directly as '+card.lvl+' — HP and all attacks reduced to '+(adjusted._entryPenalty==='quarter'?'1/4 (Ultimate penalty)':'1/2 (Champion penalty)')+' of base.</div>' : '');
  document.getElementById('entranceConfirmBtn').disabled = false;
  App._entrancePicked = { raw: card, adjusted };
}

function renderEntrancePhase(el){
  const isMe = B.turnPlayer==='me';
  const oppKnown = isMe ? B.oppActive : null;
  const placeFc = cpuPlacementForecastNow();           // what the CPU is expected to enter with (null when the model is off)
  const useFc = isMe && !oppKnown && placeFc;
  const ranked = isMe ? rankEntranceCandidates(B.myHand, oppKnown, B.oppHp, B.myDpTotal, useFc ? placeFc : null) : [];
  const fcLine = placeFc ? placeFc.map(f=>`<b>${f.card.name}</b> ${fmtPct(f.p)}`).join(' \u00B7 ') : '';
  if(isMe) App._lastEntrance = ranked.map(r=>({uid:r.card._uid||r.card.id, id:r.card.id, name:r.card.name, heuristic:r.heuristic, score:r.matchupVal, key:r.matchupKey==null?null:Math.round(r.matchupKey), swing:r.matchupSwing, koMe:r.matchupKoMe, koOpp:r.matchupKoOpp, route:r.path}));

  el.innerHTML = `
    <h2>▸ PREP PHASE: ENTRANCE (${isMe?'YOUR':"OPPONENT'S"} TURN)</h2>
    <div class="small-note">Entering directly with a Champion or Ultimate (instead of digivolving up later) halves its HP and all three attacks.</div>
    ${placeFc && (useFc || !isMe) ? `<div class="cpu-box"><b>CPU entry forecast:</b> ${fcLine}<div class="small-note" style="margin-top:4px">From the game's own placement rule: a Partner card first, else its lowest-level Digimon, with ties broken by factors it can see and we can't (its remaining deck).</div>${!isMe ? `<div style="margin-top:6px">${placeFc.map(f=>`<button class="btn small secondary" onclick="App.pickForecastEntrance('${f.card._uid||f.card.id}')">IT ENTERED WITH ${f.card.name.toUpperCase()}</button>`).join(' ')}</div>` : ''}</div>` : ''}
    ${isMe ? `
      <label>RECOMMENDED PICKS FROM YOUR HAND ${oppKnown ? '(real matchup vs '+oppKnown.name+')' : (useFc ? '(matchup against the CPU\u2019s predicted entry)' : '(no opponent active known yet — heuristic ranking on HP/damage/effect quality)')}</label>
      ${ranked.length ? ranked.map((r,i)=>`
        <div class="suggestion-rank ${i===0?'top':''}">
          <span>
            <b>${r.card.name}</b>${r.card._entryPenalty?' ('+(r.card._entryPenalty==='quarter'?'1/4':'1/2')+' on entry)':''} — HP ${r.card.hp}, avg attack ${r.avgAtk}
            ${r.notes.length ? '<br><span class="small-note">'+r.notes.join(' ')+'</span>' : ''}
          </span>
          <span class="val">${r.matchupVal!==null ? fmtOutcome(r.matchupSwing, r.matchupKoMe, r.matchupKoOpp)+' worst-case' : 'score '+r.heuristic}</span>
          <button class="btn small secondary" onclick="App.pickEntrance('${r.card._uid||r.card.id}')">USE THIS</button>
        </div>`).join('') : '<div class="small-note">No Digimon cards in hand to enter with.</div>'}
    ` : ''}
    <label style="margin-top:14px">${isMe? 'OR SEARCH MANUALLY':"OPPONENT'S ACTIVE PICK"}</label>
    <div class="search-box"><input id="entranceInput" placeholder="Type a Digimon name..." autocomplete="off"><div class="suggest-list" id="entranceInput_list"></div></div>
    <div id="entrancePreview"></div>
    <button class="btn" style="margin-top:14px" id="entranceConfirmBtn" disabled onclick="App.confirmEntrance()">CONFIRM →</button>
  `;
  wireSearchBox('entranceInput', {type:'digimon'}, (card)=> applyEntranceSelection(card));
}

function renderDpPhase(el){
  const isMe = B.turnPlayer==='me';
  const active = activeFor(B.turnPlayer);
  const dpTotal = isMe ? B.myDpTotal : B.oppDpTotal;

  if(!isMe){
    const oppEvoPreview = active ? digivolveOptions(active, dpTotal, B.oppHand) : [];
    el.innerHTML = `
      <h2>▸ DP PHASE (OPPONENT'S TURN)</h2>
      <div class="small-note">Sacrificing for DP and digivolving in the same turn are both allowed together.</div>
      <label>DID THE OPPONENT SACRIFICE A CARD? (pick from their tracked hand)</label>
      <select id="oppSacSelect">
        <option value="">— none —</option>
        ${B.oppHand.filter(c=>c.type==='digimon').map(c=>`<option value="${c._uid}">${c.name} (+${c.pp||0} DP)</option>`).join('')}
      </select>
      <button class="btn small" style="margin-top:8px" onclick="App.doOppSacrifice()">CONFIRM SACRIFICE</button>
      <div class="small-note" style="margin-top:6px">If their hand isn't fully tracked yet, you can enter it manually instead:</div>
      <div class="search-box"><input id="oppSacInput" placeholder="Card name" autocomplete="off"><div class="suggest-list" id="oppSacInput_list"></div></div>
      <input type="number" id="oppSacAmount" placeholder="DP gained, if typing a name not in their tracked hand">
      ${oppEvoPreview.length ? `
        <h2 style="margin-top:16px">▸ WHAT THEY COULD DIGIVOLVE INTO (${dpTotal} DP banked)</h2>
        ${oppEvoPreview.map(c=>`
          <div class="suggestion-rank">
            <span><b>${c.name}</b> (${c.lvl}, needs ${c.dp} DP) — HP ${c.hp}, O ${c.o}/T ${c.t}/X ${c.x}</span>
            <button class="btn small secondary" onclick="App.doOppDigivolve('${c._uid}')">THEY DID THIS</button>
          </div>
        `).join('')}
      ` : `<h2 style="margin-top:16px">▸ DID OPPONENT DIGIVOLVE?</h2><div class="small-note">Nothing in their tracked hand is eligible at ${dpTotal} DP.</div>`}
      <label style="margin-top:10px">OR ENTER MANUALLY</label>
      <div class="search-box"><input id="oppEvoInput" placeholder="New form, if any" autocomplete="off"><div class="suggest-list" id="oppEvoInput_list"></div></div>
      <button class="btn" style="margin-top:16px" onclick="App.confirmDpDone()">CONTINUE →</button>
    `;
    wireSearchBox('oppSacInput', {}, (card)=>{
      document.getElementById('oppSacInput').value = card.name;
      document.getElementById('oppSacAmount').value = card.pp||0;
    });
    wireSearchBox('oppEvoInput', {type:'digimon'}, (card)=>{
      B.oppActive = Object.assign({}, card); B.oppHp = card.hp;
      removeFromOppHand(card.id);
      B.oppDpTotal = 0; B.oppDpCount = 0;
      document.getElementById('oppEvoInput').value = card.name;
      logEvent(`Opponent digivolved to ${card.name} (DP counter spent, reset to 0).`);
      logData('dp.digivolve', {who:'opp', via:'dp', to:cardBrief(card)});
    });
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
  el.innerHTML = `
    <h2>▸ DP PHASE — STEP 1/3: SACRIFICE</h2>
    <div class="small-note">Pick a card to sacrifice, or skip. Either choice moves you straight to the next step.</div>
    <label>SACRIFICE ADVISOR (ranked by DP gained vs. what you'd give up)</label>
    ${sacRanked.map((r,i)=>`
      <div class="suggestion-rank ${i===0?'top':''}">
        <span>${r.name}<br><span class="small-note">${r.note}</span></span>
        <button class="btn small secondary" onclick="App.doSacrifice('${r.id}')">${r.id?'SACRIFICE':'SKIP'}</button>
      </div>`).join('')}
  `;
}

function renderDpDigivolveStep(el, active, dpTotal){
  const evoOptions = digivolveOptions(active, dpTotal, B.myHand);
  const adv = digivolveAdvice(active, B.myHp, B.oppActive, evoOptions.slice().sort((a,b)=>b.hp-a.hp)[0]);
  App._lastDigivolveAdvice = adv;
  el.innerHTML = `
    <h2>▸ DP PHASE — STEP 2/3: DIGIVOLVE (banked DP: ${dpTotal})</h2>
    <div class="small-note">You can afford these. Pick one, or skip.</div>
    ${adviceHtml(adv, 'hold (skip)')}
    ${evoOptions.map(c=>`
      <div class="suggestion-rank">
        <span><b>${c.name}</b> (${c.lvl}, needs ${c.dp} DP) — HP ${c.hp}, O ${c.o}/T ${c.t}/X ${c.x}</span>
        <button class="btn small" onclick="App.doDigivolve('${c._uid}')">DIGIVOLVE</button>
      </div>`).join('')}
    <button class="btn secondary small" style="margin-top:10px" onclick="App.skipDigivolveStep()">SKIP</button>
  `;
}

function renderDpSpeedDigivolveStep(el, active, dpTotal){
  const sc = findSpeedDigivolveCard(B.myHand);
  const opts = speedDigivolveOptions(active, B.myHand.filter(c=>c._uid!==sc._uid));
  const adv = digivolveAdvice(active, B.myHp, B.oppActive, opts.slice().sort((a,b)=>b.hp-a.hp)[0]);
  App._lastDigivolveAdvice = adv;
  el.innerHTML = `
    <h2>▸ DP PHASE — STEP 3/3: SPEED DIGIVOLVE (${sc.name} in hand — DP cost waived)</h2>
    <div class="small-note">Pick a target, or skip.</div>
    ${adviceHtml(adv, 'hold (skip) and keep '+sc.name+' for when you need the refill')}
    ${opts.map(c=>`
      <div class="suggestion-rank">
        <span><b>${c.name}</b> (${c.lvl}) — HP ${c.hp}, O ${c.o}/T ${c.t}/X ${c.x}</span>
        <button class="btn small" onclick="App.doSpeedDigivolve('${c._uid}')">SPEED DIGIVOLVE</button>
      </div>`).join('')}
    <button class="btn secondary small" style="margin-top:10px" onclick="App.skipSpeedDigivolveStep()">SKIP</button>
  `;
}

function renderDpDoneStep(el, active, dpTotal){
  el.innerHTML = `
    <h2>▸ DP PHASE COMPLETE</h2>
    <div class="small-note">Active: <b>${active.name}</b> — banked DP: <b>${dpTotal}</b></div>
    <button class="btn" style="margin-top:12px" onclick="App.confirmDpDone()">CONTINUE →</button>
  `;
}


function renderLog(){
  const el = document.getElementById('logList');
  const tools = `<div style="margin-bottom:6px"><button class="btn small secondary" onclick="App.exportLog()">EXPORT LOG (JSON)</button> <button class="btn small secondary" onclick="App.copyLog()">COPY JSON</button> <span class="small-note">${B.events.length} events recorded</span></div>`;
  el.innerHTML = tools + (B.log.map(e=>`<div class="log-entry"><span class="tag">R${e.round}</span>${e.text}</div>`).join('') || '<div class="small-note">No events yet.</div>');
}

function renderAll(){ renderHeader(); renderStatePanel(); renderPhase(); renderLog(); }
