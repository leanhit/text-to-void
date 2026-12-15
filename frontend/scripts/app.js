import { decodeTextBytes, MAX_TEXT_FILE_BYTES, MAX_TEXT_FILES_PER_BATCH, MAX_TOTAL_TEXT_BYTES, utf8BytesUpperBound } from './text-decode.js';
import { extractDocxText } from './docx-text.js';
import { getPaidConfig, paidConfigKey, paidVoicesUrl, synthesizePaid } from './paid-tts.js';

const textEl = document.getElementById('text');
const langEl = document.getElementById('lang');
const readerEngine = 'server';
const voiceEl = document.getElementById('voice');
const readerEngineControl = document.getElementById('readerEngineControl');
const readerEngineSelect = document.getElementById('readerEngine');
const rateEl = document.getElementById('rate');
const volumeEl = document.getElementById('volume');
const rateVal = document.getElementById('rateVal');
const statusEl = document.getElementById('status');
const playBtn = document.getElementById('playBtn');
const stopBtn = document.getElementById('stopBtn');
const prevBtn = document.getElementById('prevBtn');
const nextBtn = document.getElementById('nextBtn');
const player = document.getElementById('player');
const fileInput = document.getElementById('fileInput');
const fileBtn = document.getElementById('fileBtn');
const clearBtn = document.getElementById('clearBtn');
const downloadBtn = document.getElementById('downloadBtn');
const fileListEl = document.getElementById('fileList');
const uiLangEl = document.getElementById('uiLang');

// ---------- Đa ngôn ngữ giao diện ----------
async function loadTranslations() {
  try {
    const response = await fetch('/frontend/locales.json');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const translations = await response.json();
    if (!translations || typeof translations.vi !== 'object' || typeof translations.en !== 'object') {
      throw new Error('Invalid translation file');
    }
    return translations;
  } catch (error) {
    const status = document.getElementById('status');
    if (status) status.textContent = `Unable to load translations: ${error instanceof Error ? error.message : String(error)}`;
    throw error;
  }
}
const I18N = await loadTranslations();

let uiLang = localStorage.getItem('uiLang') || 'vi';
function t(k) { return (I18N[uiLang] || I18N.vi)[k] || I18N.vi[k] || k; }
function applyI18n() {
  document.querySelectorAll('[data-i18n]').forEach(el => el.textContent = t(el.dataset.i18n));
  document.querySelectorAll('[data-i18n-title]').forEach(el => el.title = t(el.dataset['i18nTitle']));
  document.querySelectorAll('[data-i18n-aria]').forEach(el => el.setAttribute('aria-label', t(el.dataset.i18nAria)));
  document.querySelectorAll('[data-i18n-ph]').forEach(el => el.placeholder = t(el.dataset.i18nPh));
  document.querySelectorAll('[data-i18n-html]').forEach(el => el.innerHTML = t(el.dataset.i18nHtml));
  setPlayIcon(isOnlinePlaying());
}
uiLangEl.value = I18N[uiLang] ? uiLang : 'vi';
uiLangEl.addEventListener('change', () => {
  uiLang = uiLangEl.value;
  localStorage.setItem('uiLang', uiLang);
  applyI18n();
});
const seekEl = document.getElementById('seek');
const curTimeEl = document.getElementById('curTime');
const totTimeEl = document.getElementById('totTime');

// Danh sách file: {name, text, audioUrl}
let files = [];
let currentFile = -1;
let currentUrl = null;
let currentAudioBlob = null;
let currentAudioConfig = null;
let currentAudioText = null;
let currentMediaSourceUrl = null;
let activeStreamController = null;
let streamSession = 0;
let generating = false;
let downloading = false;
let isStreaming = false;
let autoNext = true;
const LOCAL_MODEL_IDS = {
  vi: 'Xenova/mms-tts-vie',
  en: 'Xenova/mms-tts-eng',
};
const localPipelines = new Map();
let lameJsPromise = null;

function readerEngineMode() {
  return readerEngineSelect.value === 'paid' && getPaidConfig() ? 'paid' : 'server';
}

function audioConfigKey() {
  return JSON.stringify({
    engine: readerEngineMode(),
    lang: langEl.value,
    voice: voiceEl.value,
    paid: paidConfigKey(),
  });
}

function isFileAudioCurrent(file, config, text) {
  return !!file && !!file.audioUrl && file.audioConfig === config && file.audioText === text;
}

function resetStaleAudio(config, text) {
  const file = currentFile >= 0 ? files[currentFile] : null;
  if (file && file.audioUrl && !isFileAudioCurrent(file, config, text)) {
    if (file.audioUrl !== currentUrl) URL.revokeObjectURL(file.audioUrl);
    file.audioUrl = null;
    file.audioBlob = null;
    file.audioConfig = null;
    file.audioText = null;
  }
  if (currentAudioConfig === config && currentAudioText === text) return;
  if (isStreaming) stopPlayback();
  if (currentUrl && currentUrl !== currentMediaSourceUrl && currentUrl !== file?.audioUrl) {
    URL.revokeObjectURL(currentUrl);
  }
  currentUrl = null;
  currentAudioBlob = null;
  currentAudioConfig = null;
  currentAudioText = null;
  if (player.src) {
    player.pause();
    player.removeAttribute('src');
    player.load();
  }
}

