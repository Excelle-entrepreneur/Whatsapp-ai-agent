'use strict';

const config = require('../config/env');

class GroqError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.name = 'GroqError';
    this.status = status;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Certains modèles (ex. qwen3) renvoient leur raisonnement entre <think>…</think>
function cleanOutput(text) {
  let out = String(text || '').replace(/<think>[\s\S]*?<\/think>/gi, '');
  const open = out.search(/<think>/i); // raisonnement tronqué par max_tokens
  if (open !== -1) out = out.slice(0, open);
  return out.trim();
}

async function chatCompletion({ model, messages, temperature, maxTokens }) {
  if (!config.groqApiKey) {
    throw new GroqError('GROQ_API_KEY est absente du fichier .env.', 500);
  }

  const body = JSON.stringify({
    model,
    messages,
    temperature,
    max_tokens: maxTokens,
  });

  for (let attempt = 0; attempt < 2; attempt += 1) {
    let res;
    try {
      res = await fetch(config.groqUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.groqApiKey}`,
        },
        body,
        signal: AbortSignal.timeout(30000),
      });
    } catch (err) {
      if (attempt === 0) {
        await sleep(1000);
        continue;
      }
      throw new GroqError(`API Groq injoignable (${err.name === 'TimeoutError' ? 'délai dépassé' : err.message}).`, 502);
    }

    if (!res.ok) {
      const data = await res.json().catch(() => null);
      const detail = (data && data.error && data.error.message) || res.statusText || 'erreur inconnue';
      const retryable = res.status === 429 || res.status >= 500;
      if (retryable && attempt === 0) {
        await sleep(1500);
        continue;
      }
      throw new GroqError(`Erreur Groq (${res.status}) : ${detail}`, res.status === 429 ? 429 : 502);
    }

    const data = await res.json();
    return cleanOutput(data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content);
  }

  throw new GroqError('Échec de l’appel à Groq.', 502);
}

module.exports = { chatCompletion, GroqError };
