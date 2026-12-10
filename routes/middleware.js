'use strict';

const crypto = require('crypto');
const config = require('../config/env');

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const digest = (value) => crypto.createHash('sha256').update(String(value)).digest();
const safeEqual = (a, b) => crypto.timingSafeEqual(digest(a), digest(b));

// Protection facultative : active uniquement si ADMIN_PASSWORD est défini
function basicAuth(req, res, next) {
  if (!config.adminPassword || req.path === '/health') return next();

  const [scheme, encoded] = (req.headers.authorization || '').split(' ');
  if (scheme === 'Basic' && encoded) {
    const decoded = Buffer.from(encoded, 'base64').toString('utf8');
    const sep = decoded.indexOf(':');
    const user = decoded.slice(0, sep);
    const pass = decoded.slice(sep + 1);
    if (sep !== -1 && safeEqual(user, config.adminUser) && safeEqual(pass, config.adminPassword)) return next();
  }
  res.set('WWW-Authenticate', 'Basic realm="Agent WhatsApp"');
  return res.status(401).send('Authentification requise.');
}

function apiNotFound(req, res) {
  res.status(404).json({ error: 'Route introuvable.' });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  let status = err.status || 500;
  let message = err.message || 'Erreur interne du serveur.';

  if (err.name === 'ValidationError') {
    status = 400;
    message = Object.values(err.errors).map((e) => e.message).join(' ');
  } else if (err.name === 'CastError') {
    status = 400;
    message = 'Identifiant invalide.';
  } else if (err.type === 'entity.parse.failed') {
    status = 400;
    message = 'Corps de requête JSON invalide.';
  } else if (status >= 500 && err.name !== 'GroqError') {
    console.error('[api]', err);
    message = 'Erreur interne du serveur.';
  }

  res.status(status).json({ error: message });
}

module.exports = { HttpError, asyncHandler, basicAuth, apiNotFound, errorHandler };