// ---------- Playlist ----------
function fmtSize(n) {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1024 / 1024).toFixed(1) + ' MB';
}

function renderList() {
  fileListEl.innerHTML = '';
  files.forEach((f, i) => {
    const div = document.createElement('div');
    div.className = 'file-item' + (i === currentFile ? ' active' : '');
    const name = document.createElement('span');
    name.className = 'fname';
    name.textContent = (i + 1) + '. ' + f.name;
    const size = document.createElement('span');
    size.className = 'fsize';
    size.textContent = fmtSize(f.text.length);
    div.appendChild(name);
    div.appendChild(size);
    div.onclick = () => selectFile(i, true);
    fileListEl.appendChild(div);
  });
  clearBtn.style.display = files.length ? '' : 'none';
  prevBtn.disabled = currentFile <= 0;
  nextBtn.disabled = currentFile < 0 || currentFile >= files.length - 1;
  const cur = files[currentFile];
  if (cur) {
    statusEl.textContent = t('ui.fileOf') + (currentFile + 1) + t('ui.of') + files.length + ': ' + cur.name;
  }
}

function updateDownloadButton() {
  downloadBtn.disabled = generating || downloading || isStreaming;
}

// ---------- Nhớ vị trí đang đọc ----------
const posKey = i => 'ttsPos:' + files[i].name;
function savePos() {
  if (currentFile < 0 || !player.src || !player.duration) return;
  try { localStorage.setItem(posKey(currentFile), String(player.currentTime)); } catch {}
}
function getPos(i) {
  try { return parseFloat(localStorage.getItem(posKey(i))) || 0; } catch { return 0; }
}
function clearPos(i) {
  try { localStorage.removeItem(posKey(i)); } catch {}
}
// Tua đến vị trí đã lưu (nếu có) sau khi audio sẵn sàng
function seekToSaved() {
  const i = currentFile;
  if (i < 0) return;
  const t = getPos(i);
  if (t <= 3) return;
  const apply = () => {
    if (player.duration && t < player.duration - 2) player.currentTime = t;
    else clearPos(i);
  };
  if (player.readyState >= 1) apply();
  else player.addEventListener('loadedmetadata', apply, { once: true });
}
// Lưu định kỳ 5s/lần + cập nhật thanh tiến trình
let lastSave = 0;
function fmtTime(s) {
  if (!isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60), sec = Math.floor(s % 60);
  return m + ':' + String(sec).padStart(2, '0');
}
player.addEventListener('timeupdate', () => {
  const now = Date.now();
  if (now - lastSave > 5000) { lastSave = now; savePos(); }
  curTimeEl.textContent = fmtTime(player.currentTime);
  if (player.duration && isFinite(player.duration)) {
    seekEl.value = Math.round((player.currentTime / player.duration) * 1000);
    totTimeEl.textContent = fmtTime(player.duration);
  }
});
player.addEventListener('loadedmetadata', () => {
  if (isFinite(player.duration)) totTimeEl.textContent = fmtTime(player.duration);
});
// Tua bằng thanh progress (chỉ chế độ online)
seekEl.addEventListener('input', () => {
  if (player.duration) player.currentTime = (seekEl.value / 1000) * player.duration;
});

function stopPlayback() {
  savePos();
  streamSession++;
  if (activeStreamController) activeStreamController.abort();
  activeStreamController = null;
  isStreaming = false;
  generating = false;
  playBtn.disabled = false;
  seekEl.disabled = false;
  player.pause();
  player.removeAttribute('src');
  player.load();
  if (currentMediaSourceUrl) URL.revokeObjectURL(currentMediaSourceUrl);
  currentMediaSourceUrl = null;
  currentUrl = null; // không revoke: URL có thể đang được cache trong files[].audioUrl
  setPlayIcon(false);
  updateDownloadButton();
}

function selectFile(i, autoplay) {
  if (i < 0 || i >= files.length) return;
  stopPlayback();
  currentFile = i;
  currentAudioBlob = files[i].audioBlob || null;
  currentAudioConfig = files[i].audioConfig || null;
  currentAudioText = files[i].audioText || null;
  textEl.value = files[i].text;
  renderList();
  if (files[i].audioUrl) {
    currentUrl = files[i].audioUrl;
    player.src = currentUrl;
    player.currentTime = 0;
    statusEl.textContent = t('ui.ready') + files[i].name;
  }
  updateDownloadButton();
  if (autoplay) play();
}

prevBtn.onclick = () => selectFile(currentFile - 1, true);
nextBtn.onclick = () => selectFile(currentFile + 1, true);

clearBtn.onclick = () => {
  stopPlayback();
  files.forEach(f => { if (f.audioUrl) URL.revokeObjectURL(f.audioUrl); });
  files = [];
  currentFile = -1;
  currentAudioBlob = null;
  textEl.value = '';
  updateDownloadButton();
  renderList();
  statusEl.textContent = '';
  window.dispatchEvent(new Event('playlistfileschange'));
};

