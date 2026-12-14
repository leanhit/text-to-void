import { t, uiLangEl } from './app.js';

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
  return new Promise((resolve, reject) => {
    workerRequests.set(id, { resolve, reject, onProgress });
    try {
      worker.postMessage({ id, type, ...payload });
    } catch (error) {
      workerRequests.delete(id);
      reject(error);
    }
  });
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
        batchStatus.textContent = batchText('ui.batchAddedFiles', { count: batchState.files.length });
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
  const key = batchEngineSelect.value === 'server' ? 'ui.batchServerPrivacy' : 'ui.batchLocalPrivacy';
  batchEngineHint.dataset.i18n = key;
  batchEngineHint.textContent = t(key);
}

async function loadBatchVoices() {
  const requestId = ++voiceLoadRequestId;
  const previousVoice = batchVoiceSelect.value;
  batchVoiceSelect.replaceChildren(new Option(t('ui.batchVoiceLoading'), ''));
  batchVoiceSelect.disabled = batchState.running;
  try {
    const response = await fetch('/voices');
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
      batchVoiceSelect.disabled = batchState.running || batchEngineSelect.value !== 'server';
    }
  }
}

function updateBatchVoiceControl() {
  const serverMode = batchEngineSelect.value === 'server';
  batchVoiceControl.hidden = !serverMode;
  batchVoiceSelect.disabled = batchState.running || !serverMode;
  if (serverMode) loadBatchVoices();
  else voiceLoadRequestId++;
}

function updateBatchControls() {
  const busy = batchState.running || batchState.merging;
  const hasFiles = batchState.files.length > 0;
  batchStartBtn.disabled = busy || !supportsFolderWrite || !batchState.directory || !hasFiles;
  batchFilesBtn.disabled = busy;
  batchFileInput.disabled = busy;
  batchLangSelect.disabled = busy;
  batchEngineSelect.disabled = busy;
  batchVoiceSelect.disabled = busy || batchEngineSelect.value !== 'server';
  batchGroupEnabled.disabled = busy;
  batchGroupSize.disabled = busy || !batchGroupEnabled.checked;
  batchFolderBtn.disabled = busy || !supportsFolderWrite;
  batchMergeBtn.disabled = busy || !supportsFolderWrite || !batchState.directory
    || batchState.completedOutputs.length < 2;
  batchCancelBtn.hidden = !batchState.running;
  batchCancelBtn.disabled = batchState.cancelRequested;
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
});
batchGroupEnabled.addEventListener('change', updateBatchControls);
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

async function readBatchTextFile(file) {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error || new Error('Could not read the selected file'));
    reader.onabort = () => reject(new Error('Reading the selected file was interrupted'));
    reader.readAsText(file);
  });
}

