// decks.js -- Deck generation and deck statistics.
// (Classic script: shares one global scope with the other js/*.js files; see index.html for load order.)

// ============================= DECK GENERATION =============================
// Heuristic, not a proven-optimal solver: scores owned cards by combat value
// plus a "specialty depth" bonus (more owned cards in one specialty = more
// likely to have real digivolve-chain coverage there), always includes owned
// Partner-line cards, then fills toward a ~23 Digimon / ~7 Option split
// (roughly matching a typical starter deck's ratio) while respecting owned counts.
function scoreDigimonForDeck(card, specialtyDepth){
  const eff = effectQualityNote(card);
  const avgAtk = (card.o+card.t+card.x)/3;
  const clusterBonus = Math.min(30, (specialtyDepth[card.sp]||0) * 3);
  return Math.round(card.hp/10 + avgAtk/5 + eff.score + clusterBonus);
}
function scoreOptionForDeck(card){
  const eff = effectQualityNote(card);
  return eff.score;
}

// A deck can hold at most four copies of any one card, however many you own (manual p.21).
const MAX_DECK_COPIES = 4;
function generateOptimalDeck(collection, targetSize){
  targetSize = targetSize || 30;
  const owned = Object.keys(collection).filter(id=>collection[id]>0)
    .map(id=>ALL_CARDS.find(c=>String(c.id)===String(id))).filter(Boolean);

  const specialtyDepth = {};
  owned.filter(c=>c.type==='digimon' && c.sp!=='Partner').forEach(c=>{
    specialtyDepth[c.sp] = (specialtyDepth[c.sp]||0) + collection[c.id];
  });

  const partnerCards = owned.filter(c=>c.type==='digimon' && c.sp==='Partner');
  const digimonCards = owned.filter(c=>c.type==='digimon' && c.sp!=='Partner')
    .map(c=>({card:c, score:scoreDigimonForDeck(c, specialtyDepth)}))
    .sort((a,b)=>b.score-a.score);
  const optionCards = owned.filter(c=>c.type==='option')
    .map(c=>({card:c, score:scoreOptionForDeck(c)}))
    .sort((a,b)=>b.score-a.score);

  const deck = {};
  let total = 0;
  function addUpTo(card, maxCopies){
    const already = deck[card.id]||0;
    const owned_ = collection[card.id]||0;
    const canAdd = Math.min(owned_-already, maxCopies-already, MAX_DECK_COPIES-already, targetSize-total);
    if(canAdd>0){ deck[card.id] = already+canAdd; total += canAdd; }
  }

  partnerCards.forEach(c=> addUpTo(c, collection[c.id]||0));

  const digimonTarget = Math.round(targetSize * 23/30);
  digimonCards.forEach(({card})=>{ if(total<digimonTarget) addUpTo(card, collection[card.id]||0); });

  const optionTarget = targetSize - Math.round(targetSize*23/30) + (digimonTarget - Math.min(total, digimonTarget));
  optionCards.forEach(({card})=>{ if(total<targetSize) addUpTo(card, collection[card.id]||0); });

  // Backfill with anything remaining if collection was too thin to hit target size.
  digimonCards.concat(optionCards).forEach(({card})=>{ if(total<targetSize) addUpTo(card, collection[card.id]||0); });

  return deck;
}

function deckTotalCount(deckCards){ return Object.values(deckCards||{}).reduce((s,n)=>s+n, 0); }
function deckSpecialtyBreakdown(deckCards){
  const counts = {};
  Object.entries(deckCards||{}).forEach(([id,n])=>{
    const card = ALL_CARDS.find(c=>String(c.id)===String(id));
    if(!card) return;
    const key = card.type==='option' ? 'Option' : card.sp;
    counts[key] = (counts[key]||0) + n;
  });
  return counts;
}
