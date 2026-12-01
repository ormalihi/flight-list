// Never run inside someone else's page (blocks click-jacking tricks).
if(window.top!==window.self){document.documentElement.innerHTML='';throw new Error('framed')}

const PHASES=[
  {id:'prep',name:'הכנות מראש',sub:'כמה ימים לפני הטיסה'},
  {id:'pack',name:'לארוז',sub:'ערב לפני'},
  {id:'door',name:'לפני שיוצאים',sub:'בדיקה אחרונה ליד הדלת'}
];
const TAGS=[
  {id:'work',name:'עבודה'},{id:'vacation',name:'נופש'},
  {id:'cold',name:'קר / חורף'},{id:'beach',name:'ים / בריכה'},{id:'usa',name:'ארה״ב'}
];
const TAGNAME=Object.fromEntries(TAGS.map(t=>[t.id,t.name]));
const S={
  db:null,unavailable:false,loaded:{items:false,trips:false},
  catalog:[],trips:[],people:{a:'אור',b:'שיר'},canWrite:true,
  me:'a',view:'home',tripId:null,hideDone:false,editMode:false,showArchive:false,
  draft:{title:'',date:'',people:['a'],tags:[]},
  edit:null,confirm:null
};
const app=document.getElementById('app');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,6);

try{const v=localStorage.getItem('bf-view');if(v){const o=JSON.parse(v);S.view=o.view||'home';S.tripId=o.tripId||null;S.hideDone=!!o.hideDone;if(o.me)S.me=o.me}}catch(e){}
function remember(){try{localStorage.setItem('bf-view',JSON.stringify({view:S.view==='new'?'home':S.view,tripId:S.tripId,hideDone:S.hideDone,me:S.me}))}catch(e){}}

let toastT;
function toast(msg){const t=document.getElementById('toast');t.textContent=msg;t.hidden=false;clearTimeout(toastT);toastT=setTimeout(()=>t.hidden=true,3500)}
async function w(p){try{await p}catch(e){
  const c=e&&e.code;
  toast(c==='invalid_argument'?'אין לך הרשאה לשנות את הרשימה הזאת. בקשו מהבעלים הרשאת עריכה.':c==='quota_exceeded'?'נגמר המקום באחסון. מחקו טיסות ישנות מהארכיון.':'השמירה לא הצליחה. בדקו את החיבור ונסו שוב.')}}

/* ---------- date helpers ---------- */
function parseDate(s){if(!s)return null;const [y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d)}
function daysUntil(s){const d=parseDate(s);if(!d)return null;const t=new Date();t.setHours(0,0,0,0);return Math.round((d-t)/864e5)}
function soonText(s){const n=daysUntil(s);if(n===null)return'';if(n===0)return'היום';if(n===1)return'מחר';if(n===-1)return'אתמול';if(n<0)return`לפני ${-n} ימים`;return`בעוד ${n} ימים`}
function stub(s){const d=parseDate(s);if(!d)return`<div class="stub"><span class="d">--</span><span class="m">ללא תאריך</span></div>`;
  const m=d.toLocaleDateString('he-IL',{month:'short'});
  return`<div class="stub"><span class="d">${d.getDate()}</span><span class="m">${esc(m)}</span><span class="soon">${esc(soonText(s))}</span></div>`}

/* ---------- trip math ---------- */
function slots(trip,item){if(item.shared)return['all'];
  if(item.who&&item.who!=='both'&&trip.people.includes(item.who))return[item.who];
  return trip.people.length===1?[trip.people[0]]:trip.people}
function meIn(trip){return trip.people.includes(S.me)?S.me:trip.people[0]}
function mine(trip,item,me){const ss=slots(trip,item);return ss.includes(me)?me:ss.includes('all')?'all':null}
function progressFor(trip,me){let total=0,done=0;const c=trip.checks||{};
  for(const it of trip.items||[]){const k=mine(trip,it,me);if(!k)continue;total++;if(c[it.id+'|'+k])done++}
  return{total,done,pct:total?Math.round(done/total*100):0}}