batchFileInput.addEventListener('change', async () => {
  const selectedFiles = Array.from(batchFileInput.files || []);
  batchFileInput.value = '';
  if (!selectedFiles.length) return;
  const errors = [];
  batchStatus.textContent = t('ui.reading') + selectedFiles.length + t('ui.files');
  for (const file of selectedFiles) {
    if (!/\.(txt|md)$/i.test(file.name)) {
      errors.push(t('ui.batchInvalidFile').replace('{name}', file.name));
      continue;
    }
    try {
      const text = await readBatchTextFile(file);
      batchState.files.push({ name: file.name, text });
      batchState.statuses.push('pending');
    } catch (error) {
      errors.push(t('ui.fileReadError') + file.name + ': '
        + (error instanceof Error ? error.message : String(error)));
    }
  }
  batchProgress.max = Math.max(batchState.files.length, 1);
  renderBatchFiles();
  updateBatchControls();
  if (errors.length) batchStatus.textContent = errors.join('; ');
  else batchStatus.textContent = batchText('ui.batchAddedFiles', { count: batchState.files.length });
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

async function createBatchAudio(file, index, total, language, engine) {
  if (!file.text.trim()) throw new Error(t('ui.batchEmptyFile'));
  const startedAt = Date.now();
  let phaseTimer = null;
  try {
    if (engine === 'server') {
      batchProgress.removeAttribute('value');
      const updateStatus = () => {
        batchStatus.textContent = batchText('ui.batchServerProcessing', {
          name: file.name,
          elapsed: elapsedTime(Date.now() - startedAt),
        });
      };
      updateStatus();
      phaseTimer = window.setInterval(updateStatus, 1000);
      const response = await fetch('/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: file.text,
          lang: language,
          voice: batchVoiceSelect.value,
          rate: '+0%',
          pitch: '+0Hz',
          volume: '+0%',
        }),
      });
      if (!response.ok) {
        const message = await response.text();
        throw new Error(message || `TTS request failed (HTTP ${response.status})`);
      }
      const blob = await response.blob();
      if (!blob.size) throw new Error('TTS server returned an empty audio file');
      return blob;
    }

    let activeProgress = null;
    return await runBatchWorker('convert', { language, text: file.text }, progress => {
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
  if (!batchState.directory) {
    batchStatus.textContent = t('ui.batchPickFolderFirst');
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
  const directory = batchState.directory;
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
  updateBatchControls();
  renderBatchFiles();

  try {
    await ensureDirectoryPermission(directory);
    if (engine === 'local') {
      batchProgress.removeAttribute('value');
      batchStatus.textContent = t('ui.batchPreparingWorker');
      await runBatchWorker('initialize', { language }, updateModelLoadingStatus);
      batchProgress.value = 0;
    }
  } catch (error) {
    batchStatus.textContent = batchText('ui.batchError', {
      message: error.name === 'NotAllowedError'
        ? t('ui.batchFolderPermission')
        : error instanceof Error ? error.message : String(error),
    });
    batchState.running = false;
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
        const blob = await createBatchAudio(file, index, batchFiles.length, language, engine);
        if (groupingEnabled) {
          if (!groupError) {
            if (!groupWritable) {
              groupOutputName = await uniqueOutputName(
                directory,
                `group-${String(groupNumber).padStart(3, '0')}.mp3`,
                reservedNames,
              );
              const outputHandle = await directory.getFileHandle(groupOutputName, { create: true });
              groupWritable = await outputHandle.createWritable();
            }
            const audioData = getMp3AudioData(new Uint8Array(await blob.arrayBuffer()));
            await groupWritable.write(audioData);
          }
        } else {
          const outputName = await uniqueOutputName(directory, file.name, reservedNames);
          await saveMp3(directory, outputName, blob);
          batchState.statuses[index] = 'done';
          batchState.completedOutputs.push(outputName);
          savedCount++;
          batchStatus.textContent = batchText('ui.batchSaved', { name: outputName });
        }
      } catch (error) {
        errorCount++;
        if (groupingEnabled) groupError ||= error;
        batchState.statuses[index] = 'error';
        batchStatus.textContent = batchText('ui.batchError', {
          message: error instanceof Error ? error.message : String(error),
        });
        if (groupingEnabled && (groupWritable || groupOutputName)) {
          groupError = await discardIncompleteGroup(directory, groupOutputName, groupWritable, groupError);
          groupWritable = null;
          groupOutputName = '';
        }
      }

      batchProgress.value = index + 1;
      renderBatchFiles();
    }

    if (cancelled) {
      if (groupWritable || groupOutputName) {
        cancellationCleanupError = await discardIncompleteGroup(directory, groupOutputName, groupWritable);
      }
      break;
    }

    if (groupingEnabled) {
      if (!groupError && groupWritable) {
        try {
          await groupWritable.close();
          groupWritable = null;
          batchState.completedOutputs.push(groupOutputName);
          savedCount++;
          for (let index = groupStart; index < groupEnd; index++) {
            batchState.statuses[index] = 'done';
          }
          batchStatus.textContent = batchText('ui.batchGroupSaved', {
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
        if (groupWritable || groupOutputName) {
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
  if ((wasCancelled || cancelled) && hasUnprocessedFiles) {
    const cleanupMessage = cancellationCleanupError
      ? batchText('ui.batchError', { message: cancellationCleanupError.message })
      : '';
    batchStatus.textContent = [t('ui.batchCancelled'), firstGroupFailure, cleanupMessage]
      .filter(Boolean)
      .join(' ');
  } else if (groupingEnabled && failedGroupCount) {
    batchStatus.textContent = batchText('ui.batchGroupFinishedErrors', {
      success: savedCount,
      total: totalGroups,
      errors: failedGroupCount,
      detail: firstGroupFailure,
    });
  } else if (groupingEnabled) {
    batchStatus.textContent = batchText('ui.batchGroupFinished', {
      success: savedCount,
      total: totalGroups,
    });
  } else if (errorCount) {
    batchStatus.textContent = batchText('ui.batchFinishedErrors', {
      success: savedCount,
      total: batchFiles.length,
      errors: errorCount,
    });
  } else {
    batchStatus.textContent = batchText('ui.batchFinished', {
      success: savedCount,
      total: batchFiles.length,
    });
  }
  updateBatchControls();
});

batchCancelBtn.addEventListener('click', () => {
  batchState.cancelRequested = true;
  batchStatus.textContent = t('ui.batchCancelPending');
  updateBatchControls();
});

uiLangEl.addEventListener('change', renderBatchFiles);

if (!supportsFolderWrite) {
  batchCapabilityHint.hidden = false;
  batchFolderBtn.disabled = true;
}
