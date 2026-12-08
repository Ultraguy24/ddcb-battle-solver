// ui-db.js -- Card database tab.
// (Classic script: shares one global scope with the other js/*.js files; see index.html for load order.)

let dbSort = {key:'id', dir:1};
let dbFilterSpec = null;

function renderDbTable(){
  const digimonRows = ALL_CARDS.filter(c=>c.type==='digimon');
  document.getElementById('dbCount').textContent = digimonRows.length;
  const q = document.getElementById('dbSearch').value.toLowerCase();
  let rows = digimonRows.filter(c=>c.name.toLowerCase().includes(q));
  if(dbFilterSpec) rows = rows.filter(c=>c.sp===dbFilterSpec);
  rows.sort((a,b)=>{
    const k=dbSort.key;
    if(a[k]<b[k]) return -1*dbSort.dir;
    if(a[k]>b[k]) return 1*dbSort.dir;
    return 0;
  });
  document.getElementById('dbBody').innerHTML = rows.map(c=>`
    <tr>
      <td>${c.id}</td><td>${artThumb(c)}${c.name}${c.isPartner?' '+partnerBadge(c):''}</td><td>${c.lvl}</td>
      <td><span class="badge ${specClass(c.sp)}">${c.sp}</span></td>
      <td>${c.hp}</td><td>${c.dp}</td><td>${c.pp}</td>
      <td>${c.o}</td><td>${c.t}</td><td>${c.x}</td>
      <td style="max-width:220px">${c.xt}</td>
      <td>${c.xt && c.xt!=='none' ? speedSelect(c.id, 'xspeed', c.xspeed, 'game default') : ''}</td>
      <td>${speedSelect(c.id, 'speed', c.speed, 'normal?')}</td>
      <td><button class="btn small secondary" data-editid="${c.id}">EDIT</button></td>
    </tr>
  `).join('');
  document.querySelectorAll('[data-editid]').forEach(b=>b.addEventListener('click', ()=>openEditForm(b.dataset.editid)));
  wireSpeedSelects();
}

// ---- effect speeds -----------------------------------------------------------------------------
// 3 = fast (blue arrow), 2 = normal (green), 1 = slow (red). Blank = not known yet: the solver then assumes
// normal for a support effect and the game's fixed value for an X-button effect.
function speedSelect(id, field, value, blankLabel){
  const btn = v=> `<button class="spd-btn${value===v?' on':''}" data-speed-id="${id}" data-speed-field="${field}" data-v="${v}" title="${SPEED_NAME[v]}${value===v?' \u2014 click again to clear':''}">${speedArrow(v)}</button>`;
  return `<span class="spd-set" title="${value==null ? 'Not recorded yet (' + blankLabel + ')' : SPEED_NAME[value]}">${btn(3)}${btn(2)}${btn(1)}</span>`;
}
function wireSpeedSelects(){
  document.querySelectorAll('.spd-btn').forEach(b=>b.addEventListener('click', ()=>{
    const cur = b.classList.contains('on');
    setCardSpeed(b.dataset.speedId, b.dataset.speedField, cur ? '' : b.dataset.v);
  }));
}
async function setCardSpeed(id, field, raw){
  const v = raw==='' ? null : parseInt(raw);
  if(SEED_CARDS.some(c=>String(c.id)===String(id))){
    cardOverrides[id] = Object.assign({}, cardOverrides[id]||{}, {[field]: v});
    await saveOverrides();
  } else {
    const i = customCards.findIndex(c=>String(c.id)===String(id));
    if(i>=0){ customCards[i][field] = v; await saveCustomCards(); }
  }
  rebuildAllCards();
  renderDbTable(); renderOptionTable();
}
// {id: {speed, xspeed}} for every card that has a speed entered -- what tools/apply-speeds.js merges into cards.json
function exportSpeeds(){
  const out = {};
  ALL_CARDS.forEach(c=>{
    const e = {};
    if(c.speed!=null) e.speed = c.speed;
    if(c.type==='digimon' && c.xspeed!=null) e.xspeed = c.xspeed;
    if(Object.keys(e).length) out[c.id] = Object.assign({name:c.name}, e);
  });
  return JSON.stringify(out, null, 1);
}

function renderSpecFilters(){
  const specs=["Fire","Water","Nature","Darkness","Rare"];
  document.getElementById('specFilters').innerHTML = specs.map(s=>`<button class="tag-btn ${dbFilterSpec===s?'active':''}" data-spec="${s}">${s}</button>`).join('') +
    `<button class="tag-btn ${!dbFilterSpec?'active':''}" data-spec="">All</button>`;
  document.querySelectorAll('#specFilters .tag-btn').forEach(b=>b.addEventListener('click', ()=>{ dbFilterSpec=b.dataset.spec||null; renderSpecFilters(); renderDbTable(); }));
}

