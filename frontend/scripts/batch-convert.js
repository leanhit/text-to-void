import { t, uiLangEl, fetchTts, httpError } from './app.js';
import { decodeTextBytes, MAX_TEXT_FILE_BYTES, MAX_TEXT_FILES_PER_BATCH, MAX_TOTAL_TEXT_BYTES, utf8BytesUpperBound } from './text-decode.js';
import { extractDocxText } from './docx-text.js';
import { getPaidConfig, paidVoicesUrl, synthesizePaid } from './paid-tts.js';

const readerTab = document.getElementById('readerTab');
const batchTab = document.getElementById('batchTab');
const readerPanel = document.getElementById('readerPanel');
const batchPanel = document.getElementById('batchPanel');
const batchLangSelect = document.getElementById('batchLang');
const batchVoiceControl = document.getElementById('batchVoiceControl');
const batchVoiceSelect = document.getElementById('batchVoice');
const batchEngineSelect = document.getElementById('batchEngine');
const batchEngineHint = document.getElementById('batchEngineHint');
const batchFilesBtn = document.getElementById('batchFilesBtn');
const batchClearBtn = document.getElementById('batchClearBtn');
const batchFileInput = document.getElementById('batchFileInput');
const batchFolderBtn = document.getElementById('batchFolderBtn');
const batchFolderName = document.getElementById('batchFolderName');
const batchCapabilityHint = document.getElementById('batchCapabilityHint');
const batchFileList = document.getElementById('batchFileList');
const batchProgress = document.getElementById('batchProgress');
const batchStatus = document.getElementById('batchStatus');
const batchStartBtn = document.getElementById('batchStartBtn');
const batchCancelBtn = document.getElementById('batchCancelBtn');
const batchMergeBtn = document.getElementById('batchMergeBtn');
const batchGroupEnabled = document.getElementById('batchGroupEnabled');
const batchGroupSize = document.getElementById('batchGroupSize');
const batchSkipExisting = document.getElementById('batchSkipExisting');
const batchRate = document.getElementById('batchRate');
const batchRateVal = document.getElementById('batchRateVal');
const batchVolume = document.getElementById('batchVolume');
const batchDirInputBtn = document.getElementById('batchDirInputBtn');
const batchDirInput = document.getElementById('batchDirInput');

const batchState = {
  directory: null,
  files: [],
  completedOutputs: [],
  running: false,
  merging: false,
  cancelRequested: false,
  statuses: [],
};
let batchWorker = null;
let workerRequestId = 0;
let voiceLoadRequestId = 0;
let activeWorkerRequestId = 0;
let activeBatchAbort = null;
const MAX_BATCH_TEXT_LENGTH = 200000;
const workerRequests = new Map();
const supportsFolderWrite = window.isSecureContext && typeof window.showDirectoryPicker === 'function';

function batchText(key, values = {}) {
  return t(key).replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? ''));
}

function stopBatchWorker(error) {
  const worker = batchWorker;
  batchWorker = null;
  worker?.terminate();
  for (const [id, request] of workerRequests) {
    workerRequests.delete(id);
    request.reject(error);
  }
}

function getBatchWorker() {
  if (batchWorker) return batchWorker;
  const worker = new Worker('/frontend/scripts/batch-tts-worker.js');
  batchWorker = worker;
  worker.addEventListener('message', event => {
    const data = event.data;
    const request = workerRequests.get(data.id);
    if (!request) return;
    if (data.type === 'progress') {
      request.onProgress?.(data.progress);
    } else if (data.type === 'done') {
      workerRequests.delete(data.id);
      request.resolve(data.blob);
    } else if (data.type === 'error') {
      workerRequests.delete(data.id);
      request.reject(new Error(data.message));
    }
  });
  worker.addEventListener('error', event => {
    event.preventDefault();
    if (batchWorker === worker) {
      stopBatchWorker(new Error(event.message || 'The local TTS worker stopped unexpectedly'));
    }
  });
  worker.addEventListener('messageerror', () => {
    if (batchWorker === worker) {
      stopBatchWorker(new Error('Could not read a message from the local TTS worker'));
    }
  });
  return worker;
}

function runBatchWorker(type, payload, onProgress) {
  const worker = getBatchWorker();
  const id = ++workerRequestId;
  activeWorkerRequestId = id;
  return new Promise((resolve, reject) => {
    workerRequests.set(id, {
      resolve: value => { if (activeWorkerRequestId === id) activeWorkerRequestId = 0; resolve(value); },
      reject: error => { if (activeWorkerRequestId === id) activeWorkerRequestId = 0; reject(error); },
      onProgress,
    });
    try {
      worker.postMessage({ id, type, ...payload });
    } catch (error) {
      workerRequests.delete(id);
      if (activeWorkerRequestId === id) activeWorkerRequestId = 0;
      reject(error);
    }
  });
}

function cancelActiveWorkerRequest() {
  if (activeWorkerRequestId && batchWorker) {
    batchWorker.postMessage({ id: activeWorkerRequestId, type: 'cancel' });
  }
}

