// Secure REST client for the StyleSnap Python FastAPI backend.

import { DEFAULT_BACKEND_URL } from './config.js';

function normalizeBaseUrl(url) {
  return String(url || DEFAULT_BACKEND_URL).trim().replace(/\/+$/, '');
}

async function requestJson(baseUrl, path, options = {}) {
  const endpoint = `${normalizeBaseUrl(baseUrl)}${path}`;
  let response;
  try {
    response = await fetch(endpoint, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    });
  } catch {
    throw new Error(
      `Cannot reach StyleSnap backend at ${normalizeBaseUrl(baseUrl)}. Start it with: uvicorn app.main:app --reload --port 8000`
    );
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = data?.detail || `HTTP ${response.status}`;
    throw new Error(typeof detail === 'string' ? detail : JSON.stringify(detail));
  }
  return data;
}

export async function checkBackendHealth(baseUrl) {
  return requestJson(baseUrl, '/api/v1/health', { method: 'GET' });
}

export async function findOutfit(baseUrl, payload) {
  return requestJson(baseUrl, '/api/v1/find-outfit', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function searchProducts(baseUrl, payload) {
  return requestJson(baseUrl, '/api/v1/search', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
