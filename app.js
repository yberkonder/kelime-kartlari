{
const app=document.getElementById('app');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const rid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
const LK='kelime-kartlari-v2', LEVELS=['a1','a2','b1','b2','c1','c2'];
const {dayOf,answer,label,counts,next,DEFAULTS}=window.Sched;

// --- Tema yönetimi (Sistem / Açık / Koyu)
const getTheme=()=>{try{const t=localStorage.getItem('kartlar-theme');return t==='light'||t==='dark'?t:'system'}catch{return 'system'}};
function applyTheme(t){
  try{if(t==='system')localStorage.removeItem('kartlar-theme');else localStorage.setItem('kartlar-theme',t)}catch(e){}
  if(t==='system')delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme=t;
  const dark=t==='dark'||(t==='system'&&window.matchMedia?.('(prefers-color-scheme:dark)').matches);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content',dark?'#0c0f14':'#f4f6fa');
}
const themeIcon=()=>({system:'◐',light:'☀',dark:'☾'})[getTheme()];
const themeLabel=()=>({system:'Sistem',light:'Açık',dark:'Koyu'})[getTheme()];
const cycleTheme=()=>{const order=['system','light','dark'];const nxt=order[(order.indexOf(getTheme())+1)%3];applyTheme(nxt);toast('Tema: '+themeLabel());render()};
window.matchMedia?.('(prefers-color-scheme:dark)').addEventListener?.('change',()=>{if(getTheme()==='system')applyTheme('system')});

// --- Yerel depo: önce anında bu cihaza (localStorage + IndexedDB), sonra Supabase ile eşitlenir.
let S={items:{},lastSrv:null,email:null,lastSync:null};
try{const s=JSON.parse(localStorage.getItem(LK)||'null');if(s)S={...S,...s}}catch(e){}
let idb=null,idbSaveT=null;
function idbSaveState(){
  if(!idb)return;
  clearTimeout(idbSaveT);
  idbSaveT=setTimeout(()=>{try{idb.transaction('d','readwrite').objectStore('d').put(S,'__state__')}catch(e){}},200);
}
const save=()=>{
  try{localStorage.setItem(LK,JSON.stringify(S))}catch(e){if(!idb)toast('Cihaza kaydedilemedi: '+e.message)}
  idbSaveState();
};
const live=kind=>Object.values(S.items).filter(i=>i.kind===kind&&!i.del).map(i=>i.data);
const prog=id=>{const i=S.items['p:'+id];return i&&!i.del?i.data:null};
const lastRating=p=>!p?null:(p.lastR===0||p.lastR===1||p.lastR===2)?p.lastR:(p.t==='review'?2:p.step>0?1:0);
// Günlük yeni kart ve tekrar sınırı yok: isteyen istediği kadar çalışır.
const conf=()=>({...DEFAULTS,dailyGoal:20,ttsRate:1,autoSpeak:false,...(S.items.cfg&&!S.items.cfg.del?S.items.cfg.data:{}),newPerDay:Infinity,revPerDay:Infinity});
function put(kind,id,data,upd=Date.now()){S.items[id]={id,kind,data,upd,del:false,dirty:true};save();soon()}
function del(id){const i=S.items[id];if(!i)return;S.items[id]={...i,upd:Date.now(),del:true,dirty:true};save();soon()}

// Eski sürümdeki kartların ilerlemesini yeni biçime taşı (bir kez).
for(const c of live('card'))if(c.seen!=null&&!S.items['p:'+c.id])
  S.items['p:'+c.id]={id:'p:'+c.id,kind:'prog',data:{t:'review',ivl:c.ivl||1,ease:c.ease||2.5,due:c.due??dayOf(Date.now()),reps:c.reps||1,lapses:c.lapses||0,first:c.seen},upd:1,del:false,dirty:true};

// Eski 60 kelimelik "Almanca başlangıç" destesi A1'e dahil oldu; kullanıcının isteğiyle siliniyor (tüm cihazlarda).
function purgeOld(){const d=S.items['de-start'];if(!d||d.del)return;for(const c of live('card'))if(c.deck==='de-start'){del(c.id);if(S.items['p:'+c.id])del('p:'+c.id)}del('de-start')}

// --- Kelime verisi (data/*.json, telefonda önbellekte)
let INDEX={},WORDS={};
async function loadData(){
  try{INDEX=await (await fetch('data/index.json')).json()}catch(e){INDEX={}}
  await Promise.all(Object.keys(INDEX).map(async l=>{try{WORDS[l]=await (await fetch('data/'+l+'.json')).json()}catch(e){}}));
}

// --- Supabase eşitleme
const CFG=window.KARTLAR_CONFIG||{};
const sb=CFG.supabaseUrl&&CFG.supabaseAnonKey&&window.supabase?window.supabase.createClient(CFG.supabaseUrl,CFG.supabaseAnonKey):null;
let user=null,syncing=false,syncErr=null,timer;
const soon=()=>{clearTimeout(timer);timer=setTimeout(sync,1500)};
const merge=(l,r)=>!l||r.upd>l.upd||(!l.dirty&&r.upd>=l.upd);
async function sync(){
  if(!sb||!user||!navigator.onLine)return;
  if(syncing){soon();return}
  syncing=true;syncErr=null;const fresh=[];
  try{
    const dirty=Object.values(S.items).filter(i=>i.dirty);
    for(let k=0;k<dirty.length;k+=500){
      const part=dirty.slice(k,k+500);
      const{error}=await sb.from('items').upsert(part.map(i=>({user_id:user.id,id:i.id,kind:i.kind,data:i.data,upd:i.upd,del:i.del})),{onConflict:'user_id,id'});
      if(error)throw error;
      for(const i of part)if(S.items[i.id]?.upd===i.upd)S.items[i.id].dirty=false;
      save();
    }
    await pushWork();
    for(;;){
      let q=sb.from('items').select('id,kind,data,upd,del,srv');
      if(S.lastSrv)q=q.gt('srv',S.lastSrv);
      const{data,error}=await q.order('srv').limit(1000);if(error)throw error;
      for(const r of data){if(isWork(r.id)){if(pullWork(r))fresh.push(r.id)}else if(merge(S.items[r.id],r))S.items[r.id]={id:r.id,kind:r.kind,data:r.data,upd:r.upd,del:r.del,dirty:false};S.lastSrv=r.srv}
      if(data.length<1000)break;
    }
    S.lastSync=Date.now();save();purgeOld();
  }catch(e){syncErr=e.message||String(e)}
  finally{syncing=false}
  if(fresh.some(id=>shownKeys.includes(id))||v.name==='books'||!['study','edit','opts','login','quiz','lesson','artgame','verbs','verbq','exam','book','books','bulk','browse'].includes(v.name))render();
}
addEventListener('online',sync);
document.addEventListener('visibilitychange',()=>sync());

// --- Desteler
const LNAME={a1:'A1',a2:'A2',b1:'B1',b2:'B2',c1:'C1',c2:'C2'};
const shuffle=(a,seed)=>{a=a.slice();let s=seed||1;for(let i=a.length-1;i>0;i--){s=(s*16807)%2147483647;const j=s%(i+1);[a[i],a[j]]=[a[j],a[i]]}return a};
const mixUp=a=>shuffle(a,1+Math.floor(Math.random()*2147483646));
const mixLevels=()=>(conf().mix||['a1']).filter(l=>WORDS[l]);
const posOff=()=>new Set(conf().posOff||[]);
const allWords=id=>id==='mix'?mixLevels().flatMap(l=>WORDS[l]):WORDS[id.slice(4)]||[];
const byPos=a=>{const off=posOff();return a.filter(w=>!off.has(w.pos))};
function deckCards(id){const a=fwdCards(id);return conf().dir==='tr'?a.map(w=>({...w,id:w.id+':r',base:w.id,rev:1})):a}
function fwdCards(id){
  if(id.startsWith('lvl-'))return byPos(allWords(id));
  if(id==='mix')return shuffle(byPos(allWords(id)),7);
  return live('card').filter(c=>c.deck===id).sort((a,b)=>(a.n??0)-(b.n??0)).map(c=>({id:c.id,de:c.front,art:c.art,pl:'',tr:c.back,ex:c.ex,exTr:c.exTr,tip:'',custom:1}));
}
function doneToday(cards,t){let n=0,r=0;for(const c of cards){const p=prog(c.id);if(p){if(p.first===t)n++;if(p.rv===t)r++}}return{n,r}}
const deckName=id=>id==='mix'?'Karışık':id.startsWith('lvl-')?'Almanca '+LNAME[id.slice(4)]:(live('deck').find(d=>d.id===id)?.name||'Deste');

// --- History yönlendirme (tarayıcı geri tuşu desteği)
let v={name:'home'},toastT,undo=null,shown=0,browseT=null,lastSpoken='';
function routeOf(s){
  if(!s||s.name==='home')return '#home';
  if(s.name==='overview'&&s.deck)return '#deck/'+encodeURIComponent(s.deck);
  if(s.name==='study'&&s.deck)return '#study/'+encodeURIComponent(s.deck);
  if(s.name==='browse'&&s.deck)return '#browse/'+encodeURIComponent(s.deck);
  if(s.name==='bulk'&&s.deck)return '#bulk/'+encodeURIComponent(s.deck);
  if(s.name==='lesson'&&s.lesson)return '#lesson/'+encodeURIComponent(s.lesson);
  if(s.name==='quiz'&&s.qz?.id)return '#quiz/'+encodeURIComponent(s.qz.id);
  if(s.name==='exam'&&s.ex?.k)return '#exam/'+encodeURIComponent(s.ex.k);
  if(s.name==='book'&&s.book)return '#book/'+encodeURIComponent(s.book);
  return '#'+s.name;
}
function parseRoute(hash){
  const h=String(hash||'').replace(/^#/,'');
  if(!h||h==='home')return {name:'home'};
  const [p,raw]=h.split('/'),arg=raw?decodeURIComponent(raw):'';
  if(p==='deck'&&arg)return {name:'overview',deck:arg};
  if(p==='study'&&arg)return {name:'study',deck:arg};
  if(p==='browse'&&arg)return {name:'browse',deck:arg,q:''};
  if(p==='bulk'&&arg)return {name:'bulk',deck:arg};
  if(p==='lesson'&&arg)return {name:'lesson',lesson:arg};
  if(p==='quiz'&&arg)return {name:'quiz',qz:{id:arg,from:'drills'},lesson:arg};
  if(p==='exam'&&arg)return {name:'exam',ex:{k:arg,from:'exams'}};
  if(p==='book'&&arg)return {name:'book',book:arg};
  if(['books','lessons','drills','exams','stats','opts','login','artgame','verbs','verbq'].includes(p))return {name:p};
  return {name:'home'};
}
let navLock=false;
function syncUrl(replace=false){
  if(navLock)return;
  const target=routeOf(v);
  if(location.hash===target)return;
  try{if(replace)history.replaceState(null,'',target);else history.pushState(null,'',target)}catch(e){}
}
addEventListener('popstate',()=>{
  tlHide();
  navLock=true;
  v=parseRoute(location.hash);
  window.scrollTo(0,0);
  render();
  navLock=false;
});

// --- Ortak UI yardımcıları
const toast=m=>{document.querySelector('.toast')?.remove();const d=document.createElement('div');d.className='toast';d.textContent=m;document.body.append(d);clearTimeout(toastT);toastT=setTimeout(()=>d.remove(),3200)};
const wordHTML=w=>(w.art?`<span class="${esc(w.art)}">${esc(w.art)}</span> `:'')+esc(w.de);
const cnt=c=>`<span class="cn n">${c.neu}</span><span class="cn l">${c.learn}</span><span class="cn r">${c.rev}</span>`;
const topbar=title=>`<header class="topbar"><h1>${esc(title)}</h1><div class="topact"><button class="pill-btn streak" data-go="stats" aria-label="İstatistik">🔥 ${streak()}</button><button class="icon-btn" id="themetoggle" title="Tema: ${themeLabel()}" aria-label="Tema değiştir (${themeLabel()})">${themeIcon()}</button></div></header>`;
const nav=tab=>`<nav class="tabs">${[['home','Kartlar'],['books','Kitaplarım'],['lessons','Konu anlatımı'],['drills','Alıştırmalar'],['exams','Sınavlar']].map(([k,n])=>`<button data-go="${k}" class="${tab===k?'on':''}">${n}</button>`).join('')}</nav>`;
const ago=ms=>{const m=Math.round((Date.now()-ms)/6e4);return m<1?'az önce':m<60?m+' dk önce':m<1440?Math.round(m/60)+' sa önce':Math.round(m/1440)+' gün önce'};
function syncLine(){
  if(!sb)return`<div class="sync"><span class="muted">Eşitleme kapalı: kartlar sadece bu cihazda.</span></div>`;
  if(!user)return`<div class="sync"><span class="muted">İlerleme sadece bu cihazda.</span><span class="row"><button data-auth="in">Giriş yap</button><button class="main" data-auth="up">Hesap oluştur</button></span></div>`;
  const pend=Object.values(S.items).filter(i=>i.dirty).length;
  const st=syncing?'Eşitleniyor…':syncErr?'Eşitlenemedi: '+syncErr:!navigator.onLine?`Çevrimdışı${pend?` · ${pend} değişiklik bekliyor`:''}`:S.lastSync?'Eşitlendi, '+ago(S.lastSync):'Henüz eşitlenmedi';
  return`<div class="sync"><span class="muted">${esc(st)}</span><button data-go="login">Hesap</button></div>`;
}
function render(){
  shownKeys=[];
  syncUrl();
  ({books,book,home,overview,study,browse,bulk,edit,login,opts,drills,exams,lessons,lesson,quiz,stats,artgame,verbs,verbq,exam}[v.name]||home)();
}

function deckBadge(id){
  if(id==='mix')return`<span class="cbadge mix">MIX</span>`;
  if(id.startsWith('lvl-')){const l=id.slice(4);return`<span class="cbadge ${esc(l)}">${LNAME[l]}</span>`}
  return`<span class="cbadge own">★</span>`;
}
function deckRow(id,extra=''){
  const cards=deckCards(id),now=Date.now(),C=conf(),c=counts(cards,prog,now,C,doneToday(cards,dayOf(now,C)));
  const seen=cards.filter(x=>prog(x.id)).length,pct=cards.length?Math.round(seen/cards.length*100):0;
  return`<button class="deck" data-open="${esc(id)}">${deckBadge(id)}<span class="name"><b>${esc(deckName(id))}</b><span class="muted">${extra||`${cards.length} kart · %${pct} görüldü`}</span>${cards.length?`<span class="mbar"><i style="width:${pct}%"></i></span>`:''}</span><span class="cnts">${cnt(c)}</span></button>`;
}
function goalBarHTML(){
  const g=conf().dailyGoal,today=dayOf(Date.now(),conf()),days=activity(),done=days[today]||0;
  if(!g||g<=0)return'';
  const pct=Math.min(100,Math.round(done/g*100)),ok=done>=g;
  return`<div class="gbar-wrap"><div class="gbar-lbl"><span>Günlük hedef ${ok?'tamamlandı! 🎉':''}</span><b>${done} / ${g}</b></div><div class="gbar"><div class="gfill ${ok?'done':''}" style="width:${pct}%"></div></div></div>`;
}
function home(){
  v={name:'home'};syncUrl(true);
  const days=activity(),today=dayOf(Date.now(),conf()),done=days[today]||0;
  const allIds=new Set([...Object.values(WORDS).flat(),...live('card')].map(w=>w.id));
  const mature=new Set();
  for(const i of Object.values(S.items)){if(!i.del&&i.kind==='prog'&&(i.data.ivl||0)>=21){const id=i.id.slice(2).replace(/:r$/,'');if(allIds.has(id))mature.add(id)}}
  const lv=LEVELS.map(l=>WORDS[l]?deckRow('lvl-'+l):`<div class="deck off"><span class="cbadge ${l}">${LNAME[l]}</span><span class="name"><b>Almanca ${LNAME[l]}</b><span class="muted">Hazırlanıyor</span></span><span class="soon">Yakında</span></div>`).join('');
  app.innerHTML=`${topbar('Kelime Kartları')}${nav('home')}
  <div class="hero">
    <div class="hero-top">
      <div class="hero-stats">
        <div class="hstat"><b class="n">${done}</b><span>bugün</span></div>
        <div class="hstat"><b class="l">${streak(days)}</b><span>gün seri</span></div>
        <div class="hstat"><b class="r">${mature.size}</b><span>kalıcı</span></div>
      </div>
      <button class="pill-btn" data-go="stats">İstatistik ›</button>
    </div>
    ${goalBarHTML()}
  </div>
  <p class="legend"><span class="cn n">Yeni</span><span class="cn l">Öğreniliyor</span><span class="cn r">Tekrar</span></p>
  <h3>Seviyeler</h3><div class="decklist">${lv}</div>
  <h3>Karışık</h3><div class="decklist">${Object.keys(WORDS).length?deckRow('mix',mixLevels().map(l=>LNAME[l]).join(' + ')||'Seviye seç'):'<p class="muted">Seviyeler hazır olunca burada karışık çalışabilirsin.</p>'}</div>
  <h3>Kendi destelerim</h3><div class="decklist">${live('deck').map(d=>deckRow(d.id)).join('')||'<p class="muted">Henüz özel desten yok.</p>'}</div>
  <form id="newdeck" class="row" style="margin-top:12px;display:flex"><input id="deckname" placeholder="Yeni deste adı" style="flex:1 1 200px" required><button class="main">Deste ekle</button></form>
  ${syncLine()}`;
}
function overview(){
  const id=v.deck,cards=deckCards(id),t=dayOf(Date.now(),conf()),c=counts(cards,prog,Date.now(),conf(),doneToday(cards,t));
  const seen=cards.filter(x=>prog(x.id)).length,mature=cards.filter(x=>(prog(x.id)?.ivl||0)>=21).length;
  const rc=[0,0,0];for(const x of cards){const r=lastRating(prog(x.id));if(r!=null)rc[r]++}
  const mix=id==='mix'?`<div class="pick"><p class="muted">Hangi seviyeler karışsın?</p><div class="row">${LEVELS.map(l=>`<label class="chk ${WORDS[l]?'':'off'}"><input type="checkbox" data-mix="${l}" ${mixLevels().includes(l)?'checked':''} ${WORDS[l]?'':'disabled'}> ${LNAME[l]}${WORDS[l]?'':' (yakında)'}</label>`).join('')}</div></div>`:'';
  const nPos={},off=posOff();
  if(id==='mix'||id.startsWith('lvl-'))for(const w of allWords(id))nPos[w.pos]=(nPos[w.pos]||0)+1;
  const types=Object.keys(nPos).sort((a,b)=>nPos[b]-nPos[a]),chk=(attr,on,lbl)=>`<label class="chk"><input type="checkbox" ${attr} ${on?'checked':''}> ${lbl}</label>`;
  const posPick=types.length?`<div class="pick"><p class="muted">Hangi türler gelsin?</p><div class="row">${chk('data-posall',types.every(p=>!off.has(p)),'Tümü')}${types.map(p=>chk(`data-pos="${esc(p)}"`,!off.has(p),`${esc(p[0].toLocaleUpperCase('tr')+p.slice(1))} <span class="muted">${nPos[p]}</span>`)).join('')}</div></div>`:'';
  const custom=!id.startsWith('lvl-')&&id!=='mix';
  app.innerHTML=`<div class="bar"><button data-go="home">‹ Desteler</button><button data-go="opts">Ayarlar</button></div>
  <h2>${esc(deckName(id))}</h2>${mix}${posPick}
  <div class="seg">${[['de','Almanca → Türkçe'],['tr','Türkçe → Almanca']].map(([k,n])=>`<button data-dir="${k}" class="${(conf().dir==='tr'?'tr':'de')===k?'on':''}">${n}</button>`).join('')}</div>
  <div class="ov"><div><b class="n">${c.neu}</b><span>Yeni</span></div><div><b class="l">${c.learn}</b><span>Öğreniliyor</span></div><div><b class="r">${c.rev}</b><span>Tekrar</span></div></div>
  <div class="ov">
    <button class="ovbtn r0" data-filter="0"><b>${rc[0]}</b><span>Yeniden</span></button>
    <button class="ovbtn r1" data-filter="1"><b>${rc[1]}</b><span>Kısmen</span></button>
    <button class="ovbtn r2" data-filter="2"><b>${rc[2]}</b><span>Tamam</span></button>
  </div>
  <button class="main big" data-go="study" ${c.neu+c.learn+c.rev?'':'disabled'}>${c.neu+c.learn+c.rev?'Çalış':types.length&&!cards.length?'En az bir tür seç':'Bugünlük bitti'}</button>
  <p class="muted" style="margin:2px 0 14px">${cards.length} kart · ${seen} görüldü · ${mature} kalıcı (21+ gün)</p>
  <div class="row"><button data-go="browse">Kartlara göz at</button>${custom?'<button data-add="1">Kart ekle</button><button data-go="bulk">Toplu ekle</button><button id="expcsv">CSV indir</button><button id="deldeck">Desteyi sil</button>':''}</div>`;
}
function studyBody(top,w,now,C,open){
  cardBody(top,w,now,C,open);
  if(C.autoSpeak&&!w.rev&&!open&&lastSpoken!==w.id){lastSpoken=w.id;say((w.art?w.art+' ':'')+w.de)}
  else if(C.autoSpeak&&w.rev&&open&&lastSpoken!==w.id+':o'){lastSpoken=w.id+':o';say((w.art?w.art+' ':'')+w.de)}
}
function sayPair(text,lbl='Dinle'){
  return`<span class="say-row"><button class="say" data-say="${esc(text)}" aria-label="${esc(lbl)}">🔊 ${esc(lbl)}</button><button class="say" data-say-slow="${esc(text)}" aria-label="Yavaş dinle">0.75×</button></span>`;
}
function cardBody(top,w,now,C,open){
  const p=prog(w.id),labs=label(p,now,C);
  const g=C.dailyGoal,today=dayOf(now,C),done=activity()[today]||0;
  const gStrip=g>0?`<div class="sgoal" title="Günlük hedef: ${done}/${g}"><div class="gfill ${done>=g?'done':''}" style="width:${Math.min(100,Math.round(done/g*100))}%"></div></div>`:'';
  if(w.rev&&!open){
    app.innerHTML=top+gStrip+`<div class="card ${p?.leech?'leech':''} swipeable"><div class="sbadge" aria-hidden="true"></div><div class="word">${esc(w.tr)}</div>${w.pos?`<div class="muted pos">${esc(w.pos)}</div>`:''}</div>
    <div class="rate one"><button class="main" id="show">Cevabı göster</button></div><p class="muted sw-hint">← Yeniden · ↑ Kısmen · Tamam → · Dokun: çevir</p>`;
    return;
  }
  const fullDe=(w.art?w.art+' ':'')+w.de;
  app.innerHTML=top+gStrip+`<div class="card ${p?.leech?'leech':''} swipeable">
    <div class="sbadge" aria-hidden="true"></div>
    <div class="word">${wordHTML(w)}</div>
    ${w.pos?`<div class="muted pos">${esc(w.pos)}${open&&w.pl&&w.pl!=='-'?' · çoğul: die '+esc(w.pl):''}</div>`:''}
    ${sayPair(fullDe,'Dinle')}
    ${open?`<hr><div class="mean">${esc(w.tr)}</div>
    ${w.ex?`<p class="ex"><button class="say sm" data-say="${esc(w.ex)}" aria-label="Cümleyi dinle">🔊</button> <button class="say sm" data-say-slow="${esc(w.ex)}" aria-label="Cümleyi yavaş dinle">0.75×</button> ${esc(w.ex)}<br><span class="muted">${esc(w.exTr)}</span></p>`:''}
    ${w.tip?`<p class="tip">${esc(w.tip)}</p>`:''}${p?.leech?'<p class="tip">Bu kart çok unutuldu (sülük). Örnek cümleyi yüksek sesle oku, kendi cümleni kur.</p>':''}`:''}
  </div>
  ${open?`<div class="rate">${[['Yeniden',0],['Kısmen',1],['Tamam',2]].map(([n,r])=>`<button data-rate="${r}" class="r${r}">${n}<small>${labs[r]}</small></button>`).join('')}</div>`
  :`<div class="rate one"><button class="main" id="show">Cevabı göster</button></div>`}<p class="muted sw-hint">← Yeniden · ↑ Kısmen · Tamam → · Boşluk: çevir/geç</p>`;
}
function study(){
  if(v.queue!=null){
    const lbl=['Yeniden','Kısmen','Tamam'][v.studyFilter];
    const top=`<div class="bar"><button data-filter="${v.studyFilter}">‹ ${lbl}</button><span class="muted">${Math.min(v.qi+1,v.queue.length)} / ${v.queue.length}</span><button id="undo" ${undo?'':'disabled'}>Geri al</button></div>`;
    if(v.qi>=v.queue.length){
      app.innerHTML=top+`<div class="card"><div class="word">Grup tamamlandı</div><p class="muted">Bu gruptaki ${v.queue.length} kartı çalıştın.</p><div class="row"><button class="main" data-filter="${v.studyFilter}">Listeye dön</button><button data-go="overview">Desteye dön</button></div></div>`;
      return;
    }
    if(!v.cur||v.cur.done)v.cur={card:v.queue[v.qi],q:'custom',open:false};
    studyBody(top,v.cur.card,Date.now(),conf(),v.cur.open);
    return;
  }
  const cards=v.cards||(v.cards=mixUp(deckCards(v.deck))),now=Date.now(),C=conf(),done=doneToday(cards,dayOf(now,C));
  if(!v.cur||v.cur.done){const n=next(cards,prog,now,C,done,shown);v.cur=n.card?{card:n.card,q:n.q,open:false}:{wait:n.wait}}
  const c=counts(cards,prog,now,C,done),q=v.cur.q;
  const top=`<div class="bar"><button data-go="overview">‹ ${esc(deckName(v.deck))}</button><span class="cnts"><span class="cn n ${q==='new'?'u':''}">${c.neu}</span><span class="cn l ${q==='learn'?'u':''}">${c.learn}</span><span class="cn r ${q==='review'?'u':''}">${c.rev}</span></span><button id="undo" ${undo?'':'disabled'}>Geri al</button></div>`;
  const w=v.cur.card;
  if(!w){
    const m=v.cur.wait?Math.max(1,Math.round((v.cur.wait-now)/6e4)):0;
    app.innerHTML=top+`<div class="card"><div class="word">${m?'Kısa bir mola':'Bugünlük bitti'}</div><p class="muted">${m?`Öğrenme adımındaki bir kart ${m} dk sonra tekrar gelecek. Bu ekranı açık bırakabilirsin.`:'Bu destede bugün çalışılacak kart kalmadı. Yarın sabah 4\'ten sonra yeni kartlar gelir.'}</p><button class="main" data-go="overview">Desteye dön</button></div>`;
    if(m)clearTimeout(v.wt),v.wt=setTimeout(()=>{if(v.name==='study'){v.cur=null;study()}},Math.min(v.cur.wait-now+500,60000));
    return;
  }
  studyBody(top,w,now,C,v.cur.open);
}
function rate(r){
  const w=v.cur?.card;if(!w)return;
  const now=Date.now(),C=conf(),before=prog(w.id),was=v.cur.q;
  const n=answer(before,r,now,C,Math.random);
  if(before?.t==='review'||was==='review')n.rv=dayOf(now,C);
  n.lastR=r;
  undo={id:w.id,before,item:S.items['p:'+w.id]?{...S.items['p:'+w.id]}:null,qi:v.queue!=null?v.qi:null};
  if(v.queue!=null)v.qi++;
  put('prog','p:'+w.id,n);logDay(1);shown++;lastSpoken='';v.cur={done:true};study();
}
function doUndo(){
  if(!undo)return;
  logDay(-1);
  if(undo.before)put('prog','p:'+undo.id,undo.before);else del('p:'+undo.id);
  lastSpoken='';
  if(v.queue!=null&&undo.qi!=null){v.qi=undo.qi;const w=v.queue[v.qi];undo=null;shown=Math.max(0,shown-1);v.cur={card:w,q:'custom',open:true};study();return}
  const w=(v.cards||deckCards(v.deck)).find(c=>c.id===undo.id);undo=null;shown=Math.max(0,shown-1);
  v.cur={card:w,q:prog(w.id)?.t==='review'?'review':prog(w.id)?'learn':'new',open:true};study();
}

// --- Kartlara göz at (pürüzsüz, titremeyen arama)
function browseBodyHTML(){
  const cards=deckCards(v.deck),qq=(v.q||'').toLowerCase(),t=dayOf(Date.now(),conf()),f=v.filter;
  const rc=[0,0,0];for(const x of cards){const r=lastRating(prog(x.id));if(r!=null)rc[r]++}
  const base=f==null?cards:cards.filter(c=>lastRating(prog(c.id))===f);
  const filtered=qq?base.filter(c=>(c.de+' '+c.tr).toLowerCase().includes(qq)):base;
  const list=filtered.slice(0,200);
  const due=c=>{const p=prog(c.id);if(!p)return'yeni';if(p.t!=='review')return'öğreniliyor';return p.due<=t?'bugün':(p.due-t)+' g sonra'};
  const pills=[['all','Tümü'],['0',`Yeniden (${rc[0]})`],['1',`Kısmen (${rc[1]})`],['2',`Tamam (${rc[2]})`]].map(([k,lbl])=>`<button data-bfilter="${k}" class="${(f==null&&k==='all')||(f!=null&&String(f)===k)?'on':''}">${lbl}</button>`).join('');
  return`<div class="fpills">${pills}</div>
  ${f!=null&&base.length?`<button class="main big" data-studyf="${f}">${['Yeniden','Kısmen','Tamam'][f]} kartlarını çalış (${base.length})</button>`:''}
  <p class="muted" style="margin:6px 0 10px">${filtered.length} kart${filtered.length>200?' (ilk 200 gösteriliyor)':''}</p>
  ${list.length?`<table class="list"><tbody>${list.map(c=>`<tr><td><b>${wordHTML(c)}</b><br><span class="muted">${esc(c.tr)}</span></td><td class="muted">${due(c)}</td>${c.custom?`<td><button data-edit="${esc(c.base||c.id)}">Düzenle</button></td>`:''}</tr>`).join('')}</tbody></table>`:'<p class="muted">Bu grupta kart bulunamadı.</p>'}`;
}
function browse(){
  app.innerHTML=`<div class="bar"><button data-go="overview">‹ ${esc(deckName(v.deck))}</button></div>
  <input id="q" placeholder="Ara (Almanca ya da Türkçe)" value="${esc(v.q||'')}" autocapitalize="off">
  <div id="browse-body">${browseBodyHTML()}</div>`;
}
function updateBrowseBody(){const el=document.getElementById('browse-body');if(el)el.innerHTML=browseBodyHTML()}

// --- Toplu kart ekleme & CSV dışa aktarma
function bulk(){
  const id=v.deck;
  app.innerHTML=`<div class="bar"><button data-go="overview">‹ ${esc(deckName(id))}</button></div>
  <h2>Toplu kart ekle</h2>
  <div class="bulkbox">
    <p class="muted" style="margin:0">Her satıra bir kart yaz. Ayırıcı olarak <code>;</code> veya Tab kullanabilirsin:</p>
    <p class="muted" style="margin:0;font-size:13px"><code>der Tisch; masa; Der Tisch ist groß.; Masa büyük.</code><br><code>gehen; gitmek</code></p>
    <form id="bulkform">
      <textarea id="bulktext" rows="10" placeholder="der Apfel; elma&#10;die Katze; kedi&#10;das Haus; ev; Das Haus ist neu.; Ev yeni."></textarea>
      <button class="main big">Kartları ekle</button>
    </form>
  </div>`;
}
function parseBulkLine(line){
  const parts=(line.includes('\t')?line.split('\t'):line.split(';')).map(s=>s.trim());
  if(parts.length<2||!parts[0]||!parts[1])return null;
  let art='',front=parts[0];
  const m=front.match(/^(der|die|das)\s+(.+)$/i);
  if(m){art=m[1].toLowerCase();front=m[2].trim()}
  return{art,front,back:parts[1],ex:parts[2]||'',exTr:parts[3]||''};
}
function exportDeckCSV(id){
  const cards=live('card').filter(c=>c.deck===id);
  if(!cards.length){toast('Dışa aktarılacak kart yok.');return}
  const q=s=>`"${String(s??'').replace(/"/g,'""')}"`;
  const rows=['artikel,almanca,turkce,ornek,ornek_ceviri',...cards.map(c=>[c.art,c.front,c.back,c.ex,c.exTr].map(q).join(','))];
  const blob=new Blob(['\uFEFF'+rows.join('\n')],{type:'text/csv;charset=utf-8'});
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`${deckName(id).replace(/[^\p{L}\p{N}_-]+/gu,'_')}.csv`;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1500);
}
function exportBackupJSON(){
  const blob=new Blob([JSON.stringify(S,null,2)],{type:'application/json;charset=utf-8'});
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`kelime-kartlari-yedek-${new Date().toISOString().slice(0,10)}.json`;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1500);
}

