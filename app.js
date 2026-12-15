// UI: all model text is inserted with textContent, never as HTML.
(function () {
  'use strict';
  const YS = window.YS;
  const $ = (id) => document.getElementById(id);

  // Storage can throw (private mode, quota), so every access is guarded.
  const store = {
    get(k, fallback) { try { const v = localStorage.getItem('yaadsheet.' + k); return v === null ? fallback : JSON.parse(v); } catch (e) { return fallback; } },
    set(k, v) { try { localStorage.setItem('yaadsheet.' + k, JSON.stringify(v)); return true; } catch (e) { return false; } },
    del(k) { try { localStorage.removeItem('yaadsheet.' + k); } catch (e) { /* ignore */ } }
  };

  let memoryKey = '';
  const getKey = () => store.get('key', '') || memoryKey;
  let library = store.get('library', []);
  if (!Array.isArray(library)) library = [];
  let current = null;
  let chatHistory = [];
  let tab = 'youtube';
  let controller = null;

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== '') n.textContent = text;
    return n;
  }
  function add(parent, ...kids) { kids.forEach((k) => k && parent.appendChild(k)); return parent; }
  function listOf(tag, cls, items) { return add(el(tag, cls), ...items.map((i) => el('li', '', i))); }

  function status(node, message, kind) {
    node.hidden = !message;
    node.textContent = message || '';
    node.className = 'status' + (kind ? ' ' + kind : '');
  }

  // ---------- Form ----------
  function fill(select, values, selected) {
    select.textContent = '';
    values.forEach((v) => { const o = el('option', '', v); o.value = v; select.appendChild(o); });
    if (values.includes(selected)) select.value = selected;
  }

  function chips() {
    const box = $('chips');
    box.textContent = '';
    const chosen = YS.SUBJECTS[$('subject').value];
    const topics = chosen.length ? chosen : Object.values(YS.SUBJECTS).map((t) => t[0]).filter(Boolean);
    topics.forEach((t) => {
      const b = el('button', 'chip', t);
      b.type = 'button';
      b.onclick = () => { $('topic').value = t; };
      box.appendChild(b);
    });
  }

  function setTab(name) {
    tab = name;
    document.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === name)));
    document.querySelectorAll('[data-panel]').forEach((p) => { p.hidden = p.dataset.panel !== name; });
    status($('status'), '');
  }

  function readInput() {
    const value = $(tab === 'youtube' ? 'url' : tab).value.trim();
    if (tab === 'youtube' && !YS.youtubeId(value)) return { error: 'Sahi YouTube video link daalo (youtube.com/watch?v=... ya youtu.be/...).' };
    if (tab === 'topic' && value.length < 3) return { error: 'Topic ka naam likho ya neeche se chuno.' };
    if (tab === 'text' && value.length < 40) return { error: 'Thoda aur text paste karo (kam se kam 40 characters).' };
    if (tab === 'text' && value.length > 400000) return { error: 'Text bahut bada hai. Do hisson mein banao.' };
    return { source: tab, value };
  }

  async function onGenerate(e) {
    e.preventDefault();
    if (controller) { controller.abort(); return; }
    const input = readInput();
    if (input.error) return status($('status'), input.error, 'bad');
    if (!getKey()) { openSettings(); return status($('keyStatus'), 'Pehle apni Gemini API key daalo aur Save dabao.', 'bad'); }

    const options = Object.assign(input, { subject: $('subject').value, exam: $('exam').value, depth: $('depth').value, lowRes: store.get('lowRes', true) });
    const mine = new AbortController();
    controller = mine;
    const button = $('generate');
    button.textContent = 'Cancel';
    const started = Date.now();
    const tick = () => status($('status'), 'Notes ban rahe hain... ' + Math.round((Date.now() - started) / 1000) + 's. Lambi video mein kuch minute lag sakte hain; tab band mat karo.', 'busy');
    tick();
    const timer = setInterval(tick, 1000);
    try {
      const notes = await YS.generateNotes(options, getKey(), store.get('model', YS.MODELS[0]), mine.signal);
      const entry = {
        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
        date: new Date().toISOString(), exam: options.exam,
        link: options.source === 'youtube' ? 'https://youtu.be/' + YS.youtubeId(options.value) : '',
        notes
      };
      library.unshift(entry);
      const saved = saveLibrary();
      status($('status'), '');
      show(entry);
      if (!saved) alert('Browser storage bhar gaya hai. Is note ka PDF abhi save kar lo, aur purane notes delete karo.');
    } catch (err) {
      status($('status'), err.name === 'AbortError' ? 'Cancel kar diya.' : err.message, 'bad');
    } finally {
      clearInterval(timer);
      controller = null;
      button.textContent = 'Make my notes';
    }
  }

  // ---------- Notes rendering ----------
  function diagram(d) {
    if (d.type === 'none') return null;
    const fig = el('figure', 'diagram ' + d.type);
    if (d.title) fig.appendChild(el('figcaption', '', d.title));
    if (d.type === 'table') {
      const wrap = el('div', 'scroll');
      const table = el('table');
      if (d.columns.length) add(table, add(el('thead'), add(el('tr'), ...d.columns.map((c) => el('th', '', c)))));
      const width = Math.max(d.columns.length, ...d.rows.map((r) => r.length));
      add(table, add(el('tbody'), ...d.rows.map((r) => add(el('tr'), ...Array.from({ length: width }, (_, i) => el('td', '', r[i] || ''))))));
      return add(fig, add(wrap, table));
    }
    const node = (i, tag) => add(el(tag, 'node'), el('b', '', i.label), i.detail ? el('span', '', i.detail) : null);
    if (d.type === 'tree') {
      return add(fig, node(d.items[0], 'div'), add(el('ul', 'branches'), ...d.items.slice(1).map((i) => node(i, 'li'))));
    }
    add(fig, add(el('ol', 'steps'), ...d.items.map((i) => node(i, 'li'))));
    if (d.type === 'cycle') fig.appendChild(el('p', 'loop', '↺ Phir se: ' + d.items[0].label));
    return fig;
  }

  function show(entry) {
    current = entry;
    chatHistory = [];
    $('chat').textContent = '';
    const n = entry.notes;
    const sheet = $('sheet');
    sheet.textContent = '';

    const head = el('header', 'cover');
    add(head,
      el('p', 'kicker', [entry.exam, n.subject, new Date(entry.date).toLocaleDateString('en-IN')].filter(Boolean).join('  |  ')),
      el('h1', '', n.title),
      n.bigPicture ? el('p', 'big', n.bigPicture) : null);
    if (/^https:\/\/youtu\.be\/[\w-]{11}$/.test(entry.link || '')) {
      const a = el('a', 'source', 'Source video: ' + entry.link);
      a.href = entry.link; a.target = '_blank'; a.rel = 'noopener';
      head.appendChild(a);
    }
    sheet.appendChild(head);

    n.sections.forEach((s, i) => {
      const box = el('section', 'topic c' + (i % 4));
      add(box, el('h2', '', (i + 1) + '. ' + s.heading), listOf('ul', 'points', s.points), diagram(s.diagram));
      if (s.example.question) {
        add(box, add(el('div', 'example'), el('h3', '', 'Solved example'), el('p', '', s.example.question),
          listOf('ol', '', s.example.steps), s.example.answer ? el('p', 'answer', 'Answer: ' + s.example.answer) : null));
      }
      if (s.memoryTrick) add(box, add(el('div', 'trick'), el('h3', '', 'Yaad rakhne ki trick'), el('p', '', s.memoryTrick)));
      if (s.examTip) add(box, add(el('p', 'tip'), el('b', '', 'Exam tip: '), document.createTextNode(s.examTip)));
      sheet.appendChild(box);
    });

    const extra = (title, node) => sheet.appendChild(add(el('section', 'extra'), el('h2', '', title), node));
    const defs = (pairs) => add(el('dl'), ...pairs.map(([a, b]) => add(el('div'), el('dt', '', a), el('dd', '', b))));
    if (n.formulas.length) extra('Formula sheet', defs(n.formulas.map((f) => [f.name, f.formula])));
    if (n.terms.length) extra('Key terms', defs(n.terms.map((t) => [t.term, t.meaning])));
    if (n.revision.length) extra('1 minute revision', listOf('ul', 'revise', n.revision));
    if (n.quiz.length) renderQuiz(sheet, n.quiz);
    sheet.appendChild(el('p', 'disclaimer', 'AI generated notes. Facts, figures aur dates apni book ya official source se verify karo.'));

    $('maker').hidden = true;
    $('result').hidden = false;
    document.title = n.title + ' - YaadSheet';
    window.scrollTo(0, 0);
  }

  function renderQuiz(sheet, quiz) {
    const box = el('section', 'quiz');
    const score = el('p', 'score');
    let done = 0, right = 0;
    box.appendChild(el('h2', '', 'Quiz: khud ko test karo'));
    quiz.forEach((q, qi) => {
      const item = el('div', 'q');
      item.appendChild(el('p', 'qt', (qi + 1) + '. ' + q.question));
      const why = el('p', 'why');
      why.hidden = true;
      const buttons = q.options.map((o, oi) => {
        const b = el('button', 'opt', String.fromCharCode(65 + oi) + ') ' + o);
        b.type = 'button';
        b.onclick = () => {
          buttons.forEach((x) => { x.disabled = true; });
          buttons[q.answerIndex].classList.add('right');
          if (oi === q.answerIndex) right++; else b.classList.add('wrong');
          done++;
          why.textContent = (oi === q.answerIndex ? 'Sahi! ' : 'Galat. ') + q.why;
          why.hidden = false;
          score.textContent = 'Score: ' + right + ' / ' + done + (done === quiz.length ? ' (quiz complete)' : '');
        };
        return b;
      });
      add(item, ...buttons, why);
      box.appendChild(item);
    });
    box.appendChild(score);
    // Printed PDF gets an answer key, so it can be used for self-testing on paper.
    box.appendChild(el('p', 'key-print', 'Answer key: ' + quiz.map((q, i) => (i + 1) + '-' + String.fromCharCode(65 + q.answerIndex)).join(',  ')));
    sheet.appendChild(box);
  }

  function home() {
    $('result').hidden = true;
    $('maker').hidden = false;
    document.title = 'YaadSheet: Banking exam notes';
  }

  // ---------- Doubt chat ----------
  const readImage = (file) => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve({ type: file.type, data: String(r.result).split(',')[1] });
    r.onerror = () => reject(new Error('Photo read nahi ho payi.'));
    r.readAsDataURL(file);
  });

  async function onAsk(e) {
    e.preventDefault();
    const q = $('question').value.trim();
    const files = Array.from($('photos').files);
    const chat = $('chat');
    const bubble = (cls, text) => { const b = el('p', 'msg ' + cls, text); chat.appendChild(b); return b; };
    if (!q && !files.length) return;
    if (files.length > 4) return void bubble('bad', 'Ek baar mein 4 photos tak.');
    if (files.some((f) => !/^image\/(png|jpeg|webp)$/.test(f.type) || f.size > 4 * 1024 * 1024)) return void bubble('bad', 'Sirf PNG, JPG ya WebP, har photo 4 MB se kam.');
    if (!getKey()) { openSettings(); return; }

    const entry = current;
    const text = q || 'Explain or solve what is in the photo.';
    bubble('me', text + (files.length ? ' (' + files.length + ' photo)' : ''));
    const reply = bubble('bot', 'Soch raha hoon...');
    $('askBtn').disabled = true;
    try {
      const images = await Promise.all(files.map(readImage));
      const answer = await YS.ask(entry.notes, chatHistory.slice(-8), text, images, getKey(), store.get('model', YS.MODELS[0]));
      reply.textContent = answer;
      if (current === entry) chatHistory.push({ role: 'user', text }, { role: 'model', text: answer });
      $('question').value = '';
      $('photos').value = '';
    } catch (err) {
      reply.textContent = err.message;
      reply.className = 'msg bad';
    } finally {
      $('askBtn').disabled = false;
    }
  }

  // ---------- Library ----------
  function saveLibrary() {
    $('libCount').textContent = library.length;
    return store.set('library', library);
  }

  function renderList() {
    const ul = $('list');
    const term = $('search').value.trim().toLowerCase();
    ul.textContent = '';
    const items = library.filter((x) => (x.notes.title + ' ' + x.notes.subject).toLowerCase().includes(term));
    if (!items.length) ul.appendChild(el('li', 'empty', library.length ? 'Koi match nahi.' : 'Abhi koi note nahi. Pehla note banao!'));
    items.forEach((x) => {
      const open = el('button', 'item');
      open.type = 'button';
      add(open, el('b', '', x.notes.title), el('span', '', [x.notes.subject, x.exam, new Date(x.date).toLocaleDateString('en-IN')].filter(Boolean).join(' | ')));
      open.onclick = () => { $('library').close(); show(x); };
      const del = el('button', 'ghost del', 'Delete');
      del.type = 'button';
      del.onclick = () => {
        if (!confirm('"' + x.notes.title + '" delete karein?')) return;
        library = library.filter((y) => y.id !== x.id);
        saveLibrary();
        renderList();
      };
      ul.appendChild(add(el('li'), open, del));
    });
  }

  // Validate stored or imported entries so one bad record cannot break the app.
  function validEntries(list) {
    return list.map((x) => {
      try {
        return { id: String(x.id), date: String(x.date), exam: String(x.exam || ''), link: String(x.link || ''), notes: YS.cleanNotes(x.notes) };
      } catch (e) { return null; }
    }).filter(Boolean);
  }

  function exportLibrary() {
    const a = el('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(library)], { type: 'application/json' }));
    a.download = 'yaadsheet-backup.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async function importLibrary() {
    const file = $('importFile').files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!Array.isArray(data)) throw new Error('not a list');
      const have = new Set(library.map((x) => x.id));
      const fresh = validEntries(data).filter((x) => !have.has(x.id));
      library = fresh.concat(library);
      const saved = saveLibrary();
      renderList();
      alert(fresh.length + ' notes restore hue.' + (saved ? '' : ' Storage full hai, reload par yeh chale jayenge.'));
    } catch (e) {
      alert('Yeh sahi backup file nahi hai.');
    }
    $('importFile').value = '';
  }

  // ---------- Settings ----------
  function openSettings() {
    $('key').value = getKey();
    fill($('model'), Array.from(new Set([store.get('model', YS.MODELS[0])].concat(YS.MODELS))), store.get('model', YS.MODELS[0]));
    $('lowRes').checked = store.get('lowRes', true);
    status($('keyStatus'), '');
    $('settings').showModal();
  }

  function saveSettings() {
    const key = $('key').value.trim();
    if (!key) return status($('keyStatus'), 'Key khaali hai.', 'bad');
    memoryKey = key;
    const saved = store.set('key', key);
    store.set('model', $('model').value);
    store.set('lowRes', $('lowRes').checked);
    status($('keyStatus'), saved ? 'Save ho gayi.' : 'Browser save nahi kar pa raha; key sirf is tab ke liye rahegi.', saved ? 'good' : 'bad');
    status($('status'), '');
  }

  async function testKey() {
    const key = $('key').value.trim();
    if (!key) return status($('keyStatus'), 'Pehle key paste karo.', 'bad');
    status($('keyStatus'), 'Check kar raha hoon...', 'busy');
    try {
      const models = await YS.listModels(key);
      if (!models.length) return status($('keyStatus'), 'Key chal rahi hai, par koi Gemini model nahi mila.', 'bad');
      const preferred = YS.MODELS.find((m) => models.includes(m)) || models[0];
      fill($('model'), models, models.includes($('model').value) ? $('model').value : preferred);
      status($('keyStatus'), 'Key sahi hai. ' + models.length + ' models mile. Ab Save dabao.', 'good');
    } catch (err) {
      status($('keyStatus'), err.message, 'bad');
    }
  }

  // ---------- Wire up ----------
  fill($('subject'), Object.keys(YS.SUBJECTS));
  fill($('exam'), YS.EXAMS, store.get('exam', YS.EXAMS[0]));
  chips();
  library = validEntries(library);
  $('libCount').textContent = library.length;

  document.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => setTab(b.dataset.tab); });
  $('subject').onchange = chips;
  $('exam').onchange = () => store.set('exam', $('exam').value);
  $('form').addEventListener('submit', onGenerate);
  $('askForm').addEventListener('submit', onAsk);
  $('sample').onclick = () => fetch('sample.json')
    .then((r) => { if (!r.ok) throw new Error(); return r.json(); })
    .then((d) => show({ id: 'sample', date: new Date().toISOString(), exam: 'IBPS PO', link: '', notes: YS.cleanNotes(d) }))
    .catch(() => status($('status'), 'Sample load nahi hua.', 'bad'));
  $('back').onclick = home;
  $('home').onclick = (e) => { e.preventDefault(); home(); };
  $('pdf').onclick = () => window.print();
  $('inkSaver').onchange = () => document.body.classList.toggle('ink', $('inkSaver').checked);
  $('openSettings').onclick = openSettings;
  $('saveKey').onclick = saveSettings;
  $('testKey').onclick = testKey;
  $('removeKey').onclick = () => { memoryKey = ''; store.del('key'); $('key').value = ''; status($('keyStatus'), 'Key hata di.', 'good'); };
  // Enter inside the key box should save, not close the dialog.
  $('key').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); saveSettings(); } });
  $('openLibrary').onclick = () => { $('search').value = ''; renderList(); $('library').showModal(); };
  $('search').oninput = renderList;
  $('search').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });
  $('exportBtn').onclick = exportLibrary;
  $('importFile').onchange = importLibrary;
})();
