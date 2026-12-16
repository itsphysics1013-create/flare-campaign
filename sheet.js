// Character sheet reader shared by the DM and player sites. Reads the form fields of a D&D Beyond PDF export.
(function(){
'use strict';
const norm=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const DIE={monster:10,barbarian:12,fighter:10,paladin:10,ranger:10,bard:8,cleric:8,druid:8,monk:8,rogue:8,warlock:8,artificer:8,sorcerer:6,wizard:6};
const CAST={bard:'cha',sorcerer:'cha',warlock:'cha',paladin:'cha',cleric:'wis',druid:'wis',ranger:'wis',wizard:'int',artificer:'int'};
const num=v=>{const m=/-?\+?\d+/.exec(String(v||'').replace('−','-'));return m?parseInt(m[0].replace('+',''),10):null};
function libUrl(){const s=document.currentScript||[...document.scripts].find(x=>/sheet\.js/.test(x.src));return new URL('pdf-lib.min.js',s.src).href}
const LIB=libUrl(); let libP=null;
function lib(){return libP||(libP=new Promise((res,rej)=>{if(window.PDFLib)return res(window.PDFLib);const s=document.createElement('script');s.src=LIB;s.onload=()=>res(window.PDFLib);s.onerror=()=>rej(new Error('Could not load the PDF reader.'));document.head.appendChild(s)}))}
// Dec 15: D&D Beyond writes long values as hex strings broken over several lines; pdf-lib does not skip the line breaks, so the
// text came out shifted by a byte (garbled). Strip everything that is not a hex digit before decoding.
function hexFix(P,v){ try{ if(P.PDFHexString&&v instanceof P.PDFHexString){ const raw=String(v.asString?v.asString():v.value||''), h=raw.replace(/[^0-9a-fA-F]/g,''); if(h.length!==raw.length) return P.PDFHexString.of(h).decodeText() } }catch(e){} return v.decodeText?v.decodeText():(v.asString?v.asString():String(v)).replace(/^\//,'') }
async function parse(bytes){ const P=await lib(); let doc; try{doc=await P.PDFDocument.load(bytes,{ignoreEncryption:true,updateMetadata:false})}catch(e){throw new Error('That file could not be read as a PDF.')}
  const fields={}; let list=[]; try{list=doc.getForm().getFields()}catch(e){}
  for(const f of list){ let v=''; try{ if(typeof f.getText==='function') v=f.getText()||''; else if(typeof f.isChecked==='function') v=f.isChecked()?'yes':''; else if(typeof f.getSelected==='function') v=(f.getSelected()||[]).join(', ') }catch(e){} if(v!=='') fields[f.getName()]=String(v).trim(); }
  if(!Object.keys(fields).length){ try{ const T=P.PDFName.of('T'), V=P.PDFName.of('V'); doc.context.enumerateIndirectObjects().forEach(([ref,obj])=>{ if(!(obj instanceof P.PDFDict)) return; const t=obj.get(T), v=obj.get(V); if(!t||!v) return; const name=t.decodeText?t.decodeText():String(t), val=hexFix(P,v); if(name&&val!==''&&!(name in fields)) fields[name]=String(val).trim() }) }catch(e){} }
  if(!Object.keys(fields).length) throw new Error('This PDF has no form fields to read. In D&D Beyond use "Export to PDF" on the character sheet; a printed or scanned copy cannot be read.');
  return fields; }
function stats(fields){ const N={}; for(const [k,v] of Object.entries(fields)){ if(!(norm(k) in N)) N[norm(k)]=v } for(const [k,v] of Object.entries(fields)){ const b=norm(k).replace(/\d+$/,''); if(b&&!(b in N)) N[b]=v } const g=(...ks)=>{for(const k of ks){if(N[k]!=null&&N[k]!=='')return N[k]}return ''};
  const cl=g('classlevel','classandlevel','class'), classes=[]; String(cl).split(/[\/,]/).forEach(p=>{const m=/([A-Za-z' ]+?)\s*(\d+)\s*$/.exec(p.trim()); if(m) classes.push({c:m[1].trim(),l:+m[2]})});
  const level=classes.reduce((a,x)=>a+x.l,0)||num(g('level','characterlevel'))||1, ab={};
  for(const a of ['str','dex','con','int','wis','cha']){ const full={str:'strength',dex:'dexterity',con:'constitution',int:'intelligence',wis:'wisdom',cha:'charisma'}[a]; let sc=num(g(a,full,a+'score')), md=num(g(a+'mod',full+'mod',a+'modifier'));
    if(sc!=null&&sc<=5&&md!=null&&md>5){const t=sc;sc=md;md=t} if(md==null&&sc!=null) md=Math.floor((sc-10)/2); ab[a]={score:sc,mod:md}; }
  const sk={}; for(const s of ['arcana','religion','nature','perception','insight','investigation','stealth','athletics','survival','medicine','history','acrobatics','deception','intimidation','performance','persuasion','sleightofhand']) sk[s]=num(g(s)); sk.animalhandling=num(g('animalhandling','animal'));
  const sv={}; for(const [a,full] of [['str','strength'],['dex','dexterity'],['con','constitution'],['int','intelligence'],['wis','wisdom'],['cha','charisma']]) sv[a]=num(g('st'+full,full+'save',full+'savingthrow',a+'save'));
  // spells, slots, hit dice and defences as the sheet lists them
  const spells=[], slots={}; let lvl=0; const idx=k=>{const m=/(\d+)$/.exec(k);return m?+m[1]:-1}, F=Object.entries(fields);
  const heads={}; F.forEach(([k,v])=>{ if(/^spellHeader\d+$/.test(k)){ const m=/(\d)(st|nd|rd|th)\s+LEVEL/i.exec(v); heads[idx(k)]=/CANTRIP/i.test(v)?0:(m?+m[1]:null) } });
  F.forEach(([k,v])=>{ if(/^spellSlotHeader\d+$/.test(k)){ const L=heads[idx(k)], m=/(\d+)\s+(Slots?|Pact)/i.exec(v); if(L&&m) slots[L]={m:+m[1],u:0} } });
  // Dec 15: the sheet lists only the levels it has spells at; the slots at the other levels come from the class table
  { const T=tableSlots(cl,/Occultist Guild/i.test(Object.entries(fields).filter(([k])=>/^FeaturesTraits/i.test(k)).map(([,v])=>v).join(' '))); Object.entries(T).forEach(([L,n])=>{ if(!slots[L]) slots[L]={m:n,u:0} }) }
  F.filter(([k])=>/^spellName\d+$/.test(k)).sort((a,b)=>idx(a[0])-idx(b[0])).forEach(([k,v])=>{ const i=idx(k), dur=fields['spellDuration'+i]||''; spells.push({n:v.replace(/\s*\[.*$/,'').replace(/\s*\((?!ritual\))[^)]{4,}\)\s*$/i,'').trim(),src:fields['spellSource'+i]||'',ct:fields['spellCastingTime'+i]||'',rng:fields['spellRange'+i]||'',dur:dur.replace(/^Concentration,\s*/i,''),conc:/concentration/i.test(dur),page:fields['spellPage'+i]||''}) });
  const hd=/(\d+)d(\d+)/.exec(g('total','hitdice','hd')||''), defs=g('defenses')||'', res=[], imm=[];
  defs.split(/\n|;/).forEach(line=>{ const m=/(Resistances?|Immunities|Immunity)\s*[-:]\s*(.+)/i.exec(line); if(m) m[2].split(/,|\band\b/).forEach(w=>{ const t=w.trim().toLowerCase().split(' ')[0]; if(t) (/^Res/i.test(m[1])?res:imm).push(t) }) });
  const money={}; ['cp','sp','ep','gp','pp'].forEach(c=>{ const v=num(fields[c.toUpperCase()]); money[c]=v==null?0:v });
  const items=[]; F.filter(([k])=>/^Eq Name\d+$/.test(k)).sort((a,b)=>idx(a[0])-idx(b[0])).forEach(([k,v])=>{ const q=num(fields['Eq Qty'+idx(k)]); if(v) items.push({n:v.trim(),qty:q==null?1:q}) });
  return {sAtk:num(g('spellatkbonus0','spellatkbonus','spellattackbonus')),sDc:num(g('spellsavedc0','spellsavedc')),weapons:weapons(fields),money,items,spells,slots,hitDie:hd?+hd[2]:null,hitDice:hd?+hd[1]:null,res,imm,name:g('charactername','charname','name'),player:g('playername','player'),classText:cl,classes,level,species:g('race','species'),langs:langs(g('languages','proficiencieslang','proficienciesandlanguages','otherproficiencieslanguages','otherprofs')),background:g('background'),ab,skills:sk,saves:sv,
    ac:num(g('ac','armorclass')),init:num(g('init','initiative')),speed:g('speed'),maxhp:num(g('maxhp','hpmax','hitpointmaximum','maxhitpoints')),pb:num(g('profbonus','proficiencybonus'))||2+Math.floor((level-1)/4),
    pp:num(g('passive1','passiveperception','passivewisdomperception','passive')),shield:Object.values(fields).some(v=>/\bshield\b/i.test(v))}; }
// languages a character speaks (Dec 14): the D&D Beyond sheet keeps them under === LANGUAGES === in ProficienciesLang
// spell slots by class level (2024 tables): full casters, half casters (rounded up), and a warlock's Pact Magic slots
const FULL=[[2],[3],[4,2],[4,3],[4,3,2],[4,3,3],[4,3,3,1],[4,3,3,2],[4,3,3,3,1],[4,3,3,3,2],[4,3,3,3,2,1],[4,3,3,3,2,1],[4,3,3,3,2,1,1],[4,3,3,3,2,1,1],[4,3,3,3,2,1,1,1],[4,3,3,3,2,1,1,1],[4,3,3,3,2,1,1,1,1],[4,3,3,3,3,1,1,1,1],[4,3,3,3,3,2,1,1,1],[4,3,3,3,3,2,2,1,1]];
const OCC=[[3,[2]],[4,[3]],[7,[4,2]],[10,[4,3]],[14,[4,3,2]],[17,[4,3,3]],[19,[4,3,3,1]]];
function tableSlots(cls,occult){ let cl=0, pact=null, occ=null; String(cls||'').split(/[\/,]/).forEach(p=>{ const m=/([A-Za-z' ]+?)\s*(\d+)\s*$/.exec(p.trim()); if(!m) return; const c=m[1].trim().toLowerCase().split(' ')[0], l=+m[2];
    if(['bard','cleric','druid','sorcerer','wizard'].includes(c)) cl+=l; else if(['paladin','ranger','artificer'].includes(c)) cl+=Math.ceil(l/2); else if(c==='warlock') pact={n:l>=17?4:l>=11?3:l>=2?2:1,l:Math.min(5,Math.ceil(l/2))}; else if(c==='monster'&&occult&&l>=3) occ=OCC.filter(r=>r[0]<=l).pop()[1]; });
  const out={}; if(cl>0) FULL[Math.min(20,cl)-1].forEach((n,i)=>out[i+1]=n); if(occ) occ.forEach((n,i)=>out[i+1]=(out[i+1]||0)+n); if(pact) out[pact.l]=(out[pact.l]||0)+pact.n; return out }
function langs(t){ t=String(t||''); if(!t) return []; let m=/LANGUAGES\s*[=:\-]*\s*([\s\S]*?)(?:={3}|$)/i.exec(t)||/Languages?\s*[:\-]\s*([^\n]*)/i.exec(t); let x=m?m[1]:(/armou?r|weapon|tool|===/i.test(t)?'':t); return x.split(/[,;\n]+/).map(w=>w.replace(/\(.*?\)/g,'').trim()).filter(w=>w&&w.length<30&&!/^none$/i.test(w)) }
function weapons(fields){ const out=[], F=Object.entries(fields||{}), by={}; F.forEach(([k,v])=>{ const n=norm(k); let m;
    if((m=/^wpnname(\d*)$/.exec(n))){ const i=m[1]||'1'; (by[i]=by[i]||{}).n=v } else if((m=/^wpn(\d+)atkbonus$/.exec(n))){ (by[m[1]]=by[m[1]]||{}).hit=v } else if((m=/^wpn(\d+)damage$/.exec(n))){ (by[m[1]]=by[m[1]]||{}).dmg=v } else if((m=/^wpnnotes?(\d+)$/.exec(n))){ (by[m[1]]=by[m[1]]||{}).note=v } });
  Object.keys(by).sort((a,b)=>a-b).forEach(i=>{ const w=by[i]; if(w.n&&String(w.n).trim()) out.push({n:String(w.n).trim(),hit:String(w.hit||'').trim(),dmg:String(w.dmg||'').trim(),note:String(w.note||'').trim()}) }); return out }
function checks(st){ const out=[], fmt=n=>(n>=0?'+':'')+n, cn=st.classes.map(x=>x.c.toLowerCase().split(' ')[0]);
  const dieOf=i=>DIE[cn[i]]||(st.classes.length===1?st.hitDie:null);
  if(st.classes.length&&st.ab.con.mod!=null&&cn.every((c,i)=>dieOf(i))){ let hp=0; st.classes.forEach((x,i)=>{const d=dieOf(i); hp+=i===0?d+(x.l-1)*(d-2):x.l*(d-2)}); hp+=st.ab.con.mod*st.level;
    if(st.maxhp==null) out.push({k:'hp',lvl:'note',t:'Rule 1.4, maximum hit points: this character should have '+hp+' hit points before any feat or species bonus. The sheet\'s number could not be read.',want:hp});
    else if(st.maxhp!==hp) out.push({k:'hp',lvl:st.maxhp<hp?'fix':'check',t:'Rule 1.4, maximum hit points: full Hit Die at level 1, then the Hit Die\'s maximum minus 2 each level, gives '+hp+' before any feat or species bonus. The sheet says '+st.maxhp+'.',want:hp});
    else out.push({k:'hp',lvl:'ok',t:'Hit points match rule 1.4 ('+hp+').'}); }
  else out.push({k:'hp',lvl:'note',t:'Rule 1.4, maximum hit points, could not be checked: the class or Constitution was not readable.'});
  if(st.ab.wis.mod!=null){ if(st.init==null||st.init!==st.ab.wis.mod) out.push({k:'init',lvl:st.init==null?'note':'fix',t:'Rule 3.6, initiative uses Wisdom: it should be '+fmt(st.ab.wis.mod)+' plus any feat bonus.'+(st.init!=null?' The sheet says '+fmt(st.init)+'.':''),want:st.ab.wis.mod}); else out.push({k:'init',lvl:'ok',t:'Initiative matches rule 3.6 (Wisdom).'}); }
  const swap=(skill,to,rule,why)=>{ const cur=st.skills[skill], im=st.ab.int.mod, tm=st.ab[to].mod; if(cur==null||im==null||tm==null||to==='int') return; const want=cur-im+tm; if(want!==cur) out.push({k:skill,lvl:'fix',t:'Rule '+rule+', '+why+': '+skill.charAt(0).toUpperCase()+skill.slice(1)+' should be '+fmt(want)+'. The sheet says '+fmt(cur)+'.',want}); };
  if(cn.some(c=>c==='cleric'||c==='paladin')) swap('religion','wis','3.4','Religion uses Wisdom for clerics and paladins');
  if(cn.some(c=>c==='druid'||c==='ranger')) swap('nature','wis','3.4','Nature uses Wisdom for druids and rangers');
  const ca=cn.map(c=>CAST[c]).filter(Boolean)[0]; if(ca) swap('arcana',ca,'3.5','Arcana uses the spellcasting ability');
  // arithmetic the sheet should agree with itself on
  for(const a of ['str','dex','con','int','wis','cha']){ const A=st.ab[a]; if(A.score!=null&&A.mod!=null&&A.mod!==Math.floor((A.score-10)/2)) out.push({k:'ab'+a,lvl:'fix',t:'Sheet error: '+a.toUpperCase()+' '+A.score+' should give a modifier of '+fmt(Math.floor((A.score-10)/2))+', not '+fmt(A.mod)+'.'}); if(A.score!=null&&(A.score<3||A.score>20)) out.push({k:'abr'+a,lvl:'check',t:'Check: '+a.toUpperCase()+' is '+A.score+', outside the usual 3 to 20.'}); }
  const pbWant=2+Math.floor((st.level-1)/4); if(st.pb!==pbWant) out.push({k:'pb',lvl:'fix',t:'Sheet error: proficiency bonus at level '+st.level+' is '+fmt(pbWant)+', not '+fmt(st.pb)+'.'});
  if(st.pp!=null&&st.skills.perception!=null&&st.pp!==10+st.skills.perception) out.push({k:'pp',lvl:'check',t:'Check: passive Perception is usually 10 plus Perception ('+(10+st.skills.perception)+'). The sheet says '+st.pp+'; a feat can explain a higher number.'});
  if(!st.classes.length) out.push({k:'cls',lvl:'check',t:'Check: the class and level could not be read ("'+(st.classText||'blank')+'").'});
  if(st.level>3) out.push({k:'lvl',lvl:'check',t:'Check: level '+st.level+'. Regalport runs at levels 1 to 3.'});
  if(st.ac!=null&&(st.ac<8||st.ac>22)) out.push({k:'ac',lvl:'check',t:'Check: AC '+st.ac+' is unusual at this level.'});
  out.push({k:'att',lvl:'note',t:'Rule 2.7: attunement slots equal the proficiency bonus, so '+st.pb+'.'});
  if(st.shield) out.push({k:'shield',lvl:'note',t:'Rule 5.8: the shield counts twice against ranged weapon attacks'+(st.ac!=null?', so AC '+(st.ac+2)+' against those':'')+'.'});
  return out; }
// small file store (the PDF itself stays on this device)
function db(){return new Promise((res,rej)=>{const r=indexedDB.open('flare-sheets',1);r.onupgradeneeded=()=>r.result.createObjectStore('f');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)})}
async function putFile(key,blob){const d=await db();return new Promise((res,rej)=>{const t=d.transaction('f','readwrite');t.objectStore('f').put(blob,key);t.oncomplete=()=>res();t.onerror=()=>rej(t.error)})}
async function getFile(key){const d=await db();return new Promise((res,rej)=>{const q=d.transaction('f').objectStore('f').get(key);q.onsuccess=()=>res(q.result||null);q.onerror=()=>rej(q.error)})}
async function delFile(key){const d=await db();return new Promise(res=>{const t=d.transaction('f','readwrite');t.objectStore('f').delete(key);t.oncomplete=()=>res()})}
// Short summaries in our own words (not book text). Shared by both sites through sheet.js.
const FEATS={
'Alert':'Add your Proficiency Bonus to Initiative. Right after rolling Initiative you can swap your result with a willing ally.',
'Crafter':'Three artisan tools; 20% off nonmagical gear; after a Long Rest craft one simple item that lasts until your next Long Rest.',
'Healer':'With a Healer\'s Kit (Utilize action) a creature spends one Hit Die and heals that roll + your Proficiency Bonus. Reroll any 1 on your healing dice.',
'Lucky':'Luck Points equal to your Proficiency Bonus per Long Rest. Spend 1 for Advantage on your d20 Test, or to give Disadvantage to an attack against you.',
'Magic Initiate':'Two cantrips and one level 1 spell from one list. Cast the level 1 spell once per Long Rest for free, or with your slots.',
'Musician':'Three instruments. After a Short or Long Rest, give Heroic Inspiration to allies equal to your Proficiency Bonus.',
'Savage Attacker':'Once per turn when you hit with a weapon, roll its damage dice twice and use either result.',
'Skilled':'Proficiency in any three skills or tools.',
'Tavern Brawler':'Unarmed Strike deals 1d4 + Strength; reroll 1s on it; once per turn push the target 5 ft on a hit; proficient with improvised weapons.',
'Tough':'+2 hit points per character level.',
'Ability Score Improvement':'+2 to one ability score or +1 to two.',
'Actor':'+1 Charisma. Advantage on Deception and Performance checks while disguised as someone else; mimic voices and sounds.',
'Athlete':'Climb Speed equal to your Speed; stand from Prone for 5 ft; running jumps after only 5 ft.',
'Charger':'Dash adds +10 ft. After moving 10 ft straight at a target, a melee hit deals +1d8 or pushes it 10 ft (once per turn).',
'Chef':'On a Short Rest, cooked food heals an extra 1d8 for those who spend Hit Dice. After a Long Rest make treats (Bonus Action to eat) that give temporary hit points equal to your Proficiency Bonus.',
'Crossbow Expert':'Ignore Loading; no Disadvantage shooting within 5 ft of a foe; add your modifier to the extra hand-crossbow attack.',
'Crusher':'Once per turn a bludgeoning hit moves the target 5 ft. On a critical hit, attacks against it have Advantage until your next turn.',
'Defensive Duelist':'Reaction when hit in melee while holding a Finesse weapon: add your Proficiency Bonus to AC against melee attacks until your next turn.',
'Dual Wielder':'The extra Light-weapon attack can use a non-Light one-handed weapon; draw or stow two weapons at once.',
'Durable':'Advantage on Death Saving Throws. Bonus Action: spend one Hit Die to heal.',
'Elemental Adept':'Pick a damage type: your spells ignore Resistance to it and you treat 1s on its damage dice as 2s.',
'Fey Touched':'Misty Step and one level 1 Divination or Enchantment spell, each once per Long Rest for free or with slots.',
'Grappler':'Once per turn an Unarmed Strike can damage and grapple together. Advantage on attacks against a creature you grapple; moving it costs no extra movement.',
'Great Weapon Master':'Heavy weapon hits on your turn deal extra damage equal to your Proficiency Bonus. On a critical hit or a kill, make one attack as a Bonus Action.',
'Heavily Armored':'Heavy armor training.',
'Heavy Armor Master':'In Heavy armor, reduce bludgeoning, piercing and slashing damage from each hit by your Proficiency Bonus.',
'Inspiring Leader':'After a Short or Long Rest, up to 6 allies within 30 ft gain temporary hit points equal to your level + your Wisdom or Charisma modifier.',
'Keen Mind':'Proficiency (or Expertise) in Arcana, History, Investigation, Nature or Religion. Take the Study action as a Bonus Action.',
'Lightly Armored':'Light armor and Shield training.',
'Mage Slayer':'Damage you deal gives Disadvantage on the target\'s Concentration save. Once per Short or Long Rest, turn a failed Intelligence, Wisdom or Charisma save into a success.',
'Martial Weapon Training':'Proficiency with Martial weapons.',
'Medium Armor Master':'In Medium armor your Dexterity bonus to AC can be +3 instead of +2.',
'Moderately Armored':'Medium armor training.',
'Mounted Combatant':'Mounted: Advantage against unmounted creatures smaller than your mount within 5 ft; redirect attacks on your mount to you; your mount avoids damage on a successful Dexterity save for half.',
'Observant':'Proficiency (or Expertise) in Insight, Investigation or Perception. Take the Search action as a Bonus Action.',
'Piercer':'Once per turn reroll one piercing damage die. Critical hits add one more damage die.',
'Poisoner':'Your poison ignores Resistance. Brew doses; Bonus Action to coat a weapon: Constitution save or 2d8 poison and Poisoned until the end of your next turn.',
'Polearm Master':'Bonus Action butt-end attack (1d4) with a Quarterstaff, Spear or Heavy Reach weapon. Reaction: attack a creature that enters your reach.',
'Resilient':'+1 to one ability and proficiency in its saving throws.',
'Ritual Caster':'Know level 1 Ritual spells equal to your Proficiency Bonus. Once per Long Rest cast a Ritual at its normal casting time without a slot.',
'Sentinel':'Reaction attack when a creature within 5 ft Disengages or hits someone other than you. Your Opportunity Attack hits drop the target\'s Speed to 0.',
'Shadow Touched':'Invisibility and one level 1 Illusion or Necromancy spell, each once per Long Rest for free or with slots.',
'Sharpshooter':'Ranged weapon attacks ignore Half and Three-Quarters Cover, have no Disadvantage at long range, and none when a foe is within 5 ft.',
'Shield Master':'Once per turn after a melee hit, bash with your shield: Strength save or pushed 5 ft or knocked Prone. Reaction: take no damage on a successful Dexterity save for half.',
'Skill Expert':'+1 to one ability, one new skill proficiency, and Expertise in one skill.',
'Skulker':'Blindsight 10 ft. Advantage on Stealth checks to Hide in combat. Missing from hiding does not reveal you.',
'Slasher':'Once per turn a slashing hit cuts the target\'s Speed by 10 ft. On a critical hit it has Disadvantage on attacks until your next turn.',
'Speedy':'+10 ft Speed. Dash ignores Difficult Terrain. Opportunity Attacks against you have Disadvantage.',
'Spell Sniper':'Spell attacks ignore Half and Three-Quarters Cover, have no Disadvantage within 5 ft of a foe, and gain +60 ft range.',
'Telekinetic':'Invisible Mage Hand at longer range. Bonus Action: shove a creature within 30 ft 5 ft toward or away from you (Strength save).',
'Telepathic':'Speak mind to mind within 60 ft. Cast Detect Thoughts once per Long Rest for free.',
'War Caster':'Advantage on Concentration saves. Cast with weapons or a shield in hand. Reaction: cast a one-action spell instead of an Opportunity Attack.',
'Weapon Master':'+1 Strength or Dexterity and the mastery property of one kind of weapon.',
'Archery':'Fighting style: +2 to attack rolls with Ranged weapons.',
'Blind Fighting':'Fighting style: Blindsight 10 ft.',
'Defense':'Fighting style: +1 AC while wearing armor.',
'Dueling':'Fighting style: +2 damage with a melee weapon in one hand and no other weapon.',
'Great Weapon Fighting':'Fighting style: with a two-handed melee weapon, treat any 1 or 2 on a damage die as a 3.',
'Interception':'Fighting style. Reaction: reduce damage to a creature within 5 ft by 1d10 + your Proficiency Bonus (needs a shield or weapon in hand).',
'Protection':'Fighting style. Reaction with a shield: attacks against a creature within 5 ft of you have Disadvantage until your next turn.',
'Thrown Weapon Fighting':'Fighting style: +2 damage with thrown weapons.',
'Two-Weapon Fighting':'Fighting style: add your ability modifier to the damage of the extra Light-weapon attack.',
'Unarmed Fighting':'Fighting style: Unarmed Strike deals 1d6 + Strength (1d8 with both hands free); 1d4 each turn to a creature you grapple.',
'Mark of Detection':'Dragonmark: add a d4 to Investigation and Insight checks, plus the mark\'s spells (listed on your sheet).',
'Mark of Finding':'Dragonmark: add a d4 to Perception and Survival checks, plus the mark\'s spells (listed on your sheet).',
'Mark of Handling':'Dragonmark: add a d4 to Animal Handling and Nature checks, plus the mark\'s spells (listed on your sheet).',
'Mark of Healing':'Dragonmark: add a d4 to Medicine checks and Herbalism Kit checks, plus the mark\'s spells (listed on your sheet).',
'Mark of Hospitality':'Dragonmark: add a d4 to Persuasion checks and Brewer\'s or Cook\'s tool checks, plus the mark\'s spells (listed on your sheet).',
'Mark of Making':'Dragonmark: add a d4 to Arcana checks and artisan tool checks, plus the mark\'s spells (listed on your sheet).',
'Mark of Passage':'Dragonmark: add a d4 to Acrobatics checks and land vehicle checks, faster on foot, Misty Step once per Long Rest, plus the mark\'s spells (listed on your sheet).',
'Mark of Scribing':'Dragonmark: add a d4 to History checks and Calligrapher\'s Supplies checks, plus the mark\'s spells (listed on your sheet).',
'Mark of Sentinel':'Dragonmark: add a d4 to Insight and Perception checks, plus the mark\'s spells (listed on your sheet).',
'Mark of Shadow':'Dragonmark: add a d4 to Performance and Stealth checks, plus the mark\'s spells (listed on your sheet).',
'Mark of Storm':'Dragonmark: add a d4 to Acrobatics checks and Navigator\'s Tools checks, plus the mark\'s spells (listed on your sheet).',
'Mark of Warding':'Dragonmark: add a d4 to Investigation checks and Thieves\' Tools checks, plus the mark\'s spells (listed on your sheet).',
};
const SPECIES={
'Aasimar':['Darkvision 60 ft','Resistance to necrotic and radiant damage','Healing Hands: once per Long Rest, touch heals d4s equal to your Proficiency Bonus','Light cantrip','From level 3, Celestial Revelation: Bonus Action, 1 minute, once per Long Rest; wings, radiant aura or frightening shroud, and extra damage equal to your Proficiency Bonus once per turn'],
'Lizardfolk':['Bite: 1d6 + Strength slashing','Natural armor: AC 13 + Dexterity when unarmored','Swim Speed equal to your Speed; hold your breath 15 minutes','Hungry Jaws: Bonus Action bite that gives temporary hit points equal to your Proficiency Bonus; uses equal to your Proficiency Bonus per Long Rest','Two nature skills'],
'Warforged':['+1 AC','Resistance to poison; Advantage on saves against Poisoned','No need to eat, drink, breathe or sleep; magic cannot put you to sleep','Sentry\'s Rest: 6 hours motionless but aware for a Long Rest','One skill and one tool'],
'Changeling':['Shapechanger: use an action to change your appearance and voice','Two social skills'],
'Shifter':['Darkvision 60 ft','Shifting: Bonus Action, 1 minute, uses equal to your Proficiency Bonus per Long Rest; temporary hit points equal to twice your Proficiency Bonus plus your heritage\'s benefit','One skill'],
'Kalashtar':['Advantage on Wisdom saving throws','Resistance to psychic damage','Telepathy with a creature you can see within 10 ft per level','Immune to magic that needs you to dream'],
'Khoravar':['Darkvision 60 ft','Advantage on saves against Charmed; magic cannot put you to sleep','Extra skill or tool proficiency'],
'Half-Elf':['Darkvision 60 ft','Advantage on saves against Charmed; magic cannot put you to sleep','Two extra skills'],
};
function featsIn(fields){ const txt=Object.entries(fields||{}).filter(([k])=>/feat|trait|action|prof/i.test(k)).map(([,v])=>v).join('\n'); return Object.keys(FEATS).filter(n=>new RegExp('(^|[\\n*•=]\\s*)'+n.replace(/[-\\/^$*+?.()|[\]{}]/g,'\\$&')+'\\s*(•|\\n|:|\\(|\\[|$)','im').test(txt)) }
// things on a sheet the program has no entry for yet (Dec 15): a species, class, subclass, feat, feature, option or spell.
// "Known" means the program has a rule summary, a pre-set effect or its own code for it. CODED matches the DM page's WFEATS.
const CODED=['Divine Smite','Blessed Strikes','Divine Strike','Potent Spellcasting','Agonizing Blast','Repelling Blast','Careful Spell','Distant Spell','Empowered Spell','Extended Spell','Heightened Spell','Quickened Spell','Seeking Spell','Subtle Spell','Transmuted Spell','Twinned Spell','Cunning Strike','Improved Cunning Strike','Devious Strikes','Combat Superiority','Battle Master','Superior Technique','Ambush','Bait and Switch','Brace','Commander\u2019s Strike','Commanding Presence','Disarming Attack','Distracting Strike','Evasive Footwork','Feinting Attack','Goading Attack','Grappling Strike','Lunging Attack','Maneuvering Attack','Menacing Attack','Parry','Precision Attack','Pushing Attack','Quick Toss','Rally','Riposte','Sweeping Attack','Tactical Assessment','Trip Attack','Steady Aim','Extra Attack','Two Extra Attacks','Three Extra Attacks','Thirsting Blade','Evasion','Uncanny Dodge','Great Weapon Fighting','Two-Weapon Fighting','Dueling','Archery','Defense','Thrown Weapon Fighting','Protection','Interception','Blind Fighting','Unarmed Fighting','Savage Attacker','Great Weapon Master','Dual Wielder','Polearm Master','Sharpshooter','Crossbow Expert','Tavern Brawler','Charger','Martial Adept','Sentinel','Crusher','Piercer','Slasher','Improved Critical','Superior Critical','Frenzy','Reckless Attack','Brutal Strike','Potent Cantrip','Open Hand Technique','Deflect Missiles','Deflect Attacks','Stunning Strike','Weapon Mastery','Sneak Attack','Colossus Slayer','Fey Touched','Magic Initiate','Hunter\u2019s Mark','Rage','Relentless Rage','Persistent Rage','Feral Instinct','Mindless Rage','Retaliation','Indomitable Might','Improved Brutal Strike','Boon of Irresistible Offense','Boon of Combat Prowess','Boon of Spell Recall','Grappler','Foe Slayer','Sculpt Spells','Empowered Evocation','Overchannel','Spell Mastery','Signature Spells','Elemental Adept','Unsettling Words','Infectious Inspiration','Silver Tongue','Unfailing Inspiration','Superior Inspiration','Universal Speech','Ranger\u2019s Companion','Primal Companion','Bestial Fury','Exceptional Training','Share Spells','Vanish','Intimidating Presence','Instinctive Pounce','Monster Grimoire','Studied Response','Expert Strike','Improved Monster Grimoire','Knowledgeable Defense','Lair Sense','Slayer\u2019s Aid','Grave Strike','Close Quarters','True Grit','Terrorize the Terrors','Controlled Footwork','Transmuting Metabolism','Gnawing Hunger','Arcane Interference','Mage Hunter','Trapper Gadgets','Agile Response','Ambusher\u2019s Advantage','Countercharm','Dark One\u2019s Blessing','Blessed Healer','Supreme Healing','Hunter\u2019s Lore','Overwhelming Strike'];
// subclasses the code handles by name (Dec 15)
const HANDLED=['Beast Master'];
const SKIP=/^(core .* traits|spellcasting|pact magic|(.* )?ability score (improvements?|increases?)|epic boon|creature type|size|speed|languages?|darkvision|hit points|proficiencies|skills?|expertise|age|alignment|.* spells|spell list|weapon mastery|.* subclass|subclass features?|fighting style( feat)?|draconic ancestry|damage resistance|ability scores?|origin feat|background feature)$/i;
const USE=/^(\d+\s*\/\s*(long|short) rest|\d+\s+(action|bonus action|reaction|minute|hour)s?|no action|special|strength|dexterity|constitution|intelligence|wisdom|charisma|increase .*)$/i;
const CHOOSE=/subclass$|order$|fighting style|invocation|pact boon|metamagic|hunter.s prey|defensive tactics|superior hunter|maneuver|combat superiority|epic boon|mystic arcanum|arcane shot|rune carver/i;
const bare=n=>String(n||'').replace(/\s*\(.*?\)\s*/g,' ').replace(/\s+/g,' ').trim();
let KC=null;
function kctx(ctx){ ctx=ctx||{}; if(KC&&KC.src===ctx&&KC.nr===(ctx.rules||[]).length&&KC.ns===(ctx.spells||[]).length) return KC; const N=new Set(), sub=new Set(), sp=new Set(), add=n=>{ if(n){ N.add(norm(bare(n))); N.add(norm(n)) } };
  (ctx.rules||[]).forEach(r=>{ add(r.n); const m=/\(([^)]+)\)\s*$/.exec(r.of||''); if(m) sub.add(norm(m[1])) });
  Object.keys(FEATS).forEach(add); Object.keys(SPECIES).forEach(add); CODED.forEach(add); HANDLED.forEach(add); (ctx.coded||[]).forEach(add); Object.keys(ctx.pre||{}).forEach(add); (ctx.extra||[]).forEach(add);
  const spNo=new Set(); (ctx.spells||[]).forEach(s=>{ sp.add(norm(s&&s.n!=null?s.n:s)); if(s&&s.n!=null&&s.ddb&&!s.desc&&('desc' in s)) spNo.add(norm(s.n)) });
  const desc=(ctx.rules||[]).map(r=>String(r.desc||'').toLowerCase().replace(/[’‘]/g,"'")).join('\n'), spOf=[...new Set((ctx.rules||[]).filter(r=>r.cat==='Species trait').map(r=>r.of).filter(Boolean).concat(Object.keys(SPECIES)))];
  return KC={src:ctx,nr:(ctx.rules||[]).length,ns:(ctx.spells||[]).length,N,sub,sp,spNo,desc,spOf} }
const ttl=s=>String(s||'').toLowerCase().replace(/\b[a-z]/g,c=>c.toUpperCase());
function unknowns(fields,st,ctx){ const K=kctx(ctx), out=[], seen=new Set(), put=(k,n,x)=>{ const key=k+':'+norm(n); if(!n||seen.has(key)) return; seen.add(key); out.push(Object.assign({k,n},x||{})) };
  const known=n=>K.N.has(norm(bare(n)))||K.N.has(norm(n)), said=n=>{ const t=bare(n).toLowerCase().replace(/[’‘]/g,"'"); return t.length>=5&&K.desc.includes(t) };
  try{ st=st||stats(fields) }catch(e){ st={} }
  (st.classes||[]).forEach(c=>{ if(!DIE[String(c.c).toLowerCase().trim().split(' ')[0]]) put('Class',c.c) });
  const spc=String(st.species||'').trim(), rx=o=>new RegExp('(^|[^a-z])'+String(o).toLowerCase().replace(/[-\\/^$*+?.()|[\]{}]/g,'\\$&')+'([^a-z]|$)'), spKnown=!spc||K.spOf.some(o=>rx(o).test(spc.toLowerCase()))||known(spc);
  if(!spKnown) put('Species',spc);
  const txt=Object.entries(fields||{}).filter(([k])=>/^FeaturesTraits\d*$/i.test(k)).sort((a,b)=>(+((/\d+$/.exec(a[0])||[1])[0]))-(+((/\d+$/.exec(b[0])||[1])[0]))).map(([,v])=>v).join('\n');
  let kind='', cls='', ok=true, item=null;
  txt.split('\n').forEach(raw=>{ const line=raw.trim(); let m;
    if((m=/^===\s*(.+?)\s*===$/.exec(line))){ const h=m[1]; item=null; ok=true;
      if(/^FEATS$/i.test(h)) kind='feat';
      else if(/TRAITS$/i.test(h)){ kind='species'; ok=spKnown }
      else if((m=/^(.+?)\s+FEATURES$/i.exec(h))&&!/BACKGROUND/i.test(m[1])){ kind='class'; cls=m[1].toLowerCase(); ok=!!DIE[cls.split(' ')[0]]; if(!ok) put('Class',ttl(m[1])) }
      else kind='other';
      return }
    if((m=/^\*\s*(.+?)\s*(•.*)?$/.exec(line))){ const n=m[1].trim().replace(/^\d+:\s*/,''); item=n; if(SKIP.test(bare(n))) return;
      if(kind==='class'&&ok&&!known(n)&&!said(n)) put('Feature',n,{of:ttl(cls)});
      else if(kind==='feat'&&!known(n)) put('Feat',n);
      return }
    if((m=/^\|\s*(.+?)\s*(•.*)?$/.exec(line))&&item&&ok&&kind==='class'){ const n=m[1].trim(); if(!n||USE.test(n)||/:/.test(n)||/\/\s*(long|short) rest|\baction\b/i.test(m[2]||'')) return;
      if(/subclass$/i.test(item)){ if(!K.sub.has(norm(bare(n)))&&!known(n)) put('Subclass',bare(n),{of:ttl(cls)}); return }
      if(CHOOSE.test(item)&&!known(n)&&!said(n)) put('Option',n,{of:item}) } });
  (st.spells||[]).forEach(s=>{ if(!s||!s.n) return; if(!K.sp.has(norm(s.n))&&!K.sp.has(norm(bare(s.n)))&&!known(s.n)) put('Spell',bare(s.n)); else if(K.spNo&&(K.spNo.has(norm(s.n))||K.spNo.has(norm(bare(s.n))))) put('Spell',bare(s.n),{of:'numbers only: no description yet'}) });
  return out }
function unkSig(list){ const s=(list||[]).map(x=>x.k+':'+x.n).sort().join('|'); let h=5381, g=0; for(let i=0;i<s.length;i++){ h=((h*33)^s.charCodeAt(i))>>>0; g=(g*31+s.charCodeAt(i))>>>0 } return (list||[]).length+'-'+h.toString(36)+g.toString(36) }
function unkText(list,max){ max=max||12; const L=(list||[]).map(x=>x.k+': '+x.n+(x.of&&x.k!=='Class'?' ('+x.of+')':'')); return L.slice(0,max).join(' · ')+(L.length>max?' · and '+(L.length-max)+' more':'') }
// a plain text PDF: blocks are [kind,text] with kind h (heading), h2, p, li (tick-box line) or s (small)
async function textPdf(title,sub,blocks){ const L=await lib(), doc=await L.PDFDocument.create(), F=await doc.embedFont(L.StandardFonts.TimesRoman), FB=await doc.embedFont(L.StandardFonts.TimesRomanBold), W=612,H=792,M=54, red=L.rgb(.48,.11,.07), ink=L.rgb(.1,.08,.05);
  const MAP={'→':'->','←':'<-','−':'-','✓':'x',' ':' ',' ':' ',' ':' ','★':'*','▶':'>','≤':'<=','≥':'>='}, OK='‘’“”–—•…€';
  const clean=t=>String(t==null?'':t).replace(/[\r\t]/g,' ').split('').map(c=>MAP[c]!==undefined?MAP[c]:(c.charCodeAt(0)<256||OK.includes(c))?c:'?').join('');
  let pg=doc.addPage([W,H]), y=H-M, n=1; const foot=()=>pg.drawText(clean(title)+'  ·  page '+n,{x:M,y:30,size:8,font:F,color:L.rgb(.4,.35,.28)}), next=()=>{ foot(); pg=doc.addPage([W,H]); y=H-M; n++ };
  const wrap=(t,f,sz,w)=>{ const out=[]; clean(t).split('\n').forEach(par=>{ let line=''; par.split(/ +/).forEach(wd=>{ const tr=line?line+' '+wd:wd; if(f.widthOfTextAtSize(tr,sz)>w&&line){ out.push(line); line=wd } else line=tr }); out.push(line) }); return out };
  const put=(t,f,sz,x,gap,col)=>{ wrap(t,f,sz,W-M-x).forEach(l=>{ if(y<M+sz){ next() } pg.drawText(l,{x,y:y-sz,size:sz,font:f,color:col||ink}); y-=sz*1.28 }); y-=gap };
  const IM=new Map(); for(const b of (blocks||[])){ if(b[0]==='img'&&b[1]&&b[1].jpg&&!IM.has(b[1].jpg)){ try{ IM.set(b[1].jpg,await doc.embedJpg(b[1].jpg)) }catch(e){} } }
  put(title,FB,20,M,2,red); if(sub) put(sub,F,10,M,4); pg.drawLine({start:{x:M,y},end:{x:W-M,y},thickness:1.5,color:red}); y-=10;
  (blocks||[]).forEach(([k,t])=>{ if(k==='h'){ if(y<M+70) next(); y-=6; put(t,FB,15,M,1,red); pg.drawLine({start:{x:M,y:y+2},end:{x:W-M,y:y+2},thickness:.6,color:red}); y-=5 } else if(k==='h2'){ if(y<M+40) next(); y-=2; put(t,FB,11.5,M,1,red) } else if(k==='li'){ if(y<M+12) next(); pg.drawRectangle({x:M+2,y:y-9.5,width:8,height:8,borderColor:ink,borderWidth:.8}); put(t,F,10.5,M+17,2) } else if(k==='s'){ put(t,F,8.5,M+6,1,L.rgb(.3,.26,.2)) } else if(k==='aw'){ if(y<M+34) next(); const top=y, gold=L.rgb(.78,.58,.14); pg.drawLine({start:{x:M+6,y:top-14},end:{x:M+3,y:top-26},thickness:3,color:red}); pg.drawLine({start:{x:M+12,y:top-14},end:{x:M+15,y:top-26},thickness:3,color:red}); pg.drawCircle({x:M+9,y:top-9,size:7.5,color:gold,borderColor:red,borderWidth:.9}); pg.drawCircle({x:M+9,y:top-9,size:3.2,borderColor:L.rgb(1,.95,.8),borderWidth:.8}); const p0=pg; put((t.n||'')+':  '+(t.w||''),FB,11.5,M+24,0,red); if(t.d) put(t.d,F,9.5,M+24,0); if(pg===p0&&y>top-28) y=top-28; y-=5 } else if(k==='img'){ if(y<M+64) next(); const top=y; let im=null; try{ if(t.jpg) im=IM.get(t.jpg) }catch(e){} if(im) pg.drawImage(im,{x:M,y:top-54,width:54,height:54}); else pg.drawRectangle({x:M,y:top-54,width:54,height:54,borderColor:L.rgb(.6,.55,.45),borderWidth:.6}); const p0=pg; put(t.t||'',FB,11,M+64,1); if(t.x) put(t.x,F,9.5,M+64,1); if(pg===p0&&y>top-58) y=top-58; y-=4 } else put(t,F,10.5,M,3) });
  foot(); return await doc.save() }
function savePdf(bytes,name){ const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'})); a.download=name; document.body.appendChild(a); a.click(); setTimeout(()=>{ try{ a.remove() }catch(e){} },500) }
// the Character Report as blocks, from the DM's report list
function reportBlocks(list){ const B=[]; (list||[]).forEach(R=>{ B.push(['h',R.name+(R.cls?'  ('+R.cls+')':'')+(R.player?'  ·  '+R.player:'')]); B.push(['s',(R.nosheet?'No D&D Beyond sheet was loaded, so changes are measured from when the character was added by hand':'Compared with the sheet loaded')+' on '+new Date(R.since).toLocaleString()+'.']); if(!(R.sections||[]).length) B.push(['p','Nothing to change in D&D Beyond.']); (R.sections||[]).forEach(([h,rows])=>{ B.push(['h2',h]); rows.forEach(r=>B.push(['li',r])) }); if((R.aw||[]).length){ B.push(['h2','Awards (nothing to change on the sheet)']); R.aw.forEach(a=>B.push(['p',a])) } if((R.ledger||[]).length){ B.push(['h2','What happened (for reference)']); R.ledger.forEach(l=>B.push(['s',new Date(l.at).toLocaleString()+'  ·  '+l.t])) } }); return B }
// ---- Gear that does something (new, Dec 15). Summaries are in our own words; the numbers are the 2024 rules' numbers.
// opts: [what the player is doing, kind, numbers]. kind c = the player makes an ability check; s = the target makes a save (nobody on the party's side rolls); a = it simply happens.
// In a c option: ab and sk name the check, adv = the item gives Advantage, bonus = a flat bonus from the item, dc = a DC the rules fix (left out when the DM sets it).
// In an s option: sv = the save, dc = a fixed DC or 'calc' for 8 + the user's Dexterity modifier + Proficiency Bonus, fail = what a failure does.
// spend 1 = one is used up each time; uses = how many uses one of them holds.
const DCLAD=[['Very easy',5],['Easy',10],['Medium',15],['Hard',20],['Very hard',25],['Nearly impossible',30]];
const GEAR=[
 {n:'Crowbar',k:/crowbar|pry ?bar/i,act:'part of the check',spend:0,sum:'A lever. Advantage on a Strength check wherever leverage helps.',opts:[['Prying open a door','c',{ab:'str',sk:'athletics',adv:1}],['Prying open a crate or a chest','c',{ab:'str',sk:'athletics',adv:1}],['Lifting or shifting something heavy','c',{ab:'str',sk:'athletics',adv:1}]]},
 {n:'Portable ram',k:/\bram\b/i,act:'part of the check',spend:0,sum:'Made for breaking doors down: +4 on the Strength check. With a second person on the ram you also roll with Advantage.',opts:[['Breaking down a door, alone','c',{ab:'str',sk:'athletics',bonus:4}],['Breaking down a door, with a second person on the ram','c',{ab:'str',sk:'athletics',bonus:4,adv:1}]]},
 {n:'Caltrops',k:/caltrop/i,act:'Utilize action',spend:0,keep:'Ten minutes to pick them all up again. Take a bag off only if they are left behind.',sum:'Scatter them over a 5-foot square within 5 feet. Whatever walks in makes a DC 15 Dexterity save or takes 1 piercing damage and stops dead: Speed 0 until the start of its next turn.',opts:[['Scattering them on the ground','s',{sv:'dex',dc:15,fail:'1 piercing damage, and Speed 0 until the start of its next turn',when:'each creature that enters the square'}]]},
 {n:'Ball bearings',k:/ball bearing/i,act:'Utilize action',spend:0,keep:'Ten minutes to gather them up again. Take a bag off only if they are left behind.',sum:'Spill them over a 10-foot square within 10 feet. Whatever walks in makes a DC 10 Dexterity save or falls Prone.',opts:[['Spilling them on the floor','s',{sv:'dex',dc:10,fail:'falls Prone',when:'each creature that enters the square'}]]},
 {n:'Acid',k:/^acid\b|vial of acid|acid[, (]+vial/i,act:'in place of one attack',spend:1,sum:'Throw the vial at something within 20 feet. It makes a Dexterity save (DC 8 + your Dexterity modifier + your Proficiency Bonus) or takes 2d6 acid damage.',opts:[['Throwing it at a creature or an object','s',{sv:'dex',dc:'calc',fail:'2d6 acid damage'}]]},
 {n:'Alchemist’s fire',k:/alchemist.?s fire/i,act:'in place of one attack',spend:1,sum:'Throw the flask at something within 20 feet. It makes a Dexterity save (DC 8 + your Dexterity modifier + your Proficiency Bonus) or takes 1d4 fire damage and starts burning.',opts:[['Throwing it at a creature or an object','s',{sv:'dex',dc:'calc',fail:'1d4 fire damage, and it is burning'}]]},
 {n:'Holy water',k:/holy water/i,act:'in place of one attack',spend:1,sum:'Throw the flask at a creature within 20 feet. A Fiend or an Undead makes a Dexterity save (DC 8 + your Dexterity modifier + your Proficiency Bonus) or takes 2d8 radiant damage. It does nothing to anything else.',opts:[['Throwing it at a creature','s',{sv:'dex',dc:'calc',fail:'2d8 radiant damage, if it is a Fiend or an Undead'}]]},
 {n:'Oil',k:/^oil(?! of)\b|flask of oil|oil[, (]+flask|lamp oil/i,act:'in place of one attack, or a Utilize action',spend:1,sum:'Three uses. Throw it at a creature within 20 feet: Dexterity save or it is soaked, and the next fire damage it takes within a minute does 5 more. Pour it over a 5-foot square: once lit it burns for two rounds, 5 fire damage to whatever enters or ends its turn there. Or fill a lamp or a lantern, which then burns for 6 hours.',opts:[['Throwing it at a creature','s',{sv:'dex',dc:'calc',fail:'soaked in oil: the next fire damage it takes within 1 minute does 5 more'}],['Pouring it on the ground','a',{say:'A 5-foot square within 5 feet is covered. Once lit it burns for two rounds: 5 fire damage to anything that enters it or ends its turn there, once a turn.'}],['Filling a lamp or a lantern','a',{say:'Good for 6 hours of light.'}]]},
 {n:'Net',k:/^net\b/i,act:'in place of one attack',spend:0,sum:'Throw it at a creature within 15 feet. It makes a Dexterity save (DC 8 + your Dexterity modifier + your Proficiency Bonus) or is Restrained until it gets out. It does nothing to something Huge or bigger. Getting out is an action: Athletics DC 10, by the creature or a friend beside it. Cutting the net (AC 10, 5 damage) also frees it.',opts:[['Throwing it over a creature','s',{sv:'dex',dc:'calc',fail:'Restrained until it escapes (Athletics DC 10 as an action)'}]]},
 {n:'Antitoxin',k:/antitoxin/i,act:'Bonus Action',spend:1,sum:'Drink it: for 1 hour you have Advantage on saves against being Poisoned, and on saves to end it.',opts:[['Drinking it','a',{say:'For 1 hour: Advantage on saving throws to avoid or end the Poisoned condition.'}]]},
 {n:'Basic poison',k:/basic poison|^poison[, (]+basic|^poison\b.*vial/i,act:'Bonus Action',spend:1,sum:'Coat one weapon or up to three pieces of ammunition. For 1 minute, a creature it wounds with piercing or slashing damage takes 1d4 poison damage as well.',opts:[['Coating a weapon or ammunition','a',{say:'For 1 minute that weapon (or those three pieces of ammunition) does 1d4 extra poison damage when it wounds.'}]]},
 {n:'Healer’s kit',k:/healer.?s kit/i,act:'Utilize action',spend:0,uses:10,sum:'Ten uses. Spend one to stabilise a creature on 0 hit points without needing a Medicine check.',opts:[['Stabilising someone who is dying','a',{say:'They are Stable: no more death saves. One use of the kit is gone.',use1:1}]]},
 {n:'Potion of healing',k:/potion of (greater |superior |supreme )?healing|healing potion/i,act:'Bonus Action',spend:1,sum:'Drink it, or give it to someone within 5 feet. Healing 2d4+2 (greater 4d4+4, superior 8d4+8, supreme 10d4+20). Out of a fight the dice count as their highest.',opts:[['Drinking it myself','a',{say:'Roll the healing and tell the DM. Out of a fight the dice count as their highest.'}],['Giving it to someone beside me','a',{say:'Roll the healing for them and tell the DM. Out of a fight the dice count as their highest.'}]]},
 {n:'Rope',k:/\brope\b(?! of)/i,act:'Utilize action to tie a knot',spend:0,sum:'Tying a knot that holds is Sleight of Hand DC 10. Snapping a rope is Athletics DC 20. Wriggling out of one is Acrobatics DC 15.',opts:[['Tying a knot, or tying someone up','c',{ab:'dex',sk:'sleight of hand',dc:10}],['Climbing it','c',{ab:'str',sk:'athletics'}],['Snapping it','c',{ab:'str',sk:'athletics',dc:20}],['Wriggling out of it','c',{ab:'dex',sk:'acrobatics',dc:15}]]},
 {n:'Chain',k:/\bchain\b(?!.*(mail|shirt))/i,act:'Utilize action',spend:0,sum:'Wrap it round a creature within 5 feet that is already Grappled, Incapacitated or Restrained: Athletics DC 13. Legs bound means Restrained. Wriggling out is Acrobatics DC 18; snapping it is Athletics DC 20.',opts:[['Wrapping it round a creature that is already held','c',{ab:'str',sk:'athletics',dc:13}],['Snapping it','c',{ab:'str',sk:'athletics',dc:20}],['Wriggling out of it','c',{ab:'dex',sk:'acrobatics',dc:18}]]},
 {n:'Manacles',k:/manacle|shackle/i,act:'Utilize action',spend:0,sum:'Clap them on a Small or Medium creature within 5 feet that is already Grappled, Incapacitated or Restrained: Sleight of Hand DC 13. Slipping them is Sleight of Hand DC 20, breaking them is Athletics DC 25, and picking the lock is Sleight of Hand DC 15 with thieves’ tools.',opts:[['Putting them on a creature that is already held','c',{ab:'dex',sk:'sleight of hand',dc:13}],['Slipping out of them','c',{ab:'dex',sk:'sleight of hand',dc:20}],['Breaking them','c',{ab:'str',sk:'athletics',dc:25}],['Picking the lock (needs thieves’ tools)','c',{ab:'dex',sk:'sleight of hand',dc:15}]]},
 {n:'Thieves’ tools',k:/thieves.? tools/i,act:'Utilize action',spend:0,sum:'For locks and traps. Picking a lock or disarming a trap is a Dexterity check, usually DC 15; add your Proficiency Bonus if you are proficient with the tools, and roll with Advantage if you are also proficient in Sleight of Hand.',opts:[['Picking a lock','c',{ab:'dex',sk:'sleight of hand',dc:15}],['Disarming a trap','c',{ab:'dex',sk:'sleight of hand',dc:15}]]},
 {n:'Lock',k:/^lock\b/i,act:'Utilize action',spend:0,sum:'Comes with a key. Without the key it takes thieves’ tools and Sleight of Hand DC 15 to open.',opts:[['Locking something with it','a',{say:'It is locked. Picking it takes thieves’ tools and Sleight of Hand DC 15.'}],['Picking it (needs thieves’ tools)','c',{ab:'dex',sk:'sleight of hand',dc:15}]]},
 {n:'Grappling hook',k:/grappling hook|grapnel/i,act:'Utilize action',spend:0,sum:'Throw it at a railing, a ledge or anything else it could catch on within 50 feet: Acrobatics DC 13. If it catches and a rope is tied to it, you can climb the rope.',opts:[['Throwing it to catch on something','c',{ab:'dex',sk:'acrobatics',dc:13}]]},
 {n:'Climber’s kit',k:/climber.?s kit/i,act:'Utilize action',spend:0,sum:'Anchor yourself. Once anchored you cannot fall more than 25 feet from the anchor, and you cannot move more than 25 feet from it without undoing it (a Bonus Action).',opts:[['Anchoring myself','a',{say:'Anchored: no fall of more than 25 feet from that point. Undoing the anchor is a Bonus Action.'}]]},
 {n:'Hunting trap',k:/hunting trap/i,act:'Utilize action to set',spend:0,sum:'Set it on the ground. Whatever steps on it makes a DC 13 Dexterity save or takes 1d4 piercing damage and stops: Speed 0 until the start of its next turn. After that it is held on a 3-foot chain until it gets free: Athletics DC 13 as an action, and each failure costs it 1 piercing damage.',opts:[['Setting it','s',{sv:'dex',dc:13,fail:'1d4 piercing damage, Speed 0 until the start of its next turn, then held on the chain (Athletics DC 13 to get free)',when:'the first creature that steps on it'}]]},
 {n:'Tinderbox',k:/tinderbox|flint and steel/i,act:'Bonus Action for a candle, lamp, lantern or torch',spend:0,sum:'Lighting a candle, a lamp, a lantern or a torch is a Bonus Action. Any other fire takes a minute.',opts:[['Lighting a candle, lamp, lantern or torch','a',{say:'Lit, as a Bonus Action.'}],['Starting some other fire','a',{say:'It takes 1 minute.'}]]},
 {n:'Torch',k:/^torch/i,act:'lit with a tinderbox',spend:1,sum:'Burns for 1 hour: Bright Light for 20 feet and Dim Light for 20 feet beyond that. Swung as a weapon it does 1 fire damage.',opts:[['Lighting it','a',{say:'One hour of light: bright for 20 feet, dim for another 20.'}]]},
 {n:'Candle',k:/^candle/i,act:'lit with a tinderbox',spend:1,sum:'Burns for 1 hour: Bright Light for 5 feet and Dim Light for 5 feet beyond that.',opts:[['Lighting it','a',{say:'One hour of light: bright for 5 feet, dim for another 5.'}]]},
 {n:'Lamp',k:/^lamp\b/i,act:'lit with a tinderbox',spend:0,keep:'It burns oil: 6 hours on one flask.',sum:'Bright Light for 15 feet and Dim Light for 30 feet beyond that. Burns 6 hours on a flask of oil.',opts:[['Lighting it','a',{say:'Light: bright for 15 feet, dim for another 30. Six hours on a flask of oil.'}]]},
 {n:'Lantern, bullseye',k:/bullseye/i,act:'lit with a tinderbox',spend:0,keep:'It burns oil: 6 hours on one flask.',sum:'Throws Bright Light in a 60-foot cone and Dim Light for 60 feet beyond that. Burns 6 hours on a flask of oil.',opts:[['Lighting it','a',{say:'A 60-foot cone of bright light, dim for another 60. Six hours on a flask of oil.'}]]},
 {n:'Lantern, hooded',k:/hooded lantern|lantern[, (]+hooded|^lantern\b/i,act:'lit with a tinderbox',spend:0,keep:'It burns oil: 6 hours on one flask.',sum:'Bright Light for 30 feet and Dim Light for 30 feet beyond that. Lowering the hood (a Bonus Action) cuts it to Dim Light for 5 feet. Burns 6 hours on a flask of oil.',opts:[['Lighting it','a',{say:'Light: bright for 30 feet, dim for another 30. Six hours on a flask of oil.'}],['Lowering or raising the hood','a',{say:'A Bonus Action. Hooded, it gives Dim Light for 5 feet only.'}]]},
 {n:'Magnifying glass',k:/magnifying/i,act:'part of the check',spend:0,sum:'Advantage on a check to appraise or closely inspect something small or finely detailed. In bright sun it can also start a fire, given 5 minutes.',opts:[['Appraising or inspecting something closely','c',{ab:'int',sk:'investigation',adv:1}],['Starting a fire with sunlight','a',{say:'It needs bright sun and 5 minutes.'}]]},
 {n:'Spyglass',k:/spyglass|telescope/i,act:'no action',spend:0,sum:'Things seen through it look twice as large.',opts:[['Looking at something far away','a',{say:'Through the glass it looks twice as large.'}]]},
 {n:'Perfume',k:/perfume/i,act:'a moment to put on',spend:1,sum:'For 1 hour after putting it on: Advantage on Persuasion checks to influence an Indifferent humanoid within 5 feet.',opts:[['Putting it on','a',{say:'For 1 hour: Advantage on Persuasion with an Indifferent humanoid within 5 feet.'}],['Persuading someone close by while wearing it','c',{ab:'cha',sk:'persuasion',adv:1}]],spendOpt:[1,0]},
 {n:'Costume',k:/costume|disguise kit/i,act:'part of the check',spend:0,sum:'Advantage on any check to pass as the person, or the sort of person, it is made to look like.',opts:[['Passing as someone else','c',{ab:'cha',sk:'deception',adv:1}]]},
 {n:'Pole',k:/^pole\b|10.?f(oo)?t pole/i,act:'part of the move',spend:0,sum:'Ten feet of reach for prodding at things before you step on them, and Advantage on an Athletics check to vault with it.',opts:[['Vaulting a gap or a wall with it','c',{ab:'str',sk:'athletics',adv:1}],['Prodding ahead for traps','a',{say:'You can touch something 10 feet away without standing next to it.'}]]},
 {n:'Block and tackle',k:/block and tackle/i,act:'time to rig',spend:0,sum:'Pulleys and a hook. With it you can hoist four times the weight you could normally lift.',opts:[['Hoisting something heavy','a',{say:'You can hoist up to four times what you can normally lift.'}]]},
 {n:'Iron spikes',k:/\bspikes?\b|piton/i,act:'Utilize action, with something to hammer it',spend:1,sum:'Hammer one into wood, earth or the like, to jam a door shut or to tie a rope or a chain to.',opts:[['Jamming a door shut','a',{say:'The door is spiked. Forcing it now takes a Strength check the DM sets.'}],['Driving one in to tie a rope to','a',{say:'The spike is set, and a rope or a chain can be tied to it.'}]]},
 {n:'Shovel',k:/shovel|spade/i,act:'an hour’s work',spend:0,sum:'An hour of digging makes a hole 5 feet on each side, in soil or something like it.',opts:[['Digging','a',{say:'One hour for a hole 5 feet on each side.'}]]},
 {n:'Signal whistle',k:/whistle/i,act:'Utilize action',spend:0,sum:'Heard up to 600 feet away.',opts:[['Blowing it','a',{say:'Everything within 600 feet hears it.'}]]},
 {n:'Bell',k:/^bell(?! of)\b/i,act:'Utilize action',spend:0,sum:'Heard up to 60 feet away.',opts:[['Ringing it','a',{say:'Everything within 60 feet hears it.'}]]},
 {n:'Mirror',k:/mirror/i,act:'no action',spend:0,sum:'A hand mirror: for looking round a corner or over a wall without showing your head, and for signalling in sunlight.',opts:[['Looking round a corner','a',{say:'You see what is round the corner without stepping out.'}],['Flashing a signal','a',{say:'In sunlight the flash can be seen a long way off.'}]]},
 {n:'Rations',k:/^rations?\b/i,act:'eaten at a rest',spend:1,sum:'One day’s food for one person.',opts:[['Eating a day’s worth','a',{say:'One day fed.'}],['Giving a day’s worth to someone else','a',{say:'They are fed for a day.'}]]},
 {n:'Dust of disappearance',k:/dust of disappearance/i,act:'Utilize action',spend:1,sum:'Throw it in the air: you and everything within 10 feet of you turn Invisible for 2d4 minutes (one roll for everybody). It ends early for anyone who attacks, does damage or casts a spell.',opts:[['Throwing it in the air','a',{say:'The DM rolls 2d4: that many minutes of being Invisible for everyone within 10 feet. Attacking, doing damage or casting a spell ends it for you.'}]]}
];
function gearOf(name){ const s=String(name||''); return GEAR.find(g=>g.k.test(s))||null }
// squeeze a long string for the relay (a sheet is five times smaller this way), and open it again
async function pack(str){ if(typeof CompressionStream==='undefined') return null; const buf=new Uint8Array(await new Response(new Blob([str]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()); let bin=''; for(let i=0;i<buf.length;i+=8192) bin+=String.fromCharCode.apply(null,buf.subarray(i,i+8192)); return btoa(bin) }
async function unpack(b64){ const bin=atob(b64), buf=new Uint8Array(bin.length); for(let i=0;i<bin.length;i++) buf[i]=bin.charCodeAt(i); return await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).text() }
window.FlareSheet={parse,stats,tableSlots,checks,weapons,putFile,getFile,delFile,FEATS,SPECIES,featsIn,CODED,unknowns,unkSig,unkText,textPdf,savePdf,reportBlocks,pack,unpack,GEAR,gearOf,DCLAD};
})();