fileBtn.onclick = () => fileInput.click();
async function readTextFile(file) {
  if (/\.docx$/i.test(file.name)) {
    return extractDocxText(await file.arrayBuffer());
  }
  if (typeof file.arrayBuffer === 'function') {
    return decodeTextBytes(await file.arrayBuffer());
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(decodeTextBytes(reader.result));
    reader.onerror = () => reject(reader.error || new Error('Could not read the selected file'));
    reader.onabort = () => reject(new Error('Reading the selected file was interrupted'));
    reader.readAsArrayBuffer(file);
  });
}

window.addTextFiles = async function (list) {
  if (!list.length) return;
  if (files.length + list.length > MAX_TEXT_FILES_PER_BATCH) {
    statusEl.textContent = t('ui.tooManyFiles').replace('{max}', String(MAX_TEXT_FILES_PER_BATCH));
    return { added: 0, errors: [statusEl.textContent] };
  }
  statusEl.textContent = t('ui.reading') + list.length + t('ui.files');
  let added = 0;
  const errors = [];
  const currentBytes = files.reduce((sum, f) => sum + utf8BytesUpperBound(f.text), 0);
  let addedBytes = 0;
  for (const f of list) {
    if (!/\.(txt|md|docx)$/i.test(f.name)) {
      errors.push(t('ui.batchInvalidFile').replace('{name}', f.name));
      continue;
    }
    if (f.size > MAX_TEXT_FILE_BYTES) {
      errors.push(t('ui.fileTooLarge')
        .replace('{name}', f.name)
        .replace('{max}', String(Math.round(MAX_TEXT_FILE_BYTES / 1048576))));
      continue;
    }
    try {
      const text = await readTextFile(f);
      if (currentBytes + addedBytes + utf8BytesUpperBound(text) > MAX_TOTAL_TEXT_BYTES) {
        errors.push(t('ui.totalTooLarge')
          .replace('{max}', String(Math.round(MAX_TOTAL_TEXT_BYTES / 1048576))));
        continue;
      }
      files.push({ name: f.name, text, audioUrl: null, prefetching: false });
      addedBytes += utf8BytesUpperBound(text);
      added++;
      if (currentFile < 0) selectFile(0, false);
      else renderList();
      window.dispatchEvent(new Event('playlistfileschange'));
    } catch (error) {
      errors.push(t('ui.fileReadError') + f.name + ': '
        + (error instanceof Error ? error.message : String(error)));
    }
  }
  if (errors.length) statusEl.textContent = errors.join('; ');
  return { added, errors };
};
window.removeTextFileAt = function (index) {
  if (!Number.isInteger(index) || index < 0 || index >= files.length) return false;
  const removed = files[index];
  if (index === currentFile) stopPlayback();
  if (removed.audioUrl) URL.revokeObjectURL(removed.audioUrl);
  files.splice(index, 1);
  if (index === currentFile) {
    currentAudioBlob = null;
    currentAudioConfig = null;
    currentAudioText = null;
    textEl.value = '';
    currentFile = -1;
    if (files.length) selectFile(Math.min(index, files.length - 1), false);
    else {
      updateDownloadButton();
      renderList();
      statusEl.textContent = '';
    }
  } else {
    if (index < currentFile) currentFile--;
    renderList();
  }
  window.dispatchEvent(new CustomEvent('playlistfileschange', {
    detail: { removedIndex: index },
  }));
  return true;
};
fileInput.onchange = async (e) => {
  const list = Array.from(e.target.files || []);
  fileInput.value = '';
  await window.addTextFiles(list);
};

// ---------- Giọng đọc ----------
async function loadVoices() {
  try {
    const paidUrl = readerEngineMode() === 'paid' ? paidVoicesUrl() : null;
    const res = await fetch(paidUrl || '/voices');
    const voices = await res.json();
    if (!Array.isArray(voices)) throw new Error('Invalid voice list');
    const lang = langEl.value;
    const match = voices.filter(v => v.Locale && v.Locale.toLowerCase().startsWith(lang.toLowerCase()));
    voiceEl.innerHTML = '';
    match.forEach(v => {
      const o = document.createElement('option');
      o.value = v.ShortName;
      o.textContent = (v.Gender === 'Female' ? 'Nữ' : 'Nam') + ' — ' + v.ShortName;
      voiceEl.appendChild(o);
    });
    if (!match.length) voiceEl.innerHTML = '<option value="">' + t('ui.noVoice') + '</option>';
  } catch (e) {
    voiceEl.innerHTML = '<option value="">' + t('ui.voiceLoadErr') + '</option>';
  }
}
langEl.addEventListener('change', loadVoices);

// Engine reader: chỉ hiện lựa chọn trả phí khi API key hợp lệ
try { readerEngineSelect.value = localStorage.getItem('readerEngineMode') === 'paid' ? 'paid' : 'free'; } catch {}
readerEngineSelect.addEventListener('change', () => {
  try { localStorage.setItem('readerEngineMode', readerEngineSelect.value); } catch {}
  loadVoices();
});
function updateReaderEngineControl() {
  const hasPaid = Boolean(getPaidConfig());
  readerEngineControl.hidden = !hasPaid;
  if (!hasPaid && readerEngineSelect.value === 'paid') {
    readerEngineSelect.value = 'free';
    try { localStorage.setItem('readerEngineMode', 'free'); } catch {}
  }
  loadVoices();
}
document.addEventListener('paidconfigchange', updateReaderEngineControl);
updateReaderEngineControl();