function isDone(trip,item){const c=trip.checks||{};return slots(trip,item).every(k=>c[item.id+'|'+k])}
function progress(trip){let total=0,done=0;const c=trip.checks||{};
  for(const it of trip.items||[])for(const k of slots(trip,it)){total++;if(c[it.id+'|'+k])done++}
  return{total,done,pct:total?Math.round(done/total*100):0}}
function forPeople(item,people){return!item.who||item.who==='both'||people.includes(item.who)}
function matches(item,tags){return!item.tags||!item.tags.length||item.tags.some(t=>tags.includes(t))}
function sorted(list){return[...list].sort((a,b)=>(a.order??0)-(b.order??0)||String(a.name).localeCompare(b.name,'he'))}
const pname=id=>S.people[id]||id;

/* ---------- render ---------- */
let pending=false;
function isTyping(){const a=document.activeElement;return a&&app.contains(a)&&(a.tagName==='TEXTAREA'||a.tagName==='SELECT'||(a.tagName==='INPUT'&&a.type!=='checkbox'))}
function schedule(){if(isTyping()){pending=true;return}render()}
app.addEventListener('focusout',()=>setTimeout(()=>{if(pending&&!isTyping()){pending=false;render()}},0));

function render(){
  if(!CONN){app.innerHTML=`<header class="top" style="padding-bottom:12px"><div class="top-row"><div class="brand"><span class="plane" aria-hidden="true">✈︎</span>לפני הטיסה</div></div></header>`+viewSetup();return}
  remember();
  const tab=S.view==='master'?'master':'home';
  let h=`<header class="top"><div class="top-row"><div class="brand"><span class="plane" aria-hidden="true">✈︎</span>לפני הטיסה</div></div>
    <nav class="tabs"><button class="tab ${tab==='home'?'on':''}" data-act="go" data-v="home">הטיסות</button><button class="tab ${tab==='master'?'on':''}" data-act="go" data-v="master">רשימת האב</button></nav></header>`;
  if(S.unavailable){h+=`<div class="section"><div class="empty"><strong>הרשימה לא נטענה</strong>בדקו את החיבור לאינטרנט ורעננו את הדף.</div></div>`;app.innerHTML=h;return}
  if(!S.canWrite)h+=`<div class="section"><div class="banner">יש לך הרשאת צפייה בלבד. כדי לסמן פריטים צריך הרשאת עריכה מהבעלים.</div></div>`;
  if(S.view==='new')h+=viewNew();
  else if(S.view==='trip'&&S.trips.find(t=>t.id===S.tripId))h+=viewTrip();
  else if(S.view==='master')h+=viewMaster();
  else h+=viewHome();
  app.innerHTML=h;
}

function passCard(t){const p=progress(t);
  return`<button class="pass" data-act="open" data-id="${esc(t.id)}">${stub(t.date)}
    <div class="pass-main"><div class="dest">${esc(t.title||'טיסה')}</div>
    <div class="meta">${t.people.map(id=>`<span class="chip who">${esc(pname(id))}</span>`).join('')}${(t.tags||[]).map(g=>`<span class="chip">${esc(TAGNAME[g]||g)}</span>`).join('')}</div>
    <div class="bar ${p.pct===100?'full':''}"><i style="width:${p.pct}%"></i></div>
    <div class="count">${p.done}/${p.total} · ${p.pct}%</div></div></button>`}

