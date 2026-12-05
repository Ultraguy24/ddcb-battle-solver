// state.js -- Card data, persistence (localStorage), collection-text parsing, card search.
// (Classic script: shares one global scope with the other js/*.js files; see index.html for load order.)

let SEED_CARDS = [];
let cardOverrides = {};
let customCards = [];
let ALL_CARDS = [];
let COLLECTION = {}; // {cardId: count}
let DECKS = [null, null, null]; // up to 3 decks: {name, cards:{cardId:count}} or null

function specClass(sp){ return "spec-"+ (sp||"partner").toLowerCase(); }
function effectText(card){ return card.type==='option' ? (card.effect||'') : (card.note||''); }

function rebuildAllCards(){
  ALL_CARDS = SEED_CARDS.map(c=>{
    const ov = cardOverrides[c.id];
    return ov ? Object.assign({}, c, ov) : Object.assign({}, c);
  }).concat(customCards.map(c=>Object.assign({}, c)));
}

async function loadCardJson(){
  const el = document.getElementById('loadError');
  try{
    const resp = await fetch('cards.json');
    if(!resp.ok) throw new Error('HTTP '+resp.status);
    SEED_CARDS = await resp.json();
    if(el) el.style.display='none';
  }catch(e){
    if(el){
      el.style.display='block';
      el.innerHTML = `<b>Could not load cards.json</b> (${e.message}).<br>
      If you opened this file directly by double-clicking it, your browser is blocking local file requests (a Chrome/Edge CORS restriction).
      Fix: open a terminal in this folder and run <code>python3 -m http.server 8000</code>, then visit
      <code>http://localhost:8000/index.html</code>. Firefox usually works fine without this step.`;
    }
    SEED_CARDS = [];
  }
}

const STORAGE_PREFIX = 'ddcb_';
async function loadStorage(){
  try{ const r = localStorage.getItem(STORAGE_PREFIX+'card_overrides'); if(r) cardOverrides = JSON.parse(r); }catch(e){ cardOverrides = {}; }
  try{ const r2 = localStorage.getItem(STORAGE_PREFIX+'custom_cards'); if(r2) customCards = JSON.parse(r2); }catch(e){ customCards = []; }
  try{ const r3 = localStorage.getItem(STORAGE_PREFIX+'collection'); if(r3) COLLECTION = JSON.parse(r3); }catch(e){ COLLECTION = {}; }
  try{ const r4 = localStorage.getItem(STORAGE_PREFIX+'decks'); if(r4) DECKS = JSON.parse(r4); }catch(e){ DECKS = [null,null,null]; }
  try{ const r5 = localStorage.getItem(STORAGE_PREFIX+'cpu_settings'); if(r5) Object.assign(CPU_SETTINGS, JSON.parse(r5)); }catch(e){}
  try{ const r6 = localStorage.getItem(STORAGE_PREFIX+'cpu_beliefs'); if(r6) Object.assign(CPU_BELIEFS, JSON.parse(r6)); }catch(e){}
  rebuildAllCards();
}
async function saveCpuSettings(){ try{ localStorage.setItem(STORAGE_PREFIX+'cpu_settings', JSON.stringify(CPU_SETTINGS)); }catch(e){ console.error('Save failed:', e); } }
async function saveCpuBeliefs(){ try{ localStorage.setItem(STORAGE_PREFIX+'cpu_beliefs', JSON.stringify(CPU_BELIEFS)); }catch(e){ console.error('Save failed:', e); } }
async function saveOverrides(){ try{ localStorage.setItem(STORAGE_PREFIX+'card_overrides', JSON.stringify(cardOverrides)); }catch(e){ console.error('Save failed:', e); } }
async function saveCustomCards(){ try{ localStorage.setItem(STORAGE_PREFIX+'custom_cards', JSON.stringify(customCards)); }catch(e){ console.error('Save failed:', e); } }
async function saveCollection(){ try{ localStorage.setItem(STORAGE_PREFIX+'collection', JSON.stringify(COLLECTION)); }catch(e){ console.error('Save failed:', e); } }
async function saveDecks(){ try{ localStorage.setItem(STORAGE_PREFIX+'decks', JSON.stringify(DECKS)); }catch(e){ console.error('Save failed:', e); } }

