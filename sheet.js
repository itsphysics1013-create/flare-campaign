// Character sheet reader shared by the DM and player sites. Reads the form fields of a D&D Beyond PDF export.
(function(){
'use strict';
const norm=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const DIE={barbarian:12,fighter:10,paladin:10,ranger:10,bard:8,cleric:8,druid:8,monk:8,rogue:8,warlock:8,artificer:8,sorcerer:6,wizard:6};
const CAST={bard:'cha',sorcerer:'cha',warlock:'cha',paladin:'cha',cleric:'wis',druid:'wis',ranger:'wis',wizard:'int',artificer:'int'};
const num=v=>{const m=/-?\+?\d+/.exec(String(v||'').replace('−','-'));return m?parseInt(m[0].replace('+',''),10):null};
function libUrl(){const s=document.currentScript||[...document.scripts].find(x=>/sheet\.js/.test(x.src));return new URL('pdf-lib.min.js',s.src).href}
const LIB=libUrl(); let libP=null;
function lib(){return libP||(libP=new Promise((res,rej)=>{if(window.PDFLib)return res(window.PDFLib);const s=document.createElement('script');s.src=LIB;s.onload=()=>res(window.PDFLib);s.onerror=()=>rej(new Error('Could not load the PDF reader.'));document.head.appendChild(s)}))}
async function parse(bytes){ const P=await lib(); let doc; try{doc=await P.PDFDocument.load(bytes,{ignoreEncryption:true,updateMetadata:false})}catch(e){throw new Error('That file could not be read as a PDF.')}
  const fields={}; let list=[]; try{list=doc.getForm().getFields()}catch(e){}
  for(const f of list){ let v=''; try{ if(typeof f.getText==='function') v=f.getText()||''; else if(typeof f.isChecked==='function') v=f.isChecked()?'yes':''; else if(typeof f.getSelected==='function') v=(f.getSelected()||[]).join(', ') }catch(e){} if(v!=='') fields[f.getName()]=String(v).trim(); }
  if(!Object.keys(fields).length){ try{ const T=P.PDFName.of('T'), V=P.PDFName.of('V'); doc.context.enumerateIndirectObjects().forEach(([ref,obj])=>{ if(!(obj instanceof P.PDFDict)) return; const t=obj.get(T), v=obj.get(V); if(!t||!v) return; const name=t.decodeText?t.decodeText():String(t), val=v.decodeText?v.decodeText():(v.asString?v.asString():String(v)).replace(/^\//,''); if(name&&val!==''&&!(name in fields)) fields[name]=String(val).trim() }) }catch(e){} }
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
  F.forEach(([k,v])=>{ if(/^spellSlotHeader\d+$/.test(k)){ const L=heads[idx(k)], m=/(\d+)\s+Slots?/i.exec(v); if(L&&m) slots[L]={m:+m[1],u:0} } });
  F.filter(([k])=>/^spellName\d+$/.test(k)).sort((a,b)=>idx(a[0])-idx(b[0])).forEach(([k,v])=>{ const i=idx(k), dur=fields['spellDuration'+i]||''; spells.push({n:v.replace(/\s*\[.*$/,'').trim(),src:fields['spellSource'+i]||'',ct:fields['spellCastingTime'+i]||'',rng:fields['spellRange'+i]||'',dur:dur.replace(/^Concentration,\s*/i,''),conc:/concentration/i.test(dur),page:fields['spellPage'+i]||''}) });
  const hd=/(\d+)d(\d+)/.exec(g('total','hitdice','hd')||''), defs=g('defenses')||'', res=[], imm=[];
  defs.split(/\n|;/).forEach(line=>{ const m=/(Resistances?|Immunities|Immunity)\s*[-:]\s*(.+)/i.exec(line); if(m) m[2].split(/,|\band\b/).forEach(w=>{ const t=w.trim().toLowerCase().split(' ')[0]; if(t) (/^Res/i.test(m[1])?res:imm).push(t) }) });
  const money={}; ['cp','sp','ep','gp','pp'].forEach(c=>{ const v=num(fields[c.toUpperCase()]); money[c]=v==null?0:v });
  const items=[]; F.filter(([k])=>/^Eq Name\d+$/.test(k)).sort((a,b)=>idx(a[0])-idx(b[0])).forEach(([k,v])=>{ const q=num(fields['Eq Qty'+idx(k)]); if(v) items.push({n:v.trim(),qty:q==null?1:q}) });
  return {sAtk:num(g('spellatkbonus0','spellatkbonus','spellattackbonus')),sDc:num(g('spellsavedc0','spellsavedc')),weapons:weapons(fields),money,items,spells,slots,hitDie:hd?+hd[2]:null,hitDice:hd?+hd[1]:null,res,imm,name:g('charactername','charname','name'),player:g('playername','player'),classText:cl,classes,level,species:g('race','species'),background:g('background'),ab,skills:sk,saves:sv,
    ac:num(g('ac','armorclass')),init:num(g('init','initiative')),speed:g('speed'),maxhp:num(g('maxhp','hpmax','hitpointmaximum','maxhitpoints')),pb:num(g('profbonus','proficiencybonus'))||2+Math.floor((level-1)/4),
    pp:num(g('passive1','passiveperception','passivewisdomperception','passive')),shield:Object.values(fields).some(v=>/\bshield\b/i.test(v))}; }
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
window.FlareSheet={parse,stats,checks,weapons,putFile,getFile,delFile};
})();
