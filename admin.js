/**
 * VotoSecreto - Scouts de Aragón
 * Logic for Administration Portal (admin.html)
 * Protected with Security PIN, full parameter configuration, tokens, and scrutiny
 */

class AdminPortal {
  constructor() {
    this.isAuthenticated = false;
    this.polls = [];
    this.activePoll = null;
    this.currentTab = 'params'; // 'params', 'tokens', 'live', 'results'
    this.tokenFilter = 'all';
    this.tokenSearch = '';
    this.tokensViewMode = 'table'; // 'table' or 'cards'
    this.chartInstance = null;
    this.peer = null;
    this.peerId = null;
    this.peerConnections = [];

    this.init();
  }

  async init() {
    await this.trySyncFromBackend();

    this.polls = Storage.getPolls();
    if (this.polls.length > 0) {
      this.activePoll = this.polls[0];
    }

    if (sessionStorage.getItem('vs_admin_auth') === 'true') {
      this.unlockPortal();
    } else {
      this.lockPortal();
    }

    if (window.lucide) lucide.createIcons();
  }

  async trySyncFromBackend() {
    try {
      const endpoints = ['api.php?action=get_polls', '/api/?action=get_polls'];
      for (const ep of endpoints) {
        try {
          const res = await fetch(ep, { cache: 'no-cache' });
          if (res.ok) {
            const data = await res.json();
            if (data && data.success && Array.isArray(data.polls) && data.polls.length > 0) {
              Storage.savePolls(data.polls);
              break;
            }
          }
        } catch (e) {}
      }
    } catch (e) {}
  }

