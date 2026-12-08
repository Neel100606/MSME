const env = require('../config/env');
const { HttpError } = require('../utils/httpError');

/**
 * Calls the internal Python AI service. Only Express talks to it; the token is never sent to the browser.
 * Failures become a 503 so the UI can say "forecasts are unavailable" instead of crashing.
 */
async function post(path, body) {
  if (!env.AI_SERVICE_TOKEN || env.AI_SERVICE_TOKEN.length < 16) {
    throw new HttpError(503, 'AI service is not configured');
  }
  let res;
  try {
    res = await fetch(`${env.AI_SERVICE_URL}/v1${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-service-token': env.AI_SERVICE_TOKEN },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new HttpError(503, 'AI service is unavailable right now');
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    console.error(`AI service ${path} returned ${res.status}: ${detail.slice(0, 200)}`);
    throw new HttpError(503, 'AI service could not complete the request');
  }
  return res.json();
}

async function health() {
  try {
    const res = await fetch(`${env.AI_SERVICE_URL}/health`, { signal: AbortSignal.timeout(2000) });
    return res.ok;
  } catch {
    return false;
  }
}

module.exports = { post, health };
