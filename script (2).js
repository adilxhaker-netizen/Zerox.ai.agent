const $ = s => document.querySelector(s);
const TOOLS = {
  chat: '💬 AI Chat', content: '✍️ Content Writer', code: '💻 Coding Assistant', study: '📚 Study Assistant',
  math: '➗ Math Solver', business: '💡 Business Ideas', caption: '📱 Caption Generator', yttitle: '▶️ YouTube Titles',
  ytdesc: '📝 YouTube Description', story: '📖 Story Writer', prompt: '🪄 Prompt Generator', rewrite: '🔁 Text Rewriter',
  seo: '🔍 SEO Assistant', resume: '📄 Resume Writer', blog: '📰 Blog Writer', hashtag: '#️⃣ Hashtags',
  email: '✉️ Email Writer', translate: '🌐 Translator', grammar: '✅ Grammar Fix', summary: '🧾 Summarizer'
};
const STARTERS = ['Mujhe aaj ka study plan bana do', 'Write a professional leave email', '5 online business ideas batao', 'Explain AI in simple Urdu'];

let chats = [];
try { chats = JSON.parse(localStorage.getItem('zerox_chats')) || []; } catch {}
let current, controller = null, imageOn = false;

const save = () => {
  try {
    // Images are too big for browser storage, so they are not saved.
    localStorage.setItem('zerox_chats', JSON.stringify(chats.slice(0, 30), (k, v) => k === 'image' ? undefined : v));
  } catch {}
};

function newChat(mode = 'chat') {
  if (controller) controller.abort();
  current = chats.find(c => !c.messages.length);
  if (!current) chats.unshift(current = { id: Date.now(), messages: [] });
  current.mode = mode;
  render();
}