function edit(){
  const c=live('card').find(x=>x.id===v.card)||{art:'',front:'',back:'',ex:'',exTr:''},isNew=!v.card;
  app.innerHTML=`<div class="bar"><button data-go="${isNew?'overview':'browse'}">‹ Geri</button></div><h2>${isNew?'Yeni kart':'Kartı düzenle'}</h2>
  <form id="cardform" class="optcard"><label>Artikel<select id="f-art">${['','der','die','das'].map(a=>`<option value="${a}" ${c.art===a?'selected':''}>${a||'yok (fiil, sıfat…)'}</option>`).join('')}</select></label>
  <label>Ön yüz (Almanca)<input id="f-front" required value="${esc(c.front)}" autocapitalize="off"></label>
  <label>Arka yüz (Türkçe)<input id="f-back" required value="${esc(c.back)}"></label>
  <label>Örnek cümle<input id="f-ex" value="${esc(c.ex)}"></label>
  <label>Cümlenin çevirisi<input id="f-extr" value="${esc(c.exTr)}"></label>
  <div class="row"><button class="main">Kaydet</button>${isNew?'':'<button type="button" id="delcard">Kartı sil</button>'}</div></form>`;
}
function opts(){
  const C=conf(),th=getTheme();
  app.innerHTML=`<div class="bar"><button data-go="${v.deck?'overview':'home'}">‹ Geri</button></div><h2>Ayarlar</h2>
  <div class="optcard">
    <h4 style="margin:0">Görünüm</h4>
    <div class="seg three">${[['system','◐ Sistem'],['light','☀ Açık'],['dark','☾ Koyu']].map(([k,n])=>`<button type="button" data-theme="${k}" class="${th===k?'on':''}">${n}</button>`).join('')}</div>
  </div>
  <form id="optsform">
  <div class="optcard">
    <h4 style="margin:0">Çalışma ve Hedef</h4>
    <label>Günlük hedef (kart, 0 = kapalı)<input id="o-goal" type="number" min="0" value="${C.dailyGoal??20}"></label>
    <label>Sesli okuma hızı<select id="o-tts"><option value="1" ${C.ttsRate!==0.75?'selected':''}>Normal (1.0×)</option><option value="0.75" ${C.ttsRate===0.75?'selected':''}>Yavaş (0.75×)</option></select></label>
    <label class="inline"><span>Kart açılınca otomatik seslendir</span><input id="o-auto" type="checkbox" ${C.autoSpeak?'checked':''}></label>
  </div>
  <div class="optcard">
    <h4 style="margin:0">Anki Zamanlayıcı</h4>
    <label>Öğrenme adımları (dakika, boşlukla)<input id="o-learn" value="${C.learn.join(' ')}"></label>
    <label>Yeniden öğrenme adımları (dakika)<input id="o-relearn" value="${C.relearn.join(' ')}"></label>
    <label>Mezuniyet aralığı (gün)<input id="o-grad" type="number" min="1" value="${C.gradIvl}"></label>
  </div>
  <div class="row"><button class="main">Kaydet</button><button type="button" id="reset">Varsayılanlara dön</button></div></form>
  <div class="optcard" style="margin-top:16px">
    <h4 style="margin:0">Yedekleme</h4>
    <p class="muted" style="margin:0;font-size:13px">Tüm ilerlemeni ve özel destelerini JSON dosyası olarak indirebilir veya geri yükleyebilirsin.</p>
    <div class="row"><button type="button" id="backup-exp">JSON indir</button><label class="pill-btn" style="cursor:pointer">JSON yükle<input type="file" id="backup-imp" accept="application/json,.json" hidden></label></div>
  </div>`;
}
function login(){
  v={name:'login',mode:v.mode||'in',step:v.step,deck:v.deck};
  if(!sb){home();return}
  if(user){app.innerHTML=`<div class="bar"><button data-go="home">‹ Desteler</button></div><h2>Hesap</h2><p class="sub">${esc(user.email)}</p>
    <p>${esc(syncErr?'Son eşitleme hatası: '+syncErr:S.lastSync?'Son eşitleme '+ago(S.lastSync):'Henüz eşitlenmedi')}</p>
    <div class="row"><button class="main" id="syncnow">Şimdi eşitle</button><button id="logout">Çıkış yap</button></div>
    <p class="note">Çıkış yapınca kartlar bu cihazda kalır.</p>`;return}
  const up=v.mode==='up',tabs=`<div class="seg"><button data-auth="in" class="${up?'':'on'}">Giriş yap</button><button data-auth="up" class="${up?'on':''}">Hesap oluştur</button></div>`;
  if(v.step==='sent'){app.innerHTML=`<div class="bar"><button data-go="home">‹ Desteler</button></div>
    <div class="authbox up done"><h2>Hesabın oluşturuldu</h2><p><b>${esc(S.email)}</b> adresine bir onay e-postası gönderdik.</p>
    <ol><li>E-postadaki <b>Confirm your mail</b> bağlantısına dokun (Safari'de açılması sorun değil).</li><li>Sonra buraya dön ve aynı e-posta ve şifreyle giriş yap.</li></ol>
    <p class="muted">E-posta birkaç dakikada gelmezse spam klasörüne bak.</p>
    <button class="main big" data-auth="in">Giriş yap</button></div>`;return}
  app.innerHTML=`<div class="bar"><button data-go="home">‹ Desteler</button></div>${tabs}
  <div class="authbox ${up?'up':'in'}">
  <h2>${up?'Yeni hesap oluştur':'Tekrar hoş geldin'}</h2>
  <p class="sub">${up?'Kartların ve ilerlemen bu hesapta saklanır; telefonda, iPad\'de ve bilgisayarda aynı olur.':'Hesabınla giriş yap, ilerlemen bütün cihazlarında aynı olsun.'}</p>
  <form id="authform" data-mode="${up?'up':'in'}"><label>E-posta<input id="email" type="email" autocomplete="email" autocapitalize="off" required value="${esc(S.email||'')}"></label>
  <label>${up?'Yeni şifre (en az 6 karakter)':'Şifre'}<input id="pw" type="password" autocomplete="${up?'new-password':'current-password'}" minlength="6" required></label>
  ${up?'<label>Yeni şifre (tekrar)<input id="pw2" type="password" autocomplete="new-password" minlength="6" required></label>':''}
  <button class="main big">${up?'Hesabımı oluştur':'Giriş yap'}</button></form>
  <p class="muted">${up?'Zaten hesabın var mı? <button class="link" data-auth="in">Giriş yap</button>':'Hesabın yok mu? <button class="link" data-auth="up">Hesap oluştur</button>'}</p></div>`;
}
const soonList=(items)=>items.map(([n,d])=>`<div class="deck off"><span class="name"><b>${n}</b><span class="muted">${d}</span></span><span class="soon">Yakında</span></div>`).join('');