function viewHome(){
  const loading=!S.loaded.trips;
  const active=S.trips.filter(t=>!t.archived).sort((a,b)=>String(a.date||'9').localeCompare(String(b.date||'9')));
  const arch=S.trips.filter(t=>t.archived).sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')));
  let h=`<div class="section"><button class="btn primary block" data-act="go" data-v="new">+ טיסה חדשה</button></div><div class="section">`;
  if(loading)h+=`<div class="empty">טוען טיסות…</div>`;
  else if(!active.length)h+=`<div class="empty"><strong>אין טיסות פתוחות</strong>לוחצים על "טיסה חדשה", בוחרים מי טס ואיזה סוג טיסה, והרשימה נבנית לבד מרשימת האב.</div>`;
  else h+=`<div class="eyebrow">טיסות קרובות</div><div class="stack">${active.map(passCard).join('')}</div>`;
  h+=`</div>`;
  if(arch.length){h+=`<div class="section"><button class="link" data-act="arch">${S.showArchive?'הסתר':'הצג'} ארכיון (${arch.length})</button>`;
    if(S.showArchive)h+=`<div class="stack">${arch.map(passCard).join('')}</div>`;h+=`</div>`}
  return h}

function viewNew(){const d=S.draft;
  const n=S.catalog.filter(i=>matches(i,d.tags)&&forPeople(i,d.people)).length;
  return`<button class="back" data-act="go" data-v="home">→ חזרה</button>
  <div class="section"><h2>טיסה חדשה</h2>
  <div class="card">
    <div class="field"><label for="t-title">לאן?</label><input id="t-title" class="input" data-in="title" value="${esc(d.title)}" placeholder="למשל: ניו יורק" autocomplete="off"></div>
    <div class="field"><label for="t-date">מתי?</label><input id="t-date" type="date" class="input" data-in="date" value="${esc(d.date)}"></div>
    <div class="field"><span class="lbl">מי טס?</span><div class="choices">${['a','b'].map(id=>`<button class="choice ${d.people.includes(id)?'on':''}" data-act="dp" data-id="${id}" aria-pressed="${d.people.includes(id)}">${esc(pname(id))}</button>`).join('')}</div></div>
    <div class="field"><span class="lbl">איזו טיסה?</span><div class="choices">${TAGS.map(t=>`<button class="choice ${d.tags.includes(t.id)?'on':''}" data-act="dt" data-id="${t.id}" aria-pressed="${d.tags.includes(t.id)}">${esc(t.name)}</button>`).join('')}</div>
      <span class="small muted">פריטים בלי תגית ייכנסו תמיד. פריט עם תגית ייכנס רק אם בחרתם אותה.</span></div>
    <button class="btn primary block" data-act="create" ${d.people.length?'':'disabled'}>צור רשימה · ${n} פריטים</button>
  </div></div>`}

