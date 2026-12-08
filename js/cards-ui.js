// cards-ui.js -- the "fake card" look: art lookup, icons, card faces, attack buttons, hand slots.
// (Classic script: shares one global scope with the other js/*.js files; see index.html for load order.)
//
// Art: drop a 64x64 PNG named after the card into img/ (spaces and punctuation removed: "Agumon.png",
// "SnowGoburimon.png", "SpeedDigivolve.png") and run `node tools/make-art-list.js`. A card with no art gets a
// coloured tile with its specialty icon instead, so the app looks complete from day one.

const ART_ALIASES = { AttackDiskCircle:'AttackDiskO', AttackDiskTriangle:'AttackDiskT' };   // in-game name -> file name
function artKey(card){
  const k = String((card && card.name) || '').replace(/[^A-Za-z0-9]/g, '');
  return ART_ALIASES[k] || k;
}
const ART_FAILED = new Set();                                    // files that turned out not to load: never ask twice
function artSrc(card){
  const k = artKey(card);
  if(!k || ART_FAILED.has(k)) return null;
  if(typeof ART_LIST !== 'undefined' && ART_LIST && !ART_LIST.includes(k)) return null;   // known not to exist: no request
  return 'img/' + k + '.png';
}
function artFailed(img){ ART_FAILED.add(img.dataset.key); img.remove(); }

// ---- icons (inline SVG, 24x24, coloured by currentColor) ------------------------------------------------------
const ICON = {
  fire:     '<path d="M12 2c.8 4 5 5.5 5 10.2A5 5 0 0 1 7 12.4c0-1.8.9-3 2-4 .1 2 1 3 2 3 .4-3.2-.7-6 1-9.4z"/>',
  water:    '<path d="M12 2s6.5 7.2 6.5 11.5a6.5 6.5 0 0 1-13 0C5.5 9.2 12 2 12 2z"/>',
  nature:   '<path d="M4 20C4 10 9.5 4 20.5 3.5 20.5 14 15 20 5.5 20H4zm1.5-.5L14 10" stroke="#0006" stroke-width="1.4" fill-rule="evenodd"/>',
  darkness: '<path d="M12 2.5a8.5 8.5 0 0 0-5 15.4V21h3v-2h4v2h3v-3.1A8.5 8.5 0 0 0 12 2.5z"/><circle cx="8.8" cy="11.2" r="2" fill="#000"/><circle cx="15.2" cy="11.2" r="2" fill="#000"/><path d="M12 13.5l1.2 2.5h-2.4z" fill="#000"/>',
  rare:     '<path d="M12 2l2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.1 5.9 20.6l1.4-6.8L2.2 9.1l6.9-.8z"/>',
  option:   '<rect x="3.5" y="5" width="17" height="14" rx="3.5"/><circle cx="12" cy="12" r="3.6" fill="#0007"/>',
  digivolve:'<path d="M12 2.5l8 9h-4.6v10H8.6v-10H4z"/>'
};
function svgIcon(name, cls){ return `<svg class="ic ${cls||''}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${ICON[name]||''}</svg>`; }
const SPEC_KEY = { Fire:'fire', Water:'water', Nature:'nature', Darkness:'darkness', Rare:'rare' };
const specKey = sp => SPEC_KEY[sp] || 'rare';
const specIcon = sp => svgIcon(specKey(sp), 'sp-'+specKey(sp));

// PlayStation attack buttons: circle / triangle / cross, in the game's colours
const PS = {
  o: '<svg class="ps ps-o" viewBox="0 0 24 24"><circle cx="12" cy="12" r="7.5" fill="none" stroke="currentColor" stroke-width="3.2"/></svg>',
  t: '<svg class="ps ps-t" viewBox="0 0 24 24"><path d="M12 4.5l8 14H4z" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/></svg>',
  x: '<svg class="ps ps-x" viewBox="0 0 24 24"><path d="M5.5 5.5l13 13M18.5 5.5l-13 13" stroke="currentColor" stroke-width="3.4" stroke-linecap="round"/></svg>'
};
const ATK_NAME = { o:'Circle', t:'Triangle', x:'Cross' };

