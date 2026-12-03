// ui-collection.js -- Collection tab.
// (Classic script: shares one global scope with the other js/*.js files; see index.html for load order.)

/* ============================= COLLECTION TAB ============================= */
function renderCollectionTable(){
  const q = (document.getElementById('collectionSearch').value||'').toLowerCase();
  const rows = ALL_CARDS.filter(c=>c.name.toLowerCase().includes(q)).sort((a,b)=>a.id-b.id);
  const owned = Object.values(COLLECTION).reduce((s,n)=>s+(n||0),0);
  document.getElementById('collectionOwnedCount').textContent = owned;
  document.getElementById('collectionBody').innerHTML = rows.map(c=>`
    <tr>
      <td>${String(c.id).padStart(3,'0')}</td>
      <td>${c.name}${c.isPartner?' '+partnerBadge(c):''}</td>
      <td>${c.lvl||'—'}</td>
      <td>${c.type==='option'?'—':`<span class="badge ${specClass(c.sp)}">${c.sp}</span>`}</td>
      <td><input type="number" min="0" style="width:60px" value="${COLLECTION[c.id]||0}" data-cid="${c.id}" class="collection-count-input"></td>
    </tr>
  `).join('');
  document.querySelectorAll('.collection-count-input').forEach(inp=>{
    inp.addEventListener('change', async (e)=>{
      const n = Math.max(0, parseInt(e.target.value)||0);
      const cid = e.target.dataset.cid;
      if(n>0) COLLECTION[cid]=n; else delete COLLECTION[cid];
      await saveCollection();
      renderCollectionTable();
    });
  });
}

Object.assign(App, {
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
