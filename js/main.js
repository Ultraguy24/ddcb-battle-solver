// main.js -- Tab wiring and startup (must load last).
// (Classic script: shares one global scope with the other js/*.js files; see index.html for load order.)

function wireTabs(){
  document.querySelectorAll('nav button').forEach(btn=>{
    btn.addEventListener('click', ()=>{
      document.querySelectorAll('nav button').forEach(b=>b.classList.remove('active'));
      document.querySelectorAll('.tabsection').forEach(s=>s.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById('tab-'+btn.dataset.tab).classList.add('active');
      if(btn.dataset.tab==='collection') renderCollectionTable();
      if(btn.dataset.tab==='decks'){ renderDeckTabs(); renderDeckEditor(); }
    });
  });
  document.getElementById('collectionSearch').addEventListener('input', renderCollectionTable);
}

(async function init(){
  await loadCardJson();
  await loadStorage();
  wireTabs();
  renderSpecFilters();
  renderDbTable();
  renderOptionTable();
  wireDbTab();
  renderAll();
})();
