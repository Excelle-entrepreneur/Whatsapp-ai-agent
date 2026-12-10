'use strict';

const express = require('express');
const mongoose = require('mongoose');
const KnowledgeItem = require('../models/KnowledgeItem');
const { HttpError, asyncHandler } = require('./middleware');

const router = express.Router();

function pickItem(body) {
  const update = {};
  if (body.type !== undefined) {
    if (!['product', 'service'].includes(body.type)) throw new HttpError(400, 'Le type doit être "product" ou "service".');
    update.type = body.type;
  }
  for (const key of ['name', 'description', 'price', 'availability']) {
    if (typeof body[key] === 'string') update[key] = body[key].trim();
  }
  if (body.isActive !== undefined) update.isActive = Boolean(body.isActive);

  if (body.highlights !== undefined) {
    const raw = Array.isArray(body.highlights) ? body.highlights : String(body.highlights).split('\n');
    update.highlights = raw.map((h) => String(h).trim()).filter(Boolean).slice(0, 30);
  }
  return update;
}

function checkId(id) {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(400, 'Identifiant invalide.');
}

router.get(
  '/',
  asyncHandler(async (req, res) => {
    res.json(await KnowledgeItem.find().sort({ createdAt: -1 }).lean());
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const item = await KnowledgeItem.create(pickItem(req.body || {}));
    res.status(201).json(item);
  })
);

router.put(
  '/:id',
  asyncHandler(async (req, res) => {
    checkId(req.params.id);
    const item = await KnowledgeItem.findByIdAndUpdate(
      req.params.id,
      { $set: pickItem(req.body || {}) },
      { new: true, runValidators: true }
    );
    if (!item) throw new HttpError(404, 'Élément introuvable.');
    res.json(item);
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    checkId(req.params.id);
    const item = await KnowledgeItem.findByIdAndDelete(req.params.id);
    if (!item) throw new HttpError(404, 'Élément introuvable.');
    res.json({ ok: true });
  })
);

module.exports = router;
