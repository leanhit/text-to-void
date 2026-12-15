const http = require('http');
const fs = require('fs');
const path = require('path');
const { MsEdgeTTS, OUTPUT_FORMAT } = require('msedge-tts');

const PORT = process.env.PORT || 3000;
const FORMAT = OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3;
const VISIT_COUNT_FILE = process.env.VISIT_COUNT_FILE || path.join(__dirname, 'visit-count.json');
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const MAX_TTS_TEXT_LENGTH = 500000;
const MAX_CONCURRENT_TTS = 3;
const MAX_TTS_QUEUE = 8;
const TTS_BUSY_RETRY_AFTER = '5';
let activeTts = 0;
const ttsQueue = [];

function acquireTtsSlot(res) {
  return new Promise((resolve, reject) => {
    const waiter = {
      grant: () => {
        res.off('close', waiter.cancel);
        if (res.destroyed) {
          releaseTtsSlot();
          reject(new Error('TTS cancelled'));
          return;
        }
        resolve();
      },
      cancel: () => {
        const index = ttsQueue.indexOf(waiter);
        if (index < 0) return;
        ttsQueue.splice(index, 1);
        res.off('close', waiter.cancel);
        reject(new Error('TTS cancelled'));
      },
    };
    if (activeTts < MAX_CONCURRENT_TTS) {
      activeTts++;
      waiter.grant();
      return;
    }
    if (ttsQueue.length >= MAX_TTS_QUEUE) {
      reject(new Error('TTS busy'));
      return;
    }
    res.once('close', waiter.cancel);
    ttsQueue.push(waiter);
  });
}

function releaseTtsSlot() {
  activeTts--;
  const next = ttsQueue.shift();
  if (next) {
    activeTts++;
    next.grant();
  }
}
let visitCount = 0;
let visitWriteQueue = Promise.resolve();

async function loadVisitCount() {
  try {
    const data = JSON.parse(await fs.promises.readFile(VISIT_COUNT_FILE, 'utf8'));
    if (!Number.isSafeInteger(data.count) || data.count < 0) {
      throw new Error('Invalid visit count data');
    }
    return data.count;
  } catch (e) {
    if (e.code === 'ENOENT') return 0;
    throw e;
  }
}

function recordVisit() {
  let count;
  const write = visitWriteQueue.then(async () => {
    count = visitCount + 1;
    const tempPath = VISIT_COUNT_FILE + '.tmp';
    await fs.promises.writeFile(tempPath, JSON.stringify({ count }) + '\n', 'utf8');
    await fs.promises.rename(tempPath, VISIT_COUNT_FILE);
    visitCount = count;
    return count;
  });
  visitWriteQueue = write.catch(() => {});
  return write;
}

// Tách văn bản thành các đoạn nhỏ tại ranh giới câu
function splitText(text, maxLen = 1800) {
  const chunks = [];
  let rest = text.trim();
  while (rest.length > maxLen) {
    let cut = rest.lastIndexOf('.', maxLen);
    if (cut < maxLen * 0.5) cut = rest.lastIndexOf('!', maxLen);
    if (cut < maxLen * 0.5) cut = rest.lastIndexOf('?', maxLen);
    if (cut < maxLen * 0.5) cut = rest.lastIndexOf('\n', maxLen);
    if (cut < 50) cut = maxLen - 1;
    chunks.push(rest.slice(0, cut + 1));
    rest = rest.slice(cut + 1).trim();
  }
  if (rest) chunks.push(rest);
  return chunks;
}

function synthChunk(tts, text, prosody) {
  return new Promise((resolve, reject) => {
    const { audioStream } = tts.toStream(text, prosody);
    const parts = [];
    audioStream.on('data', c => parts.push(c));
    audioStream.on('end', () => resolve(Buffer.concat(parts)));
    audioStream.on('error', reject);
  });
}