function elapsedTime(milliseconds) {
  const seconds = Math.floor(milliseconds / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function renderBatchFolderName() {
  const name = batchState.directory?.name;
  batchFolderName.textContent = name || t('ui.batchNoFolder');
  batchFolderName.title = name || '';
  batchFolderName.classList.toggle('selected', Boolean(name));
}

function showToolTab(tab) {
  const isBatch = tab === 'batch';
  readerTab.classList.toggle('active', !isBatch);
  batchTab.classList.toggle('active', isBatch);
  readerTab.setAttribute('aria-selected', String(!isBatch));
  batchTab.setAttribute('aria-selected', String(isBatch));
  readerTab.tabIndex = isBatch ? -1 : 0;
  batchTab.tabIndex = isBatch ? 0 : -1;
  readerPanel.hidden = isBatch;
  batchPanel.hidden = !isBatch;
  if (isBatch) {
    batchCapabilityHint.hidden = supportsFolderWrite;
    batchFolderBtn.hidden = !supportsFolderWrite;
    renderBatchFolderName();
    renderBatchFiles();
    updateBatchControls();
    if (!batchState.running && !batchState.merging) {
      if (!batchState.files.length) batchStatus.textContent = t('ui.batchNoFiles');
      else if (batchState.directory) {
        batchStatus.textContent = batchText('ui.batchReady', { count: batchState.files.length });
      } else {
        batchStatus.textContent = batchText('ui.batchDownloadMode') + ' ' + batchText('ui.batchAddedFiles', { count: batchState.files.length });
      }
    }
  }
}

readerTab.addEventListener('click', () => showToolTab('reader'));
batchTab.addEventListener('click', () => showToolTab('batch'));
for (const tab of [readerTab, batchTab]) {
  tab.addEventListener('keydown', event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const nextTab = tab === readerTab ? batchTab : readerTab;
    showToolTab(nextTab === batchTab ? 'batch' : 'reader');
    nextTab.focus();
  });
}

function updateBatchEngineHint() {
  const engine = batchEngineSelect.value;
  const key = engine === 'server' ? 'ui.batchServerPrivacy'
    : engine === 'paid' ? 'ui.batchPaidPrivacy'
    : 'ui.batchLocalPrivacy';
  batchEngineHint.dataset.i18n = key;
  batchEngineHint.textContent = t(key);
}

async function loadBatchVoices() {
  const requestId = ++voiceLoadRequestId;
  const previousVoice = batchVoiceSelect.value;
  batchVoiceSelect.replaceChildren(new Option(t('ui.batchVoiceLoading'), ''));
  batchVoiceSelect.disabled = batchState.running;
  try {
    const usePaidVoices = batchEngineSelect.value === 'paid' && paidVoicesUrl();
    const response = await fetch(usePaidVoices || '/voices');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const voices = await response.json();
    if (!Array.isArray(voices)) throw new Error('Invalid voice list response');
    if (requestId !== voiceLoadRequestId) return;

    const language = batchLangSelect.value.toLowerCase();
    const matchingVoices = voices.filter(voice =>
      voice.Locale && voice.Locale.toLowerCase().startsWith(language)
    );
    batchVoiceSelect.replaceChildren();
    for (const voice of matchingVoices) {
      const gender = voice.Gender === 'Female'
        ? (uiLangEl.value === 'en' ? 'Female' : 'Nữ')
        : (uiLangEl.value === 'en' ? 'Male' : 'Nam');
      const option = new Option(
        `${gender} — ${voice.ShortName}`,
        voice.ShortName,
      );
      batchVoiceSelect.appendChild(option);
    }
    if (!matchingVoices.length) {
      batchVoiceSelect.add(new Option(t('ui.noVoice'), ''));
    } else if (matchingVoices.some(voice => voice.ShortName === previousVoice)) {
      batchVoiceSelect.value = previousVoice;
    }
  } catch (error) {
    if (requestId !== voiceLoadRequestId) return;
    batchVoiceSelect.replaceChildren(new Option(t('ui.voiceLoadErr'), ''));
    batchStatus.textContent = batchText('ui.batchError', {
      message: `${t('ui.voiceLoadErr')}: ${error instanceof Error ? error.message : String(error)}`,
    });
  } finally {
    if (requestId === voiceLoadRequestId) {
      batchVoiceSelect.disabled = batchState.running || !['server', 'paid'].includes(batchEngineSelect.value);
    }
  }
}

function updateBatchVoiceControl() {
  const serverMode = ['server', 'paid'].includes(batchEngineSelect.value);
  batchVoiceControl.hidden = !serverMode;
  batchVoiceSelect.disabled = batchState.running || !serverMode;
  if (serverMode) loadBatchVoices();
  else voiceLoadRequestId++;
}

function updateBatchControls() {
  const busy = batchState.running || batchState.merging;
  const hasFiles = batchState.files.length > 0;
  batchStartBtn.disabled = busy || !hasFiles;
  batchFilesBtn.disabled = busy;
  batchDirInputBtn.disabled = busy;
  batchFileInput.disabled = busy;
  batchDirInput.disabled = busy;
  batchLangSelect.disabled = busy;
  batchEngineSelect.disabled = busy;
  batchVoiceSelect.disabled = busy || !['server', 'paid'].includes(batchEngineSelect.value);
  batchGroupEnabled.disabled = busy;
  batchGroupSize.disabled = busy || !batchGroupEnabled.checked;
  batchSkipExisting.disabled = busy || !batchState.directory;
  batchRate.disabled = busy || batchEngineSelect.value === 'local';
  batchVolume.disabled = busy;
  batchFolderBtn.disabled = busy || !supportsFolderWrite;
  batchMergeBtn.disabled = busy || !supportsFolderWrite || !batchState.directory
    || batchState.completedOutputs.length < 2;
  batchCancelBtn.hidden = !batchState.running;
  batchCancelBtn.disabled = batchState.cancelRequested;
  batchClearBtn.hidden = busy || !hasFiles;
}

function renderBatchFiles() {
  batchFileList.replaceChildren();
  if (!batchState.files.length) {
    const empty = document.createElement('p');
    empty.className = 'batch-file-row';
    empty.textContent = t('ui.batchNoFilesInModal');
    batchFileList.appendChild(empty);
    return;
  }

  batchState.files.forEach((file, index) => {
    const row = document.createElement('div');
    row.className = 'batch-file-row';
    const name = document.createElement('span');
    name.className = 'batch-file-name';
    name.textContent = file.name;
    const state = document.createElement('span');
    state.className = 'batch-file-state';
    const itemStatus = batchState.statuses[index] || 'pending';
    state.classList.toggle('active', itemStatus === 'active');
    state.classList.toggle('done', itemStatus === 'done');
    state.classList.toggle('error', itemStatus === 'error');
    const stateKeys = {
      pending: 'ui.batchPending',
      active: 'ui.batchActive',
      done: 'ui.batchDone',
      error: 'ui.batchFailed',
      cancelled: 'ui.batchCancelledFile',
    };
    state.textContent = t(stateKeys[itemStatus]);
    row.append(name, state);
    if (!batchState.running && !batchState.merging) {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'nav batch-remove-file';
      remove.textContent = '×';
      remove.title = t('ui.batchRemoveFile');
      remove.setAttribute('aria-label', t('ui.batchRemoveFile') + ': ' + file.name);
      remove.addEventListener('click', () => {
        batchState.files.splice(index, 1);
        batchState.statuses.splice(index, 1);
        batchProgress.max = Math.max(batchState.files.length, 1);
        batchProgress.value = batchState.statuses.filter(status => status === 'done' || status === 'error').length;
        renderBatchFiles();
        updateBatchControls();
        batchStatus.textContent = batchState.files.length
          ? batchText('ui.batchAddedFiles', { count: batchState.files.length })
          : t('ui.batchNoFiles');
      });
      row.appendChild(remove);
    }
    batchFileList.appendChild(row);
  });
}

batchEngineSelect.addEventListener('change', () => {
  updateBatchEngineHint();
  updateBatchVoiceControl();
  updateBatchControls();
  if (batchEngineSelect.value === 'paid' && !getPaidConfig() && !batchState.running) {
    batchStatus.textContent = t('ui.paidNoKey');
  }
  updatePaidOptionState();
});
const batchPaidOption = batchEngineSelect.querySelector('option[value="paid"]');
function updatePaidOptionState() {
  const valid = Boolean(getPaidConfig());
  if (batchPaidOption) batchPaidOption.disabled = !valid;
  if (!valid && batchEngineSelect.value === 'paid') {
    batchEngineSelect.value = 'server';
    updateBatchEngineHint();
    updateBatchVoiceControl();
  }
  updateBatchControls();
}

document.addEventListener('paidconfigchange', () => {
  updatePaidOptionState();
  if (['server', 'paid'].includes(batchEngineSelect.value)) loadBatchVoices();
});
updatePaidOptionState();

batchGroupEnabled.addEventListener('change', updateBatchControls);
batchSkipExisting.addEventListener('change', updateBatchControls);

// Ghi nhớ tùy chọn qua các lần reload
try {
  batchGroupEnabled.checked = localStorage.getItem('batchGroupEnabled') === '1';
  batchSkipExisting.checked = localStorage.getItem('batchSkipExisting') === '1';
} catch {}
batchGroupEnabled.addEventListener('change', () => {
  try { localStorage.setItem('batchGroupEnabled', batchGroupEnabled.checked ? '1' : '0'); } catch {}
});
batchSkipExisting.addEventListener('change', () => {
  try { localStorage.setItem('batchSkipExisting', batchSkipExisting.checked ? '1' : '0'); } catch {}
});
batchLangSelect.addEventListener('change', () => {
  const localOption = batchEngineSelect.querySelector('option[value="local"]');
  const supportsLocalLanguage = ['vi', 'en'].includes(batchLangSelect.value);
  localOption.disabled = !supportsLocalLanguage;
  if (!supportsLocalLanguage && batchEngineSelect.value === 'local') {
    batchEngineSelect.value = 'server';
    batchStatus.textContent = t('ui.batchLocalUnsupported');
  }
  updateBatchEngineHint();
  if (batchEngineSelect.value === 'server') loadBatchVoices();
});
uiLangEl.addEventListener('change', updateBatchEngineHint);
uiLangEl.addEventListener('change', () => {
  renderBatchFiles();
  renderBatchFolderName();
});
updateBatchEngineHint();
updateBatchVoiceControl();

batchFilesBtn.addEventListener('click', () => batchFileInput.click());

batchClearBtn.addEventListener('click', () => {
  batchState.files = [];
  batchState.statuses = [];
  batchState.completedOutputs = [];
  batchProgress.max = 1;
  batchProgress.value = 0;
  renderBatchFiles();
  updateBatchControls();
  batchStatus.textContent = t('ui.batchNoFiles');
});

async function readBatchTextFile(file) {
  if (/\.docx$/i.test(file.webkitRelativePath || file.name)) {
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

async function addBatchFiles(selectedFiles) {
  if (!selectedFiles.length) return;
  if (batchState.files.length + selectedFiles.length > MAX_TEXT_FILES_PER_BATCH) {
    batchStatus.textContent = t('ui.tooManyFiles').replace('{max}', String(MAX_TEXT_FILES_PER_BATCH));
    return;
  }
  const errors = [];
  batchStatus.textContent = t('ui.reading') + selectedFiles.length + t('ui.files');
  const currentBytes = batchState.files.reduce((sum, f) => sum + utf8BytesUpperBound(f.text), 0);
  let addedBytes = 0;
  for (const file of selectedFiles) {
    const displayName = file.webkitRelativePath || file.name;
    if (!/\.(txt|md|docx)$/i.test(displayName)) {
      errors.push(t('ui.batchInvalidFile').replace('{name}', displayName));
      continue;
    }
    if (file.size > MAX_TEXT_FILE_BYTES) {
      errors.push(t('ui.fileTooLarge')
        .replace('{name}', displayName)
        .replace('{max}', String(Math.round(MAX_TEXT_FILE_BYTES / 1048576))));
      continue;
    }
    try {
      const text = await readBatchTextFile(file);
      if (currentBytes + addedBytes + utf8BytesUpperBound(text) > MAX_TOTAL_TEXT_BYTES) {
        errors.push(t('ui.totalTooLarge')
          .replace('{max}', String(Math.round(MAX_TOTAL_TEXT_BYTES / 1048576))));
        continue;
      }
      batchState.files.push({ name: displayName, text });
      batchState.statuses.push('pending');
      addedBytes += utf8BytesUpperBound(text);
    } catch (error) {
      errors.push(t('ui.fileReadError') + displayName + ': '
        + (error instanceof Error ? error.message : String(error)));
    }
  }
  batchProgress.max = Math.max(batchState.files.length, 1);
  renderBatchFiles();
  updateBatchControls();
  if (errors.length) batchStatus.textContent = errors.join('; ');
  else if (batchState.directory) {
    batchStatus.textContent = batchText('ui.batchReady', { count: batchState.files.length });
  } else {
    batchStatus.textContent = batchText('ui.batchDownloadMode') + ' ' + batchText('ui.batchAddedFiles', { count: batchState.files.length });
  }
}

batchFileInput.addEventListener('change', () => {
  const selectedFiles = Array.from(batchFileInput.files || []);
  batchFileInput.value = '';
  addBatchFiles(selectedFiles);
});

batchDirInputBtn.addEventListener('click', () => batchDirInput.click());
batchDirInput.addEventListener('change', () => {
  const selectedFiles = Array.from(batchDirInput.files || []);
  batchDirInput.value = '';
  addBatchFiles(selectedFiles);
});

batchFolderBtn.addEventListener('click', async () => {
  try {
    const directory = await window.showDirectoryPicker({ mode: 'readwrite' });
    if (batchState.directory !== directory) batchState.completedOutputs = [];
    batchState.directory = directory;
    renderBatchFolderName();
    batchStatus.textContent = batchText('ui.batchFolderSelected', {
      name: batchState.directory.name,
    });
    if (batchState.files.length) {
      batchStatus.textContent += ' ' + batchText('ui.batchReady', { count: batchState.files.length });
    }
    updateBatchControls();
  } catch (error) {
    if (error.name !== 'AbortError') {
      batchStatus.textContent = batchText('ui.batchError', { message: error.message });
    }
  }
});

function markRemainingCancelled(startIndex) {
  for (let i = startIndex; i < batchState.statuses.length; i++) {
    batchState.statuses[i] = 'cancelled';
  }
  renderBatchFiles();
}

function safeBaseName(fileName) {
  const base = fileName.replace(/\.[^.]+$/, '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/[. ]+$/g, '')
    .trim();
  return base || 'audio';
}

async function uniqueOutputName(directory, fileName, reservedNames) {
  const base = safeBaseName(fileName);
  let suffix = 1;
  while (true) {
    const candidate = (suffix === 1 ? base : `${base} (${suffix})`) + '.mp3';
    const normalized = candidate.toLocaleLowerCase();
    if (reservedNames.has(normalized)) {
      suffix++;
      continue;
    }
    try {
      await directory.getFileHandle(candidate);
      suffix++;
    } catch (error) {
      if (error.name !== 'NotFoundError') throw error;
      try {
        await directory.getDirectoryHandle(candidate);
        suffix++;
      } catch (directoryError) {
        if (directoryError.name !== 'NotFoundError') throw directoryError;
        reservedNames.add(normalized);
        return candidate;
      }
    }
  }
}

async function saveMp3(directory, fileName, blob) {
  const fileHandle = await directory.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  try {
    await writable.write(blob);
    await writable.close();
  } catch (error) {
    await writable.abort();
    throw error;
  }
}

async function ensureDirectoryPermission(directory) {
  if (await directory.requestPermission({ mode: 'readwrite' }) !== 'granted') {
    throw new Error(t('ui.batchFolderPermission'));
  }
}

async function fileExists(directory, name) {
  try {
    await directory.getFileHandle(name);
    return true;
  } catch (error) {
    if (error.name === 'NotFoundError') return false;
    throw error;
  }
}

const MANIFEST_NAME = '.texttovoid-manifest.json';

function hashText(str) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16) + (h1 >>> 0).toString(16);
}

function batchFingerprint(entries, settingsKey) {
  let hash = hashText(settingsKey);
  for (const entry of entries) {
    hash = hashText(hash + '\u0001' + entry.name + '\u0001' + entry.text);
  }
  return hash;
}

async function loadBatchManifest(directory) {
  try {
    const handle = await directory.getFileHandle(MANIFEST_NAME);
    const file = await handle.getFile();
    const data = JSON.parse(await file.text());
    if (data && typeof data.files === 'object' && data.files) return data.files;
  } catch {
    // Không có manifest hoặc bị lỗi — coi như chưa từng convert
  }
  return {};
}

async function saveBatchManifest(directory, manifest) {
  try {
    const handle = await directory.getFileHandle(MANIFEST_NAME, { create: true });
    const writable = await handle.createWritable();
    await writable.write(JSON.stringify({ version: 1, files: manifest }));
    await writable.close();
  } catch {
    // Manifest chỉ là tối ưu — lỗi ghi không được làm hỏng batch
  }
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

async function saveBatchBlob(directory, preferredName, blob, reservedNames) {
  if (directory) {
    const outputName = await uniqueOutputName(directory, preferredName, reservedNames);
    await saveMp3(directory, outputName, blob);
    return { name: outputName, downloaded: false };
  }
  const outputName = safeBaseName(preferredName) + '.mp3';
  downloadBlob(blob, outputName);
  return { name: outputName, downloaded: true };
}

function batchNumber(input, fallback) {
  const value = parseFloat(input.value);
  return Number.isFinite(value) ? value : fallback;
}

function edgePercent(value) {
  const pct = Math.round((value - 1) * 100);
  return (pct >= 0 ? '+' : '') + pct + '%';
}

function batchProsody() {
  return {
    rate: edgePercent(batchNumber(batchRate, 1)),
    pitch: '+0Hz',
    volume: edgePercent(batchNumber(batchVolume, 1)),
  };
}

async function streamTtsToBlob(text, language, prosody, signal, onChunk) {
  const response = await fetchTts('/tts-stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text,
      lang: language,
      voice: batchVoiceSelect.value,
      rate: prosody.rate,
      pitch: prosody.pitch,
      volume: prosody.volume,
    }),
    signal,
  }, { retries: 3 });
  if (!response.ok) {
    const message = await response.text();
    throw httpError(message || `TTS request failed (HTTP ${response.status})`, response.status);
  }
  const expectedChunks = parseInt(response.headers.get('X-TTS-Chunk-Count') || '0', 10);
  const reader = response.body.getReader();
  const parts = [];
  let pending = new Uint8Array(0);
  let receivedChunks = 0;

  const takeBytes = count => {
    const out = pending.slice(0, count);
    pending = pending.slice(count);
    return out;
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const merged = new Uint8Array(pending.length + value.length);
    merged.set(pending);
    merged.set(value, pending.length);
    pending = merged;

    while (pending.length >= 4) {
      const view = new DataView(pending.buffer, pending.byteOffset, pending.byteLength);
      const length = view.getUint32(0);
      if (length === 0) {
        if (pending.length < 8) break;
        const messageLength = view.getUint32(4);
        if (pending.length < 8 + messageLength) break;
        const message = new TextDecoder().decode(takeBytes(8 + messageLength).subarray(8));
        throw new Error(message || 'TTS stream failed');
      }
      if (pending.length < 4 + length) break;
      parts.push(takeBytes(4 + length).subarray(4));
      receivedChunks++;
      onChunk?.(receivedChunks, expectedChunks);
    }
  }
  if (pending.length) throw new Error('TTS stream ended with an incomplete audio frame');
  if (!parts.length) throw new Error('TTS server returned an empty audio file');
  return new Blob(parts, { type: 'audio/mpeg' });
}

