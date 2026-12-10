'use strict';

const fs = require('fs/promises');
const pino = require('pino');
const QRCode = require('qrcode');
const baileys = require('@whiskeysockets/baileys');

const config = require('../config/env');
const AgentSettings = require('../models/AgentSettings');
const MessageLog = require('../models/MessageLog');
const agent = require('./agent');

const makeWASocket = baileys.default || baileys.makeWASocket;
const { useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } = baileys;

const logger = pino({ level: 'silent' });

// État exposé à l'interface via GET /api/whatsapp/status
const state = { status: 'disconnected', qrCode: null, connectedNumber: null };

let sock = null;
let starting = false;
let reconnectTimer = null;
let attempts = 0;

const pending = new Map(); // phone -> { timer, firstAt } (anti-rafale)
const chains = new Map(); // phone -> promesse en cours (une réponse à la fois par contact)

function getStatus() {
  return { ...state };
}

function setState(patch) {
  Object.assign(state, patch);
}

/* ------------------------------------------------------------------ */
/* Connexion                                                           */
/* ------------------------------------------------------------------ */

function scheduleReconnect(delay) {
  clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(() => {
    start().catch((err) => console.error('[whatsapp] Redémarrage impossible :', err.message));
  }, delay);
}

async function start() {
  if (starting || sock) return;
  starting = true;
  try {
    setState({ status: 'connecting', qrCode: null });

    await fs.mkdir(config.authDir, { recursive: true });
    const { state: authState, saveCreds } = await useMultiFileAuthState(config.authDir);
    const { version } = await fetchLatestBaileysVersion().catch(() => ({ version: undefined }));

    const socket = makeWASocket({
      version,
      auth: authState,
      logger,
      browser: ['Agent IA', 'Chrome', '1.0.0'],
      markOnlineOnConnect: false,
      syncFullHistory: false,
    });
    sock = socket;

    socket.ev.on('creds.update', saveCreds);
    socket.ev.on('connection.update', (update) => onConnectionUpdate(socket, update));
    socket.ev.on('messages.upsert', (event) => {
      if (socket !== sock) return;
      onMessagesUpsert(event).catch((err) => console.error('[whatsapp] Erreur de traitement :', err.message));
    });
  } catch (err) {
    sock = null;
    setState({ status: 'disconnected', qrCode: null, connectedNumber: null });
    console.error('[whatsapp] Échec du démarrage :', err.message);
    attempts += 1;
    scheduleReconnect(Math.min(30000, 2000 * attempts));
  } finally {
    starting = false;
  }
}

async function onConnectionUpdate(socket, update) {
  if (socket !== sock) return; // événement d'une ancienne socket
  const { connection, lastDisconnect, qr } = update;

  if (qr) {
    try {
      const dataUrl = await QRCode.toDataURL(qr, { margin: 1, width: 320 });
      setState({ status: 'qr', qrCode: dataUrl, connectedNumber: null });
      console.log('\n[whatsapp] Scannez ce QR code (ou utilisez le tableau de bord) :');
      console.log(await QRCode.toString(qr, { type: 'terminal', small: true }));
    } catch (err) {
      console.error('[whatsapp] Génération du QR impossible :', err.message);
    }
  }

  if (connection === 'connecting' && state.status !== 'qr') {
    setState({ status: 'connecting' });
  }

  if (connection === 'open') {
    attempts = 0;
    const id = (socket.user && socket.user.id) || '';
    setState({ status: 'connected', qrCode: null, connectedNumber: id.split('@')[0].split(':')[0] });
    console.log(`[whatsapp] Connecté (${state.connectedNumber}).`);
  }

  if (connection === 'close') {
    const code = lastDisconnect && lastDisconnect.error && lastDisconnect.error.output && lastDisconnect.error.output.statusCode;
    sock = null;
    setState({ status: 'disconnected', qrCode: null, connectedNumber: null });

    if (code === DisconnectReason.loggedOut) {
      console.warn('[whatsapp] Session révoquée depuis le téléphone, réinitialisation.');
      await fs.rm(config.authDir, { recursive: true, force: true }).catch(() => {});
      attempts = 0;
      scheduleReconnect(1000);
    } else {
      attempts += 1;
      const delay = code === DisconnectReason.restartRequired ? 500 : Math.min(30000, 2000 * attempts);
      console.warn(`[whatsapp] Connexion fermée (code ${code || 'inconnu'}), nouvelle tentative dans ${Math.round(delay / 1000)} s.`);
      scheduleReconnect(delay);
    }
  }
}

// Déconnexion propre : révoque la session côté WhatsApp, supprime les fichiers locaux, génère un nouveau QR
async function logout() {
  clearTimeout(reconnectTimer);
  const socket = sock;
  sock = null; // les événements de cette socket seront ignorés

  if (socket) {
    try {
      await socket.logout();
    } catch (err) {
      console.warn('[whatsapp] Déconnexion côté serveur impossible :', err.message);
    }
    try {
      socket.end(undefined);
    } catch (_) {
      /* déjà fermée */
    }
  }

  await fs.rm(config.authDir, { recursive: true, force: true });
  setState({ status: 'disconnected', qrCode: null, connectedNumber: null });
  attempts = 0;
  scheduleReconnect(800);
}

