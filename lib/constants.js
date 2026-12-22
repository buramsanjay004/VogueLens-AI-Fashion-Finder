// Shared constants, platform detectors, e-commerce stores, and fashion taxonomy.

export const STORAGE_KEYS = {
  SESSION_CAPTURE: 'voguelens_session_capture',
  SESSION_ANALYSIS: 'voguelens_session_analysis',
  LOCAL_SETTINGS: 'voguelens_settings',
  LOCAL_SAVED: 'voguelens_saved_looks',
};

export const SUPPORTED_PLATFORMS = [
  { id: 'instagram', label: 'Instagram', hosts: ['instagram.com'], cropHint: 'instagram' },
  { id: 'facebook', label: 'Facebook', hosts: ['facebook.com', 'fb.com'], cropHint: 'center' },
  { id: 'pinterest', label: 'Pinterest', hosts: ['pinterest.com', 'pinterest.in', 'pin.it'], cropHint: 'center' },
];

export const STORES = [
  {
    id: 'amazon',
    name: 'Amazon',
    domain: 'amazon.in',
    accent: '#C97A10',
    badgeBg: '#FFF4E5',
    badgeText: '#8A4F04',
    buildUrl: (query, budget) => {
      const params = new URLSearchParams({ k: query, i: 'apparel' });
      if (budget?.min != null) params.set('low-price', String(budget.min));
      if (budget?.max != null) params.set('high-price', String(budget.max));
      return `https://www.amazon.in/s?${params.toString()}`;
    },
  },
  {
    id: 'myntra',
    name: 'Myntra',
    domain: 'myntra.com',
    accent: '#D42E65',
    badgeBg: '#FDECF2',
    badgeText: '#9E1B47',
    buildUrl: (query, budget) => {
      const slug = encodeURIComponent(
        query
          .toLowerCase()
          .replace(/[^a-z0-9\s-]/g, ' ')
          .trim()
          .replace(/\s+/g, '-')
      );
      const url = new URL(`https://www.myntra.com/${slug}`);
      if (budget?.min != null || budget?.max != null) {
        const min = budget?.min ?? 0;
        const max = budget?.max ?? 50000;
        url.searchParams.set('f', `Price:${min}.0 TO ${max}.0`);
      }
      return url.toString();
    },
  },
  {
    id: 'flipkart',
    name: 'Flipkart',
    domain: 'flipkart.com',
    accent: '#1F5FC4',
    badgeBg: '#EBF2FD',
    badgeText: '#15448F',
    buildUrl: (query, budget) => {
      const params = new URLSearchParams({ q: query });
      if (budget?.min != null || budget?.max != null) {
        const min = budget?.min ?? 0;
        const max = budget?.max ?? 'Max';
        params.append('p[]', `facets.price_range.from=${min}`);
        if (max !== 'Max') params.append('p[]', `facets.price_range.to=${max}`);
      }
      return `https://www.flipkart.com/search?${params.toString()}`;
    },
  },
  {
    id: 'ajio',
    name: 'AJIO',
    domain: 'ajio.com',
    accent: '#2D434D',
    badgeBg: '#ECF1F3',
    badgeText: '#23353E',
    buildUrl: (query, budget) => {
      const params = new URLSearchParams({ text: query });
      if (budget?.min != null || budget?.max != null) {
        const min = budget?.min ?? 0;
        const max = budget?.max ?? 50000;
        params.set('query', `:relevance:pricerange:${min}-${max}`);
      }
      return `https://www.ajio.com/search/?${params.toString()}`;
    },
  },
];

export const BUDGET_PRESETS = [
  { id: 'any', label: 'Any price', min: null, max: null },
  { id: 'under-1000', label: 'Under ₹1,000', min: null, max: 1000 },
  { id: '1000-2500', label: '₹1k – ₹2.5k', min: 1000, max: 2500 },
  { id: '2500-5000', label: '₹2.5k – ₹5k', min: 2500, max: 5000 },
  { id: '5000-plus', label: '₹5,000+', min: 5000, max: null },
];

export const DEFAULT_SETTINGS = {
  analysisProvider: 'auto', // 'auto' | 'gemini' | 'cloud_vision' | 'local'
  searchProvider: 'auto', // 'auto' | 'gemini_grounded' | 'serpapi_shopping' | 'serpapi_lens' | 'smart_links'
  geminiApiKey: '',
  geminiModel: 'gemini-3.5-flash',
  cloudVisionApiKey: '',
  serpApiKey: '',
  imgbbApiKey: '', // Optional, used only when serpapi_lens is explicitly chosen
  region: 'in',
  gender: 'auto', // 'auto' | 'men' | 'women' | 'unisex' | 'kids'
  autoAnalyzeOnCapture: false,
  enabledStores: ['amazon', 'myntra', 'flipkart', 'ajio'],
};

