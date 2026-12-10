'use strict';

const express = require('express');
const AgentSettings = require('../models/AgentSettings');
const agent = require('../services/agent');
const { HttpError, asyncHandler } = require('./middleware');

const router = express.Router();

// Simulateur : utilise la configuration et le catalogue actuels, sans envoyer de message WhatsApp
// ni écrire dans le journal. Corps : { message: string, history?: [{ role, content }] }
router.post(
  '/',
  asyncHandler(async (req, res) => {
    const { message, history } = req.body || {};
    if (typeof message !== 'string' || !message.trim()) throw new HttpError(400, 'Le message est obligatoire.');

    const previous = Array.isArray(history) ? history : [];
    const settings = await AgentSettings.getSingleton();
    const reply = await agent.replyFromHistory([...previous, { role: 'user', content: message }], settings);
    res.json({ reply });
  })
);

module.exports = router;