function viewTrip(){const t=S.trips.find(x=>x.id===S.tripId);const c=t.checks||{};
  const multi=t.people.length>1;const me=meIn(t);const p=progressFor(t,me);
  let h=`<button class="back" data-act="go" data-v="home">→ כל הטיסות</button><div class="section">${passCard(t).replace('data-act="open"','data-act="noop"')}</div>`;
  if(multi)h+=`<div class="section"><div class="seg" role="tablist">${t.people.map(id=>{const q=progressFor(t,id);return`<button class="seg-b ${id===me?'on':''}" role="tab" aria-selected="${id===me}" data-act="me" data-id="${id}"><span>הרשימה של ${esc(pname(id))}</span><span class="count">${q.done}/${q.total}</span></button>`}).join('')}</div></div>`;
  if(p.total&&p.pct===100)h+=`<div class="section"><div class="done-banner">${multi?esc(pname(me))+', הכל ארוז!':'הכל ארוז. טיסה נעימה!'}</div></div>`;
  h+=`<div class="section toolbar"><label class="toggle"><input type="checkbox" id="hide-done" data-act="hide" ${S.hideDone?'checked':''}>הסתר מה שסומן</label>
    <button class="link" data-act="editmode">${S.editMode?'סיום עריכה':'עריכת הרשימה'}</button></div>`;
  for(const ph of PHASES){
    const items=(t.items||[]).filter(i=>i.phase===ph.id&&mine(t,i,me));if(!items.length)continue;
    const on=i=>!!c[i.id+'|'+mine(t,i,me)];
    const dn=items.filter(on).length;
    const shown=items.filter(i=>!S.hideDone||!on(i)||S.editMode);
    h+=`<div class="section"><div class="phase-h"><div><h2>${esc(ph.name)}</h2><span class="small muted">${esc(ph.sub)}</span></div><span class="count">${dn}/${items.length}</span></div>`;
    if(!shown.length){h+=`<div class="small muted">כל הפריטים כאן סומנו.</div></div>`;continue}
    h+=`<div class="list">`;
    for(const it of shown){
      const k=mine(t,it,me);const done=on(it);
      const label=`<span class="name">${esc(it.name)}${it.note?`<span class="note">${esc(it.note)}</span>`:''}</span>`;
      const x=S.editMode?`<button class="x" data-act="rm" data-id="${esc(it.id)}" aria-label="הסר את ${esc(it.name)}">×</button>`:'';
      const tag=multi&&k==='all'?'<span class="tagmini">משותף</span>':'';
      h+=`<div class="row ${done?'done':''}" style="padding:0"><button class="row ${done?'done':''}" style="border:0;flex:1" data-act="chk" data-key="${esc(it.id+'|'+k)}" role="checkbox" aria-checked="${done}"><span class="box">✓</span>${label}${tag}</button>${x}</div>`;
    }
    h+=`</div></div>`}
  h+=`<div class="section"><div class="eyebrow">שכחתם משהו?${t.people.length>1?' (יתווסף לרשימה של '+esc(pname(meIn(t)))+')':''}</div>
    <div class="card"><div class="add-row"><input id="add-name" class="input" placeholder="שם הפריט" autocomplete="off" aria-label="שם הפריט">
    <select id="add-phase" class="input" aria-label="מתי">${PHASES.map(p=>`<option value="${p.id}" ${p.id==='pack'?'selected':''}>${esc(p.name)}</option>`).join('')}</select></div>
    <label class="toggle"><input type="checkbox" id="add-save" checked>להוסיף גם לרשימת האב, כדי שיופיע בפעם הבאה</label>
    <button class="btn primary" data-act="add">הוסף</button></div></div>`;
  const cf=S.confirm==='del:'+t.id;
  h+=`<div class="section btns">${t.archived?`<button class="btn ghost" data-act="unarch">החזר לטיסות</button>`:`<button class="btn ghost" data-act="archive">סיימנו, העבר לארכיון</button>`}
    <button class="btn danger" data-act="del">${cf?'בטוח? לחץ שוב למחיקה':'מחק טיסה'}</button></div>`;
  return h}

function viewMaster(){
  let h=`<div class="section"><div class="card"><div class="lbl" style="font-weight:700">מי טס</div>
    <div class="add-row"><input id="n-a" class="input" data-name="a" value="${esc(S.people.a)}" aria-label="שם ראשון"><input id="n-b" class="input" data-name="b" value="${esc(S.people.b)}" aria-label="שם שני"></div>
    <span class="small muted">בטיסה משותפת לכל אחד יש רשימה משלו. פריט אישי (דרכון) מופיע אצל שניכם, פריט "רק של" מופיע אצל אחד, ופריט משותף (שנאי) מופיע אצל שניכם ומסומן פעם אחת.</span></div></div>`;
  if(!S.loaded.items)return h+`<div class="section"><div class="empty">טוען את רשימת האב…</div></div>`;
  if(!S.catalog.length&&!S.edit)h+=`<div class="section"><div class="empty"><strong>רשימת האב ריקה</strong>הוסיפו פריט ראשון באחד השלבים למטה. כל טיסה חדשה תיבנה מהרשימה הזאת.</div></div>`;
  for(const ph of PHASES){
    const items=sorted(S.catalog.filter(i=>(i.phase||'pack')===ph.id));
    h+=`<div class="section"><div class="phase-h"><div><h2>${esc(ph.name)}</h2><span class="small muted">${esc(ph.sub)}</span></div><span class="count">${items.length}</span></div><div class="list">`;
    for(const it of items)h+=S.edit&&S.edit.id===it.id?editor():`<button class="mrow" data-act="edit" data-id="${esc(it.id)}"><span class="name">${esc(it.name)}${it.note?`<span class="note muted small" style="display:block;font-weight:400">${esc(it.note)}</span>`:''}</span><span class="tags">${it.shared?'<span class="tagmini">משותף</span>':''}${it.who&&it.who!=='both'?`<span class="tagmini">רק ${esc(pname(it.who))}</span>`:''}${(it.tags||[]).length?it.tags.map(g=>`<span class="tagmini cond">${esc(TAGNAME[g]||g)}</span>`).join(''):'<span class="tagmini">תמיד</span>'}</span></button>`;
    if(S.edit&&S.edit.id==='new'&&S.edit.phase===ph.id)h+=editor();
    else h+=`<button class="mrow muted" data-act="new" data-ph="${ph.id}" style="font-weight:700">+ פריט חדש</button>`;
    h+=`</div></div>`}
  return h}

