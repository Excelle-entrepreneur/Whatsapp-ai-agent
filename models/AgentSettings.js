'use strict';

const mongoose = require('mongoose');
const config = require('../config/env');

const str = (def = '') => ({ type: String, default: def, trim: true });

const agentSettingsSchema = new mongoose.Schema(
  {
    // Document unique : toute l'application lit et écrit la clé "default"
    key: { type: String, default: 'default', unique: true, immutable: true },
    isActive: { type: Boolean, default: true },
    agentName: { type: String, default: 'Assistant', trim: true, required: true },
    model: { type: String, default: config.groqDefaultModel, trim: true, required: true },
    temperature: { type: Number, default: 0.5, min: 0, max: 2 },
    maxTokens: { type: Number, default: 512, min: 16, max: 8192 },
    tone: str('professionnel'),
    language: str('français'),
    systemInstructions: str(
      "Ne jamais inventer de prix, de délai ou de disponibilité. Si la demande sort du cadre de l'entreprise ou si tu n'as pas l'information, propose de passer le relais à un conseiller humain. Reste poli et concis."
    ),
    welcomeMessage: str("Bonjour ! Je suis l'assistant virtuel. Comment puis-je vous aider ?"),
    fallbackMessage: str(
      'Désolé, je rencontre un souci technique. Un conseiller humain vous répondra dès que possible.'
    ),
    companyInfo: {
      name: str(),
      description: str(),
      address: str(),
      hours: str(),
      contact: str(),
      faq: str(),
    },
  },
  { timestamps: true }
);

agentSettingsSchema.statics.getSingleton = async function getSingleton() {
  let doc = await this.findOne({ key: 'default' });
  if (doc) return doc;
  try {
    doc = await this.create({ key: 'default' });
  } catch (err) {
    if (err.code !== 11000) throw err; // créé en parallèle par une autre requête
    doc = await this.findOne({ key: 'default' });
  }
  return doc;
};

module.exports = mongoose.model('AgentSettings', agentSettingsSchema);