// Parses one line of pasted collection/deck text into {name, count}. Handles:
//  "011 - Lv U - Type Fire - Meteormon - 1 Cards"   (in-game collection menu format)
//  "2 Tyrannomon" / "Tyrannomon x2" / "Tyrannomon x 2"
//  "1. Tyrannomon" (numbered deck list -- count implied as 1)
//  "Tyrannomon"    (bare name -- count implied as 1)
function parseCollectionLine(line){
  line = line.trim();
  if(!line) return null;
  let m;
  // in-game collection menu format: "011 - Lv U - Type Fire - Meteormon - 1 Cards"
  // (also tolerates "N/A" fields for Option cards with no level/type).
  // NOTE: card names can contain hyphens ("L-ToyAgumon", "Digi-Ruby"), so never split the
  // whole line on "-": peel off the count, then the known leading fields, and what is left
  // is the name.
  if(m = /^(.*?)\s*-\s*(\d+)\s*Cards?\s*$/i.exec(line)){
    const name = nameFromMenuHead(m[1]);
    if(name) return { name: name.replace(/\(Partner\)/i,'').trim(), count: parseInt(m[2]) };
  }
  if(m = /^(\d+)\s*[.):]\s*(.+)$/.exec(line)){
    // numbered list entry, e.g. "1. Tyrannomon" -- the number is a LIST INDEX not a count
    return { name: m[2].replace(/\(Partner\)/i,'').trim(), count: 1 };
  }
  if(m = /^(.+?)\s*[x×]\s*(\d+)$/i.exec(line)){
    return { name: m[1].replace(/\(Partner\)/i,'').trim(), count: parseInt(m[2]) };
  }
  if(m = /^(\d+)\s*[x×]?\s+(.+)$/i.exec(line)){
    return { name: m[2].replace(/\(Partner\)/i,'').trim(), count: parseInt(m[1]) };
  }
  return { name: line.replace(/\(Partner\)/i,'').trim(), count: 1 };
}

// "011 - Lv U - Type Fire - Meteormon" -> "Meteormon". Strips the optional leading index,
// level and type fields, then falls back to the longest known card name the text ends with.
function nameFromMenuHead(head){
  let rest = head.trim();
  rest = rest.replace(/^(?:\d+|N\/A)\s*-\s*/i, '');
  rest = rest.replace(/^(?:Lv\.?\s*\w+|N\/A)\s*-\s*/i, '');
  rest = rest.replace(/^(?:Type\s+\w+|N\/A)\s*-\s*/i, '');
  rest = rest.trim();
  if(!rest) return '';
  if(findCardByName(rest)) return rest;
  const low = head.toLowerCase();
  let best = null;
  for(const c of ALL_CARDS){
    const n = c.name.toLowerCase();
    if(low.endsWith(n) && (low.length===n.length || /[\s-]/.test(low[low.length-n.length-1])) && (!best || n.length>best.name.length)) best = c;
  }
  return best ? best.name : rest;
}

function findCardByName(name){
  if(!name) return null;
  const n = name.trim().toLowerCase();
  return ALL_CARDS.find(c=>c.name.toLowerCase()===n) || null;
}
function searchCards(query, opts={}){
  const q = (query||'').trim().toLowerCase();
  let pool = ALL_CARDS;
  if(opts.type) pool = pool.filter(c=>c.type===opts.type);
  if(opts.onlyInDeck){ pool = pool.filter(c=>deckRemaining(c.id)>0); }
  if(!q) return pool.slice(0, opts.limit||8);
  return pool.filter(c=>c.name.toLowerCase().includes(q)).slice(0, opts.limit||8);
}
