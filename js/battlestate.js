// battlestate.js -- Live battle state (B), structured log + export, hand/deck helpers.
// (Classic script: shares one global scope with the other js/*.js files; see index.html for load order.)

const B = {
  myScore:0, oppScore:0, round:1,
  turnPlayer:'me',
  myActive:null, oppActive:null,
  myHp:0, oppHp:0,
  oppName:'', cpuMatchBelief:null, oppHandAtSupport:null,   // opponent name (optional) + what the CPU model has learned this match / the CPU's hand before it played its support card
  myDpTotal:0, oppDpTotal:0, myDpCount:0, oppDpCount:0,   // DP points / number of cards in the DP slot (the game discards ALL DP cards on a digivolve)
  myHand:[],
  oppHand:[],
  phase:'deckselect',
  atkStep:'pick',
  myLockedAtk:null,
  mySupportChoiceId:'',
  oppSupportRevealed:null,
  selectedDeckId:null, // null | 0 | 1 | 2 -- which of your 3 decks you're using this match
  deckUsedThisMatch:{}, // {cardId: count} -- cards drawn from deck into hand so far this match
  log:[],
  events:[], // the same story as data -- see logData()
  matchWinner:null,
};

// ======================= STRUCTURED LOG + EXPORT =======================
// B.log is the readable text log. B.events is the same story as data: every input, every solver
// recommendation next to what you actually did, and the full state at that moment, so one exported
// file is enough to replay or debug a match. Cards are {id, name}, so exact stats come from cards.json.
const LOG_VERSION = 1;
function cardBrief(c){
  if(!c) return null;
  if(c.type==='option') return {id:c.id, name:c.name, type:'option', effect:c.effect};
  return {id:c.id, name:c.name, lvl:c.lvl, sp:c.sp, hp:c.hp, o:c.o, t:c.t, x:c.x, xt:c.xt, note:c.note, dp:c.dp, pp:c.pp, entryPenalty:c._entryPenalty||null};
}
function handBrief(h){ return (h||[]).map(c=>({id:c.id, name:c.name})); }
function tagsBrief(tags){
  return (tags||[]).map(t=>{
    const o = {type:t.type};
    ['attack','amount','value','mult','spec'].forEach(k=>{ if(t[k]!=null) o[k] = t[k]; });
    if(t.condition) o.if = t.condition.kind || t.condition;
    return o;
  });
}
function gridBrief(grid){
  const out = {};
  ['o','t','x'].forEach(a=>{ out[a] = {}; ['o','t','x'].forEach(b=>{ const c = grid[a][b]; out[a][b] = {dealt:c.myDmg, took:c.oppDmg, koOpp:c.koOpp, koMe:c.koMe}; }); });
  return out;
}
function deckLeftMap(){
  const list = getRemainingDeckList();
  if(!list.length) return null;
  const m = {};
  list.forEach(r=>{ m[r.card.name] = (m[r.card.name]||0) + r.count; });
  return m;
}
function stateSnapshot(){
  const deck = getSelectedDeck();
  return {
    round:B.round, phase:B.phase, step:B.phase==='dp' ? B.dpStep : (B.phase==='attack' ? B.atkStep : null), turnPlayer:B.turnPlayer,
    score:{me:B.myScore, opp:B.oppScore},
    me:{active:cardBrief(B.myActive), hp:B.myHp, dp:B.myDpTotal, dpCards:B.myDpCount, hand:handBrief(B.myHand)},
    opp:{active:cardBrief(B.oppActive), hp:B.oppHp, dp:B.oppDpTotal, dpCards:B.oppDpCount, hand:handBrief(B.oppHand)},
    deck: deck ? {name:deck.name, left:deckLeftMap()} : null
  };
}
function logData(type, data){
  B.events.push({n:B.events.length+1, t:new Date().toISOString(), type, data:data||{}, state:stateSnapshot()});
}
function buildLogExport(){
  const deck = getSelectedDeck();
  return {
    app:'ddcb-battle-solver', logVersion:LOG_VERSION, exportedAt:new Date().toISOString(),
    solverSettings:{ KO_STAKES, OPP_ATTACK_WEIGHTS, PATH_SWING, PATH_RELIABILITY, SAC },
    match:{ round:B.round, score:{me:B.myScore, opp:B.oppScore}, deck: deck ? {name:deck.name, cards:deck.cards} : null },
    now:stateSnapshot(),
    events:B.events,
    readableLog:B.log.slice().reverse().map(e=>`R${e.round} ${e.text}`)
  };
}
function logEvent(text){
  B.log.unshift({round:B.round, text});
  B.events.push({n:B.events.length+1, t:new Date().toISOString(), type:'text', data:{round:B.round, text}});
  renderLog();
}