// --- Konu anlatımı, alıştırmalar ve sınavlar
const GRAMMAR_BY_LEVEL={
  a1:[
    ["Präsens und Konjugation", "Şimdiki zaman ve fiil çekimi", "a1-01"],
    ["Unregelmäßige Verben im Präsens", "Şimdiki zamanda düzensiz fiiller", "a1-02"],
    ["Satzbau: Verb an Position 2 und Fragen", "Cümle yapısı: fiil 2. sırada ve soru cümleleri", "a1-03"],
    ["Bestimmter und unbestimmter Artikel", "Belirli ve belirsiz artikel", "a1-04"],
    ["Negation: nicht und kein", "Olumsuzluk: nicht ve kein", "a1-05"],
    ["Nominativ und Akkusativ", "Yalın hal ve -i hali", "a1-06"],
    ["Modalverben", "Modal fiiller", "a1-07"],
    ["Possessivartikel", "İyelik sözcükleri", "a1-08"],
    ["Imperativ", "Emir kipi", "a1-09"],
    ["Pluralbildung", "İsimlerin çoğulu", "a1-10"],
    ["Präpositionen der Zeit und des Ortes", "Zaman ve yer edatları", "a1-11"],
    ["Trennbare Verben", "Ayrılabilen fiiller", "trennbar"],
    ["Perfekt (Einführung)", "Geçmiş zamana giriş", "a1-13"]
  ],
  a2:[
    ["Dativ", "-e hali", "a2-01"],
    ["Verben mit Dativ", "-e hali alan fiiller", "a2-02"],
    ["Wechselpräpositionen", "İki yönlü edatlar", "a2-03"],
    ["Perfekt mit haben und sein", "haben ve sein ile geçmiş zaman", "a2-04"],
    ["Präteritum von sein, haben und Modalverben", "sein, haben ve modal fiillerin di'li geçmiş zamanı", "a2-05"],
    ["Reflexive Verben", "Dönüşlü fiiller", "a2-06"],
    ["Komparativ und Superlativ", "Karşılaştırma ve üstünlük", "a2-07"],
    ["Adjektivdeklination (Einführung)", "Sıfat çekimine giriş", "a2-08"],
    ["Verben mit Präpositionen", "Edatlı fiiller", "a2-09"],
    ["Konjunktiv II: Höflichkeitsformen", "Kibar rica kalıpları", "a2-10"],
    ["Konjunktionen", "Bağlaçlar", "konjunktionen"],
    ["Modalpartikeln: doch, mal, ja", "Konuşma sözcükleri", "a2-12"]
  ],
  b1:[
    ["Präteritum", "Di'li geçmiş zaman", "b1-01"],
    ["Plusquamperfekt", "Miş'li geçmiş zamanın hikâyesi", "b1-02"],
    ["Passiv Präsens und Präteritum", "Edilgen çatı", "b1-03"],
    ["Relativsätze", "İlgi cümleleri", "b1-04"],
    ["Infinitiv mit zu", "zu'lu mastar", "b1-05"],
    ["um … zu und damit", "Amaç bildiren yapılar", "b1-06"],
    ["Konjunktiv II: Wünsche und Bedingungen", "Dilek ve koşul kipi", "b1-07"],
    ["Adjektivdeklination", "Sıfat çekimi", "b1-08"],
    ["Genitiv und Präpositionen mit Genitiv", "-in hali ve onu alan edatlar", "b1-09"],
    ["Präpositionaladverbien: da- und wo-", "da- ve wo- sözcükleri", "b1-10"],
    ["n-Deklination", "n-çekimi", "b1-11"],
    ["Das Verb lassen", "lassen fiili", "b1-12"],
    ["Futur I", "Gelecek zaman", "b1-13"]
  ],
  b2:[
    ["Passiv mit Modalverben", "Modal fiilli edilgen çatı", "b2-01"],
    ["Zustandspassiv", "Durum edilgeni", "b2-02"],
    ["Passiversatzformen", "Edilgen yerine geçen yapılar", "b2-03"],
    ["Konjunktiv I und indirekte Rede", "Dolaylı anlatım", "b2-04"],
    ["Partizipialattribute", "Sıfat-fiil öbekleri", "b2-05"],
    ["Nominalisierung", "Adlaştırma", "b2-06"],
    ["Funktionsverbgefüge", "Kalıplaşmış fiil-isim öbekleri", "b2-07"],
    ["Subjektive Modalverben", "Tahmin bildiren modal fiiller", "b2-08"],
    ["Futur II", "Gelecekte bitmiş zaman", "b2-09"],
    ["Relativsätze mit Präpositionen", "Edatlı ilgi cümleleri", "b2-10"],
    ["Zweiteilige Konnektoren", "İki parçalı bağlaçlar", "b2-11"]
  ],
  c:[
    ["Nominalstil und Verbalstil", "Ad öbekli ve fiil öbekli üslup", "c-01"],
    ["Erweiterte Partizipialattribute", "Genişletilmiş sıfat-fiil öbekleri", "c-02"],
    ["Textkohärenz und Konnektoren", "Metin bütünlüğü ve bağlayıcılar", "c-03"],
    ["Register und Stil", "Dil düzeyi ve üslup", "c-04"],
    ["Redewendungen und Idiome", "Deyimler ve kalıp ifadeler", "c-05"]
  ]
};
const folder=(title,sub,body,open=false,lv='')=>`<details class="folder ${lv&&'lv-'+lv}"${open?' open':''}><summary><span>${esc(title)} <span class="muted">${esc(sub)}</span></span></summary><div class="folder-body">${body}</div></details>`;
const grammarFolders=card=>Object.entries(GRAMMAR_BY_LEVEL).map(([l,items],i)=>folder(l==='c'?'C1–C2':LNAME[l],items.length+' konu',items.map(([de,tr,id])=>(id&&card(id,de,tr))||soonList([[de,tr]])).join(''),i===0,l)).join('');
const LES={};
async function getLesson(id){if(!LES[id]){const r=await fetch('lessons/'+id+'.json');if(!r.ok)throw new Error('HTTP '+r.status);LES[id]=await r.json()}return LES[id]}
const fmt=s=>esc(s).replace(/\*\*(.+?)\*\*/g,'<b>$1</b>');
const best=id=>conf().drills?.[id];
function lessons(){v={name:'lessons'};app.innerHTML=`${topbar('Konu anlatımı')}${nav('lessons')}
  ${grammarFolders((id,de,tr)=>`<button class="deck" data-lesson="${id}"><span class="name"><b>${de}</b><span class="muted">${tr}</span></span><span class="muted">Oku ›</span></button>`)}`}
