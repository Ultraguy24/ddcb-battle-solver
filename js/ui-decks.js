// ui-decks.js -- Deck builder tab.
// (Classic script: shares one global scope with the other js/*.js files; see index.html for load order.)

/* ============================= DECK BUILDER TAB ============================= */
let activeDeckSlot = 0;

function renderDeckTabs(){
  const el = document.getElementById('deckSlotTabs');
  el.innerHTML = [0,1,2].map(i=>{
    const d = DECKS[i];
    const label = d ? d.name : `Deck ${i+1} (empty)`;
    return `<button class="tag-btn ${activeDeckSlot===i?'active':''}" onclick="App.selectDeckSlot(${i})">${label}</button>`;
  }).join('');
}

function renderDeckEditor(){
  const el = document.getElementById('deckEditor');
  const deck = DECKS[activeDeckSlot];
  const cards = deck ? deck.cards : {};
  const total = deckTotalCount(cards);
  const breakdown = deckSpecialtyBreakdown(cards);
  const entries = Object.entries(cards).map(([id,n])=>{
    const c = ALL_CARDS.find(x=>String(x.id)===String(id));
    return c ? {card:c, n} : null;
  }).filter(Boolean).sort((a,b)=>a.card.id-b.card.id);

  el.innerHTML = `
    <div class="flex-between">
      <div>
        <label>DECK NAME</label>
        <input id="deckNameInput" value="${deck?deck.name:''}" placeholder="e.g. Red Deck" style="width:260px;display:inline-block">
        <button class="btn small secondary" onclick="App.renameDeck()">RENAME</button>
      </div>
      <div class="pill-btns">
        <button class="btn small" onclick="App.generateDeck()">GENERATE OPTIMAL DECK</button>
        <button class="btn small secondary" onclick="App.clearDeck()">CLEAR</button>
      </div>
    </div>
    <div class="score-badge" style="margin-top:10px;display:inline-block">CARDS <b>${total}</b> / 30</div>
    ${Object.entries(breakdown).map(([k,v])=>`<span class="score-badge" style="margin-left:6px">${k} <b>${v}</b></span>`).join('')}
    ${total>30 ? '<div class="warn-box">Over 30 cards — trim before using this deck in a match.</div>' : ''}

    <label style="margin-top:14px">ADD A CARD (from your collection)</label>
    <div class="search-box"><input id="deckAddInput" placeholder="Type a card name..." autocomplete="off"><div class="suggest-list" id="deckAddInput_list"></div></div>

    <label style="margin-top:12px">BULK IMPORT (paste a 30-line deck list, or "Name xN" lines — replaces this deck)</label>
    <textarea id="deckBulkInput" rows="6" placeholder="1. Tyrannomon&#10;2. Tyrannomon&#10;..."></textarea>
    <button class="btn small secondary" style="margin-top:6px" onclick="App.importDeckBulk()">IMPORT AS THIS DECK</button>
    <div id="deckImportResult" style="margin-top:8px"></div>

    <div class="db-scroll" style="margin-top:12px">
      <table class="db"><thead><tr><th>#</th><th>Name</th><th>Lvl</th><th>Specialty</th><th>In Deck</th><th>Owned</th><th></th></tr></thead>
      <tbody>
        ${entries.map(({card,n})=>`
          <tr>
            <td>${String(card.id).padStart(3,'0')}</td>
            <td>${card.name}</td>
            <td>${card.lvl||'—'}</td>
            <td>${card.type==='option'?'—':`<span class="badge ${specClass(card.sp)}">${card.sp}</span>`}</td>
            <td>${n}</td>
            <td>${COLLECTION[card.id]||0}</td>
            <td><button class="btn small secondary" onclick="App.adjustDeckCard('${card.id}',-1)">−</button>
                <button class="btn small secondary" onclick="App.adjustDeckCard('${card.id}',1)">+</button></td>
          </tr>
        `).join('')}
      </tbody></table>
    </div>
  `;
  wireSearchBox('deckAddInput', {}, (card)=>{
    App.adjustDeckCard(card.id, 1);
  });
}

Object.assign(App, {
  selectDeckSlot(i){ activeDeckSlot=i; renderDeckTabs(); renderDeckEditor(); },

  async renameDeck(){
    const name = document.getElementById('deckNameInput').value.trim() || `Deck ${activeDeckSlot+1}`;
    if(!DECKS[activeDeckSlot]) DECKS[activeDeckSlot] = {name, cards:{}};
    else DECKS[activeDeckSlot].name = name;
    await saveDecks();
    renderDeckTabs(); renderDeckEditor();
  },

  async adjustDeckCard(cardId, delta){
    if(!DECKS[activeDeckSlot]) DECKS[activeDeckSlot] = {name:`Deck ${activeDeckSlot+1}`, cards:{}};
    const deck = DECKS[activeDeckSlot];
    const owned = COLLECTION[cardId]||0;
    const current = deck.cards[cardId]||0;
    let next = current + delta;
    next = Math.max(0, Math.min(owned, MAX_DECK_COPIES, next));
    if(next>0) deck.cards[cardId]=next; else delete deck.cards[cardId];
    await saveDecks();
    renderDeckTabs(); renderDeckEditor();
  },

  async clearDeck(){
    if(!confirm('Clear this deck?')) return;
    if(DECKS[activeDeckSlot]) DECKS[activeDeckSlot].cards = {};
    await saveDecks();
    renderDeckEditor();
  },

  async generateDeck(){
    const generated = generateOptimalDeck(COLLECTION, 30);
    const name = (DECKS[activeDeckSlot] && DECKS[activeDeckSlot].name) || `Deck ${activeDeckSlot+1}`;
    DECKS[activeDeckSlot] = { name, cards: generated };
    await saveDecks();
    renderDeckTabs(); renderDeckEditor();
  },

  async importDeckBulk(){
    const lines = document.getElementById('deckBulkInput').value.split('\n');
    const cards = {}; let matched=0; const unmatched=[];
    lines.forEach(line=>{
      const parsed = parseCollectionLine(line);
      if(!parsed || !parsed.name) return;
      const card = findCardByName(parsed.name) || (searchCards(parsed.name,{limit:1})[0]);
      if(card){ cards[card.id] = (cards[card.id]||0) + parsed.count; matched++; }
      else unmatched.push(parsed.name);
    });
    // Cap at owned counts
    Object.keys(cards).forEach(id=>{ cards[id] = Math.min(cards[id], COLLECTION[id]||0); if(cards[id]<=0) delete cards[id]; });
    const name = (DECKS[activeDeckSlot] && DECKS[activeDeckSlot].name) || `Deck ${activeDeckSlot+1}`;
    DECKS[activeDeckSlot] = { name, cards };
    await saveDecks();
    renderDeckTabs(); renderDeckEditor();
    document.getElementById('deckImportResult').innerHTML =
      `<div class="assumptions">Imported ${matched} line(s), deck now has ${deckTotalCount(cards)} cards (capped at what you own).${unmatched.length? '<br>Unmatched: '+unmatched.map(u=>'"'+u+'"').join(', ') : ''}</div>`;
  }
});