function onPlaybackEnded() {
  setPlayIcon(false);
  if (currentFile >= 0) clearPos(currentFile);
  if (autoNext && currentFile >= 0 && currentFile < files.length - 1) {
    selectFile(currentFile + 1, true);
  } else {
    statusEl.textContent = t('ui.done');
  }
}

if (location.protocol === 'file:') {
  statusEl.textContent = t('ui.serverHint');
  playBtn.disabled = true;
} else {
  loadVoices();
}

// Mở khóa autoplay: phát một audio câm ngay lần click đầu tiên trên trang
(function () {
  const silentWav = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';
  let unlocked = false;
  const unlock = () => {
    if (unlocked) return;
    unlocked = true;
    const a = new Audio(silentWav);
    a.volume = 0;
    a.play().catch(() => {});
  };
  ['pointerdown', 'keydown', 'touchstart'].forEach(ev =>
    document.addEventListener(ev, unlock, { once: true })
  );
})();

const pct = (v, base) => Math.round((v - base) * 100) + '%';

function splitLocalText(text, maxLen = 500) {
  const chunks = [];
  let rest = text.trim();
  const boundaries = ['.', '!', '?', '。', '！', '？', '\n'];
  while (rest.length > maxLen) {
    let cut = -1;
    for (const boundary of boundaries) {
      cut = Math.max(cut, rest.lastIndexOf(boundary, maxLen));
    }
    if (cut < maxLen * 0.5) cut = maxLen - 1;
    chunks.push(rest.slice(0, cut + 1).trim());
    rest = rest.slice(cut + 1).trim();
  }
  if (rest) chunks.push(rest);
  return chunks;
}

async function getLocalPipeline(lang, onProgress = null) {
  if (!LOCAL_MODEL_IDS[lang]) throw new Error(t('ui.localUnsupported'));
  if (!localPipelines.has(lang)) {
    const pending = (async () => {
      statusEl.textContent = t('ui.localLoading');
      const { env, pipeline } = await import('/node_modules/@huggingface/transformers/dist/transformers.web.js');
      env.backends.onnx.wasm.wasmPaths = '/node_modules/onnxruntime-web/dist/';
      return pipeline('text-to-speech', LOCAL_MODEL_IDS[lang], {
        progress_callback: (progress) => {
          if (onProgress) onProgress(progress);
          else if (progress.status === 'progress' && Number.isFinite(progress.progress)) {
            statusEl.textContent = t('ui.localLoading') + Math.round(progress.progress) + '%';
          }
        },
      });
    })();
    localPipelines.set(lang, pending);
    pending.catch(() => {
      if (localPipelines.get(lang) === pending) localPipelines.delete(lang);
    });
  }
  return localPipelines.get(lang);
}

async function getLameJs() {
  if (window.lamejs) return window.lamejs;
  if (!lameJsPromise) {
    lameJsPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = '/node_modules/lamejs/lame.min.js';
      script.onload = () => window.lamejs
        ? resolve(window.lamejs)
        : reject(new Error('LAME.js did not load'));
      script.onerror = () => {
        lameJsPromise = null;
        reject(new Error('Could not load LAME.js'));
      };
      document.head.appendChild(script);
    });
  }
  return lameJsPromise;
}

async function createLocalMp3(text, lang = langEl.value, options = {}) {
  const { background = false, onProgress = null } = options;
  const synthesize = await getLocalPipeline(lang, onProgress);
  const lamejs = await getLameJs();
  const chunks = splitLocalText(text);
  let encoder = null;
  let sampleRate = null;
  const mp3Parts = [];

  for (let i = 0; i < chunks.length; i++) {
    if (!background) statusEl.textContent = t('ui.localGenerating') + (i + 1) + '/' + chunks.length;
    onProgress?.({ phase: 'generating', current: i + 1, total: chunks.length });
    const result = await synthesize(chunks[i]);
    if (!result.audio || !result.audio.length || !Number.isInteger(result.sampling_rate)) {
      throw new Error('The local speech model returned invalid audio');
    }
    if (sampleRate === null) {
      sampleRate = result.sampling_rate;
      encoder = new lamejs.Mp3Encoder(1, sampleRate, 128);
    } else if (sampleRate !== result.sampling_rate) {
      throw new Error('The local speech model changed its sample rate');
    }

    const pcm = new Int16Array(result.audio.length);
    for (let j = 0; j < result.audio.length; j++) {
      const sample = Math.max(-1, Math.min(1, result.audio[j]));
      pcm[j] = sample < 0 ? sample * 32768 : sample * 32767;
    }
    for (let offset = 0; offset < pcm.length; offset += 1152) {
      const encoded = encoder.encodeBuffer(pcm.subarray(offset, Math.min(offset + 1152, pcm.length)));
      if (encoded.length) mp3Parts.push(new Uint8Array(encoded));
    }
  }

  const tail = encoder.flush();
  if (tail.length) mp3Parts.push(new Uint8Array(tail));
  return new Blob(mp3Parts, { type: 'audio/mpeg' });
}

