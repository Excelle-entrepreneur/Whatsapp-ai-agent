(() => {
  'use strict';

  /* ------------------------------------------------------------------ */
  /* Utilitaires                                                         */
  /* ------------------------------------------------------------------ */

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  // Création de nœuds DOM sans innerHTML : le contenu utilisateur n'est jamais interprété comme du HTML
  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props || {})) {
      if (value === null || value === undefined || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value === true ? '' : value);
    }
    for (const child of children.flat()) {
      if (child === null || child === undefined || child === false) continue;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
  }

  async function api(path, { method = 'GET', body } = {}) {
    let res;
    try {
      res = await fetch(`/api${path}`, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (_) {
      throw new Error('Le serveur est injoignable. Vérifiez qu\'il est bien démarré.');
    }
    let data = null;
    try {
      data = await res.json();
    } catch (_) {
      /* corps vide ou non JSON */
    }
    if (!res.ok) throw new Error((data && data.error) || `Erreur ${res.status}`);
    return data;
  }

  function toast(message, type = 'ok') {
    const node = el('div', { class: `toast ${type === 'error' ? 'error' : ''}`, text: message });
    $('#toasts').append(node);
    setTimeout(() => node.remove(), type === 'error' ? 6000 : 3200);
  }

  async function withBusy(button, task) {
    button.disabled = true;
    try {
      return await task();
    } finally {
      button.disabled = false;
    }
  }

  const fmtDate = (iso) =>
    new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

  const fmtPhone = (phone) => (phone ? `+${phone}` : '');

  /* ------------------------------------------------------------------ */
  /* Navigation                                                          */
  /* ------------------------------------------------------------------ */

  const VIEWS = ['dashboard', 'behavior', 'knowledge', 'conversations'];
  let currentView = 'dashboard';
  let convoTimer = null;

  function showView(name) {
    currentView = VIEWS.includes(name) ? name : 'dashboard';
    for (const view of VIEWS) $(`#view-${view}`).hidden = view !== currentView;
    for (const link of $$('.nav a')) {
      const active = link.dataset.view === currentView;
      link.classList.toggle('active', active);
      if (active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }

    clearInterval(convoTimer);
    if (currentView === 'dashboard') loadDashboardStats();
    if (currentView === 'conversations') {
      loadConversations();
      convoTimer = setInterval(() => {
        loadConversations();
        if (activePhone) loadThread(activePhone, true);
      }, 8000);
    }
  }

  window.addEventListener('hashchange', () => showView(location.hash.slice(1)));

  /* ------------------------------------------------------------------ */
  /* WhatsApp : statut en temps réel                                     */
  /* ------------------------------------------------------------------ */

  const STATUS_LABELS = { connected: 'Connecté', qr: 'QR à scanner', connecting: 'Connexion…', disconnected: 'Déconnecté' };
  const STATUS_CLASSES = { connected: 'ok', qr: 'warn', connecting: 'warn', disconnected: 'off' };
  let lastWaSignature = '';

  function setBadge(node, status) {
    node.textContent = STATUS_LABELS[status] || STATUS_LABELS.disconnected;
    node.className = `badge ${STATUS_CLASSES[status] || 'off'}`;
  }

  function renderWhatsApp(s) {
    setBadge($('#navStatus'), s.status);
    setBadge($('#waBadge'), s.status);

    const signature = `${s.status}|${s.connectedNumber || ''}|${s.qrCode ? s.qrCode.length : 0}|${(s.qrCode || '').slice(-40)}`;
    if (signature === lastWaSignature) return; // évite de recharger l'image du QR à chaque interrogation
    lastWaSignature = signature;

    const body = $('#waBody');
    body.replaceChildren();

    if (s.status === 'connected') {
      body.append(
        el('p', { class: 'wa-number', text: fmtPhone(s.connectedNumber) }),
        el('p', { class: 'hint', text: 'Le compte est lié. L\'agent répond aux messages privés reçus sur ce numéro.' })
      );
    } else if (s.status === 'qr' && s.qrCode) {
      body.append(
        el('img', { class: 'qr', src: s.qrCode, alt: 'QR code WhatsApp à scanner' }),
        el(
          'ol',
          { class: 'steps' },
          el('li', { text: 'Ouvrez WhatsApp sur votre téléphone.' }),
          el('li', { text: 'Allez dans Paramètres, puis Appareils connectés.' }),
          el('li', { text: 'Touchez Connecter un appareil et scannez ce code.' })
        )
      );
    } else if (s.status === 'connecting') {
      body.append(el('p', { class: 'hint', text: 'Connexion à WhatsApp en cours. Le QR code s\'affiche dans quelques secondes si aucune session n\'est enregistrée.' }));
    } else {
      body.append(el('p', { class: 'hint', text: 'WhatsApp est déconnecté. Une reconnexion automatique est en cours.' }));
    }
  }

  async function pollStatus() {
    try {
      renderWhatsApp(await api('/whatsapp/status'));
    } catch (_) {
      renderWhatsApp({ status: 'disconnected' });
    }
  }

  $('#logoutBtn').addEventListener('click', (event) => {
    if (!confirm('Réinitialiser la session WhatsApp ? Le compte sera déconnecté et un nouveau QR code sera généré.')) return;
    withBusy(event.currentTarget, async () => {
      try {
        await api('/whatsapp/logout', { method: 'POST' });
        toast('Session réinitialisée. Scannez le nouveau QR code.');
        lastWaSignature = '';
        pollStatus();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  });

  /* ------------------------------------------------------------------ */
  /* Paramètres de l'agent                                               */
  /* ------------------------------------------------------------------ */

  let settings = null;
  const settingsForm = $('#settingsForm');
  const companyForm = $('#companyForm');

  function renderSettings() {
    const f = settingsForm.elements;
    f.isActive.checked = settings.isActive;
    for (const key of ['model', 'maxTokens', 'temperature', 'agentName', 'language', 'tone', 'systemInstructions', 'welcomeMessage', 'fallbackMessage']) {
      f[key].value = settings[key] ?? '';
    }
    $('#tempOut').textContent = Number(settings.temperature).toFixed(2);

    const c = settings.companyInfo || {};
    for (const key of ['name', 'description', 'hours', 'address', 'contact', 'faq']) {
      companyForm.elements[key].value = c[key] || '';
    }

    $('#quickActive').checked = settings.isActive;
    $('#agentLine').textContent = `${settings.agentName} utilise ${settings.model}`;
  }

  async function loadSettings() {
    try {
      settings = await api('/settings');
      renderSettings();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  settingsForm.elements.temperature.addEventListener('input', (event) => {
    $('#tempOut').textContent = Number(event.target.value).toFixed(2);
  });

  settingsForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const f = settingsForm.elements;
    const body = {
      isActive: f.isActive.checked,
      model: f.model.value,
      maxTokens: Number(f.maxTokens.value),
      temperature: Number(f.temperature.value),
      agentName: f.agentName.value,
      language: f.language.value,
      tone: f.tone.value,
      systemInstructions: f.systemInstructions.value,
      welcomeMessage: f.welcomeMessage.value,
      fallbackMessage: f.fallbackMessage.value,
    };
    withBusy($('button[type="submit"]', settingsForm), async () => {
      try {
        settings = await api('/settings', { method: 'PUT', body });
        renderSettings();
        toast('Comportement enregistré.');
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  });

  companyForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const f = companyForm.elements;
    const companyInfo = {};
    for (const key of ['name', 'description', 'hours', 'address', 'contact', 'faq']) companyInfo[key] = f[key].value;
    withBusy($('button[type="submit"]', companyForm), async () => {
      try {
        settings = await api('/settings', { method: 'PUT', body: { companyInfo } });
        renderSettings();
        toast('Profil de l\'entreprise enregistré.');
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  });

  // Interrupteur rapide du tableau de bord
  $('#quickActive').addEventListener('change', async (event) => {
    const input = event.target;
    try {
      settings = await api('/settings', { method: 'PUT', body: { isActive: input.checked } });
      renderSettings();
      toast(settings.isActive ? 'Réponses automatiques activées.' : 'Réponses automatiques désactivées.');
    } catch (err) {
      input.checked = !input.checked;
      toast(err.message, 'error');
    }
  });

  /* ------------------------------------------------------------------ */
  /* Base de connaissances : produits et services                        */
  /* ------------------------------------------------------------------ */

  let items = [];
  let typeFilter = 'all';
  let editingId = null;

  const itemDialog = $('#itemDialog');
  const itemForm = $('#itemForm');

  async function loadItems() {
    try {
      items = await api('/knowledge');
      renderItems();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  function renderItems() {
    const list = $('#itemList');
    list.replaceChildren();

    const visible = items.filter((item) => typeFilter === 'all' || item.type === typeFilter);
    if (!visible.length) {
      list.append(
        el('div', {
          class: 'empty',
          text: items.length
            ? 'Aucune offre de ce type pour le moment.'
            : 'Aucun produit ou service. Ajoutez votre première offre pour que l\'agent puisse la proposer à vos clients.',
        })
      );
      return;
    }

    for (const item of visible) {
      const toggle = el('input', { type: 'checkbox', 'aria-label': `Activer ${item.name}` });
      toggle.checked = item.isActive;
      toggle.addEventListener('change', () => toggleItem(item, toggle));

      list.append(
        el(
          'article',
          { class: `item ${item.isActive ? '' : 'inactive'}` },
          el(
            'div',
            { class: 'item-top' },
            el(
              'div',
              { class: 'item-body' },
              el('span', { class: `tag ${item.type}`, text: item.type === 'service' ? 'Service' : 'Produit' }),
              el('h3', { text: item.name })
            ),
            el('label', { class: 'switch' }, toggle, el('span'))
          ),
          el(
            'div',
            { class: 'item-body' },
            item.price ? el('p', { class: 'item-price', text: item.price }) : null,
            item.description ? el('p', { class: 'item-desc', text: item.description }) : null,
            item.availability ? el('p', { class: 'item-meta', text: item.availability }) : null,
            item.highlights && item.highlights.length ? el('p', { class: 'item-meta', text: item.highlights.join(' ; ') }) : null
          ),
          el(
            'div',
            { class: 'item-actions' },
            el('button', { class: 'btn ghost small', type: 'button', text: 'Modifier', onclick: () => openItemDialog(item) }),
            el('button', { class: 'btn danger small', type: 'button', text: 'Supprimer', onclick: () => removeItem(item) })
          )
        )
      );
    }
  }

  async function toggleItem(item, input) {
    try {
      const updated = await api(`/knowledge/${item._id}`, { method: 'PUT', body: { isActive: input.checked } });
      items = items.map((i) => (i._id === updated._id ? updated : i));
      renderItems();
      toast(updated.isActive ? `« ${updated.name} » est actif.` : `« ${updated.name} » est désactivé.`);
    } catch (err) {
      input.checked = !input.checked;
      toast(err.message, 'error');
    }
  }

  async function removeItem(item) {
    if (!confirm(`Supprimer « ${item.name} » ? Cette action est définitive.`)) return;
    try {
      await api(`/knowledge/${item._id}`, { method: 'DELETE' });
      items = items.filter((i) => i._id !== item._id);
      renderItems();
      toast('Offre supprimée.');
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  function openItemDialog(item) {
    editingId = item ? item._id : null;
    $('#itemDialogTitle').textContent = item ? 'Modifier l\'offre' : 'Ajouter une offre';
    const f = itemForm.elements;
    f.type.value = item ? item.type : 'product';
    f.name.value = item ? item.name : '';
    f.price.value = item ? item.price : '';
    f.availability.value = item ? item.availability : '';
    f.description.value = item ? item.description : '';
    f.highlights.value = item ? (item.highlights || []).join('\n') : '';
    f.isActive.checked = item ? item.isActive : true;
    itemDialog.showModal();
    f.name.focus();
  }

  $('#addItemBtn').addEventListener('click', () => openItemDialog(null));
  $('#itemCancel').addEventListener('click', () => itemDialog.close());

  itemForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const f = itemForm.elements;
    const body = {
      type: f.type.value,
      name: f.name.value,
      price: f.price.value,
      availability: f.availability.value,
      description: f.description.value,
      highlights: f.highlights.value,
      isActive: f.isActive.checked,
    };
    withBusy($('#itemSave'), async () => {
      try {
        if (editingId) {
          const updated = await api(`/knowledge/${editingId}`, { method: 'PUT', body });
          items = items.map((i) => (i._id === updated._id ? updated : i));
          toast('Offre mise à jour.');
        } else {
          items.unshift(await api('/knowledge', { method: 'POST', body }));
          toast('Offre ajoutée.');
        }
        itemDialog.close();
        renderItems();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  });

  $('#typeFilter').addEventListener('click', (event) => {
    const button = event.target.closest('button[data-filter]');
    if (!button) return;
    typeFilter = button.dataset.filter;
    for (const b of $$('#typeFilter button')) b.classList.toggle('on', b === button);
    renderItems();
  });

  /* ------------------------------------------------------------------ */
  /* Tableau de bord : compteurs                                         */
  /* ------------------------------------------------------------------ */

  async function loadDashboardStats() {
    try {
      const [knowledge, conversations] = await Promise.all([api('/knowledge'), api('/conversations')]);
      $('#statItems').textContent = knowledge.filter((i) => i.isActive).length;
      $('#statConvs').textContent = conversations.length;
    } catch (_) {
      /* les compteurs sont facultatifs */
    }
  }

  /* ------------------------------------------------------------------ */
  /* Journal des conversations                                           */
  /* ------------------------------------------------------------------ */

  let activePhone = null;

  async function loadConversations() {
    try {
      const conversations = await api('/conversations');
      const list = $('#convoList');
      list.replaceChildren();

      if (!conversations.length) {
        list.append(el('p', { class: 'placeholder', text: 'Aucune conversation pour le moment. Les messages reçus sur WhatsApp apparaîtront ici.' }));
        return;
      }
      for (const c of conversations) {
        const preview = `${c.lastDirection === 'outgoing' ? 'Agent : ' : ''}${c.lastMessage}`;
        list.append(
          el(
            'button',
            { class: `convo-item ${c.phone === activePhone ? 'on' : ''}`, type: 'button', onclick: () => selectConversation(c) },
            el('strong', { text: c.contactName || fmtPhone(c.phone) }),
            el('span', { text: preview }),
            el('span', { text: fmtDate(c.lastAt) })
          )
        );
      }
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  function selectConversation(c) {
    activePhone = c.phone;
    $('#threadHead').textContent = c.contactName ? `${c.contactName} (${fmtPhone(c.phone)})` : fmtPhone(c.phone);
    for (const b of $$('.convo-item')) b.classList.remove('on');
    loadConversations();
    loadThread(c.phone, false);
  }

  async function loadThread(phone, keepScroll) {
    try {
      const data = await api(`/conversations/${encodeURIComponent(phone)}`);
      if (phone !== activePhone) return;
      const thread = $('#thread');
      const atBottom = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 40;
      thread.replaceChildren(
        ...data.messages.map((m) =>
          el('div', { class: `msg ${m.direction === 'incoming' ? 'in' : 'out'}` }, m.content, el('time', { text: fmtDate(m.createdAt) }))
        )
      );
      if (!keepScroll || atBottom) thread.scrollTop = thread.scrollHeight;
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  /* ------------------------------------------------------------------ */
  /* Simulateur de chat                                                  */
  /* ------------------------------------------------------------------ */

  let simHistory = [];
  let simBusy = false;

  function renderSim(pendingText) {
    const thread = $('#simThread');
    thread.replaceChildren();

    if (!simHistory.length && !pendingText) {
      thread.append(el('p', { class: 'placeholder', text: 'Écrivez un message pour voir comment l\'agent répondrait. Rien n\'est envoyé sur WhatsApp.' }));
      return;
    }
    for (const m of simHistory) {
      thread.append(el('div', { class: `msg ${m.role === 'user' ? 'in' : 'out'}`, text: m.content }));
    }
    if (pendingText) thread.append(el('div', { class: 'msg out pending', text: pendingText }));
    thread.scrollTop = thread.scrollHeight;
  }

  async function sendSimMessage() {
    const input = $('#simInput');
    const message = input.value.trim();
    if (!message || simBusy) return;

    simBusy = true;
    $('#simSend').disabled = true;
    input.value = '';
    const previous = simHistory.slice();
    simHistory.push({ role: 'user', content: message });
    renderSim('L\'agent écrit…');

    try {
      const { reply } = await api('/test-agent', { method: 'POST', body: { message, history: previous } });
      simHistory.push({ role: 'assistant', content: reply });
    } catch (err) {
      simHistory.pop(); // le message n'a pas été traité : on le retire de l'historique
      input.value = message;
      toast(err.message, 'error');
    } finally {
      simBusy = false;
      $('#simSend').disabled = false;
      renderSim();
      input.focus();
    }
  }

  $('#simForm').addEventListener('submit', (event) => {
    event.preventDefault();
    sendSimMessage();
  });
  $('#simInput').addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      sendSimMessage();
    }
  });
  $('#simReset').addEventListener('click', () => {
    simHistory = [];
    renderSim();
  });

  /* ------------------------------------------------------------------ */
  /* Démarrage                                                           */
  /* ------------------------------------------------------------------ */

  renderSim();
  renderWhatsApp({ status: 'connecting' });
  showView(location.hash.slice(1));
  loadSettings();
  loadItems();
  pollStatus();
  setInterval(pollStatus, 3000);
})();