async function discardIncompleteGroup(directory, fileName, writable, cause = null) {
  const errors = cause ? [cause] : [];
  if (writable) {
    try {
      await writable.abort();
    } catch (error) {
      errors.push(error);
    }
  }
  if (fileName) {
    try {
      await directory.removeEntry(fileName);
    } catch (error) {
      if (error.name !== 'NotFoundError') errors.push(error);
    }
  }
  return errors.length > (cause ? 1 : 0)
    ? new AggregateError(errors, 'Could not clean up an incomplete MP3 group')
    : cause;
}

function updateModelLoadingStatus(progress) {
  batchStatus.textContent = t('ui.batchLoadingModel');
  if (progress.status === 'progress' && Number.isFinite(progress.progress)) {
    batchStatus.textContent += ` ${Math.round(progress.progress)}%`;
  }
}

function getMp3AudioData(bytes) {
  let start = 0;
  let end = bytes.length;
  if (bytes.length >= 10
    && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
    const tagSize = ((bytes[6] & 0x7f) << 21)
      | ((bytes[7] & 0x7f) << 14)
      | ((bytes[8] & 0x7f) << 7)
      | (bytes[9] & 0x7f);
    start = 10 + tagSize;
  }
  if (end - start >= 128
    && bytes[end - 128] === 0x54
    && bytes[end - 127] === 0x41
    && bytes[end - 126] === 0x47) {
    end -= 128;
  }
  if (start >= end) throw new Error(t('ui.batchInvalidMp3'));

  const frameSearchEnd = Math.min(end - 3, start + 4096);
  let hasFrame = false;
  for (let index = start; index < frameSearchEnd; index++) {
    if (bytes[index] !== 0xff || (bytes[index + 1] & 0xe0) !== 0xe0) continue;
    const version = (bytes[index + 1] >> 3) & 0x03;
    const layer = (bytes[index + 1] >> 1) & 0x03;
    const sampleRate = (bytes[index + 2] >> 2) & 0x03;
    if (version !== 0x01 && layer !== 0 && sampleRate !== 0x03) {
      hasFrame = true;
      break;
    }
  }
  if (!hasFrame) throw new Error(t('ui.batchInvalidMp3'));
  return bytes.subarray(start, end);
}