function editor(){const e=S.edit;const cf=S.confirm==='item:'+e.id;
  return`<div class="editor">
    <div class="field"><label for="e-name">שם</label><input id="e-name" class="input" data-e="name" value="${esc(e.name)}" autocomplete="off"></div>
    <div class="field"><label for="e-note">הערה (לא חובה)</label><input id="e-note" class="input" data-e="note" value="${esc(e.note)}" placeholder="למשל: ESTA בתוקף" autocomplete="off"></div>
    <div class="field"><label for="e-phase">מתי</label><select id="e-phase" class="input" data-e="phase">${PHASES.map(p=>`<option value="${p.id}" ${p.id===e.phase?'selected':''}>${esc(p.name)} (${esc(p.sub)})</option>`).join('')}</select></div>
    <div class="field"><span class="lbl">רק בטיסות מסוג</span><div class="choices">${TAGS.map(t=>`<button class="choice ${e.tags.includes(t.id)?'on':''}" data-act="et" data-id="${t.id}" aria-pressed="${e.tags.includes(t.id)}">${esc(t.name)}</button>`).join('')}</div><span class="small muted">בלי בחירה = תמיד ברשימה.</span></div>
    <div class="field"><span class="lbl">של מי</span><div class="choices">${[['both','של כל אחד'],['a','רק '+pname('a')],['b','רק '+pname('b')]].map(([v,n])=>`<button class="choice ${e.who===v?'on':''}" data-act="ew" data-id="${v}" aria-pressed="${e.who===v}">${esc(n)}</button>`).join('')}</div></div>
    <label class="toggle"><input type="checkbox" id="e-shared" data-e="shared" ${e.shared?'checked':''}>משותף, אחד מביא לשנינו (שנאי, מזומן)</label>
    <div class="btns"><button class="btn primary" data-act="esave">שמור</button><button class="btn ghost" data-act="ecancel">ביטול</button>
    ${e.id!=='new'?`<button class="btn danger" data-act="edel">${cf?'בטוח? לחץ שוב':'מחק'}</button>`:''}</div></div>`}

/* ---------- events ---------- */
app.addEventListener('input',ev=>{const el=ev.target;
  if(el.dataset.in){S.draft[el.dataset.in]=el.value}
  if(el.dataset.e&&S.edit){S.edit[el.dataset.e]=el.type==='checkbox'?el.checked:el.value}
});
app.addEventListener('change',ev=>{const el=ev.target;
  if(el.dataset.name){const v=el.value.trim()||(el.dataset.name==='a'?'אור':'שיר');const people={...S.people,[el.dataset.name]:v};S.people=people;w(S.db.doc('settings/main').set({people}))}
  if(el.dataset.e&&S.edit){S.edit[el.dataset.e]=el.type==='checkbox'?el.checked:el.value}
  if(el.id==='hide-done'){S.hideDone=el.checked;render()}
});
app.addEventListener('keydown',ev=>{if(ev.key==='Enter'&&ev.target.id==='add-name'){ev.preventDefault();addOneOff()}
  if(ev.key==='Enter'&&(ev.target.id==='c-url'||ev.target.id==='c-key')){ev.preventDefault();connect()}});

