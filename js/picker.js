// picker.js -- the visual card picker: a grid of card faces with icon filters, used wherever the old UI asked you to
// type a card name. Typing is still possible (a small filter box) but never needed.
// (Classic script: shares one global scope with the other js/*.js files; see index.html for load order.)
//
// openCardPicker({
//   title:'Add to your hand', type:'digimon'|'option'|null,   // null = both, with a Digimon/Option toggle
//   deckOnly:true,            // start with "this deck only" on (only meaningful while a deck is selected)
//   multi:true,               // stay open after a pick (for filling a hand); false = pick one and close
//   onPick(card),             // called for every pick
//   countFn(card) -> 'x2 left' | null,   // small caption under a tile
//   tray: () => [cards], trayRemove(card), trayMax:4,   // live list shown at the bottom (multi mode)
//   full: () => bool,         // multi mode: close automatically when this turns true
//   onClose()
// })

const PICK_RECENT_KEY = 'ddcb_recent_picks';
const PK = { el:null, o:null, spec:new Set(), lvl:new Set(), type:null, q:'', deckOnly:false };

function pickerRecent(){ try{ return JSON.parse(localStorage.getItem(PICK_RECENT_KEY) || '[]'); }catch(e){ return []; } }
function pickerRemember(id){
  try{ const r = pickerRecent().filter(x=>x!==id); r.unshift(id); localStorage.setItem(PICK_RECENT_KEY, JSON.stringify(r.slice(0, 10))); }catch(e){}
}

function openCardPicker(o){
  closeCardPicker(true);
  PK.o = o || {}; PK.spec = new Set(); PK.lvl = new Set(); PK.q = '';
  PK.type = PK.o.type || null;
  PK.deckOnly = !!(PK.o.deckOnly && typeof getSelectedDeck==='function' && getSelectedDeck());
  const el = document.createElement('div');
  el.className = 'pk-ov';
  el.innerHTML = `
    <div class="pk" role="dialog" aria-modal="true">
      <div class="pk-title"><span>${PK.o.title || 'Pick a card'}</span><button onclick="closeCardPicker()" title="Close (Esc)">\u2715</button></div>
      <div class="pk-filters"><div class="pk-chips" id="pkChips" style="display:contents"></div>
        <div class="pk-search"><input id="pkQ" placeholder="filter by name (optional)" autocomplete="off" oninput="pickerSearch(this.value)"></div></div>
      <div class="pk-grid" id="pkGrid"></div>
      <div class="pk-tray" id="pkTray" style="display:none"></div>
      <div class="pk-foot"><span class="small-note" id="pkInfo"></span><button class="btn small" onclick="closeCardPicker()">${PK.o.multi ? 'DONE' : 'CANCEL'}</button></div>
    </div>`;
  el.addEventListener('mousedown', e=>{ if(e.target===el) closeCardPicker(); });
  document.body.appendChild(el);
  PK.el = el;
  document.addEventListener('keydown', pickerKey);
  drawPickerChips(); drawPickerGrid(); drawPickerTray();
}
function closeCardPicker(silent){
  if(PK.el){ PK.el.remove(); PK.el = null; document.removeEventListener('keydown', pickerKey); }
  const cb = PK.o && PK.o.onClose; PK.o = null;
  if(cb && !silent) cb();
}
function pickerKey(e){ if(e.key==='Escape') closeCardPicker(); }

function pickerToggle(kind, val){
  if(kind==='type'){ PK.type = PK.type===val ? (PK.o.type||null) : val; if(PK.type!=='digimon') PK.lvl.clear(); }
  else if(kind==='deck'){ PK.deckOnly = !PK.deckOnly; }
  else { const s = PK[kind]; if(s.has(val)) s.delete(val); else s.add(val); }
  drawPickerChips(); drawPickerGrid();
}
function pickerSearch(v){ PK.q = (v||'').trim().toLowerCase(); drawPickerGrid(); }

