// ui-attack.js -- Battle tab rendering: the attack / support phase.
// (Classic script: shares one global scope with the other js/*.js files; see index.html for load order.)

// The CPU model switches the opponent weighting on while this phase renders; always switch it back off.
function renderAttackPhase(el){
  try{ renderAttackPhaseInner(el); } finally { applyCpuWeights(null); }
}

// Small box: the forecast plus what the model has learned about this opponent.
function cpuBoxHtml(title, odds, extra){
  const lab = {o:'Circle', t:'Triangle', x:'Cross'};
  const sel = (v)=> `<option value="" ${v==null?'selected':''}>auto (recommended)</option>` + [0,1,2].map(n=>`<option value="${n}" ${v===n?'selected':''}>${n}</option>`).join('');
  const learned = CPU_SETTINGS.enabled ? cpuBeliefText() : null;
  const names = Object.keys(CPU_BELIEFS).map(n=>`<option value="${n}">`).join('');
  return `
    <div class="cpu-box">
      ${CPU_SETTINGS.enabled && odds ? `<b>${title}</b> ${['o','t','x'].map(a=>`${lab[a]} <b>${fmtPct(odds[a])}</b>`).join(' \u00B7 ')}${extra||''}` : '<b>CPU model off</b> \u2014 assuming the opponent picks whatever is worst for you.'}
      ${CPU_SETTINGS.enabled ? `<div class="small-note" style="margin-top:4px">${learned || 'Each CPU opponent has hidden habits. The model learns them automatically after every bout \u2014 until then it averages over the possibilities, so the forecast sharpens as the match goes on.'}</div>` : ''}
      <details style="margin-top:6px"><summary class="small-note" style="cursor:pointer">CPU model options</summary>
        <div class="check-row"><input type="checkbox" id="cpuEnabled" ${CPU_SETTINGS.enabled?'checked':''} onchange="App.setCpuSetting('enabled', this.checked)"><label for="cpuEnabled">Predict the CPU opponent with the game\u2019s own AI logic (turn off when playing a person)</label></div>
        <div style="margin-top:6px"><label>OPPONENT NAME (optional)</label>
          <input list="oppNameList" value="${(B.oppName||'').replace(/"/g,'&quot;')}" placeholder="e.g. the arena opponent\u2019s name" onchange="App.setOppName(this.value)" style="max-width:260px">
          <datalist id="oppNameList">${names}</datalist>
          <button class="btn small secondary" onclick="App.resetCpuBelief()">FORGET WHAT WAS LEARNED</button>
          <div class="small-note">Optional: with a name, what the model learns about that opponent is remembered for your next match against it.</div>
        </div>
        <div class="grid3" style="margin-top:6px">
          <div><label>FORCE ATTACK STYLE</label><select onchange="App.setCpuSetting('attackStyle', this.value)">${sel(CPU_SETTINGS.attackStyle)}</select></div>
          <div><label>FORCE SUPPORT STYLE</label><select onchange="App.setCpuSetting('supportStyle', this.value)">${sel(CPU_SETTINGS.supportStyle)}</select></div>
        </div>
        <div class="small-note" style="margin-top:4px">Leave both on auto unless you know better.</div>
      </details>
    </div>`;
}

