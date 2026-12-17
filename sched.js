// Anki'nin klasik zamanlayıcısı (v3, SM-2 + öğrenme adımları), varsayılan ayarlarıyla.
// Tarayıcıda window.Sched olarak, Node'da require ile kullanılır.
(function (root) {
  const MIN = 60000, DAY = 86400000;
  const DEFAULTS = {
    newPerDay: Infinity, revPerDay: Infinity,   // günlük sınır yok (Anki'de 20 / 200)
    learn: [1, 10], relearn: [10],          // dakika
    gradIvl: 1, easyIvl: 4,                  // gün
    startEase: 2.5, easyBonus: 1.3, hardFactor: 1.2, ivlMod: 1, lapseMult: 0,
    minIvl: 1, maxIvl: 36500, leech: 8, learnAhead: 20, // dakika
    dayStartHour: 4,
  };

  // Anki'de gün sabah 4'te başlar.
  function dayOf(ms, conf = DEFAULTS) {
    const d = new Date(ms);
    return Math.floor((ms - d.getTimezoneOffset() * MIN - conf.dayStartHour * 3600000) / DAY);
  }

  // Anki'nin aralık bulanıklaştırması (rslib/src/scheduler/states/fuzz.rs).
  const FUZZ = [[2.5, 7, 0.15], [7, 20, 0.1], [20, Infinity, 0.05]];
  function fuzzRange(ivl) {
    if (ivl < 2.5) return [ivl, ivl];
    let delta = 1;
    for (const [a, b, f] of FUZZ) delta += f * Math.max(Math.min(ivl, b) - a, 0);
    return [Math.round(ivl - delta), Math.round(ivl + delta)];
  }
  function fuzzed(ivl, min, max, rnd) {
    let [lo, hi] = fuzzRange(ivl);
    lo = Math.max(lo, min); hi = Math.min(Math.max(hi, lo), max);
    return rnd ? lo + Math.floor(rnd() * (hi - lo + 1)) : Math.min(Math.max(Math.round(ivl), lo), hi);
  }
  const clampIvl = (x, min, conf) => Math.min(Math.max(Math.round(x), min, conf.minIvl), conf.maxIvl);

  // p: kartın durumu. Yeni kart için null.
  // { t: 'learn'|'review'|'relearn', step, due (öğrenmede ms, tekrar kartında gün), ivl, ease, reps, lapses, first, leech }
  // r: 0 Tekrar, 1 Zor, 2 İyi, 3 Kolay. rnd: rastgele sayı fonksiyonu (önizlemede verilmez, bulanıklık olmaz).
  function answer(p, r, now, conf = DEFAULTS, rnd = null) {
    const today = dayOf(now, conf);
    p = p ? { ...p } : { t: 'learn', step: 0, ivl: 0, ease: conf.startEase, reps: 0, lapses: 0, first: today };
    if (p.first == null) p.first = today;
    p.reps = (p.reps || 0) + 1;
    p.last = now;
    if (p.t === 'learn' || p.t === 'relearn') return learning(p, r, now, today, conf, rnd);
    return review(p, r, now, today, conf, rnd);
  }

  function learning(p, r, now, today, conf, rnd) {
    const steps = p.t === 'learn' ? conf.learn : conf.relearn;
    const graduate = (ivl) => { Object.assign(p, { t: 'review', step: 0, ivl, due: today + ivl }); return p; };
    if (!steps.length) return graduate(p.t === 'learn' ? conf.gradIvl : Math.max(p.ivl, conf.minIvl));
    const step = Math.min(p.step || 0, steps.length - 1);
    if (r === 0) { p.step = 0; p.due = now + steps[0] * MIN; return p; }
    if (r === 1) {
      const d = step === 0 && steps.length > 1 ? (steps[0] + steps[1]) / 2
        : steps.length === 1 ? Math.min(steps[0] * 1.5, steps[0] + 1440) : steps[step];
      p.step = step; p.due = now + d * MIN; return p;
    }
    if (r === 2) {
      if (step + 1 < steps.length) { p.step = step + 1; p.due = now + steps[step + 1] * MIN; return p; }
      return graduate(p.t === 'learn' ? fuzzed(conf.gradIvl, 1, conf.maxIvl, rnd) : Math.max(p.ivl, conf.minIvl));
    }
    return graduate(p.t === 'learn' ? fuzzed(conf.easyIvl, 1, conf.maxIvl, rnd) : Math.max(p.ivl, conf.minIvl) + 1);
  }

  function review(p, r, now, today, conf, rnd) {
    const late = Math.max(0, today - p.due), ivl = p.ivl, ease = p.ease;
    if (r === 0) {
      p.lapses = (p.lapses || 0) + 1;
      p.ease = Math.max(1.3, ease - 0.2);
      p.ivl = clampIvl(ivl * conf.lapseMult, 1, conf);
      if (p.lapses >= conf.leech && (p.lapses - conf.leech) % Math.ceil(conf.leech / 2) === 0) p.leech = true;
      if (conf.relearn.length) { p.t = 'relearn'; p.step = 0; p.due = now + conf.relearn[0] * MIN; }
      else p.due = today + p.ivl;
      return p;
    }
    const hard = clampIvl(Math.max(ivl * conf.hardFactor * conf.ivlMod, ivl + 1), 1, conf);
    const good = clampIvl(Math.max((ivl + late / 2) * ease * conf.ivlMod, hard + 1), 1, conf);
    const easy = clampIvl(Math.max((ivl + late) * ease * conf.easyBonus * conf.ivlMod, good + 1), 1, conf);
    let next;
    if (r === 1) { next = fuzzed(hard, ivl + 1, conf.maxIvl, rnd); p.ease = Math.max(1.3, ease - 0.15); }
    else if (r === 2) next = fuzzed(good, hard + 1, conf.maxIvl, rnd);
    else { next = fuzzed(easy, good + 1, conf.maxIvl, rnd); p.ease = ease + 0.15; }
    p.ivl = Math.min(next, conf.maxIvl); p.due = today + p.ivl;
    return p;
  }

  // Butonlardaki süre yazıları ("<1dk", "10dk", "1g", "4g", "1,2ay").
  function label(p, now, conf = DEFAULTS) {
    return [0, 1, 2, 3].map(r => {
      const n = answer(p, r, now, conf);
      if (n.t !== 'review') return mins((n.due - now) / MIN);
      return days(n.ivl);
    });
  }
  const mins = m => m < 1 ? '<1dk' : m < 60 ? Math.round(m) + 'dk' : m < 1440 ? +(m / 60).toFixed(1) + 'sa' : +(m / 1440).toFixed(1) + 'g';
  const days = d => d < 30 ? d + 'g' : d < 365 ? (d / 30).toFixed(1).replace('.0', '').replace('.', ',') + 'ay' : (d / 365).toFixed(1).replace('.0', '').replace('.', ',') + 'yıl';

  // Bir destenin bugünkü kuyruğu. cards: [{id, ...}] sıralı (yeni kartlar bu sırayla gelir).
  // prog(id) → durum ya da null. done: {n: bugün başlanan yeni, r: bugün yapılan tekrar}.
  function counts(cards, prog, now, conf, done) {
    const today = dayOf(now, conf), cut = now + conf.learnAhead * MIN, endOfDay = (today + 1) * DAY;
    let learn = 0, rev = 0, unseen = 0;
    for (const c of cards) {
      const p = prog(c.id);
      if (!p) { unseen++; continue; }
      if (p.t === 'review') { if (p.due <= today) rev++; }
      else if (p.due < cut || dayOf(p.due, conf) <= today) learn++;
    }
    return { neu: Math.max(0, Math.min(unseen, conf.newPerDay - (done.n || 0))), learn, rev: Math.max(0, Math.min(rev, conf.revPerDay - (done.r || 0))) };
  }

  // Sıradaki kart. shown: bu oturumda gösterilen kart sayısı (yeni/tekrar karışımı için).
  function next(cards, prog, now, conf, done, shown = 0) {
    const today = dayOf(now, conf);
    let lrn = null, ahead = null, laterToday = null, revs = [], news = [];
    const c = counts(cards, prog, now, conf, done);
    for (const card of cards) {
      const p = prog(card.id);
      if (!p) { if (news.length < c.neu) news.push(card); continue; }
      if (p.t === 'review') { if (p.due <= today) revs.push([p.due, card]); continue; }
      if (p.due <= now) { if (!lrn || p.due < prog(lrn.id).due) lrn = card; }
      else if (p.due <= now + conf.learnAhead * MIN) { if (!ahead || p.due < prog(ahead.id).due) ahead = card; }
      else if (dayOf(p.due, conf) <= today && (!laterToday || p.due < laterToday)) laterToday = p.due;
    }
    if (lrn) return { card: lrn, q: 'learn' };
    revs = revs.sort((a, b) => a[0] - b[0]).slice(0, c.rev).map(x => x[1]);
    // Yeni kartlar tekrarların arasına eşit dağıtılır (Anki: "tekrarlarla karıştır").
    if (news.length && revs.length) {
      // Yeni kart çoksa (günlük sınır yok) tekrarlar aç kalmasın: 3 yeni, 1 tekrar.
      if (news.length > revs.length) return shown % 4 === 3 ? { card: revs[0], q: 'review' } : { card: news[0], q: 'new' };
      const every = Math.floor(revs.length / news.length) + 1;
      return shown % every === every - 1 ? { card: news[0], q: 'new' } : { card: revs[0], q: 'review' };
    }
    if (revs.length) return { card: revs[0], q: 'review' };
    if (news.length) return { card: news[0], q: 'new' };
    if (ahead) return { card: ahead, q: 'learn' };
    return { card: null, wait: laterToday };
  }

  const api = { DEFAULTS, dayOf, answer, label, counts, next, fuzzRange };
  if (typeof module !== 'undefined') module.exports = api; else root.Sched = api;
})(this);
