{
const app=document.getElementById('app');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const rid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
const LK='kelime-kartlari-v2', LEVELS=['a1','a2','b1','b2','c1','c2'];
const {dayOf,answer,label,counts,next,DEFAULTS}=window.Sched;

// --- Yerel depo: her şey önce bu cihaza yazılır (internetsiz çalışır), sonra eşitlenir.
// shortcut: localStorage ~5 MB; ilerleme kayıtları ~10 bin kartı geçerse IndexedDB'ye geç.
let S={items:{},lastSrv:null,email:null,lastSync:null};
try{const s=JSON.parse(localStorage.getItem(LK)||'null');if(s)S={...S,...s}}catch(e){}
const save=()=>{try{localStorage.setItem(LK,JSON.stringify(S))}catch(e){toast('Cihaza kaydedilemedi: '+e.message)}};
const live=kind=>Object.values(S.items).filter(i=>i.kind===kind&&!i.del).map(i=>i.data);
const prog=id=>{const i=S.items['p:'+id];return i&&!i.del?i.data:null};
// Günlük yeni kart ve tekrar sınırı yok: isteyen istediği kadar çalışır.
const conf=()=>({...DEFAULTS,...(S.items.cfg&&!S.items.cfg.del?S.items.cfg.data:{}),newPerDay:Infinity,revPerDay:Infinity});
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
// Yerelde gönderilmemiş değişiklik daha yeniyse o kalır, değilse sunucudaki.
const merge=(l,r)=>!l||r.upd>l.upd||(!l.dirty&&r.upd>=l.upd);
async function sync(){
  if(!sb||!user||syncing||!navigator.onLine)return;syncing=true;syncErr=null;
  try{
    const dirty=Object.values(S.items).filter(i=>i.dirty);
    for(let k=0;k<dirty.length;k+=500){
      const part=dirty.slice(k,k+500);
      const{error}=await sb.from('items').upsert(part.map(i=>({user_id:user.id,id:i.id,kind:i.kind,data:i.data,upd:i.upd,del:i.del})),{onConflict:'user_id,id'});
      if(error)throw error;
      for(const i of part)if(S.items[i.id]?.upd===i.upd)S.items[i.id].dirty=false;
      save();
    }
    for(;;){
      let q=sb.from('items').select('id,kind,data,upd,del,srv');
      if(S.lastSrv)q=q.gt('srv',S.lastSrv);
      const{data,error}=await q.order('srv').limit(1000);if(error)throw error;
      for(const r of data){if(merge(S.items[r.id],r))S.items[r.id]={id:r.id,kind:r.kind,data:r.data,upd:r.upd,del:r.del,dirty:false};S.lastSrv=r.srv}
      if(data.length<1000)break;
    }
    S.lastSync=Date.now();save();purgeOld();
  }catch(e){syncErr=e.message||String(e)}
  finally{syncing=false}
  if(!['study','edit','opts','login','quiz','lesson'].includes(v.name))render();
}
addEventListener('online',sync);
document.addEventListener('visibilitychange',()=>document.visibilityState==='visible'&&sync());

// --- Desteler
const LNAME={a1:'A1',a2:'A2',b1:'B1',b2:'B2',c1:'C1',c2:'C2'};
const shuffle=(a,seed)=>{a=a.slice();let s=seed||1;for(let i=a.length-1;i>0;i--){s=(s*16807)%2147483647;const j=s%(i+1);[a[i],a[j]]=[a[j],a[i]]}return a};
const mixLevels=()=>(conf().mix||['a1']).filter(l=>WORDS[l]);
function deckCards(id){
  if(id.startsWith('lvl-'))return WORDS[id.slice(4)]||[];
  if(id==='mix')return shuffle(mixLevels().flatMap(l=>WORDS[l]),7);   // yeni kartlar seviyeler karışık gelir
  return live('card').filter(c=>c.deck===id).sort((a,b)=>(a.n??0)-(b.n??0)).map(c=>({id:c.id,de:c.front,art:c.art,pl:'',tr:c.back,ex:c.ex,exTr:c.exTr,tip:'',custom:1}));
}
function doneToday(cards,t){let n=0,r=0;for(const c of cards){const p=prog(c.id);if(p){if(p.first===t)n++;if(p.rv===t)r++}}return{n,r}}
const deckName=id=>id==='mix'?'Karışık':id.startsWith('lvl-')?'Almanca '+LNAME[id.slice(4)]:(live('deck').find(d=>d.id===id)?.name||'Deste');

// --- Ekranlar
let v={name:'home'},toastT,undo=null,shown=0;
const toast=m=>{document.querySelector('.toast')?.remove();const d=document.createElement('div');d.className='toast';d.textContent=m;document.body.append(d);clearTimeout(toastT);toastT=setTimeout(()=>d.remove(),3500)};
const wordHTML=w=>(w.art?`<span class="${esc(w.art)}">${esc(w.art)}</span> `:'')+esc(w.de);
const cnt=c=>`<span class="cn n">${c.neu}</span><span class="cn l">${c.learn}</span><span class="cn r">${c.rev}</span>`;
const nav=tab=>`<nav class="tabs">${[['home','Kartlar'],['lessons','Konu anlatımı'],['drills','Alıştırmalar'],['exams','Sınavlar']].map(([k,n])=>`<button data-go="${k}" class="${tab===k?'on':''}">${n}</button>`).join('')}</nav>`;
const ago=ms=>{const m=Math.round((Date.now()-ms)/6e4);return m<1?'az önce':m<60?m+' dk önce':m<1440?Math.round(m/60)+' sa önce':Math.round(m/1440)+' gün önce'};
function syncLine(){
  if(!sb)return`<div class="sync"><span class="muted">Eşitleme kapalı: kartlar sadece bu cihazda.</span></div>`;
  if(!user)return`<div class="sync"><span class="muted">İlerleme sadece bu cihazda.</span><span class="row"><button data-auth="in">Giriş yap</button><button class="main" data-auth="up">Hesap oluştur</button></span></div>`;
  const pend=Object.values(S.items).filter(i=>i.dirty).length;
  const st=syncing?'Eşitleniyor…':syncErr?'Eşitlenemedi: '+syncErr:!navigator.onLine?`Çevrimdışı${pend?` · ${pend} değişiklik bekliyor`:''}`:S.lastSync?'Eşitlendi, '+ago(S.lastSync):'Henüz eşitlenmedi';
  return`<div class="sync"><span class="muted">${esc(st)}</span><button data-go="login">Hesap</button></div>`;
}
function render(){({home,overview,study,browse,edit,login,opts,drills,exams,lessons,lesson,quiz}[v.name]||home)()}

function deckRow(id,extra=''){
  const cards=deckCards(id),c=counts(cards,prog,Date.now(),conf(),doneToday(cards,dayOf(Date.now(),conf())));
  return`<button class="deck" data-open="${esc(id)}"><span class="name"><b>${esc(deckName(id))}</b><span class="muted">${extra||cards.length+' kart'}</span></span><span class="cnts">${cnt(c)}</span></button>`;
}
function home(){
  v={name:'home'};
  const lv=LEVELS.map(l=>WORDS[l]?deckRow('lvl-'+l):`<div class="deck off"><span class="name"><b>Almanca ${LNAME[l]}</b><span class="muted">Hazırlanıyor</span></span></div>`).join('');
  app.innerHTML=`<h1>Kelime kartları</h1>${nav('home')}
  <p class="legend"><span class="cn n">Yeni</span><span class="cn l">Öğreniliyor</span><span class="cn r">Tekrar</span></p>
  <h3>Seviyeler</h3>${lv}
  <h3>Karışık</h3>${Object.keys(WORDS).length?deckRow('mix',mixLevels().map(l=>LNAME[l]).join(' + ')||'Seviye seç'):'<p class="muted">Seviyeler hazır olunca burada karışık çalışabilirsin.</p>'}
  <h3>Kendi destelerim</h3>${live('deck').map(d=>deckRow(d.id)).join('')||'<p class="muted">Henüz yok.</p>'}
  <form id="newdeck" class="row" style="margin-top:12px;display:flex"><input id="deckname" placeholder="Yeni deste adı" style="flex:1 1 200px" required><button>Deste ekle</button></form>
  ${syncLine()}`;
}
function overview(){
  const id=v.deck,cards=deckCards(id),t=dayOf(Date.now(),conf()),c=counts(cards,prog,Date.now(),conf(),doneToday(cards,t));
  const seen=cards.filter(x=>prog(x.id)).length,mature=cards.filter(x=>(prog(x.id)?.ivl||0)>=21).length;
  const mix=id==='mix'?`<div class="pick"><p class="muted">Hangi seviyeler karışsın?</p><div class="row">${LEVELS.map(l=>`<label class="chk ${WORDS[l]?'':'off'}"><input type="checkbox" data-mix="${l}" ${mixLevels().includes(l)?'checked':''} ${WORDS[l]?'':'disabled'}> ${LNAME[l]}${WORDS[l]?'':' (yakında)'}</label>`).join('')}</div></div>`:'';
  app.innerHTML=`<div class="bar"><button data-go="home">‹ Desteler</button><button data-go="opts">Ayarlar</button></div>
  <h2>${esc(deckName(id))}</h2>${mix}
  <div class="ov"><div><b class="n">${c.neu}</b><span>Yeni</span></div><div><b class="l">${c.learn}</b><span>Öğreniliyor</span></div><div><b class="r">${c.rev}</b><span>Tekrar</span></div></div>
  <button class="main big" data-go="study" ${c.neu+c.learn+c.rev?'':'disabled'}>${c.neu+c.learn+c.rev?'Çalış':'Bugünlük bitti'}</button>
  <p class="muted">${cards.length} kart · ${seen} görüldü · ${mature} kalıcı (21+ gün)</p>
  <div class="row"><button data-go="browse">Kartlara göz at</button>${id.startsWith('lvl-')||id==='mix'?'':'<button data-add="1">Kart ekle</button><button id="deldeck">Desteyi sil</button>'}</div>`;
}
function study(){
  const cards=v.cards||(v.cards=deckCards(v.deck)),now=Date.now(),C=conf(),done=doneToday(cards,dayOf(now,C));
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
  const p=prog(w.id),labs=label(p,now,C),open=v.cur.open;
  app.innerHTML=top+`<div class="card ${p?.leech?'leech':''}">
    <div class="word">${wordHTML(w)}</div>
    ${w.pos?`<div class="muted pos">${esc(w.pos)}${open&&w.pl&&w.pl!=='-'?' · çoğul: die '+esc(w.pl):''}</div>`:''}
    <button class="say" data-say="${esc((w.art?w.art+' ':'')+w.de)}" aria-label="Kelimeyi dinle">Dinle</button>
    ${open?`<hr><div class="mean">${esc(w.tr)}</div>
    ${w.ex?`<p class="ex"><button class="say sm" data-say="${esc(w.ex)}" aria-label="Cümleyi dinle">Dinle</button> ${esc(w.ex)}<br><span class="muted">${esc(w.exTr)}</span></p>`:''}
    ${w.tip?`<p class="tip">${esc(w.tip)}</p>`:''}${p?.leech?'<p class="tip">Bu kart çok unutuldu (sülük). Örnek cümleyi yüksek sesle oku, kendi cümleni kur.</p>':''}`:''}
  </div>
  ${open?`<div class="rate">${['Tekrar','Zor','İyi','Kolay'].map((n,r)=>`<button data-rate="${r}" class="r${r}">${n}<small>${labs[r]}</small></button>`).join('')}</div>`
  :`<div class="rate one"><button class="main" id="show">Cevabı göster</button></div>`}`;
}
function rate(r){
  const w=v.cur?.card;if(!w||!v.cur.open)return;
  const now=Date.now(),C=conf(),before=prog(w.id),was=v.cur.q;
  const n=answer(before,r,now,C,Math.random);
  if(before?.t==='review'||was==='review')n.rv=dayOf(now,C);
  undo={id:w.id,before,item:S.items['p:'+w.id]?{...S.items['p:'+w.id]}:null};
  put('prog','p:'+w.id,n);shown++;v.cur={done:true};study();
}
function doUndo(){
  if(!undo)return;
  if(undo.before)put('prog','p:'+undo.id,undo.before);else del('p:'+undo.id);
  const w=v.cards.find(c=>c.id===undo.id);undo=null;shown=Math.max(0,shown-1);
  v.cur={card:w,q:prog(w.id)?.t==='review'?'review':prog(w.id)?'learn':'new',open:true};study();
}
function browse(){
  const cards=deckCards(v.deck),qq=(v.q||'').toLowerCase(),t=dayOf(Date.now(),conf());
  const list=(qq?cards.filter(c=>(c.de+' '+c.tr).toLowerCase().includes(qq)):cards).slice(0,200);
  const due=c=>{const p=prog(c.id);if(!p)return'yeni';if(p.t!=='review')return'öğreniliyor';return p.due<=t?'bugün':(p.due-t)+' g sonra'};
  app.innerHTML=`<div class="bar"><button data-go="overview">‹ ${esc(deckName(v.deck))}</button></div>
  <input id="q" placeholder="Ara (Almanca ya da Türkçe)" value="${esc(v.q||'')}" autocapitalize="off">
  <p class="muted">${qq?list.length+' sonuç':cards.length+' kart'}${list.length===200?' (ilk 200 gösteriliyor)':''}</p>
  <table class="list"><tbody>${list.map(c=>`<tr><td><b>${wordHTML(c)}</b><br><span class="muted">${esc(c.tr)}</span></td><td class="muted">${due(c)}</td>${c.custom?`<td><button data-edit="${esc(c.id)}">Düzenle</button></td>`:''}</tr>`).join('')}</tbody></table>`;
}
function edit(){
  const c=live('card').find(x=>x.id===v.card)||{art:'',front:'',back:'',ex:'',exTr:''},isNew=!v.card;
  app.innerHTML=`<div class="bar"><button data-go="${isNew?'overview':'browse'}">‹ Geri</button></div><h2>${isNew?'Yeni kart':'Kartı düzenle'}</h2>
  <form id="cardform"><label>Artikel<select id="f-art">${['','der','die','das'].map(a=>`<option value="${a}" ${c.art===a?'selected':''}>${a||'yok (fiil, sıfat…)'}</option>`).join('')}</select></label>
  <label>Ön yüz (Almanca)<input id="f-front" required value="${esc(c.front)}" autocapitalize="off"></label>
  <label>Arka yüz (Türkçe)<input id="f-back" required value="${esc(c.back)}"></label>
  <label>Örnek cümle<input id="f-ex" value="${esc(c.ex)}"></label>
  <label>Cümlenin çevirisi<input id="f-extr" value="${esc(c.exTr)}"></label>
  <div class="row"><button class="main">Kaydet</button>${isNew?'':'<button type="button" id="delcard">Kartı sil</button>'}</div></form>`;
}
function opts(){
  const C=conf();
  app.innerHTML=`<div class="bar"><button data-go="${v.deck?'overview':'home'}">‹ Geri</button></div><h2>Çalışma ayarları</h2>
  <p class="sub">Anki'nin varsayılan ayarları, tüm destelerde geçerli. Günlük kart sınırı yok.</p>
  <form id="optsform">
  <label>Öğrenme adımları (dakika, boşlukla)<input id="o-learn" value="${C.learn.join(' ')}"></label>
  <label>Yeniden öğrenme adımları (dakika)<input id="o-relearn" value="${C.relearn.join(' ')}"></label>
  <label>Mezuniyet aralığı (gün)<input id="o-grad" type="number" min="1" value="${C.gradIvl}"></label>
  <label>Kolay aralığı (gün)<input id="o-easy" type="number" min="1" value="${C.easyIvl}"></label>
  <div class="row"><button class="main">Kaydet</button><button type="button" id="reset">Anki varsayılanlarına dön</button></div></form>`;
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

// --- Konu anlatımı ve alıştırmalar (lessons/*.json)
const LESSONS=[['trennbar','Ayrılabilen fiiller','aufstehen → Ich stehe um 7 Uhr auf.'],['konjunktionen','Bağlaçlar','und, aber, weil, dass, deshalb…']];
const LES={};
async function getLesson(id){if(!LES[id]){const r=await fetch('lessons/'+id+'.json');if(!r.ok)throw new Error('HTTP '+r.status);LES[id]=await r.json()}return LES[id]}
const fmt=s=>esc(s).replace(/\*\*(.+?)\*\*/g,'<b>$1</b>');
const best=id=>conf().drills?.[id];
function lessons(){v={name:'lessons'};app.innerHTML=`<h1>Konu anlatımı</h1>${nav('lessons')}
  ${LESSONS.map(([id,t,d])=>`<button class="deck" data-lesson="${id}"><span class="name"><b>${t}</b><span class="muted">${esc(d)}</span></span><span class="muted">Oku ›</span></button>`).join('')}`}
function drills(){v={name:'drills'};app.innerHTML=`<h1>Alıştırmalar</h1>${nav('drills')}
  ${LESSONS.map(([id,t])=>{const b=best(id);return`<button class="deck" data-quiz="${id}"><span class="name"><b>${t}</b><span class="muted">10 soru${b?` · en iyi: ${b.best}/10`:''}</span></span><span class="muted">Başla ›</span></button>`}).join('')}
  ${soonList([['Boşluk doldurma','Cümlede eksik kelimeyi bul'],['Metin eşleştirme','Kısa metinleri doğru başlık ya da cevapla eşleştir']])}`}
function exams(){v={name:'exams'};app.innerHTML=`<h1>Sınavlar</h1>${nav('exams')}${soonList([['Goethe-Zertifikat','Lesen, Hören, Schreiben, Sprechen soru tipleri'],['ÖSD','Österreichisches Sprachdiplom soru tipleri'],['TOEFL','Reading, Listening soru tipleri']])}`}
async function lesson(){
  const id=v.lesson;let L;
  try{L=await getLesson(id)}catch(e){app.innerHTML=`<div class="bar"><button data-go="lessons">‹ Konular</button></div><p>Konu yüklenemedi: ${esc(e.message)}</p>`;return}
  const tbl=t=>`<div class="scroll"><table class="gt"><thead><tr>${t[0].map(c=>`<th>${fmt(c)}</th>`).join('')}</tr></thead><tbody>${t.slice(1).map(r=>`<tr>${r.map(c=>`<td>${fmt(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  const exs=x=>`<ul class="exl">${x.map(([de,tr])=>`<li><button class="say sm" data-say="${esc(de)}" aria-label="Dinle">Dinle</button> <span>${fmt(de)}<br><span class="muted">${fmt(tr)}</span></span></li>`).join('')}</ul>`;
  const items=id==='trennbar'
    ?`<table class="list"><tbody>${L.items.map(i=>`<tr><td><b>${esc(i.prefix)}</b>${esc(i.de.slice(i.prefix.length))}<br><span class="muted">${esc(i.tr)}</span></td><td>${esc(i.praes)}<br><span class="muted">${esc(i.exTr)} · ${esc(i.perf)}</span></td></tr>`).join('')}</tbody></table>`
    :`<table class="list"><tbody>${L.items.map(i=>`<tr><td><b>${esc(i.de)}</b><br><span class="muted">${esc(i.tr)}</span></td><td><span class="tag">${esc(i.type)}</span><br>${esc(i.ex)}<br><span class="muted">${esc(i.exTr)}</span></td></tr>`).join('')}</tbody></table>`;
  if(v.name!=='lesson'||v.lesson!==id)return;
  app.innerHTML=`<div class="bar"><button data-go="lessons">‹ Konular</button><button class="main" data-quiz="${id}">Alıştırma</button></div>
  <h2>${esc(L.title)}</h2><p class="sub">${esc(L.level)} · ${fmt(L.intro)}</p>
  <nav class="toc">${L.sections.map((s,i)=>`<a href="#s${i}">${esc(s.h)}</a>`).join('')}<a href="#liste">Liste</a></nav>
  ${L.sections.map((s,i)=>`<section id="s${i}"><h3>${esc(s.h)}</h3>${(s.p||[]).map(x=>`<p>${fmt(x)}</p>`).join('')}${s.table?tbl(s.table):''}${s.ex?exs(s.ex):''}</section>`).join('')}
  <section id="liste"><h3>${id==='trennbar'?'En sık kullanılan ayrılabilen fiiller':'En sık kullanılan bağlaçlar'}</h3>${items}</section>
  <button class="main big" data-quiz="${id}">Alıştırmaya başla (10 soru)</button>`;
}
async function quiz(){
  const Q=v.qz;let L;
  try{L=await getLesson(Q.id)}catch(e){app.innerHTML=`<div class="bar"><button data-go="drills">‹ Alıştırmalar</button></div><p>Sorular yüklenemedi: ${esc(e.message)}</p>`;return}
  if(!Q.qs){const pool=Q.only||L.exercises.map((_,i)=>i);Q.qs=shuffle(pool,Date.now()%2147483646+1).slice(0,10);Q.i=0;Q.score=0;Q.wrong=[]}
  const back=`<div class="bar"><button data-go="${Q.from||'drills'}">‹ ${Q.from==='lesson'?'Konu':'Alıştırmalar'}</button><span class="muted">${Math.min(Q.i+1,Q.qs.length)} / ${Q.qs.length}</span></div>`;
  if(Q.i>=Q.qs.length){
    const d={...(conf().drills||{})},prev=d[Q.id]?.best||0;
    if(!Q.saved&&!Q.only){d[Q.id]={best:Math.max(prev,Q.score),last:Q.score};put('cfg','cfg',{...(S.items.cfg?.data||{}),drills:d});Q.saved=1}
    app.innerHTML=back+`<div class="card"><div class="word">${Q.score} / ${Q.qs.length}</div><p>${Q.score===Q.qs.length?'Hepsi doğru, harika!':Q.score>=7?'Çok iyi. Yanlışlarına bir kez daha bak.':'Konu anlatımına göz atıp tekrar dene.'}</p>
      <div class="row">${Q.wrong.length?'<button class="main" id="qwrong">Yanlışları tekrar et</button>':''}<button id="qagain">Yeni 10 soru</button><button data-lesson="${Q.id}">Konu anlatımı</button></div></div>`;
    return;
  }
  const e=L.exercises[Q.qs[Q.i]],order=Q.order||(Q.order=shuffle([0,1,2,3],Q.qs[Q.i]+Q.i*7+1)),picked=Q.picked;
  app.innerHTML=back+`<div class="qcard"><p class="q">${fmt(e.q).replace(/___/g,'<span class="blank">___</span>')}</p>
  <div class="opts">${order.map(k=>`<button data-opt="${k}" class="${picked==null?'':k===e.a?'ok':k===picked?'bad':'dim'}" ${picked==null?'':'disabled'}>${fmt(e.opts[k])}</button>`).join('')}</div>
  ${picked!=null?`<div class="why ${picked===e.a?'ok':'bad'}"><b>${picked===e.a?'Doğru!':'Yanlış.'}</b> ${e.tr?`<span class="muted">${fmt(e.tr)}</span><br>`:''}${fmt(e.why)}</div><button class="main big" id="qnext">Devam</button>`:''}</div>`;
}
function pick(k){
  const Q=v.qz,e=LES[Q.id].exercises[Q.qs[Q.i]];if(Q.picked!=null)return;
  Q.picked=k;if(k===e.a)Q.score++;else Q.wrong.push(Q.qs[Q.i]);quiz();
}

// Almanca sesli okuma (cihazın kendi sesi)
function say(t){try{const u=new SpeechSynthesisUtterance(t);u.lang='de-DE';const de=speechSynthesis.getVoices().find(x=>x.lang?.startsWith('de'));if(de)u.voice=de;speechSynthesis.cancel();speechSynthesis.speak(u)}catch(e){toast('Bu cihazda sesli okuma yok.')}}

app.addEventListener('click',async e=>{
  const b=e.target.closest('button');if(!b)return;const ds=b.dataset;
  if(ds.say!=null){say(ds.say);return}
  if(ds.lesson){v={name:'lesson',lesson:ds.lesson};window.scrollTo(0,0);lesson();return}
  if(ds.quiz){v={name:'quiz',qz:{id:ds.quiz,from:v.name==='lesson'?'lesson':'drills'},lesson:ds.quiz};window.scrollTo(0,0);quiz();return}
  if(ds.opt!=null){pick(+ds.opt);return}
  if(b.id==='qnext'){const Q=v.qz;Q.i++;Q.picked=null;Q.order=null;window.scrollTo(0,0);quiz();return}
  if(b.id==='qwrong'){v.qz={id:v.qz.id,from:v.qz.from,only:v.qz.wrong};quiz();return}
  if(b.id==='qagain'){v.qz={id:v.qz.id,from:v.qz.from};quiz();return}
  if(ds.auth){v={name:'login',mode:ds.auth,deck:v.deck};login();return}
  if(ds.go){const keep={deck:v.deck,q:v.q,lesson:v.lesson};v={name:ds.go,...(['overview','study','browse','opts','login','lesson'].includes(ds.go)?keep:{})};if(ds.go==='study'){v.cards=null;v.cur=null;shown=0;undo=null}render()}
  else if(ds.open){v={name:'overview',deck:ds.open};render()}
  else if(ds.add){v={name:'edit',deck:v.deck};render()}
  else if(ds.edit){v={name:'edit',deck:v.deck,card:ds.edit};render()}
  else if(ds.rate)rate(+ds.rate);
  else if(b.id==='show'){v.cur.open=true;study()}
  else if(b.id==='undo')doUndo();
  else if(b.id==='delcard'){if(ds.sure){del(v.card);v={name:'browse',deck:v.deck};render()}else{ds.sure=1;b.textContent='Emin misin? Sil'}}
  else if(b.id==='deldeck'){if(ds.sure){const id=v.deck;live('card').filter(c=>c.deck===id).forEach(c=>del(c.id));del(id);v={name:'home'};render()}else{ds.sure=1;b.textContent='Tüm kartlarıyla silinsin mi? Sil'}}
  else if(b.id==='reset'){del('cfg');toast('Anki varsayılanları geri geldi.');opts()}
  else if(b.id==='syncnow'){await sync();login()}
  else if(b.id==='logout'){await sb.auth.signOut();user=null;home()}
});
app.addEventListener('change',e=>{
  const l=e.target.dataset?.mix;if(!l)return;
  const set=new Set(mixLevels());e.target.checked?set.add(l):set.delete(l);
  put('cfg','cfg',{...(S.items.cfg?.data||{}),mix:LEVELS.filter(x=>set.has(x))});overview();
});
app.addEventListener('input',e=>{if(e.target.id==='q'){v.q=e.target.value;const pos=e.target.selectionStart;browse();const q=document.getElementById('q');q.focus();q.setSelectionRange(pos,pos)}});
app.addEventListener('submit',async e=>{
  e.preventDefault();const g=i=>document.getElementById(i).value.trim();
  if(e.target.id==='newdeck'){const n=g('deckname');if(n){put('deck',rid(),null);const id=Object.keys(S.items).pop();S.items[id].data={id,name:n};save();home()}}
  if(e.target.id==='cardform'){
    const old=live('card').find(x=>x.id===v.card),id=old?.id||rid();
    put('card',id,{...(old||{id,deck:v.deck,n:live('card').filter(c=>c.deck===v.deck).length}),art:g('f-art'),front:g('f-front'),back:g('f-back'),ex:g('f-ex'),exTr:g('f-extr')});
    v={name:old?'browse':'overview',deck:v.deck};render();
  }
  if(e.target.id==='optsform'){
    const num=(i,d)=>{const x=parseInt(g(i),10);return x>=0?x:d},steps=(i,d)=>{const a=g(i).split(/[\s,]+/).map(Number).filter(x=>x>0);return a.length?a:d};
    const D=DEFAULTS;
    put('cfg','cfg',{...(S.items.cfg?.data||{}),learn:steps('o-learn',D.learn),relearn:g('o-relearn')?steps('o-relearn',D.relearn):[],gradIvl:Math.max(1,num('o-grad',D.gradIvl)),easyIvl:Math.max(1,num('o-easy',D.easyIvl))});
    toast('Kaydedildi.');v={name:v.deck?'overview':'home',deck:v.deck};render();
  }
  if(e.target.id==='authform'){
    const email=g('email'),password=document.getElementById('pw').value,up=e.target.dataset.mode==='up';
    if(up&&password!==document.getElementById('pw2').value){toast('Şifreler aynı değil.');return}
    S.email=email;save();
    const btn=e.target.querySelector('button.main');btn.disabled=true;btn.textContent=up?'Oluşturuluyor…':'Giriş yapılıyor…';
    const{data,error}=up?await sb.auth.signUp({email,password,options:{emailRedirectTo:location.origin+location.pathname}}):await sb.auth.signInWithPassword({email,password});
    if(error){btn.disabled=false;btn.textContent=up?'Hesabımı oluştur':'Giriş yap';toast(/confirm/i.test(error.message)?'Önce e-postadaki onay bağlantısına dokun.':/invalid/i.test(error.message)?'E-posta ya da şifre yanlış.':/already/i.test(error.message)?'Bu e-postayla zaten bir hesap var. Giriş yap.':error.message);return}
    if(!data.session){v={name:'login',step:'sent'};login();return}
    if(S.uid!==data.user.id){S.lastSrv=null;S.uid=data.user.id;save()}   // başka hesap: baştan çek
    user=data.user;v={name:'home'};home();sync();toast(up?'Hesabın oluşturuldu, giriş yapıldı.':'Giriş yapıldı.');
  }
});
addEventListener('keydown',e=>{
  if(v.name!=='study'||e.target.closest('input,select'))return;
  if(!v.cur?.card)return;
  if(!v.cur.open&&(e.key===' '||e.key==='Enter')){e.preventDefault();v.cur.open=true;study()}
  else if(v.cur.open&&(e.key===' '||e.key==='Enter')){e.preventDefault();rate(2)}
  else if(v.cur.open&&['1','2','3','4'].includes(e.key))rate(+e.key-1);
  else if(e.key==='z'&&(e.ctrlKey||e.metaKey))doUndo();
});

// --- Seçince çeviri: kelimeye basılı tut ya da cümle seç, altta çevirisi çıkar.
// Önce A1 sözlüğüne bakar (anında), yoksa MyMemory çeviri servisine sorar; sonuçlar cihazda saklanır.
const tl=document.createElement('div');tl.className='tl';tl.hidden=true;tl.setAttribute('role','status');document.body.append(tl);
let tlT,tlAbort,tlCache={},dict=null;
try{tlCache=JSON.parse(localStorage.getItem('tl-cache')||'{}')}catch(e){}
const tlSave=()=>{const k=Object.keys(tlCache);if(k.length>800)k.slice(0,k.length-800).forEach(x=>delete tlCache[x]);try{localStorage.setItem('tl-cache',JSON.stringify(tlCache))}catch(e){}};
const dictIdx=()=>{if(!dict){dict=new Map();for(const l in WORDS)for(const w of WORDS[l]){const k=w.de.toLowerCase();dict.set(k,w);dict.set(k.replace(/^sich /,''),w)}}return dict};
const isTurkish=t=>/[ğışİŞĞ]/.test(t)||/(^|\s)(ve|bir|bu|için|ile|ben|sen|değil|çok)(\s|$)/i.test(t);
const gLink=(t,pair)=>`https://translate.google.com/?sl=${pair.slice(0,2)}&tl=${pair.slice(3)}&text=${encodeURIComponent(t)}&op=translate`;
function tlShow(t,res,pair){
  tl.hidden=false;
  tl.innerHTML=`<div class="tl-src">${esc(t.length>120?t.slice(0,120)+'…':t)}</div><div class="tl-dst">${res}</div>
  <div class="row">${pair==='de|tr'?`<button data-say="${esc(t)}">Dinle</button>`:''}<a href="${gLink(t,pair)}" target="_blank" rel="noopener">Google Çeviri'de aç</a><button class="tl-x" aria-label="Kapat">Kapat</button></div>`;
}
function tlHide(){tl.hidden=true;tl.dataset.t='';tlAbort?.abort()}
function onSelect(){
  const sel=getSelection(),t=(sel?.toString()||'').trim().replace(/\s+/g,' ');
  if(!t){if(!tl.hidden)tlHide();return}
  const n=sel.anchorNode,el=n&&(n.nodeType===1?n:n.parentElement);
  if(t.length>500||!el||tl.contains(el)||el.closest('input,textarea,select'))return;
  if(t===tl.dataset.t)return;
  tl.dataset.t=t;
  const pair=isTurkish(t)?'tr|de':'de|tr',key=pair+'|'+t;
  const w=pair==='de|tr'&&!/\s/.test(t.replace(/^sich /i,''))&&dictIdx().get(t.toLowerCase().replace(/^[^\p{L}]+|[^\p{L}]+$/gu,''));
  if(w)return tlShow(t,`<b>${w.art?`<span class="${esc(w.art)}">${esc(w.art)}</span> `:''}${esc(w.de)}</b>${w.pl&&w.pl!=='-'?` <span class="muted">(çoğul: ${esc(w.pl)})</span>`:''} — ${esc(w.tr)}`,pair);
  if(tlCache[key])return tlShow(t,esc(tlCache[key]),pair);
  tlShow(t,'<span class="muted">Çevriliyor…</span>',pair);
  if(!navigator.onLine)return tlShow(t,'<span class="muted">İnternet yok; bu cümle henüz çevrilmedi.</span>',pair);
  tlAbort?.abort();const ac=tlAbort=new AbortController(),to=setTimeout(()=>ac.abort(),6000);
  fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(t)}&langpair=${pair}`,{signal:ac.signal})
    .then(r=>r.json()).then(j=>{
      const x=j?.responseData?.translatedText;
      if(j?.responseStatus!=200||!x||j.quotaFinished)throw new Error('quota');
      const clean=new DOMParser().parseFromString(x,'text/html').body.textContent;   // servis bazen &#39; gibi kodlar döndürür
      tlCache[key]=clean;tlSave();
      if(tl.dataset.t===t)tlShow(t,esc(clean),pair);
    }).catch(()=>{if(tl.dataset.t===t)tlShow(t,'<span class="muted">Çeviri alınamadı. "Google Çeviri\'de aç"a dokun.</span>',pair)})
    .finally(()=>clearTimeout(to));
}
document.addEventListener('selectionchange',()=>{clearTimeout(tlT);tlT=setTimeout(onSelect,300)});
tl.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.say!=null)say(b.dataset.say);if(b.classList.contains('tl-x')){getSelection()?.removeAllRanges();tlHide()}});

save();purgeOld();
loadData().then(()=>{render();if(sb)sb.auth.getSession().then(({data})=>{user=data.session?.user||null;if(user)sync();else if(v.name==='home')home()})});
if('serviceWorker' in navigator&&isSecureContext)navigator.serviceWorker.register('sw.js').catch(()=>{});
}
