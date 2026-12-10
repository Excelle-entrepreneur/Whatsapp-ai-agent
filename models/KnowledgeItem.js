'use strict';

const mongoose = require('mongoose');

const knowledgeItemSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ['product', 'service'], required: true, default: 'product' },
    name: { type: String, required: [true, 'Le nom est obligatoire.'], trim: true, maxlength: 200 },
    description: { type: String, default: '', trim: true, maxlength: 4000 },
    price: { type: String, default: '', trim: true, maxlength: 200 },
    availability: { type: String, default: '', trim: true, maxlength: 300 },
    highlights: { type: [String], default: [] },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('KnowledgeItem', knowledgeItemSchema);