app.addEventListener('click',ev=>{
  const b=ev.target.closest('[data-act]');if(!b)return;const a=b.dataset.act;
  if(a!=='del'&&a!=='edel')S.confirm=null;
  const trip=S.trips.find(t=>t.id===S.tripId);
  switch(a){
    case'connect':connect();break;
    case'go':S.view=b.dataset.v;S.edit=null;S.editMode=false;if(S.view==='new')S.draft={title:'',date:'',people:['a'],tags:[]};render();window.scrollTo(0,0);break;
    case'open':S.view='trip';S.tripId=b.dataset.id;S.editMode=false;render();window.scrollTo(0,0);break;
    case'arch':S.showArchive=!S.showArchive;render();break;
    case'dp':{const p=S.draft.people,id=b.dataset.id;S.draft.people=p.includes(id)?p.filter(x=>x!==id):['a','b'].filter(x=>x===id||p.includes(x));render();break}
    case'dt':{const g=S.draft.tags,id=b.dataset.id;S.draft.tags=g.includes(id)?g.filter(x=>x!==id):[...g,id];render();break}
    case'create':createTrip();break;
    case'chk':{if(!trip)break;const k=b.dataset.key;const cur=!!(trip.checks||{})[k];w(S.db.doc('trips/'+trip.id).update({checks:{[k]:!cur}}));break}
    case'editmode':S.editMode=!S.editMode;render();break;
    case'rm':if(trip)w(S.db.doc('trips/'+trip.id).update({items:trip.items.filter(i=>i.id!==b.dataset.id)}));break;
    case'add':addOneOff();break;
    case'archive':if(trip){w(S.db.doc('trips/'+trip.id).update({archived:true}));S.view='home';render()}break;
    case'unarch':if(trip)w(S.db.doc('trips/'+trip.id).update({archived:false}));break;
    case'del':if(!trip)break;if(S.confirm==='del:'+trip.id){S.confirm=null;w(S.db.doc('trips/'+trip.id).delete());S.view='home';render()}else{S.confirm='del:'+trip.id;render()}break;
    case'edit':{const it=S.catalog.find(i=>i.id===b.dataset.id);if(it){S.edit={id:it.id,name:it.name||'',note:it.note||'',phase:it.phase||'pack',tags:[...(it.tags||[])],shared:!!it.shared,who:it.who||'both'};render();focusEditor()}break}
    case'new':S.edit={id:'new',name:'',note:'',phase:b.dataset.ph,tags:[],shared:false,who:'both'};render();focusEditor();break;
    case'et':{const g=S.edit.tags,id=b.dataset.id;S.edit.tags=g.includes(id)?g.filter(x=>x!==id):[...g,id];render();break}
    case'ew':S.edit.who=b.dataset.id;render();break;
    case'me':S.me=b.dataset.id;render();break;
    case'ecancel':S.edit=null;render();break;
    case'esave':saveItem();break;
    case'edel':{const e=S.edit;if(S.confirm==='item:'+e.id){S.confirm=null;w(S.db.doc('items/'+e.id).delete());S.edit=null;render()}else{S.confirm='item:'+e.id;render()}break}
  }
});
function focusEditor(){const el=document.getElementById('e-name');if(el){el.focus({preventScroll:true});el.scrollIntoView({block:'center',behavior:'smooth'})}}