function drills(){v={name:'drills'};app.innerHTML=`${topbar('Alıştırmalar')}${nav('drills')}
  ${practice()}<h3>Oyunlar ve konu alıştırmaları</h3>
  <div class="decklist">${[['artgame','Artikel oyunu','der, die, das (A1 / A2 / B1)','ART'],['verbs','Fiil çekimleri','Düzensiz fiiller: Präsens, Präteritum, Perfekt','FİİL']].map(([k,t,d,bd])=>`<button class="deck" data-go="${k}"><span class="cbadge mix">${bd}</span><span class="name"><b>${t}</b><span class="muted">${d}</span></span><span class="muted">Başla ›</span></button>`).join('')}</div>
  ${grammarFolders((id,de,tr)=>{const b=best(id);return`<button class="deck" data-quiz="${id}"><span class="name"><b>${de}</b><span class="muted">${tr} · 10 soru${b?` · en iyi: ${b.best}/10`:''}</span></span><span class="muted">Başla ›</span></button>`})}`}

const M='Mündlicher Ausdruck',LV='Leseverstehen',SB='Sprachbausteine',HV='Hörverstehen',SA='Schriftlicher Ausdruck';
const row=(t,d,k='')=>[k,t,d];
const TELC={
A1:[['Hören','ca. 20 Min.',[row('Teil 1','6 kısa konuşma, a/b/c'),row('Teil 2','4 anons, richtig/falsch'),row('Teil 3','5 telefon mesajı ve konuşma, a/b/c')]],
  ['Lesen','25 Min.',[row('Teil 1','Kısa mesaj ve mektuplar, richtig/falsch'),row('Teil 2','İlan ve web sayfaları, a/b'),row('Teil 3','Tabela ve duyurular, richtig/falsch')]],
  ['Schreiben','20 Min.',[row('Teil 1','Formda 5 boşluk doldurma'),row('Teil 2','Kısa mektup, 3 madde, yaklaşık 30 kelime')]],
  ['Sprechen','ca. 15 Min.',[row('Teil 1','Kendini tanıtma'),row('Teil 2','Günlük konularda soru-cevap'),row('Teil 3','Rica etme ve karşılık verme')]]],
A2:[['Hören','ca. 20 Min.',[row('Teil 1','Telefon mesajlarından not tamamlama'),row('Teil 2','Radyo metinleri, a/b/c'),row('Teil 3','Konuşmadan eşleştirme')]],
  ['Lesen','Schreiben ile 50 Min.',[row('Teil 1','5 durum, a/b/c'),row('Teil 2','Kısa yazı, richtig/falsch'),row('Teil 3','Durum ve ilan eşleştirme')]],
  ['Schreiben','Lesen ile 50 Min.',[row('Teil 1','Formda 5 boşluk doldurma'),row('Teil 2','Kısa cevap mektubu, yaklaşık 40 kelime')]],
  ['Sprechen','ca. 15 Min.',[row('Teil 1','Kendini tanıtma'),row('Teil 2','Günlük konuşma'),row('Teil 3','Ortak randevu ayarlama')]]],
B1:[[LV,'90 Min. (Sprachbausteine ile)',[row('Teil 1','Globalverstehen, 5 eşleştirme','lv1'),row('Teil 2','Detailverstehen, 5 çoktan seçmeli','lv2'),row('Teil 3','Selektives Verstehen, 10 eşleştirme','lv3')]],
  [SB,'90 Min. (Leseverstehen ile)',[row('Teil 1','Grammatik, 10 çoktan seçmeli','sb1'),row('Teil 2','Lexik, 10 eşleştirme','sb2')]],
  [HV,'ca. 30 Min.',[row('Teil 1','Globalverstehen, 5 richtig/falsch','hv1'),row('Teil 2','Detailverstehen, 10 richtig/falsch','hv2'),row('Teil 3','Selektives Verstehen, 5 richtig/falsch','hv3')]],
  [SA,'30 Min.',[row('E-Mail','4 maddeli yazma görevi','sa')]],
  [M,'ca. 15 Min. + 20 Min. hazırlık',[row('Teil 1','Einander kennenlernen','ma1'),row('Teil 2','Über ein Thema sprechen','ma2'),row('Teil 3','Gemeinsam etwas planen','ma3')]]],
B2:[[LV,'90 Min. (Sprachbausteine ile)',[row('Teil 1','Globalverstehen, 5 eşleştirme'),row('Teil 2','Detailverstehen, 5 çoktan seçmeli'),row('Teil 3','Selektives Verstehen, 10 eşleştirme')]],
  [SB,'90 Min. (Leseverstehen ile)',[row('Teil 1','Grammatik, 10 çoktan seçmeli'),row('Teil 2','Lexik, 10 eşleştirme')]],
  [HV,'ca. 20 Min.',[row('Teil 1','Globalverstehen, 5 richtig/falsch'),row('Teil 2','Detailverstehen, 10 richtig/falsch'),row('Teil 3','Selektives Verstehen, 5 richtig/falsch')]],
  [SA,'30 Min.',[row('E-Mail','Yarı resmî e-posta')]],
  [M,'ca. 15 Min.',[row('Teil 1','Über Erfahrungen sprechen'),row('Teil 2','Diskussion'),row('Teil 3','Gemeinsam etwas planen')]]],
C1:[[LV,'90 Min. (Sprachbausteine ile)',[row('Teil 1','Textrekonstruktion, 6 eşleştirme'),row('Teil 2','Selektives Verstehen, 6 eşleştirme'),row('Teil 3','Detailverstehen, 11 richtig/falsch/metinde yok + 1 başlık')]],
  [SB,'90 Min. (Leseverstehen ile)',[row('Teil 1','Grammatik und Lexik, 22 çoktan seçmeli')]],
  [HV,'ca. 40 Min.',[row('Teil 1','Globalverstehen, 8 eşleştirme'),row('Teil 2','Detailverstehen, 10 çoktan seçmeli'),row('Teil 3','Informationstransfer, 10 boşluk')]],
  [SA,'70 Min.',[row('Aufsatz','Erörterung / Stellungnahme, yaklaşık 350 kelime')]],
  [M,'ca. 16 Min. + 20 Min. hazırlık',[row('Teil 1','Präsentation, Zusammenfassung, Anschlussfragen'),row('Teil 2','Diskussion')]]],
C2:[[LV,'80 Min.',[row('Teil 1','Textlogik, 5 görev'),row('Teil 2','Detailverstehen, 10 çoktan seçmeli'),row('Teil 3','Implizites Verstehen, 10 eşleştirme')]],
  ['Hörverstehen und Schreiben','60 Min.',[row('Zusammenfassung','Dinlediğini özetleyip yazma')]],
  [SA,'90 Min.',[row('Aufsatz','Erörterung, Stellungnahme vb.')]],
  [M,'ca. 15 Min. + 20 Min. hazırlık',[row('Teil 1','Vortrag'),row('Teil 2','Vertiefendes Gespräch')]]]};
const PRACTICE=[LV,'Lesen',SB];
for(const [lv,list] of Object.entries(TELC))for(const [name,,rows] of list)rows.forEach((r,i)=>{
  const part=r[0]||(PRACTICE.includes(name)?(name===SB?'sb':'lv')+(i+1):'');r[0]=part&&`${lv.toLowerCase()}:${part}`});
const telcRow=([k,t,d])=>k
  ?`<button class="deck" data-exam="${k}"><span class="name"><b>${t}</b><span class="muted">${d}</span></span><span class="soon">Çöz</span></button>`
  :`<div class="deck off"><span class="name"><b>${t}</b><span class="muted">${d}</span></span><span class="soon">Yakında</span></div>`;
const telc=(k)=>folder('telc Deutsch','A1 – C2',Object.entries(TELC).map(([lv,list])=>folder(lv,'Örnek sınav 1',
  list.map(([t,time,rows])=>folder(t,time,rows.map(telcRow).join(''),k&&rows.some(r=>r[0]===k))).join(''),k?.startsWith(lv.toLowerCase()+':'),lv.toLowerCase())).join(''),!!k);
const practiceLevel=()=>{try{return TELC[localStorage.getItem('exlv')]?localStorage.getItem('exlv'):'B1'}catch{return 'B1'}};
function practice(){const cur=practiceLevel();return `<h3>Sınav pratiği (telc formatı)</h3><div class="lvf">${Object.keys(TELC).map(l=>`<button data-lvf="${l}"${l===cur?' class="on"':''}>${l}</button>`).join('')}</div>`
  +`<div class="decklist">`+TELC[cur].filter(([n])=>PRACTICE.includes(n)).map(([n,,rows])=>`<h4>${n}</h4>${rows.map(telcRow).join('')}`).join('')+`</div>`
  +(TELC[cur].some(([n])=>n===SB)?'':`<p class="muted">${cur} sınavında Sprachbausteine bölümü yok.</p>`)}
const EXD={};
async function exam(){
  const X=v.ex,[lv,part]=X.k.split(':');
  const back=`<div class="bar exbar"><button data-go="${X.from||'exams'}">‹ ${X.from==='drills'?'Alıştırmalar':'Sınavlar'}</button></div>`;
  try{if(!EXD[lv]){const r=await fetch(`exams/telc-${lv}-1.json`);if(!r.ok)throw new Error('HTTP '+r.status);EXD[lv]=await r.json()}
    if(!EXD[lv][part])throw new Error('bölüm yok')}
  catch(e){app.innerHTML=`${back}<p>Sınav yüklenemedi: ${esc(e.message)}</p>`;return}
  if(v.name!=='exam'||v.ex!==X)return;
  const p=EXD[lv][part],pre=s=>`<div class="extext">${esc(s)}</div>`;
  const head=`${lv.toUpperCase()} · ${lv[0]==='a'?'Lesen':lv==='c2'?'80 Minuten Leseverstehen':'90 Minuten Leseverstehen und Sprachbausteine'}`;
  const body=p.group?Exam.paper(p,head):`<h2>${esc(p.title)}</h2><p class="sub">${esc(p.info)}</p>
  ${p.text?pre(p.text):''}
  ${(p.audio||[]).map((a,i)=>`<div class="exaudio"><button data-say="${esc(a)}">▶ Dinle ${p.audio.length>1?i+1:''}</button><details><summary class="muted">Metni göster</summary><p>${esc(a)}</p></details></div>`).join('')}
  ${(p.questions||[]).map((q,i)=>`<div class="exq"><p><b>${i+1}.</b> ${esc(q.q)}</p><div class="opts">${q.opts.map((o,j)=>`<label><input type="radio" name="q${i}" value="${j}"> ${esc(o)}</label>`).join('')}</div><div class="why" hidden></div></div>`).join('')}
  ${p.questions?'<p id="exscore"></p><button class="main" id="excheck">Kontrol et</button>':''}
  ${p.write?`<textarea rows="12" lang="de" placeholder="E-postanı buraya yaz…"></textarea><h3>Kendini kontrol et</h3>${p.check.map(c=>`<label class="chk"><input type="checkbox"> ${esc(c)}</label>`).join('')}`:''}
  ${p.model?`<details class="folder"><summary><span>${p.write?'Örnek cevap':'Kalıp cümleler'}</span></summary><div class="folder-body">${pre(p.model)}</div></details>`:''}`;
  app.innerHTML=`${back}<div class="paper">${body}</div>${p.questions||p.write?'<p><button id="exreset">Cevapları sıfırla</button></p>':''}`;
  sheetOn(X.k);restoreExam();
}
function examCheck(){const [lv,part]=v.ex.k.split(':');Exam.check(app,EXD[lv][part])}
function exams(){const k=v.ex?.k;v={name:'exams'};app.innerHTML=`${topbar('Sınavlar')}${nav('exams')}${telc(k)}`}