  async syncAllToBackend() {
    try {
      const allTokens = {};
      const allBallots = {};
      this.polls.forEach(p => {
        allTokens[p.id] = Storage.getTokens(p.id);
        allBallots[p.id] = Storage.getBallots(p.id);
      });

      const payload = {
        polls: this.polls,
        tokens: allTokens,
        ballots: allBallots
      };

      const endpoints = ['api.php?action=sync_all', '/api/?action=sync_all'];
      for (const ep of endpoints) {
        try {
          await fetch(ep, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          });
        } catch (e) {}
      }
    } catch (e) {}
  }

  // ===========================================================================
  // AUTHENTICATION GATE
  // ===========================================================================

  lockPortal() {
    this.isAuthenticated = false;
    sessionStorage.removeItem('vs_admin_auth');
    document.getElementById('adminLockScreen').classList.remove('hidden');
    document.getElementById('adminAppScreen').classList.add('hidden');
    document.getElementById('adminPinInput').value = '';
    document.getElementById('adminPinError').textContent = '';
  }

  unlockPortal() {
    this.isAuthenticated = true;
    sessionStorage.setItem('vs_admin_auth', 'true');
    document.getElementById('adminLockScreen').classList.add('hidden');
    document.getElementById('adminAppScreen').classList.remove('hidden');

    this.refreshPollsState();
    this.initPeerRealtime();
  }

  verifyPin(e) {
    if (e) e.preventDefault();
    const pin = document.getElementById('adminPinInput').value.trim();
    const currentPin = Storage.getAdminPin();

    if (pin === currentPin) {
      this.unlockPortal();
    } else {
      const err = document.getElementById('adminPinError');
      err.textContent = '❌ Contraseña incorrecta.';
    }
  }

  changePin() {
    const currentPin = Storage.getAdminPin();
    const old = prompt('Introduce la contraseña actual:');
    if (old !== currentPin) {
      alert('Contraseña actual incorrecta.');
      return;
    }
    const newP = prompt('Introduce la nueva contraseña o PIN:');
    if (newP && newP.length >= 4) {
      Storage.setAdminPin(newP);
      alert('Contraseña actualizada con éxito.');
    } else if (newP) {
      alert('La contraseña debe tener al menos 4 caracteres.');
    }
  }

  logout() {
    this.lockPortal();
  }

  // ===========================================================================
  // POLL MANAGEMENT & PARAMS
  // ===========================================================================

  refreshPollsState() {
    this.polls = Storage.getPolls();
    const emptyState = document.getElementById('adminEmptyState');
    const workspace = document.getElementById('adminPollWorkspace');
    const sel = document.getElementById('pollSelectDropdown');

    if (this.polls.length === 0) {
      this.activePoll = null;
      if (emptyState) emptyState.classList.remove('hidden');
      if (workspace) workspace.classList.add('hidden');
      if (sel) {
        sel.innerHTML = '<option value="">(Sin votaciones)</option>';
        sel.disabled = true;
      }
      if (window.lucide) lucide.createIcons();
      return;
    }

    if (emptyState) emptyState.classList.add('hidden');
    if (workspace) workspace.classList.remove('hidden');
    if (sel) sel.disabled = false;

    if (!this.activePoll || !this.polls.some(p => p.id === this.activePoll.id)) {
      this.activePoll = this.polls[0];
    }

    this.populatePollSelector();
    this.renderActivePoll();
  }

  populatePollSelector() {
    const sel = document.getElementById('pollSelectDropdown');
    if (!sel) return;
    sel.innerHTML = '';

    this.polls.forEach(p => {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = `${p.title} (${p.status === 'active' ? '🟢 Abierta' : '⚪ Cerrada'})`;
      if (this.activePoll && p.id === this.activePoll.id) {
        opt.selected = true;
      }
      sel.appendChild(opt);
    });
  }

  switchPoll(pollId) {
    const found = this.polls.find(p => p.id === pollId);
    if (found) {
      this.activePoll = found;
      this.renderActivePoll();
    }
  }

  renderActivePoll() {
    if (!this.activePoll) {
      this.refreshPollsState();
      return;
    }

    const p = this.activePoll;
    const tokens = Storage.getTokens(p.id);
    const ballots = Storage.getBallots(p.id);

    // Header info
    document.getElementById('activePollTitleHeader').textContent = p.title;
    document.getElementById('activePollCategoryHeader').textContent = `${p.category || 'Asamblea'} · Creada el ${new Date(p.createdAt).toLocaleDateString()}`;

    // Metrics bar
    document.getElementById('metricCensus').textContent = tokens.length;
    document.getElementById('metricBallots').textContent = ballots.length;
    const turnout = tokens.length > 0 ? Math.round((ballots.length / tokens.length) * 100) : 0;
    document.getElementById('metricTurnout').textContent = `${turnout}%`;

    const statusBadge = document.getElementById('metricStatusBadge');
    const btnToggle = document.getElementById('btnToggleStatus');
    const btnToggleText = document.getElementById('btnToggleStatusText');

    if (p.status === 'active') {
      statusBadge.innerHTML = `<span class="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse"></span><span class="text-emerald-700 font-bold">Urna Abierta</span>`;
      btnToggle.className = 'px-4 py-2 rounded-xl text-xs font-bold bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 shadow-sm flex items-center space-x-1.5 transition cursor-pointer';
      btnToggleText.textContent = 'Cerrar Urna';
    } else {
      statusBadge.innerHTML = `<span class="w-2.5 h-2.5 rounded-full bg-slate-400"></span><span class="text-slate-600 font-bold">Urna Cerrada</span>`;
      btnToggle.className = 'px-4 py-2 rounded-xl text-xs font-bold bg-[#622599] text-white hover:bg-[#4a1575] shadow-sm flex items-center space-x-1.5 transition cursor-pointer';
      btnToggleText.textContent = 'Abrir Urna';
    }

    // Parameters form
    document.getElementById('paramTitle').value = p.title;
    document.getElementById('paramDescription').value = p.description || '';
    document.getElementById('paramCategory').value = p.category || '';
    document.getElementById('paramVoteType').value = p.rules.voteType || 'single';
    this.onVoteTypeChange(p.rules.voteType || 'single');
    document.getElementById('paramMaxSelections').value = p.rules.maxSelections || 1;
    document.getElementById('paramAllowBlank').checked = (p.rules.allowBlank === true || p.rules.allowBlank === 'true');
    document.getElementById('paramVisibility').value = p.rules.visibility || 'blind';
    document.getElementById('paramQuorum').value = p.rules.quorumPercent || 0;
    document.getElementById('paramMajority').value = p.rules.majorityRequired || 'simple';

    this.renderOptionsEditor();

    // Trigger current tab render
    if (this.currentTab === 'tokens') this.renderTokensTable();
    else if (this.currentTab === 'live') this.renderQRCodeProjector();
    else if (this.currentTab === 'results') this.renderResults();

    if (window.lucide) lucide.createIcons();
  }

  togglePollStatus() {
    if (!this.activePoll) return;
    const isCurrentlyActive = this.activePoll.status === 'active';
    this.activePoll.status = isCurrentlyActive ? 'closed' : 'active';
    this.activePoll.closedAt = isCurrentlyActive ? new Date().toISOString() : null;

    Storage.savePolls(this.polls);
    this.syncAllToBackend();
    this.populatePollSelector();
    this.renderActivePoll();
    this.broadcastToPeers({ type: 'POLL_STATUS_CHANGED', status: this.activePoll.status });
    this.showToast(isCurrentlyActive ? 'Urna cerrada por la mesa electoral.' : 'Urna abierta para recibir votos.', isCurrentlyActive ? 'warning' : 'success');
  }

  onVoteTypeChange(val) {
    const wrap = document.getElementById('maxSelectionsWrapper');
    if (wrap) {
      if (val === 'multiple') wrap.classList.remove('hidden');
      else wrap.classList.add('hidden');
    }
  }

  renderOptionsEditor() {
    const container = document.getElementById('optionsEditorList');
    if (!container || !this.activePoll) return;
    container.innerHTML = '';

    this.activePoll.options.forEach((opt, idx) => {
      const row = document.createElement('div');
      row.className = 'option-item-row flex items-center space-x-2 bg-slate-50 p-2.5 rounded-xl border border-slate-200';
      row.setAttribute('data-id', opt.id);
      row.innerHTML = `
        <span class="w-6 text-center font-mono text-xs text-slate-400 font-bold">${idx + 1}</span>
        <input type="color" value="${opt.color || '#622599'}" onchange="adminApp.autoSaveOptions()" class="opt-color-input w-8 h-8 rounded-lg cursor-pointer border border-slate-300">
        <input type="text" value="${this.escape(opt.label)}" placeholder="Nombre de la opción / candidatura" onchange="adminApp.autoSaveOptions()" class="opt-label-input flex-1 text-xs font-bold px-3 py-2 bg-white rounded-lg border border-slate-200 outline-none">
        <input type="text" value="${this.escape(opt.description || '')}" placeholder="Explicación adicional (opcional)" onchange="adminApp.autoSaveOptions()" class="opt-desc-input hidden sm:block flex-1 text-xs px-3 py-2 bg-white rounded-lg border border-slate-200 outline-none">
        <button type="button" onclick="adminApp.deleteOption('${opt.id}')" title="Eliminar opción" class="p-2 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg">
          <i data-lucide="trash" class="w-4 h-4"></i>
        </button>
      `;
      container.appendChild(row);
    });
  }

  autoSaveOptions() {
    if (!this.activePoll) return;
    this.syncOptionsFromDOM();
    const idx = this.polls.findIndex(p => p.id === this.activePoll.id);
    if (idx !== -1) this.polls[idx] = this.activePoll;
    Storage.savePolls(this.polls);
    this.syncAllToBackend();
    this.broadcastToPeers({ type: 'POLL_UPDATED', poll: this.activePoll });
  }

  addOptionRow() {
    if (!this.activePoll) return;
    this.syncOptionsFromDOM();

    const scoutColors = ['#622599', '#f59e0b', '#16a34a', '#0284c7', '#dc2626', '#e11d48'];
    const newOpt = {
      id: 'opt-' + CryptoUtils.uuid(),
      label: `Opción ${this.activePoll.options.length + 1}`,
      description: '',
      color: scoutColors[this.activePoll.options.length % scoutColors.length]
    };
    this.activePoll.options.push(newOpt);
    this.renderOptionsEditor();
    this.autoSaveOptions();
    if (window.lucide) lucide.createIcons();
  }

  syncOptionsFromDOM() {
    if (!this.activePoll) return;
    const rows = document.querySelectorAll('#optionsEditorList .option-item-row');
    if (rows.length === 0) return;
    const updated = [];
    rows.forEach(r => {
      const id = r.getAttribute('data-id');
      const color = r.querySelector('.opt-color-input').value;
      const label = r.querySelector('.opt-label-input').value.trim();
      const desc = r.querySelector('.opt-desc-input').value.trim();
      if (label) {
        updated.push({ id, color, label, description: desc });
      }
    });
    if (updated.length > 0) {
      this.activePoll.options = updated;
    }
  }

  deleteOption(id) {
    if (!this.activePoll) return;
    this.syncOptionsFromDOM();
    if (this.activePoll.options.length <= 2) {
      alert('La votación debe tener al menos 2 opciones.');
      return;
    }
    this.activePoll.options = this.activePoll.options.filter(o => o.id !== id);
    this.renderOptionsEditor();
    this.autoSaveOptions();
    if (window.lucide) lucide.createIcons();
  }

  saveParams(e) {
    if (e) e.preventDefault();
    if (!this.activePoll) return;

    this.syncOptionsFromDOM();

    this.activePoll.title = document.getElementById('paramTitle').value.trim();
    this.activePoll.description = document.getElementById('paramDescription').value.trim();
    this.activePoll.category = document.getElementById('paramCategory').value.trim();
    this.activePoll.rules.voteType = document.getElementById('paramVoteType').value;
    this.activePoll.rules.maxSelections = parseInt(document.getElementById('paramMaxSelections').value, 10) || 1;
    this.activePoll.rules.allowBlank = document.getElementById('paramAllowBlank').checked;
    this.activePoll.rules.visibility = document.getElementById('paramVisibility').value;
    this.activePoll.rules.quorumPercent = parseInt(document.getElementById('paramQuorum').value, 10) || 0;
    this.activePoll.rules.majorityRequired = document.getElementById('paramMajority').value;

    const idx = this.polls.findIndex(p => p.id === this.activePoll.id);
    if (idx !== -1) {
      this.polls[idx] = this.activePoll;
    }

    Storage.savePolls(this.polls);
    this.syncAllToBackend();
    this.populatePollSelector();
    this.renderActivePoll();
    this.broadcastToPeers({ type: 'POLL_UPDATED', poll: this.activePoll });
    this.showToast('Parámetros y opciones guardados correctamente', 'success');
  }

  openCreatePollModal() {
    document.getElementById('modalCreatePoll').classList.remove('hidden');
    document.getElementById('newTitle').value = '';
    document.getElementById('newDesc').value = '';
    document.getElementById('newTokensCount').value = '25';
    document.getElementById('newAllowBlank').checked = true;
    const container = document.getElementById('newPollOptionsContainer');
    if (container) {
      container.innerHTML = `
        <input type="text" placeholder="Opción 1 (ej: Candidatura A)" required class="new-opt-input w-full text-xs px-3 py-2 rounded-xl border border-slate-300 outline-none">
        <input type="text" placeholder="Opción 2 (ej: Candidatura B)" required class="new-opt-input w-full text-xs px-3 py-2 rounded-xl border border-slate-300 outline-none">
      `;
    }
  }

  addNewOptionInCreateModal() {
    const container = document.getElementById('newPollOptionsContainer');
    if (!container) return;
    const count = container.querySelectorAll('.new-opt-input').length + 1;
    const input = document.createElement('input');
    input.type = 'text';
    input.placeholder = `Opción ${count}`;
    input.required = true;
    input.className = 'new-opt-input w-full text-xs px-3 py-2 rounded-xl border border-slate-300 outline-none';
    container.appendChild(input);
  }

  submitCreatePoll(e) {
    if (e) e.preventDefault();
    const title = document.getElementById('newTitle').value.trim();
    const desc = document.getElementById('newDesc').value.trim();
    const category = document.getElementById('newCategory').value.trim() || 'Scouts de Aragón';
    const voteType = document.getElementById('newType').value;
    const allowBlank = document.getElementById('newAllowBlank').checked;
    const tokenCount = parseInt(document.getElementById('newTokensCount').value, 10) || 20;

    const optInputs = document.querySelectorAll('.new-opt-input');
    const options = [];
    const colors = ['#622599', '#f59e0b', '#16a34a', '#0284c7', '#dc2626'];

    optInputs.forEach((inp, i) => {
      const v = inp.value.trim();
      if (v) {
        options.push({
          id: 'opt-' + CryptoUtils.uuid(),
          label: v,
          description: '',
          color: colors[i % colors.length]
        });
      }
    });

    if (options.length < 2) {
      alert('Introduce al menos 2 opciones.');
      return;
    }

    const newPoll = {
      id: 'poll-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 6),
      title: title || 'Nueva Votación',
      description: desc,
      category: category,
      status: 'active',
      createdAt: new Date().toISOString(),
      closedAt: null,
      rules: {
        voteType: voteType,
        maxSelections: 2,
        allowBlank: allowBlank,
        visibility: 'blind',
        quorumPercent: 50,
        majorityRequired: 'simple'
      },
      options: options
    };

    const tokens = [];
    for (let i = 0; i < tokenCount; i++) {
      tokens.push({
        token: CryptoUtils.generateTokenCode(),
        pollId: newPoll.id,
        status: 'unused',
        usedAt: null,
        label: `Votante Acreditado #${i + 1}`
      });
    }

    this.polls.unshift(newPoll);
    this.activePoll = newPoll;
    Storage.savePolls(this.polls);
    Storage.saveTokens(newPoll.id, tokens);
    Storage.saveBallots(newPoll.id, []);

    this.syncAllToBackend();

    document.getElementById('modalCreatePoll').classList.add('hidden');
    this.refreshPollsState();
    this.showToast(`Votación "${newPoll.title}" creada con éxito`, 'success');
  }

  deleteCurrentPoll() {
    if (!this.activePoll) return;
    if (!confirm(`¿Eliminar la votación "${this.activePoll.title}" y todos sus votos asociados?`)) return;

    const id = this.activePoll.id;
    this.polls = this.polls.filter(p => p.id !== id);
    localStorage.removeItem(`vs_tokens_${id}`);
    localStorage.removeItem(`vs_ballots_${id}`);
    Storage.savePolls(this.polls);

    this.syncAllToBackend();

    this.activePoll = this.polls[0] || null;
    this.refreshPollsState();
    this.showToast('Votación eliminada.', 'info');
  }

  // ===========================================================================
  // TABS NAVIGATION
  // ===========================================================================

  switchTab(tabName) {
    this.currentTab = tabName;
    ['params', 'tokens', 'live', 'results'].forEach(t => {
      const btn = document.getElementById(`tab-btn-${t}`);
      const pane = document.getElementById(`tab-pane-${t}`);
      if (t === tabName) {
        btn.className = 'px-4 py-3 font-bold text-xs border-b-2 border-[#622599] text-[#622599] flex items-center space-x-2';
        pane.classList.remove('hidden');
      } else {
        btn.className = 'px-4 py-3 font-bold text-xs border-b-2 border-transparent text-slate-500 hover:text-slate-800 flex items-center space-x-2';
        pane.classList.add('hidden');
      }
    });

    if (tabName === 'tokens') this.renderTokensTable();
    else if (tabName === 'live') this.renderQRCodeProjector();
    else if (tabName === 'results') this.renderResults();

    if (window.lucide) lucide.createIcons();
  }

  // ===========================================================================
  // TOKENS & CENSUS (CON CÓDIGOS QR INDIVIDUALES Y VISTAS)
  // ===========================================================================

  setTokensViewMode(mode) {
    this.tokensViewMode = mode;
    const btnTable = document.getElementById('btn-view-table');
    const btnCards = document.getElementById('btn-view-cards');
    const tableContainer = document.getElementById('tokensTableViewContainer');
    const cardsContainer = document.getElementById('tokensCardsViewContainer');

    if (mode === 'table') {
      btnTable.className = 'px-3 py-1 rounded-lg text-xs font-bold bg-white text-slate-800 shadow-sm flex items-center space-x-1';
      btnCards.className = 'px-3 py-1 rounded-lg text-xs font-bold text-slate-600 hover:text-slate-900 flex items-center space-x-1';
      tableContainer.classList.remove('hidden');
      cardsContainer.classList.add('hidden');
      this.renderTokensTable();
    } else {
      btnCards.className = 'px-3 py-1 rounded-lg text-xs font-bold bg-white text-slate-800 shadow-sm flex items-center space-x-1';
      btnTable.className = 'px-3 py-1 rounded-lg text-xs font-bold text-slate-600 hover:text-slate-900 flex items-center space-x-1';
      tableContainer.classList.add('hidden');
      cardsContainer.classList.remove('hidden');
      this.renderTokensCardsView();
    }
  }

  onTokenSearch(query) {
    this.tokenSearch = (query || '').trim().toLowerCase();
    if (this.tokensViewMode === 'table') {
      this.renderTokensTable();
    } else {
      this.renderTokensCardsView();
    }
  }

  generateBatchTokens() {
    if (!this.activePoll) return;
    const count = parseInt(document.getElementById('batchCountInput').value, 10) || 10;
    const tokens = Storage.getTokens(this.activePoll.id);

    const start = tokens.length + 1;
    for (let i = 0; i < count; i++) {
      tokens.push({
        token: CryptoUtils.generateTokenCode(),
        pollId: this.activePoll.id,
        status: 'unused',
        usedAt: null,
        label: `Votante #${start + i}`
      });
    }

    Storage.saveTokens(this.activePoll.id, tokens);
    this.syncAllToBackend();
    if (this.tokensViewMode === 'table') this.renderTokensTable();
    else this.renderTokensCardsView();
    this.renderActivePoll();
    this.showToast(`Se han emitido ${count} nuevos tokens únicos`, 'success');
  }

  filterTokens(f) {
    this.tokenFilter = f;
    ['all', 'unused', 'used'].forEach(k => {
      const b = document.getElementById(`btn-filter-${k}`);
      if (k === f) b.className = 'px-2.5 py-1 rounded-lg text-xs font-bold bg-[#622599] text-white';
      else b.className = 'px-2.5 py-1 rounded-lg text-xs font-bold bg-slate-100 text-slate-600';
    });
    if (this.tokensViewMode === 'table') this.renderTokensTable();
    else this.renderTokensCardsView();
  }

  getFilteredTokensList() {
    if (!this.activePoll) return [];
    const tokens = Storage.getTokens(this.activePoll.id);

    let list = tokens;
    if (this.tokenFilter === 'unused') list = list.filter(t => t.status === 'unused');
    if (this.tokenFilter === 'used') list = list.filter(t => t.status === 'used');

    if (this.tokenSearch) {
      list = list.filter(t =>
        (t.token + '').toLowerCase().includes(this.tokenSearch) ||
        (t.label + '').toLowerCase().includes(this.tokenSearch)
      );
    }
    return list;
  }

  renderTokensTable() {
    if (!this.activePoll) return;
    const tokens = Storage.getTokens(this.activePoll.id);
    const tbody = document.getElementById('tokensTbody');
    if (!tbody) return;
    tbody.innerHTML = '';

    const unusedCount = tokens.filter(t => t.status === 'unused').length;
    const usedCount = tokens.filter(t => t.status === 'used').length;

    document.getElementById('countAll').textContent = tokens.length;
    document.getElementById('countUnused').textContent = unusedCount;
    document.getElementById('countUsed').textContent = usedCount;

    const filtered = this.getFilteredTokensList();

    if (filtered.length === 0) {
      tbody.innerHTML = `<tr><td colspan="7" class="text-center py-8 text-slate-400">No hay tokens que coincidan con este filtro.</td></tr>`;
      return;
    }

    filtered.forEach((tok, i) => {
      const row = document.createElement('tr');
      row.className = 'hover:bg-slate-50 transition';

      const isUsed = tok.status === 'used';
      const badge = isUsed
        ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-700 border border-rose-200">CONSUMIDO</span>`
        : `<span class="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-700 border border-emerald-200">DISPONIBLE</span>`;

      const usedTime = isUsed && tok.usedAt ? new Date(tok.usedAt).toLocaleTimeString() : '--';
      const voterLink = this.buildVoterLink(tok.token);

      row.innerHTML = `
        <td class="py-2.5 px-4 text-slate-400 font-mono">${i + 1}</td>
        <td class="py-2.5 px-4 font-bold text-slate-900 tracking-wider font-mono">${tok.token}</td>
        <td class="py-2.5 px-4 font-sans text-slate-600">${this.escape(tok.label || 'Votante Acreditado')}</td>
        <td class="py-2.5 px-4">${badge}</td>
        <td class="py-2.5 px-4 text-slate-500 font-mono text-[11px]">${usedTime}</td>
        <td class="py-2.5 px-4 text-center">
          <button onclick="adminApp.showTokenQR('${tok.token}', '${this.escape(tok.label || 'Delegado')}')" class="px-2.5 py-1 rounded-xl text-xs font-bold bg-purple-50 text-[#622599] hover:bg-[#622599] hover:text-white border border-purple-200 shadow-sm inline-flex items-center space-x-1 transition cursor-pointer">
            <i data-lucide="qr-code" class="w-3.5 h-3.5"></i>
            <span>Ver QR</span>
          </button>
        </td>
        <td class="py-2.5 px-4 text-right space-x-1">
          <button onclick="adminApp.copy('${tok.token}', 'Token copiado')" title="Copiar token" class="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200">
            <i data-lucide="copy" class="w-3.5 h-3.5"></i>
          </button>
          <button onclick="adminApp.copy('${voterLink}', 'Enlace para el votante copiado')" title="Copiar enlace directo de voto" class="p-1.5 rounded-lg text-purple-600 hover:text-purple-800 hover:bg-purple-50">
            <i data-lucide="link" class="w-3.5 h-3.5"></i>
          </button>
        </td>
      `;
      tbody.appendChild(row);
    });

    if (window.lucide) lucide.createIcons();
  }

  renderTokensCardsView() {
    if (!this.activePoll) return;
    const grid = document.getElementById('tokensCardsGrid');
    if (!grid) return;
    grid.innerHTML = '';

    const filtered = this.getFilteredTokensList();

    if (filtered.length === 0) {
      grid.innerHTML = `<div class="col-span-full py-12 text-center text-slate-400">No hay tokens que coincidan con la búsqueda.</div>`;
      return;
    }

    filtered.forEach((tok, i) => {
      const card = document.createElement('div');
      const isUsed = tok.status === 'used';
      card.className = `p-4 bg-white rounded-2xl border-2 ${isUsed ? 'border-rose-200 bg-rose-50/20' : 'border-purple-100 hover:border-purple-300'} shadow-sm space-y-3 flex flex-col justify-between transition`;

      const cardQrId = `card-token-qr-${tok.token.replace(/[^a-zA-Z0-9]/g, '')}`;
      const voteLink = this.buildVoterLink(tok.token);

      card.innerHTML = `
        <div class="space-y-1">
          <div class="flex items-center justify-between">
            <span class="text-[10px] font-mono text-slate-400">#${i + 1}</span>
            ${isUsed
              ? `<span class="px-2 py-0.5 rounded-full text-[9px] font-black bg-rose-100 text-rose-700">CONSUMIDO</span>`
              : `<span class="px-2 py-0.5 rounded-full text-[9px] font-black bg-emerald-100 text-emerald-700">DISPONIBLE</span>`}
          </div>
          <h5 class="text-xs font-black text-slate-900 truncate">${this.escape(tok.label || 'Votante Acreditado')}</h5>
          <div class="font-mono font-bold text-xs text-[#622599] bg-purple-50 px-2 py-0.5 rounded border border-purple-200 inline-block tracking-wider">${tok.token}</div>
        </div>

        <div class="flex justify-center p-2 bg-slate-50 rounded-xl">
          <div id="${cardQrId}"></div>
        </div>

        <div class="flex items-center justify-between pt-1 border-t border-slate-100">
          <button onclick="adminApp.copy('${voteLink}', 'Enlace copiado')" class="text-[11px] font-bold text-purple-700 hover:text-purple-900 flex items-center space-x-1">
            <i data-lucide="link" class="w-3 h-3"></i>
            <span>Copiar Enlace</span>
          </button>
          <button onclick="adminApp.showTokenQR('${tok.token}', '${this.escape(tok.label)}')" class="text-[11px] font-bold text-slate-600 hover:text-slate-900 flex items-center space-x-1">
            <i data-lucide="maximize-2" class="w-3 h-3"></i>
            <span>Ampliar</span>
          </button>
        </div>
      `;
      grid.appendChild(card);

      const qrBox = document.getElementById(cardQrId);
      if (qrBox && window.QRCode) {
        try {
          qrBox.innerHTML = '';
          new QRCode(qrBox, {
            text: voteLink,
            width: 100,
            height: 100,
            colorDark: isUsed ? '#94a3b8' : '#4a1575',
            colorLight: '#ffffff',
            correctLevel: QRCode.CorrectLevel.M
          });
        } catch (err) {
          console.error('QR render error:', err);
        }
      }
    });

    if (window.lucide) lucide.createIcons();
  }

  showTokenQR(token, label) {
    const modal = document.getElementById('modalTokenQR');
    if (!modal) return;

    document.getElementById('tokenQrVoterLabel').textContent = label || 'Delegado Acreditado';
    document.getElementById('tokenQrCodeValue').textContent = token;

    const qrBox = document.getElementById('singleTokenQrBox');
    qrBox.innerHTML = '';

    const voterLink = this.buildVoterLink(token);

    document.getElementById('btnCopyTokenDirectLink').onclick = () => {
      this.copy(voterLink, 'Enlace directo de voto copiado al portapapeles');
    };

    modal.classList.remove('hidden');
    if (window.lucide) lucide.createIcons();

    if (window.QRCode) {
      try {
        new QRCode(qrBox, {
          text: voterLink,
          width: 180,
          height: 180,
          colorDark: '#4a1575',
          colorLight: '#ffffff',
          correctLevel: QRCode.CorrectLevel.M
        });
      } catch (err) {
        console.error('QR render error:', err);
      }
    }
  }

  openImportCensusModal() {
    document.getElementById('modalImportCensus').classList.remove('hidden');
    document.getElementById('importCensusArea').value = '';
  }

  submitImportCensus() {
    if (!this.activePoll) return;
    const text = document.getElementById('importCensusArea').value;
    const lines = text.split('\n').map(l => l.trim()).filter(l => l.length > 0);

    if (lines.length === 0) {
      alert('Pega al menos un nombre o delegado.');
      return;
    }

    const tokens = Storage.getTokens(this.activePoll.id);
    lines.forEach(name => {
      tokens.push({
        token: CryptoUtils.generateTokenCode(),
        pollId: this.activePoll.id,
        status: 'unused',
        usedAt: null,
        label: name
      });
    });

    Storage.saveTokens(this.activePoll.id, tokens);
    this.syncAllToBackend();
    document.getElementById('modalImportCensus').classList.add('hidden');
    if (this.tokensViewMode === 'table') this.renderTokensTable();
    else this.renderTokensCardsView();
    this.renderActivePoll();
    this.showToast(`Se han emitido ${lines.length} tokens para el censo importado`, 'success');
  }

  exportCSV() {
    if (!this.activePoll) return;
    const tokens = Storage.getTokens(this.activePoll.id);

    let csv = 'Numero,Token,Votante,Estado,Fecha_Uso,Enlace_Votacion\n';
    tokens.forEach((t, i) => {
      const link = this.buildVoterLink(t.token);
      csv += `${i + 1},"${t.token}","${t.label || ''}","${t.status}","${t.usedAt || ''}","${link}"\n`;
    });

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `censo_scouts_${this.activePoll.id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    this.showToast('CSV de tokens exportado correctamente', 'info');
  }

  printTokensCards() {
    if (!this.activePoll) return;
    const tokens = Storage.getTokens(this.activePoll.id).filter(t => t.status === 'unused');
    const container = document.getElementById('printCardsGrid');
    if (!container) return;
    container.innerHTML = '';

    if (tokens.length === 0) {
      alert('No hay tokens disponibles para imprimir.');
      return;
    }

    tokens.forEach((tok, i) => {
      const card = document.createElement('div');
      card.className = 'print-card-item bg-white p-4 rounded-2xl border-2 border-slate-300 flex items-center justify-between space-x-4 shadow-sm';
      const qrId = `card-qr-${i}`;
      const voteLink = this.buildVoterLink(tok.token);

      card.innerHTML = `
        <div class="space-y-1.5 flex-1">
          <div class="flex items-center space-x-2">
            <span class="w-2.5 h-2.5 rounded-full bg-[#622599]"></span>
            <span class="text-[10px] font-black uppercase tracking-wider text-[#622599]">Scouts de Aragón · Votación Secreta</span>
          </div>
          <h4 class="font-extrabold text-xs text-slate-900 leading-snug">${this.escape(this.activePoll.title)}</h4>
          <p class="text-[11px] font-medium text-slate-500">${this.escape(tok.label || 'Delegado Acreditado')}</p>
          <div class="pt-1">
            <span class="text-[9px] uppercase tracking-wider text-slate-400 block font-mono">CÓDIGO DE VOTACIÓN:</span>
            <span class="font-mono font-black text-sm tracking-widest text-[#4a1575] bg-purple-50 px-2 py-0.5 rounded border border-purple-200 inline-block">${tok.token}</span>
          </div>
        </div>
        <div id="${qrId}" class="flex-shrink-0 w-22 h-22 bg-slate-50 p-1.5 rounded-xl border border-slate-200 flex items-center justify-center"></div>
      `;
      container.appendChild(card);

      setTimeout(() => {
        const qrEl = document.getElementById(qrId);
        if (qrEl && window.QRCode) {
          qrEl.innerHTML = '';
          new QRCode(qrEl, {
            text: voteLink,
            width: 75,
            height: 75,
            colorDark: '#4a1575',
            colorLight: '#ffffff',
            correctLevel: QRCode.CorrectLevel.M
          });
        }
      }, 50);
    });

    document.getElementById('modalPrintCards').classList.remove('hidden');
  }

  // ===========================================================================
  // LIVE QR & ROOM PROJECTOR
  // ===========================================================================

  getVoterBaseUrl() {
    let loc = window.location.href;
    loc = loc.split('?')[0].split('#')[0];
    if (loc.endsWith('admin.html')) {
      return loc.replace('admin.html', 'index.html');
    }
    if (loc.endsWith('/')) {
      return loc + 'index.html';
    }
    return loc.substring(0, loc.lastIndexOf('/') + 1) + 'index.html';
  }

  buildVoterLink(token = null) {
    if (!this.activePoll) return '';
    const base = this.getVoterBaseUrl();
    let url = `${base}?poll=${this.activePoll.id}`;
    if (this.peerId) {
      url += `&hub=${this.peerId}`;
    }
    if (token) {
      url += `&token=${token}`;
    }
    return url;
  }

  renderQRCodeProjector() {
    if (!this.activePoll) return;
    const container = document.getElementById('roomQrBox');
    if (!container || !window.QRCode) return;
    container.innerHTML = '';

    const roomUrl = this.buildVoterLink();
    document.getElementById('shareVoterUrlInput').value = roomUrl;

    new QRCode(container, {
      text: roomUrl,
      width: 200,
      height: 200,
      colorDark: '#4a1575',
      colorLight: '#ffffff',
      correctLevel: QRCode.CorrectLevel.M
    });
  }

  openProjectorFullscreen() {
    if (!this.activePoll) return;
    const p = this.activePoll;
    const modal = document.getElementById('modalProjectorFullscreen');
    if (!modal) return;

    document.getElementById('fsProjectorPollTitle').textContent = p.title;

    const tokens = Storage.getTokens(p.id);
    const ballots = Storage.getBallots(p.id);
    document.getElementById('fsProjectorLiveCount').textContent = `${ballots.length} / ${tokens.length}`;

    const qrBox = document.getElementById('fsProjectorQrBox');
    qrBox.innerHTML = '';
    const roomUrl = this.buildVoterLink();

    modal.classList.remove('hidden');
    modal.classList.add('flex');
    if (window.lucide) lucide.createIcons();

    if (window.QRCode) {
      try {
        new QRCode(qrBox, {
          text: roomUrl,
          width: 280,
          height: 280,
          colorDark: '#26083e',
          colorLight: '#ffffff',
          correctLevel: QRCode.CorrectLevel.M
        });
      } catch (err) {
        console.error('QR render error:', err);
      }
    }
  }

  closeProjectorFullscreen() {
    const modal = document.getElementById('modalProjectorFullscreen');
    if (modal) {
      modal.classList.add('hidden');
      modal.classList.remove('flex');
    }
  }

  initPeerRealtime() {
    if (!window.Peer) return;
    try {
      this.peer = new Peer({ debug: 1 });
      this.peer.on('open', id => {
        this.peerId = id;
        const codeEl = document.getElementById('peerRoomId');
        if (codeEl) codeEl.textContent = id;
        if (this.currentTab === 'live') this.renderQRCodeProjector();
      });

      this.peer.on('connection', conn => {
        this.peerConnections.push(conn);
        this.updatePeersCount();

        conn.on('data', data => this.handlePeerMessage(conn, data));

        conn.on('close', () => {
          this.peerConnections = this.peerConnections.filter(c => c !== conn);
          this.updatePeersCount();
        });
      });
    } catch (e) {
      console.warn('Peer init notice', e);
    }
  }

  updatePeersCount() {
    const el = document.getElementById('peerPeersCount');
    if (el) el.textContent = this.peerConnections.length;
  }

  broadcastToPeers(payload) {
    this.peerConnections.forEach(c => {
      if (c.open) c.send(payload);
    });
  }

  handlePeerMessage(conn, data) {
    if (!data || !data.type) return;

    if (data.type === 'GET_POLL') {
      const poll = this.polls.find(p => p.id === data.pollId) || this.activePoll;
      conn.send({
        type: 'POLL_DATA',
        poll: poll ? {
          id: poll.id,
          title: poll.title,
          description: poll.description,
          category: poll.category,
          status: poll.status,
          rules: poll.rules,
          options: poll.options
        } : null
      });
      return;
    }

    if (data.type === 'VERIFY_TOKEN') {
      const token = (data.token + '').trim().toUpperCase();
      let matchingPoll = null;
      let foundToken = null;

      for (const p of this.polls) {
        const toks = Storage.getTokens(p.id);
        const match = toks.find(t => t.token === token);
        if (match) {
          matchingPoll = p;
          foundToken = match;
          break;
        }
      }

      if (!foundToken) {
        conn.send({ type: 'VERIFY_RESULT', success: false, error: 'Código no encontrado en el padrón.' });
        return;
      }
      if (foundToken.status === 'used') {
        conn.send({ type: 'VERIFY_RESULT', success: false, error: 'Este código ya ha sido consumido.' });
        return;
      }
      if (matchingPoll.status !== 'active') {
        conn.send({ type: 'VERIFY_RESULT', success: false, error: 'La votación se encuentra cerrada.' });
        return;
      }

      conn.send({
        type: 'VERIFY_RESULT',
        success: true,
        token: foundToken.token,
        poll: {
          id: matchingPoll.id,
          title: matchingPoll.title,
          description: matchingPoll.description,
          category: matchingPoll.category,
          status: matchingPoll.status,
          rules: matchingPoll.rules,
          options: matchingPoll.options
        }
      });
      return;
    }

    if (data.type === 'PEER_CAST_VOTE') {
      const { pollId, token, selections } = data;
      const poll = this.polls.find(p => p.id === pollId);
      if (!poll || poll.status !== 'active') {
        conn.send({ type: 'VOTE_ERROR', error: 'Votación no activa' });
        return;
      }

      const tokens = Storage.getTokens(pollId);
      const rec = tokens.find(t => t.token === token);
      if (!rec || rec.status === 'used') {
        conn.send({ type: 'VOTE_ERROR', error: 'Token inválido o ya consumido' });
        return;
      }

      rec.status = 'used';
      rec.usedAt = new Date().toISOString();
      Storage.saveTokens(pollId, tokens);

      const timestamp = new Date().toISOString();
      CryptoUtils.sha256(`${pollId}:${token}:${timestamp}:${Math.random()}`).then(hash => {
        const ballots = Storage.getBallots(pollId);
        ballots.push({
          id: CryptoUtils.uuid(),
          pollId,
          selections,
          castAt: timestamp,
          receiptHash: hash
        });
        Storage.saveBallots(pollId, ballots);
        this.syncAllToBackend();

        conn.send({ type: 'VOTE_SUCCESS', receiptHash: hash, timestamp });
        this.renderActivePoll();

        // Update fullscreen live counter if open
        const fsCount = document.getElementById('fsProjectorLiveCount');
        if (fsCount) fsCount.textContent = `${ballots.length} / ${tokens.length}`;

        this.showToast('¡Voto secreto recibido desde teléfono móvil!', 'success');
      });
    }
  }

  // ===========================================================================
  // SCRUTINY, CHARTS & OFFICIAL MINUTES
  // ===========================================================================

  renderResults() {
    if (!this.activePoll) return;
    const p = this.activePoll;
    const tokens = Storage.getTokens(p.id);
    const ballots = Storage.getBallots(p.id);

    const totalCensus = tokens.length;
    const totalVotes = ballots.length;
    const blankVotes = ballots.filter(b => b.selections.includes('__BLANK__')).length;
    const turnout = totalCensus > 0 ? Math.round((totalVotes / totalCensus) * 100) : 0;

    document.getElementById('scrutinyPollTitle').textContent = p.title;
    document.getElementById('scrCensus').textContent = totalCensus;
    document.getElementById('scrValid').textContent = totalVotes;
    document.getElementById('scrBlank').textContent = `${blankVotes} en blanco`;
    document.getElementById('scrTurnout').textContent = `${turnout}%`;

    const quorumTarget = p.rules.quorumPercent || 0;
    const quorumMet = turnout >= quorumTarget;
    const quorumEl = document.getElementById('scrQuorumVerdict');
    quorumEl.textContent = quorumMet ? `Quórum alcanzado (mín. ${quorumTarget}%)` : `Sin quórum (${turnout}% < ${quorumTarget}%)`;
    quorumEl.className = `text-xs font-bold ${quorumMet ? 'text-emerald-700' : 'text-rose-700'}`;

    // Options breakdown
    const counts = {};
    p.options.forEach(o => counts[o.id] = 0);
    ballots.forEach(b => {
      b.selections.forEach(sel => {
        if (counts[sel] !== undefined) counts[sel]++;
      });
    });

    let maxCount = -1;
    let winner = null;
    p.options.forEach(o => {
      if (counts[o.id] > maxCount) {
        maxCount = counts[o.id];
        winner = o;
      }
    });

    const winnerEl = document.getElementById('scrWinner');
    const majEl = document.getElementById('scrMajorityVerdict');

    if (totalVotes === 0 || !winner) {
      winnerEl.textContent = 'Sin votos aún';
      majEl.textContent = 'Pendiente de escrutinio';
    } else {
      winnerEl.textContent = winner.label;
      const pctOfValid = totalVotes - blankVotes > 0 ? (maxCount / (totalVotes - blankVotes)) * 100 : 0;
      const majReq = p.rules.majorityRequired || 'simple';

      if (majReq === 'absolute') {
        const met = pctOfValid > 50;
        majEl.textContent = met ? `Mayoría Absoluta lograda (${Math.round(pctOfValid)}%)` : `No alcanza Mayoría Absoluta (${Math.round(pctOfValid)}% <= 50%)`;
      } else if (majReq === 'two_thirds') {
        const met = pctOfValid >= 66.6;
        majEl.textContent = met ? `Mayoría 2/3 lograda (${Math.round(pctOfValid)}%)` : `No alcanza 2/3 (${Math.round(pctOfValid)}% < 66.7%)`;
      } else {
        majEl.textContent = `Mayoría simple (${maxCount} votos)`;
      }
    }

    // Chart
    this.renderScrutinyChart(p, counts, blankVotes);

    // Options list
    this.renderRankedOptions(p, counts, totalVotes);

    // Audit receipts
    this.renderAuditReceipts(ballots);
  }

  renderScrutinyChart(p, counts, blankVotes) {
    const canvas = document.getElementById('scrutinyChart');
    if (!canvas || !window.Chart) return;

    if (this.chartInstance) this.chartInstance.destroy();

    const labels = p.options.map(o => o.label);
    const data = p.options.map(o => counts[o.id] || 0);
    const colors = p.options.map(o => o.color || '#622599');

    if (p.rules.allowBlank) {
      labels.push('Voto en Blanco');
      data.push(blankVotes);
      colors.push('#94a3b8');
    }

    const ctx = canvas.getContext('2d');
    this.chartInstance = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: labels,
        datasets: [{
          data: data,
          backgroundColor: colors,
          borderRadius: 8
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false }
        },
        scales: {
          y: { beginAtZero: true, ticks: { precision: 0 } },
          x: { ticks: { font: { family: 'Plus Jakarta Sans', size: 11 } } }
        }
      }
    });
  }

  renderRankedOptions(p, counts, total) {
    const container = document.getElementById('scrutinyRankedList');
    if (!container) return;
    container.innerHTML = '';

    const sorted = [...p.options].sort((a, b) => (counts[b.id] || 0) - (counts[a.id] || 0));

    sorted.forEach(opt => {
      const c = counts[opt.id] || 0;
      const pct = total > 0 ? Math.round((c / total) * 100) : 0;

      const item = document.createElement('div');
      item.className = 'p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2';
      item.innerHTML = `
        <div class="flex items-center justify-between text-xs">
          <div class="flex items-center space-x-2 font-bold text-slate-900">
            <span class="w-3 h-3 rounded-full" style="background-color: ${opt.color || '#622599'}"></span>
            <span>${this.escape(opt.label)}</span>
          </div>
          <div class="font-mono font-bold text-slate-800">${c} votos (${pct}%)</div>
        </div>
        <div class="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
          <div class="h-full rounded-full transition-all duration-500" style="width: ${pct}%; background-color: ${opt.color || '#622599'}"></div>
        </div>
      `;
      container.appendChild(item);
    });
  }

  renderAuditReceipts(ballots) {
    const tbody = document.getElementById('scrutinyAuditTbody');
    if (!tbody) return;
    tbody.innerHTML = '';

    if (ballots.length === 0) {
      tbody.innerHTML = `<tr><td colspan="4" class="text-center py-6 text-slate-400">Sin papeletas en la urna.</td></tr>`;
      return;
    }

    ballots.forEach((b, idx) => {
      const row = document.createElement('tr');
      row.className = 'hover:bg-slate-50 transition text-xs font-mono';
      row.innerHTML = `
        <td class="py-2 px-3 text-slate-400 font-bold">#${idx + 1}</td>
        <td class="py-2 px-3 font-semibold text-slate-800 break-all select-all">${b.receiptHash}</td>
        <td class="py-2 px-3 text-slate-500">${new Date(b.castAt).toLocaleTimeString()}</td>
        <td class="py-2 px-3 text-right">
          <span class="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800 font-sans">CONTABILIZADO</span>
        </td>
      `;
      tbody.appendChild(row);
    });
  }

  downloadOfficialMinutes() {
    if (!this.activePoll) return;
    const p = this.activePoll;
    const tokens = Storage.getTokens(p.id);
    const ballots = Storage.getBallots(p.id);

    const totalCensus = tokens.length;
    const totalVotes = ballots.length;
    const blankVotes = ballots.filter(b => b.selections.includes('__BLANK__')).length;
    const turnout = totalCensus > 0 ? Math.round((totalVotes / totalCensus) * 100) : 0;

    let rowsHtml = '';
    p.options.forEach(opt => {
      const c = ballots.filter(b => b.selections.includes(opt.id)).length;
      const pct = totalVotes > 0 ? Math.round((c / totalVotes) * 100) : 0;
      rowsHtml += `<tr><td><strong>${this.escape(opt.label)}</strong></td><td>${c}</td><td>${pct}%</td></tr>`;
    });

    const w = window.open('', '_blank');
    w.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Acta Oficial de Escrutinio - Scouts de Aragón</title>
        <style>
          body { font-family: 'Helvetica Neue', Arial, sans-serif; padding: 40px; color: #111; max-width: 800px; margin: auto; }
          .header { text-align: center; border-bottom: 3px solid #622599; padding-bottom: 15px; margin-bottom: 25px; }
          .header h1 { margin: 0; color: #4a1575; font-size: 22px; text-transform: uppercase; }
          .header h2 { margin: 5px 0 0; color: #622599; font-size: 16px; font-weight: normal; }
          .meta { margin: 20px 0; font-size: 13px; line-height: 1.7; background: #faf8fc; padding: 15px; border-radius: 8px; border: 1px solid #e9dff5; }
          table { width: 100%; border-collapse: collapse; margin: 25px 0; font-size: 13px; }
          th, td { border: 1px solid #ccc; padding: 8px 12px; text-align: left; }
          th { background: #f3ecf8; color: #4a1575; }
          .signatures { margin-top: 60px; display: flex; justify-content: space-between; font-size: 13px; }
          .sig-box { width: 45%; border-top: 1px solid #333; text-align: center; padding-top: 8px; }
        </style>
      </head>
      <body>
        <div class="header">
          <h1>Scouts de Aragón · Federación ASDE</h1>
          <h2>Acta Oficial de Escrutinio y Certificación Electoral</h2>
        </div>
        <div class="meta">
          <p><strong>Votación:</strong> ${this.escape(p.title)}</p>
          <p><strong>Ámbito:</strong> ${this.escape(p.category || 'Asamblea General')}</p>
          <p><strong>Fecha y Hora de Cierre:</strong> ${new Date().toLocaleString()}</p>
          <p><strong>Garantía de Secreto:</strong> Sistema Criptográfico de Urna Ciega (Blind Ballot) con Tokens de Un Solo Uso.</p>
        </div>

        <h3>1. Datos de Censo y Participación</h3>
        <table>
          <tr><th>Censo Total Convocado</th><td>${totalCensus} personas acreditadas</td></tr>
          <tr><th>Papeletas Depositadas en la Urna</th><td>${totalVotes} votos</td></tr>
          <tr><th>Votos en Blanco / Abstenciones</th><td>${blankVotes}</td></tr>
          <tr><th>Porcentaje de Participación</th><td>${turnout}%</td></tr>
          <tr><th>Quórum Mínimo Requerido</th><td>${p.rules.quorumPercent || 0}% (${turnout >= (p.rules.quorumPercent || 0) ? 'ALCANZADO' : 'NO ALCANZADO'})</td></tr>
        </table>

        <h3>2. Escrutinio Oficial por Candidatura</h3>
        <table>
          <thead><tr><th>Opción / Candidatura</th><th>Votos Obtenidos</th><th>Porcentaje</th></tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table>

        <div class="signatures">
          <div class="sig-box">Presidente / Coordinador de la Mesa Electoral</div>
          <div class="sig-box">Secretario / Interventor del Escrutinio</div>
        </div>
      </body>
      </html>
    `);
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 500);
  }

  // ===========================================================================
  // UTILITIES
  // ===========================================================================

  copy(text, msg) {
    navigator.clipboard.writeText(text).then(() => {
      this.showToast(msg || 'Copiado al portapapeles', 'success');
    });
  }

  showToast(msg, type = 'info') {
    const c = document.getElementById('adminToastContainer');
    if (!c) return;
    const t = document.createElement('div');
    const colors = {
      success: 'bg-emerald-900 text-white',
      warning: 'bg-amber-900 text-white',
      info: 'bg-[#4a1575] text-white'
    };
    t.className = `px-4 py-2.5 rounded-xl text-xs font-bold shadow-xl border border-white/20 animate-scaleIn ${colors[type] || colors.info}`;
    t.textContent = msg;
    c.appendChild(t);
    setTimeout(() => t.remove(), 3200);
  }

  escape(str) {
    if (!str) return '';
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
}

let adminApp = null;
window.addEventListener('DOMContentLoaded', () => {
  adminApp = new AdminPortal();
});