function renderAttackPhaseInner(el){
  if(!B.myActive || !B.oppActive){ el.innerHTML = '<div class="small-note">Missing active Digimon on one side — this phase should not be reachable yet.</div>'; return; }
  const iAmTurnPlayer = B.turnPlayer==='me';
  const cpuPrior = cpuForecastNow();     // P(CPU attack), or null when the model is off

  if(B.atkStep==='pick'){
    applyCpuWeights(cpuPrior);
    const grid = computeMatrix(B.myActive, B.oppActive, B.myHp, B.oppHp, [], 0, iAmTurnPlayer);
    const rec = maximin(grid);
    const koOddsOpp = cpuPrior ? ['o','t','x'].reduce((s,b)=>s + cpuPrior[b]*(grid[rec.best][b].koOpp?1:0), 0) : null;
    const koOddsMe  = cpuPrior ? ['o','t','x'].reduce((s,b)=>s + cpuPrior[b]*(grid[rec.best][b].koMe?1:0), 0) : null;
    App._lastAttackRec = {best:rec.best, worst:rec.bestVal, mean:Math.round(rec.bestMean), swing:rec.bestSwing, koMe:rec.bestKoMe, koOpp:rec.bestKoOpp, grid:gridBrief(grid), cpuForecast:cpuPrior ? {o:cpuPrior.o, t:cpuPrior.t, x:cpuPrior.x} : null, cpuSettings:{enabled:CPU_SETTINGS.enabled, attackStyle:CPU_SETTINGS.attackStyle, supportStyle:CPU_SETTINGS.supportStyle}};
    const labels = {o:'Circle',t:'Triangle',x:'Cross'};
    let matrixHtml = '<table class="matrix"><tr><th>You \u2193 / Foe \u2192</th><th>Circle</th><th>Triangle</th><th>Cross</th></tr>';
    ['o','t','x'].forEach(a=>{
      matrixHtml += `<tr><th>${labels[a]}</th>`;
      ['o','t','x'].forEach(b=>{
        const cell = grid[a][b];
        const cls = (a===rec.best?'best':'') + (cell.koOpp?' ko':'');
        matrixHtml += `<td class="${cls}">${cell.myDmg} dealt${cell.koOpp?' (KO!)':''}<br><span class="small-note">take ${cell.oppDmg}${cell.koMe?' (you would be KO\u2019d)':''}</span></td>`;
      });
      matrixHtml += '</tr>';
    });
    matrixHtml += '</table>';
    el.innerHTML = `
      <h2>▸ ATTACK PHASE — CHOOSE YOUR ATTACK (BLIND)</h2>
      <div class="small-note">${iAmTurnPlayer?'It is your turn — you attack first by default, unless the opponent\u2019s card steals it.':'It is the opponent\u2019s turn — they attack first by default, unless your card steals it.'}</div>
      <div class="rec">
        <div class="headline">Recommended: ${labels[rec.best]}</div>
        <div class="reason">${cpuPrior
          ? `Expected score against the CPU\u2019s likely attacks: <b>${rec.bestMean>=0?'+':''}${Math.round(rec.bestMean)}</b> (KO them ${fmtPct(koOddsOpp)}, you ${fmtPct(koOddsMe)}); worst case among the attacks it can pick: <b>${fmtOutcome(rec.bestSwing, rec.bestKoMe, rec.bestKoOpp)}</b>.`
          : `Worst-case net HP swing assuming they play optimally: <b>${fmtOutcome(rec.bestSwing, rec.bestKoMe, rec.bestKoOpp)}</b>.`} KOs count extra, more the closer either side is to 3.</div>
      </div>
      ${cpuBoxHtml('CPU attack forecast:', cpuPrior)}
      ${matrixHtml}
      <label style="margin-top:14px">LOCK IN YOUR ATTACK</label>
      <select id="myAtkPick"><option value="o" ${rec.best==='o'?'selected':''}>Circle</option><option value="t" ${rec.best==='t'?'selected':''}>Triangle</option><option value="x" ${rec.best==='x'?'selected':''}>Cross</option></select>
      <button class="btn" style="margin-top:10px" onclick="App.lockMyAttack()">LOCK IT IN →</button>
    `;
    return;
  }

  if(B.atkStep==='awaitOppSupport'){
    el.innerHTML = `
      <h2>▸ SUPPORT PHASE — OPPONENT REVEALS FIRST</h2>
      <div class="small-note">It's your turn, so the opponent (non-turn player) commits their support first. Pick what they played from their tracked hand (or leave as none). This can be a tell for their attack.</div>
      <select id="oppSupportRevealSelect">
        <option value="">— none —</option>
        <option value="__random__">— unknown / random card from their deck —</option>
        ${B.oppHand.map(c=>`<option value="${c._uid}">${c.name}${c.type==='option'?' (option)':''}</option>`).join('')}
      </select>
      <div class="small-note" style="margin-top:8px">Not in their tracked hand? Enter manually:</div>
      <div class="search-box"><input id="oppSupportRevealInput" placeholder="Card name" autocomplete="off"><div class="suggest-list" id="oppSupportRevealInput_list"></div></div>
      <button class="btn" style="margin-top:14px" onclick="App.confirmOppSupportReveal()">CONTINUE →</button>
    `;
    wireSearchBox('oppSupportRevealInput', {}, (card)=>{
      document.getElementById('oppSupportRevealInput').value = card.name;
      App._pendingOppSupportCard = card;
      document.getElementById('oppSupportRevealSelect').value = '';
    });
    return;
  }

  if(B.atkStep==='myReactiveSupport'){
    const oppTags = B.oppSupportRevealed ? parseEffectTags(effectText(B.oppSupportRevealed), B.oppSupportRevealed) : [];
    const seenSupport = B.oppSupportRevealed;
    const cpuPost = cpuPrior ? ((seenSupport && seenSupport.type==='unknown') ? cpuPrior : cpuAttackPosterior(seenSupport||null, B.myLockedAtk, null)) : null;
    applyCpuWeights(cpuPost);
    const ranked = rankSupportOptions(B.myActive, B.oppActive, B.myHp, B.oppHp, B.myLockedAtk, B.myHand, oppTags, 0, iAmTurnPlayer);
    const cpuReactNote = cpuPost ? cpuBoxHtml('Given the support it just played, the CPU\u2019s attack odds:', cpuPost) : '';
    const redirectTag = oppTags.find(t=>t.type==='redirectOtherAttackValue');
    const redirectWarning = redirectTag ? `<div class="warn-box">${B.oppSupportRevealed.name} redirects your locked ${B.myLockedAtk.toUpperCase()} to use <b>${redirectTag.map[B.myLockedAtk].toUpperCase()}'s damage number</b> instead. Any support you pick that boosts/doubles "${B.myLockedAtk.toUpperCase()}" still applies — it checks which button you pressed, not which number came out — so it's scored against the redirected value below, not wasted.</div>` : '';
    const randomEv = getSelectedDeck() ? randomCardExpectedValue(B.myActive, B.oppActive, B.myHp, B.oppHp, B.myLockedAtk, oppTags, 0, iAmTurnPlayer) : null;
    const combined = ranked.map(r=>({id:r.id, name:r.name, val:r.cpu?r.mean:r.worst, key:r.key, swing:r.swing, koMe:r.cpu?false:r.koMe, koOpp:r.cpu?false:r.koOpp, partial:r.partial, note:r.cpu?`vs the CPU model: KO them ${fmtPct(r.pKoOpp)}, you ${fmtPct(r.pKoMe)}`:null}));
    if(randomEv){
      combined.push({id:'__random__', name:'Play a random card from my deck', val:randomEv.ev, key:randomEv.key, swing:randomEv.evSwing, note:`Expected value across the ${randomEv.poolSize} cards still unaccounted for in your tracked deck.${randomEv.koMeShare>0 ? ' In '+Math.round(randomEv.koMeShare*100)+'% of those draws the worst case gets you KO\u2019d.' : ''}`, approx:true});
    } else {
      combined.push({id:'__random__', name:'Play a random card from my deck', val:null, note:"Unknown effect — can't be scored (select a deck to get a real estimate here)."});
    }
    combined.sort((a,b)=>(b.key==null?-1e12:b.key)-(a.key==null?-1e12:a.key));
    App._lastSupport = combined.map(r=>({id:r.id, name:r.name, score:r.val, swing:r.swing, koMe:r.koMe, koOpp:r.koOpp, partial:r.partial}));
    el.innerHTML = `
      <h2>▸ YOUR SUPPORT (REACTING)</h2>
      <div class="small-note">You locked ${B.myLockedAtk.toUpperCase()}. Opponent's support: <b>${B.oppSupportRevealed?B.oppSupportRevealed.name:'none'}</b>. Ranked by worst-case outcome against their 3 possible attacks:</div>
      ${redirectWarning}
      ${cpuReactNote}
      ${combined.map((r,i)=>`
        <div class="suggestion-rank ${i===0?'top':''}">
          <span>${r.name}${partialMark(r.partial)}${r.note?'<br><span class="small-note">'+r.note+'</span>':''}</span>
          ${r.val!=null ? `<span class="val">${fmtOutcome(r.swing, r.koMe, r.koOpp, r.approx)}</span>` : ''}
          <button class="btn small secondary" onclick="App.pickMySupport('${r.id}')">USE</button>
        </div>`).join('')}
    `;
    return;
  }

  if(B.atkStep==='myBlindSupport'){
    const ranked = cpuPrior ? rankSupportOptionsCpu(B.myActive, B.oppActive, B.myHp, B.oppHp, B.myLockedAtk, B.myHand, iAmTurnPlayer, cpuPrior)
                            : rankSupportOptionsOpenInfo(B.myActive, B.oppActive, B.myHp, B.oppHp, B.myLockedAtk, B.myHand, B.oppHand, iAmTurnPlayer);
    const cpuBlindNote = cpuPrior ? cpuBoxHtml('CPU attack forecast:', cpuPrior, '<br><span class="small-note">Each option is scored against the support card the CPU\u2019s own logic would answer it with (it sees what you commit).</span>') : '';
    const oppPossibleSets = [[]].concat(B.oppHand.map(c=>parseEffectTags(effectText(c), c)));
    const randomEv = getSelectedDeck() ? randomCardExpectedValue(B.myActive, B.oppActive, B.myHp, B.oppHp, B.myLockedAtk, oppPossibleSets, 0, iAmTurnPlayer) : null;
    const combined = ranked.map(r=>({id:r.id, name:r.name, val:r.cpu?r.mean:r.worst, key:r.key, swing:r.swing, koMe:r.cpu?false:r.koMe, koOpp:r.cpu?false:r.koOpp, partial:r.partial, note:r.cpu?`vs the CPU model: KO them ${fmtPct(r.pKoOpp)}, you ${fmtPct(r.pKoMe)}`:null}));
    if(randomEv){
      combined.push({id:'__random__', name:'Play a random card from my deck', val:randomEv.ev, key:randomEv.key, swing:randomEv.evSwing, note:`Expected value across the ${randomEv.poolSize} cards still unaccounted for in your tracked deck.${randomEv.koMeShare>0 ? ' In '+Math.round(randomEv.koMeShare*100)+'% of those draws the worst case gets you KO\u2019d.' : ''}`, approx:true});
    } else {
      combined.push({id:'__random__', name:'Play a random card from my deck', val:null, note:"Unknown effect — can't be scored (select a deck to get a real estimate here)."});
    }
    combined.sort((a,b)=>(b.key==null?-1e12:b.key)-(a.key==null?-1e12:a.key));
    App._lastSupport = combined.map(r=>({id:r.id, name:r.name, score:r.val, swing:r.swing, koMe:r.koMe, koOpp:r.koOpp, partial:r.partial}));
    el.innerHTML = `
      <h2>▸ YOUR SUPPORT (COMMITTING BLIND)</h2>
      <div class="small-note">It's the opponent's turn, so you (non-turn player) must commit support first. You locked ${B.myLockedAtk.toUpperCase()}. Since their hand is visible, this is the true worst case across all 3 of their attacks and every support card actually in their hand (${B.oppHand.length} tracked) — not a guess.</div>
      ${cpuBlindNote}
      <div id="rankedSupportList">
        ${combined.map((r,i)=>`
          <div class="suggestion-rank ${i===0?'top':''}">
            <span>${r.name}${partialMark(r.partial)}${r.note?'<br><span class="small-note">'+r.note+'</span>':''}</span>
            ${r.val!=null ? `<span class="val">${fmtOutcome(r.swing, r.koMe, r.koOpp, r.approx)}</span>` : ''}
            <button class="btn small secondary" onclick="App.pickMySupport('${r.id}')">USE</button>
          </div>`).join('')}
      </div>
      ${B.oppHand.length===0 ? '<div class="warn-box">Opponent\u2019s tracked hand is empty — if that\u2019s not actually true, add their cards in the panel above before trusting this ranking.</div>' : ''}
    `;
    return;
  }

  if(B.atkStep==='awaitOppSupportInfo'){
    el.innerHTML = `
      <h2>▸ OPPONENT REACTS</h2>
      <div class="small-note">You committed ${B.mySupportChoiceId==='__random__' ? 'a random card from your deck' : (B.mySupportChoiceId ? (findInHand(B.myHand, B.mySupportChoiceId)||{}).name : 'no support')}. The opponent (turn player) now sees that and picks their support. What did they play?</div>
      <select id="oppSupportRevealSelect2">
        <option value="">— none —</option>
        <option value="__random__">— unknown / random card from their deck —</option>
        ${B.oppHand.map(c=>`<option value="${c._uid}">${c.name}${c.type==='option'?' (option)':''}</option>`).join('')}
      </select>
      <div class="small-note" style="margin-top:8px">Not in their tracked hand? Enter manually:</div>
      <div class="search-box"><input id="oppSupportRevealInput2" placeholder="Card name" autocomplete="off"><div class="suggest-list" id="oppSupportRevealInput2_list"></div></div>
      <button class="btn" style="margin-top:14px" onclick="App.confirmOppSupportInfo()">CONTINUE →</button>
    `;
    wireSearchBox('oppSupportRevealInput2', {}, (card)=>{
      document.getElementById('oppSupportRevealInput2').value = card.name;
      App._pendingOppSupportCard = card;
      document.getElementById('oppSupportRevealSelect2').value = '';
    });
    return;
  }

  if(B.atkStep==='resolve'){
    const mySupportCard = (B.mySupportChoiceId && B.mySupportChoiceId!=='__random__') ? findInHand(B.myHand, B.mySupportChoiceId) : null;
    const myWasRandom = B.mySupportChoiceId==='__random__';
    const oppWasRandom = B.oppSupportRevealed && B.oppSupportRevealed.type==='unknown';
    el.innerHTML = `
      <h2>▸ RESOLVE — WHAT ACTUALLY HAPPENED</h2>
      <div class="small-note">You attacked <b>${B.myLockedAtk.toUpperCase()}</b>${mySupportCard?' with support '+mySupportCard.name:(myWasRandom?' with a random card':'')}. What did the opponent attack with?</div>
      <select id="oppAtkFinal">
        <option value="o">Circle</option><option value="t">Triangle</option><option value="x">Cross</option>
        <option value="__unknown__">Don't know — I KO'd them before they could act</option>
      </select>
      ${myWasRandom ? `
        <label style="margin-top:12px">YOUR RANDOM CARD WAS REVEALED AS (if you know now)</label>
        <div class="search-box"><input id="myRandomReveal" placeholder="Card name, if revealed" autocomplete="off"><div class="suggest-list" id="myRandomReveal_list"></div></div>
        <div class="small-note" id="myRandomRevealStatus" style="margin-top:4px">${revealStatus(App._myRandomRevealCard)}</div>
      ` : ''}
      ${oppWasRandom ? `
        <label style="margin-top:12px">OPPONENT'S RANDOM CARD WAS REVEALED AS (if you know now)</label>
        <div class="search-box"><input id="oppRandomReveal" placeholder="Card name, if revealed" autocomplete="off"><div class="suggest-list" id="oppRandomReveal_list"></div></div>
        <div class="small-note" id="oppRandomRevealStatus" style="margin-top:4px">${revealStatus(App._oppRandomRevealCard)}</div>
      ` : ''}
      <button class="btn" style="margin-top:14px" onclick="App.resolveTurn()">RESOLVE TURN</button>
    `;
    if(myWasRandom) wireSearchBox('myRandomReveal', {}, (card)=>{
      App._myRandomRevealCard = card;
      document.getElementById('myRandomRevealStatus').innerHTML = revealStatus(card);
      logData('random.revealed', {who:'me', card:{id:card.id, name:card.name}});
    });
    if(oppWasRandom) wireSearchBox('oppRandomReveal', {}, (card)=>{
      App._oppRandomRevealCard = card;
      document.getElementById('oppRandomRevealStatus').innerHTML = revealStatus(card);
      logData('random.revealed', {who:'opp', card:{id:card.id, name:card.name}});
    });
    return;
  }
}