// Kết nối Edge TTS dùng lại, cache theo từng giọng — bắt tay WS rất chậm
// nên mỗi giọng chỉ tạo kết nối 1 lần rồi tái sử dụng
const edgeMap = new Map(); // voice -> MsEdgeTTS
const edgeLocks = new Map(); // voice -> Promise (serialize toStream trên 1 WS)

function withEdgeLock(voice, fn) {
  const prev = edgeLocks.get(voice) || Promise.resolve();
  const run = prev.then(fn, fn);
  edgeLocks.set(voice, run.catch(() => {}));
  return run;
}

async function getEdge(voice) {
  const v = voice || 'vi-VN-HoaiMyNeural';
  if (edgeMap.has(v)) return edgeMap.get(v);
  const t = new MsEdgeTTS({ synthesisTimeoutMs: 120000 });
  await t.setMetadata(v, FORMAT);
  edgeMap.set(v, t);
  return t;
}

async function dropEdge(voice) {
  const v = voice || 'vi-VN-HoaiMyNeural';
  const t = edgeMap.get(v);
  edgeMap.delete(v);
  if (t) { try { await t.close(); } catch {} }
}

// Circuit breaker: Edge bị throttle thì nghỉ, tránh phí thời gian retry vô ích
let edgeFailCount = 0;
let edgeCooldownUntil = 0;
const EDGE_FAIL_THRESHOLD = 6;
const EDGE_COOLDOWN_MS = 60000;

async function synthChunkEdge(chunk, voice, prosody) {
  if (Date.now() < edgeCooldownUntil) {
    throw new Error('Edge TTS cooling down');
  }
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const t = await getEdge(voice);
      const lockKey = voice || 'vi-VN-HoaiMyNeural';
      // 1 WS chỉ xử lý 1 synthesis tại 1 thời điểm — tránh đan xen message
      const audio = await withEdgeLock(lockKey, () => synthChunk(t, chunk, prosody));
      edgeFailCount = 0;
      return audio;
    } catch (e) {
      lastErr = e;
      edgeFailCount++;
      console.log('Edge chunk failed (attempt ' + (attempt + 1) + '):', e.message);
      await dropEdge(voice); // buộc tạo lại kết nối ở lần thử sau
      if (attempt < 2) await new Promise(r => setTimeout(r, 400 * (attempt + 1)));
    }
  }
  if (edgeFailCount >= EDGE_FAIL_THRESHOLD) {
    edgeCooldownUntil = Date.now() + EDGE_COOLDOWN_MS;
    edgeFailCount = 0;
    console.log('Edge TTS circuit open: cooling down', EDGE_COOLDOWN_MS / 1000, 's');
  }
  throw lastErr;
}

// Dự phòng: Google Translate TTS (giới hạn ~200 ký tự/request)
async function synthGoogleChunk(text, lang = 'vi') {
  const url = 'https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=' + encodeURIComponent(lang) + '&q=' + encodeURIComponent(text);
  const r = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
  });
  if (!r.ok) throw new Error('Google TTS HTTP ' + r.status);
  return Buffer.from(await r.arrayBuffer());
}

async function synthGoogle(text, lang = 'vi', isAlive = () => true) {
  const parts = [];
  for (const c of splitText(text, 190)) {
    if (!isAlive()) throw new Error('TTS cancelled');
    parts.push(await synthGoogleChunk(c, lang));
    await new Promise(r2 => setTimeout(r2, 80));
  }
  if (!isAlive()) throw new Error('TTS cancelled');
  return Buffer.concat(parts);
}

// ===== Paid TTS (BYOK): user tự trả phí Azure/Google, server chỉ proxy =====

function escapeXml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function edgePercentToFactor(value, fallback = 1) {
  const m = /^([+-]?\d+(?:\.\d+)?)%$/.exec(String(value ?? ''));
  if (!m) return fallback;
  const f = 1 + parseFloat(m[1]) / 100;
  return Number.isFinite(f) && f > 0 ? f : fallback;
}

