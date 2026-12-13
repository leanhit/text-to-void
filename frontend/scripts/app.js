const textEl = document.getElementById('text');
const langEl = document.getElementById('lang');
const engineEl = document.getElementById('engine');
const voiceEl = document.getElementById('voice');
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
const batchConvertBtn = document.getElementById('batchConvertBtn');
const fileListEl = document.getElementById('fileList');
const uiLangEl = document.getElementById('uiLang');

// ---------- Đa ngôn ngữ giao diện ----------
const I18N = {
  vi: {
    'ui.title': 'Trình Đọc Văn Bản',
    'ui.engine': 'Chế độ tạo giọng', 'ui.engineTip': 'Trực tuyến: tạo giọng trên máy chủ.\nTrên máy bạn: xử lý văn bản cục bộ, giảm tải máy chủ và không gửi văn bản lên máy chủ.\nLần đầu tải mô hình (~38 MB/ngôn ngữ) có thể chậm.',
    'ui.serverEngine': 'Trực tuyến (máy chủ)', 'ui.localEngine': 'Trên thiết bị này',
    'ui.lang': 'Ngôn ngữ', 'ui.voice': 'Giọng đọc', 'ui.rate': 'Tốc độ', 'ui.vol': 'Âm lượng',
    'ui.prev': 'File trước', 'ui.play': 'Phát', 'ui.replay': 'Phát lại', 'ui.pause': 'Tạm dừng',
    'ui.stop': 'Dừng', 'ui.next': 'File sau',
    'ui.fileBtn': 'Chọn tệp .txt hoặc .md (có thể chọn nhiều)', 'ui.clearBtn': 'Xóa danh sách',
    'ui.download': 'Tải MP3', 'ui.downloading': 'Đang tải xuống...', 'ui.downloadReady': 'Đã tải MP3.',
    'ui.batchConvert': 'Chuyển đổi hàng loạt',
    'ui.batchTitle': 'Chuyển đổi hàng loạt sang MP3',
    'ui.batchIntro': 'Tạo lần lượt MP3 cho các tệp đã chọn và lưu trực tiếp vào thư mục trên máy bạn.',
    'ui.batchEngine': 'Bộ máy chuyển đổi',
    'ui.batchLocalEngine': 'Trên thiết bị (riêng tư)',
    'ui.batchServerEngine': 'Microsoft Edge TTS qua server',
    'ui.batchLocalPrivacy': 'Văn bản được xử lý trong trình duyệt và không gửi lên server.',
    'ui.batchServerPrivacy': 'Văn bản sẽ được gửi tới server và Microsoft Edge TTS. Nếu Edge TTS lỗi, server có thể dùng Google TTS dự phòng.',
    'ui.batchChooseFiles': 'Chọn tệp .txt hoặc .md',
    'ui.batchChooseFolder': 'Chọn thư mục lưu',
    'ui.batchNoFolder': 'Chưa chọn thư mục',
    'ui.batchFolderSelected': 'Thư mục output: {name}',
    'ui.batchUnsupported': 'Trình duyệt này chưa hỗ trợ lưu trực tiếp vào thư mục. Hãy dùng Chrome hoặc Edge.',
    'ui.batchNoFiles': 'Hãy chọn một hoặc nhiều tệp .txt hoặc .md trước.',
    'ui.batchNoFilesInModal': 'Chưa có tệp nào. Hãy chọn tệp .txt hoặc .md ở nút phía trên.',
    'ui.batchRemoveFile': 'Xóa tệp khỏi danh sách',
    'ui.batchAddedFiles': 'Đã chọn {count} tệp.',
    'ui.batchInvalidFile': 'Chỉ hỗ trợ tệp .txt hoặc .md: {name}',
    'ui.fileReadError': 'Không đọc được tệp: ',
    'ui.batchStart': 'Bắt đầu chuyển đổi',
    'ui.batchCancelWork': 'Hủy chuyển đổi',
    'ui.batchCancelPending': 'Sẽ hủy sau khi tác vụ hiện tại hoàn tất.',
    'ui.batchEmptyFile': 'Tệp không có nội dung.',
    'ui.batchClose': 'Đóng',
    'ui.batchPickFolderFirst': 'Hãy chọn thư mục lưu trước.',
    'ui.batchReady': 'Đã chọn {count} tệp. Sẵn sàng chuyển đổi.',
    'ui.batchProcessing': 'Đang chuyển đổi {current}/{total}: {name}',
    'ui.batchLoadingModel': 'Đang tải mô hình giọng đọc...',
    'ui.batchPreparingWorker': 'Đang khởi tạo mô hình trên thiết bị. Lần đầu có thể cần thời gian tải mô hình...',
    'ui.batchServerProcessing': 'Đang tạo giọng qua server bằng Microsoft Edge TTS: {name} — đã chạy {elapsed}.',
    'ui.batchGeneratingChunk': 'Đang tạo giọng đoạn {current}/{total} — đã chạy {elapsed}.',
    'ui.batchEncoding': 'Đang mã hóa MP3 — đã chạy {elapsed}.',
    'ui.batchChunkProgress': 'Đang tạo đoạn {current}/{total}',
    'ui.batchSaved': 'Đã lưu {name}',
    'ui.batchCancelled': 'Đã hủy. Không xử lý thêm tệp nào.',
    'ui.batchFinished': 'Hoàn tất: {success}/{total} tệp đã lưu.',
    'ui.batchFinishedErrors': 'Hoàn tất: {success}/{total} tệp đã lưu, {errors} tệp lỗi.',
    'ui.batchError': 'Lỗi: {message}',
    'ui.batchPending': 'Đang chờ',
    'ui.batchActive': 'Đang xử lý',
    'ui.batchDone': 'Đã lưu',
    'ui.batchFailed': 'Lỗi',
    'ui.batchCancelledFile': 'Đã hủy',
    'ui.batchFolderPermission': 'Không có quyền ghi vào thư mục đã chọn. Hãy chọn lại thư mục và cấp quyền.',
    'ui.ph': 'Nhập hoặc dán văn bản vào đây...',
    'ui.hint': 'Giọng neural Microsoft Edge — cần kết nối internet. Chạy server bằng: <code>node server.js</code>',
    'ui.localHint': 'Chạy ngay trên thiết bị để giảm tải máy chủ. Quyền riêng tư: văn bản được xử lý trong trình duyệt và không gửi lên máy chủ. Tải mô hình lần đầu khoảng 38 MB cho mỗi ngôn ngữ. Mô hình ONNX MMS của Xenova: <a href="https://huggingface.co/Xenova/mms-tts-vie" target="_blank" rel="noopener">tiếng Việt</a>, <a href="https://huggingface.co/Xenova/mms-tts-eng" target="_blank" rel="noopener">tiếng Anh</a>, giấy phép <a href="https://creativecommons.org/licenses/by-nc/4.0/" target="_blank" rel="noopener">CC BY-NC 4.0 (chỉ phi thương mại)</a>. Runtime <a href="/node_modules/@huggingface/transformers/LICENSE" target="_blank" rel="noopener">Transformers.js (Apache-2.0)</a>; mã hóa MP3 <a href="https://github.com/zhuker/lamejs" target="_blank" rel="noopener">LAME.js (LGPL-3.0)</a>.',
    'ui.localLoading': 'Đang tải mô hình giọng đọc: ',
    'ui.localGenerating': 'Đang tạo giọng trên thiết bị: ',
    'ui.localUnsupported': 'Chế độ trên thiết bị chỉ hỗ trợ tiếng Việt và tiếng Anh.',
    'ui.localVoice': 'Giọng MMS mặc định',
    'ui.needText': 'Hãy nhập văn bản trước.',
    'ui.generating': 'Đang tạo giọng đọc, vui lòng đợi...',
    'ui.streaming': 'Đang phát, tiếp tục tạo ',
    'ui.playing': 'Đang phát...', 'ui.paused': 'Đã tạm dừng.', 'ui.stopped': 'Đã dừng.',
    'ui.done': 'Hoàn thành.', 'ui.error': 'Lỗi: ', 'ui.playErr': 'Lỗi phát audio.',
    'ui.blocked': 'Audio đã tạo xong nhưng trình duyệt chặn phát. Hãy bấm lại nút Phát.',
    'ui.ready': 'Sẵn sàng phát: ', 'ui.reading': 'Đang đọc ', 'ui.files': ' file...',
    'ui.noVoice': 'Không có giọng cho ngôn ngữ này', 'ui.voiceLoadErr': 'Không tải được danh sách giọng',
    'ui.fileOf': 'File ', 'ui.of': '/', 'ui.serverHint': 'Hãy mở app qua http://localhost:3000 (chạy: node server.js)',
    'ui.footerTitle': 'Ủng hộ tác giả', 'ui.donateLink': 'Ủng hộ ngay',
    'ui.donateHint': 'Quét mã QR để ủng hộ dự án',
    'ui.visits': 'Lượt truy cập:',
  },
  en: {
    'ui.title': 'Text to Speech',
    'ui.engine': 'Speech engine', 'ui.engineTip': 'Online: generated on the server.\nOn your device: text is processed locally, reducing server load and keeping it off the server.\nThe first model download (~38 MB per language) may take a while.',
    'ui.serverEngine': 'Online (server)', 'ui.localEngine': 'On this device',
    'ui.lang': 'Language', 'ui.voice': 'Voice', 'ui.rate': 'Speed', 'ui.vol': 'Volume',
    'ui.prev': 'Previous file', 'ui.play': 'Play', 'ui.replay': 'Play again', 'ui.pause': 'Pause',
    'ui.stop': 'Stop', 'ui.next': 'Next file',
    'ui.fileBtn': 'Choose .txt or .md files (multiple allowed)', 'ui.clearBtn': 'Clear list',
    'ui.download': 'Download MP3', 'ui.downloading': 'Downloading...', 'ui.downloadReady': 'MP3 downloaded.',
    'ui.batchConvert': 'Batch convert',
    'ui.batchTitle': 'Batch convert to MP3',
    'ui.batchIntro': 'Generate MP3s one at a time and save them directly to a folder on your device.',
    'ui.batchEngine': 'Conversion engine',
    'ui.batchLocalEngine': 'On this device (private)',
    'ui.batchServerEngine': 'Microsoft Edge TTS via server',
    'ui.batchLocalPrivacy': 'Text is processed in your browser and is not sent to the server.',
    'ui.batchServerPrivacy': 'Text is sent to the app server and Microsoft Edge TTS. If Edge TTS fails, the server may use Google TTS as a fallback.',
    'ui.batchChooseFiles': 'Choose .txt or .md files',
    'ui.batchChooseFolder': 'Choose output folder',
    'ui.batchNoFolder': 'No folder selected',
    'ui.batchFolderSelected': 'Output folder: {name}',
    'ui.batchUnsupported': 'This browser does not support saving directly to a folder. Please use Chrome or Edge.',
    'ui.batchNoFiles': 'Select one or more .txt or .md files first.',
    'ui.batchNoFilesInModal': 'No files selected. Choose .txt or .md files using the button above.',
    'ui.batchRemoveFile': 'Remove file from list',
    'ui.batchAddedFiles': '{count} files selected.',
    'ui.batchInvalidFile': 'Only .txt or .md files are supported: {name}',
    'ui.fileReadError': 'Could not read file: ',
    'ui.batchStart': 'Start conversion',
    'ui.batchCancelWork': 'Cancel conversion',
    'ui.batchCancelPending': 'Will stop after the current operation finishes.',
    'ui.batchEmptyFile': 'The file is empty.',
    'ui.batchClose': 'Close',
    'ui.batchPickFolderFirst': 'Choose an output folder first.',
    'ui.batchReady': '{count} files selected. Ready to convert.',
    'ui.batchProcessing': 'Converting {current}/{total}: {name}',
    'ui.batchLoadingModel': 'Loading speech model...',
    'ui.batchPreparingWorker': 'Preparing the on-device model. The first download may take a while...',
    'ui.batchServerProcessing': 'Generating speech via Microsoft Edge TTS on the server: {name} — elapsed {elapsed}.',
    'ui.batchGeneratingChunk': 'Generating speech chunk {current}/{total} — elapsed {elapsed}.',
    'ui.batchEncoding': 'Encoding MP3 — elapsed {elapsed}.',
    'ui.batchChunkProgress': 'Generating chunk {current}/{total}',
    'ui.batchSaved': 'Saved {name}',
    'ui.batchCancelled': 'Cancelled. No further files were processed.',
    'ui.batchFinished': 'Complete: {success}/{total} files saved.',
    'ui.batchFinishedErrors': 'Complete: {success}/{total} files saved, {errors} failed.',
    'ui.batchError': 'Error: {message}',
    'ui.batchPending': 'Pending',
    'ui.batchActive': 'Processing',
    'ui.batchDone': 'Saved',
    'ui.batchFailed': 'Failed',
    'ui.batchCancelledFile': 'Cancelled',
    'ui.batchFolderPermission': 'Cannot write to the selected folder. Choose it again and grant permission.',
    'ui.ph': 'Type or paste text here...',
    'ui.hint': 'Microsoft Edge neural voices — internet required. Run server with: <code>node server.js</code>',
    'ui.localHint': 'Runs on your device to reduce server load. Privacy: text is processed in your browser and is not sent to the server. The first model download is about 38 MB per language. Xenova ONNX MMS models: <a href="https://huggingface.co/Xenova/mms-tts-vie" target="_blank" rel="noopener">Vietnamese</a>, <a href="https://huggingface.co/Xenova/mms-tts-eng" target="_blank" rel="noopener">English</a>, licensed <a href="https://creativecommons.org/licenses/by-nc/4.0/" target="_blank" rel="noopener">CC BY-NC 4.0 (non-commercial only)</a>. Runtime: <a href="/node_modules/@huggingface/transformers/LICENSE" target="_blank" rel="noopener">Transformers.js (Apache-2.0)</a>. MP3 encoder: <a href="https://github.com/zhuker/lamejs" target="_blank" rel="noopener">LAME.js (LGPL-3.0)</a>.',
    'ui.localLoading': 'Loading speech model: ',
    'ui.localGenerating': 'Generating speech on this device: ',
    'ui.localUnsupported': 'On-device mode supports Vietnamese and English only.',
    'ui.localVoice': 'Default MMS voice',
    'ui.needText': 'Please enter some text first.',
    'ui.generating': 'Generating voice, please wait...',
    'ui.streaming': 'Playing while generating ',
    'ui.playing': 'Playing...', 'ui.paused': 'Paused.', 'ui.stopped': 'Stopped.',
    'ui.done': 'Finished.', 'ui.error': 'Error: ', 'ui.playErr': 'Playback error.',
    'ui.blocked': 'Audio ready but browser blocked playback. Press Play again.',
    'ui.ready': 'Ready to play: ', 'ui.reading': 'Reading ', 'ui.files': ' file(s)...',
    'ui.noVoice': 'No voice for this language', 'ui.voiceLoadErr': 'Failed to load voice list',
    'ui.fileOf': 'File ', 'ui.of': '/', 'ui.serverHint': 'Open the app via http://localhost:3000 (run: node server.js)',
    'ui.footerTitle': 'Support the author', 'ui.donateLink': 'Donate now',
    'ui.donateHint': 'Scan the QR code to support this project',
    'ui.visits': 'Visits:',
  },
};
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

