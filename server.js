'use strict';

const path = require('path');
const express = require('express');
const mongoose = require('mongoose');

const config = require('./config/env');
const { connectDB } = require('./config/db');
const whatsapp = require('./services/whatsapp');
const { basicAuth, apiNotFound, errorHandler } = require('./routes/middleware');

const dns = require('dns');
dns.setServers(['8.8.8.8', '1.1.1.1']);

function createApp() {
  const app = express();
  app.disable('x-powered-by');

  app.get('/health', (req, res) => {
    res.json({
      ok: true,
      uptime: Math.round(process.uptime()),
      mongo: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
      whatsapp: whatsapp.getStatus().status,
    });
  });

  app.use(basicAuth);
  app.use(express.json({ limit: '1mb' }));

  app.use('/api/whatsapp', require('./routes/whatsapp'));
  app.use('/api/settings', require('./routes/settings'));
  app.use('/api/knowledge', require('./routes/knowledge'));
  app.use('/api/conversations', require('./routes/conversations'));
  app.use('/api/test-agent', require('./routes/testAgent'));
  app.use('/api', apiNotFound);

  app.use(express.static(path.join(__dirname, 'public')));
  app.use(errorHandler);
  return app;
}

async function main() {
  try {
    await connectDB();
  } catch (err) {
    console.error(`[mongo] Connexion impossible (${config.mongoUri}) : ${err.message}`);
    process.exit(1);
  }

  if (!config.groqApiKey) {
    console.warn('[groq] GROQ_API_KEY est vide : l’agent ne pourra pas répondre tant qu’elle n’est pas renseignée dans .env.');
  }

  const server = createApp().listen(config.port, () => {
    console.log(`[server] Interface disponible sur http://localhost:${config.port}`);
  });

  whatsapp.start().catch((err) => console.error('[whatsapp] Démarrage impossible :', err.message));

  const shutdown = async (signal) => {
    console.log(`\n[server] ${signal} reçu, arrêt en cours…`);
    server.close();
    await whatsapp.stop();
    await mongoose.connection.close().catch(() => {});
    process.exit(0);
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

// Une erreur isolée (ex. coupure réseau WhatsApp) ne doit pas faire tomber le serveur
process.on('unhandledRejection', (reason) => console.error('[process] Promesse rejetée :', reason));
process.on('uncaughtException', (err) => console.error('[process] Exception non interceptée :', err));

main();