function storeGeneratedAudio(blob, config, text) {
  currentAudioBlob = blob;
  currentAudioConfig = config;
  currentAudioText = text;
  const file = currentFile >= 0 ? files[currentFile] : null;
  if (file && file.text.trim() === text) {
    file.audioBlob = blob;
    file.audioConfig = config;
    file.audioText = text;
  }
}

// Tạo trước audio cho file tiếp theo trong lúc đang phát
function prefetchNext() {
  // API trả phí tính tiền theo request — không prefetch để tránh tốn kém
  if (readerEngineMode() === 'paid') return;
  const next = currentFile + 1;
  if (next < 0 || next >= files.length) return;
  const f = files[next];
  const config = audioConfigKey();
  const text = f?.text.trim();
  if (!f || isFileAudioCurrent(f, config, text) || f.prefetching) return;
  f.prefetching = true;
  f.prefetchConfig = config;
  const audioPromise = readerEngine === 'local'
    ? createLocalMp3(text, langEl.value, { background: true })
    : fetchTtsAudio({
      text: f.text,
      lang: langEl.value,
      voice: voiceEl.value || '',
      rate: '+0%',
      volume: '+0%',
    }, 1);
  f.prefetchPromise = audioPromise
    .then(blob => {
      if (files[next] === f && !isFileAudioCurrent(f, config, text)) {
        if (f.audioUrl) URL.revokeObjectURL(f.audioUrl);
        f.audioBlob = blob;
        f.audioConfig = config;
        f.audioText = text;
        f.audioUrl = URL.createObjectURL(blob);
        console.log('Prefetch xong:', f.name);
      }
    })
    .catch(e => console.log('Prefetch lỗi:', e.message))
    .finally(() => { if (files[next]) files[next].prefetching = false; });
  return f.prefetchPromise;
}

async function fetchTtsAudio(requestBody, retries = 3) {
  const res = await fetchTts('/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(requestBody),
  }, { retries });
  if (!res.ok) throw httpError(await res.text(), res.status);
  return res.blob();
}

async function downloadAudio() {
  const text = textEl.value.trim();
  if (!text) { statusEl.textContent = t('ui.needText'); return; }

  const config = audioConfigKey();
  resetStaleAudio(config, text);
  downloading = true;
  updateDownloadButton();
  statusEl.textContent = t('ui.downloading');

  try {
    let blob = null;
    const cf = currentFile >= 0 ? files[currentFile] : null;
    if (cf && cf.audioConfig === config && cf.audioText === text && cf.audioBlob) blob = cf.audioBlob;
    else if (cf && isFileAudioCurrent(cf, config, text)) blob = await fetch(cf.audioUrl).then(r => r.blob());
    else if (currentAudioBlob && currentAudioConfig === config && currentAudioText === text) blob = currentAudioBlob;
    else if (currentUrl && currentUrl !== currentMediaSourceUrl && currentAudioConfig === config && currentAudioText === text) {
      blob = await fetch(currentUrl).then(r => r.blob());
    }

    if (!blob) {
      if (readerEngine === 'local') {
        blob = await createLocalMp3(text);
      } else if (readerEngineMode() === 'paid') {
        blob = await synthesizePaid(text, { lang: langEl.value, voice: voiceEl.value || '' });
      } else {
        blob = await fetchTtsAudio({
          text,
          lang: langEl.value,
          voice: voiceEl.value || '',
          rate: '+0%',
          volume: '+0%',
        }, 3);
      }
    }

    storeGeneratedAudio(blob, config, text);

    let filename = 'text-to-speech.mp3';
    if (cf) {
      filename = cf.name.replace(/\.[^.]+$/, '') + '.mp3';
    }

    const downloadUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
    statusEl.textContent = t('ui.downloadReady');
  } catch (e) {
    statusEl.textContent = t('ui.error') + e.message;
  } finally {
    downloading = false;
    updateDownloadButton();
  }
}

downloadBtn.onclick = downloadAudio;
updateDownloadButton();

function progressivePlaybackSupported() {
  return typeof MediaSource !== 'undefined'
    && typeof MediaSource.isTypeSupported === 'function'
    && MediaSource.isTypeSupported('audio/mpeg')
    && typeof ReadableStream !== 'undefined';
}

function appendAudioSegment(sourceBuffer, segment) {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      sourceBuffer.removeEventListener('updateend', onUpdateEnd);
      sourceBuffer.removeEventListener('error', onError);
      sourceBuffer.removeEventListener('abort', onAbort);
    };
    const onUpdateEnd = () => { cleanup(); resolve(); };
    const onError = () => { cleanup(); reject(new Error('Audio segment could not be decoded')); };
    const onAbort = () => { cleanup(); reject(new DOMException('Audio append cancelled', 'AbortError')); };
    sourceBuffer.addEventListener('updateend', onUpdateEnd, { once: true });
    sourceBuffer.addEventListener('error', onError, { once: true });
    sourceBuffer.addEventListener('abort', onAbort, { once: true });
    try {
      sourceBuffer.appendBuffer(segment);
    } catch (e) {
      cleanup();
      reject(e);
    }
  });
}

function mergeBytes(left, right) {
  const merged = new Uint8Array(left.length + right.length);
  merged.set(left);
  merged.set(right, left.length);
  return merged;
}

