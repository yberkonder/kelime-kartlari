// Kelime Kartları — Scriptable widget'ı (Ana Ekran ve Kilit Ekranı)
// İlk kez Scriptable içinde ▶ ile çalıştır: e-posta ve şifreni sorar, bir kez giriş yapar.
// Şifren saklanmaz; telefonun anahtar zincirinde sadece oturum anahtarı tutulur.
const SITE = "https://yberkonder.github.io/kelime-kartlari/";
const KC = "kelime-kartlari-oturum";
const DAY = 86400000, MIN = 60000;

// Uygulamanın kullandığı Supabase adresi ve herkese açık anahtar, sitenin config.js dosyasından okunur.
async function siteConfig() {
  const js = await new Request(SITE + "config.js").loadString();
  const url = (js.match(/supabaseUrl:\s*"([^"]+)"/) || [])[1];
  const key = (js.match(/supabaseAnonKey:\s*"([^"]+)"/) || [])[1];
  if (!url || !key) throw new Error("Sitede Supabase ayarı bulunamadı.");
  return { url, key };
}

async function auth(cfg, body, grant) {
  const r = new Request(`${cfg.url}/auth/v1/token?grant_type=${grant}`);
  r.method = "POST";
  r.headers = { apikey: cfg.key, "Content-Type": "application/json" };
  r.body = JSON.stringify(body);
  const j = await r.loadJSON();
  if (!j.access_token) throw new Error(j.error_description || j.msg || j.error || "Giriş yapılamadı.");
  const s = { access: j.access_token, refresh: j.refresh_token, exp: Date.now() + (j.expires_in - 60) * 1000 };
  Keychain.set(KC, JSON.stringify(s));
  return s;
}

async function session(cfg) {
  if (!Keychain.contains(KC)) return null;
  const s = JSON.parse(Keychain.get(KC));
  if (Date.now() < s.exp) return s;
  return auth(cfg, { refresh_token: s.refresh }, "refresh_token");
}

async function login(cfg) {
  const a = new Alert();
  a.title = "Kelime Kartları";
  a.message = "Uygulamadaki hesabınla giriş yap. Şifren saklanmaz.";
  a.addTextField("E-posta");
  a.addSecureTextField("Şifre");
  a.addAction("Giriş yap");
  a.addCancelAction("Vazgeç");
  if (await a.presentAlert() === -1) return null;
  return auth(cfg, { email: a.textFieldValue(0).trim(), password: a.textFieldValue(1) }, "password");
}

// İlerleme kayıtları (kind = prog), sayfa sayfa.
async function progress(cfg, s) {
  const out = {};
  for (let from = 0; ; from += 1000) {
    const r = new Request(`${cfg.url}/rest/v1/items?select=id,data,del&kind=eq.prog&order=id`);
    r.headers = { apikey: cfg.key, Authorization: "Bearer " + s.access, Range: `${from}-${from + 999}` };
    const rows = await r.loadJSON();
    if (!Array.isArray(rows)) throw new Error(rows.message || "İlerleme okunamadı.");
    for (const x of rows) if (!x.del) out[x.id.slice(2)] = x.data;
    if (rows.length < 1000) break;
  }
  return out;
}

// Kelime listeleri: günde bir kez indirilir, arada telefonda saklanır.
async function words() {
  const fm = FileManager.local(), path = fm.joinPath(fm.cacheDirectory(), "kelime-kartlari-words.json");
  if (fm.fileExists(path) && Date.now() - fm.modificationDate(path).getTime() < DAY) return JSON.parse(fm.readString(path));
  try {
    const idx = await new Request(SITE + "data/index.json").loadJSON();
    const all = [];
    for (const l of Object.keys(idx)) all.push(...await new Request(SITE + "data/" + l + ".json").loadJSON());
    fm.writeString(path, JSON.stringify(all));
    return all;
  } catch (e) {
    if (fm.fileExists(path)) return JSON.parse(fm.readString(path));
    throw e;
  }
}

// Anki günü sabah 4'te başlar (uygulamayla aynı hesap).
const dayOf = ms => Math.floor((ms - new Date(ms).getTimezoneOffset() * MIN - 4 * 3600000) / DAY);

function summary(list, prog, now) {
  const today = dayOf(now);
  let learn = 0, rev = 0, neu = 0, lrnNext = null, revNext = null, newNext = null;
  for (const w of list) {
    const p = prog[w.id];
    if (!p) { neu++; if (!newNext) newNext = w; continue; }
    if (p.t === "review") {
      if (p.due <= today) { rev++; if (!revNext || p.due < prog[revNext.id].due) revNext = w; }
    } else if (p.due < now + 20 * MIN || dayOf(p.due) <= today) {
      learn++; if (p.due <= now && (!lrnNext || p.due < prog[lrnNext.id].due)) lrnNext = w;
    }
  }
  const next = lrnNext || revNext || newNext;
  const upcoming = list.filter(w => { const p = prog[w.id]; return w !== next && p && (p.t === "review" ? p.due <= today : dayOf(p.due) <= today); }).slice(0, 4);
  return { learn, rev, neu, due: learn + rev, next, upcoming };
}

