'use strict';

const express = require('express');
const AgentSettings = require('../models/AgentSettings');
const { HttpError, asyncHandler } = require('./middleware');

const router = express.Router();

const TEXT_FIELDS = ['agentName', 'model', 'tone', 'language', 'systemInstructions', 'welcomeMessage', 'fallbackMessage'];
const COMPANY_FIELDS = ['name', 'description', 'address', 'hours', 'contact', 'faq'];

function numberInRange(value, min, max, label, integer) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max || (integer && !Number.isInteger(n))) {
    throw new HttpError(400, `${label} doit être ${integer ? 'un entier' : 'un nombre'} entre ${min} et ${max}.`);
  }
  return n;
}

function pickSettings(body) {
  const update = {};
  if (body.isActive !== undefined) update.isActive = Boolean(body.isActive);

  for (const key of TEXT_FIELDS) {
    if (typeof body[key] === 'string') update[key] = body[key].trim();
  }
  if (body.temperature !== undefined) update.temperature = numberInRange(body.temperature, 0, 2, 'La température', false);
  if (body.maxTokens !== undefined) update.maxTokens = numberInRange(body.maxTokens, 16, 8192, 'La longueur maximale', true);

  if (body.companyInfo && typeof body.companyInfo === 'object') {
    for (const key of COMPANY_FIELDS) {
      if (typeof body.companyInfo[key] === 'string') update[`companyInfo.${key}`] = body.companyInfo[key].trim();
    }
  }
  return update;
}

router.get(
  '/',
  asyncHandler(async (req, res) => {
    res.json(await AgentSettings.getSingleton());
  })
);

router.put(
  '/',
  asyncHandler(async (req, res) => {
    await AgentSettings.getSingleton(); // garantit l'existence du document
    const update = pickSettings(req.body || {});
    const settings = await AgentSettings.findOneAndUpdate(
      { key: 'default' },
      { $set: update },
      { new: true, runValidators: true }
    );
    res.json(settings);
  })
);

module.exports = router;
