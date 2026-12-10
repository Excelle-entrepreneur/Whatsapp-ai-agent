# Agent WhatsApp IA (Groq)

Plateforme web qui connecte un compte WhatsApp à l'API Groq. L'agent répond automatiquement selon un comportement et une base de connaissances configurables depuis l'interface.

Stack : Node.js (JavaScript pur), Express, MongoDB (Mongoose), Baileys, Groq via `fetch`, front HTML/CSS/JS pur.

## Arborescence

```
server.js              Point d'entrée Express
config/                env.js (variables), db.js (MongoDB)
models/                AgentSettings, KnowledgeItem, MessageLog
services/              whatsapp.js (Baileys), groq.js (API), agent.js (prompt + réponse)
routes/                whatsapp, settings, knowledge, conversations, testAgent, middleware
public/                index.html, styles.css, app.js
```

## Lancement en local

1. **Prérequis** : Node.js 18.17 ou plus récent, et un MongoDB accessible (local ou Atlas).
2. **Installer** :
   ```bash
   npm install
   ```
3. **Configurer** :
   ```bash
   cp .env.example .env
   ```
   Renseignez au minimum `MONGODB_URI` et `GROQ_API_KEY` (clé créée sur https://console.groq.com/keys).
4. **Démarrer** :
   ```bash
   npm start
   ```
5. Ouvrez http://localhost:3000. Sur le tableau de bord, scannez le QR code : WhatsApp, Paramètres, Appareils connectés, Connecter un appareil. Le QR s'affiche aussi dans le terminal.
6. Dans **Base de connaissances**, remplissez le profil et ajoutez vos offres, puis testez dans **Conversations et test** avant d'activer l'agent en production.

La session WhatsApp est sauvegardée dans `.wa_auth/` : au redémarrage, la reconnexion est automatique.

## Points d'attention

- **Modèle qwen3** : il produit un raisonnement interne (retiré automatiquement de la réponse) qui consomme des tokens. Prévoyez une longueur maximale de 1024 ou plus.
- **Anti-spam** : plusieurs messages d'un même contact en rafale sont regroupés en une seule réponse (`REPLY_DEBOUNCE_MS`, `REPLY_MAX_WAIT_MS`). Les messages de groupes, statuts et ceux envoyés par le compte lui-même sont ignorés, ainsi que les messages de plus de 2 minutes reçus après une coupure.
- **Erreur Groq** : le message de repli est envoyé au client et l'erreur est journalisée dans le terminal.
- **Sécurité** : l'interface n'a pas de compte utilisateur. Si le serveur est accessible depuis Internet, définissez `ADMIN_PASSWORD` dans `.env` (authentification HTTP Basic) et placez le serveur derrière HTTPS.
- **Utilisation de Baileys** : bibliothèque non officielle. Utilisez un numéro dédié et évitez les envois en masse, WhatsApp peut restreindre les comptes qui abusent.
- Ne versionnez jamais `.env` ni `.wa_auth/`.
