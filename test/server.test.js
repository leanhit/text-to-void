const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const { EventEmitter } = require('node:events');
const os = require('node:os');
const path = require('node:path');

// Trỏ file đếm lượt truy cập sang file tạm trước khi require server
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ttv-test-'));
process.env.VISIT_COUNT_FILE = path.join(tmpDir, 'visit-count.json');

const {
  server,
  splitText,
  frameAudio,
  frameStreamError,
  loadVisitCount,
  acquireTtsSlot,
  releaseTtsSlot,
} = require('../server');

// ---------- splitText ----------

test('splitText: văn bản ngắn trả về 1 chunk', () => {
  assert.deepEqual(splitText('Xin chào.'), ['Xin chào.']);
});

test('splitText: trim khoảng trắng đầu cuối', () => {
  assert.deepEqual(splitText('  hello  '), ['hello']);
});

test('splitText: cắt tại dấu chấm khi vượt maxLen', () => {
  const text = 'A'.repeat(100) + '. ' + 'B'.repeat(100) + '.';
  const chunks = splitText(text, 150);
  assert.equal(chunks.length, 2);
  assert.ok(chunks[0].endsWith('.'));
  assert.ok(chunks[1].startsWith('B'));
});

test('splitText: fallback cắt cứng khi không có ranh giới câu', () => {
  const text = 'x'.repeat(5000);
  const chunks = splitText(text, 1800);
  assert.ok(chunks.length > 1);
  for (const c of chunks) assert.ok(c.length <= 1800);
  assert.equal(chunks.join(''), text);
});

test('splitText: ưu tiên dấu ! và ? khi không có dấu chấm', () => {
  const text = 'A'.repeat(100) + '! ' + 'B'.repeat(100) + '?';
  const chunks = splitText(text, 150);
  assert.equal(chunks.length, 2);
  assert.ok(chunks[0].endsWith('!'));
});

test('splitText: văn bản rỗng trả về mảng rỗng', () => {
  assert.deepEqual(splitText('   '), []);
});

// ---------- frameAudio / frameStreamError ----------

test('frameAudio: format [4-byte length][payload]', () => {
  const audio = Buffer.from([1, 2, 3, 4]);
  const frame = frameAudio(audio);
  assert.equal(frame.length, 8);
  assert.equal(frame.readUInt32BE(0), 4);
  assert.deepEqual([...frame.subarray(4)], [1, 2, 3, 4]);
});

test('frameStreamError: length=0 + message length + message', () => {
  const frame = frameStreamError(new Error('boom'));
  assert.equal(frame.readUInt32BE(0), 0);
  const msgLen = frame.readUInt32BE(4);
  assert.equal(msgLen, 4);
  assert.equal(frame.subarray(8).toString('utf8'), 'boom');
});

test('TTS semaphore removes disconnected queued requests immediately', async () => {
  class MockResponse extends EventEmitter {
    destroyed = false;
    disconnect() {
      this.destroyed = true;
      this.emit('close');
    }
  }

  const active = Array.from({ length: 3 }, () => new MockResponse());
  for (const res of active) await acquireTtsSlot(res);

  const disconnected = new MockResponse();
  const cancelled = assert.rejects(acquireTtsSlot(disconnected), /TTS cancelled/);
  disconnected.disconnect();
  await cancelled;

  const queued = Array.from({ length: 8 }, () => acquireTtsSlot(new MockResponse()));
  await assert.rejects(acquireTtsSlot(new MockResponse()), /TTS busy/);

  releaseTtsSlot();
  for (const request of queued) {
    await request;
    releaseTtsSlot();
  }
  releaseTtsSlot();
  releaseTtsSlot();
});

// ---------- loadVisitCount ----------

test('loadVisitCount: đọc count hợp lệ từ file', async () => {
  fs.writeFileSync(process.env.VISIT_COUNT_FILE, JSON.stringify({ count: 42 }));
  assert.equal(await loadVisitCount(), 42);
});

test('loadVisitCount: dữ liệu không hợp lệ throw lỗi', async () => {
  fs.writeFileSync(process.env.VISIT_COUNT_FILE, JSON.stringify({ count: -1 }));
  await assert.rejects(() => loadVisitCount(), /Invalid visit count/);
});

// ---------- HTTP endpoints ----------

let baseUrl;
let serverInstance;

test.before(async () => {
  await new Promise(resolve => {
    serverInstance = server.listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${serverInstance.address().port}`;
});

test.after(() => {
  serverInstance.close();
});

test('GET / trả về HTML và tăng visit count', async () => {
  const res = await fetch(baseUrl + '/');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  const html = await res.text();
  assert.match(html, /<html/);
  assert.doesNotMatch(html, /__VISIT_COUNT__/);
  assert.match(html, /visitCount">\d+</);
});

test('GET / tăng visit count qua các lần gọi', async () => {
  const before = JSON.parse(fs.readFileSync(process.env.VISIT_COUNT_FILE, 'utf8')).count;
  await fetch(baseUrl + '/');
  const after = JSON.parse(fs.readFileSync(process.env.VISIT_COUNT_FILE, 'utf8')).count;
  assert.equal(after, before + 1);
});

test('POST /tts-stream thiếu text trả về 400', async () => {
  const res = await fetch(baseUrl + '/tts-stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  assert.equal(res.status, 400);
});

test('POST /tts thiếu text trả về 400', async () => {
  const res = await fetch(baseUrl + '/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: '   ' }),
  });
  assert.equal(res.status, 400);
});

test('POST /tts và /tts-stream giới hạn body chunked theo byte UTF-8', async () => {
  const body = JSON.stringify({ text: '', extra: '漢'.repeat(800000) });
  assert.ok(body.length < 2 * 1024 * 1024);
  assert.ok(Buffer.byteLength(body) > 2 * 1024 * 1024);

  for (const pathname of ['/tts', '/tts-stream']) {
    const status = await new Promise((resolve, reject) => {
      const req = http.request({
        host: '127.0.0.1',
        port: serverInstance.address().port,
        method: 'POST',
        path: pathname,
        headers: { 'Transfer-Encoding': 'chunked' },
      }, res => {
        res.resume();
        res.on('end', () => resolve(res.statusCode));
      });
      req.on('error', reject);
      req.end(body);
    });
    assert.equal(status, 413, pathname);
  }
});

test('POST /tts và /tts-stream từ chối text vượt giới hạn ký tự', async () => {
  const body = JSON.stringify({ text: 'x'.repeat(500001) });
  for (const pathname of ['/tts', '/tts-stream']) {
    const res = await fetch(baseUrl + pathname, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    });
    assert.equal(res.status, 400, pathname);
  }
});

test('GET /nonexistent trả về 404', async () => {
  const res = await fetch(baseUrl + '/nonexistent-xyz');
  assert.equal(res.status, 404);
});

test('GET /frontend/locales.json phục vụ file JSON tĩnh', async () => {
  const res = await fetch(baseUrl + '/frontend/locales.json');
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.ok(json.vi && json.en);
});

test('GET / chặn path traversal', async () => {
  const res = await fetch(baseUrl + '/..%2F..%2Fetc%2Fpasswd');
  assert.equal(res.status, 404);
});