const rich=s=>fmt(s).replace(/\[\[(s|v|o|x|e|der|die|das)\|(.+?)\]\]/g,'<span class="k-$1">$2</span>');
const plain=s=>String(s).replace(/\*\*|\[\[\w+\||\]\]/g,'');
const sayBtn=de=>`<button class="say sm" data-say="${esc(plain(de))}" aria-label="Dinle">▶</button>`;
const exRow=([de,tr])=>`<li>${sayBtn(de)}<span><b class="de">${rich(de)}</b><span class="muted">${rich(tr)}</span></span></li>`;
const BLOCK={
  key:b=>`<div class="box key"><div class="box-h">⚡ Kısaca</div><ul>${b.items.map(x=>`<li>${rich(x)}</li>`).join('')}</ul></div>`,
  h:(b,i)=>`<h3 id="s${i}" class="lh">${rich(b.text)}</h3>`,
  p:b=>`<p>${rich(b.text)}</p>`,
  table:b=>`<div class="scroll"><table class="gt">${b.caption?`<caption>${rich(b.caption)}</caption>`:''}<thead><tr>${b.head.map(c=>`<th>${rich(c)}</th>`).join('')}</tr></thead><tbody>${b.rows.map(r=>`<tr>${r.map(c=>`<td>${rich(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`,
  formula:b=>`<div class="formula">${b.label?`<div class="muted">${rich(b.label)}</div>`:''}<div class="parts">${b.parts.map(([t,r])=>`<span class="part p-${esc(r)}">${rich(t)}</span>`).join('')}</div>${b.ex?`<ul class="exl">${exRow(b.ex)}</ul>`:''}</div>`,
  ex:b=>`<ul class="exl">${b.items.map(exRow).join('')}</ul>`,
  compare:b=>`<div class="cmp"><div class="bad">❌ <s>${rich(b.bad)}</s></div><div class="good">✅ <b>${rich(b.good)}</b></div>${b.why?`<div class="why-c">${rich(b.why)}</div>`:''}</div>`,
  tip:b=>`<div class="box tipb"><div class="box-h">💡 İpucu</div>${rich(b.text)}</div>`,
  warn:b=>`<div class="box warnb"><div class="box-h">⚠️ Dikkat</div>${rich(b.text)}</div>`,
  img:b=>b.src?`<img class="limg" src="${esc(b.src)}" alt="${esc(b.desc)}" loading="lazy">`:`<div class="imgslot"><b>🖼️ GÖRSEL BURAYA</b><span>${esc(b.desc)}</span></div>`
};
async function lesson(){
  const id=v.lesson;let L;
  try{L=await getLesson(id)}catch(e){app.innerHTML=`<div class="bar"><button data-go="lessons">‹ Konular</button></div><p>Konu yüklenemedi: ${esc(e.message)}</p>`;return}
  if(v.name!=='lesson'||v.lesson!==id)return;
  const quizable=!!L.exercises?.length;
  const list=!L.items?'':id==='trennbar'
    ?`<h3 class="lh" id="liste">En sık kullanılan ayrılabilen fiiller</h3><table class="list"><tbody>${L.items.map(i=>`<tr><td><b><span class="k-e">${esc(i.prefix)}</span>${esc(i.de.slice(i.prefix.length))}</b><br><span class="muted">${esc(i.tr)}</span></td><td>${esc(i.praes)}<br><span class="muted">${esc(i.exTr)} · ${esc(i.perf)}</span></td></tr>`).join('')}</tbody></table>`
    :`<h3 class="lh" id="liste">En sık kullanılan bağlaçlar</h3><table class="list"><tbody>${L.items.map(i=>`<tr><td><b>${esc(i.de)}</b><br><span class="muted">${esc(i.tr)}</span></td><td><span class="tag">${esc(i.type)}</span><br>${esc(i.ex)}<br><span class="muted">${esc(i.exTr)}</span></td></tr>`).join('')}</tbody></table>`;
  app.innerHTML=`<article class="lesson lv-${esc(L.level.slice(0,2).toLowerCase())}"><div class="bar"><button data-go="lessons">‹ Konular</button>${quizable?`<button class="main" data-quiz="${id}">Alıştırma</button>`:''}</div>
  <header><span class="lvl">${esc(L.level)}</span><h2>${esc(L.title)}</h2><p>${rich(L.summary)}</p></header>
  <nav class="toc">${(L.blocks||[]).map((b,i)=>b.t==='h'?`<a href="#s${i}">${esc(plain(b.text))}</a>`:'').join('')}${list?'<a href="#liste">Liste</a>':''}</nav>
  ${(L.blocks||[]).map((b,i)=>BLOCK[b.t]?.(b,i)||'').join('')}${list}
  ${quizable?`<button class="main big" data-quiz="${id}" style="margin-top:16px">Alıştırmaya başla (10 soru)</button>`:''}</article>`;
  sheetOn('les:'+id);
}
async function quiz(){
  const Q=v.qz;let L;
  try{L=await getLesson(Q.id)}catch(e){app.innerHTML=`<div class="bar"><button data-go="drills">‹ Alıştırmalar</button></div><p>Sorular yüklenemedi: ${esc(e.message)}</p>`;return}
  const key='ans:qz:'+Q.id;shownKeys=[key];
  if(!Q.qs&&!Q.only&&!Q.fresh){const a=dget(key);if(a?.qs.every(i=>L.exercises[i]))Object.assign(Q,a)}
  if(!Q.qs){const pool=Q.only||L.exercises.map((_,i)=>i);Q.qs=shuffle(pool,Date.now()%2147483646+1).slice(0,10);Q.i=0;Q.score=0;Q.wrong=[]}
  const keep=()=>{const{qs,i,score,wrong,picked,order,saved,only}=Q;dput(key,{qs,i,score,wrong,picked,order,saved,only})};
  const back=`<div class="bar"><button data-go="${Q.from||'drills'}">‹ ${Q.from==='lesson'?'Konu':'Alıştırmalar'}</button><span class="muted">${Math.min(Q.i+1,Q.qs.length)} / ${Q.qs.length}</span></div>`;
  if(Q.i>=Q.qs.length){
    const d={...(conf().drills||{})},prev=d[Q.id]?.best||0;
    if(!Q.saved&&!Q.only){d[Q.id]={best:Math.max(prev,Q.score),last:Q.score};put('cfg','cfg',{...(S.items.cfg?.data||{}),drills:d});Q.saved=1}
    app.innerHTML=back+`<div class="card"><div class="word">${Q.score} / ${Q.qs.length}</div><p>${Q.score===Q.qs.length?'Hepsi doğru, harika!':Q.score>=7?'Çok iyi. Yanlışlarına bir kez daha bak.':'Konu anlatımına göz atıp tekrar dene.'}</p>
      <div class="row">${Q.wrong.length?'<button class="main" id="qwrong">Yanlışları tekrar et</button>':''}<button id="qagain">Yeni 10 soru</button><button data-lesson="${Q.id}">Konu anlatımı</button></div></div>`;
    keep();sheetOn(`qz:${Q.id}:sonuc`);return;
  }
  const e=L.exercises[Q.qs[Q.i]],order=Q.order||(Q.order=shuffle([0,1,2,3],Q.qs[Q.i]+Q.i*7+1)),picked=Q.picked;
  app.innerHTML=back+`<div class="qcard"><p class="q">${fmt(e.q).replace(/___/g,'<span class="blank">___</span>')}</p>
  <div class="opts">${order.map(k=>`<button data-opt="${k}" class="${picked==null?'':k===e.a?'ok':k===picked?'bad':'dim'}" ${picked==null?'':'disabled'}>${fmt(e.opts[k])}</button>`).join('')}</div>
  ${picked!=null?`<div class="why ${picked===e.a?'ok':'bad'}"><b>${picked===e.a?'Doğru!':'Yanlış.'}</b> ${e.tr?`<span class="muted">${fmt(e.tr)}</span><br>`:''}${fmt(e.why)}</div><button class="main big" id="qnext">Devam</button>`:''}</div>`;
  keep();sheetOn(`qz:${Q.id}:${Q.qs[Q.i]}`);
}
function pick(k){
  const Q=v.qz,e=LES[Q.id].exercises[Q.qs[Q.i]];if(Q.picked!=null)return;
  Q.picked=k;if(k===e.a)Q.score++;else Q.wrong.push(Q.qs[Q.i]);quiz();
}

// --- Yazarak cevap (fiil çekimleri için korunuyor)
const typeInput=ph=>`<input id="ans" placeholder="${ph}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">
  <div class="row chars">${['ä','ö','ü','ß'].map(c=>`<button type="button" data-ch="${c}">${c}</button>`).join('')}</div>`;
function check(a,want){
  const n=s=>s.trim().replace(/\s+/g,' ').replace(/[.!?,]+$/,''),x=n(a),y=n(want),lx=x.toLowerCase(),ly=y.toLowerCase();
  const art=/^(der|die|das) /,bare=ly.replace(art,'');
  if(lx===ly)return{ok:true,a,want,msg:x===y?'Doğru!':'Doğru. Büyük/küçük harfe dikkat.'};
  return{ok:false,a,want,msg:art.test(ly)&&lx.replace(art,'')===bare?'Kelime doğru, artikel yanlış ya da eksik.':'Yanlış.'};
}
const resHTML=r=>`<div class="why ${r.ok?'ok':'bad'}"><b>${esc(r.msg)}</b>${r.ok?'':`<br><span class="muted">Sen: ${esc(r.a)}</span><br>Doğrusu: ${esc(r.want)}`}</div>`;

// --- Günlük kayıt ve istatistik
function logDay(k){
  if(!S.dev){S.dev=rid();save()}
  const d=dayOf(Date.now(),conf()),id='log:'+d+':'+S.dev;
  put('cfg',id,{d,n:Math.max(0,(S.items[id]?.data.n||0)+k)});
}
function activity(){
  const days={};
  for(const i of Object.values(S.items)){
    if(i.del)continue;
    if(i.id.startsWith('log:')){if(i.data.n)days[i.data.d]=(days[i.data.d]||0)+i.data.n}
    else if(i.kind==='prog')for(const d of [i.data.first,i.data.last&&dayOf(i.data.last,conf())])if(d!=null&&!(d in days))days[d]=0;
  }
  return days;
}
function streak(days=activity()){
  let d=dayOf(Date.now(),conf()),n=0;if(!(d in days))d--;
  while(d in days){n++;d--}
  return n;
}
function stats(){
  v={name:'stats'};
  const days=activity(),today=dayOf(Date.now(),conf());
  const ids=new Set([...Object.values(WORDS).flat(),...live('card')].map(w=>w.id));
  const long=new Set();let tom=0,late=0;
  for(const i of Object.values(S.items)){
    if(i.del||i.kind!=='prog')continue;const id=i.id.slice(2).replace(/:r$/,''),p=i.data;if(!ids.has(id))continue;
    if((p.ivl||0)>=21)long.add(id);
    if(p.t==='review'){if(p.due===today+1)tom++;else if(p.due<=today)late++}
  }
  const start=today-((today+3)%7)-16*7,date=d=>new Date(d*864e5).toLocaleDateString('tr-TR',{timeZone:'UTC',day:'numeric',month:'long'});
  let cells='';for(let d=start;d<=today;d++){const n=days[d],l=!(d in days)?0:n>=50?4:n>=20?3:n>=5?2:1;cells+=`<i class="h${l}" title="${date(d)}: ${n||(l?'çalışıldı':0)}"></i>`}
  app.innerHTML=`<div class="bar"><button data-go="home">‹ Desteler</button><button data-go="opts">Ayarlar</button></div><h2>İstatistik</h2>
  ${conf().dailyGoal>0?`<div class="hero">${goalBarHTML()}</div>`:''}
  <div class="ov two"><div><b class="l">${streak(days)}</b><span>gün aralıksız</span></div><div><b class="r">${long.size}</b><span>kalıcı kelime (21+ gün)</span></div>
  <div><b class="n">${days[today]||0}</b><span>bugün cevaplanan</span></div><div><b class="n">${tom}</b><span>yarın gelecek tekrar</span></div></div>
  ${late?`<p class="muted">Bugün hâlâ bekleyen tekrar: ${late}</p>`:''}
  <h3>Son 17 hafta</h3><div class="heatcard"><div class="heat">${cells}</div></div>`;
}

// --- Artikel oyunu (A1 / A2 / B1 / Tümü / Çalıştıklarım)
const artLv=()=>{try{return localStorage.getItem('artlv')||'a1'}catch{return 'a1'}};
function artPool(lv){
  const isN=w=>w.pos==='isim'&&['der','die','das'].includes(w.art);
  if(lv==='all')return Object.values(WORDS).flat().filter(isN);
  if(lv==='seen')return Object.values(WORDS).flat().filter(w=>isN(w)&&(prog(w.id)||prog(w.id+':r')));
  return (WORDS[lv]||[]).filter(isN);
}
function artgame(fresh=false){
  const lv=artLv(),pool=artPool(lv);
  const a=!fresh&&dget('ans:art:'+lv),byId=ids=>ids.map(id=>pool.find(w=>w.id===id)).filter(Boolean);
  v=a&&a.i<a.qs.length&&byId(a.qs).length===a.qs.length?{name:'artgame',lv,qs:byId(a.qs),i:a.i,score:a.score,pick:a.pick,wrong:byId(a.wrong)}
    :{name:'artgame',lv,qs:mixUp(pool).slice(0,20),i:0,score:0,pick:null,wrong:[]};
  artDraw();
}
function artDraw(){
  const lv=v.lv||'a1',pills=`<div class="fpills">${[['a1','A1'],['a2','A2'],['b1','B1'],['b2','B2'],['c1','C1'],['c2','C2'],['all','Tümü'],['seen','Çalıştıklarım']].map(([k,n])=>`<button data-artlv="${k}" class="${lv===k?'on':''}">${n}</button>`).join('')}</div>`;
  const w=v.qs[v.i],back='<button data-go="drills">‹ Alıştırmalar</button>';
  if(!v.qs.length){app.innerHTML=`<div class="bar">${back}</div>${pills}<div class="card"><div class="word" style="font-size:28px">Henüz kelime yok</div><p class="muted">Bu havuzda çalışılabilir isimli kelime bulunamadı. Başka bir seviye seç.</p></div>`;return}
  dput('ans:art:'+lv,{qs:v.qs.map(x=>x.id),i:v.i,score:v.score,pick:v.pick,wrong:v.wrong.map(x=>x.id)});shownKeys=['ans:art:'+lv];
  if(!w){
    const key='art_'+lv,prev=conf()[key]||0,best=Math.max(prev,v.score);
    if(best>prev)put('cfg','cfg',{...(S.items.cfg?.data||{}),[key]:best});
    app.innerHTML=`<div class="bar">${back}</div>${pills}<div class="card"><div class="word">${v.score} / ${v.qs.length}</div><p class="muted">En iyi: ${best}</p>${v.wrong.map(x=>`<div>${wordHTML(x)}</div>`).join('')}<button class="main" data-artagain="1">Tekrar oyna</button></div>`;sheetOn('art:sonuc');return;
  }
  const done=v.pick!=null,ok=v.pick===w.art;
  app.innerHTML=`<div class="bar">${back}<span class="muted">${v.i+1} / ${v.qs.length} · ${v.score} doğru</span></div>${pills}
  <div class="card"><div class="word">${done?wordHTML(w):esc(w.de)}</div><div class="muted pos">${esc(w.tr)}</div>${done?`<b class="${ok?'das':'die'}">${ok?'Doğru!':'Yanlış.'}</b>`:''}</div>
  <div class="rate">${['der','die','das'].map(a=>`<button data-art="${a}" class="${a}" ${done?'disabled':''}>${a}</button>`).join('')}</div>
  ${done&&!ok?'<button class="main big" id="artnext" style="margin-top:10px">Devam</button>':''}`;
  sheetOn('art:'+w.id);
}
function artPick(a){
  if(v.pick!=null)return;const w=v.qs[v.i];v.pick=a;
  if(a===w.art){v.score++;const me=v,i=v.i;setTimeout(()=>{if(v===me&&v.i===i)artStep()},600)}else v.wrong.push(w);
  artDraw();
}
function artStep(){v.i++;v.pick=null;artDraw()}

// --- Fiil çekimleri
const PRON=['ich','du','er/sie/es','wir','ihr','sie/Sie'];
const AUX={haben:['habe','hast','hat','haben','habt','haben'],sein:['bin','bist','ist','sind','seid','sind']};
function forms([inf,tr,praes,prat,aux,part]){
  const [stem,...pre]=prat.split(' ');
  const end=stem.endsWith('e')?['','st','','n','t','n']:/[td]$/.test(stem)?['','est','','en','et','en']:/[sßz]$/.test(stem)?['','est','','en','t','en']:['','st','','en','t','en'];
  return{inf,tr,praes:praes.split(','),prat:end.map(e=>[stem+e,...pre].join(' ')),perf:AUX[aux].map(a=>a+' '+part)};
}
const TENSE=[['praes','Präsens'],['prat','Präteritum'],['perf','Perfekt']];
let VERBS=null;
async function loadVerbs(){if(!VERBS){const r=await fetch('lessons/verbs.json');if(!r.ok)throw new Error('HTTP '+r.status);VERBS=(await r.json()).map(forms)}return VERBS}
async function verbs(){
  try{await loadVerbs()}catch(e){app.innerHTML=`<div class="bar"><button data-go="drills">‹ Alıştırmalar</button></div><p>Fiiller yüklenemedi: ${esc(e.message)}</p>`;return}
  if(v.name!=='verbs')return;
  app.innerHTML=`<div class="bar"><button data-go="drills">‹ Alıştırmalar</button><button class="main" id="vqstart">Alıştırma (10 soru)</button></div><h2>Düzensiz fiiller</h2>
  ${VERBS.map(f=>folder(f.inf,f.tr,`<div class="scroll"><table class="gt"><tr><th></th>${TENSE.map(t=>`<th>${t[1]}</th>`).join('')}</tr>${PRON.map((p,i)=>`<tr><th>${p}</th>${TENSE.map(([k])=>`<td>${esc(f[k][i])}</td>`).join('')}</tr>`).join('')}</table></div>`)).join('')}`;
  sheetOn('verbs');
}
async function verbq(){
  try{await loadVerbs()}catch(e){toast('Fiiller yüklenemedi: '+e.message);return}
  if(!v.qs){const a=dget('ans:vq');if(a&&a.i<a.qs.length)Object.assign(v,a)}
  if(!v.qs){const r=n=>Math.floor(Math.random()*n);v.qs=mixUp(VERBS).slice(0,10).map(f=>{const [k,t]=TENSE[r(3)],i=r(6);return{f,t,i,ans:f[k][i]}});v.i=0;v.score=0}
  const back='<button data-go="verbs">‹ Fiiller</button>',q=v.qs[v.i];
  dput('ans:vq',{qs:v.qs,i:v.i,score:v.score,res:v.res||null});shownKeys=['ans:vq'];
  if(!q){app.innerHTML=`<div class="bar">${back}</div><div class="card"><div class="word">${v.score} / ${v.qs.length}</div><button class="main" id="vqstart">Yeni 10 soru</button></div>`;sheetOn('vq:sonuc');return}
  app.innerHTML=`<div class="bar">${back}<span class="muted">${v.i+1} / ${v.qs.length}</span></div>
  <div class="card"><div class="word">${esc(q.f.inf)}</div><div class="muted">${esc(q.f.tr)}</div><p><b>${q.t}</b> · ${PRON[q.i]} …</p>
  ${v.res?resHTML(v.res)+'<button class="main" id="vqnext">Devam</button>':`<form id="typeform" class="type">${typeInput(q.t==='Perfekt'?'Yardımcı fiil + Partizip II':'Çekimli hali')}<button class="main">Kontrol et</button></form>`}</div>`;
  sheetOn(`vq:${q.f.inf}:${q.t}:${q.i}`);
  document.getElementById('ans')?.focus();
}

// --- Almanca sesli okuma (voiceschanged önbellekli + hız seçimi)
let deVoice=null;
function pickDeVoice(){
  try{
    const vs=speechSynthesis.getVoices();
    deVoice=vs.find(x=>/^de[-_]DE/i.test(x.lang))||vs.find(x=>x.lang?.toLowerCase().startsWith('de'))||null;
  }catch(e){}
}
if(typeof speechSynthesis!=='undefined'){
  pickDeVoice();
  speechSynthesis.addEventListener?.('voiceschanged',pickDeVoice);
}
function say(t,rateOverride=null){
  try{
    if(!deVoice)pickDeVoice();
    const u=new SpeechSynthesisUtterance(t);
    u.lang='de-DE';
    u.rate=rateOverride??(conf().ttsRate||1);
    if(deVoice)u.voice=deVoice;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  }catch(e){toast('Bu cihazda sesli okuma yok.')}
}

// --- Etkileşimler
app.addEventListener('click',async e=>{
  const b=e.target.closest('button');if(!b)return;const ds=b.dataset;
  if(b.id==='themetoggle'){cycleTheme();return}
  if(ds.theme){applyTheme(ds.theme);opts();return}
  if(ds.say!=null){say(ds.say);return}
  if(ds.saySlow!=null){say(ds.saySlow,0.75);return}
  if(ds.lvf){try{localStorage.setItem('exlv',ds.lvf)}catch{}const y=scrollY;drills();window.scrollTo(0,y);return}
  if(ds.artlv){try{localStorage.setItem('artlv',ds.artlv)}catch{}artgame();return}
  if(ds.artagain){artgame(true);return}
  if(ds.exam){v={name:'exam',ex:{k:ds.exam,from:v.name==='drills'?'drills':'exams'}};window.scrollTo(0,0);syncUrl();exam();return}
  if(b.id==='excheck'){examCheck();saveExam(true);return}
  if(b.id==='exreset'){if(confirm('Bu sayfadaki cevaplar silinsin mi? (Çizimler kalır.)')){dput('ans:'+v.ex.k,null,{del:true});exam()}return}
  if(b.id==='expcsv'){exportDeckCSV(v.deck);return}
  if(b.id==='backup-exp'){exportBackupJSON();return}
  if(ds.book){v={name:'book',book:ds.book};window.scrollTo(0,0);syncUrl();book();return}
  if(ds.bookdel){delBook(ds.bookdel);return}
  if(ds.page){turnPage(+ds.page);return}
  if(ds.go||ds.open)tlHide();
  if(ds.ch){const i=document.getElementById('ans');i.setRangeText(ds.ch,i.selectionStart,i.selectionEnd,'end');i.focus();return}
  if(ds.dir){put('cfg','cfg',{...(S.items.cfg?.data||{}),dir:ds.dir});overview();return}
  if(ds.art){artPick(ds.art);return}
  if(b.id==='artnext'){artStep();return}
  if(b.id==='vqstart'){v={name:'verbq'};syncUrl();verbq();return}
  if(b.id==='vqnext'){v.i++;v.res=null;verbq();return}
  if(ds.lesson){v={name:'lesson',lesson:ds.lesson};window.scrollTo(0,0);syncUrl();lesson();return}
  if(ds.quiz){v={name:'quiz',qz:{id:ds.quiz,from:v.name==='lesson'?'lesson':'drills'},lesson:ds.quiz};window.scrollTo(0,0);syncUrl();quiz();return}
  if(ds.opt!=null){pick(+ds.opt);return}
  if(b.id==='qnext'){const Q=v.qz;Q.i++;Q.picked=null;Q.order=null;window.scrollTo(0,0);quiz();return}
  if(b.id==='qwrong'){v.qz={id:v.qz.id,from:v.qz.from,only:v.qz.wrong};quiz();return}
  if(b.id==='qagain'){v.qz={id:v.qz.id,from:v.qz.from,fresh:1};quiz();return}
  if(ds.auth){v={name:'login',mode:ds.auth,deck:v.deck};syncUrl();login();return}
  if(ds.filter!=null){v={name:'browse',deck:v.deck,filter:+ds.filter,q:''};window.scrollTo(0,0);syncUrl();browse();return}
  if(ds.bfilter!=null){v.filter=ds.bfilter==='all'?null:+ds.bfilter;updateBrowseBody();return}
  if(ds.studyf!=null){const f=+ds.studyf,queue=deckCards(v.deck).filter(c=>lastRating(prog(c.id))===f);if(!queue.length){toast('Bu grupta kart yok.');return}undo=null;lastSpoken='';v={name:'study',deck:v.deck,studyFilter:f,queue:mixUp(queue),qi:0,cur:null};window.scrollTo(0,0);syncUrl();study();return}
  if(ds.go){window.scrollTo(0,0);const keep={deck:v.deck,q:v.q,lesson:v.lesson,ex:ds.go==='exams'&&v.ex?.from==='exams'?v.ex:undefined};v={name:ds.go,...(['exams','overview','study','browse','bulk','opts','login','lesson'].includes(ds.go)?keep:{})};if(ds.go==='study'){v.cards=null;v.cur=null;shown=0;undo=null;lastSpoken=''}render()}
  else if(ds.open){v={name:'overview',deck:ds.open};window.scrollTo(0,0);render()}
  else if(ds.add){v={name:'edit',deck:v.deck};render()}
  else if(ds.edit){v={name:'edit',deck:v.deck,card:ds.edit};render()}
  else if(ds.rate)rate(+ds.rate);
  else if(b.id==='show'){v.cur.open=true;study()}
  else if(b.id==='undo')doUndo();
  else if(b.id==='delcard'){if(ds.sure){del(v.card);v={name:'browse',deck:v.deck};render()}else{ds.sure=1;b.textContent='Emin misin? Sil'}}
  else if(b.id==='deldeck'){if(ds.sure){const id=v.deck;live('card').filter(c=>c.deck===id).forEach(c=>del(c.id));del(id);v={name:'home'};render()}else{ds.sure=1;b.textContent='Tüm kartlarıyla silinsin mi? Sil'}}
  else if(b.id==='reset'){del('cfg');toast('Varsayılan ayarlar geri geldi.');opts()}
  else if(b.id==='syncnow'){await sync();login()}
  else if(b.id==='logout'){await sb.auth.signOut();user=null;home()}
});
app.addEventListener('input',e=>{
  if(v.name==='exam'&&e.target.closest('.paper')){saveExam();return}
  if(e.target.id==='q'){v.q=e.target.value;clearTimeout(browseT);browseT=setTimeout(updateBrowseBody,120)}
});
app.addEventListener('change',async e=>{
  if(e.target.id==='bookfile'){const f=e.target.files[0];if(f)addBook(f);return}
  if(e.target.id==='backup-imp'){
    const f=e.target.files[0];if(!f)return;
    try{
      const j=JSON.parse(await f.text());
      if(!j||typeof j.items!=='object')throw new Error('Geçersiz yedek dosyası');
      for(const [k,r] of Object.entries(j.items)){if(!S.items[k]||r.upd>(S.items[k].upd||0))S.items[k]={...r,dirty:true}}
      save();soon();toast('Yedek içe aktarıldı.');opts();
    }catch(err){toast('Yüklenemedi: '+err.message)}
    return;
  }
  if(e.target.id==='pageno'){turnPage(+e.target.value||1);return}
  if(v.name==='exam'){if(e.target.closest('.paper'))saveExam();return}
  const d=e.target.dataset||{};
  if(d.pos!=null||d.posall!=null){
    const off=posOff(),on=e.target.checked;
    for(const p of d.posall!=null?new Set(allWords(v.deck).map(w=>w.pos)):[d.pos])on?off.delete(p):off.add(p);
    put('cfg','cfg',{...(S.items.cfg?.data||{}),posOff:[...off]});overview();return;
  }
  const l=d.mix;if(!l)return;
  const set=new Set(mixLevels());e.target.checked?set.add(l):set.delete(l);
  put('cfg','cfg',{...(S.items.cfg?.data||{}),mix:LEVELS.filter(x=>set.has(x))});overview();
});
app.addEventListener('submit',async e=>{
  e.preventDefault();const g=i=>document.getElementById(i).value.trim();
  if(e.target.id==='newdeck'){const n=g('deckname');if(n){const id=rid();put('deck',id,{id,name:n});home()}}
  if(e.target.id==='bulkform'){
    const raw=document.getElementById('bulktext').value;
    const lines=raw.split(/\r?\n/).map(l=>l.trim()).filter(Boolean);
    let added=0,base=live('card').filter(c=>c.deck===v.deck).length;
    for(const line of lines){
      const parsed=parseBulkLine(line);if(!parsed)continue;
      const id=rid();put('card',id,{id,deck:v.deck,n:base+added,...parsed});added++;
    }
    toast(added?`${added} kart eklendi.`:'Geçerli satır bulunamadı (örn: der Tisch; masa).');
    if(added){v={name:'overview',deck:v.deck};render()}
  }
  if(e.target.id==='typeform'){
    const a=g('ans');if(!a)return;
    if(v.name==='verbq'){v.res=check(a,v.qs[v.i].ans);if(v.res.ok)v.score++;verbq()}
  }
  if(e.target.id==='cardform'){
    const old=live('card').find(x=>x.id===v.card),id=old?.id||rid();
    put('card',id,{...(old||{id,deck:v.deck,n:live('card').filter(c=>c.deck===v.deck).length}),art:g('f-art'),front:g('f-front'),back:g('f-back'),ex:g('f-ex'),exTr:g('f-extr')});
    v={name:old?'browse':'overview',deck:v.deck};render();
  }
  if(e.target.id==='optsform'){
    const num=(i,d)=>{const x=parseInt(g(i),10);return x>=0?x:d},steps=(i,d)=>{const a=g(i).split(/[\s,]+/).map(Number).filter(x=>x>0);return a.length?a:d};
    const D=DEFAULTS;
    put('cfg','cfg',{...(S.items.cfg?.data||{}),
      dailyGoal:num('o-goal',20),
      ttsRate:parseFloat(g('o-tts'))===0.75?0.75:1,
      autoSpeak:!!document.getElementById('o-auto').checked,
      learn:steps('o-learn',D.learn),
      relearn:g('o-relearn')?steps('o-relearn',D.relearn):[],
      gradIvl:Math.max(1,num('o-grad',D.gradIvl))
    });
    toast('Ayarlar kaydedildi.');v={name:v.deck?'overview':'home',deck:v.deck};render();
  }
  if(e.target.id==='authform'){
    const email=g('email'),password=document.getElementById('pw').value,up=e.target.dataset.mode==='up';
    if(up&&password!==document.getElementById('pw2').value){toast('Şifreler aynı değil.');return}
    S.email=email;save();
    const btn=e.target.querySelector('button.main');btn.disabled=true;btn.textContent=up?'Oluşturuluyor…':'Giriş yapılıyor…';
    const{data,error}=up?await sb.auth.signUp({email,password,options:{emailRedirectTo:location.origin+location.pathname}}):await sb.auth.signInWithPassword({email,password});
    if(error){btn.disabled=false;btn.textContent=up?'Hesabımı oluştur':'Giriş yap';toast(/confirm/i.test(error.message)?'Önce e-postadaki onay bağlantısına dokun.':/invalid/i.test(error.message)?'E-posta ya da şifre yanlış.':/already/i.test(error.message)?'Bu e-postayla zaten bir hesap var. Giriş yap.':error.message);return}
    if(!data.session){v={name:'login',step:'sent'};login();return}
    if(S.uid!==data.user.id){S.lastSrv=null;S.uid=data.user.id;save()}
    claim(data.user.id);user=data.user;v={name:'home'};home();sync();toast(up?'Hesabın oluşturuldu, giriş yapıldı.':'Giriş yapıldı.');
  }
});
addEventListener('keydown',e=>{
  if(v.name!=='study'||e.target.closest('input,select,textarea'))return;
  if(!v.cur?.card)return;
  if(!v.cur.open&&(e.key===' '||e.key==='Enter')){e.preventDefault();v.cur.open=true;study()}
  else if(v.cur.open&&(e.key===' '||e.key==='Enter')){e.preventDefault();rate(2)}
  else if(e.key==='1'||e.key==='ArrowLeft')rate(0);
  else if(e.key==='2'||e.key==='ArrowUp')rate(1);
  else if(e.key==='3'||e.key==='ArrowRight')rate(2);
  else if(e.key==='z'&&(e.ctrlKey||e.metaKey))doUndo();
});

// --- Kaydırma (swipe) — hem kapalı hem açık kartta çalışır, 8px eşik ile titreşimsiz
let sw=null;
const swReset=s=>{s.el.style.transition='transform .2s ease-out';s.el.style.transform='';s.el.classList.remove('dragging','sw-r','sw-l','sw-u');s.badge.textContent='';};
app.addEventListener('pointerdown',e=>{
  if(sw||v.name!=='study'||!v.cur?.card||e.target.closest('button'))return;
  const ink=e.target.closest('.sheet.inking');if(ink&&(e.pointerType!=='touch'||ink.classList.contains('finger')))return;
  const el=e.target.closest('.card.swipeable');if(!el)return;
  if(e.target.closest('.ex,.tip'))return;
  e.preventDefault();
  sw={el,badge:el.querySelector('.sbadge'),id:e.pointerId,x0:e.clientX,y0:e.clientY,dx:0,dy:0,moved:false,locked:false};
  el.style.transition='none';el.classList.add('dragging');
  el.setPointerCapture?.(e.pointerId);
});
app.addEventListener('pointermove',e=>{
  if(!sw||sw.locked||e.pointerId!==sw.id)return;
  const dx=e.clientX-sw.x0,rawY=e.clientY-sw.y0,dy=rawY>0?rawY*0.25:rawY;
  sw.dx=dx;sw.dy=dy;
  if(!sw.moved&&Math.hypot(dx,rawY)<8)return;
  sw.moved=true;
  sw.el.style.transform=`translate3d(${dx}px,${dy}px,0) rotate(${(dx*0.04).toFixed(2)}deg)`;
  sw.el.classList.remove('sw-r','sw-l','sw-u');
  if(Math.hypot(dx,dy)>25){
    if(Math.abs(dx)>=Math.abs(dy)){
      if(dx>0){sw.el.classList.add('sw-r');sw.badge.textContent='Tamam'}
      else{sw.el.classList.add('sw-l');sw.badge.textContent='Yeniden'}
    }else if(dy<0){sw.el.classList.add('sw-u');sw.badge.textContent='Kısmen'}
    else sw.badge.textContent='';
  }else sw.badge.textContent='';
});
app.addEventListener('pointerup',e=>{
  if(!sw||sw.locked||e.pointerId!==sw.id)return;
  const s=sw,{dx,dy}=s;
  let r=null,fly='';
  if(Math.abs(dx)>=Math.abs(dy)){
    if(dx>=75){r=2;fly='translate3d(120vw,0,0) rotate(12deg)'}
    else if(dx<=-75){r=0;fly='translate3d(-120vw,0,0) rotate(-12deg)'}
  }else if(dy<=-70){r=1;fly='translate3d(0,-90vh,0)'}
  if(r!=null){
    s.locked=true;sw=null;
    s.el.classList.remove('dragging');
    s.el.style.transition='transform .16s ease-out, opacity .16s ease-out';
    s.el.style.transform=fly;s.el.style.opacity='0';
    setTimeout(()=>rate(r),150);
  }else{swReset(s);sw=null;if(!v.cur?.open&&Math.hypot(dx,dy)<10){v.cur.open=true;study()}}
});
app.addEventListener('pointercancel',e=>{if(!sw||e.pointerId!==sw.id)return;swReset(sw);sw=null;});

// Sol kenardan sağa çekince geri (iOS PWA)
let edge=null;
app.addEventListener('touchstart',e=>{const t=e.touches[0];edge=e.touches.length===1&&t.clientX<32&&t.touchType!=='stylus'&&!e.target.closest('.card.swipeable,input,textarea,.sheet.finger')?{x:t.clientX,y:t.clientY}:null},{passive:true});
app.addEventListener('touchend',e=>{
  if(!edge)return;const t=e.changedTouches[0],dx=t.clientX-edge.x,dy=t.clientY-edge.y;edge=null;
  const b=app.querySelector('.bar button');
  if(dx>70&&Math.abs(dy)<dx/2&&b?.textContent.startsWith('‹'))b.click();
},{passive:true});

// --- Seçince çeviri (yerel sözlük → MyMemory fallback → Okuduklarım destesi)
const tl=document.createElement('div');tl.className='tl';tl.hidden=true;tl.setAttribute('role','status');document.body.append(tl);
let tlT,tlAbort,tlCache={},dict=null,tlCard=null,tlEx='';
try{tlCache=JSON.parse(localStorage.getItem('tl-cache')||'{}')}catch(e){}
const tlSave=()=>{const k=Object.keys(tlCache);if(k.length>800)k.slice(0,k.length-800).forEach(x=>delete tlCache[x]);try{localStorage.setItem('tl-cache',JSON.stringify(tlCache))}catch(e){}};
const dictIdx=()=>{if(!dict){dict=new Map();for(const l in WORDS)for(const w of WORDS[l]){const k=w.de.toLowerCase();dict.set(k,w);dict.set(k.replace(/^sich /,''),w)}}return dict};
const isTurkish=t=>/[ğışİŞĞ]/.test(t)||/(^|\s)(ve|bir|bu|için|ile|ben|sen|değil|çok)(\s|$)/i.test(t);
const gLink=(t,pair)=>`https://translate.google.com/?sl=${pair.slice(0,2)}&tl=${pair.slice(3)}&text=${encodeURIComponent(t)}&op=translate`;
const sentenceOf=(el,t)=>{
  const b=el.closest('p,li,td,div')?.cloneNode(true);if(!b)return'';b.querySelectorAll('button,.muted').forEach(x=>x.remove());
  const s=(b.textContent.match(/[^.!?]+[.!?]*/g)||[]).map(x=>x.trim().replace(/\s+/g,' ')).find(x=>x.includes(t));
  return s&&s.length>t.length+2?s:'';
};
const myMemory=async(t,pair)=>{const j=await (await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(t)}&langpair=${pair}`,{signal:AbortSignal.timeout(6000)})).json();
  if(j.responseStatus!=200||j.quotaFinished)return'';return new DOMParser().parseFromString(j.responseData.translatedText||'','text/html').body.textContent};
async function addCard({t,pair,ex,res}){
  const de=pair==='de|tr'?t:res,m=de.match(/^(der|die|das)\s+(.+)$/i);
  const word=(m?m[2]:de).replace(/^[^\p{L}]+|[^\p{L}]+$/gu,''),low=word.toLowerCase();
  const w=dictIdx().get(low)||Object.values(WORDS).flat().find(x=>x.pl&&x.pl.toLowerCase()===low);
  const front=w?w.de:word,back=w?w.tr:pair==='de|tr'?res:t,art=w?w.art:m?m[1].toLowerCase():'';
  if(live('card').some(c=>c.deck==='my-read'&&c.front.toLowerCase()===front.toLowerCase())){toast('Bu kelime zaten listende.');return}
  if(!live('deck').some(d=>d.id==='my-read'))put('deck','my-read',{id:'my-read',name:'Okuduklarım'});
  const sent=pair==='de|tr'&&ex||w?.ex||'',id=rid();
  const card={id,deck:'my-read',n:Date.now(),art,front,back,ex:sent,exTr:sent&&sent===w?.ex?w.exTr:''};
  put('card',id,card);
  toast('Okuduklarım destesine eklendi: '+(art?art+' ':'')+front);
  if(v.name==='home')home();
  if(sent&&!card.exTr)try{const x=await myMemory(sent,'de|tr');if(x&&live('card').some(c=>c.id===id))put('card',id,{...card,exTr:x})}catch(e){}
}
function tlShow(t,res,pair,plain){
  tl.hidden=false;
  tlCard=plain&&t.split(' ').length<=4?{t,pair,ex:tlEx,res:plain}:null;
  tl.innerHTML=`<div class="tl-src">${esc(t.length>120?t.slice(0,120)+'…':t)}</div><div class="tl-dst">${res}</div>
  <div class="row">${tlCard?'<button class="main tl-add">Karta ekle</button>':''}${pair==='de|tr'?`<button data-say="${esc(t)}">🔊 Dinle</button>`:''}<a href="${gLink(t,pair)}" target="_blank" rel="noopener">Google Çeviri</a><button class="tl-x" aria-label="Kapat">Kapat</button></div>`;
}
function tlHide(){tl.hidden=true;tl.dataset.t='';tlAbort?.abort()}
function onSelect(){
  const sel=getSelection(),t=(sel?.toString()||'').trim().replace(/\s+/g,' ');
  if(!t){if(!tl.hidden)tlHide();return}
  const n=sel.anchorNode,el=n&&(n.nodeType===1?n:n.parentElement);
  if(t.length>500||!el||tl.contains(el)||el.closest('input,textarea,select'))return;
  if(t===tl.dataset.t)return;
  tl.dataset.t=t;tlEx=sentenceOf(el,(sel.toString()||'').trim());
  const pair=isTurkish(t)?'tr|de':'de|tr',key=pair+'|'+t;
  const w=pair==='de|tr'&&!/\s/.test(t.replace(/^sich /i,''))&&dictIdx().get(t.toLowerCase().replace(/^[^\p{L}]+|[^\p{L}]+$/gu,''));
  if(w)return tlShow(t,`<b>${w.art?`<span class="${esc(w.art)}">${esc(w.art)}</span> `:''}${esc(w.de)}</b>${w.pl&&w.pl!=='-'?` <span class="muted">(çoğul: ${esc(w.pl)})</span>`:''} — ${esc(w.tr)}`,pair,w.tr);
  if(tlCache[key])return tlShow(t,esc(tlCache[key]),pair,tlCache[key]);
  tlShow(t,'<span class="muted">Çevriliyor…</span>',pair);
  if(!navigator.onLine)return tlShow(t,'<span class="muted">İnternet yok; bu cümle henüz çevrilmedi.</span>',pair);
  tlAbort?.abort();const ac=tlAbort=new AbortController(),to=setTimeout(()=>ac.abort(),6000);
  fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(t)}&langpair=${pair}`,{signal:ac.signal})
    .then(r=>r.json()).then(j=>{
      const x=j?.responseData?.translatedText;
      if(j?.responseStatus!=200||!x||j.quotaFinished)throw new Error('quota');
      const clean=new DOMParser().parseFromString(x,'text/html').body.textContent;
      tlCache[key]=clean;tlSave();
      if(tl.dataset.t===t)tlShow(t,esc(clean),pair,clean);
    }).catch(()=>{if(tl.dataset.t===t)tlShow(t,'<span class="muted">Çeviri alınamadı. "Google Çeviri" bağlantısına dokun.</span>',pair)})
    .finally(()=>clearTimeout(to));
}
document.addEventListener('selectionchange',()=>{clearTimeout(tlT);tlT=setTimeout(onSelect,300)});
tl.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.say!=null)say(b.dataset.say);if(b.classList.contains('tl-add')&&tlCard){addCard(tlCard);b.disabled=true;b.textContent='Eklendi'}if(b.classList.contains('tl-x')){getSelection()?.removeAllRanges();tlHide()}});