function openEditForm(id){
  const card = ALL_CARDS.find(c=>String(c.id)===String(id)) || {id:'new_'+Date.now(),type:'digimon',name:'',lvl:'R',sp:'Fire',hp:0,dp:0,pp:0,o:0,t:0,x:0,xt:'none',note:'',isPartner:false};
  document.getElementById('ef-id').value = card.id;
  document.getElementById('ef-name').value = card.name;
  document.getElementById('ef-lvl').value = card.lvl;
  document.getElementById('ef-spec').value = card.sp;
  document.getElementById('ef-hp').value = card.hp;
  document.getElementById('ef-dp').value = card.dp;
  document.getElementById('ef-pp').value = card.pp;
  document.getElementById('ef-o').value = card.o;
  document.getElementById('ef-t').value = card.t;
  document.getElementById('ef-x').value = card.x;
  document.getElementById('ef-xt').value = card.xt;
  document.getElementById('ef-note').value = card.note;
  document.getElementById('ef-partner').checked = !!card.isPartner;
  document.getElementById('editForm').classList.add('open');
}

function wireDbTab(){
  document.querySelectorAll('#dbTable th[data-sort]').forEach(th=>{
    th.addEventListener('click', ()=>{
      const k = th.dataset.sort;
      if(dbSort.key===k) dbSort.dir*=-1; else { dbSort.key=k; dbSort.dir=1; }
      renderDbTable();
    });
  });
  document.getElementById('dbSearch').addEventListener('input', renderDbTable);
  document.getElementById('addCardBtn').addEventListener('click', ()=>openEditForm(-1));
  document.getElementById('cancelEditBtn').addEventListener('click', ()=>document.getElementById('editForm').classList.remove('open'));
  document.getElementById('saveCardBtn').addEventListener('click', async ()=>{
    const idRaw = document.getElementById('ef-id').value;
    const fields = {
      type:'digimon',
      name: document.getElementById('ef-name').value,
      lvl: document.getElementById('ef-lvl').value,
      sp: document.getElementById('ef-spec').value,
      hp: parseInt(document.getElementById('ef-hp').value)||0,
      dp: parseInt(document.getElementById('ef-dp').value)||0,
      pp: parseInt(document.getElementById('ef-pp').value)||0,
      o: parseInt(document.getElementById('ef-o').value)||0,
      t: parseInt(document.getElementById('ef-t').value)||0,
      x: parseInt(document.getElementById('ef-x').value)||0,
      xt: document.getElementById('ef-xt').value,
      note: document.getElementById('ef-note').value,
      isPartner: document.getElementById('ef-partner').checked
    };
    const isSeed = SEED_CARDS.some(c=>String(c.id)===String(idRaw));
    if(isSeed){ cardOverrides[idRaw]=Object.assign({}, cardOverrides[idRaw]||{}, fields); await saveOverrides(); }   // merge: keeps speeds entered in the table
    else if(customCards.some(c=>String(c.id)===String(idRaw))){
      const idx = customCards.findIndex(c=>String(c.id)===String(idRaw));
      customCards[idx] = Object.assign({id:idRaw}, fields);
      await saveCustomCards();
    } else { customCards.push(Object.assign({id:idRaw}, fields)); await saveCustomCards(); }
    rebuildAllCards(); renderDbTable();
    document.getElementById('editForm').classList.remove('open');
  });
  document.getElementById('resetDbBtn').addEventListener('click', async ()=>{
    if(!confirm('Reset all your card edits and remove custom cards? This cannot be undone.')) return;
    cardOverrides={}; customCards=[];
    await saveOverrides(); await saveCustomCards();
    rebuildAllCards(); renderDbTable();
  });
  document.getElementById('optSearch').addEventListener('input', renderOptionTable);
  document.getElementById('exportSpeedsBtn').addEventListener('click', ()=>{
    const ta = document.getElementById('speedExport'); ta.value = exportSpeeds(); ta.style.display = 'block'; ta.select();
  });
}

function renderOptionTable(){
  const optRows = ALL_CARDS.filter(c=>c.type==='option');
  document.getElementById('optCount').textContent = optRows.length;
  const q = document.getElementById('optSearch').value.toLowerCase();
  const rows = optRows.filter(o=>o.name.toLowerCase().includes(q));
  document.getElementById('optBody').innerHTML = rows.map(o=>`<tr><td style="width:200px">${artThumb(o)}<b>${o.name}</b></td><td>${o.effect}</td><td style="width:150px">${speedSelect(o.id, 'speed', o.speed, 'normal?')}</td></tr>`).join('');
  wireSpeedSelects();
}