// support / X-effect speed arrow: 3 fast (blue) .. 1 slow (red)
const SPEED_NAME = { 3:'fast (blue)', 2:'normal (green)', 1:'slow (red)' };
function speedArrow(v, title){
  if(!(v===1 || v===2 || v===3)) return '';
  return `<span class="spd spd-${v}" title="${title||'Effect speed'}: ${SPEED_NAME[v]}"><svg viewBox="0 0 24 14"><path d="M1 1h14l8 6-8 6H1l6-6z"/></svg></span>`;
}

// short label for an X-button ability
function xtShort(xt){
  const x = String(xt||'').trim().toLowerCase();
  if(!x || x==='none') return '';
  if(x==='1st attack') return '1st Attack';
  if(x==='eat up hp') return 'Eat-up HP';
  if(x==='crash') return 'Crash';
  if(x==='jamming') return 'Jamming';
  let m;
  if((m = /^([oqtx]) counter$/.exec(x))) return m[1].toUpperCase()+' counter';
  if((m = /^([otx]) to 0$/.exec(x))) return m[1].toUpperCase()+' \u2192 0';
  if((m = /^(\w+) foe x3$/.exec(x))) return m[1][0].toUpperCase()+m[1].slice(1)+' \u00D73';
  return xt;
}
const escAttr = s => String(s==null?'':s).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');

// ---- the card face ---------------------------------------------------------------------------------------------
// o: { size:'sm'|'md'|'lg', hp:current HP, onclick:'js', selected, dim, badge:html (top-right overlay), foot:html,
//      remove:'js' (shows a small x), stats:false to hide the numbers, title }
function cardFace(card, o){
  o = o || {};
  if(!card) return '';
  const size = o.size || 'md', isOpt = card.type==='option', isDigiv = isOpt && typeof isDigivolveOptionCard==='function' && isDigivolveOptionCard(card);
  const spec = isOpt ? (isDigiv ? 'digivolve' : 'option') : specKey(card.sp);
  const src = artSrc(card), key = artKey(card);
  const sup = (isOpt || card.note) ? speedArrow(card.speed, 'Support effect speed') : '';
  const art = `<div class="cf-art"><div class="cf-fb">${isOpt ? svgIcon(isDigiv?'digivolve':'option') : specIcon(card.sp)}${isOpt?'':`<span class="cf-mono">${escAttr(card.name.slice(0,2))}</span>`}</div>${src ? `<img src="${src}" data-key="${key}" alt="" draggable="false" onerror="artFailed(this)">` : ''}${sup ? `<div class="cf-sup">${sup}</div>` : ''}</div>`;
  const hpMax = card.hp || 0, hpNow = o.hp!=null ? o.hp : hpMax;
  const pct = hpMax > 0 ? Math.max(0, Math.min(100, Math.round(hpNow/hpMax*100))) : 0;
  let body;
  if(isOpt){
    body = `<div class="cf-eff">${escAttr(card.effect||'')}</div>`;
  } else {
    const atk = ['o','t','x'].map(k=>`<span class="a a-${k}">${PS[k]}<b>${card[k]}</b></span>`).join('');
    body = `<div class="cf-hp"><span class="cf-hpbar"><i style="width:${pct}%"></i></span><b>${hpNow}${hpNow!==hpMax?'<small>/'+hpMax+'</small>':''}</b></div>
            ${o.stats===false ? '' : `<div class="cf-atk">${atk}</div>`}
            ${xtShort(card.xt) ? `<div class="cf-xt" title="X-button effect">${escAttr(xtShort(card.xt))}${speedArrow(card.xspeed,'X effect speed')}</div>` : '<div class="cf-xt cf-xt-none"></div>'}`;
  }
  const lvl = isOpt ? '' : `<span class="cf-lvl lv-${card.lvl}">${card.lvl}</span>`;
  const tip = isOpt ? `${card.name}\n${card.effect||''}` : `${card.name} (${card.lvl}, ${card.sp}${card.isPartner?', Partner':''})\nHP ${card.hp}  O ${card.o}  T ${card.t}  X ${card.x}${card.xt && card.xt!=='none' ? '  ['+card.xt+']' : ''}\nDP cost ${card.dp||0}, DP gain ${card.pp||0}${card.note ? '\n'+card.note : ''}`;
  const click = o.onclick ? ` onclick="${escAttr(o.onclick)}" role="button" tabindex="0"` : '';
  return `<div class="cf ${size} sp-${spec}${o.selected?' sel':''}${o.dim?' dim':''}${o.onclick?' tap':''}" title="${escAttr(o.title||tip)}"${click}>
      <div class="cf-top">${lvl}<span class="cf-name">${escAttr(card.name)}</span>${isOpt ? '' : `<span class="cf-spec">${specIcon(card.sp)}</span>`}${card.isPartner?'<span class="cf-star" title="Partner">\u2605</span>':''}</div>
      ${art}
      ${body}
      ${o.foot ? `<div class="cf-foot">${o.foot}</div>` : ''}
      ${o.badge ? `<div class="cf-badge${o.badgePos==='tr'?' tr':''}">${o.badge}</div>` : ''}
      ${o.remove ? `<button class="cf-rm" title="Remove" onclick="event.stopPropagation();${escAttr(o.remove)}">\u2715</button>` : ''}
    </div>`;
}

