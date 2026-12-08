// ui-attack.js -- Battle tab rendering: the attack / support phase.
// Attacks are big PlayStation-style buttons; support cards are card faces you tap. The CPU model's forecast is
// shown as odds on the buttons / cards. Nothing here needs typing.
// (Classic script: shares one global scope with the other js/*.js files; see index.html for load order.)

// The CPU model switches the opponent weighting on while this phase renders; always switch it back off.
function renderAttackPhase(el){
  try{ renderAttackPhaseInner(el); } finally { applyCpuWeights(null); }
}

// ---- the CPU forecast box ------------------------------------------------------------------------------------------
const chipBtn = (on, onclick, label, title)=> `<button class="pk-chip${on?' on':''}" onclick="${onclick}" title="${title||''}">${label}</button>`;
function styleChips(label, key){
  const cur = CPU_SETTINGS[key];
  return `<div class="pk-group"><span>${label}</span>${chipBtn(cur==null, `App.setCpuSetting('${key}','')`, 'auto')}${[0,1,2].map(n=>chipBtn(cur===n, `App.setCpuSetting('${key}','${n}')`, n)).join('')}</div>`;
}
// title/odds: a forecast {o,t,x}; shown as the opponent's three attack buttons with their chances
function cpuBoxHtml(title, odds, extra){
  const learned = CPU_SETTINGS.enabled ? cpuBeliefText() : null;
  const known = Object.keys(CPU_BELIEFS);
  const strip = (CPU_SETTINGS.enabled && odds && B.oppActive)
    ? `<div class="atk-row static" style="margin:6px 0 2px">${['o','t','x'].map(k=>attackButton(k, {value:B.oppActive[k], sub:k==='x' ? xtShort(B.oppActive.xt) : '', odds:odds[k]})).join('')}</div>` : '';
  return `
    <div class="cpu-box">
      ${CPU_SETTINGS.enabled && odds ? `<b>${title}</b>${extra||''}${strip}` : '<b>CPU model off</b> \u2014 assuming the opponent picks whatever is worst for you.'}
      ${CPU_SETTINGS.enabled ? `<div class="small-note" style="margin-top:4px">${learned || 'Each CPU opponent has hidden habits. The model learns them by itself after every bout \u2014 until then it averages over the possibilities, so the forecast sharpens as the match goes on.'}</div>` : ''}
      <details style="margin-top:6px"><summary class="small-note" style="cursor:pointer">CPU model options</summary>
        <div class="pk-group" style="margin-top:6px">${chipBtn(CPU_SETTINGS.enabled, `App.setCpuSetting('enabled', ${!CPU_SETTINGS.enabled})`, CPU_SETTINGS.enabled ? 'Predicting the CPU: ON' : 'Predicting the CPU: OFF', 'Turn off when playing a person')}</div>
        <div class="small-note" style="margin:4px 0">Optional: name this opponent so the model remembers what it learned for your next match against them.</div>
        <div class="pk-group" style="flex-wrap:wrap">${known.map(n=>chipBtn(cpuBeliefKey()===n, `App.setOppName('${n.replace(/'/g,"\\'")}')`, n)).join('')}
          <input id="oppNameInput" value="${(B.oppName||'').replace(/"/g,'&quot;')}" placeholder="new name\u2026" style="width:130px" onchange="App.setOppName(this.value)">
          <button class="btn small secondary" onclick="App.resetCpuBelief()">FORGET WHAT WAS LEARNED</button></div>
        <div style="display:flex;gap:14px;flex-wrap:wrap;margin-top:8px">${styleChips('FORCE ATTACK STYLE','attackStyle')}${styleChips('SUPPORT STYLE','supportStyle')}${styleChips('ENTRY STYLE','placeStyle')}</div>
        <div class="small-note" style="margin-top:4px">Leave the styles on auto unless you know better.</div>
      </details>
    </div>`;
}

// ---- support choices (cards you tap) ------------------------------------------------------------------------------
// One row of ranked support options: each is a card with its score and note, plus "no support" and the random draw.
function supportChoicesHtml(combined){
  const best = combined.length ? combined[0] : null;
  return `<div class="choices">${combined.map((r,i)=>{
    const top = i===0, score = r.val!=null ? fmtOutcome(r.swing, r.koMe, r.koOpp, r.approx) : '';
    const note = (partialMark(r.partial)||'') + (r.note ? (partialMark(r.partial)?' ':'')+r.note : '');
    if(r.id==='__random__'){
      return `<div class="choice${top?' top':''}"><button class="skip-btn" onclick="App.pickMySupport('__random__')" style="${top?'outline:3px solid #ffd84a':''}"><img src="img/cardback.png" alt="" style="width:46px;image-rendering:pixelated">${top?'\u2605 ':''}PLAY A RANDOM CARD</button><div class="ch-score">${score}</div><div class="ch-note">${note}</div></div>`;
    }
    if(!r.id){
      return `<div class="choice${top?' top':''}"><button class="skip-btn" onclick="App.pickMySupport('')" style="${top?'outline:3px solid #ffd84a':''}"><span class="big">\u2205</span>${top?'\u2605 BEST: ':''}NO SUPPORT</button><div class="ch-score">${score}</div><div class="ch-note">${note}</div></div>`;
    }
    const c = findInHand(B.myHand, r.id);
    return c ? choiceTile(c, {size:'md', top, onclick:`App.pickMySupport('${r.id}')`, score, note}) : '';
  }).join('')}</div>`;
}
// What did the opponent play? their hand as cards (with the CPU model's odds), plus none / random / other.
function oppSupportChoicesHtml(cb, odds){
  const badge = p => (p!=null && p>0.005) ? fmtPct(p) : null;
  return `<div class="choices">
    ${B.oppHand.map(c=>`<div class="choice">${cardFace(c, {size:'sm', onclick:`App.${cb}('${c._uid}')`, badge:badge(odds && odds.byUid.get(c._uid||c.id))})}<div class="ch-note">tap if they played this</div></div>`).join('')}
    <div class="choice"><button class="skip-btn" onclick="App.${cb}('')"><span class="big">\u2205</span>NO SUPPORT${odds && badge(odds.none) ? `<span class="chip-note">${fmtPct(odds.none)}</span>` : ''}</button></div>
    <div class="choice"><button class="skip-btn" onclick="App.${cb}('__random__')"><img src="img/cardback.png" alt="" style="width:34px;image-rendering:pixelated">A RANDOM DRAW${odds && badge(odds.gamble) ? `<span class="chip-note">${fmtPct(odds.gamble)}</span>` : ''}</button></div>
    <div class="choice"><button class="skip-btn" onclick="App.pickOtherOppSupport('${cb}')"><span class="big">\uFF0B</span>A card not in their hand\u2026</button></div>
  </div>`;
}
function ensureCombinedSupport(ranked, randomEv, cpuMode){
  const combined = ranked.map(r=>({id:r.id, name:r.name, val:r.cpu?r.mean:r.worst, key:r.key, swing:r.swing, koMe:r.cpu?false:r.koMe, koOpp:r.cpu?false:r.koOpp, partial:r.partial,
    note:r.cpu ? `vs the CPU model: KO them ${fmtPct(r.pKoOpp)}, you ${fmtPct(r.pKoMe)}` : null}));
  if(randomEv){
    combined.push({id:'__random__', name:'Play a random card from my deck', val:randomEv.ev, key:randomEv.key, swing:randomEv.evSwing,
      note:`Expected value across the ${randomEv.poolSize} cards still unaccounted for in your tracked deck.${randomEv.koMeShare>0 ? ' In '+Math.round(randomEv.koMeShare*100)+'% of those draws the worst case gets you KO\u2019d.' : ''}`, approx:true});
  } else {
    combined.push({id:'__random__', name:'Play a random card from my deck', val:null, note:'Unknown effect \u2014 can\u2019t be scored (select a deck to get a real estimate here).'});
  }
  combined.sort((a,b)=>(b.key==null?-1e12:b.key)-(a.key==null?-1e12:a.key));
  App._lastSupport = combined.map(r=>({id:r.id, name:r.name, score:r.val, swing:r.swing, koMe:r.koMe, koOpp:r.koOpp, partial:r.partial}));
  return combined;
}

function renderAttackPhaseInner(el){
  if(!B.myActive || !B.oppActive){ el.innerHTML = '<div class="small-note">Missing active Digimon on one side \u2014 this phase should not be reachable yet.</div>'; return; }
  const iAmTurnPlayer = B.turnPlayer==='me';
  const cpuPrior = cpuForecastNow();     // P(CPU attack), or null when the model is off
  const nm = {o:'Circle', t:'Triangle', x:'Cross'};

  // ---- 1. choose and lock my attack ---------------------------------------------------------------------------------
  if(B.atkStep==='pick'){
    applyCpuWeights(cpuPrior);
    const grid = computeMatrix(B.myActive, B.oppActive, B.myHp, B.oppHp, [], 0, iAmTurnPlayer);
    const rec = maximin(grid);
    const koOddsOpp = cpuPrior ? ['o','t','x'].reduce((s,b)=>s + cpuPrior[b]*(grid[rec.best][b].koOpp?1:0), 0) : null;
    const koOddsMe  = cpuPrior ? ['o','t','x'].reduce((s,b)=>s + cpuPrior[b]*(grid[rec.best][b].koMe?1:0), 0) : null;
    App._lastAttackRec = {best:rec.best, worst:rec.bestVal, mean:Math.round(rec.bestMean), swing:rec.bestSwing, koMe:rec.bestKoMe, koOpp:rec.bestKoOpp, grid:gridBrief(grid), cpuForecast:cpuPrior ? {o:cpuPrior.o, t:cpuPrior.t, x:cpuPrior.x} : null, cpuSettings:{enabled:CPU_SETTINGS.enabled, attackStyle:CPU_SETTINGS.attackStyle, supportStyle:CPU_SETTINGS.supportStyle}};
    let matrixHtml = '<table class="matrix"><tr><th>You \u2193 / Foe \u2192</th><th>Circle</th><th>Triangle</th><th>Cross</th></tr>';
    ['o','t','x'].forEach(a=>{
      matrixHtml += `<tr><th>${nm[a]}</th>`;
      ['o','t','x'].forEach(b=>{
        const cell = grid[a][b];
        matrixHtml += `<td class="${(a===rec.best?'best':'') + (cell.koOpp?' ko':'')}">${cell.myDmg} dealt${cell.koOpp?' (KO!)':''}<br><span class="small-note">take ${cell.oppDmg}${cell.koMe?' (you would be KO\u2019d)':''}</span></td>`;
      });
      matrixHtml += '</tr>';
    });
    matrixHtml += '</table>';
    el.innerHTML = `
      <h2>\u25B8 ATTACK PHASE \u2014 CHOOSE YOUR ATTACK (BLIND)</h2>
      <div class="small-note">${iAmTurnPlayer?'It is your turn \u2014 you attack first by default, unless the opponent\u2019s card steals it.':'It is the opponent\u2019s turn \u2014 they attack first by default, unless your card steals it.'}</div>
      ${cpuBoxHtml('What the CPU is likely to attack with:', cpuPrior)}
      <label style="margin-top:12px">YOUR ATTACK \u2014 tap to lock it in</label>
      <div class="atk-row">${['o','t','x'].map(k=>attackButton(k, {
          value:B.myActive[k], rec:k===rec.best, onclick:`App.lockMyAttack('${k}')`,
          sub:(k==='x' && xtShort(B.myActive.xt) ? xtShort(B.myActive.xt)+' \u00B7 ' : '') + fmtOutcome(rec.rows[k].swing, rec.rows[k].koMe, rec.rows[k].koOpp)
        })).join('')}</div>
      <div class="reason">${cpuPrior
        ? `Expected score against the CPU\u2019s likely attacks: <b>${rec.bestMean>=0?'+':''}${Math.round(rec.bestMean)}</b> (KO them ${fmtPct(koOddsOpp)}, you ${fmtPct(koOddsMe)}); worst case among the attacks it can pick: <b>${fmtOutcome(rec.bestSwing, rec.bestKoMe, rec.bestKoOpp)}</b>.`
        : `Worst-case net HP swing assuming they play optimally: <b>${fmtOutcome(rec.bestSwing, rec.bestKoMe, rec.bestKoOpp)}</b>.`} KOs count extra, more the closer either side is to 3.</div>
      <details style="margin-top:8px"><summary class="small-note" style="cursor:pointer">Show the full matchup table</summary>${matrixHtml}</details>
    `;
    return;
  }

  // ---- 2. (my turn) the opponent commits support first: what did it play? -----------------------------------------
  if(B.atkStep==='awaitOppSupport'){
    const odds = cpuPrior ? cpuSupportOdds(B.myLockedAtk, null) : null;
    el.innerHTML = `
      <h2>\u25B8 SUPPORT PHASE \u2014 OPPONENT REVEALS FIRST</h2>
      <div class="small-note">It\u2019s your turn, so the opponent (non-turn player) commits their support first. Tap what they played${odds ? ' \u2014 the percentages are what the CPU model expected' : ''}. This can be a tell for their attack.</div>
      ${oppSupportChoicesHtml('confirmOppSupportReveal', odds)}
    `;
    return;
  }

  // ---- 3. (my turn) I react to what it played ------------------------------------------------------------------------
  if(B.atkStep==='myReactiveSupport'){
    const oppTags = B.oppSupportRevealed ? parseEffectTags(effectText(B.oppSupportRevealed), B.oppSupportRevealed) : [];
    const seenSupport = B.oppSupportRevealed;
    const cpuPost = cpuPrior ? ((seenSupport && seenSupport.type==='unknown') ? cpuPrior : cpuAttackPosterior(seenSupport||null, B.myLockedAtk, null)) : null;
    applyCpuWeights(cpuPost);
    const ranked = rankSupportOptions(B.myActive, B.oppActive, B.myHp, B.oppHp, B.myLockedAtk, B.myHand, oppTags, 0, iAmTurnPlayer);
    const redirectTag = oppTags.find(t=>t.type==='redirectOtherAttackValue');
    const redirectWarning = redirectTag ? `<div class="warn-box">${B.oppSupportRevealed.name} redirects your locked ${B.myLockedAtk.toUpperCase()} to use <b>${redirectTag.map[B.myLockedAtk].toUpperCase()}'s damage number</b> instead. Any support you pick that boosts/doubles "${B.myLockedAtk.toUpperCase()}" still applies \u2014 it checks which button you pressed, not which number came out \u2014 so it's scored against the redirected value below, not wasted.</div>` : '';
    const randomEv = getSelectedDeck() ? randomCardExpectedValue(B.myActive, B.oppActive, B.myHp, B.oppHp, B.myLockedAtk, oppTags, 0, iAmTurnPlayer) : null;
    const combined = ensureCombinedSupport(ranked, randomEv);
    el.innerHTML = `
      <h2>\u25B8 YOUR SUPPORT (REACTING)</h2>
      <div class="who-line"><div class="small-note">You locked <b>${nm[B.myLockedAtk]}</b>. Opponent\u2019s support: <b>${B.oppSupportRevealed ? B.oppSupportRevealed.name : 'none'}</b>. Tap your pick \u2014 ranked against their 3 possible attacks.</div></div>
      ${B.oppSupportRevealed && B.oppSupportRevealed.type!=='unknown' ? `<div class="who-line">${cardFace(B.oppSupportRevealed, {size:'sm'})}</div>` : ''}
      ${redirectWarning}
      ${cpuPost ? cpuBoxHtml('Given the support it just played, the CPU\u2019s attack odds:', cpuPost) : ''}
      ${supportChoicesHtml(combined)}
    `;
    return;
  }

  // ---- 4. (opponent's turn) I commit support first, blind ----------------------------------------------------------
  if(B.atkStep==='myBlindSupport'){
    const ranked = cpuPrior ? rankSupportOptionsCpu(B.myActive, B.oppActive, B.myHp, B.oppHp, B.myLockedAtk, B.myHand, iAmTurnPlayer, cpuPrior)
                            : rankSupportOptionsOpenInfo(B.myActive, B.oppActive, B.myHp, B.oppHp, B.myLockedAtk, B.myHand, B.oppHand, iAmTurnPlayer);
    const oppPossibleSets = [[]].concat(B.oppHand.map(c=>parseEffectTags(effectText(c), c)));
    const randomEv = getSelectedDeck() ? randomCardExpectedValue(B.myActive, B.oppActive, B.myHp, B.oppHp, B.myLockedAtk, oppPossibleSets, 0, iAmTurnPlayer) : null;
    const combined = ensureCombinedSupport(ranked, randomEv);
    el.innerHTML = `
      <h2>\u25B8 YOUR SUPPORT (COMMITTING BLIND)</h2>
      <div class="small-note">It\u2019s the opponent\u2019s turn, so you (non-turn player) commit support first. You locked <b>${nm[B.myLockedAtk]}</b>. ${cpuPrior ? 'Each option is scored against the support card the CPU\u2019s own logic would answer it with (it sees what you commit).' : 'Since their hand is visible, this is the true worst case across all 3 of their attacks and every support card actually in their hand ('+B.oppHand.length+' tracked).'}</div>
      ${cpuPrior ? cpuBoxHtml('What the CPU is likely to attack with:', cpuPrior) : ''}
      ${supportChoicesHtml(combined)}
      ${B.oppHand.length===0 ? '<div class="warn-box">Opponent\u2019s tracked hand is empty \u2014 if that\u2019s not actually true, add their cards in the panel above before trusting this ranking.</div>' : ''}
    `;
    return;
  }

  // ---- 5. (opponent's turn) it reacts to what I committed -------------------------------------------------------------
  if(B.atkStep==='awaitOppSupportInfo'){
    const mine = (B.mySupportChoiceId && B.mySupportChoiceId!=='__random__') ? findInHand(B.myHand, B.mySupportChoiceId) : null;
    const odds = cpuPrior ? cpuSupportOdds(B.myLockedAtk, mine) : null;
    el.innerHTML = `
      <h2>\u25B8 OPPONENT REACTS</h2>
      <div class="who-line">${mine ? cardFace(mine, {size:'sm'}) : ''}<div class="small-note">You committed ${B.mySupportChoiceId==='__random__' ? 'a random card from your deck' : (mine ? '<b>'+mine.name+'</b>' : 'no support')}. The opponent (turn player) now sees that and picks their support. What did they play?${odds ? ' (percentages = what the CPU model expected)' : ''}</div></div>
      ${oppSupportChoicesHtml('confirmOppSupportInfo', odds)}
    `;
    return;
  }

  // ---- 6. what actually happened --------------------------------------------------------------------------------------
  if(B.atkStep==='resolve'){
    const mySupportCard = (B.mySupportChoiceId && B.mySupportChoiceId!=='__random__') ? findInHand(B.myHand, B.mySupportChoiceId) : null;
    const myWasRandom = B.mySupportChoiceId==='__random__';
    const oppWasRandom = !!(B.oppSupportRevealed && B.oppSupportRevealed.type==='unknown');
    const revealRow = (who, card) => `<div class="who-line" style="margin:8px 0">${card ? cardFace(card, {size:'sm'}) : ''}<button class="pick-btn" onclick="App.revealRandomCard('${who}')">${card ? 'CHANGE' : (who==='me' ? 'MY RANDOM CARD WAS\u2026' : 'THEIR RANDOM CARD WAS\u2026')}</button><span class="small-note">${revealStatus(card)}</span></div>`;
    el.innerHTML = `
      <h2>\u25B8 RESOLVE \u2014 WHAT ACTUALLY HAPPENED</h2>
      <div class="who-line">${mySupportCard ? cardFace(mySupportCard, {size:'sm'}) : ''}<div class="small-note">You attacked <b>${nm[B.myLockedAtk]}</b>${mySupportCard?' with support '+mySupportCard.name:(myWasRandom?' with a random card':'')}.</div></div>
      ${myWasRandom ? revealRow('me', App._myRandomRevealCard) : ''}
      ${oppWasRandom ? revealRow('opp', App._oppRandomRevealCard) : ''}
      <label style="margin-top:8px">WHAT DID THE OPPONENT ATTACK WITH? \u2014 tap to resolve</label>
      <div class="atk-row">${['o','t','x'].map(k=>attackButton(k, {value:B.oppActive[k], sub:k==='x' ? xtShort(B.oppActive.xt) : '', odds:cpuPrior ? cpuPrior[k] : null, onclick:`App.resolveTurn('${k}')`})).join('')}</div>
      <div class="pickline"><button class="pick-btn" onclick="App.resolveTurn('__unknown__')">I DON\u2019T KNOW \u2014 I KO\u2019D THEM BEFORE THEY COULD ACT</button></div>
    `;
    return;
  }
}