/* ---------- Markdown (all text is escaped first, so it is safe) ---------- */
const esc = s => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const inline = s => esc(s)
  .replace(/`([^`]+)`/g, '<code>$1</code>')
  .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
  .replace(/\*([^*\s][^*]*)\*/g, '<i>$1</i>')
  .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener" style="color:#00c2ff">$1</a>');

function markdown(text) {
  return text.split(/```/).map((part, i) => {
    if (i % 2) {
      const nl = part.indexOf('\n');
      const lang = part.slice(0, nl).trim() || 'code';
      return `<div class="code"><div><span>${esc(lang)}</span><button class="copy">Copy</button></div><pre><code>${esc(part.slice(nl + 1))}</code></pre></div>`;
    }
    let out = '', list = '';
    const close = () => { if (list) out += `</${list}>`; list = ''; };
    for (const line of part.split('\n')) {
      let m;
      if ((m = line.match(/^\s*([-*]|\d+\.)\s+(.*)/))) {
        const type = /\d/.test(m[1]) ? 'ol' : 'ul';
        if (list !== type) { close(); out += `<${type}>`; list = type; }
        out += `<li dir="auto">${inline(m[2])}</li>`;
        continue;
      }
      close();
      if ((m = line.match(/^#{1,6}\s+(.*)/))) out += `<h3 dir="auto">${inline(m[1])}</h3>`;
      else if (line.trim()) out += `<p dir="auto">${inline(line)}</p>`;
    }
    close();
    return out;
  }).join('');
}

const clean = t => t.replace(/\[\[FOLLOWUPS[\s\S]*$/, '').replace(/\[\[?F?O?L?L?O?W?U?P?S?$/, '').trim();

/* ---------- Rendering ---------- */
function messageEl(m, i) {
  const div = document.createElement('div');
  div.className = 'msg ' + (m.role === 'user' ? 'user' : 'ai');
  let html;
  if (m.role === 'user') html = esc(m.text);
  else if (m.image) html = `<img src="${m.image}" alt="AI generated image"><br><a href="${m.image}" download="zerox-image.png" style="color:#00c2ff">Download image</a>`;
  else html = (m.text ? markdown(clean(m.text)) : m.error ? '' : '<span class="dots"><i></i><i></i><i></i></span>') + (m.error ? `<p>⚠️ ${esc(m.error)}</p>` : '');
  div.innerHTML = `<div class="bubble" dir="auto">${html}</div>`;
  if (m.role === 'model' && !controller) {
    const bar = document.createElement('div');
    bar.className = 'actions';
    const add = (label, fn) => { const b = document.createElement('button'); b.textContent = label; b.onclick = () => fn(b); bar.append(b); };
    if (m.text) {
      add('📋 Copy', b => copy(clean(m.text), b));
      add('🔊 Speak', () => speak(clean(m.text)));
    }
    if (i === current.messages.length - 1) add('🔄 Regenerate', () => { const old = current.messages.pop(); imageOn = !!old.wasImage; $('#imageMode').classList.toggle('active', imageOn); generate(); });
    div.append(bar);
  }
  return div;
}

function render() {
  const chat = $('#chat');
  chat.innerHTML = '';
  if (!current.messages.length) {
    chat.innerHTML = '<div class="hero"><svg width="84" height="84"><use href="#logo"/></svg><h1>ZEROX AI AGENT</h1><p>Think Smarter. Create Faster.</p><small>No login • No signup • Direct access</small></div>';
  } else current.messages.forEach((m, i) => chat.append(messageEl(m, i)));
  chat.scrollTop = chat.scrollHeight;

  $('#modeName').textContent = TOOLS[current.mode];
  $('#tools').innerHTML = '';
  for (const [id, name] of Object.entries(TOOLS)) {
    const b = document.createElement('button');
    b.textContent = name;
    b.className = id === current.mode ? 'active' : '';
    b.onclick = () => { if (current.messages.length) newChat(id); else { current.mode = id; render(); } closeMenu(); $('#input').focus(); };
    $('#tools').append(b);
  }

  $('#history').innerHTML = '';
  for (const c of chats.filter(c => c.messages.length)) {
    const row = document.createElement('div');
    row.className = 'row';
    const open = document.createElement('button');
    open.textContent = c.messages[0].text.slice(0, 40);
    open.className = c === current ? 'active' : '';
    open.onclick = () => { if (controller) controller.abort(); current = c; render(); closeMenu(); };
    const del = document.createElement('button');
    del.textContent = '✕';
    del.title = 'Delete';
    del.onclick = () => {
      if (!confirm('Yeh chat delete karein?')) return;
      chats = chats.filter(x => x !== c);
      save();
      c === current ? newChat() : render();
    };
    row.append(open, del);
    $('#history').append(row);
  }

  const last = current.messages[current.messages.length - 1];
  const follow = last?.text?.match(/\[\[FOLLOWUPS:\s*([\s\S]*?)\]\]/);
  const list = !current.messages.length ? STARTERS : follow ? follow[1].split('|') : [];
  $('#suggestions').innerHTML = '';
  for (const s of list.map(x => x.trim()).filter(Boolean)) {
    const b = document.createElement('button');
    b.textContent = s;
    b.onclick = () => { $('#input').value = s; submit(); };
    $('#suggestions').append(b);
  }
  $('#send').textContent = controller ? '■' : '➤';
  $('#send').title = controller ? 'Stop generating' : 'Send';
}

/* ---------- Talking to the server ---------- */
async function generate() {
  const chat = current;
  const history = chat.messages.filter(m => m.text && !m.error).map(m => ({ role: m.role, text: m.role === 'model' ? clean(m.text) : m.text }));
  const reply = { role: 'model', text: '', wasImage: imageOn };
  chat.messages.push(reply);
  const abort = controller = new AbortController();
  render();
  const node = $('#chat').lastElementChild.firstElementChild;

  try {
    const r = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: history, mode: chat.mode, persona: $('#persona').value, image: reply.wasImage }),
      signal: abort.signal
    });
    if (!r.ok) {
      const data = await r.json().catch(() => ({}));
      throw new Error(data.error || 'Server error (' + r.status + ')');
    }
    if (reply.wasImage) {
      reply.image = (await r.json()).image;
      reply.text = 'Image tayyar hai.';
    } else {
      const reader = r.body.getReader(), decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop();
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const data = JSON.parse(line.slice(5));
          for (const p of data.candidates?.[0]?.content?.parts || []) if (p.text && !p.thought) reply.text += p.text;
        }
        if (reply.text && current === chat) {
          const box = $('#chat');
          const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
          node.innerHTML = markdown(clean(reply.text));
          if (atBottom) box.scrollTop = box.scrollHeight;
        }
      }
      if (!reply.text) reply.error = 'Koi jawab nahi mila (shayad safety filter). Sawal badal kar poochein.';
    }
  } catch (e) {
    if (e.name === 'AbortError') { if (!reply.text) reply.text = '_Stopped_'; }
    else reply.error = navigator.onLine ? e.message : 'Internet connection nahi hai.';
  }
  if (controller === abort) controller = null;
  save();
  render();
}

