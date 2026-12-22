// StyleSnap shared configuration constants

export const DEFAULT_BACKEND_URL = 'http://127.0.0.1:8000';

export const STORAGE_KEYS = {
  SETTINGS: 'stylesnap_settings',
  SESSION_CAPTURE: 'stylesnap_session_capture',
  SESSION_RESULT: 'stylesnap_session_result',
};

export const STORES = [
  { id: 'amazon', name: 'Amazon' },
  { id: 'myntra', name: 'Myntra' },
  { id: 'flipkart', name: 'Flipkart' },
  { id: 'ajio', name: 'Ajio' },
  { id: 'meesho', name: 'Meesho' },
];

export const BUDGET_OPTIONS = [
  { id: 'any', label: 'Any price', min: null, max: null },
  { id: 'under-800', label: 'Under ₹800', min: null, max: 800 },
  { id: '800-2000', label: '₹800–₹2k', min: 800, max: 2000 },
  { id: '2000-5000', label: '₹2k–₹5k', min: 2000, max: 5000 },
  { id: '5000-plus', label: '₹5,000+', min: 5000, max: null },
];

export const BLOCKED_PREFIXES = [
  'chrome://',
  'chrome-extension://',
  'edge://',
  'about:',
  'view-source:',
  'devtools://',
  'https://chrome.google.com/webstore',
  'https://chromewebstore.google.com',
];

export function isCapturableUrl(url = '') {
  if (!url) return false;
  return !BLOCKED_PREFIXES.some((prefix) => url.startsWith(prefix));
}

export function detectSiteLabel(url = '') {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '').toLowerCase();
    if (host.includes('instagram')) return 'Instagram';
    if (host.includes('facebook') || host.includes('fb.com')) return 'Facebook';
    if (host.includes('pinterest')) return 'Pinterest';
    if (host.includes('youtube')) return 'YouTube';
    return host || 'Current Tab';
  } catch {
    return 'Current Tab';
  }
}
