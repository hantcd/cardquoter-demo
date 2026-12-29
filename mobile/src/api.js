import { API_BASE_URL, TOKEN } from './config';

const authHeaders = {
  Authorization: `Bearer ${TOKEN}`,
};

export async function uploadStatement(fileUri, fileName, mimeType) {
  const form = new FormData();
  form.append('file', {
    uri: fileUri,
    name: fileName,
    type: mimeType,
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 120_000);
  try {
    const response = await fetch(`${API_BASE_URL}/upload/statement`, {
      method: 'POST',
      headers: authHeaders,
      body: form,
      signal: controller.signal,
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`Upload failed (${response.status}): ${text}`);
    }

    return response.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function extractFees(fileId) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 600_000);
  try {
    const response = await fetch(`${API_BASE_URL}/extract/${fileId}`, {
      method: 'POST',
      headers: authHeaders,
      signal: controller.signal,
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`Extraction failed (${response.status}): ${text}`);
    }

    return response.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function pollExtractionStatus(statementId) {
  const response = await fetch(
    `${API_BASE_URL}/extract/${statementId}/status`,
    { method: 'GET', headers: authHeaders }
  );
  if (!response.ok) throw new Error(`Status check failed`);
  return response.json();
}

export async function updateFeeItems(statementId, feeItems) {
  const response = await fetch(`${API_BASE_URL}/extract/${statementId}/fees`, {
    method: 'PATCH',
    headers: {
      ...authHeaders,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ fee_items: feeItems }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Update failed (${response.status}): ${text}`);
  }

  return response.json();
}

export function statementFileRequest(statementId) {
  return {
    url: `${API_BASE_URL}/extract/${statementId}/file`,
    headers: { ...authHeaders },
  };
}

export async function generateQuote(statementId, rateCardOverride = null, theirTerminalOverride = 0, terminalCount = 1) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60_000);
  const payload = { statement_id: statementId, terminal_count: terminalCount };
  if (rateCardOverride) payload.rate_card_override = rateCardOverride;
  if (theirTerminalOverride > 0) payload.their_terminal_override = theirTerminalOverride;
  try {
    const response = await fetch(`${API_BASE_URL}/quotes/generate`, {
      method: 'POST',
      headers: {
        ...authHeaders,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`Quote generation failed (${response.status}): ${text}`);
    }

    return response.json();
  } finally {
    clearTimeout(timer);
  }
}
