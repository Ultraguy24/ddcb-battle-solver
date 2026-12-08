// ui-collection.js -- Collection tab.
// (Classic script: shares one global scope with the other js/*.js files; see index.html for load order.)

/* ============================= COLLECTION TAB ============================= */
const COLL_MAX = 6;                                      // the game lets you hold up to 6 of each card (manual p.10)
const COLL = { spec:new Set(), lvl:new Set(), type:null, owned:false };
function collToggle(kind, val){
  if(kind==='type'){ COLL.type = COLL.type===val ? null : val; if(COLL.type!=='digimon') COLL.lvl.clear(); if(COLL.type==='option') COLL.spec.clear(); }
  else if(kind==='owned'){ COLL.owned = !COLL.owned; }
  else { const s = COLL[kind]; if(s.has(val)) s.delete(val); else s.add(val); }
  renderCollectionTable();
}
function renderCollectionTable(){
  const q = (document.getElementById('collectionSearch').value||'').toLowerCase();
  const chip = (on, onclick, inner, title)=> `<button class="pk-chip${on?' on':''}" onclick="${onclick}" title="${title||''}">${inner}</button>`;
  let h = `<div class="pk-group"><span>TYPE</span>${chip(COLL.type==='digimon', "collToggle('type','digimon')", 'Digimon')}${chip(COLL.type==='option', "collToggle('type','option')", 'Option')}</div>`;
  if(COLL.type!=='option') h += `<div class="pk-group"><span>COLOUR</span>${['Fire','Water','Nature','Darkness','Rare'].map(s=>chip(COLL.spec.has(s), `collToggle('spec','${s}')`, specIcon(s), s)).join('')}</div>`;
  if(COLL.type==='digimon') h += `<div class="pk-group"><span>LEVEL</span>${['R','C','U','A'].map(l=>chip(COLL.lvl.has(l), `collToggle('lvl','${l}')`, `<b class="lv-${l}" style="background:#0b1630;padding:0 5px;border-radius:3px">${l}</b>`)).join('')}</div>`;
  h += `<div class="pk-group">${chip(COLL.owned, "collToggle('owned')", 'Owned only')}</div>`;
  document.getElementById('collectionChips').innerHTML = h;

  const rows = ALL_CARDS.filter(c=>
    (!COLL.type || c.type===COLL.type) && (!COLL.spec.size || (c.type==='digimon' && COLL.spec.has(c.sp))) &&
    (!COLL.lvl.size || COLL.lvl.has(c.lvl)) && (!COLL.owned || (COLLECTION[c.id]||0) > 0) && c.name.toLowerCase().includes(q));
  const owned = Object.values(COLLECTION).reduce((s,n)=>s+(n||0),0);
  document.getElementById('collectionOwnedCount').textContent = owned;
  document.getElementById('collectionGrid').innerHTML = rows.map(c=>{
    const n = COLLECTION[c.id]||0;
    return `<div class="choice">${cardFace(c, {size:'sm', badge:n ? '\u00D7'+n : null, badgePos:'tr', dim:n===0, onclick:`App.adjustCollection('${c.id}',1)`})}
      <div class="who-line" style="justify-content:center;gap:6px"><button class="btn small secondary" onclick="App.adjustCollection('${c.id}',-1)">\u2212</button><span class="small-note" style="min-width:18px;text-align:center"><b>${n}</b></span><button class="btn small secondary" onclick="App.adjustCollection('${c.id}',1)">+</button></div></div>`;
  }).join('') || '<div class="small-note">No cards match.</div>';
}

Object.assign(App, {
  async adjustCollection(id, delta){
    const n = Math.max(0, Math.min(COLL_MAX, (COLLECTION[id]||0) + delta));
    if(n>0) COLLECTION[id] = n; else delete COLLECTION[id];
    await saveCollection();
    renderCollectionTable();
  },
  async importCollectionBulk(){
    const lines = document.getElementById('collectionBulkInput').value.split('\n');
    let matched=0, unmatched=[];
    lines.forEach(line=>{
      const parsed = parseCollectionLine(line);
      if(!parsed || !parsed.name) return;
      const card = findCardByName(parsed.name) || (searchCards(parsed.name,{limit:1})[0]);
      if(card){ COLLECTION[card.id] = parsed.count; matched++; }
      else unmatched.push(parsed.name);
    });
    await saveCollection();
    renderCollectionTable();
    document.getElementById('collectionImportResult').innerHTML =
      `<div class="assumptions">Matched ${matched} card(s).${unmatched.length? '<br>Unmatched (fix manually below or edit the line): '+unmatched.map(u=>'"'+u+'"').join(', ') : ''}</div>`;
  },
  async clearCollection(){
    if(!confirm('Clear your entire tracked collection? This cannot be undone.')) return;
    COLLECTION = {};
    await saveCollection();
    renderCollectionTable();
  }
});