function submit() {
  if (controller) return;
  const text = $('#input').value.trim();
  if (!text) return;
  current.messages.push({ role: 'user', text });
  $('#input').value = '';
  resize();
  generate();
}

/* ---------- Extras ---------- */
function copy(text, button) {
  navigator.clipboard?.writeText(text).then(() => {
    const old = button.textContent;
    button.textContent = 'Copied ✓';
    setTimeout(() => button.textContent = old, 1500);
  });
}

function speak(text) {
  if (!window.speechSynthesis) return alert('Is browser mein Text-to-Speech nahi hai.');
  if (speechSynthesis.speaking) return speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/[*#`_]/g, ''));
  u.lang = /[\u0600-\u06FF]/.test(text) ? 'ur-PK' : 'en-US';
  speechSynthesis.speak(u);
}

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec;
$('#mic').onclick = () => {
  if (!Recognition) return alert('Voice input is browser mein support nahi. Chrome try karein.');
  if (rec) return rec.stop();
  const lang = prompt('Voice language: ur-PK ya en-US', 'ur-PK');
  if (!lang) return;
  rec = new Recognition();
  rec.lang = lang;
  rec.onresult = e => { $('#input').value += e.results[0][0].transcript + ' '; resize(); };
  rec.onend = () => { rec = null; $('#mic').classList.remove('active'); };
  rec.onerror = e => alert('Mic error: ' + e.error);
  rec.start();
  $('#mic').classList.add('active');
};

const resize = () => { const t = $('#input'); t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 160) + 'px'; };
const closeMenu = () => document.body.classList.remove('open');
const status = () => {
  $('#status').textContent = navigator.onLine ? '● Online' : '● Offline';
  $('#status').classList.toggle('off', !navigator.onLine);
};

$('#send').onclick = () => controller ? controller.abort() : submit();
$('#input').oninput = resize;
$('#input').onkeydown = e => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); }
};
$('#imageMode').onclick = () => {
  imageOn = !imageOn;
  $('#imageMode').classList.toggle('active', imageOn);
  $('#input').placeholder = imageOn ? 'Image describe karein…' : 'Ask anything…';
};
$('#menu').onclick = () => document.body.classList.add('open');
$('#shade').onclick = closeMenu;
$('#newChat').onclick = () => { newChat(); closeMenu(); };
$('#clear').onclick = () => {
  if (!current.messages.length || !confirm('Chat clear karein?')) return;
  if (controller) controller.abort();
  current.messages = [];
  save();
  render();
};
$('#export').onclick = () => {
  if (!current.messages.length) return alert('Chat khali hai.');
  const text = current.messages.map(m => (m.role === 'user' ? 'You: ' : 'ZEROX AI: ') + (m.error || clean(m.text))).join('\n\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/plain' }));
  a.download = 'zerox-chat.txt';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
$('#chat').onclick = e => {
  if (e.target.classList.contains('copy')) copy(e.target.closest('.code').querySelector('pre').textContent, e.target);
};
addEventListener('online', status);
addEventListener('offline', status);
status();
newChat();