async function stop() {
  clearTimeout(reconnectTimer);
  const socket = sock;
  sock = null;
  if (socket) {
    try {
      socket.end(undefined);
    } catch (_) {
      /* ignore */
    }
  }
}

/* ------------------------------------------------------------------ */
/* Messages entrants                                                   */
/* ------------------------------------------------------------------ */

const IGNORED_CONTENT = new Set(['messageContextInfo', 'senderKeyDistributionMessage']);
const SYSTEM_CONTENT = new Set(['protocolMessage', 'reactionMessage', 'editedMessage', 'pollUpdateMessage', 'keepInChatMessage']);

function unwrap(message) {
  return (
    (message.ephemeralMessage && message.ephemeralMessage.message) ||
    (message.viewOnceMessage && message.viewOnceMessage.message) ||
    (message.viewOnceMessageV2 && message.viewOnceMessageV2.message) ||
    (message.documentWithCaptionMessage && message.documentWithCaptionMessage.message) ||
    message
  );
}

// Retourne le texte du message, un libellé si le contenu n'est pas du texte, ou null si on l'ignore
function extractText(rawMessage) {
  const m = unwrap(rawMessage);
  const text =
    m.conversation ||
    (m.extendedTextMessage && m.extendedTextMessage.text) ||
    (m.imageMessage && m.imageMessage.caption) ||
    (m.videoMessage && m.videoMessage.caption) ||
    (m.documentMessage && m.documentMessage.caption);
  if (text && text.trim()) return text.trim();

  const keys = Object.keys(m).filter((k) => !IGNORED_CONTENT.has(k));
  if (!keys.length || keys.some((k) => SYSTEM_CONTENT.has(k))) return null;
  return agent.NON_TEXT_LABEL;
}

function toSeconds(ts) {
  if (ts && typeof ts === 'object' && typeof ts.toNumber === 'function') return ts.toNumber();
  const n = Number(ts);
  return Number.isFinite(n) && n > 0 ? n : Math.floor(Date.now() / 1000);
}

async function onMessagesUpsert({ messages, type }) {
  if (type !== 'notify') return;
  for (const msg of messages) {
    try {
      await handleIncoming(msg);
    } catch (err) {
      console.error('[whatsapp] Message ignoré suite à une erreur :', err.message);
    }
  }
}

async function handleIncoming(msg) {
  if (!msg.message || !msg.key) return;
  if (msg.key.fromMe) return; // messages envoyés par le bot (ou depuis le téléphone) : ignorés

  const jid = msg.key.remoteJid;
  if (!jid || jid === 'status@broadcast' || jid.endsWith('@g.us') || jid.endsWith('@broadcast') || jid.endsWith('@newsletter')) {
    return; // groupes, statuts et chaînes : non pris en charge
  }

  if (Date.now() / 1000 - toSeconds(msg.messageTimestamp) > config.maxMessageAgeSec) return;

  const content = extractText(msg.message);
  if (!content) return;

  const phone = jid.split('@')[0].split(':')[0];
  await MessageLog.create({ phone, contactName: msg.pushName || '', direction: 'incoming', content });
  scheduleReply(phone, jid);
}

/* ------------------------------------------------------------------ */
/* Anti-spam : une seule réponse pour une rafale de messages           */
/* ------------------------------------------------------------------ */

function scheduleReply(phone, jid) {
  const now = Date.now();
  const current = pending.get(phone);
  const firstAt = current ? current.firstAt : now;
  if (current) clearTimeout(current.timer);

  const delay = Math.max(0, Math.min(config.debounceMs, firstAt + config.maxBatchWaitMs - now));
  const timer = setTimeout(() => {
    pending.delete(phone);
    const previous = chains.get(phone) || Promise.resolve();
    const next = previous
      .then(() => respond(phone, jid))
      .catch((err) => console.error(`[whatsapp] Réponse impossible pour ${phone} :`, err.message))
      .finally(() => {
        if (chains.get(phone) === next) chains.delete(phone);
      });
    chains.set(phone, next);
  }, delay);

  pending.set(phone, { timer, firstAt });
}

async function respond(phone, jid) {
  const settings = await AgentSettings.getSingleton();
  if (!settings.isActive) return;

  const socket = sock;
  if (!socket || state.status !== 'connected') {
    console.warn(`[whatsapp] Réponse à ${phone} annulée : WhatsApp n'est pas connecté.`);
    return;
  }

  const history = await agent.loadHistory(phone);
  if (!history.length || history[history.length - 1].role !== 'user') return; // déjà traité

  let reply;
  try {
    reply = await agent.replyFromHistory(history, settings);
  } catch (err) {
    console.error(`[agent] Erreur pour ${phone} :`, err.message);
    reply = settings.fallbackMessage;
  }
  if (!reply) return;

  try {
    await socket.sendPresenceUpdate('composing', jid);
  } catch (_) {
    /* indicateur de saisie facultatif */
  }

  await socket.sendMessage(jid, { text: reply });
  await MessageLog.create({ phone, direction: 'outgoing', content: reply });

  try {
    await socket.sendPresenceUpdate('paused', jid);
  } catch (_) {
    /* ignore */
  }
}

module.exports = { start, stop, logout, getStatus };