async function createTrip(){const d=S.draft;if(!d.people.length)return;
  const items=sorted(S.catalog.filter(i=>matches(i,d.tags)&&forPeople(i,d.people))).map(i=>({id:i.id,name:i.name,phase:i.phase||'pack',shared:!!i.shared,who:i.who||'both',note:i.note||''}));
  const id=uid();
  const body={title:d.title.trim()||'טיסה',date:d.date||'',people:d.people,tags:d.tags,items,checks:{},archived:false,createdAt:new Date().toISOString()};
  S.view='trip';S.tripId=id;S.trips=[...S.trips.filter(t=>t.id!==id),{id,...body}];render();window.scrollTo(0,0);
  await w(S.db.doc('trips/'+id).set(body));
}
async function addOneOff(){const t=S.trips.find(x=>x.id===S.tripId);const inp=document.getElementById('add-name');const name=(inp&&inp.value||'').trim();if(!t||!name)return;
  const phase=document.getElementById('add-phase').value;const who=t.people.length>1?meIn(t):'both';const save=document.getElementById('add-save').checked;const id='i'+uid();
  inp.value='';inp.blur();
  await w(S.db.doc('trips/'+t.id).update({items:[...(t.items||[]),{id,name,phase,shared:false,who,note:''}]}));
  if(save){const order=Math.max(0,...S.catalog.map(i=>i.order||0))+1;await w(S.db.doc('items/'+id).set({name,phase,tags:[],shared:false,who,note:'',order}))}
  toast(save?`"${name}" נוסף, וגם יופיע בטיסות הבאות`:`"${name}" נוסף לטיסה הזאת`);
}
async function saveItem(){const e=S.edit;const name=(e.name||'').trim();if(!name){toast('צריך לתת לפריט שם');return}
  const prev=S.catalog.find(i=>i.id===e.id);
  const order=prev?prev.order??0:Math.max(0,...S.catalog.map(i=>i.order||0))+1;
  const id=e.id==='new'?'i'+uid():e.id;
  S.edit=null;render();
  await w(S.db.doc('items/'+id).set({name,note:(e.note||'').trim(),phase:e.phase,tags:e.tags,shared:!!e.shared,who:e.who||'both',order}));
}


/* ---------- connection: server address + secret key, saved only on this phone ---------- */
const CONN_KEY='bf-conn',CACHE_KEY='bf-cache';
const API_RE=/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/;
const KEY_RE=/^[0-9a-f]{64}$/;
let CONN=null;
try{const c=JSON.parse(localStorage.getItem(CONN_KEY)||'null');if(c&&API_RE.test(c.url)&&KEY_RE.test(c.key))CONN=c}catch(e){}

async function api(body,conn=CONN){
  if(!conn)throw Object.assign(new Error('denied'),{code:'denied'});
  const r=await fetch(conn.url,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},
    body:JSON.stringify({...body,key:conn.key}),credentials:'omit',cache:'no-store',redirect:'follow',referrerPolicy:'no-referrer'});
  if(!r.ok)throw new Error('http '+r.status);
  const j=await r.json();
  if(j&&j.error==='denied')throw Object.assign(new Error('denied'),{code:'denied'});
  if(!j||!j.ok)throw new Error((j&&j.error)||'failed');
  return j}

// Key no longer valid (for example it was replaced after a phone was lost): forget it and the cached list.
function disconnect(msg){CONN=null;S.setupMsg=msg||'';
  try{localStorage.removeItem(CONN_KEY);localStorage.removeItem(CACHE_KEY)}catch(e){}
  local.items={};local.trips={};local.settings={};rev=-1;S.catalog=[];S.trips=[];S.loaded.items=S.loaded.trips=false;render()}

function viewSetup(){
  return`<div class="section"><h2>חיבור לרשימה</h2>
  <div class="card">
    <span class="small muted">צריך לעשות את זה פעם אחת בכל טלפון. את שני הפרטים שומרים ב-Bitwarden.</span>
    ${S.setupMsg?`<div class="banner">${esc(S.setupMsg)}</div>`:''}
    <div class="field"><label for="c-url">כתובת השרת</label><input id="c-url" class="input" dir="ltr" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://script.google.com/macros/s/…/exec"></div>
    <div class="field"><label for="c-key">מפתח סודי</label><input id="c-key" class="input" dir="ltr" type="password" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
    <button class="btn primary block" data-act="connect">התחבר</button>
  </div></div>`}

