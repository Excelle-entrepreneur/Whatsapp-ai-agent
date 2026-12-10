'use strict';

const mongoose = require('mongoose');

const messageLogSchema = new mongoose.Schema(
  {
    phone: { type: String, required: true, index: true },
    contactName: { type: String, default: '' },
    direction: { type: String, enum: ['incoming', 'outgoing'], required: true },
    content: { type: String, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

messageLogSchema.index({ phone: 1, createdAt: -1 });
messageLogSchema.index({ createdAt: -1 });

module.exports = mongoose.model('MessageLog', messageLogSchema);