// --- IndexedDB: çizimler, cevaplar, kitaplar ve ana ilerleme yedeği (__state__)
const D={};
const isWork=id=>/^(ink|ans|book):/.test(id);
const DB_READY=new Promise(done=>{
  try{
    const open=indexedDB.open('kartlar-work',1);
    open.onupgradeneeded=()=>open.result.createObjectStore('d');
    open.onerror=()=>done();
    open.onsuccess=()=>{
      idb=open.result;
      const cur=idb.transaction('d').objectStore('d').openCursor();
      cur.onsuccess=()=>{
        const c=cur.result;
        if(c){
          if(c.key==='__state__'){
            const saved=c.value;
            if(saved&&typeof saved.items==='object'){
              for(const [k,r] of Object.entries(saved.items)){
                if(!S.items[k]||(r.upd||0)>(S.items[k].upd||0))S.items[k]=r;
              }
              if((saved.lastSync||0)>(S.lastSync||0))S.lastSync=saved.lastSync;
              if(!S.lastSrv&&saved.lastSrv)S.lastSrv=saved.lastSrv;
              if(!S.uid&&saved.uid)S.uid=saved.uid;
              if(!S.email&&saved.email)S.email=saved.email;
              if(!S.dev&&saved.dev)S.dev=saved.dev;
            }
          }else{D[c.key]=c.value}
          c.continue();
        }else done();
      };
      cur.onerror=()=>done();
    };
  }catch(e){done()}
});
function dsave(r){
  const k=r.owner+'|'+r.id;D[k]=r;
  if(!idb){toast('Cihaza kaydedilemedi: depo açılamadı.');return}
  const t=idb.transaction('d','readwrite');t.objectStore('d').put(r,k);
  t.onabort=()=>toast('Cihaza kaydedilemedi: '+(t.error?.message||'yer yok'));
}
const owner=()=>S.uid||'';
const dget=id=>{const r=D[owner()+'|'+id];return r&&!r.del?r.data:null};
function dput(id,data,{upd=Date.now(),del=false}={}){
  if(!del&&JSON.stringify(dget(id))===JSON.stringify(data))return;
  dsave({id,owner:owner(),data,upd,del,dirty:true});soon();
}
const dlist=prefix=>Object.values(D).filter(r=>r.owner===owner()&&!r.del&&r.id.startsWith(prefix));
function claim(uid){
  for(const r of Object.values(D))if(r.owner===''){
    if(!D[uid+'|'+r.id])dsave({...r,owner:uid,dirty:true});
    delete D['|'+r.id];idb?.transaction('d','readwrite').objectStore('d').delete('|'+r.id);
  }
}
function migrateInk(){
  const old={};
  try{for(const k of Object.keys(localStorage)){const m=k.match(/^ink:(.+):(\d+)$/);if(m&&(!old[m[1]]||+m[2]>old[m[1]].w))old[m[1]]={w:+m[2],k}}}catch(e){return}
  for(const [page,{k}] of Object.entries(old)){
    const id='ink:'+page;if(D[owner()+'|'+id])continue;
    try{const s=JSON.parse(localStorage.getItem(k));if(s?.length)dput(id,s,{upd:1})}catch(e){}
  }
}
async function pushWork(){
  const dirty=Object.values(D).filter(r=>r.dirty&&r.owner===user.id);
  for(let k=0;k<dirty.length;k+=20){
    const part=dirty.slice(k,k+20);
    const{error}=await sb.from('items').upsert(part.map(r=>({user_id:user.id,id:r.id,kind:'cfg',data:{v:r.data},upd:r.upd,del:r.del})),{onConflict:'user_id,id'});
    if(error)throw error;
    for(const r of part)if(D[r.owner+'|'+r.id]?.upd===r.upd)dsave({...r,dirty:false});
  }
}
function pullWork(r){
  const l=D[user.id+'|'+r.id];
  if(!merge(l,r))return false;
  const data=r.data?.v??null;
  dsave({id:r.id,owner:user.id,data,upd:r.upd,del:r.del,dirty:false});
  return !l||l.del!==r.del||JSON.stringify(l.data)!==JSON.stringify(data);
}