async function playProgressively(text, requestBody, config) {
  const session = ++streamSession;
  const controller = new AbortController();
  const mediaSource = new MediaSource();
  const mediaUrl = URL.createObjectURL(mediaSource);
  const sourceOpen = new Promise((resolve, reject) => {
    mediaSource.addEventListener('sourceopen', resolve, { once: true });
    mediaSource.addEventListener('error', () => reject(new Error(t('ui.playErr'))), { once: true });
  });
  activeStreamController = controller;
  currentMediaSourceUrl = mediaUrl;
  currentUrl = mediaUrl;
  currentAudioConfig = config;
  currentAudioText = text;
  player.src = mediaUrl;
  player.currentTime = 0;
  applyPlayback();
  isStreaming = true;
  seekEl.disabled = true;
  updateDownloadButton();

  let resolveFirstSegment;
  let rejectFirstSegment;
  let firstSegmentStarted = false;
  const firstSegment = new Promise((resolve, reject) => {
    resolveFirstSegment = resolve;
    rejectFirstSegment = reject;
  });
  const savedPosition = currentFile >= 0 ? getPos(currentFile) : 0;
  const resumeAt = savedPosition > 3 ? savedPosition : 0;

  const consumeStream = async () => {
    let sourceBuffer = null;
    let receivedChunks = 0;
    const audioParts = [];

    try {
      const response = await fetchTts('/tts-stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      }, { retries: 3 });
      if (!response.ok) throw httpError(await response.text(), response.status);

      const expectedChunks = Number(response.headers.get('X-TTS-Chunk-Count'));
      if (!Number.isSafeInteger(expectedChunks) || expectedChunks < 1) {
        throw new Error('Invalid audio stream response');
      }
      if (!response.body) throw new Error('Streaming response is not supported');

      await sourceOpen;
      if (session !== streamSession) throw new DOMException('Playback cancelled', 'AbortError');
      sourceBuffer = mediaSource.addSourceBuffer('audio/mpeg');
      sourceBuffer.mode = 'sequence';
      totTimeEl.textContent = '--:--';

      const appendSegment = async (segment) => {
        if (session !== streamSession) throw new DOMException('Playback cancelled', 'AbortError');
        audioParts.push(segment);
        await appendAudioSegment(sourceBuffer, segment);
        if (session !== streamSession) throw new DOMException('Playback cancelled', 'AbortError');
        receivedChunks++;

        if (!firstSegmentStarted) {
          const bufferedEnd = sourceBuffer.buffered.length
            ? sourceBuffer.buffered.end(sourceBuffer.buffered.length - 1)
            : 0;
          if (resumeAt && bufferedEnd < resumeAt && receivedChunks < expectedChunks) {
            statusEl.textContent = t('ui.generating') + receivedChunks + '/' + expectedChunks;
            return;
          }
          if (resumeAt && bufferedEnd >= resumeAt) {
            player.currentTime = resumeAt;
          } else if (resumeAt) {
            clearPos(currentFile);
          }
          firstSegmentStarted = true;
          statusEl.textContent = t('ui.streaming') + receivedChunks + '/' + expectedChunks + '...';
          try {
            await player.play();
          } catch (e) {
            console.log('play() blocked:', e.name, e.message);
            statusEl.textContent = t('ui.blocked') + ' (' + e.name + ')';
            playBtn.title = t('ui.replay');
          }
          resolveFirstSegment();
        } else if (isOnlinePlaying()) {
          statusEl.textContent = t('ui.streaming') + receivedChunks + '/' + expectedChunks + '...';
        }
      };

      const decoder = new TextDecoder();
      let pending = new Uint8Array(0);
      const parseFrames = async () => {
        while (pending.length >= 4) {
          const view = new DataView(pending.buffer, pending.byteOffset, pending.byteLength);
          const length = view.getUint32(0);
          if (length === 0) {
            if (pending.length < 8) return;
            const errorLength = view.getUint32(4);
            if (errorLength > 4096) throw new Error('Invalid audio stream error frame');
            if (pending.length < 8 + errorLength) return;
            throw new Error(decoder.decode(pending.subarray(8, 8 + errorLength)));
          }
          if (length > 50 * 1024 * 1024) throw new Error('Invalid audio stream frame size');
          if (pending.length < 4 + length) return;

          const segment = pending.slice(4, 4 + length);
          pending = pending.slice(4 + length);
          await appendSegment(segment);
        }
      };

      const reader = response.body.getReader();
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        pending = mergeBytes(pending, value);
        await parseFrames();
      }
      await parseFrames();

      if (pending.length) throw new Error('Incomplete audio stream frame');
      if (receivedChunks !== expectedChunks) throw new Error('Audio stream ended before all segments arrived');
      if (session !== streamSession) return;

      if (mediaSource.readyState === 'open') mediaSource.endOfStream();
      const blob = new Blob(audioParts, { type: 'audio/mpeg' });
      storeGeneratedAudio(blob, config, text);
      if (currentFile >= 0 && files[currentFile]) {
        const file = files[currentFile];
        if (file.audioUrl) URL.revokeObjectURL(file.audioUrl);
        file.audioBlob = blob;
        file.audioConfig = config;
        file.audioText = text;
        file.audioUrl = URL.createObjectURL(blob);
      }
      if (isOnlinePlaying()) statusEl.textContent = t('ui.playing');
      prefetchNext();
    } catch (e) {
      if (session !== streamSession || e.name === 'AbortError') {
        controller.abort();
        if (!firstSegmentStarted) rejectFirstSegment(e);
        return;
      }
      controller.abort();
      if (!firstSegmentStarted) {
        rejectFirstSegment(e);
        player.pause();
        player.removeAttribute('src');
        player.load();
        if (currentMediaSourceUrl === mediaUrl) {
          URL.revokeObjectURL(mediaUrl);
          currentMediaSourceUrl = null;
          currentUrl = null;
        }
      } else {
        statusEl.textContent = t('ui.error') + e.message;
        player.pause();
        player.removeAttribute('src');
        player.load();
        if (currentMediaSourceUrl === mediaUrl) {
          URL.revokeObjectURL(mediaUrl);
          currentMediaSourceUrl = null;
          currentUrl = null;
        }
      }
    } finally {
      if (session === streamSession) {
        isStreaming = false;
        generating = false;
        playBtn.disabled = false;
        seekEl.disabled = false;
        activeStreamController = null;
        updateDownloadButton();
      }
    }
  };

  consumeStream().catch(e => {
    if (!firstSegmentStarted) rejectFirstSegment(e);
    if (session === streamSession) statusEl.textContent = t('ui.error') + e.message;
  });
  await firstSegment;
}