async function synthAzurePaidChunk(text, { apiKey, region, voice, lang, prosody }) {
  const locale = lang || 'vi-VN';
  const ssml = `<speak version='1.0' xml:lang='${escapeXml(locale)}'>`
    + `<voice xml:lang='${escapeXml(locale)}' name='${escapeXml(voice || 'vi-VN-HoaiMyNeural')}'>`
    + `<prosody rate='${prosody.rate}' pitch='${prosody.pitch}' volume='${prosody.volume}'>`
    + escapeXml(text) + '</prosody></voice></speak>';
  const r = await fetch(`https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
    method: 'POST',
    headers: {
      'Ocp-Apim-Subscription-Key': apiKey,
      'Content-Type': 'application/ssml+xml',
      'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
      'User-Agent': 'text-to-void',
    },
    body: ssml,
  });
  if (!r.ok) throw new Error('Azure TTS HTTP ' + r.status + ': ' + (await r.text()).slice(0, 200));
  return Buffer.from(await r.arrayBuffer());
}

async function synthAzurePaid(text, opts, isAlive = () => true) {
  const parts = [];
  for (const c of splitText(text, 2000)) {
    if (!isAlive()) throw new Error('TTS cancelled');
    parts.push(await synthAzurePaidChunk(c, opts));
  }
  if (!isAlive()) throw new Error('TTS cancelled');
  return Buffer.concat(parts);
}

function googleVoiceName(voice, lang) {
  if (voice && /Neural2|Standard|Wavenet|Chirp3/i.test(voice)) return voice;
  const l = (lang || 'vi').toLowerCase();
  if (l.startsWith('vi')) {
    return /nam|male/i.test(voice || '') ? 'vi-VN-Neural2-D' : 'vi-VN-Neural2-A';
  }
  return '';
}

async function synthGooglePaidChunk(text, { apiKey, lang, voice, rate, volume }) {
  const speakingRate = Math.min(4, Math.max(0.25, edgePercentToFactor(rate)));
  const factor = edgePercentToFactor(volume);
  const volumeGainDb = Math.min(16, Math.max(-96, Math.round(20 * Math.log10(factor) * 10) / 10));
  const voiceBody = { languageCode: lang || 'vi' };
  const name = googleVoiceName(voice, lang);
  if (name) voiceBody.name = name;
  const r = await fetch('https://texttospeech.googleapis.com/v1/text:synthesize?key=' + encodeURIComponent(apiKey), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      input: { text },
      voice: voiceBody,
      audioConfig: { audioEncoding: 'MP3', speakingRate, volumeGainDb },
    }),
  });
  if (!r.ok) throw new Error('Google paid TTS HTTP ' + r.status + ': ' + (await r.text()).slice(0, 200));
  const data = await r.json();
  if (!data.audioContent) throw new Error('Google paid TTS returned no audio');
  return Buffer.from(data.audioContent, 'base64');
}

async function synthGooglePaid(text, opts, isAlive = () => true) {
  const parts = [];
  for (const c of splitText(text, 1500)) {
    if (!isAlive()) throw new Error('TTS cancelled');
    parts.push(await synthGooglePaidChunk(c, opts));
    await new Promise(r2 => setTimeout(r2, 80));
  }
  if (!isAlive()) throw new Error('TTS cancelled');
  return Buffer.concat(parts);
}

async function resolveVoice(voice, lang) {
  if (voice) return voice;
  try {
    const t = new MsEdgeTTS();
    const voices = await t.getVoices();
    const prefix = (lang || 'vi').toLowerCase();
    const match = voices.find(x => x.Locale && x.Locale.toLowerCase().startsWith(prefix)) || voices[0];
    return match ? match.ShortName : 'vi-VN-HoaiMyNeural';
  } catch {
    return 'vi-VN-HoaiMyNeural';
  }
}

function frameAudio(audio) {
  const frame = Buffer.allocUnsafe(4 + audio.length);
  frame.writeUInt32BE(audio.length, 0);
  audio.copy(frame, 4);
  return frame;
}

function frameStreamError(error) {
  const message = Buffer.from(error.message || 'TTS stream failed', 'utf8');
  const frame = Buffer.allocUnsafe(8 + message.length);
  frame.writeUInt32BE(0, 0);
  frame.writeUInt32BE(message.length, 4);
  message.copy(frame, 8);
  return frame;
}

function writeResponse(res, chunk) {
  return new Promise((resolve, reject) => {
    res.write(chunk, error => error ? reject(error) : resolve());
  });
}

async function streamTts(res, { text, voice, lang, prosody }) {
  if (res.destroyed) return;
  const chunks = splitText(text);
  let googleChunks = null;
  let firstAudio;
  let googleFallback = false;

  try {
    firstAudio = await synthChunkEdge(chunks[0], voice, prosody);
  } catch (e) {
    console.log('Edge failed before stream, continue with Google TTS:', e.message);
    googleChunks = splitText(text, 190);
    firstAudio = await synthGoogleChunk(googleChunks[0], lang || 'vi');
    googleFallback = true;
  }

  if (res.destroyed) return;

  const expectedChunks = googleFallback ? googleChunks.length : chunks.length;
  res.writeHead(200, {
    'Content-Type': 'application/octet-stream',
    'Cache-Control': 'no-store',
    'X-Accel-Buffering': 'no',
    'X-TTS-Chunk-Count': String(expectedChunks),
  });
  res.flushHeaders();

  try {
    await writeResponse(res, frameAudio(firstAudio));
    console.log('Stream progress:', 1 + '/' + expectedChunks);

    if (googleFallback) {
      for (let i = 1; i < googleChunks.length; i++) {
        if (res.destroyed) return;
        try {
          const audio = await synthGoogleChunk(googleChunks[i], lang || 'vi');
          await writeResponse(res, frameAudio(audio));
          console.log('Stream progress:', (i + 1) + '/' + googleChunks.length);
          await new Promise(r2 => setTimeout(r2, 80));
        } catch (e) {
          console.log('Google TTS stream failed:', e.message);
          await writeResponse(res, frameStreamError(e));
          res.end();
          return;
        }
      }
    } else {
      for (let i = 1; i < chunks.length; i++) {
        if (res.destroyed) return;
        try {
          const audio = await synthChunkEdge(chunks[i], voice, prosody);
          await writeResponse(res, frameAudio(audio));
          console.log('Stream progress:', (i + 1) + '/' + chunks.length);
        } catch (e) {
          console.log('Edge stream failed:', e.message);
          await writeResponse(res, frameStreamError(e));
          res.end();
          return;
        }
      }
    }

    res.end();
  } catch (e) {
    if (!res.destroyed) res.destroy(e);
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);

  if (req.method === 'GET' && url.pathname === '/') {
    try {
      const count = await recordVisit();
      const html = await fs.promises.readFile(path.join(__dirname, 'frontend', 'index.html'), 'utf8');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html.replace('__VISIT_COUNT__', String(count)));
    } catch (e) {
      console.error('Failed to update visit count:', e.message);
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Unable to load the page');
    }
    return;
  }

  if (req.method === 'GET' && url.pathname === '/voices') {
    try {
      const voices = await fetch('https://speech.platform.bing.com/consumer/speech/synthesize/readaloud/voices/list?trustedclienttoken=6A5AA1D4EAFF4E9FB37E23D68491D6F4')
        .then(r => r.json());
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(voices));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message }));
    }
    return;
  }

  if (req.method === 'POST' && url.pathname === '/tts-stream') {
    const contentLength = Number(req.headers['content-length']);
    if (contentLength > MAX_BODY_BYTES) {
      res.writeHead(413, { Connection: 'close' }); res.end('body too large'); return;
    }
    const bodyChunks = [];
    let bodyBytes = 0;
    let bodyTooLarge = false;
    req.on('data', c => {
      if (bodyTooLarge) return;
      bodyBytes += c.length;
      if (bodyBytes > MAX_BODY_BYTES) {
        bodyTooLarge = true;
        res.writeHead(413, { Connection: 'close' }); res.end('body too large');
        return;
      }
      bodyChunks.push(c);
    });
    req.on('end', async () => {
      if (bodyTooLarge) return;
      try {
        const body = Buffer.concat(bodyChunks).toString('utf8');
        const { text, voice, lang, rate, pitch, volume } = JSON.parse(body || '{}');
        if (!text || !text.trim()) {
          res.writeHead(400); res.end('missing text'); return;
        }
        if (text.length > MAX_TTS_TEXT_LENGTH) {
          res.writeHead(400); res.end('text too long'); return;
        }
        await acquireTtsSlot(res);
        try {
          const resolvedVoice = await resolveVoice(voice, lang);
          const prosody = {
            rate: rate !== undefined ? String(rate) : '+0%',
            pitch: pitch !== undefined ? String(pitch) : '+0Hz',
            volume: volume !== undefined ? String(volume) : '+0%',
          };
          console.log('Streaming TTS request:', text.length, 'chars | voice:', resolvedVoice, '| lang:', lang);
          await streamTts(res, { text, voice: resolvedVoice, lang, prosody });
        } finally {
          releaseTtsSlot();
        }
      } catch (e) {
        if (e.message === 'TTS cancelled') return;
        if (e.message === 'TTS busy' && !res.headersSent) {
          res.writeHead(503, {
            'Content-Type': 'text/plain; charset=utf-8',
            'Retry-After': TTS_BUSY_RETRY_AFTER,
          });
          res.end('TTS busy, try again later');
          return;
        }
        console.log('TTS stream error:', e.message);
        if (!res.headersSent) {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('TTS error: ' + e.message);
        } else if (!res.destroyed) {
          res.destroy(e);
        }
      }
    });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/tts') {
    const contentLength = Number(req.headers['content-length']);
    if (contentLength > MAX_BODY_BYTES) {
      res.writeHead(413, { Connection: 'close' }); res.end('body too large'); return;
    }
    const bodyChunks = [];
    let bodyBytes = 0;
    let bodyTooLarge = false;
    req.on('data', c => {
      if (bodyTooLarge) return;
      bodyBytes += c.length;
      if (bodyBytes > MAX_BODY_BYTES) {
        bodyTooLarge = true;
        res.writeHead(413, { Connection: 'close' }); res.end('body too large');
        return;
      }
      bodyChunks.push(c);
    });
    req.on('end', async () => {
      if (bodyTooLarge) return;
      try {
        const body = Buffer.concat(bodyChunks).toString('utf8');
        const { text, voice, lang, rate, pitch, volume } = JSON.parse(body || '{}');
        console.log('TTS request:', (text || '').length, 'chars | voice:', voice, '| lang:', lang);
        if (!text || !text.trim()) {
          res.writeHead(400); res.end('missing text'); return;
        }
        if (text.length > MAX_TTS_TEXT_LENGTH) {
          res.writeHead(400); res.end('text too long'); return;
        }
        await acquireTtsSlot(res);
        try {
          const prosody = {
            rate: rate !== undefined ? String(rate) : '+0%',
            pitch: pitch !== undefined ? String(pitch) : '+0Hz',
            volume: volume !== undefined ? String(volume) : '+0%',
          };
          // Không chỉ định giọng -> tự chọn giọng đầu tiên theo ngôn ngữ
          const resolvedVoice = await resolveVoice(voice, lang);
          const chunks = splitText(text);
          const buffers = [];
          let edgeFailed = false;
          for (const c of chunks) {
            if (res.destroyed) return;
            try {
              buffers.push(await synthChunkEdge(c, resolvedVoice, prosody));
            } catch (e) {
              console.log('Edge failed, redo whole file with Google TTS for consistent voice');
              edgeFailed = true;
              break;
            }
            console.log('Progress:', buffers.length + '/' + chunks.length);
          }
          if (res.destroyed) return;
          let audio;
          if (edgeFailed) {
            audio = await synthGoogle(text, lang || 'vi', () => !res.destroyed);
          } else {
            audio = Buffer.concat(buffers);
          }
          console.log('TTS done:', audio.length, 'bytes, engine:', edgeFailed ? 'google' : 'edge');
          res.writeHead(200, {
            'Content-Type': 'audio/mpeg',
            'Content-Length': audio.length,
            'Access-Control-Allow-Origin': '*',
          });
          res.end(audio);
        } finally {
          releaseTtsSlot();
        }
      } catch (e) {
        if (e.message === 'TTS cancelled') return;
        if (e.message === 'TTS busy' && !res.headersSent) {
          res.writeHead(503, {
            'Content-Type': 'text/plain; charset=utf-8',
            'Retry-After': TTS_BUSY_RETRY_AFTER,
          });
          res.end('TTS busy, try again later');
          return;
        }
        console.log('TTS error:', e.message);
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('TTS error: ' + e.message);
      }
    });
    return;
  }

  if (req.method === 'GET' && url.pathname === '/voices-paid') {
    const provider = url.searchParams.get('provider');
    const apiKey = (url.searchParams.get('apiKey') || '').trim();
    const region = (url.searchParams.get('region') || 'southeastasia').trim();
    const safeRegion = /^[a-z0-9-]{1,50}$/.test(region) ? region : 'southeastasia';
    if ((provider !== 'azure' && provider !== 'google') || !apiKey || apiKey.length > 500) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'invalid provider or api key' }));
      return;
    }
    try {
      let voices;
      if (provider === 'azure') {
        const r = await fetch(`https://${safeRegion}.tts.speech.microsoft.com/cognitiveservices/voices/list`, {
          headers: { 'Ocp-Apim-Subscription-Key': apiKey },
        });
        if (!r.ok) throw new Error('Azure voices HTTP ' + r.status);
        const list = await r.json();
        voices = (Array.isArray(list) ? list : []).map(v => ({
          ShortName: v.ShortName || v.Name,
          Locale: v.Locale || '',
          Gender: v.Gender === 'Male' ? 'Male' : 'Female',
          FriendlyName: v.DisplayName || v.LocalName || v.ShortName || '',
        })).filter(v => v.ShortName);
      } else {
        const r = await fetch('https://texttospeech.googleapis.com/v1/voices?key=' + encodeURIComponent(apiKey));
        if (!r.ok) throw new Error('Google voices HTTP ' + r.status);
        const data = await r.json();
        voices = (data.voices || []).map(v => ({
          ShortName: v.name,
          Locale: (v.languageCodes && v.languageCodes[0]) || '',
          Gender: v.ssmlGender === 'MALE' ? 'Male' : 'Female',
          FriendlyName: v.name,
        })).filter(v => v.ShortName);
      }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(voices));
    } catch (e) {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message }));
    }
    return;
  }

  if (req.method === 'POST' && url.pathname === '/tts-paid') {
    const contentLength = Number(req.headers['content-length']);
    if (contentLength > MAX_BODY_BYTES) {
      res.writeHead(413, { Connection: 'close' }); res.end('body too large'); return;
    }
    const bodyChunks = [];
    let bodyBytes = 0;
    let bodyTooLarge = false;
    req.on('data', c => {
      if (bodyTooLarge) return;
      bodyBytes += c.length;
      if (bodyBytes > MAX_BODY_BYTES) {
        bodyTooLarge = true;
        res.writeHead(413, { Connection: 'close' }); res.end('body too large');
        return;
      }
      bodyChunks.push(c);
    });
    req.on('end', async () => {
      if (bodyTooLarge) return;
      try {
        const body = Buffer.concat(bodyChunks).toString('utf8');
        const { provider, apiKey, region, text, voice, lang, rate, pitch, volume } = JSON.parse(body || '{}');
        if (!text || !text.trim()) {
          res.writeHead(400); res.end('missing text'); return;
        }
        if (text.length > MAX_TTS_TEXT_LENGTH) {
          res.writeHead(400); res.end('text too long'); return;
        }
        if (provider !== 'azure' && provider !== 'google') {
          res.writeHead(400); res.end('invalid provider'); return;
        }
        if (typeof apiKey !== 'string' || !apiKey.trim() || apiKey.length > 500) {
          res.writeHead(400); res.end('missing api key'); return;
        }
        const safeRegion = typeof region === 'string' && /^[a-z0-9-]{1,50}$/.test(region) ? region : 'southeastasia';
        await acquireTtsSlot(res);
        try {
          const prosody = {
            rate: rate !== undefined ? String(rate) : '+0%',
            pitch: pitch !== undefined ? String(pitch) : '+0Hz',
            volume: volume !== undefined ? String(volume) : '+0%',
          };
          const opts = { apiKey: apiKey.trim(), region: safeRegion, voice, lang, rate, volume };
          console.log('Paid TTS request:', provider, '|', text.length, 'chars | voice:', voice, '| lang:', lang);
          const audio = provider === 'azure'
            ? await synthAzurePaid(text, { ...opts, prosody }, () => !res.destroyed)
            : await synthGooglePaid(text, opts, () => !res.destroyed);
          if (res.destroyed) return;
          console.log('Paid TTS done:', audio.length, 'bytes, provider:', provider);
          res.writeHead(200, {
            'Content-Type': 'audio/mpeg',
            'Content-Length': audio.length,
            'Access-Control-Allow-Origin': '*',
          });
          res.end(audio);
        } finally {
          releaseTtsSlot();
        }
      } catch (e) {
        if (e.message === 'TTS cancelled') return;
        if (e.message === 'TTS busy' && !res.headersSent) {
          res.writeHead(503, {
            'Content-Type': 'text/plain; charset=utf-8',
            'Retry-After': TTS_BUSY_RETRY_AFTER,
          });
          res.end('TTS busy, try again later');
          return;
        }
        console.log('Paid TTS error:', e.message);
        if (!res.headersSent) {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('TTS error: ' + e.message);
        } else if (!res.destroyed) {
          res.destroy(e);
        }
      }
    });
    return;
  }

  // Phục vụ file tĩnh và tài nguyên trình duyệt trong thư mục app
  if (req.method === 'GET') {
    const filePath = path.resolve(__dirname, '.' + decodeURIComponent(url.pathname));
    const relativePath = path.relative(__dirname, filePath);
    const isInsideApp = relativePath !== '..'
      && !relativePath.startsWith('..' + path.sep)
      && !path.isAbsolute(relativePath);
    if (isInsideApp && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      const ext = path.extname(filePath).toLowerCase();
      const types = {
        '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
        '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml',
        '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
        '.json': 'application/json; charset=utf-8', '.wasm': 'application/wasm',
      };
      res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
      return;
    }
  }

  res.writeHead(404); res.end('not found');
});

async function startServer() {
  try {
    visitCount = await loadVisitCount();
  } catch (e) {
    console.error('Failed to load visit count:', e.message);
    process.exitCode = 1;
    return;
  }

  server.listen(PORT, () => {
    console.log(`Dang chay: http://localhost:${PORT}`);
    // Khởi tạo sẵn kết nối cho 2 giọng Việt phổ biến
    (async () => {
      for (const v of ['vi-VN-HoaiMyNeural', 'vi-VN-NamMinhNeural']) {
        try { await getEdge(v); console.log('Edge ready:', v); }
        catch (e) { console.log('Edge warmup failed:', v, e.message); }
      }
    })();
  });
}

if (require.main === module) {
  startServer();
}

module.exports = {
  server,
  startServer,
  splitText,
  frameAudio,
  frameStreamError,
  loadVisitCount,
  recordVisit,
  acquireTtsSlot,
  releaseTtsSlot,
};