batchMergeBtn.addEventListener('click', async () => {
  if (batchState.completedOutputs.length < 2 || !batchState.directory) return;

  batchState.merging = true;
  batchProgress.max = batchState.completedOutputs.length;
  batchProgress.value = 0;
  updateBatchControls();
  batchStatus.textContent = batchText('ui.batchMerging', {
    current: 0,
    count: batchState.completedOutputs.length,
  });

  let writable;
  try {
    await ensureDirectoryPermission(batchState.directory);
    const outputName = await uniqueOutputName(batchState.directory, 'merged-audio.mp3', new Set());
    const outputHandle = await batchState.directory.getFileHandle(outputName, { create: true });
    writable = await outputHandle.createWritable();

    for (let index = 0; index < batchState.completedOutputs.length; index++) {
      const outputFile = batchState.completedOutputs[index];
      const fileHandle = await batchState.directory.getFileHandle(outputFile);
      const bytes = new Uint8Array(await (await fileHandle.getFile()).arrayBuffer());
      await writable.write(getMp3AudioData(bytes));
      batchProgress.value = index + 1;
      batchStatus.textContent = batchText('ui.batchMerging', {
        current: index + 1,
        count: batchState.completedOutputs.length,
      });
    }
    await writable.close();
    writable = null;
    batchStatus.textContent = batchText('ui.batchMerged', {
      count: batchState.completedOutputs.length,
      name: outputName,
    });
  } catch (error) {
    if (writable) {
      try {
        await writable.abort();
      } catch (abortError) {
        error = new AggregateError([error, abortError], 'Failed to merge MP3 files and abort the output write');
      }
    }
    batchStatus.textContent = batchText('ui.batchError', {
      message: error instanceof Error ? error.message : String(error),
    });
  } finally {
    batchState.merging = false;
    updateBatchControls();
  }
});