async function play() {
  playBtn.title = t('ui.play');
  const text = textEl.value.trim();
  if (!text) { statusEl.textContent = t('ui.needText'); return; }
  const config = audioConfigKey();
  resetStaleAudio(config, text);

  // Nếu file này đang được prefetch -> chờ xong rồi phát luôn, khỏi tạo lại
  const cf = currentFile >= 0 ? files[currentFile] : null;
  if (cf && cf.prefetchPromise && !isFileAudioCurrent(cf, config, text) && cf.prefetchConfig === config) {
    statusEl.textContent = t('ui.generating');
    try { await cf.prefetchPromise; } catch {}
    if (isFileAudioCurrent(cf, config, text) && !currentUrl) {
      currentUrl = cf.audioUrl;
      currentAudioBlob = cf.audioBlob;
      currentAudioConfig = cf.audioConfig;
      currentAudioText = cf.audioText;
      player.src = currentUrl;
      player.currentTime = 0;
    }
  }

  // Đã có audio sẵn (cache hoặc vừa tạo) -> phát luôn
  const cachedFileAudio = isFileAudioCurrent(cf, config, text);
  const cachedCurrentAudio = currentAudioBlob && currentAudioConfig === config && currentAudioText === text;
  if (cachedCurrentAudio && !currentUrl) {
    currentUrl = URL.createObjectURL(currentAudioBlob);
    if (cf && cf.text.trim() === text) cf.audioUrl = currentUrl;
    player.src = currentUrl;
    player.currentTime = 0;
  }
  const currentStream = isStreaming && currentAudioConfig === config && currentAudioText === text;
  if (currentUrl && player.src && !player.ended && (cachedFileAudio || cachedCurrentAudio || currentStream)) {
    applyPlayback();
    seekToSaved();
    player.play().catch(() => {});
    statusEl.textContent = t('ui.playing');
    if (!isStreaming) prefetchNext();
    return;
  }

  statusEl.textContent = t('ui.generating');
  generating = true;
  playBtn.disabled = true;
  updateDownloadButton();
  currentAudioBlob = null;

  try {
    if (readerEngine === 'local') {
      const blob = await createLocalMp3(text);
      storeGeneratedAudio(blob, config, text);
      if (currentUrl) URL.revokeObjectURL(currentUrl);
      currentUrl = URL.createObjectURL(blob);
      if (currentFile >= 0 && files[currentFile] && files[currentFile].text.trim() === text) {
        const file = files[currentFile];
        if (file.audioUrl && file.audioUrl !== currentUrl) URL.revokeObjectURL(file.audioUrl);
        file.audioUrl = currentUrl;
      }
      updateDownloadButton();
      player.src = currentUrl;
      player.currentTime = 0;
      applyPlayback();
      seekToSaved();
      try {
        await player.play();
        statusEl.textContent = t('ui.playing');
        prefetchNext();
      } catch (pe) {
        console.log('play() blocked:', pe.name, pe.message);
        statusEl.textContent = t('ui.blocked') + ' (' + pe.name + ')';
        playBtn.title = t('ui.replay');
      }
      return;
    }

    const requestBody = {
      text,
      lang: langEl.value,
      voice: voiceEl.value || '',
      rate: '+0%',
      volume: '+0%',
    };
    const paid = readerEngineMode() === 'paid' ? getPaidConfig() : null;
    if (!paid && progressivePlaybackSupported()) {
      try {
        await playProgressively(text, requestBody, config);
        return;
      } catch (e) {
        if (e.name === 'AbortError' || e.status === 503) throw e;
        console.log('Progressive playback failed, retrying full audio:', e.message);
      }
    }

    const blob = paid
      ? await synthesizePaid(text, { lang: langEl.value, voice: voiceEl.value || '' })
      : await fetchTtsAudio(requestBody, 3);
    storeGeneratedAudio(blob, config, text);
    if (currentFile >= 0 && files[currentFile]) {
      const file = files[currentFile];
      file.audioBlob = blob;
      file.audioConfig = config;
      file.audioText = text;
    }
    if (currentUrl) URL.revokeObjectURL(currentUrl);
    currentUrl = URL.createObjectURL(blob);
    if (currentFile >= 0 && files[currentFile]) {
      files[currentFile].audioUrl = currentUrl;
    }
    updateDownloadButton();
    player.src = currentUrl;
    player.currentTime = 0;
    applyPlayback();
    seekToSaved();
    try {
      await player.play();
      statusEl.textContent = t('ui.playing');
      prefetchNext();
    } catch (pe) {
      console.log('play() blocked:', pe.name, pe.message);
      statusEl.textContent = t('ui.blocked') + ' (' + pe.name + ')';
      playBtn.title = t('ui.replay');
    }
  } catch (e) {
    if (e.name !== 'AbortError') statusEl.textContent = t('ui.error') + e.message;
  } finally {
    generating = false;
    playBtn.disabled = false;
    updateDownloadButton();
  }
}