function audioConfigKey() {
  return JSON.stringify({
    engine: engineEl.value,
    lang: langEl.value,
    voice: engineEl.value === 'server' ? voiceEl.value : '',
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
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error || new Error('Could not read the selected file'));
    reader.onabort = () => reject(new Error('Reading the selected file was interrupted'));
    reader.readAsText(file);
  });
}

window.addTextFiles = async function (list) {
  if (!list.length) return;
  statusEl.textContent = t('ui.reading') + list.length + t('ui.files');
  let added = 0;
  const errors = [];
  for (const f of list) {
    if (!/\.(txt|md)$/i.test(f.name)) {
      errors.push(t('ui.batchInvalidFile').replace('{name}', f.name));
      continue;
    }
    try {
      const text = await readTextFile(f);
      files.push({ name: f.name, text, audioUrl: null, prefetching: false });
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
function updateEngineMode() {
  const localOption = engineEl.querySelector('option[value="local"]');
  const supportsLocal = !!LOCAL_MODEL_IDS[langEl.value];
  localOption.disabled = !supportsLocal;
  if (engineEl.value === 'local' && !supportsLocal) {
    engineEl.value = 'server';
    statusEl.textContent = t('ui.localUnsupported');
  }
  const isLocal = engineEl.value === 'local';
  batchConvertBtn.style.display = isLocal ? '' : 'none';
  voiceEl.disabled = isLocal;
  document.getElementById('serverHint').style.display = isLocal ? 'none' : '';
  document.getElementById('localHint').style.display = isLocal ? '' : 'none';
  if (isLocal) {
    voiceEl.innerHTML = '<option value="">' + t('ui.localVoice') + '</option>';
  }
}

async function loadVoices() {
  updateEngineMode();
  if (engineEl.value === 'local') return;
  try {
    const res = await fetch('/voices');
    const voices = await res.json();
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
engineEl.addEventListener('change', loadVoices);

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
  const next = currentFile + 1;
  if (next < 0 || next >= files.length) return;
  const f = files[next];
  const config = audioConfigKey();
  const text = f?.text.trim();
  if (!f || isFileAudioCurrent(f, config, text) || f.prefetching) return;
  f.prefetching = true;
  f.prefetchConfig = config;
  const audioPromise = engineEl.value === 'local'
    ? createLocalMp3(text, langEl.value, { background: true })
    : fetch('/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: f.text,
      lang: langEl.value,
      voice: voiceEl.value || '',
      rate: '+0%', // tốc độ chỉnh bằng playbackRate ở player
      volume: '+0%', // âm lượng chỉnh bằng player.volume
    }),
  }).then(r => {
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.blob();
  });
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
      if (engineEl.value === 'local') {
        blob = await createLocalMp3(text);
      } else {
        const res = await fetch('/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text,
            lang: langEl.value,
            voice: voiceEl.value || '',
            rate: '+0%',
            volume: '+0%',
          }),
        });
        if (!res.ok) throw new Error(await res.text());
        blob = await res.blob();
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
      const response = await fetch('/tts-stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(await response.text());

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
    if (engineEl.value === 'local') {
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
    if (progressivePlaybackSupported()) {
      try {
        await playProgressively(text, requestBody, config);
        return;
      } catch (e) {
        if (e.name === 'AbortError') throw e;
        console.log('Progressive playback failed, retrying full audio:', e.message);
      }
    }

    const res = await fetch('/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody),
    });
    if (!res.ok) throw new Error(await res.text());
    const blob = await res.blob();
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