// an empty hand slot: the card back with a plus
function emptySlot(onclick, label, size){
  return `<button class="cf ${size||'sm'} slot-empty tap" onclick="${escAttr(onclick)}" title="${escAttr(label||'Add a card')}"><img src="img/cardback.png" alt="" draggable="false"><span class="plus">+</span></button>`;
}
// a row of hand slots; cards: tracked hand, max: slots shown
function handSlots(cards, o){
  o = o || {}; const max = o.max || 4, size = o.size || 'sm';
  let h = '';
  for(let i=0;i<max;i++){
    const c = cards[i];
    h += c ? cardFace(c, {size, remove:o.removeFn ? o.removeFn(c) : null, onclick:o.tapFn ? o.tapFn(c) : null, badge:o.badgeFn ? o.badgeFn(c) : null, dim:o.dimFn ? o.dimFn(c) : false})
           : emptySlot(o.addFn || '', o.addLabel, size);
  }
  return `<div class="hand-slots">${h}</div>`;
}

// big attack button: key 'o'|'t'|'x'; opts {value, sub, rec (recommended), sel, onclick, odds (0..1 CPU forecast)}
function attackButton(k, o){
  o = o || {};
  return `<button class="atk-btn atk-${k}${o.rec?' is-best':''}${o.sel?' sel':''}" onclick="${escAttr(o.onclick||'')}">
      ${o.rec ? '<span class="atk-star">\u2605 best</span>' : ''}
      <span class="atk-sym">${PS[k]}</span>
      <span class="atk-name">${ATK_NAME[k]}</span>
      ${o.value!=null ? `<span class="atk-val">${o.value}</span>` : ''}
      ${o.sub ? `<span class="atk-sub">${o.sub}</span>` : ''}
      ${o.odds!=null ? `<span class="atk-odds" title="Chance the CPU uses this attack"><i style="width:${Math.round(o.odds*100)}%"></i><em>${Math.round(o.odds*100)}%</em></span>` : ''}
    </button>`;
}

// a card with a caption and an optional action under it (used for ranked choices: score line + note)
// o: { size, onclick, score:'html', note:'html', top:true (the recommendation), tag:'html' (badge) }
function choiceTile(card, o){
  o = o || {};
  return `<div class="choice${o.top?' top':''}">
      ${cardFace(card, {size:o.size||'md', onclick:o.onclick, badge:o.top ? '\u2605 BEST' : (o.tag||null), hp:o.hp, selected:o.top})}
      ${o.score ? `<div class="ch-score">${o.score}</div>` : ''}
      ${o.note ? `<div class="ch-note" title="Click to expand / collapse" onclick="this.classList.toggle('open')">${o.note}</div>` : ''}
    </div>`;
}

// a small square of art (or the specialty icon) for table rows
function artThumb(card){
  const src = artSrc(card), sp = card.type==='option' ? 'option' : specKey(card.sp);
  return `<span class="thumb sp-${sp}">${src ? `<img src="${src}" data-key="${artKey(card)}" alt="" onerror="artFailed(this)">` : (card.type==='option' ? svgIcon('option') : specIcon(card.sp))}</span>`;
}
