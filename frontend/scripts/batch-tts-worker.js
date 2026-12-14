const modelIds = {
  vi: 'Xenova/mms-tts-vie',
  en: 'Xenova/mms-tts-eng',
};
const pipelines = new Map();
const cancelledRequests = new Set();
let lamejsPromise;
let transformersPromise;

function splitText(text, maxLength = 500) {
  const chunks = [];
  let rest = text.trim();
  const boundaries = ['.', '!', '?', '。', '！', '？', '\n'];
  while (rest.length > maxLength) {
    let cut = -1;
    for (const boundary of boundaries) {
      cut = Math.max(cut, rest.lastIndexOf(boundary, maxLength));
    }
    if (cut < maxLength * 0.5) cut = maxLength - 1;
    chunks.push(rest.slice(0, cut + 1).trim());
    rest = rest.slice(cut + 1).trim();
  }
  if (rest) chunks.push(rest);
  return chunks;
}

async function getPipeline(language, onProgress) {
  if (!modelIds[language]) throw new Error('Unsupported local TTS language');
  if (!pipelines.has(language)) {
    const pending = (async () => {
      const { env, pipeline } = await loadTransformersRuntime();
      env.backends.onnx.wasm.wasmPaths = '/node_modules/onnxruntime-web/dist/';
      return pipeline('text-to-speech', modelIds[language], {
        progress_callback: onProgress,
      });
    })();
    pipelines.set(language, pending);
    pending.catch(() => {
      if (pipelines.get(language) === pending) pipelines.delete(language);
    });
  }
  return pipelines.get(language);
}

async function loadTransformersRuntime() {
  if (!transformersPromise) {
    transformersPromise = (async () => {
      const transformerUrl = new URL(
        '/node_modules/@huggingface/transformers/dist/transformers.web.js',
        self.location.origin,
      );
      const response = await fetch(transformerUrl);
      if (!response.ok) throw new Error(`Could not load Transformers.js (HTTP ${response.status})`);
      let source = await response.text();

      // Import maps are not available in workers, so resolve the bundle's two bare imports here.
      source = source
        .replaceAll('"onnxruntime-web/webgpu"', JSON.stringify(new URL(
          '/node_modules/onnxruntime-web/dist/ort.webgpu.bundle.min.mjs',
          self.location.origin,
        ).href))
        .replaceAll('"onnxruntime-common"', JSON.stringify(new URL(
          '/node_modules/onnxruntime-common/dist/esm/index.js',
          self.location.origin,
        ).href));

      const moduleUrl = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
      try {
        return await import(moduleUrl);
      } finally {
        URL.revokeObjectURL(moduleUrl);
      }
    })();
    transformersPromise.catch(() => {
      transformersPromise = null;
    });
  }
  return transformersPromise;
}

async function getLameJs() {
  if (self.lamejs) return self.lamejs;
  if (!lamejsPromise) {
    lamejsPromise = new Promise((resolve, reject) => {
      try {
        importScripts('/node_modules/lamejs/lame.min.js');
        if (self.lamejs) resolve(self.lamejs);
        else reject(new Error('LAME.js did not load'));
      } catch (error) {
        reject(error);
      }
    });
  }
  return lamejsPromise;
}

async function createMp3(text, language, pipeline, lamejs, id, volume = 1) {
  const gain = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 1));
  const chunks = splitText(text);
  let encoder = null;
  let sampleRate = null;
  const mp3Parts = [];

  for (let index = 0; index < chunks.length; index++) {
    if (cancelledRequests.has(id)) throw new Error('Cancelled by user');
    self.postMessage({
      id,
      type: 'progress',
      progress: { phase: 'generating', current: index + 1, total: chunks.length },
    });
    const result = await pipeline(chunks[index]);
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
    for (let sampleIndex = 0; sampleIndex < result.audio.length; sampleIndex++) {
      const sample = Math.max(-1, Math.min(1, result.audio[sampleIndex] * gain));
      pcm[sampleIndex] = sample < 0 ? sample * 32768 : sample * 32767;
    }
    for (let offset = 0; offset < pcm.length; offset += 1152) {
      const encoded = encoder.encodeBuffer(pcm.subarray(offset, Math.min(offset + 1152, pcm.length)));
      if (encoded.length) mp3Parts.push(new Uint8Array(encoded));
    }
  }

  if (cancelledRequests.has(id)) throw new Error('Cancelled by user');
  self.postMessage({ id, type: 'progress', progress: { phase: 'encoding' } });
  const tail = encoder.flush();
  if (tail.length) mp3Parts.push(new Uint8Array(tail));
  return new Blob(mp3Parts, { type: 'audio/mpeg' });
}

async function handleRequest({ id, type, language, text, volume }) {
  try {
    const pipeline = await getPipeline(language, progress => {
      self.postMessage({ id, type: 'progress', progress });
    });
    if (type === 'initialize') {
      self.postMessage({ id, type: 'done' });
      return;
    }

    const lamejs = await getLameJs();
    const blob = await createMp3(text, language, pipeline, lamejs, id, volume);
    self.postMessage({ id, type: 'done', blob });
  } catch (error) {
    self.postMessage({
      id,
      type: 'error',
      message: error instanceof Error ? error.message : String(error),
    });
  } finally {
    cancelledRequests.delete(id);
  }
}

const requestQueue = [];
let processingQueue = false;

async function processQueue() {
  if (processingQueue) return;
  processingQueue = true;
  try {
    while (requestQueue.length) {
      await handleRequest(requestQueue.shift());
    }
  } finally {
    processingQueue = false;
  }
}

self.addEventListener('message', event => {
  const { id, type } = event.data;
  if (type === 'cancel') {
    cancelledRequests.add(id);
    self.postMessage({ id, type: 'error', message: 'Cancelled by user' });
    return;
  }
  requestQueue.push(event.data);
  processQueue();
});
