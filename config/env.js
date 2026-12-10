'use strict';

const path = require('path');
require('dotenv').config();

const int = (value, fallback) => {
  const n = parseInt(value, 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

module.exports = {
  port: int(process.env.PORT, 3000),
  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/whatsapp_groq_agent',
  groqApiKey: (process.env.GROQ_API_KEY || '').trim(),
  groqDefaultModel: process.env.GROQ_DEFAULT_MODEL || 'qwen/qwen3-32b',
  groqUrl: 'https://api.groq.com/openai/v1/chat/completions',
  authDir: path.resolve(process.env.WA_AUTH_DIR || './.wa_auth'),
  adminUser: process.env.ADMIN_USER || 'admin',
  adminPassword: process.env.ADMIN_PASSWORD || '',
  debounceMs: int(process.env.REPLY_DEBOUNCE_MS, 2500),
  maxBatchWaitMs: int(process.env.REPLY_MAX_WAIT_MS, 10000),
  historyLimit: Math.max(1, int(process.env.HISTORY_LIMIT, 10)),
  // Les messages plus vieux que ce délai (rattrapage après une coupure) sont ignorés
  maxMessageAgeSec: 120,
};