// --- Kalem / Kağıt katmanı
let shownKeys=[],sheetRO=null;
function sheetOn(key){
  const bar=app.querySelector('.bar');if(!bar)return;
  const sheet=document.createElement('div');sheet.className='sheet';
  while(bar.nextSibling)sheet.append(bar.nextSibling);
  const hold=document.createElement('div');hold.className='hold';hold.append(sheet);bar.after(hold);
  const tools=document.createElement('div');tools.className='inktools';bar.classList.add('exbar');bar.append(tools);
  const fit=()=>{const s=Math.min(1,hold.clientWidth/sheet.offsetWidth)||1;sheet.style.transform=s<1?`scale(${s})`:'';hold.style.height=sheet.offsetHeight*s+'px'};
  sheetRO?.disconnect();sheetRO=new ResizeObserver(fit);sheetRO.observe(sheet);sheetRO.observe(hold);fit();
  const id='ink:'+key;shownKeys.push(id);
  Exam.ink(sheet,tools,()=>dget(id)||[],strokes=>dput(id,strokes));
}

// --- Sınav cevapları
const exFields=()=>[...app.querySelectorAll('.paper input,.paper textarea')];
function saveExam(done){
  const id='ans:'+v.ex.k,f=exFields().map(el=>el.type==='radio'||el.type==='checkbox'?el.checked:el.value);
  dput(id,{f,done:done??!!dget(id)?.done});
}
function restoreExam(){
  const a=dget('ans:'+v.ex.k);shownKeys.push('ans:'+v.ex.k);
  if(!a)return;
  exFields().forEach((el,i)=>{if(el.type==='radio'||el.type==='checkbox')el.checked=!!a.f[i];else el.value=a.f[i]||''});
  if(a.done&&app.querySelector('#excheck'))examCheck();
}