function drawPickerChips(){
  const chip = (on, onclick, inner, title)=> `<button class="pk-chip${on?' on':''}" onclick="${onclick}" title="${title||''}">${inner}</button>`;
  const specs = ['Fire','Water','Nature','Darkness','Rare'];
  let h = '';
  if(!PK.o.type) h += `<div class="pk-group"><span>TYPE</span>${chip(PK.type==='digimon', "pickerToggle('type','digimon')", 'Digimon')}${chip(PK.type==='option', "pickerToggle('type','option')", 'Option')}</div>`;
  if(PK.type!=='option') h += `<div class="pk-group"><span>COLOUR</span>${specs.map(s=>chip(PK.spec.has(s), `pickerToggle('spec','${s}')`, specIcon(s), s)).join('')}</div>`;
  if(PK.type==='digimon') h += `<div class="pk-group"><span>LEVEL</span>${['R','C','U','A'].map(l=>chip(PK.lvl.has(l), `pickerToggle('lvl','${l}')`, `<b class="lv-${l}" style="background:#0b1630;padding:0 5px;border-radius:3px">${l}</b>`)).join('')}</div>`;
  if(typeof getSelectedDeck==='function' && getSelectedDeck()) h += `<div class="pk-group">${chip(PK.deckOnly, "pickerToggle('deck')", 'This deck only', 'Only cards still left in the deck you selected')}</div>`;
  document.getElementById('pkChips').innerHTML = h;
}

function pickerPool(){
  let pool = ALL_CARDS.slice();
  const t = PK.type || PK.o.type; if(t) pool = pool.filter(c=>c.type===t);
  if(PK.spec.size && PK.type!=='option') pool = pool.filter(c=>c.type==='digimon' && PK.spec.has(c.sp));
  if(PK.lvl.size) pool = pool.filter(c=>PK.lvl.has(c.lvl));
  if(PK.deckOnly) pool = pool.filter(c=>deckRemaining(c.id) > 0);
  if(PK.q) pool = pool.filter(c=>c.name.toLowerCase().includes(PK.q));
  if(PK.o.filter) pool = pool.filter(PK.o.filter);
  return pool;
}
function pickerTile(c){
  const cap = PK.o.countFn ? PK.o.countFn(c) : null;
  return `<div class="pk-tile">${cardFace(c, {size:'sm', onclick:`pickerChoose('${c.id}')`, dim:!!(PK.o.dimFn && PK.o.dimFn(c))})}${cap ? `<span class="pk-count">${cap}</span>` : ''}</div>`;
}
function drawPickerGrid(){
  const pool = pickerPool();
  let h = '';
  const noFilter = !PK.spec.size && !PK.lvl.size && !PK.q;
  if(noFilter){
    const rec = pickerRecent().map(id=>pool.find(c=>String(c.id)===String(id))).filter(Boolean).slice(0, 8);
    if(rec.length) h += `<div class="pk-recent" style="width:100%;padding:0">RECENT</div>${rec.map(pickerTile).join('')}<div class="pk-recent" style="width:100%;padding:6px 0 0">ALL CARDS</div>`;
  }
  h += pool.map(pickerTile).join('') || `<div class="none">${PK.o.emptyText || 'No cards match these filters.'}</div>`;
  document.getElementById('pkGrid').innerHTML = h;
  document.getElementById('pkInfo').textContent = `${pool.length} card${pool.length===1?'':'s'} shown`;
}
function drawPickerTray(){
  const tray = document.getElementById('pkTray');
  if(!PK.o.tray){ tray.style.display = 'none'; return; }
  tray.style.display = 'flex';
  tray.innerHTML = `<b style="font-size:11px">IN THE HAND:</b>` + handSlots(PK.o.tray(), {size:'sm', max:PK.o.trayMax||4, removeFn: PK.o.trayRemove ? (c=>`pickerRemove('${c._uid}')`) : null, addFn:'void 0', addLabel:'empty slot'});
}
function pickerChoose(id){
  const card = ALL_CARDS.find(c=>String(c.id)===String(id)); if(!card || !PK.o) return;
  pickerRemember(card.id);
  const o = PK.o;
  if(o.onPick) o.onPick(card);
  if(!o.multi){ closeCardPicker(); return; }
  if(o.full && o.full()){ closeCardPicker(); return; }
  drawPickerGrid(); drawPickerTray();
}
function pickerRemove(uid){
  if(PK.o && PK.o.trayRemove){ PK.o.trayRemove(uid); drawPickerGrid(); drawPickerTray(); }
}
