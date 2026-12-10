'use strict';

const mongoose = require('mongoose');
const config = require('./env');

async function connectDB() {
  mongoose.connection.on('disconnected', () => console.warn('[mongo] Connexion perdue, tentative de reconnexion…'));
  mongoose.connection.on('reconnected', () => console.log('[mongo] Reconnecté.'));
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 8000 });
  console.log('[mongo] Connecté.');
}

module.exports = { connectDB };