async function connect(){
  const url=(document.getElementById('c-url').value||'').trim();
  const key=(document.getElementById('c-key').value||'').trim().toLowerCase();
  if(/\/dev$/.test(url)){S.setupMsg='זו כתובת /dev. צריך את הכתובת שמסתיימת ב-/exec.';render();return}
  if(!API_RE.test(url)){S.setupMsg='הכתובת לא נראית נכונה. היא צריכה להתחיל ב-https://script.google.com/macros/s/ ולהסתיים ב-/exec.';render();return}
  if(!KEY_RE.test(key)){S.setupMsg='המפתח לא נראה נכון. הוא באורך 64 תווים, ספרות ואותיות a עד f.';render();return}
  const conn={url,key};
  try{const j=await api({op:'state',since:-1},conn);
    CONN=conn;S.setupMsg='';try{localStorage.setItem(CONN_KEY,JSON.stringify(conn))}catch(e){}
    if(j.state)gotState(j.state);render()}
  catch(e){S.setupMsg=e.code==='denied'?'המפתח לא נכון.':'אין חיבור לשרת. בדקו את האינטרנט ואת הכתובת.';render()}}

/* ---------- storage: Google Apps Script + Sheet ---------- */
const local={items:{},trips:{},settings:{}};
let rev=-1,inflight=0,seq=0;
function deepMerge(a,b){const o={...a};for(const k in b){const v=b[k];o[k]=(v&&typeof v==='object'&&!Array.isArray(v)&&o[k]&&typeof o[k]==='object'&&!Array.isArray(o[k]))?deepMerge(o[k],v):v}return o}
function apply(){
  S.catalog=Object.entries(local.items).map(([id,d])=>({id,...d}));
  S.trips=Object.entries(local.trips).map(([id,d])=>({id,...d,people:d.people||['a']}));
  const st=local.settings.main;if(st&&st.people)S.people={...S.people,...st.people};
  S.loaded.items=S.loaded.trips=true;schedule()}
function gotState(r){local.items=r.items||{};local.trips=r.trips||{};local.settings=r.settings||{};rev=r.rev;apply();
  try{localStorage.setItem(CACHE_KEY,JSON.stringify(local))}catch(e){}}
async function send(op,col,id,data){inflight++;seq++;
  try{await api({op,col,id,data})}
  catch(e){rev=-1;if(e.code==='denied')disconnect('המפתח כבר לא תקף. צריך להזין את המפתח החדש.');throw e}
  finally{inflight--}}
S.db={doc(path){const [col,id]=path.split('/');return{
  set(data){local[col][id]=data;apply();return send('set',col,id,data)},
  update(data){local[col][id]=deepMerge(local[col][id]||{},data);apply();return send('update',col,id,data)},
  delete(){delete local[col][id];apply();return send('delete',col,id)}}}};
let failed=0;
async function poll(){
  if(!CONN||inflight||document.hidden)return;
  const mySeq=seq;
  try{const j=await api({op:'state',since:rev});failed=0;
    if(j.state&&!inflight&&mySeq===seq)gotState(j.state)}
  catch(e){if(e.code==='denied'){disconnect('המפתח כבר לא תקף. צריך להזין את המפתח החדש.');return}
    if(++failed===3)toast('אין חיבור לרשימה. בדקו את האינטרנט.')}}

// Show the last list we saw right away (also works with no signal at the airport), then refresh.
if(CONN){try{const c=JSON.parse(localStorage.getItem(CACHE_KEY)||'null');if(c){local.items=c.items||{};local.trips=c.trips||{};local.settings=c.settings||{};apply()}}catch(e){}}
render();poll();
setInterval(poll,5000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)poll()});
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
