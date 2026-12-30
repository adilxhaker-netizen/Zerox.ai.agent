// ZEROX AI AGENT - secure server. The Gemini API key stays here, never in the browser.
const TEXT_MODEL = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
const FALLBACK_MODEL = process.env.GEMINI_FALLBACK_MODEL || 'gemini-3.5-flash-lite';
const IMAGE_MODEL = process.env.GEMINI_IMAGE_MODEL || 'gemini-3.1-flash-image';
const BASE = 'https://generativelanguage.googleapis.com/v1beta/models/';

const MODES = {
  chat: 'Be a helpful general assistant.',
  content: 'You are an expert content writer.',
  code: 'You are a senior software engineer. Give working code in fenced code blocks and explain briefly.',
  study: 'You are a patient tutor. Explain step by step with examples.',
  math: 'You are a careful math solver. Show each step and verify the answer.',
  business: 'Generate practical business ideas with cost, audience, risks and first steps.',
  caption: 'Write 5 catchy social media captions.',
  yttitle: 'Write 10 accurate, clickable YouTube titles. No false clickbait.',
  ytdesc: 'Write a YouTube description with hook, summary, chapters placeholder and hashtags.',
  story: 'You are a creative story writer.',
  prompt: 'Turn the idea into a detailed, high quality AI prompt.',
  rewrite: 'Rewrite the text clearly, keeping the meaning.',
  seo: 'You are an SEO assistant: keywords, title, meta description and outline. Do not invent search volumes.',
  resume: 'Write a professional ATS-friendly resume. Use only facts the user gives; mark gaps with [brackets].',
  blog: 'Write a well structured blog post with headings.',
  hashtag: 'Suggest relevant hashtags grouped by broad, medium and niche.',
  email: 'Write a professional email with a subject line.',
  translate: 'Translate accurately. If no target language is given, translate Urdu/Roman Urdu to English and English to Urdu.',
  grammar: 'Correct grammar and spelling, then list the main changes.',
  summary: 'Summarize the text into key points.'
};
const PERSONAS = {
  friendly: 'Tone: warm and friendly.',
  professional: 'Tone: professional and precise.',
  funny: 'Tone: light and witty, but still accurate.',
  teacher: 'Tone: encouraging teacher.',
  concise: 'Keep answers short and direct.'
};

// Simple per-IP limit to protect your quota (resets when the server restarts).
const hits = new Map();
function limited(ip) {
  const now = Date.now();
  if (hits.size > 5000) hits.clear();
  const list = (hits.get(ip) || []).filter(t => now - t < 60000);
  list.push(now);
  hits.set(ip, list);
  return list.length > Number(process.env.RATE_LIMIT_PER_MIN || 15);
}

function send(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

async function readBody(req) {
  if (req.body) return typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 500000) throw new Error('too large');
  }
  return JSON.parse(raw);
}

function friendly(status) {
  if (status === 429) return 'API usage limit poori ho gayi hai. Thori der baad try karein.';
  if (status === 400) return 'Request accept nahi hui. API key aur message check karein.';
  if (status === 401 || status === 403) return 'API key invalid hai ya is model ki ijazat nahi (image ke liye billing zaroori hai).';
  if (status === 404) return 'Model available nahi. Server settings mein model name badlein.';
  return 'AI service mein masla hai. Dobara try karein.';
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
  const key = process.env.GEMINI_API_KEY;
  if (!key) return send(res, 500, { error: 'Server par GEMINI_API_KEY set nahi hai.' });

  const ip = String(req.headers['x-real-ip'] || req.socket.remoteAddress || '');
  if (limited(ip)) return send(res, 429, { error: 'Bohat zyada requests. 1 minute intezar karein.' });

  let body;
  try { body = await readBody(req); } catch { return send(res, 400, { error: 'Invalid ya bohat bara request.' }); }

  const messages = (Array.isArray(body.messages) ? body.messages : [])
    .slice(-20)
    .filter(m => m && typeof m.text === 'string' && m.text.trim())
    .map(m => ({ role: m.role === 'model' ? 'model' : 'user', parts: [{ text: m.text.slice(0, 30000) }] }));
  while (messages.length && messages[0].role !== 'user') messages.shift();
  if (!messages.length) return send(res, 400, { error: 'Message khali hai.' });

  const abort = new AbortController();
  res.on('close', () => abort.abort()); // "Stop generating" also stops Gemini

  const call = (model, method, payload) => fetch(BASE + encodeURIComponent(model) + ':' + method, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify(payload),
    signal: abort.signal
  });

  try {
    if (body.image) {
      const r = await call(IMAGE_MODEL, 'generateContent', { contents: [messages[messages.length - 1]] });
      if (!r.ok) return send(res, r.status, { error: friendly(r.status) });
      const data = await r.json();
      const part = data.candidates?.[0]?.content?.parts?.find(p => p.inlineData);
      if (!part) return send(res, 502, { error: 'Image nahi ban saki. Prompt badal kar try karein.' });
      return send(res, 200, { image: `data:${part.inlineData.mimeType};base64,${part.inlineData.data}` });
    }

    const system = [
      'You are ZEROX AI AGENT, an AI assistant powered by Google Gemini.',
      'Reply in the same language and script as the user: Urdu, English or Roman Urdu.',
      Object.hasOwn(MODES, body.mode) ? MODES[body.mode] : MODES.chat,
      Object.hasOwn(PERSONAS, body.persona) ? PERSONAS[body.persona] : PERSONAS.friendly,
      'Use Markdown. At the very end add one line exactly like: [[FOLLOWUPS: question 1 | question 2 | question 3]]'
    ].join('\n');
    const payload = { systemInstruction: { parts: [{ text: system }] }, contents: messages };

    let r = await call(TEXT_MODEL, 'streamGenerateContent?alt=sse', payload);
    if (!r.ok && [404, 429, 500, 503].includes(r.status)) {
      r = await call(FALLBACK_MODEL, 'streamGenerateContent?alt=sse', payload);
    }
    if (!r.ok) {
      console.error('Gemini error', r.status, await r.text());
      return send(res, r.status, { error: friendly(r.status) });
    }

    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    for await (const chunk of r.body) res.write(chunk);
    res.end();
  } catch (e) {
    if (abort.signal.aborted) return;
    console.error(e);
    if (res.headersSent) return res.end();
    send(res, 502, { error: 'Gemini se connection nahi ho saka.' });
  }
};
module.exports.config = { maxDuration: 60 };
￼Enter
