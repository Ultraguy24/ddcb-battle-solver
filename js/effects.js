// effects.js -- Special-effect (X button) helpers and the support-effect text parser -> tags.
// (Classic script: shares one global scope with the other js/*.js files; see index.html for load order.)

function wordToAtk(w){
  w=(w||'').toLowerCase();
  if(w.startsWith('circ') || w==='o') return 'o';
  if(w.startsWith('tri') || w==='t') return 't';
  if(w.startsWith('x') || w.startsWith('cross')) return 'x';
  return null;
}
const SPEC_NAME_MAP = {fire:'Fire', water:'Water', nature:'Nature', darkness:'Darkness', rare:'Rare'};
function parseFoeMultiplier(xt){
  const m = /^(fire|water|nature|darkness|rare)\s+foe\s+x(\d+)$/i.exec((xt||"").trim());
  if(!m) return null;
  return { spec: SPEC_NAME_MAP[m[1].toLowerCase()], mult: parseInt(m[2]) };
}
function parseNegateTag(xt){
  const m = /^(O|T|X)\s+to\s+0$/i.exec((xt||"").trim());
  return m ? m[1].toUpperCase() : null;
}
function isFirstStrikeXTag(xt){ return /^1st attack$/i.test((xt||"").trim()); }
function baseVal(card, atk){ return atk==='o'?card.o: atk==='t'?card.t: card.x; }

// Full official description: "If Opponent uses [X] Attack, it will miss. Then
// you counter with opponent's [X] attack power." Triggers when THIS card's
// owner presses Cross and the opponent happens to pick the matching attack --
// their hit is negated and replaced with a reflect using THEIR OWN stat at
// that attack type (which is why counter cards are always printed with X:0 --
// the plain Cross whiff is the fallback when the condition isn't met).
function parseCounterTag(xt){
  const m = /^(O|T|X)\s+counter$/i.exec((xt||"").trim()) || /^counter\s+(O|T|X)$/i.exec((xt||"").trim());
  return m ? m[1].toUpperCase() : null;
}
// "Attack Power becomes same as HP. HP becomes 10." -- own Cross damage is
// replaced by current HP, then HP is set to exactly 10 after the bout resolves.
function isCrashXTag(xt){ return /^crash$/i.test((xt||"").trim()); }
// "Recover the same amount of HP as the damage inflicted" -- lifesteal on Cross.
function isEatUpHpXTag(xt){ return /^eat[\s-]?up hp$/i.test((xt||"").trim()); }
// "Opponent's Support Effect is Voided. Can't Void Option Effect." -- voids
// the opponent's DIGIMON-card support effect specifically, not Option cards.
function xtGrantsJamming(xt){ return /^jamming$/i.test((xt||"").trim()); }

function effectiveDamage(attacker, atkKey, defender, valueKey){
  const vk = valueKey || atkKey;
  let val = baseVal(attacker, vk);
  if(atkKey==='x'){
    const fm = parseFoeMultiplier(attacker.xt);
    if(fm && defender.sp === fm.spec) val = val * fm.mult;
  }
  return val;
}

