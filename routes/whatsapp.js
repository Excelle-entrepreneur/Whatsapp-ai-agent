'use strict';

const express = require('express');
const whatsapp = require('../services/whatsapp');
const { asyncHandler } = require('./middleware');

const router = express.Router();

router.get('/status', (req, res) => {
  const { status, qrCode, connectedNumber } = whatsapp.getStatus();
  res.json({ status, qrCode, connectedNumber });
});

router.post(
  '/logout',
  asyncHandler(async (req, res) => {
    await whatsapp.logout();
    res.json({ ok: true });
  })
);

module.exports = router;
