import { fetchTts, httpError, t } from './app.js';

const LS_PROVIDER = 'paidProvider';
const LS_API_KEY = 'paidApiKey';
const LS_REGION = 'paidRegion';

function lsGet(key, fallback = '') {
  try { return localStorage.getItem(key) || fallback; } catch { return fallback; }
}

function lsSet(key, value) {
  try { localStorage.setItem(key, value); } catch {}
}

export function isValidPaidKey(provider, apiKey) {
  const k = (apiKey || '').trim();
  if (!k) return false;
  if (provider === 'google') return /^AIza[0-9A-Za-z_-]{20,}$/.test(k);
  return /^[0-9a-f]{32}$/i.test(k); // Azure subscription key: 32 ký tự hex
}

export function getPaidConfig() {
  const apiKey = lsGet(LS_API_KEY).trim();
  const provider = lsGet(LS_PROVIDER, 'azure') === 'google' ? 'google' : 'azure';
  if (!isValidPaidKey(provider, apiKey)) return null;
  const region = lsGet(LS_REGION, 'southeastasia').trim() || 'southeastasia';
  return { provider, apiKey, region };
}

export function paidConfigKey() {
  const c = getPaidConfig();
  return c ? JSON.stringify([c.provider, c.region, c.apiKey]) : '';
}

export function paidVoicesUrl() {
  const c = getPaidConfig();
  if (!c) return null;
  const q = new URLSearchParams({ provider: c.provider, apiKey: c.apiKey, region: c.region });
  return '/voices-paid?' + q.toString();
}

export async function synthesizePaid(text, { lang, voice, rate, volume, signal } = {}) {
  const config = getPaidConfig();
  if (!config) throw new Error(t('ui.paidNoKey'));
  const res = await fetchTts('/tts-paid', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...config,
      text,
      lang: lang || 'vi',
      voice: voice || '',
      rate: rate || '+0%',
      pitch: '+0Hz',
      volume: volume || '+0%',
    }),
    signal,
  }, { retries: 3 });
  if (!res.ok) throw httpError(await res.text(), res.status);
  const blob = await res.blob();
  if (!blob.size) throw new Error(t('ui.paidEmptyAudio'));
  return blob;
}

// ===== UI cấu hình dùng chung cho cả 2 tab =====
(function initPaidConfigUI() {
  const providerEl = document.getElementById('paidProvider');
  const keyEl = document.getElementById('paidApiKey');
  const regionEl = document.getElementById('paidRegion');
  if (!providerEl || !keyEl || !regionEl) return;

  providerEl.value = lsGet(LS_PROVIDER, 'azure') === 'google' ? 'google' : 'azure';
  keyEl.value = lsGet(LS_API_KEY);
  regionEl.value = lsGet(LS_REGION, 'southeastasia');

  const syncRegionVisibility = () => {
    regionEl.style.display = providerEl.value === 'azure' ? '' : 'none';
  };
  syncRegionVisibility();

  const notifyConfigChange = () => {
    document.dispatchEvent(new Event('paidconfigchange'));
  };
  providerEl.addEventListener('change', () => {
    lsSet(LS_PROVIDER, providerEl.value);
    syncRegionVisibility();
    notifyConfigChange();
  });
  keyEl.addEventListener('change', () => {
    lsSet(LS_API_KEY, keyEl.value.trim());
    notifyConfigChange();
  });
  keyEl.addEventListener('input', () => lsSet(LS_API_KEY, keyEl.value.trim()));
  regionEl.addEventListener('change', () => {
    lsSet(LS_REGION, regionEl.value.trim());
    notifyConfigChange();
  });
  regionEl.addEventListener('input', () => lsSet(LS_REGION, regionEl.value.trim()));
})();
