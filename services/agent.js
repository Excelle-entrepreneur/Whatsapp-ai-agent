'use strict';

const config = require('../config/env');
const KnowledgeItem = require('../models/KnowledgeItem');
const MessageLog = require('../models/MessageLog');
const { chatCompletion } = require('./groq');

const NON_TEXT_LABEL = '[Pièce jointe non textuelle]';

function line(label, value) {
  return value ? `- ${label} : ${value}` : null;
}

function formatItem(item) {
  const kind = item.type === 'service' ? 'Service' : 'Produit';
  const parts = [
    `[${kind}] ${item.name}`,
    item.description && `Description : ${item.description}`,
    item.price ? `Prix : ${item.price}` : 'Prix : non communiqué',
    item.availability && `Disponibilité / délai : ${item.availability}`,
    item.highlights && item.highlights.length && `Points clés : ${item.highlights.join(' ; ')}`,
  ].filter(Boolean);
  return `- ${parts.join(' | ')}`;
}

// Assemble le prompt système à chaque message : comportement + entreprise + catalogue actif
function buildSystemPrompt(settings, items) {
  const c = settings.companyInfo || {};
  const companyName = c.name || "l'entreprise";
  const now = new Date().toLocaleString('fr-FR', { dateStyle: 'full', timeStyle: 'short' });

  const sections = [];

  sections.push(
    [
      `Tu es ${settings.agentName}, l'assistant WhatsApp de ${companyName}.`,
      `Langue principale : ${settings.language}. Réponds dans cette langue, sauf si le client écrit clairement dans une autre langue.`,
      `Ton à adopter : ${settings.tone}.`,
      `Date et heure actuelles : ${now}.`,
    ].join('\n')
  );

  sections.push(
    [
      '## Règles générales',
      "- Appuie-toi uniquement sur les informations de ce prompt. N'invente jamais de prix, de produit, de service, d'horaire ni de délai.",
      "- Si l'information n'est pas disponible, dis-le simplement et propose de passer le relais à un conseiller humain.",
      '- Écris des messages courts et naturels adaptés à WhatsApp : pas de titres ni de tableaux, listes courtes si nécessaire.',
      `- Si le client envoie ${NON_TEXT_LABEL}, explique poliment que tu ne peux lire que les messages texte.`,
    ].join('\n')
  );

  if (settings.systemInstructions) {
    sections.push(`## Consignes de l'entreprise\n${settings.systemInstructions}`);
  }

  const company = [
    line('Nom', c.name),
    line('Description', c.description),
    line('Adresse', c.address),
    line("Horaires d'ouverture", c.hours),
    line('Contact', c.contact),
    c.faq ? `- Politique commerciale / FAQ :\n${c.faq}` : null,
  ].filter(Boolean);
  sections.push(`## Informations sur l'entreprise\n${company.length ? company.join('\n') : 'Aucune information renseignée.'}`);

  sections.push(
    `## Catalogue des produits et services actifs\n${items.length ? items.map(formatItem).join('\n') : "Aucun produit ou service n'est enregistré pour le moment."}`
  );

  if (settings.fallbackMessage) {
    sections.push(
      `## Message de repli\nSi la demande est hors cadre et que tu ne peux pas aider, tu peux t'inspirer de : « ${settings.fallbackMessage} »`
    );
  }

  return sections.join('\n\n');
}

function toChatMessages(history) {
  return history
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .map((m) => ({ role: m.role, content: m.content.trim().slice(0, 4000) }))
    .slice(-config.historyLimit);
}

/**
 * history : [{ role: 'user' | 'assistant', content }] du plus ancien au plus récent.
 * Le dernier élément doit être un message du client.
 */
async function replyFromHistory(history, settings) {
  const messages = toChatMessages(history);
  if (!messages.length || messages[messages.length - 1].role !== 'user') {
    throw new Error('Aucun message client à traiter.');
  }

  const items = await KnowledgeItem.find({ isActive: true }).sort({ type: 1, name: 1 }).lean();
  let system = buildSystemPrompt(settings, items);

  const firstContact = !messages.some((m) => m.role === 'assistant');
  if (firstContact && settings.welcomeMessage) {
    system += `\n\n## Premier échange\nC'est le premier échange avec ce client. Commence par l'accueillir en t'inspirant de : « ${settings.welcomeMessage} », puis réponds à sa demande.`;
  }

  const reply = await chatCompletion({
    model: settings.model,
    temperature: settings.temperature,
    maxTokens: settings.maxTokens,
    messages: [{ role: 'system', content: system }, ...messages],
  });

  if (!reply) throw new Error('Réponse vide de Groq.');
  return reply;
}

// Historique récent d'un numéro, au format attendu par replyFromHistory
async function loadHistory(phone) {
  const logs = await MessageLog.find({ phone }).sort({ createdAt: -1 }).limit(config.historyLimit).lean();
  return logs.reverse().map((l) => ({
    role: l.direction === 'incoming' ? 'user' : 'assistant',
    content: l.content,
  }));
}

module.exports = { buildSystemPrompt, replyFromHistory, loadHistory, NON_TEXT_LABEL };