// ======================= SUPPORT-EFFECT PARSER =======================
// Card effect text -> tags the solver understands. Text is parsed one SENTENCE at a
// time, so an "If ..., " prefix only gates the effects in its own sentence ("If foe's
// Specialty is Nature, own Attack Power is doubled. Draw 1 card." must not gate the
// draw). A condition the solver can't evaluate (hand size, DP slot counts...) drops
// that sentence's effects instead of applying them as if the condition were met, and
// anything combat-relevant that no rule recognises is listed in tags.unmodelled so the
// UI can say "partly modeled" instead of silently scoring it as nothing.
const LEVEL_RANK = {R:0, A:1, C:2, U:3}; // the game's own level codes (decomp: card attr & 0xF), used by "own level is lower" conditions
const ATK_ALT = '(O|T|X|Circle|Triangle|Cross)(?![A-Za-z])';
const SPEC_ALT = '(fire|water|nature|dark(?:ness)?|rare)(?![A-Za-z])';
function rx(src, flags){ return new RegExp(src.replace(/\{A\}/g, ATK_ALT).replace(/\{SP\}/g, SPEC_ALT), flags||'i'); }
function normSpecWord(w){ w=(w||'').toLowerCase(); return w.startsWith('dark') ? 'Darkness' : (SPEC_NAME_MAP[w]||null); }
function normEffectText(t){
  return String(t||'').replace(/[\u2018\u2019\u02bc]/g,"'").replace(/[\u201c\u201d]/g,'"').replace(/\u00a0/g,' ').replace(/\s+/g,' ').trim();
}
function splitEffectSentences(t){
  return (t.match(/[^.!?]+(?:[.!?]+["']?|$)/g)||[t]).map(s=>s.trim()).filter(Boolean);
}

function parseEffectCondition(raw){
  const c = raw.replace(/[.\s]+$/,'').trim(); let m;
  if(/^both (?:players'? )?attacks? (?:are|is) different$/i.test(c)) return {kind:'attacksDiffer'};
  if(/^both (?:players'? )?attacks? (?:are|is) (?:the )?same$/i.test(c) || /^both players use the same attack$/i.test(c)) return {kind:'attacksSame'};
  if(m = rx(String.raw`^(?:opponent|foe) (?:used|uses) {A}(?: attack)?$`).exec(c)) return {kind:'foeAttack', attack:wordToAtk(m[1])};
  if(m = rx(String.raw`^own attack is (not )?{A}$`).exec(c)) return {kind:'ownAttack', attack:wordToAtk(m[2]), not:!!m[1]};
  if(m = rx(String.raw`^(?:opponent'?s|foe'?s) specialty is (not )?{SP}(?: or {SP})?$`).exec(c))
    return {kind:'foeSpec', specs:[normSpecWord(m[2]), m[3]?normSpecWord(m[3]):null].filter(Boolean), not:!!m[1]};
  if(m = rx(String.raw`^opponent is {SP}$`).exec(c)) return {kind:'foeSpec', specs:[normSpecWord(m[1])], not:false};
  if(m = rx(String.raw`^own specialty is {SP}$`).exec(c)) return {kind:'ownSpec', specs:[normSpecWord(m[1])]};
  if(/^both players'? specialties are the same$/i.test(c)) return {kind:'bothSpecSame'};
  if(m = /^own level is ([RCUA])$/i.exec(c)) return {kind:'ownLevel', lvl:m[1].toUpperCase()};
  if(m = /^opponent is level ([RCUA])$/i.exec(c) || /^opponent'?s level is ([RCUA])$/i.exec(c)) return {kind:'foeLevel', lvl:m[1].toUpperCase()};
  if(m = /^both levels are ([RCUA])$/i.exec(c)) return {kind:'bothLevel', lvl:m[1].toUpperCase()};
  if(/^own level is (?:below(?: opponent'?s)?|lower(?: than opponent'?s)?)$/i.test(c)) return {kind:'levelBelow'};
  if(/^(?:own )?HP (?:is|are) (?:less|lower) than (?:opponent'?s|foe'?s)(?: HP)?$/i.test(c)) return {kind:'ownHpLess'};
  if(/^own HP (?:is|are) (?:more|higher|greater) than (?:opponent'?s|foe'?s)(?: HP)?$/i.test(c)) return {kind:'ownHpMore'};
  if(/^(?:opponent'?s|foe'?s) HP (?:is|are) (?:less|lower) than own(?: HP)?$/i.test(c)) return {kind:'foeHpLess'};
  if(m = /^own HP (?:is|are) less than (\d+)$/i.exec(c)) return {kind:'ownHpUnder', n:+m[1]};
  if(m = /^(?:opponent'?s|foe'?s) HP (?:is|are) more than (\d+)$/i.exec(c)) return {kind:'foeHpOver', n:+m[1]};
  if(m = /^(?:opponent'?s|foe'?s) HP (?:is|are) (\d+)\+$/i.exec(c)) return {kind:'foeHpAtLeast', n:+m[1]};
  // hand / DP-slot sizes (game operands 21-24)
  if(m = /^own cards in hand (?:is|are) (\d+) or more$/i.exec(c)) return {kind:'ownHandAtLeast', n:+m[1]};
  if(m = /^(\d+) or less cards left in own hand$/i.exec(c)) return {kind:'ownHandAtMost', n:+m[1]};
  if(m = /^(?:opponent|foe) has more than (\d+) cards in DP slot$/i.exec(c)) return {kind:'foeDpOver', n:+m[1]};
  return {kind:'unknown', text:c};
}

// x = {own, foe (cards), ownHp, foeHp, ownAtk, foeAtk, ownHandCount, foeHandCount, ownDpCount, foeDpCount} from the
// point of view of the player whose support card carries the condition. The engine builds x at the moment the
// effect runs (see bout.js), so earlier effects in the same bout are already reflected.
function conditionHolds(c, x){
  if(typeof c==='string') c = {kind:c};
  switch(c.kind){
    case 'attacksDiffer': return x.ownAtk !== x.foeAtk;
    case 'attacksSame':   return x.ownAtk === x.foeAtk;
    case 'foeAttack':     return x.foeAtk === c.attack;
    case 'ownAttack':     return c.not ? x.ownAtk !== c.attack : x.ownAtk === c.attack;
    case 'foeSpec':       return c.specs.includes(x.foe.sp) !== !!c.not;
    case 'ownSpec':       return c.specs.includes(x.own.sp);
    case 'bothSpecSame':  return !!x.own.sp && x.own.sp === x.foe.sp;
    case 'ownLevel':      return x.own.lvl === c.lvl;
    case 'foeLevel':      return x.foe.lvl === c.lvl;
    case 'bothLevel':     return x.own.lvl === c.lvl && x.foe.lvl === c.lvl;
    case 'levelBelow':    return LEVEL_RANK[x.own.lvl] < LEVEL_RANK[x.foe.lvl];
    case 'ownHpLess':     return x.ownHp < x.foeHp;
    case 'ownHpMore':     return x.ownHp > x.foeHp;
    case 'foeHpLess':     return x.foeHp < x.ownHp;
    case 'ownHpUnder':    return x.ownHp < c.n;
    case 'foeHpOver':     return x.foeHp > c.n;
    case 'foeHpAtLeast':  return x.foeHp >= c.n;
    case 'ownHandAtLeast': return x.ownHandCount >= c.n;
    case 'ownHandAtMost':  return x.ownHandCount <= c.n;
    case 'foeDpOver':      return x.foeDpCount > c.n;
    default:              return false; // unknown conditions never fire
  }
}
function tagActive(t, x){ return !t.condition || conditionHolds(t.condition, x); }

// One rule = [regex, producer]. Rules run in order and each match is blanked out of the
// working text so a more specific rule can't be double-counted by a more general one
// below it (e.g. "Boost own X attack power +N" vs "Boost own attack power +N").
const EFFECT_RULES = [
  // ---- which attack gets used
  [rx(String.raw`both players use {A}`),                             m=>[{type:'forceBothAttack', attack:wordToAtk(m[1])}]],
  [rx(String.raw`forces? both players? (?:to use|to choose) {A}`),   m=>[{type:'forceBothAttack', attack:wordToAtk(m[1])}]],
  [rx(String.raw`both players'? attacks? become {A}`),               m=>[{type:'forceBothAttack', attack:wordToAtk(m[1])}]],
  [rx(String.raw`opponent uses {A}(?: attack)?`),                    m=>[{type:'forceOppAttack', attack:wordToAtk(m[1])}]],
  [rx(String.raw`change it to {A}`),                                 m=>[{type:'forceOppAttack', attack:wordToAtk(m[1])}]],
  [rx(String.raw`own attack (?:becomes|is) ['"]?\s*eat[ -]?up(?: HP)?[.'"]*`), ()=>[{type:'lockOwnAttack', attack:'x'}, {type:'eatUpHp'}]],
  [rx(String.raw`own attack becomes {A}`),                           m=>[{type:'lockOwnAttack', attack:wordToAtk(m[1])}]],
  [rx(String.raw`\buse {A} and\b`),                                  m=>[{type:'lockOwnAttack', attack:wordToAtk(m[1])}]],
  // "O and T attack power are 0" zeroes those attacks for whoever plays it. It does NOT switch you to the
  // third attack: support is chosen after the attack, so a locked-in Circle just deals 0 (seen in play with Tsukaimon).
  [rx(String.raw`{A} and {A} attack power (?:are|is|becomes?) 0`),   m=>[{type:'zeroOwnAttack', attack:wordToAtk(m[1])}, {type:'zeroOwnAttack', attack:wordToAtk(m[2])}]],
  // ---- turn order
  [rx(String.raw`attack first`),                                     ()=>[{type:'firstStrike'}]],
  // "Counterattack (Attack Second)" is ONE game effect (decomp: support action 52). Cards print it as
  // "O counter attack, attack second" (only against that button), "Counterattack. Attack second." or a
  // bare conditional "attack second". See bout.js for what it does.
  [rx(String.raw`{A} counter ?attack`),                              m=>[{type:'counterAttack', onFoeAttack:wordToAtk(m[1])}]],
  [rx(String.raw`counter ?attack`),                                  ()=>[{type:'counterAttack'}]],
  [rx(String.raw`attack second`),                                    ()=>[{type:'counterAttack'}]],
  // ---- both players' attack numbers
  [rx(String.raw`both players boost attack(?: power)? (?:by )?([+-]?\d+)`), m=>[{type:'boostBothAttack', amount:parseInt(m[1])}]],
  [rx(String.raw`(boost|lower) both players'? attack(?: power)? (?:by )?([+-]?)\s*(\d+)`), m=>[{type:'boostBothAttack', amount:(/lower/i.test(m[1])||m[2]==='-'?-1:1)*parseInt(m[3])}]],
  [rx(String.raw`both players'? attack(?: power)? (?:become|becomes|is|are) 0`), ()=>[{type:'zeroBothAttack'}]],
  // ---- own attack number
  [rx(String.raw`own attack power \+(\d+) & HP \+(\d+)`),            m=>[{type:'boostOwnAttack', amount:+m[1]}, {type:'healSelf', amount:+m[2]}]],
  [rx(String.raw`boost (?:own )?{A} attack(?: power)? (?:by )?([+-]?\d+)`), m=>[{type:'boostOwnAttackSpecific', attack:wordToAtk(m[1]), amount:parseInt(m[2])}]],
  [rx(String.raw`(boost|lower|reduce) (?:own )?attack(?: power)? (?:by )?([+-]?)\s*(\d+)`), m=>[{type:'boostOwnAttack', amount:(/lower|reduce/i.test(m[1])||m[2]==='-'?-1:1)*parseInt(m[3])}]],
  [rx(String.raw`own {A} attack(?: power)? (?:is|are) doubled`),     m=>[{type:'doubleOwnAttack', attack:wordToAtk(m[1])}]],
  // ---- effects that scale with hand size / DP slot / HP (game operands 21-24, register)
  [rx(String.raw`add(?:ed)? number of cards in hand x(\d+) to own attack(?: power)?`),         m=>[{type:'boostOwnAttackPerCount', source:'hand', per:+m[1]}]],
  [rx(String.raw`add(?:ed)? number of DP cards in DP slot x(\d+) to own attack(?: power)?`),   m=>[{type:'boostOwnAttackPerCount', source:'dp', per:+m[1]}]],
  [rx(String.raw`add(?:ed)? number of DP cards in DP slot x(\d+) to own HP`),                  m=>[{type:'boostOwnHpPerCount', source:'dp', per:+m[1]}]],
  [rx(String.raw`own attack(?: power)? (?:is|are) boosted by the number of own HP`),            ()=>[{type:'boostOwnAttackByHp'}]],
  [rx(String.raw`copy opponent'?s attack power, HP,? and specialty`),                            ()=>[{type:'copyOppAttackToSelf'}, {type:'copyOppHpToSelf'}, {type:'copyOppSpecToSelf'}]],
  // the discard itself is a clause the parser ignores; what it discarded sets the count ("register"): the source is filled in from the card text
  [rx(String.raw`multiply (?:own )?attack(?: power)? by number (?:of discards|discarded)`),     ()=>[{type:'multiplyOwnAttackByCount', source:null, discard:true}]],
  [rx(String.raw`recover HP, number of discards x(\d+)`),                                       m=>[{type:'healSelfPerCount', source:null, per:+m[1], discard:true}]],
  [rx(String.raw`own {A} attack(?: power)? (?:is|are) (tripled|halved)`), m=>[{type:'multiplyOwnAttack', attack:wordToAtk(m[1]), mult:/tripled/i.test(m[2])?3:0.5}]],
  [rx(String.raw`own attack(?: power)? (?:is|are) (doubled|tripled|halved)`), m=>[{type:'multiplyOwnAttack', mult:{doubled:2, tripled:3, halved:0.5}[m[1].toLowerCase()]}]],
  [rx(String.raw`own attack(?: power)? becomes (\d+)`),              m=>[{type:'setOwnAttack', value:+m[1]}]],
  [rx(String.raw`own (?:{A} )?attack(?: power)? (?:is|becomes|matches) (?:the )?(?:same as )?(?:own )?HP(?:, then own HP are halved)?`),
    m=>[{type:'ownAttackEqualsHp', attack:m[1]?wordToAtk(m[1]):null, thenHalve:/then own HP are halved/i.test(m[0])}]],
  // ---- opponent's attack number
  [rx(String.raw`(?:lower|reduce) (?:opponent'?s|foe'?s)(?: {A})? (?:attack|power)(?: power)? to (\d+)`), m=>{
    const atk = m[1] ? wordToAtk(m[1]) : null, v = +m[2];
    return [v===0 ? {type:'zeroOppAttack', attack:atk} : {type:'capOppAttack', attack:atk, value:v}];
  }],
  [rx(String.raw`(?:lower|reduce) (?:opponent'?s|foe'?s)(?: {A})? attack(?: power)? (?:by )?-?\s*(\d+)`), m=>[{type:'lowerOppAttack', attack:m[1]?wordToAtk(m[1]):null, amount:+m[2]}]],
  [rx(String.raw`\b(?:opponent'?s|foe'?s|his) (?:{A} )?attack(?: power)? (?:is|are|goes to|go to|becomes?) (\d+)`), m=>{
    const atk = m[1] ? wordToAtk(m[1]) : null, v = +m[2];
    return [v===0 ? {type:'zeroOppAttack', attack:atk} : {type:'setOppAttack', attack:atk, value:v}];
  }],
  [rx(String.raw`\b(?:opponent'?s|his) attack(?: power)? (?:is|are) (doubled|tripled|halved)`), m=>[{type:'scaleOppAttack', mult:{doubled:2, tripled:3, halved:0.5}[m[1].toLowerCase()]}]],
  [rx(String.raw`opponent'?s attack changes`), ()=>[{type:'redirectOtherAttackValue', map:{o:'t', t:'x', x:'o'}}]], // Disrupt Ray: swaps only the damage NUMBER used, not the button pressed (confirmed by play)
  // ---- HP
  [rx(String.raw`(?:^|[\s,.])attack(?: power)? (?:is|are) halved`),                          ()=>[{type:'multiplyOwnAttack', mult:0.5}]],   // bare form = own (opponent forms were consumed above)
  [rx(String.raw`both players'? HP are halved`),                     ()=>[{type:'halveSelfHp'}, {type:'halveOppHp'}]],
  [rx(String.raw`HP of both players are (\d+)`),                     m=>[{type:'setSelfHp', amount:+m[1]}, {type:'setOppHp', amount:+m[1]}]],
  [rx(String.raw`recover (?:foe'?s|opponent'?s) HP (?:by )?\+?(\d+)`), m=>[{type:'healOpp', amount:+m[1]}]],
  [rx(String.raw`recover (?:own )?HP,? (?:by )?\+?(\d+)`),           m=>[{type:'healSelf', amount:+m[1]}]],
  [rx(String.raw`own HP (?:are|is) halved`),                         ()=>[{type:'halveSelfHp'}]],
  [rx(String.raw`(?:opponent'?s|foe'?s) HP (?:are|is) halved`),      ()=>[{type:'halveOppHp'}]],
  [rx(String.raw`(?:opponent'?s|foe'?s) HP (?:are|is) doubled`),     ()=>[{type:'doubleOppHp'}]],
  [rx(String.raw`own HP becomes same as opponent'?s`),               ()=>[{type:'copyOppHpToSelf'}]],
  [rx(String.raw`opponent'?s HP become same as own`),                ()=>[{type:'copySelfHpToOpp'}]],
  [rx(String.raw`own HP becomes (\d+)`),                             m=>[{type:'setSelfHp', amount:+m[1]}]],
  [rx(String.raw`(?:opponent'?s|foe'?s) HP (?:becomes|become) (\d+)`), m=>[{type:'setOppHp', amount:+m[1]}]],
  [rx(String.raw`switch HP with opponent`),                          ()=>[{type:'swapHp'}]],
  // ---- voids and specialty changes
  [rx(String.raw`opponent'?s support and option effects are voided`), ()=>[{type:'voidOppSupport', options:true}]],
  [rx(String.raw`opponent'?s support effects? (?:is|are) voided`),   ()=>[{type:'voidOppSupport', options:false}]],
  [rx(String.raw`changes? own specialty to {SP}`),                   m=>[{type:'setOwnSpec', spec:normSpecWord(m[1])}]],
  [rx(String.raw`changes? (?:opponent'?s|foe'?s) specialty to {SP}`), m=>[{type:'setOppSpec', spec:normSpecWord(m[1])}]],
  [rx(String.raw`changes? both players'? specialt(?:y|ies) to {SP}`), m=>[{type:'setBothSpec', spec:normSpecWord(m[1])}]],
  [rx(String.raw`swap own specialty with opponent'?s specialty`),    ()=>[{type:'swapSpec'}]],
  [rx(String.raw`opponent'?s specialty becomes same as own specialty`), ()=>[{type:'copyOwnSpecToOpp'}]],
];
// Texts that never matter to the damage / HP maths: digivolution rules and revival text
// (a revived Digimon still loses the bout), plus clause-level upkeep next to a real effect
// (deck, hand and DP-slot changes). Whatever is left after the rules and these has
// combat-sounding words in it gets reported as unmodelled.
const WHOLE_IGNORE = [
  /^can (?:digivolve|disregard)\b/i, /^digivolve a\b/i, /^downgrade\b/i, /^hp doubles if successful/i,
  /^(?:no effect|none)\b/i, /^(?:digimon )?ko'?d\b/i, /^battle is still lost/i
];
const CLAUSE_IGNORE = [
  /^(?:randomly )?discard\b/i, /^(?:opponent|foe) discards\b/i, /^both players discard\b/i, /^draw\b/i,
  /^(?:move|return|pick|look|shuffle)\b/i
];
const COMBAT_WORDS = /attack|power|\bHP\b|specialty|level|void|counter|first|second|swap|copy|recover|boost|lower|reduce|doubl|halv|tripl|multipl|\badd\b|switch/i;

function parseEffectBody(body){
  if(WHOLE_IGNORE.some(r=>r.test(body.trim()))) return {found:[], left:[]};
  let work = ' '+body+' ';
  const found = [];
  EFFECT_RULES.forEach(([re, make])=>{
    let m, guard = 0;
    while((m = re.exec(work)) && guard++ < 5){
      make(m).forEach(t=>found.push(t));
      work = work.slice(0, m.index) + ' ' + work.slice(m.index + m[0].length);
    }
  });
  const left = work.split(/[,;&]| and | then /i).map(s=>s.replace(/\s+/g,' ').replace(/^[\s.'"]+|[\s.'"]+$/g,''))
    .filter(s=>s && COMBAT_WORDS.test(s) && !CLAUSE_IGNORE.some(r=>r.test(s)));
  return {found, left};
}

const _effectParseCache = new Map();
// Several phrases of one card can describe the same counter effect ("O counter attack. Attack second.").
function dedupeCounterTags(tags){
  const ca = tags.filter(t=>t.type==='counterAttack'); if(ca.length < 2) return;
  const keep = ca.find(t=>t.onFoeAttack) || ca[0];
  const keepAll = ca.filter(t=>t.onFoeAttack ? true : t===keep && !ca.some(u=>u.onFoeAttack));
  ca.forEach(t=>{ if(!keepAll.includes(t)) tags.splice(tags.indexOf(t), 1); });
}
function parseEffectTagsCached(text, fromOption){
  const tags = []; tags.unmodelled = [];
  if(!text) return tags;
  const key = (fromOption?'o|':'d|')+text;
  const hit = _effectParseCache.get(key);
  if(hit) return hit;
  splitEffectSentences(normEffectText(text)).forEach(sentence=>{
    let cond = null, body = sentence;
    const mc = /^if\s+(.+?),\s*(.+)$/i.exec(sentence);
    if(mc){ cond = parseEffectCondition(mc[1]); body = mc[2]; }
    const {found, left} = parseEffectBody(body);
    if(cond && cond.kind==='unknown'){ if(found.length || left.length) tags.unmodelled.push(sentence); return; }
    found.forEach(t=>{ if(cond) t.condition = cond; t.fromOption = fromOption; tags.push(t); });
    left.forEach(l=>tags.unmodelled.push(l));
  });
  dedupeCounterTags(tags);
  tags.forEach(t=>{ if(t.source===null) t.source = /hand/i.test(text) && !/DP/i.test(text) ? 'hand' : 'dp'; });
  _effectParseCache.set(key, tags);
  return tags;
}
// Returns a private copy carrying the card's support-effect speed (1 slow .. 3 fast; the arrow on
// the card). Not in cards.json yet -- an optional `speed` field on a card is honoured.
function parseEffectTags(text, card){
  const shared = parseEffectTagsCached(text, !!(card && card.type==='option'));
  const out = shared.slice(); out.unmodelled = shared.unmodelled;
  out.speed = (card && validSpeed(card.speed)) || DEFAULT_SUPPORT_SPEED;
  out.card = card || null;           // lets the engine take the played card out of the hand count
  return out;
}
