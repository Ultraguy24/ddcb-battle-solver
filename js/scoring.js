// scoring.js -- KO-aware scoring and support-card ranking built on the bout engine.
// (Classic script: shares one global scope with the other js/*.js files; see index.html for load order.)

// ======================= KO-AWARE SCORING =======================
// A match is won by causing 3 KOs, so a bout is scored on the HP swing it produces AND on
// whether it KOs either Digimon. A KO is worth more the closer that side is to 3 (and
// decisive at 2). The numbers are in "HP swing" units, on top of the HP the KO itself
// removes: ~2000 means one KO is worth about a big Digimon's whole HP bar. These are the
// knobs to tune after play-testing -- raise `base` to play safer, lower it to trade
// KO risk for raw damage. The swing comes from the HP each side actually ends the bout
// on, so damage past a Digimon's remaining HP isn't counted and heals / halving /
// Crash's HP cost all are.
const KO_STAKES = { base:2000, perKO:500, decisive:100000 };
function koStakes(){
  const s = (typeof B!=='undefined' && B) ? B : {};
  const mine = Math.min(s.myScore||0, 2), theirs = Math.min(s.oppScore||0, 2);
  return {
    gain: mine>=2   ? KO_STAKES.decisive : KO_STAKES.base + KO_STAKES.perKO*mine,   // my KO wins the match at 2
    loss: theirs>=2 ? KO_STAKES.decisive : KO_STAKES.base + KO_STAKES.perKO*theirs  // their KO wins it at 2
  };
}
function cellSwing(cell){ return (cell.myHpAfter - cell.myHpBefore) - (cell.oppHpAfter - cell.oppHpBefore); }
function cellScore(cell, st){
  st = st || koStakes();
  return cellSwing(cell) + (cell.koOpp ? st.gain : 0) - (cell.koMe ? st.loss : 0);
}
// When two options have the same worst case, the one that does better across the opponent's
// possible replies wins. The CPU doesn't look random (some of its picks look calculated), but
// until the exported logs show a pattern every attack is treated as equally likely, and only for
// this tie-break -- the worst case still decides first. Set a weight to 0 for an attack the CPU
// never picks.
const OPP_ATTACK_WEIGHTS = {o:1, t:1, x:1};
// 'worst': rank by the worst case, weights only break ties (the original behaviour).
// 'cpu':   the weights come from the CPU model (cpu.js), so rank by the expected score under them.
const OPP_MODEL = { mode:'worst' };
// cells: every outcome the opponent can steer towards for ONE option of mine; ws: how likely each is.
function outcomeOf(cells, st, ws){
  let w = null, worst = Infinity, sum = 0, tot = 0;
  const cpuMode = OPP_MODEL.mode==='cpu' && ws && ws.some(x=>x>0);
  cells.forEach((c,i)=>{
    const sc = cellScore(c, st), wt = ws ? ws[i] : 1;
    if(cpuMode && !(wt > 0)) return;            // an attack the CPU model says it never picks is not a "worst case"
    if(sc<worst){ worst = sc; w = c; }
    sum += sc*wt; tot += wt;
  });
  const mean = tot ? sum/tot : worst;
  // scores are whole numbers, so the tie-break term can never outweigh a real difference
  return { worst, mean, key: cpuMode ? mean + worst*1e-6 : worst + mean*1e-6, swing:cellSwing(w), koMe:w.koMe, koOpp:w.koOpp };
}

function maximin(grid){
  const atks=['o','t','x'], st = koStakes(), ws = atks.map(b=>OPP_ATTACK_WEIGHTS[b]);
  let best=null, bestKey=-Infinity, bestO=null; const rows = {};
  atks.forEach(a=>{
    const o = outcomeOf(atks.map(b=>grid[a][b]), st, ws); rows[a] = o;
    if(o.key>bestKey){ bestKey = o.key; best = a; bestO = o; }
  });
  return { rows, best, bestVal:bestO.worst, bestMean:bestO.mean, bestKey, bestSwing:bestO.swing, bestKoMe:bestO.koMe, bestKoOpp:bestO.koOpp };
}

function rankSupportOptions(myCard, oppCard, myHp, oppHp, fixedA, hand, oppSupportTagsKnown, hiddenBuffer, iAmTurnPlayer){
  const st = koStakes(), ws = ['o','t','x'].map(b=>OPP_ATTACK_WEIGHTS[b]);
  const candidates = [{id:'', name:'— none —', tags:[]}].concat(
    hand.map(c=>({id:String(c._uid||c.id), name:c.name + (c.type==='option'?' (option)':''), tags:parseEffectTags(effectText(c), c)}))
  );
  return candidates.map(cand=>{
    const cells = ['o','t','x'].map(b=>computeCell(myCard, oppCard, myHp, oppHp, fixedA, b, cand.tags, oppSupportTagsKnown||[], hiddenBuffer||0, iAmTurnPlayer));
    return Object.assign({ id:cand.id, name:cand.name, partial:!!(cand.tags.unmodelled||[]).length }, outcomeOf(cells, st, ws));
  }).sort((x,y)=>y.key-x.key);
}

// Display helpers shared by the ranking lists: the HP swing of the worst case, plus a
// tag when that worst case involves a KO either way.
function fmtOutcome(swing, koMe, koOpp, approx){
  let s = (approx?'~':'')+(swing>=0?'+':'')+swing;
  if(koOpp) s += ' <span style="color:var(--nature)">KO</span>';
  if(koMe) s += ' <span style="color:var(--red)">KO risk</span>';
  return s;
}
function partialMark(partial){
  return partial ? ' <span class="small-note" title="Part of this card\u2019s effect text isn\u2019t modeled by the solver yet, so its score may be off.">\u26A0 partly modeled</span>' : '';
}