async function createBatchAudio(file, index, total, language, engine, signal) {
  if (!file.text.trim()) throw new Error(t('ui.batchEmptyFile'));
  if (file.text.length > MAX_BATCH_TEXT_LENGTH) {
    throw new Error(batchText('ui.batchTextTooLong', {
      name: file.name,
      length: file.text.length,
      max: MAX_BATCH_TEXT_LENGTH,
    }));
  }
  const startedAt = Date.now();
  let phaseTimer = null;
  try {
    if (engine === 'paid') {
      batchProgress.removeAttribute('value');
      const updateStatus = () => {
        batchStatus.textContent = batchText('ui.batchProcessing', {
          current: index + 1,
          total,
          name: file.name,
        }) + ' ' + batchText('ui.batchGeneratingChunk', {
          current: 1,
          total: 1,
          elapsed: elapsedTime(Date.now() - startedAt),
        });
      };
      updateStatus();
      phaseTimer = window.setInterval(updateStatus, 1000);
      const prosody = batchProsody();
      return await synthesizePaid(file.text, {
        lang: language,
        voice: batchVoiceSelect.value,
        rate: prosody.rate,
        volume: prosody.volume,
        signal,
      });
    }
    if (engine === 'server') {
      batchProgress.removeAttribute('value');
      let retryingWholeFile = false;
      const updateStatus = (chunkInfo = '') => {
        batchStatus.textContent = batchText('ui.batchServerProcessing', {
          name: file.name,
          elapsed: elapsedTime(Date.now() - startedAt),
        }) + (retryingWholeFile
          ? ' ' + batchText('ui.batchServerFallback', { name: file.name })
          : chunkInfo);
      };
      updateStatus();
      phaseTimer = window.setInterval(() => updateStatus(), 1000);
      let blob;
      try {
        blob = await streamTtsToBlob(file.text, language, batchProsody(), signal,
          (current, expected) => {
            updateStatus(expected
              ? ' ' + batchText('ui.batchChunkProgress', { current, total: expected })
              : '');
          });
      } catch (error) {
        if (signal.aborted || error.name === 'AbortError' || error.status === 503
            || (Number.isInteger(error.status) && error.status < 500)) {
          throw error;
        }
        retryingWholeFile = true;
        updateStatus();
        const response = await fetchTts('/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: file.text,
            lang: language,
            voice: batchVoiceSelect.value,
            ...batchProsody(),
          }),
          signal,
        }, { retries: 3 });
        if (!response.ok) {
          const message = await response.text();
          throw httpError(message || `TTS request failed (HTTP ${response.status})`, response.status);
        }
        blob = await response.blob();
        if (!blob.size) throw new Error('TTS server returned an empty audio file');
      }
      return blob;
    }

    let activeProgress = null;
    return await runBatchWorker('convert', {
      language,
      text: file.text,
      volume: batchNumber(batchVolume, 1),
    }, progress => {
      if (progress.status) {
        updateModelLoadingStatus(progress);
      } else if (progress.phase === 'generating') {
        activeProgress = progress;
        const updateStatus = () => {
          batchStatus.textContent = batchText('ui.batchProcessing', {
            current: index + 1,
            total,
            name: file.name,
          }) + ' ' + batchText('ui.batchGeneratingChunk', {
            current: activeProgress.current,
            total: activeProgress.total,
            elapsed: elapsedTime(Date.now() - startedAt),
          });
        };
        if (!phaseTimer) phaseTimer = window.setInterval(updateStatus, 1000);
        updateStatus();
        batchProgress.value = index + (activeProgress.current - 1) / activeProgress.total;
      } else if (progress.phase === 'encoding') {
        if (phaseTimer) window.clearInterval(phaseTimer);
        const updateStatus = () => {
          batchStatus.textContent = batchText('ui.batchProcessing', {
            current: index + 1,
            total,
            name: file.name,
          }) + ' ' + batchText('ui.batchEncoding', {
            elapsed: elapsedTime(Date.now() - startedAt),
          });
        };
        phaseTimer = window.setInterval(updateStatus, 1000);
        updateStatus();
      }
    });
  } finally {
    if (phaseTimer) window.clearInterval(phaseTimer);
  }
}