// --- Kitaplarım (PDF + PDF.js TextLayer ile seçince çeviri!)
const PDFJS='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/';
const bookPath=id=>`${user.id}/${id}.pdf`, bookCacheKey=id=>`/book/${user.id}/${id}`;
const bookErr=e=>/bucket not found/i.test(e.message)?'Kitap alanı kurulmamış: Supabase\'de books.sql dosyasını çalıştır.':/size|too large|exceeded/i.test(e.message)?'Dosya çok büyük (sınır 50 MB).':e.message;
function books(){
  v={name:'books'};
  const head=`${topbar('Kitaplarım')}${nav('books')}`;
  if(!sb||!user){app.innerHTML=`${head}<div class="authbox"><p class="muted" style="margin-top:0">Kitaplar hesabına özeldir. PDF yüklemek, çizim yapmak ve seçince çeviri kullanmak için giriş yap.</p><button class="main big" data-auth="in">Giriş yap</button></div>`;return}
  const list=dlist('book:').sort((a,b)=>a.data.name.localeCompare(b.data.name,'tr'));
  app.innerHTML=`${head}${list.map(r=>`<div class="bookrow"><button class="deck" data-book="${esc(r.id.slice(5))}"><span class="cbadge own">PDF</span><span class="name"><b>${esc(r.data.name)}</b><span class="muted">${(r.data.size/1048576).toFixed(1)} MB${r.data.page>1?` · ${r.data.page}. sayfada kaldın`:''}</span></span><span class="muted">Aç ›</span></button><button class="delb" data-bookdel="${esc(r.id.slice(5))}" aria-label="Kitabı sil">🗑</button></div>`).join('')||'<p class="muted">Henüz kitap yok.</p>'}
  <label class="upload"><b>PDF yükle</b><span class="muted" style="font-size:13px">En çok 50 MB · Seçince çeviri destekli</span><input type="file" id="bookfile" accept="application/pdf"></label>`;
}
async function addBook(file){
  if(file.size>50*1048576){toast('Dosya çok büyük (sınır 50 MB).');return}
  if(!navigator.onLine){toast('Yüklemek için internet gerekli.');return}
  const id=rid();toast('Yükleniyor…');
  const{error}=await sb.storage.from('books').upload(bookPath(id),file,{contentType:'application/pdf'});
  if(error){toast(bookErr(error));return}
  try{await (await caches.open('books')).put(bookCacheKey(id),new Response(file))}catch(e){}
  dput('book:'+id,{name:file.name.replace(/\.pdf$/i,''),size:file.size,page:1});
  toast('Kitap eklendi.');if(v.name==='books')books();
}
async function delBook(id){
  if(!confirm('Bu kitap ve üstündeki çizimler tüm cihazlardan silinsin mi?'))return;
  const{error}=await sb.storage.from('books').remove([bookPath(id)]);
  if(error){toast('Silinemedi: '+bookErr(error));return}
  try{await (await caches.open('books')).delete(bookCacheKey(id))}catch(e){}
  for(const r of dlist(`ink:book:${id}:`))dput(r.id,null,{del:true});
  dput('book:'+id,null,{del:true});books();
}
let pdf=null,pdfId=null,pdfTurn=0,pdfLib=null;
async function openPdf(id){
  if(pdfId===user.id+id)return pdf;
  if(!pdfLib){
    pdfLib=await import(PDFJS+'legacy/build/pdf.min.mjs');
    pdfLib.GlobalWorkerOptions.workerSrc=PDFJS+'legacy/build/pdf.worker.min.mjs';
  }
  let cache=null,res=null;
  try{cache=await caches.open('books');res=await cache.match(bookCacheKey(id))}catch(e){}
  if(!res){
    const{data,error}=await sb.storage.from('books').download(bookPath(id));
    if(error)throw error;
    res=new Response(data);try{await cache?.put(bookCacheKey(id),res.clone())}catch(e){}
  }
  const doc=await pdfLib.getDocument({data:await res.arrayBuffer(),cMapUrl:PDFJS+'cmaps/',cMapPacked:true,standardFontDataUrl:PDFJS+'standard_fonts/'}).promise;
  pdf?.destroy();pdf=doc;pdfId=user.id+id;return doc;
}
async function book(){
  const id=v.book,turn=++pdfTurn,back='<button data-go="books">‹ Kitaplarım</button>';
  const meta=user&&dget('book:'+id);if(!meta){books();return}
  if(!app.querySelector('.pdfwrap'))app.innerHTML=`<div class="bar">${back}</div><p class="muted">Kitap açılıyor…</p>`;
  const stale=()=>turn!==pdfTurn||v.name!=='book'||v.book!==id;
  try{
    const doc=await openPdf(id);if(stale())return;
    const n=Math.min(Math.max(1,v.page||meta.page||1),doc.numPages),page=await doc.getPage(n);
    const base=page.getViewport({scale:1}),cssScale=688/base.width;
    const vp=page.getViewport({scale:cssScale*Math.min(2.5,devicePixelRatio||1)});
    const textVp=page.getViewport({scale:cssScale});
    const wrap=document.createElement('div');wrap.className='pdfwrap';
    const c=document.createElement('canvas');c.className='pdfpage';c.width=vp.width;c.height=vp.height;
    const tlDiv=document.createElement('div');tlDiv.className='textLayer';
    tlDiv.style.setProperty('--scale-factor',String(cssScale));
    wrap.append(c,tlDiv);
    await page.render({canvasContext:c.getContext('2d'),viewport:vp}).promise;if(stale())return;
    try{
      const tc=await page.getTextContent();
      if(!stale()&&pdfLib?.TextLayer){
        const tlObj=new pdfLib.TextLayer({textContentSource:tc,container:tlDiv,viewport:textVp});
        await tlObj.render();
      }
    }catch(e){}
    if(stale())return;
    v.page=n;shownKeys=['book:'+id];
    app.innerHTML=`<div class="bar">${back}<span class="pager"><button data-page="${n-1}" ${n>1?'':'disabled'} aria-label="Önceki sayfa">‹</button><input id="pageno" type="number" inputmode="numeric" min="1" max="${doc.numPages}" value="${n}" aria-label="Sayfa"><span class="muted">/ ${doc.numPages}</span><button data-page="${n+1}" ${n<doc.numPages?'':'disabled'} aria-label="Sonraki sayfa">›</button></span></div>`;
    app.append(wrap);sheetOn(`book:${id}:${n}`);
    dput('book:'+id,{...meta,page:n});
  }catch(e){
    if(!stale())app.innerHTML=`<div class="bar">${back}</div><p>Kitap açılamadı: ${esc(bookErr(e))}</p>`;
  }
}
const turnPage=n=>{v.page=n;window.scrollTo(0,0);book()};

// --- Başlatma
if(location.hash)v=parseRoute(location.hash);
save();purgeOld();
Promise.all([loadData(),DB_READY]).then(()=>{
  migrateInk();
  render();
  if(sb)sb.auth.getSession().then(({data})=>{
    user=data.session?.user||null;
    if(user){S.uid=user.id;claim(user.id);save();if(v.name==='books')books();sync();}
    else if(v.name==='home')home();
  });
});
if('serviceWorker' in navigator&&isSecureContext){
  let reloaded=false;
  navigator.serviceWorker.addEventListener('controllerchange',()=>{if(!reloaded){reloaded=true;location.reload()}});
  navigator.serviceWorker.register('sw.js').catch(()=>{});
}
}
