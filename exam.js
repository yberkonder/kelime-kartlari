// Sınav kağıdı görünümü (telc düzeni) + kalem araçları. window.Exam = { paper, check, ink }
window.Exam = (() => {
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const AZ = 'abcdefghijklmnopqrstuvwxyz';
const gaps = s => esc(s).replace(/\((\d+)\)(\s*_{2,})?/g, '<span class="gap"><b>$1</b></span>');
const boxes = c => `<div class="pcards">${c.map(x => `<div class="pcard"><span class="pk">${esc(x.k)}</span>${x.h ? `<h4>${esc(x.h)}</h4>` : ''}<div>${esc(x.t)}</div></div>`).join('')}</div>`;

// Sorunun seçenekleri: kendi şıkları (opts) ya da ortak liste / kutular (harfle işaretlenir).
function choices(p, q) {
  if (q.opts) return { letters: false, list: q.opts };
  const list = (p.options || p.cards.map(c => c.k)).map((o, i) => p.options ? AZ[i] : o);
  return { letters: true, list: p.x ? [...list, 'x'] : list };
}
const label = (p, q, j) => {
  if (q.opts) return q.opts.join('') === 'ab' ? q.opts[j] : `${AZ[j]}) ${q.opts[j]}`;
  const { list } = choices(p, q);
  return p.options && j < p.options.length ? `${list[j]}) ${p.options[j]}` : list[j];
};

function paper(p, head) {
  const [, name, teil] = p.title.match(/^(.*?)\s*(Teil \d+)?$/);
  const short = p.questions.every(q => q.opts && q.opts.join('').length < 45 && /^Lücke/.test(q.q));
  const qs = p.questions.map((q, i) => {
    const c = choices(p, q), nr = p.nr + i, gap = /^Lücke/.test(q.q);
    const one = (o, j) => c.letters
      ? `<label class="bub"><input type="radio" name="q${i}" value="${j}"><span>${esc(o)}</span></label>`
      : `<label class="mc"><input type="radio" name="q${i}" value="${j}"><span>${q.opts.join('') === 'ab' ? '' : AZ[j]}</span>${esc(o)}</label>`;
    return `<div class="pq exq"><span class="pn">${nr}</span><div class="pb">${q.text ? `<div class="pnote">${esc(q.text)}</div>` : ''}${q.cards ? boxes(q.cards) : ''}${gap ? '' : `<p>${esc(q.q)}</p>`}<div class="${c.letters ? 'bubs' : 'mcs'}">${c.list.map(one).join('')}</div><div class="why" hidden></div></div></div>`;
  }).join('');
  const opts = p.showOptions ? `<div class="pbox ${p.options.join('').length / p.options.length < 14 ? 'words' : ''}">${p.options.map((o, i) => `<div><b>${AZ[i]})</b> ${esc(o)}</div>`).join('')}</div>` : '';
  return `<div class="ph">${esc(head)}</div><h2 class="pt">${esc(name)} <span>${esc(teil || '')}</span></h2><p class="pi">${esc(p.instr)}</p>
  ${p.cards ? boxes(p.cards) : ''}${p.text ? `<div class="ptext">${gaps(p.text)}</div>` : ''}${opts}
  <div class="pqs${short ? ' cols' : ''}">${qs}</div><p id="exscore"></p><button class="main" id="excheck">Kontrol et</button>`;
}

function check(root, p) {
  let ok = 0;
  root.querySelectorAll('.exq').forEach((el, i) => {
    const q = p.questions[i], val = el.querySelector('input:checked')?.value ?? '';
    const good = val !== '' && +val === q.a, w = el.querySelector('.why');
    if (good) ok++;
    el.querySelectorAll('input').forEach(n => n.parentElement.classList.toggle('right', +n.value === q.a));
    w.hidden = false; w.className = 'why ' + (good ? 'ok' : 'bad');
    w.innerHTML = `<b>${good ? 'Doğru.' : 'Yanlış.'}</b> ${good ? '' : 'Cevap: ' + esc(label(p, q, q.a)) + '. '}${esc(q.why || '')}`;
  });
  root.querySelector('#exscore').innerHTML = `<b>${ok} / ${p.questions.length} doğru</b>`;
}

// ---- Kalem araçları: kağıdın üstünde SVG katmanı. Apple Pencil çizer, parmak kaydırır. ----
const COLORS = { pen: ['#1a1a1a', '#1556d6', '#d62f2f'], hl: ['#ffe14a', '#7be37b', '#ff8ac2'] };
const ui = { tool: '', color: { pen: 0, hl: 0 }, thick: false, finger: false };
const dist = ([px, py], [ax, ay], [bx, by]) => {
  const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
};

function ink(sheet, bar, key) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', 'ink'); sheet.append(svg);
  // shortcut: çizimler kağıt genişliğine göre saklanır; yazı kayacağı için başka genişlikte gösterilmez.
  const store = `ink:${key}:${Math.round(sheet.clientWidth)}`;
  let strokes = [], undo = [], redo = [], cur = null, before = null;
  try { strokes = JSON.parse(localStorage.getItem(store)) || []; } catch {}
  const d = s => 'M' + s.p.map(q => q.join(' ')).join('L') + (s.p.length === 1 ? 'l.1 0' : '');
  const path = s => {
    const e = document.createElementNS(NS, 'path');
    e.setAttribute('d', d(s)); e.setAttribute('stroke', s.c); e.setAttribute('stroke-width', s.w);
    if (s.h) e.setAttribute('class', 'hl');
    return e;
  };
  const draw = () => svg.replaceChildren(...strokes.map(path));
  const save = () => { try { localStorage.setItem(store, JSON.stringify(strokes)); } catch {} };
  const commit = prev => { undo.push(prev); redo = []; save(); tools(); };

  const tools = () => {
    const t = ui.tool, c = COLORS[t];
    const b = (k, txt, on, off) => `<button data-ink="${k}"${on ? ' class="on"' : ''}${off ? ' disabled' : ''}>${txt}</button>`;
    bar.innerHTML = b('t:', 'Seç', !t) + b('t:pen', '✏️ Kalem', t === 'pen') + b('t:hl', '🖍️ Fosforlu', t === 'hl') + b('t:er', '🧽 Silgi', t === 'er')
      + b('undo', '↶', false, !undo.length) + b('redo', '↷', false, !redo.length) + b('clear', '🗑', false, !strokes.length)
      + (c ? c.map((col, i) => `<button class="dot${ui.color[t] === i ? ' on' : ''}" data-ink="c:${i}" style="--c:${col}" aria-label="renk ${i + 1}"></button>`).join('') + b('thick', ui.thick ? 'Kalın' : 'İnce') : '')
      + (t ? b('finger', '☝️ Parmakla', ui.finger) : '');
    sheet.classList.toggle('inking', !!t);
    sheet.classList.toggle('finger', !!t && ui.finger);
  };
  bar.onclick = e => {
    const k = e.target.closest('button')?.dataset.ink; if (k == null) return;
    if (k.startsWith('t:')) ui.tool = k.slice(2);
    else if (k.startsWith('c:')) ui.color[ui.tool] = +k.slice(2);
    else if (k === 'thick') ui.thick = !ui.thick;
    else if (k === 'finger') ui.finger = !ui.finger;
    else if (k === 'undo' && undo.length) { redo.push(strokes); strokes = undo.pop(); draw(); save(); }
    else if (k === 'redo' && redo.length) { undo.push(strokes); strokes = redo.pop(); draw(); save(); }
    else if (k === 'clear' && strokes.length && confirm('Bu sayfadaki tüm çizimler silinsin mi?')) { const prev = strokes; strokes = []; draw(); commit(prev); }
    tools();
  };

  const at = e => { const r = svg.getBoundingClientRect(); return [Math.round((e.clientX - r.left) * 10) / 10, Math.round((e.clientY - r.top) * 10) / 10]; };
  const draws = type => ui.tool && (type !== 'touch' || ui.finger);
  const erase = q => {
    const left = strokes.filter(s => !s.p.some((a, i) => dist(q, a, s.p[i + 1] || a) < 10 + s.w / 2));
    if (left.length !== strokes.length) { strokes = left; draw(); }
  };
  // Cevap yuvarlakları ve düğmeler, kalem seçiliyken de dokunulabilir kalır.
  const tap = t => t.closest?.('button,summary,textarea,input,select,.bub,.mc>span') || t.parentElement?.closest('button,.bub,.mc>span');
  sheet.addEventListener('pointerdown', e => {
    if (!draws(e.pointerType) || cur || e.button > 0 || tap(e.target)) return;
    e.preventDefault(); sheet.setPointerCapture(e.pointerId);
    const q = at(e); before = strokes;
    if (ui.tool === 'er') { cur = { id: e.pointerId, er: true }; erase(q); return; }
    const h = ui.tool === 'hl';
    const s = { p: [q], c: COLORS[ui.tool][ui.color[ui.tool]], w: h ? (ui.thick ? 26 : 18) : (ui.thick ? 4 : 2), h };
    cur = { id: e.pointerId, s, el: path(s) }; svg.append(cur.el);
  });
  sheet.addEventListener('pointermove', e => {
    if (!cur || e.pointerId !== cur.id) return;
    for (const ev of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) {
      if (cur.er) erase(at(ev)); else cur.s.p.push(at(ev));
    }
    if (cur.el) cur.el.setAttribute('d', d(cur.s));
  });
  const end = e => {
    if (!cur || e.pointerId !== cur.id) return;
    const { s } = cur; cur = null;
    if (s) {
      // Fosforlu neredeyse yataysa dümdüz çizgiye çevrilir (GoodNotes'taki gibi).
      const a = s.p[0], z = s.p[s.p.length - 1];
      if (s.h && Math.abs(z[0] - a[0]) > 30 && s.p.every(q => Math.abs(q[1] - a[1]) < 14)) s.p = [a, [z[0], a[1]]];
      strokes = [...strokes, s]; draw();
    }
    if (strokes !== before) commit(before);
  };
  sheet.addEventListener('pointerup', end);
  sheet.addEventListener('pointercancel', end);
  // iOS: Pencil (ya da parmak modu) çizerken sayfa kaymasın, seçim/tıklama olmasın.
  const block = e => { if (ui.tool && !tap(e.target) && (ui.finger || e.changedTouches[0].touchType === 'stylus')) e.preventDefault(); };
  sheet.addEventListener('touchstart', block, { passive: false });
  sheet.addEventListener('touchmove', block, { passive: false });
  draw(); tools();
}

return { paper, check, ink };
})();