batchStartBtn.addEventListener('click', async () => {
  if (!batchState.files.length) {
    batchStatus.textContent = t('ui.batchNoFiles');
    return;
  }

  const groupingEnabled = batchGroupEnabled.checked;
  const groupSize = groupingEnabled ? Number(batchGroupSize.value) : 1;
  if (groupingEnabled && (!Number.isSafeInteger(groupSize) || groupSize < 2)) {
    batchStatus.textContent = t('ui.batchGroupSizeError');
    batchGroupSize.focus();
    return;
  }

  const batchFiles = batchState.files.map(file => ({ name: file.name, text: file.text }));
  const language = batchLangSelect.value;
  const engine = batchEngineSelect.value;
  if (engine === 'paid' && !getPaidConfig()) {
    batchStatus.textContent = t('ui.paidNoKey');
    return;
  }
  const directory = batchState.directory;
  const skipExisting = batchSkipExisting.checked && Boolean(directory);
  const reservedNames = new Set();
  let savedCount = 0;
  let errorCount = 0;
  let failedGroupCount = 0;
  let firstGroupFailure = '';
  const totalGroups = Math.ceil(batchFiles.length / groupSize);
  batchState.completedOutputs = [];
  batchState.running = true;
  batchState.cancelRequested = false;
  batchState.statuses = batchFiles.map(() => 'pending');
  batchProgress.max = batchFiles.length;
  batchProgress.value = 0;
  batchStatus.textContent = '';
  activeBatchAbort = new AbortController();
  updateBatchControls();
  renderBatchFiles();

  // Load manifest sau khi đã khóa UI — tránh bấm Start 2 lần trong lúc await
  const manifest = directory ? await loadBatchManifest(directory) : null;
  const settingsKey = JSON.stringify({
    engine,
    lang: language,
    voice: batchVoiceSelect.value,
    rate: batchRate.value,
    volume: batchVolume.value,
  });
  const fingerprintFor = entries => batchFingerprint(entries, settingsKey);
  const fpToName = {};
  if (manifest) {
    for (const [name, fp] of Object.entries(manifest)) fpToName[fp] = name;
  }
  const fsWarnings = [];

  try {
    if (directory) await ensureDirectoryPermission(directory);
    if (engine === 'local') {
      batchProgress.removeAttribute('value');
      batchStatus.textContent = t('ui.batchPreparingWorker');
      await runBatchWorker('initialize', { language }, updateModelLoadingStatus);
      batchProgress.value = 0;
    }
  } catch (error) {
    if (batchState.cancelRequested || error.name === 'AbortError') {
      batchStatus.textContent = t('ui.batchCancelled');
    } else {
      batchStatus.textContent = batchText('ui.batchError', {
        message: error.name === 'NotAllowedError'
          ? t('ui.batchFolderPermission')
          : error instanceof Error ? error.message : String(error),
      });
    }
    batchState.running = false;
    activeBatchAbort = null;
    batchProgress.value = 0;
    updateBatchControls();
    return;
  }

  let cancelled = false;
  let cancellationCleanupError = null;
  for (let groupStart = 0; groupStart < batchFiles.length; groupStart += groupSize) {
    const groupEnd = Math.min(groupStart + groupSize, batchFiles.length);
    const groupNumber = Math.floor(groupStart / groupSize) + 1;
    let groupError = null;
    let groupWritable = null;
    let groupOutputName = '';
    let groupParts = null;

    const groupFingerprint = groupingEnabled && directory
      ? fingerprintFor(batchFiles.slice(groupStart, groupEnd))
      : null;
    const existingGroupName = groupFingerprint ? fpToName[groupFingerprint] : null;
    if (groupingEnabled && skipExisting && directory && existingGroupName
        && await fileExists(directory, existingGroupName).catch(error => {
          fsWarnings.push(error instanceof Error ? error.message : String(error));
          return false;
        })) {
      for (let index = groupStart; index < groupEnd; index++) {
        batchState.statuses[index] = 'done';
        batchProgress.value = index + 1;
      }
      batchState.completedOutputs.push(existingGroupName);
      savedCount++;
      batchStatus.textContent = batchText('ui.batchSkippedExisting', { name: existingGroupName });
      renderBatchFiles();
      continue;
    }

    for (let index = groupStart; index < groupEnd; index++) {
      if (batchState.cancelRequested) {
        cancelled = true;
        for (let groupIndex = groupStart; groupIndex < groupEnd; groupIndex++) {
          batchState.statuses[groupIndex] = 'cancelled';
        }
        markRemainingCancelled(groupEnd);
        break;
      }

      const file = batchFiles[index];
      const fileFingerprint = !groupingEnabled && directory ? fingerprintFor([file]) : null;
      const existingFileName = fileFingerprint ? fpToName[fileFingerprint] : null;

      if (!groupingEnabled && skipExisting && directory && existingFileName
          && await fileExists(directory, existingFileName).catch(error => {
            fsWarnings.push(error instanceof Error ? error.message : String(error));
            return false;
          })) {
        batchState.statuses[index] = 'done';
        batchState.completedOutputs.push(existingFileName);
        savedCount++;
        batchProgress.value = index + 1;
        batchStatus.textContent = batchText('ui.batchSkippedExisting', { name: existingFileName });
        renderBatchFiles();
        continue;
      }

      if (batchState.cancelRequested) {
        cancelled = true;
        for (let groupIndex = groupStart; groupIndex < groupEnd; groupIndex++) {
          batchState.statuses[groupIndex] = 'cancelled';
        }
        markRemainingCancelled(groupEnd);
        break;
      }

      batchState.statuses[index] = 'active';
      batchStatus.textContent = groupingEnabled
        ? batchText('ui.batchGroupSaving', { group: groupNumber, count: groupEnd - groupStart })
        : batchText('ui.batchProcessing', {
          current: index + 1,
          total: batchFiles.length,
          name: file.name,
        });
      renderBatchFiles();

      try {
        const blob = await createBatchAudio(
          file, index, batchFiles.length, language, engine, activeBatchAbort.signal,
        );
        if (groupingEnabled) {
          if (!groupError) {
            const audioData = getMp3AudioData(new Uint8Array(await blob.arrayBuffer()));
            if (directory) {
              if (!groupWritable) {
                groupOutputName = await uniqueOutputName(
                  directory,
                  `group-${String(groupNumber).padStart(3, '0')}.mp3`,
                  reservedNames,
                );
                const outputHandle = await directory.getFileHandle(groupOutputName, { create: true });
                groupWritable = await outputHandle.createWritable();
              }
              await groupWritable.write(audioData);
            } else {
              if (!groupParts) {
                groupOutputName = `group-${String(groupNumber).padStart(3, '0')}.mp3`;
                groupParts = [];
              }
              groupParts.push(audioData);
            }
          }
        } else {
          const saved = await saveBatchBlob(directory, file.name, blob, reservedNames);
          batchState.statuses[index] = 'done';
          if (directory) {
            batchState.completedOutputs.push(saved.name);
            manifest[saved.name] = fileFingerprint;
            await saveBatchManifest(directory, manifest);
          }
          savedCount++;
          batchStatus.textContent = batchText(
            saved.downloaded ? 'ui.batchDownloaded' : 'ui.batchSaved', { name: saved.name });
        }
      } catch (error) {
        if (batchState.cancelRequested || error.name === 'AbortError') {
          cancelled = true;
          batchState.statuses[index] = 'cancelled';
        } else {
          errorCount++;
          if (groupingEnabled) groupError ||= error;
          batchState.statuses[index] = 'error';
          batchStatus.textContent = batchText('ui.batchError', {
            message: error instanceof Error ? error.message : String(error),
          });
          if (groupingEnabled && directory && (groupWritable || groupOutputName)) {
            groupError = await discardIncompleteGroup(directory, groupOutputName, groupWritable, groupError);
            groupWritable = null;
            groupOutputName = '';
          }
        }
      }

      batchProgress.value = index + 1;
      renderBatchFiles();
    }

    if (cancelled) {
      if (directory && (groupWritable || groupOutputName)) {
        cancellationCleanupError = await discardIncompleteGroup(directory, groupOutputName, groupWritable);
      }
      break;
    }

    if (groupingEnabled) {
      if (!groupError && (groupWritable || groupParts)) {
        try {
          if (groupWritable) {
            await groupWritable.close();
            groupWritable = null;
            batchState.completedOutputs.push(groupOutputName);
            manifest[groupOutputName] = groupFingerprint;
            await saveBatchManifest(directory, manifest);
          } else {
            const totalLength = groupParts.reduce((sum, part) => sum + part.length, 0);
            const merged = new Uint8Array(totalLength);
            let offset = 0;
            for (const part of groupParts) {
              merged.set(part, offset);
              offset += part.length;
            }
            downloadBlob(new Blob([merged], { type: 'audio/mpeg' }), groupOutputName);
            groupParts = null;
          }
          savedCount++;
          for (let index = groupStart; index < groupEnd; index++) {
            batchState.statuses[index] = 'done';
          }
          batchStatus.textContent = batchText(directory ? 'ui.batchGroupSaved' : 'ui.batchDownloaded', {
            group: groupNumber,
            name: groupOutputName,
          });
        } catch (error) {
          groupError = error;
          errorCount++;
        }
      }
      if (groupError) {
        failedGroupCount++;
        if (directory && (groupWritable || groupOutputName)) {
          groupError = await discardIncompleteGroup(directory, groupOutputName, groupWritable, groupError);
          groupWritable = null;
          groupOutputName = '';
        }
        for (let index = groupStart; index < groupEnd; index++) {
          batchState.statuses[index] = 'error';
        }
        firstGroupFailure ||= batchText('ui.batchGroupFailed', {
          group: groupNumber,
          message: groupError instanceof Error ? groupError.message : String(groupError),
        });
        batchStatus.textContent = firstGroupFailure;
      }
      renderBatchFiles();
    }
  }

  const wasCancelled = batchState.cancelRequested;
  const hasUnprocessedFiles = batchState.statuses.some(status =>
    status === 'pending' || status === 'cancelled' || status === 'active'
  );
  batchState.running = false;
  activeBatchAbort = null;
  let finalStatus;
  if ((wasCancelled || cancelled) && hasUnprocessedFiles) {
    const cleanupMessage = cancellationCleanupError
      ? batchText('ui.batchError', { message: cancellationCleanupError.message })
      : '';
    finalStatus = [t('ui.batchCancelled'), firstGroupFailure, cleanupMessage]
      .filter(Boolean)
      .join(' ');
  } else if (groupingEnabled && failedGroupCount) {
    finalStatus = batchText('ui.batchGroupFinishedErrors', {
      success: savedCount,
      total: totalGroups,
      errors: failedGroupCount,
      detail: firstGroupFailure,
    });
  } else if (groupingEnabled) {
    finalStatus = batchText('ui.batchGroupFinished', {
      success: savedCount,
      total: totalGroups,
    });
  } else if (errorCount) {
    finalStatus = batchText('ui.batchFinishedErrors', {
      success: savedCount,
      total: batchFiles.length,
      errors: errorCount,
    });
  } else {
    finalStatus = batchText('ui.batchFinished', {
      success: savedCount,
      total: batchFiles.length,
    });
  }
  if (fsWarnings.length) {
    finalStatus += ' ' + batchText('ui.batchFsWarning', { message: fsWarnings[0] });
  }
  batchStatus.textContent = finalStatus;
  updateBatchControls();
});

batchCancelBtn.addEventListener('click', () => {
  batchState.cancelRequested = true;
  activeBatchAbort?.abort();
  cancelActiveWorkerRequest();
  batchStatus.textContent = t('ui.batchCancelPending');
  updateBatchControls();
});

batchRate.addEventListener('input', () => {
  batchRateVal.textContent = parseFloat(batchRate.value).toFixed(1);
});

uiLangEl.addEventListener('change', renderBatchFiles);

if (!supportsFolderWrite) {
  batchCapabilityHint.hidden = false;
  batchFolderBtn.disabled = true;
}