// --- Görünüm
const C = {
  bg: Color.dynamic(new Color("#ffffff"), new Color("#1c1e22")),
  ink: Color.dynamic(new Color("#121316"), new Color("#f2f3f5")),
  gray: Color.dynamic(new Color("#5d626b"), new Color("#a3a8b2")),
  neu: Color.dynamic(new Color("#1f5fd1"), new Color("#7fa8ff")),
  lrn: Color.dynamic(new Color("#c0392b"), new Color("#ff8a7a")),
  rev: Color.dynamic(new Color("#1e7b4f"), new Color("#6fd9a3")),
  der: Color.dynamic(new Color("#1f4fb8"), new Color("#8fb0ff")),
  die: Color.dynamic(new Color("#b8323a"), new Color("#ff8a8f")),
  das: Color.dynamic(new Color("#1e7b4f"), new Color("#6fd9a3")),
};
const txt = (stack, s, size, weight, color, lines = 1) => {
  const t = stack.addText(String(s));
  t.font = weight === "bold" ? Font.boldSystemFont(size) : weight === "semibold" ? Font.semiboldSystemFont(size) : Font.systemFont(size);
  t.textColor = color; t.lineLimit = lines; t.minimumScaleFactor = 0.7;
  return t;
};
function word(stack, w, size) {
  const row = stack.addStack(); row.centerAlignContent();
  if (w.art) { txt(row, w.art + " ", size, "bold", C[w.art] || C.ink); }
  txt(row, w.de, size, "bold", C.ink);
}
function countsRow(stack, s, size) {
  const row = stack.addStack(); row.spacing = 10;
  for (const [n, c, label] of [[s.neu, C.neu, "yeni"], [s.learn, C.lrn, "öğren."], [s.rev, C.rev, "tekrar"]]) {
    const col = row.addStack(); col.layoutVertically();
    txt(col, n, size, "bold", c); txt(col, label, 11, "", C.gray);
  }
}

function build(fam, s, err) {
  const w = new ListWidget();
  w.url = SITE;
  w.refreshAfterDate = new Date(Date.now() + 30 * MIN);
  const lock = fam && fam.startsWith("accessory");
  if (!lock) { w.backgroundColor = C.bg; w.setPadding(14, 16, 14, 16); }

  if (err) {
    if (fam === "accessoryInline") { w.addText("Kartlar: " + err); return w; }
    txt(w, "Kelime Kartları", 13, "semibold", lock ? Color.white() : C.gray);
    txt(w, err, lock ? 12 : 14, "", lock ? Color.white() : C.ink, 4);
    return w;
  }
  const next = s.next;
  if (fam === "accessoryInline") { w.addText(s.due ? `Almanca: ${s.due} kart bekliyor` : `Almanca: ${s.neu} yeni kart`); return w; }
  if (fam === "accessoryCircular") {
    w.addAccessoryWidgetBackground = true;
    const big = w.addText(String(s.due || s.neu)); big.font = Font.boldRoundedSystemFont(20); big.centerAlignText(); big.minimumScaleFactor = 0.5;
    const l = w.addText(s.due ? "kart" : "yeni"); l.font = Font.systemFont(10); l.centerAlignText();
    return w;
  }
  if (fam === "accessoryRectangular") {
    const h = w.addText(s.due ? `Almanca · ${s.due} kart bekliyor` : "Almanca · tekrar yok"); h.font = Font.semiboldSystemFont(13);
    if (next) { const t = w.addText((next.art ? next.art + " " : "") + next.de); t.font = Font.boldSystemFont(16); t.minimumScaleFactor = 0.6; }
    const n = w.addText(`${s.neu} yeni kart`); n.font = Font.systemFont(12); n.textOpacity = 0.7;
    return w;
  }

  txt(w, "Almanca", 13, "semibold", C.gray);
  if (fam === "small") {
    w.addSpacer(2);
    txt(w, s.due, 40, "bold", s.due ? C.lrn : C.rev);
    txt(w, s.due ? "kart bekliyor" : "tekrar yok", 13, "", C.gray);
    w.addSpacer();
    txt(w, `+${s.neu} yeni`, 13, "semibold", C.neu);
    return w;
  }
  w.addSpacer(6);
  countsRow(w, s, fam === "large" ? 26 : 22);
  w.addSpacer(8);
  if (next) {
    txt(w, "Sıradaki", 12, "", C.gray);
    word(w, next, fam === "large" ? 24 : 20);
    txt(w, next.tr, 13, "", C.gray);
  }
  if (fam === "large" && s.upcoming.length) {
    w.addSpacer(10);
    txt(w, "Bugün sırada", 12, "", C.gray);
    for (const u of s.upcoming) { w.addSpacer(3); word(w, u, 15); }
  }
  w.addSpacer();
  return w;
}

// --- Çalıştır
let s = null, err = null;
try {
  const cfg = await siteConfig();
  let sess = await session(cfg);
  if (!sess && !config.runsInWidget) sess = await login(cfg);
  if (!sess) err = "Scriptable uygulamasında bu betiği bir kez ▶ ile çalıştırıp giriş yap.";
  else {
    const [list, prog] = await Promise.all([words(), progress(cfg, sess)]);
    s = summary(list, prog, Date.now());
  }
} catch (e) {
  err = /Invalid login|invalid_grant/i.test(e.message) ? "E-posta ya da şifre yanlış." : e.message;
  if (/refresh|Already Used|invalid_grant/i.test(e.message)) Keychain.remove(KC);
}

const widget = build(config.widgetFamily, s, err);
if (config.runsInWidget) Script.setWidget(widget);
else {
  if (s) { const a = new Alert(); a.title = "Hazır"; a.message = `Giriş yapıldı. Şu an ${s.due} kart bekliyor, ${s.neu} yeni kart var.\nŞimdi widget'ı Ana Ekran'a ya da Kilit Ekranı'na ekleyebilirsin.`; a.addAction("Tamam"); await a.present(); }
  await widget.presentMedium();
}
Script.complete();