player.onended = onPlaybackEnded;
player.onerror = () => { statusEl.textContent = t('ui.playErr'); };

// Nút play/pause gộp: icon tự đổi theo trạng thái phát
function setPlayIcon(playing) {
  playBtn.textContent = playing ? '⏸' : '▶';
  playBtn.title = playing ? t('ui.pause') : t('ui.play');
}
player.addEventListener('play', () => setPlayIcon(true));
player.addEventListener('pause', () => setPlayIcon(false));
player.addEventListener('ended', () => setPlayIcon(false));

function isOnlinePlaying() {
  return !!(player.src && !player.paused && !player.ended);
}

// Retry riêng cho 503 (server bận): backoff mũ + jitter, tôn trọng Retry-After
async function fetchTts(url, options, { retries = 3 } = {}) {
  for (let attempt = 0; ; attempt++) {
    if (options?.signal?.aborted) {
      throw new DOMException('The operation was aborted', 'AbortError');
    }
    const res = await fetch(url, options);
    if (res.status !== 503 || attempt >= retries) return res;
    res.body?.cancel().catch(() => {});
    const retryAfter = Number(res.headers.get('Retry-After'));
    const base = Number.isFinite(retryAfter) && retryAfter > 0
      ? retryAfter * 1000
      : 1000 * 2 ** attempt;
    const delay = base + Math.random() * 500;
    const signal = options?.signal;
    if (signal?.aborted) {
      throw new DOMException('The operation was aborted', 'AbortError');
    }
    if (signal) {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          signal.removeEventListener('abort', onAbort);
          resolve();
        }, delay);
        const onAbort = () => {
          clearTimeout(timer);
          reject(new DOMException('The operation was aborted', 'AbortError'));
        };
        signal.addEventListener('abort', onAbort, { once: true });
      });
    } else {
      await new Promise(r => setTimeout(r, delay));
    }
  }
}

function httpError(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function togglePlay() {
  if (isOnlinePlaying()) {
    player.pause(); // event 'pause' sẽ đổi icon
    statusEl.textContent = t('ui.paused');
  } else {
    play();
  }
}
playBtn.onclick = togglePlay;

stopBtn.onclick = () => {
  if (isStreaming) stopPlayback();
  player.pause();
  if (player.src) player.currentTime = 0;
  statusEl.textContent = t('ui.stopped');
};

// Tốc độ phát: dùng playbackRate + preservesPitch (không méo giọng)
// -> hoạt động với mọi engine TTS và chỉnh được cả khi đang phát
function applyPlayback() {
  player.playbackRate = parseFloat(rateEl.value);
  player.preservesPitch = true;
  player.volume = parseFloat(volumeEl.value);
}
rateEl.addEventListener('input', applyPlayback);
volumeEl.addEventListener('input', applyPlayback);

rateEl.oninput = () => rateVal.textContent = rateEl.value;

// ===== Cấu hình ủng hộ (footer) =====
// Cách 1: dán link ủng hộ (SePay, MoMo, donate page...) -> QR tự sinh
// Cách 2: đặt QR_IMAGE thành đường dẫn ảnh trong thư mục frontend/assets
const DONATE_URL = '';
const QR_IMAGE = '/frontend/assets/qr.jpg';
(function setupDonate() {
  const donateArea = document.getElementById('donateArea');
  const img = document.getElementById('qrImg');
  const link = document.getElementById('donateLink');
  if (QR_IMAGE) {
    img.src = QR_IMAGE;
    img.style.display = 'block';
  } else if (DONATE_URL) {
    img.src = 'https://api.qrserver.com/v1/create-qr-code/?size=300x300&margin=0&data=' + encodeURIComponent(DONATE_URL);
    img.style.display = 'block';
    link.href = DONATE_URL;
    link.style.display = 'inline';
  } else {
    donateArea.style.display = 'none';
    return;
  }
})();

applyI18n();

export { t, uiLangEl, fetchTts, fetchTtsAudio, httpError };