function newDuel(){
  Object.assign(B, {
    myScore:0, oppScore:0, round:1, turnPlayer:'me',
    myActive:null, oppActive:null, myHp:0, oppHp:0,
    myDpTotal:0, oppDpTotal:0, myDpCount:0, oppDpCount:0, myHand:[], oppHand:[], phase:'deckselect',
    oppName:'', cpuMatchBelief:null, oppHandAtSupport:null,
    atkStep:'pick', myLockedAtk:null, mySupportChoiceId:'', oppSupportRevealed:null,
    selectedDeckId:null, deckUsedThisMatch:{},
    log:[], events:[], matchWinner:null
  });
  logData('duel.new');
  renderAll();
}

function getSelectedDeck(){
  return (B.selectedDeckId!=null && DECKS[B.selectedDeckId]) ? DECKS[B.selectedDeckId] : null;
}
function deckRemaining(cardId){
  const deck = getSelectedDeck();
  if(!deck) return null; // no deck tracking active
  const total = deck.cards[cardId]||0;
  const used = B.deckUsedThisMatch[cardId]||0;
  return Math.max(0, total-used);
}
function getRemainingDeckList(){
  const deck = getSelectedDeck();
  if(!deck) return [];
  return Object.keys(deck.cards).map(id=>{
    const card = ALL_CARDS.find(c=>String(c.id)===String(id));
    const remaining = deckRemaining(id);
    return card && remaining>0 ? {card, count:remaining} : null;
  }).filter(Boolean);
}
function anyDeckConfigured(){ return DECKS.some(d=>d && deckTotalCount(d.cards)>0); }

let handUidCounter = 0;
function withUid(card){ return Object.assign({}, card, { _uid: card.id + '_h' + (++handUidCounter) }); }
function findInHand(hand, idOrUid){
  return hand.find(c=>String(c._uid)===String(idOrUid)) || hand.find(c=>String(c.id)===String(idOrUid)) || null;
}
function removeFromHand(idOrUid){
  const i = B.myHand.findIndex(c=>String(c._uid)===String(idOrUid));
  if(i>=0){ B.myHand.splice(i,1); return; }
  const j = B.myHand.findIndex(c=>String(c.id)===String(idOrUid));
  if(j>=0) B.myHand.splice(j,1);
}
function removeFromOppHand(idOrUid){
  const i = B.oppHand.findIndex(c=>String(c._uid)===String(idOrUid));
  if(i>=0){ B.oppHand.splice(i,1); return; }
  const j = B.oppHand.findIndex(c=>String(c.id)===String(idOrUid));
  if(j>=0) B.oppHand.splice(j,1);
}
function activeFor(player){ return player==='me' ? B.myActive : B.oppActive; }

function beginTurnPhaseFor(player){
  B.turnPlayer = player;
  B.phase = 'draw';
}

function endTurnAndAdvance(){
  const next = B.turnPlayer==='me' ? 'opp' : 'me';
  beginTurnPhaseFor(next);
  logData('turn.advance', {next});
  renderAll();
}