export const FASHION_TAXONOMY = {
  gender: [
    { value: 'auto', label: 'Auto / Neutral' },
    { value: 'men', label: 'Men' },
    { value: 'women', label: 'Women' },
    { value: 'unisex', label: 'Unisex' },
    { value: 'kids', label: 'Kids' },
  ],
  garmentType: [
    'T-Shirt',
    'Oversized T-Shirt',
    'Polo T-Shirt',
    'Shirt',
    'Casual Shirt',
    'Formal Shirt',
    'Hoodie',
    'Sweatshirt',
    'Sweater',
    'Jacket',
    'Denim Jacket',
    'Bomber Jacket',
    'Blazer',
    'Coat',
    'Top',
    'Crop Top',
    'Tank Top',
    'Blouse',
    'Jeans',
    'Trousers',
    'Chinos',
    'Cargo Pants',
    'Joggers',
    'Shorts',
    'Skirt',
    'Dress',
    'Maxi Dress',
    'Midi Dress',
    'Mini Dress',
    'Bodycon Dress',
    'A-Line Dress',
    'Wrap Dress',
    'Fit & Flare Dress',
    'Slip Dress',
    'Shirt Dress',
    'Gown',
    'Jumpsuit',
    'Co-ord Set',
    'Kurta',
    'Kurta Set',
    'Nehru Jacket',
    'Sherwani',
    'Anarkali',
    'Saree',
    'Lehenga',
    'Activewear',
    'Outfit',
  ],
  silhouette: [
    'Regular Fit',
    'Slim Fit',
    'Oversized',
    'Relaxed Fit',
    'Boxy',
    'Tailored',
    'Athletic',
    'Straight',
    'A-Line',
    'Bodycon',
    'Fit & Flare',
    'Flowy',
    'Wrap',
    'Pleated',
    'Tiered',
    'Cropped',
  ],
  neckline: [
    'Crew Neck',
    'Round Neck',
    'V-Neck',
    'Polo Collar',
    'Spread Collar',
    'Mandarin Collar',
    'Henley',
    'Hooded',
    'High Neck',
    'Turtleneck',
    'Square Neck',
    'Sweetheart',
    'Halter',
    'Off-Shoulder',
    'Boat Neck',
  ],
  sleeveStyle: [
    'Half Sleeve',
    'Short Sleeve',
    'Long Sleeve',
    'Full Sleeve',
    'Drop Shoulder',
    'Sleeveless',
    '3/4 Sleeve',
    'Raglan Sleeve',
    'Puff Sleeve',
    'Cap Sleeve',
    'Spaghetti Strap',
  ],
  length: [
    'Regular',
    'Cropped',
    'Hip-Length',
    'Longline',
    'Full-Length',
    'Short',
    'Mini',
    'Knee-Length',
    'Midi',
    'Maxi',
    'Floor-Length',
    'Ankle-Length',
  ],
  pattern: [
    'Solid',
    'Graphic Print',
    'Typography',
    'Colorblock',
    'Striped',
    'Checkered',
    'Floral',
    'Polka Dot',
    'Geometric',
    'Abstract',
    'Embroidered',
    'Tie-Dye',
    'Camouflage',
    'Self-Design',
    'Logo',
    'Lace',
    'Animal Print',
    'Paisley',
    'Sequined',
  ],
  fabric: [
    'Cotton',
    'Organic Cotton',
    'Jersey',
    'Pique',
    'Fleece',
    'French Terry',
    'Linen',
    'Polyester',
    'Dry-Fit',
    'Denim',
    'Twill',
    'Corduroy',
    'Wool',
    'Knit',
    'Satin',
    'Silk',
    'Chiffon',
    'Georgette',
    'Velvet',
    'Crepe',
    'Rayon',
  ],
  occasion: [
    'Casual',
    'Streetwear',
    'Everyday',
    'Gym / Sports',
    'Office',
    'Formal',
    'Party',
    'Cocktail',
    'Festive',
    'Wedding',
    'Travel',
    'Beach',
    'Date Night',
  ],
};

export const QUICK_GARMENT_CHIPS = [
  'T-Shirt',
  'Oversized T-Shirt',
  'Polo T-Shirt',
  'Shirt',
  'Hoodie',
  'Jacket',
  'Jeans',
  'Kurta',
  'Top',
  'Dress',
  'Saree',
];

/**
 * Identify platform metadata from a tab URL.
 * @param {string} url
 */
export function detectPlatform(url = '') {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    for (const platform of SUPPORTED_PLATFORMS) {
      if (platform.hosts.some((h) => host === h || host.endsWith(`.${h}`))) {
        return {
          id: platform.id,
          label: platform.label,
          hostname: host,
          cropHint: platform.cropHint,
          isPrimary: true,
        };
      }
    }
    return {
      id: 'web',
      label: host || 'Web Page',
      hostname: host,
      cropHint: 'center',
      isPrimary: false,
    };
  } catch {
    return {
      id: 'unknown',
      label: 'Current Tab',
      hostname: '',
      cropHint: 'center',
      isPrimary: false,
    };
  }
}

/**
 * Check if a URL can be captured by Chrome's captureVisibleTab API.
 * @param {string} url
 */
export function isCapturableUrl(url = '') {
  if (!url) return false;
  const blockedPrefixes = [
    'chrome://',
    'chrome-extension://',
    'edge://',
    'about:',
    'view-source:',
    'devtools://',
    'https://chrome.google.com/webstore',
    'https://chromewebstore.google.com',
  ];
  return !blockedPrefixes.some((prefix) => url.startsWith(prefix));
}

/**
 * Estimate byte size of a base64 data URL.
 * @param {string} dataUrl
 */
export function estimateDataUrlBytes(dataUrl = '') {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return 0;
  const base64 = dataUrl.slice(commaIdx + 1);
  return Math.floor((base64.length * 3) / 4);
}

/**
 * Format bytes as a compact human-readable label.
 * @param {number} bytes
 */
export function formatBytes(bytes = 0) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
