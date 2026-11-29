/**
 * VotoSecreto - Core Application Logic
 * Architecture: Blind Ballot Box & Cryptographic Single-Use Tokens
 */

// =============================================================================
// CRYPTOGRAPHY & UTILITY HELPERS
// =============================================================================

const CryptoUtils = {
  // Generate random short alphanumeric token (e.g. "VT-8492-XQ")
  generateTokenCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // No ambiguous chars like 0/O, 1/I
    let part1 = '';
    let part2 = '';
    const array = new Uint8Array(8);
    window.crypto.getRandomValues(array);
    for (let i = 0; i < 4; i++) {
      part1 += chars[array[i] % chars.length];
      part2 += chars[array[i + 4] % chars.length];
    }
    return `VT-${part1}-${part2}`;
  },

  // Calculate SHA-256 hash for anonymous receipt verification
  async sha256(message) {
    const msgBuffer = new TextEncoder().encode(message);
    const hashBuffer = await crypto.subtle.digest('SHA-256', msgBuffer);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
  },

  // Generate unique ID
  uuid() {
    if (crypto.randomUUID) return crypto.randomUUID();
    return 'id-' + Math.random().toString(36).substring(2, 9) + '-' + Date.now().toString(36);
  }
};

// =============================================================================
// DATA STORAGE MANAGER (LocalStorage decoupled architecture)
// =============================================================================

const Storage = {
  getPolls() {
    try {
      const data = localStorage.getItem('vs_polls');
      return data ? JSON.parse(data) : [];
    } catch (e) {
      console.error('Error loading polls', e);
      return [];
    }
  },

  savePolls(polls) {
    localStorage.setItem('vs_polls', JSON.stringify(polls));
  },

  getTokens(pollId) {
    try {
      const data = localStorage.getItem(`vs_tokens_${pollId}`);
      return data ? JSON.parse(data) : [];
    } catch (e) {
      return [];
    }
  },

  saveTokens(pollId, tokens) {
    localStorage.setItem(`vs_tokens_${pollId}`, JSON.stringify(tokens));
  },

  // URNA CIEGA: Anonymous Ballot Box storage
  // Notice: Absolutely no tokens or voter IDs are stored here!
  getBallots(pollId) {
    try {
      const data = localStorage.getItem(`vs_ballots_${pollId}`);
      return data ? JSON.parse(data) : [];
    } catch (e) {
      return [];
    }
  },

  saveBallots(pollId, ballots) {
    localStorage.setItem(`vs_ballots_${pollId}`, JSON.stringify(ballots));
  }
};

// =============================================================================
// MAIN APPLICATION CONTROLLER
// =============================================================================

class VotingApp {
  constructor() {
    this.polls = [];
    this.activePoll = null;
    this.currentView = 'home';
    this.adminSubtab = 'params';
    this.authenticatedVoterToken = null;
    this.peer = null;
    this.peerConnections = [];
    this.chartInstance = null;
    this.tokenFilter = 'all';

    this.init();
  }

  async init() {
    this.polls = Storage.getPolls();

    // Check if initial sample poll is needed
    if (this.polls.length === 0) {
      this.createDemoPollInternal();
    } else {
      this.activePoll = this.polls[0];
    }

    // Check URL parameters for direct voting link (?poll=...&token=...)
    const urlParams = new URLSearchParams(window.location.search);
    const urlPollId = urlParams.get('poll');
    const urlToken = urlParams.get('token');

    if (urlPollId) {
      const found = this.polls.find(p => p.id === urlPollId);
      if (found) this.activePoll = found;
    }

    // Refresh Lucide icons
    if (window.lucide) lucide.createIcons();

    // Initialize UI
    this.populatePollSelectors();
    this.renderHomePolls();

    if (urlToken) {
      this.navigate('voter');
      document.getElementById('voterTokenInput').value = urlToken.toUpperCase();
      this.authenticateToken(null);
    } else {
      this.navigate('home');
    }

    this.initPeerRealtime();
  }

  // Navigation between Views
  navigate(viewName) {
    this.currentView = viewName;

    // Hide all view sections
    document.querySelectorAll('.view-panel').forEach(el => el.classList.add('hidden'));

    // Update navbar active tab
    document.querySelectorAll('.nav-tab').forEach(el => el.classList.remove('active'));
    const activeNavBtn = document.getElementById(`nav-btn-${viewName}`);
    if (activeNavBtn) activeNavBtn.classList.add('active');

    // Show target view
    const targetSection = document.getElementById(`view-${viewName}`);
    if (targetSection) targetSection.classList.remove('hidden');

    // Trigger view-specific rendering
    if (viewName === 'home') {
      this.renderHomePolls();
    } else if (viewName === 'admin') {
      this.renderAdminView();
    } else if (viewName === 'voter') {
      this.renderVoterView();
    } else if (viewName === 'results') {
      this.renderResultsView();
    }

    if (window.lucide) lucide.createIcons();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ===========================================================================
  // POLL MANAGEMENT (Parameters & Configuration)
  // ===========================================================================

  populatePollSelectors() {
    const selector = document.getElementById('adminPollSelector');
    if (!selector) return;

    selector.innerHTML = '';
    this.polls.forEach(poll => {
      const opt = document.createElement('option');
      opt.value = poll.id;
      opt.textContent = `${poll.title} (${poll.status === 'active' ? '🟢 Abierta' : '⚪ ' + poll.status})`;
      if (this.activePoll && poll.id === this.activePoll.id) {
        opt.selected = true;
      }
      selector.appendChild(opt);
    });

    const badge = document.getElementById('pollCountBadge');
    if (badge) badge.textContent = `${this.polls.length} votación${this.polls.length === 1 ? '' : 'es'}`;
  }

  switchActivePoll(pollId) {
    const found = this.polls.find(p => p.id === pollId);
    if (found) {
      this.activePoll = found;
      this.renderAdminView();
      this.populatePollSelectors();
      this.showToast('Votación seleccionada: ' + found.title, 'info');
    }
  }

  openNewPollModal() {
    document.getElementById('newPollTitle').value = '';
    document.getElementById('newPollDesc').value = '';
    document.getElementById('newPollInitialTokens').value = '20';
    this.openModal('modalNewPoll');
  }

  addNewPollOptionInput() {
    const container = document.getElementById('newPollOptionsContainer');
    const count = container.querySelectorAll('input').length + 1;
    const input = document.createElement('input');
    input.type = 'text';
    input.placeholder = `Opción ${count}`;
    input.className = 'new-poll-opt w-full text-xs px-3.5 py-2 rounded-xl border border-slate-200 outline-none';
    container.appendChild(input);
  }

  createNewPoll(e) {
    if (e) e.preventDefault();

    const title = document.getElementById('newPollTitle').value.trim();
    const desc = document.getElementById('newPollDesc').value.trim();
    const voteType = document.getElementById('newPollType').value;
    const tokenCount = parseInt(document.getElementById('newPollInitialTokens').value, 10) || 10;
    const allowBlank = document.getElementById('newPollAllowBlank').checked;

    const optInputs = document.querySelectorAll('.new-poll-opt');
    const options = [];
    const colorPalette = ['#10b981', '#3b82f6', '#8b5cf6', '#ec4899', '#f59e0b', '#06b6d4', '#64748b'];

    optInputs.forEach((inp, idx) => {
      const val = inp.value.trim();
      if (val) {
        options.push({
          id: 'opt-' + CryptoUtils.uuid(),
          label: val,
          description: '',
          color: colorPalette[idx % colorPalette.length]
        });
      }
    });

    if (options.length < 2) {
      alert('Debes incluir al menos dos opciones para la votación.');
      return;
    }

    const newPoll = {
      id: 'poll-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 6),
      title: title || 'Nueva Votación',
      description: desc,
      category: 'General',
      status: 'active', // starts active
      createdAt: new Date().toISOString(),
      closedAt: null,
      rules: {
        voteType: voteType, // 'single' or 'multiple'
        maxSelections: 2,
        allowBlank: allowBlank,
        visibility: 'blind', // 'blind', 'live', 'admin_only'
        quorumPercent: 0,
        majorityRequired: 'simple' // 'simple', 'absolute', 'two_thirds'
      },
      options: options
    };

    // Generate initial single-use tokens
    const tokens = [];
    for (let i = 0; i < tokenCount; i++) {
      tokens.push({
        token: CryptoUtils.generateTokenCode(),
        pollId: newPoll.id,
        status: 'unused',
        usedAt: null,
        label: `Votante ${i + 1}`
      });
    }

    // Save
    this.polls.unshift(newPoll);
    this.activePoll = newPoll;
    Storage.savePolls(this.polls);
    Storage.saveTokens(newPoll.id, tokens);
    Storage.saveBallots(newPoll.id, []);

    this.closeModal('modalNewPoll');
    this.populatePollSelectors();
    this.navigate('admin');
    this.showToast(`¡Votación "${newPoll.title}" creada con éxito!`, 'success');
  }

  createDemoPollInternal() {
    const demoId = 'demo-votacion-2026';
    const demoPoll = {
      id: demoId,
      title: 'Aprobación del Plan Estratégico y Presupuesto 2026-2027',
      description: 'Votación secreta de la Asamblea General para decidir el destino de los fondos y los proyectos prioritarios para el próximo bienio.',
      category: 'Asamblea General Extraordinaria',
      status: 'active',
      createdAt: new Date().toISOString(),
      closedAt: null,
      rules: {
        voteType: 'single',
        maxSelections: 1,
        allowBlank: true,
        visibility: 'blind',
        quorumPercent: 50,
        majorityRequired: 'absolute'
      },
      options: [
        { id: 'opt-demo-1', label: 'A favor del Plan y Presupuesto propuesto', description: 'Aprueba la propuesta económica sin modificaciones.', color: '#10b981' },
        { id: 'opt-demo-2', label: 'En contra (Rechazo y devolución a comisión)', description: 'Solicita un replanteamiento de partidas presupuestarias.', color: '#ef4444' },
        { id: 'opt-demo-3', label: 'Aprobación condicionada con enmiendas', description: 'Aprueba el fondo pero exige revisión de auditoría semestral.', color: '#3b82f6' }
      ]
    };

    // Generate 15 sample single-use tokens
    const tokens = [];
    for (let i = 0; i < 15; i++) {
      tokens.push({
        token: CryptoUtils.generateTokenCode(),
        pollId: demoId,
        status: i < 6 ? 'used' : 'unused', // simulate 6 votes already cast
        usedAt: i < 6 ? new Date(Date.now() - (6 - i) * 360000).toISOString() : null,
        label: `Miembro de Asamblea #${i + 1}`
      });
    }

    // Generate simulated anonymous ballots corresponding to used tokens (disassociated!)
    const simulatedBallots = [
      { id: CryptoUtils.uuid(), pollId: demoId, selections: ['opt-demo-1'], castAt: new Date(Date.now() - 5 * 360000).toISOString(), receiptHash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' },
      { id: CryptoUtils.uuid(), pollId: demoId, selections: ['opt-demo-1'], castAt: new Date(Date.now() - 4 * 360000).toISOString(), receiptHash: 'a591a6d40bf420404a011733cfb7b190d62c65bf0bcda32b57b277d9ad9f146e' },
      { id: CryptoUtils.uuid(), pollId: demoId, selections: ['opt-demo-1'], castAt: new Date(Date.now() - 3 * 360000).toISOString(), receiptHash: '2c26b46b68ffc68ff99b453c1d30413413422d706483bfa0f98a5e886266e7ae' },
      { id: CryptoUtils.uuid(), pollId: demoId, selections: ['opt-demo-3'], castAt: new Date(Date.now() - 2 * 360000).toISOString(), receiptHash: 'fcde2b2edba56bf408686f0477e2597b81b4ffbda9fed59c63c40ceb8f2a14f2' },
      { id: CryptoUtils.uuid(), pollId: demoId, selections: ['opt-demo-2'], castAt: new Date(Date.now() - 1 * 360000).toISOString(), receiptHash: '04f8996da763b7a969b1028ee3007569eaf3a635486ddab211d512c85b9df8fb' },
      { id: CryptoUtils.uuid(), pollId: demoId, selections: ['__BLANK__'], castAt: new Date().toISOString(), receiptHash: 'b5a2c96250612366ea8c2c107f89277b52d95e00bcbc70eb7283b514a5d252cd' }
    ];

    this.polls = [demoPoll];
    this.activePoll = demoPoll;
    Storage.savePolls(this.polls);
    Storage.saveTokens(demoId, tokens);
    Storage.saveBallots(demoId, simulatedBallots);
  }

  loadDemoPoll() {
    this.createDemoPollInternal();
    this.populatePollSelectors();
    this.navigate('admin');
    this.showToast('Ejemplo de asamblea cargado correctamente', 'info');
  }

  togglePollStatus() {
    if (!this.activePoll) return;
    const isCurrentlyActive = this.activePoll.status === 'active';
    this.activePoll.status = isCurrentlyActive ? 'closed' : 'active';
    this.activePoll.closedAt = isCurrentlyActive ? new Date().toISOString() : null;

    Storage.savePolls(this.polls);
    this.renderAdminView();
    this.populatePollSelectors();
    this.showToast(
      isCurrentlyActive ? 'Urna cerrada: Ahora el escrutinio es definitivo.' : 'Urna abierta: Los votantes ya pueden emitir votos.',
      isCurrentlyActive ? 'warning' : 'success'
    );
  }

  deleteCurrentPoll() {
    if (!this.activePoll) return;
    if (!confirm(`¿Estás seguro de que deseas eliminar permanentemente la votación "${this.activePoll.title}" y todos sus votos?`)) {
      return;
    }

    const pollId = this.activePoll.id;
    this.polls = this.polls.filter(p => p.id !== pollId);
    localStorage.removeItem(`vs_tokens_${pollId}`);
    localStorage.removeItem(`vs_ballots_${pollId}`);
    Storage.savePolls(this.polls);

    this.activePoll = this.polls[0] || null;
    this.populatePollSelectors();
    this.navigate(this.activePoll ? 'admin' : 'home');
    this.showToast('Votación eliminada', 'info');
  }

  // ===========================================================================
  // ADMIN PANEL RENDERING & SUBTABS
  // ===========================================================================

  switchAdminSubtab(subtabName) {
    this.adminSubtab = subtabName;
    ['params', 'tokens', 'p2p'].forEach(t => {
      const btn = document.getElementById(`admin-subtab-${t}`);
      const panel = document.getElementById(`admin-panel-${t}`);
      if (t === subtabName) {
        btn.classList.add('border-emerald-600', 'text-emerald-700');
        btn.classList.remove('border-transparent', 'text-slate-600');
        panel.classList.remove('hidden');
      } else {
        btn.classList.remove('border-emerald-600', 'text-emerald-700');
        btn.classList.add('border-transparent', 'text-slate-600');
        panel.classList.add('hidden');
      }
    });

    if (subtabName === 'tokens') {
      this.renderTokensTable();
    } else if (subtabName === 'p2p') {
      this.renderQRCodeProjector();
    }

    if (window.lucide) lucide.createIcons();
  }

  renderAdminView() {
    if (!this.activePoll) {
      if (this.polls.length > 0) this.activePoll = this.polls[0];
      else return;
    }

    const poll = this.activePoll;
    const tokens = Storage.getTokens(poll.id);
    const ballots = Storage.getBallots(poll.id);

    // Header info
    document.getElementById('adminCurrentPollTitle').textContent = poll.title;
    document.getElementById('adminCurrentPollMeta').textContent = `Creada el ${new Date(poll.createdAt).toLocaleDateString()} · Ámbito: ${poll.category}`;

    // Status button
    const btnStatus = document.getElementById('btnToggleStatus');
    const btnStatusText = document.getElementById('btnToggleStatusText');
    if (poll.status === 'active') {
      btnStatus.className = 'px-4 py-2 rounded-xl font-bold text-sm flex items-center space-x-1.5 shadow-sm transition bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200';
      btnStatusText.textContent = 'Cerrar Votación';
    } else {
      btnStatus.className = 'px-4 py-2 rounded-xl font-bold text-sm flex items-center space-x-1.5 shadow-sm transition bg-emerald-600 text-white hover:bg-emerald-700';
      btnStatusText.textContent = 'Abrir Votación';
    }

    // Metrics
    const totalCensus = tokens.length;
    const totalVotes = ballots.length;
    const turnout = totalCensus > 0 ? Math.round((totalVotes / totalCensus) * 100) : 0;

    document.getElementById('metricTotalCensus').textContent = totalCensus;
    document.getElementById('metricVotesCast').textContent = totalVotes;
    document.getElementById('metricTurnoutPercent').textContent = `${turnout}%`;
    document.getElementById('metricQuorumIndicator').textContent = `Quórum mín: ${poll.rules.quorumPercent || 0}%`;

    const statusBadge = document.getElementById('metricPollStatusBadge');
    if (poll.status === 'active') {
      statusBadge.innerHTML = `<span class="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse"></span><span class="text-emerald-700">Abierta</span>`;
    } else {
      statusBadge.innerHTML = `<span class="w-2.5 h-2.5 rounded-full bg-slate-400"></span><span class="text-slate-600">Cerrada</span>`;
    }

    const visNames = { blind: 'Urna Ciega (Secreta)', live: 'En Vivo', admin_only: 'Solo Admin' };
    document.getElementById('metricVisibilityBadge').textContent = visNames[poll.rules.visibility] || 'Urna Ciega';

    // Populate Parameter Inputs
    document.getElementById('paramTitle').value = poll.title;
    document.getElementById('paramDescription').value = poll.description || '';
    document.getElementById('paramCategory').value = poll.category || '';
    document.getElementById('paramVoteType').value = poll.rules.voteType || 'single';
    this.handleVoteTypeChange(poll.rules.voteType || 'single');
    document.getElementById('paramMaxSelections').value = poll.rules.maxSelections || 2;
    document.getElementById('paramAllowBlank').checked = !!poll.rules.allowBlank;
    document.getElementById('paramVisibility').value = poll.rules.visibility || 'blind';
    document.getElementById('paramQuorum').value = poll.rules.quorumPercent || 0;
    document.getElementById('paramMajority').value = poll.rules.majorityRequired || 'simple';

    // Render Options in Admin
    this.renderAdminOptionsList();

    // Render Subtab
    if (this.adminSubtab === 'tokens') {
      this.renderTokensTable();
    } else if (this.adminSubtab === 'p2p') {
      this.renderQRCodeProjector();
    }

    if (window.lucide) lucide.createIcons();
  }

  handleVoteTypeChange(val) {
    const wrapper = document.getElementById('paramMaxSelectionsWrapper');
    if (wrapper) {
      if (val === 'multiple') wrapper.classList.remove('hidden');
      else wrapper.classList.add('hidden');
    }
  }

  renderAdminOptionsList() {
    const container = document.getElementById('adminOptionsList');
    if (!container || !this.activePoll) return;
    container.innerHTML = '';

    this.activePoll.options.forEach((opt, idx) => {
      const row = document.createElement('div');
      row.className = 'flex items-center space-x-2 bg-slate-50 p-2.5 rounded-xl border border-slate-200';
      row.innerHTML = `
        <span class="w-6 text-center font-mono text-xs text-slate-400 font-bold">${idx + 1}</span>
        <input type="color" value="${opt.color || '#10b981'}" onchange="app.updateOptionColor('${opt.id}', this.value)" class="w-8 h-8 rounded-lg cursor-pointer border border-slate-300">
        <input type="text" value="${this.escapeHtml(opt.label)}" onchange="app.updateOptionLabel('${opt.id}', this.value)" placeholder="Nombre de la opción" class="flex-1 text-xs font-semibold px-3 py-2 bg-white rounded-lg border border-slate-200 outline-none">
        <input type="text" value="${this.escapeHtml(opt.description || '')}" onchange="app.updateOptionDesc('${opt.id}', this.value)" placeholder="Descripción adicional" class="hidden sm:block flex-1 text-xs px-3 py-2 bg-white rounded-lg border border-slate-200 outline-none">
        <button type="button" onclick="app.removeOption('${opt.id}')" title="Eliminar opción" class="p-2 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg">
          <i data-lucide="trash" class="w-4 h-4"></i>
        </button>
      `;
      container.appendChild(row);
    });
  }

  addOptionInputRow() {
    if (!this.activePoll) return;
    const colors = ['#10b981', '#3b82f6', '#8b5cf6', '#ec4899', '#f59e0b', '#06b6d4'];
    const newOpt = {
      id: 'opt-' + CryptoUtils.uuid(),
      label: `Nueva Opción ${this.activePoll.options.length + 1}`,
      description: '',
      color: colors[this.activePoll.options.length % colors.length]
    };
    this.activePoll.options.push(newOpt);
    this.renderAdminOptionsList();
    if (window.lucide) lucide.createIcons();
  }

  updateOptionLabel(optId, val) {
    const opt = this.activePoll.options.find(o => o.id === optId);
    if (opt) opt.label = val;
  }

  updateOptionDesc(optId, val) {
    const opt = this.activePoll.options.find(o => o.id === optId);
    if (opt) opt.description = val;
  }

  updateOptionColor(optId, val) {
    const opt = this.activePoll.options.find(o => o.id === optId);
    if (opt) opt.color = val;
  }

  removeOption(optId) {
    if (!this.activePoll) return;
    if (this.activePoll.options.length <= 2) {
      alert('Una votación debe mantener al menos 2 opciones.');
      return;
    }
    this.activePoll.options = this.activePoll.options.filter(o => o.id !== optId);
    this.renderAdminOptionsList();
    if (window.lucide) lucide.createIcons();
  }

  saveCurrentPollParams(e) {
    if (e) e.preventDefault();
    if (!this.activePoll) return;

    this.activePoll.title = document.getElementById('paramTitle').value.trim();
    this.activePoll.description = document.getElementById('paramDescription').value.trim();
    this.activePoll.category = document.getElementById('paramCategory').value.trim();
    this.activePoll.rules.voteType = document.getElementById('paramVoteType').value;
    this.activePoll.rules.maxSelections = parseInt(document.getElementById('paramMaxSelections').value, 10) || 1;
    this.activePoll.rules.allowBlank = document.getElementById('paramAllowBlank').checked;
    this.activePoll.rules.visibility = document.getElementById('paramVisibility').value;
    this.activePoll.rules.quorumPercent = parseInt(document.getElementById('paramQuorum').value, 10) || 0;
    this.activePoll.rules.majorityRequired = document.getElementById('paramMajority').value;

    Storage.savePolls(this.polls);
    this.populatePollSelectors();
    this.showToast('Parámetros de votación guardados correctamente', 'success');
  }

  // ===========================================================================
  // TOKENS & SINGLE-VOTE ENFORCEMENT
  // ===========================================================================

  generateBatchTokens() {
    if (!this.activePoll) return;
    const count = parseInt(document.getElementById('batchTokenCount').value, 10) || 10;
    const tokens = Storage.getTokens(this.activePoll.id);

    const startIndex = tokens.length + 1;
    for (let i = 0; i < count; i++) {
      tokens.push({
        token: CryptoUtils.generateTokenCode(),
        pollId: this.activePoll.id,
        status: 'unused',
        usedAt: null,
        label: `Votante ${startIndex + i}`
      });
    }

    Storage.saveTokens(this.activePoll.id, tokens);
    this.renderTokensTable();
    this.renderAdminView();
    this.showToast(`Se han emitido ${count} nuevos tokens de votación de un solo uso`, 'success');
  }

  filterTokensTable(filter) {
    this.tokenFilter = filter;
    ['all', 'unused', 'used'].forEach(f => {
      const btn = document.getElementById(`filter-tok-${f}`);
      if (f === filter) {
        btn.className = 'px-2.5 py-1 rounded-lg text-xs font-bold bg-slate-900 text-white';
      } else {
        btn.className = 'px-2.5 py-1 rounded-lg text-xs font-bold bg-slate-100 text-slate-700';
      }
    });
    this.renderTokensTable();
  }

  renderTokensTable() {
    if (!this.activePoll) return;
    const tokens = Storage.getTokens(this.activePoll.id);
    const tbody = document.getElementById('tokensTableBody');
    if (!tbody) return;
    tbody.innerHTML = '';

    const unusedCount = tokens.filter(t => t.status === 'unused').length;
    const usedCount = tokens.filter(t => t.status === 'used').length;

    document.getElementById('tokCountAll').textContent = tokens.length;
    document.getElementById('tokCountUnused').textContent = unusedCount;
    document.getElementById('tokCountUsed').textContent = usedCount;

    let filtered = tokens;
    if (this.tokenFilter === 'unused') filtered = tokens.filter(t => t.status === 'unused');
    if (this.tokenFilter === 'used') filtered = tokens.filter(t => t.status === 'used');

    if (filtered.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" class="text-center py-8 text-slate-400">No hay tokens que coincidan con este filtro.</td></tr>`;
      return;
    }

    const currentBaseUrl = window.location.origin + window.location.pathname;

    filtered.forEach((tok, idx) => {
      const row = document.createElement('tr');
      row.className = 'hover:bg-slate-50 transition';

      const isUsed = tok.status === 'used';
      const statusBadge = isUsed
        ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700 border border-rose-200">CONSUMIDO</span>`
        : `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700 border border-emerald-200">DISPONIBLE</span>`;

      const usedDateText = isUsed && tok.usedAt ? new Date(tok.usedAt).toLocaleTimeString() : '--';
      const voteLink = `${currentBaseUrl}?poll=${this.activePoll.id}&token=${tok.token}`;

      row.innerHTML = `
        <td class="py-2.5 px-4 text-slate-400 font-mono">${idx + 1}</td>
        <td class="py-2.5 px-4 font-bold text-slate-900 tracking-wider">${tok.token}</td>
        <td class="py-2.5 px-4 font-sans text-slate-600">${this.escapeHtml(tok.label || 'Anónimo')}</td>
        <td class="py-2.5 px-4">${statusBadge}</td>
        <td class="py-2.5 px-4 text-slate-500">${usedDateText}</td>
        <td class="py-2.5 px-4 text-right space-x-1">
          <button onclick="app.copyText('${tok.token}', 'Token copiado')" title="Copiar token" class="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200 transition">
            <i data-lucide="copy" class="w-3.5 h-3.5"></i>
          </button>
          <button onclick="app.copyText('${voteLink}', 'Enlace directo de voto copiado')" title="Copiar enlace directo" class="p-1.5 rounded-lg text-emerald-600 hover:text-emerald-800 hover:bg-emerald-50 transition">
            <i data-lucide="link" class="w-3.5 h-3.5"></i>
          </button>
        </td>
      `;
      tbody.appendChild(row);
    });

    if (window.lucide) lucide.createIcons();
  }

  openImportCensusModal() {
    document.getElementById('importCensusTextarea').value = '';
    this.openModal('modalImportCensus');
  }

  processImportedCensus() {
    if (!this.activePoll) return;
    const text = document.getElementById('importCensusTextarea').value;
    const lines = text.split('\n').map(l => l.trim()).filter(l => l.length > 0);

    if (lines.length === 0) {
      alert('Por favor introduce al menos un nombre o votante.');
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
    this.closeModal('modalImportCensus');
    this.renderTokensTable();
    this.renderAdminView();
    this.showToast(`Se han generado ${lines.length} tokens para el censo importado`, 'success');
  }

  exportTokensCSV() {
    if (!this.activePoll) return;
    const tokens = Storage.getTokens(this.activePoll.id);
    const currentBaseUrl = window.location.origin + window.location.pathname;

    let csv = 'Numero,Token,Votante,Estado,Fecha_Uso,Enlace_Directo\n';
    tokens.forEach((t, i) => {
      const link = `${currentBaseUrl}?poll=${this.activePoll.id}&token=${t.token}`;
      csv += `${i + 1},"${t.token}","${t.label || ''}","${t.status}","${t.usedAt || ''}","${link}"\n`;
    });

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tokens_${this.activePoll.id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    this.showToast('Archivo CSV de tokens descargado', 'info');
  }

  printTokensSheet() {
    if (!this.activePoll) return;
    const tokens = Storage.getTokens(this.activePoll.id).filter(t => t.status === 'unused');
    const container = document.getElementById('printableCardsContainer');
    if (!container) return;
    container.innerHTML = '';

    if (tokens.length === 0) {
      alert('No hay tokens disponibles para imprimir.');
      return;
    }

    const currentBaseUrl = window.location.origin + window.location.pathname;

    tokens.forEach((tok, i) => {
      const card = document.createElement('div');
      card.className = 'print-card-item bg-white p-4 rounded-xl border border-slate-200 flex items-center justify-between space-x-4 shadow-sm';
      const cardQrId = `print-qr-${i}`;
      const voteUrl = `${currentBaseUrl}?poll=${this.activePoll.id}&token=${tok.token}`;

      card.innerHTML = `
        <div class="space-y-1 flex-1">
          <div class="flex items-center space-x-1.5">
            <span class="w-2 h-2 rounded-full bg-emerald-500"></span>
            <span class="text-[10px] font-bold uppercase tracking-wider text-slate-500">Papeleta de Voto Secreto</span>
          </div>
          <h4 class="font-extrabold text-sm text-slate-900 leading-tight">${this.escapeHtml(this.activePoll.title)}</h4>
          <p class="text-[11px] text-slate-500">${this.escapeHtml(tok.label || 'Votante Acreditado')}</p>
          <div class="pt-2">
            <span class="text-[10px] text-slate-400 block font-mono">CÓDIGO DE VOTACIÓN:</span>
            <span class="font-mono font-bold text-base tracking-widest text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 inline-block">${tok.token}</span>
          </div>
        </div>
        <div id="${cardQrId}" class="flex-shrink-0 w-24 h-24 bg-slate-50 p-1.5 rounded-lg border border-slate-200 flex items-center justify-center"></div>
      `;
      container.appendChild(card);

      // Generate QR Code
      setTimeout(() => {
        const qrEl = document.getElementById(cardQrId);
        if (qrEl && window.QRCode) {
          qrEl.innerHTML = '';
          new QRCode(qrEl, {
            text: voteUrl,
            width: 80,
            height: 80,
            colorDark: '#0f172a',
            colorLight: '#ffffff',
            correctLevel: QRCode.CorrectLevel.M
          });
        }
      }, 50);
    });

    this.openModal('modalPrintCards');
  }

  // ===========================================================================
  // VOTER INTERFACE (Mobile First, Ballot Box Deposit)
  // ===========================================================================

  renderVoterView() {
    this.resetVoterScreen();
    // Pre-fill poll if active
    if (!this.activePoll && this.polls.length > 0) {
      this.activePoll = this.polls[0];
    }
  }

  resetVoterScreen() {
    document.getElementById('voterAuthBox').classList.remove('hidden');
    document.getElementById('voterBallotBox').classList.add('hidden');
    document.getElementById('voterSuccessBox').classList.add('hidden');
    document.getElementById('voterTokenInput').value = '';
    document.getElementById('tokenFeedbackMsg').textContent = '';
    this.authenticatedVoterToken = null;
  }

  async pasteTokenFromClipboard() {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        document.getElementById('voterTokenInput').value = text.trim().toUpperCase();
        this.authenticateToken(null);
      }
    } catch (e) {
      this.showToast('Permite acceso al portapapeles o escribe el código manualmente', 'info');
    }
  }

  authenticateToken(e) {
    if (e) e.preventDefault();
    const tokenInput = document.getElementById('voterTokenInput').value.trim().toUpperCase();
    const feedback = document.getElementById('tokenFeedbackMsg');

    if (!tokenInput) {
      feedback.textContent = 'Por favor introduce un código de votación.';
      feedback.className = 'mt-2 text-xs font-medium text-rose-500 text-center';
      return;
    }

    // Find the poll this token belongs to
    let matchingPoll = null;
    let foundTokenObj = null;

    for (const poll of this.polls) {
      const tokens = Storage.getTokens(poll.id);
      const match = tokens.find(t => t.token === tokenInput);
      if (match) {
        matchingPoll = poll;
        foundTokenObj = match;
        break;
      }
    }

    if (!foundTokenObj) {
      feedback.textContent = '❌ Código de votación no reconocido o inválido.';
      feedback.className = 'mt-2 text-xs font-semibold text-rose-600 text-center';
      return;
    }

    if (foundTokenObj.status === 'used') {
      feedback.textContent = `⚠️ Este código ya fue consumido el ${new Date(foundTokenObj.usedAt).toLocaleString()}. Cada código solo puede votar una vez.`;
      feedback.className = 'mt-2 text-xs font-semibold text-rose-600 text-center';
      return;
    }

    if (matchingPoll.status !== 'active') {
      feedback.textContent = '🔒 Esta votación se encuentra cerrada temporalmente por el moderador.';
      feedback.className = 'mt-2 text-xs font-semibold text-amber-600 text-center';
      return;
    }

    // Token is valid!
    this.activePoll = matchingPoll;
    this.authenticatedVoterToken = foundTokenObj.token;
    feedback.textContent = '✅ Código verificado correctamente. Abriendo papeleta...';
    feedback.className = 'mt-2 text-xs font-semibold text-emerald-600 text-center';

    setTimeout(() => {
      this.openBallotSheet();
    }, 400);
  }

  openBallotSheet() {
    const poll = this.activePoll;
    document.getElementById('voterAuthBox').classList.add('hidden');
    document.getElementById('voterBallotBox').classList.remove('hidden');

    document.getElementById('ballotCategoryBadge').textContent = poll.category || 'Votación Secreta';
    document.getElementById('ballotTokenBadge').textContent = `Token: ${this.authenticatedVoterToken}`;
    document.getElementById('ballotTitle').textContent = poll.title;
    document.getElementById('ballotDescription').textContent = poll.description || '';

    const isMultiple = poll.rules.voteType === 'multiple';
    const maxSelect = poll.rules.maxSelections || 2;
    document.getElementById('ballotInstruction').textContent = isMultiple
      ? `Selecciona hasta un máximo de ${maxSelect} opciones`
      : 'Selecciona 1 sola opción';

    // Populate options
    const container = document.getElementById('ballotOptionsContainer');
    container.innerHTML = '';

    poll.options.forEach((opt, idx) => {
      const card = document.createElement('label');
      card.className = 'option-card flex items-start space-x-3.5 p-4 rounded-xl border-2 border-slate-200 hover:border-slate-300 cursor-pointer transition select-none';
      card.id = `ballot-opt-card-${opt.id}`;

      const inputType = isMultiple ? 'checkbox' : 'radio';
      const inputName = isMultiple ? `ballotOpt_${opt.id}` : 'ballotOptionRadio';

      card.innerHTML = `
        <input type="${inputType}" name="${inputName}" value="${opt.id}" onchange="app.handleBallotSelectionChange()" class="mt-1 w-5 h-5 text-emerald-600 focus:ring-emerald-500 rounded">
        <div class="flex-1">
          <div class="flex items-center space-x-2">
            <span class="w-3 h-3 rounded-full flex-shrink-0" style="background-color: ${opt.color || '#10b981'}"></span>
            <span class="font-extrabold text-slate-900 text-base leading-snug">${this.escapeHtml(opt.label)}</span>
          </div>
          ${opt.description ? `<p class="mt-1 text-xs text-slate-500">${this.escapeHtml(opt.description)}</p>` : ''}
        </div>
      `;
      container.appendChild(card);
    });

    // Blank vote wrapper
    const blankWrapper = document.getElementById('blankVoteWrapper');
    if (poll.rules.allowBlank) {
      blankWrapper.classList.remove('hidden');
    } else {
      blankWrapper.classList.add('hidden');
    }

    // Reset button
    this.handleBallotSelectionChange();
    if (window.lucide) lucide.createIcons();
  }

  handleBallotSelectionChange() {
    const poll = this.activePoll;
    const isMultiple = poll.rules.voteType === 'multiple';
    const maxSelections = poll.rules.maxSelections || 2;
    const btn = document.getElementById('btnCastVote');

    let selectedValues = [];

    if (isMultiple) {
      const checkedBoxes = document.querySelectorAll('#ballotOptionsContainer input[type="checkbox"]:checked');
      selectedValues = Array.from(checkedBoxes).map(cb => cb.value);

      // Check if blank was chosen
      const blankRadio = document.querySelector('input[name="ballotOptionRadio"]:checked');
      if (blankRadio && blankRadio.value === '__BLANK__') {
        // Clear checkboxes if blank is chosen
        checkedBoxes.forEach(cb => cb.checked = false);
        selectedValues = ['__BLANK__'];
      }

      // Enforce max selections
      if (selectedValues.length > maxSelections) {
        alert(`Has superado el límite de ${maxSelections} opciones.`);
        return;
      }
    } else {
      const selectedRadio = document.querySelector('input[name="ballotOptionRadio"]:checked');
      if (selectedRadio) {
        selectedValues = [selectedRadio.value];
      }
    }

    // Highlight selected cards
    document.querySelectorAll('.option-card').forEach(c => c.classList.remove('selected'));
    selectedValues.forEach(val => {
      const card = document.getElementById(`ballot-opt-card-${val}`);
      if (card) card.classList.add('selected');
    });

    // Enable / disable submit button
    if (selectedValues.length > 0) {
      btn.disabled = false;
      btn.className = 'w-full mt-4 py-4 px-6 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white font-extrabold text-base cursor-pointer shadow-lg shadow-emerald-600/25 flex items-center justify-center space-x-2 transition';
    } else {
      btn.disabled = true;
      btn.className = 'w-full mt-4 py-4 px-6 rounded-xl bg-slate-200 text-slate-400 font-extrabold text-base cursor-not-allowed shadow-none flex items-center justify-center space-x-2 transition';
    }
  }

  async confirmAndCastVote() {
    const poll = this.activePoll;
    const token = this.authenticatedVoterToken;

    if (!token || !poll) {
      alert('Sesión de votación no válida.');
      return;
    }

    // Extract selections
    let selectedValues = [];
    if (poll.rules.voteType === 'multiple') {
      const checkedBoxes = document.querySelectorAll('#ballotOptionsContainer input[type="checkbox"]:checked');
      selectedValues = Array.from(checkedBoxes).map(cb => cb.value);
    }
    const blankRadio = document.querySelector('input[name="ballotOptionRadio"]:checked');
    if (blankRadio && blankRadio.value === '__BLANK__') {
      selectedValues = ['__BLANK__'];
    } else if (poll.rules.voteType !== 'multiple') {
      const selectedRadio = document.querySelector('input[name="ballotOptionRadio"]:checked');
      if (selectedRadio) selectedValues = [selectedRadio.value];
    }

    if (selectedValues.length === 0) {
      alert('Debes seleccionar al menos una opción.');
      return;
    }

    // Confirmation dialog with privacy warning
    const confirmation = confirm(
      '¿Deseas depositar definitivamente tu voto en la urna?\n\n' +
      '⚠️ Una vez emitido, tu código de votación se anulará permanentemente y tu papeleta quedará registrada de forma totalmente anónima e irreversible.'
    );

    if (!confirmation) return;

    // ANIMATION & CRYPTOGRAPHIC DEPOSIT
    const ballotBox = document.getElementById('voterBallotBox');
    ballotBox.classList.add('ballot-dropping');

    // 1. Invalidate Token in Token Registry
    const tokens = Storage.getTokens(poll.id);
    const tokenRecord = tokens.find(t => t.token === token);
    if (!tokenRecord || tokenRecord.status === 'used') {
      alert('Este código de votación ya ha sido consumido.');
      this.resetVoterScreen();
      return;
    }

    tokenRecord.status = 'used';
    tokenRecord.usedAt = new Date().toISOString();
    Storage.saveTokens(poll.id, tokens);

    // 2. Generate Cryptographic Anonymous Receipt (SHA-256)
    // Formula: SHA256(pollId + token + timestamp + salt)
    const timestamp = new Date().toISOString();
    const receiptHash = await CryptoUtils.sha256(`${poll.id}:${token}:${timestamp}:${Math.random()}`);

    // 3. Deposit into Blind Ballot Box (ABSOLUTELY NO TOKEN OR VOTER LINK!)
    const ballots = Storage.getBallots(poll.id);
    const newBallot = {
      id: CryptoUtils.uuid(),
      pollId: poll.id,
      selections: selectedValues,
      castAt: timestamp,
      receiptHash: receiptHash
    };
    ballots.push(newBallot);
    Storage.saveBallots(poll.id, ballots);

    // 4. Broadcast to P2P network if connected
    this.broadcastVoteP2P({ pollId: poll.id, timestamp });

    // 5. Show Success Screen after animation
    setTimeout(() => {
      ballotBox.classList.remove('ballot-dropping');
      ballotBox.classList.add('hidden');

      const successBox = document.getElementById('voterSuccessBox');
      successBox.classList.remove('hidden');

      document.getElementById('receiptTimestamp').textContent = new Date(timestamp).toLocaleTimeString();
      document.getElementById('receiptHashValue').textContent = receiptHash;

      // Celebrate with confetti
      if (window.confetti) {
        confetti({
          particleCount: 80,
          spread: 70,
          origin: { y: 0.6 }
        });
      }

      this.showToast('¡Voto secreto depositado en la urna con éxito!', 'success');
    }, 700);
  }

  copyReceipt() {
    const val = document.getElementById('receiptHashValue').textContent;
    this.copyText(val, 'Recibo copiado al portapapeles');
  }

  // ===========================================================================
  // RESULTS & CRYPTOGRAPHIC SCRUTINY (Escrutinio)
  // ===========================================================================

  renderResultsView() {
    if (!this.activePoll) {
      if (this.polls.length > 0) this.activePoll = this.polls[0];
      else return;
    }

    const poll = this.activePoll;
    const tokens = Storage.getTokens(poll.id);
    const ballots = Storage.getBallots(poll.id);

    document.getElementById('resultsPollTitle').textContent = poll.title;
    document.getElementById('resultsPollDescription').textContent = poll.description || 'Escrutinio oficial de la urna digital';
    document.getElementById('resultsCategoryBadge').textContent = poll.category || 'Votación';

    const isBlind = poll.rules.visibility === 'blind' && poll.status === 'active';
    const blindCover = document.getElementById('resultsBlindCover');
    const resultsContent = document.getElementById('resultsContentWrapper');
    const blindWarning = document.getElementById('resultsBlindWarning');

    if (isBlind) {
      blindCover.classList.remove('hidden');
      resultsContent.classList.add('opacity-30', 'pointer-events-none', 'blur-sm');
      blindWarning.classList.remove('hidden');
    } else {
      blindCover.classList.add('hidden');
      resultsContent.classList.remove('opacity-30', 'pointer-events-none', 'blur-sm');
      blindWarning.classList.add('hidden');
    }

    // Calculations
    const totalCensus = tokens.length;
    const totalVotes = ballots.length;
    const blankVotes = ballots.filter(b => b.selections.includes('__BLANK__')).length;
    const validVotes = totalVotes - blankVotes;
    const turnout = totalCensus > 0 ? Math.round((totalVotes / totalCensus) * 100) : 0;

    document.getElementById('resTotalCensus').textContent = totalCensus;
    document.getElementById('resValidVotes').textContent = totalVotes;
    document.getElementById('resBlankVotesSub').textContent = `${blankVotes} en blanco`;
    document.getElementById('resTurnout').textContent = `${turnout}%`;

    // Quorum verdict
    const quorumTarget = poll.rules.quorumPercent || 0;
    const quorumMet = turnout >= quorumTarget;
    const quorumEl = document.getElementById('resQuorumVerdict');
    if (quorumMet) {
      quorumEl.textContent = `Quórum alcanzado (mín. ${quorumTarget}%)`;
      quorumEl.className = 'text-[11px] font-semibold text-emerald-600';
    } else {
      quorumEl.textContent = `Sin quórum (${turnout}% / mín. ${quorumTarget}%)`;
      quorumEl.className = 'text-[11px] font-semibold text-rose-600';
    }

    // Count votes per option
    const optionCounts = {};
    poll.options.forEach(opt => {
      optionCounts[opt.id] = 0;
    });

    ballots.forEach(b => {
      b.selections.forEach(selId => {
        if (optionCounts[selId] !== undefined) {
          optionCounts[selId]++;
        }
      });
    });

    // Determine winner
    let maxCount = -1;
    let winnerOpt = null;
    poll.options.forEach(opt => {
      if (optionCounts[opt.id] > maxCount) {
        maxCount = optionCounts[opt.id];
        winnerOpt = opt;
      }
    });

    const winnerEl = document.getElementById('resWinnerTitle');
    const majorityEl = document.getElementById('resMajorityVerdict');

    if (totalVotes === 0 || !winnerOpt) {
      winnerEl.textContent = 'Sin votos aún';
      majorityEl.textContent = 'Pendiente de escrutinio';
    } else {
      winnerEl.textContent = winnerOpt.label;

      // Majority checks
      const pctOfValid = validVotes > 0 ? (maxCount / validVotes) * 100 : 0;
      const majReq = poll.rules.majorityRequired || 'simple';

      if (majReq === 'absolute') {
        const met = pctOfValid > 50;
        majorityEl.textContent = met ? `Mayoría Absoluta lograda (${Math.round(pctOfValid)}%)` : `No alcanza Mayoría Absoluta (${Math.round(pctOfValid)}% <= 50%)`;
      } else if (majReq === 'two_thirds') {
        const met = pctOfValid >= 66.6;
        majorityEl.textContent = met ? `Mayoría 2/3 lograda (${Math.round(pctOfValid)}%)` : `No alcanza 2/3 (${Math.round(pctOfValid)}% < 66.7%)`;
      } else {
        majorityEl.textContent = `Mayoría simple (${maxCount} votos)`;
      }
    }

    // Render Chart
    this.renderChart(poll, optionCounts, blankVotes);

    // Render Options List
    this.renderRankedList(poll, optionCounts, totalVotes);

    // Render Audit Ledger
    this.renderAuditLedger(ballots);

    if (window.lucide) lucide.createIcons();
  }

  renderChart(poll, counts, blankCount) {
    const canvas = document.getElementById('resultsBarChart');
    if (!canvas || !window.Chart) return;

    if (this.chartInstance) {
      this.chartInstance.destroy();
    }

    const labels = poll.options.map(o => o.label);
    const data = poll.options.map(o => counts[o.id] || 0);
    const colors = poll.options.map(o => o.color || '#10b981');

    if (poll.rules.allowBlank) {
      labels.push('Voto en Blanco');
      data.push(blankCount);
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
          borderRadius: 8,
          borderSkipped: false
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (item) => `${item.raw} votos (${Math.round((item.raw / (data.reduce((a, b) => a + b, 0) || 1)) * 100)}%)`
            }
          }
        },
        scales: {
          y: {
            beginAtZero: true,
            ticks: { precision: 0, font: { family: 'Plus Jakarta Sans', size: 11 } },
            grid: { color: '#f1f5f9' }
          },
          x: {
            ticks: { font: { family: 'Plus Jakarta Sans', size: 11 } },
            grid: { display: false }
          }
        }
      }
    });
  }

  renderRankedList(poll, counts, totalVotes) {
    const container = document.getElementById('resultsRankedList');
    if (!container) return;
    container.innerHTML = '';

    const sorted = [...poll.options].sort((a, b) => (counts[b.id] || 0) - (counts[a.id] || 0));

    sorted.forEach(opt => {
      const voteCount = counts[opt.id] || 0;
      const pct = totalVotes > 0 ? Math.round((voteCount / totalVotes) * 100) : 0;

      const item = document.createElement('div');
      item.className = 'p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2';
      item.innerHTML = `
        <div class="flex items-center justify-between text-xs">
          <div class="flex items-center space-x-2 font-bold text-slate-900">
            <span class="w-2.5 h-2.5 rounded-full" style="background-color: ${opt.color}"></span>
            <span>${this.escapeHtml(opt.label)}</span>
          </div>
          <div class="font-mono font-bold text-slate-800">
            <span>${voteCount} votos</span>
            <span class="text-slate-400 ml-1">(${pct}%)</span>
          </div>
        </div>
        <div class="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
          <div class="h-full rounded-full transition-all duration-500" style="width: ${pct}%; background-color: ${opt.color}"></div>
        </div>
      `;
      container.appendChild(item);
    });
  }

  renderAuditLedger(ballots) {
    const tbody = document.getElementById('auditReceiptsTableBody');
    if (!tbody) return;
    tbody.innerHTML = '';

    if (ballots.length === 0) {
      tbody.innerHTML = `<tr><td colspan="4" class="text-center py-6 text-slate-400">Aún no se ha depositado ninguna papeleta en la urna.</td></tr>`;
      return;
    }

    ballots.forEach((b, idx) => {
      const row = document.createElement('tr');
      row.className = 'hover:bg-slate-50 transition';
      row.innerHTML = `
        <td class="py-2 px-3 text-slate-400 font-bold">#${idx + 1}</td>
        <td class="py-2 px-3 font-semibold text-slate-800 tracking-tight select-all">${b.receiptHash}</td>
        <td class="py-2 px-3 text-slate-500">${new Date(b.castAt).toLocaleTimeString()}</td>
        <td class="py-2 px-3 text-right">
          <span class="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800">CONTABILIZADO</span>
        </td>
      `;
      tbody.appendChild(row);
    });
  }

  searchAuditReceipt(query) {
    const filter = query.trim().toLowerCase();
    const rows = document.querySelectorAll('#auditReceiptsTableBody tr');
    rows.forEach(r => {
      if (!filter) {
        r.style.display = '';
      } else {
        r.style.display = r.textContent.toLowerCase().includes(filter) ? '' : 'none';
      }
    });
  }

  openAdminAuthForScrutiny() {
    this.navigate('admin');
    this.showToast('Para descubrir los resultados, cierra la urna en el panel de administración.', 'info');
  }

  downloadOfficialMinutesPDF() {
    if (!this.activePoll) return;
    const poll = this.activePoll;
    const tokens = Storage.getTokens(poll.id);
    const ballots = Storage.getBallots(poll.id);

    const totalCensus = tokens.length;
    const totalVotes = ballots.length;
    const blankVotes = ballots.filter(b => b.selections.includes('__BLANK__')).length;
    const turnout = totalCensus > 0 ? Math.round((totalVotes / totalCensus) * 100) : 0;

    let breakdownHtml = '';
    poll.options.forEach(opt => {
      const count = ballots.filter(b => b.selections.includes(opt.id)).length;
      const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
      breakdownHtml += `<tr><td><strong>${this.escapeHtml(opt.label)}</strong></td><td>${count}</td><td>${pct}%</td></tr>`;
    });

    const printWindow = window.open('', '_blank');
    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Acta Oficial de Escrutinio - ${this.escapeHtml(poll.title)}</title>
        <style>
          body { font-family: 'Times New Roman', serif; padding: 40px; color: #111; max-width: 800px; margin: auto; }
          h1 { text-align: center; text-transform: uppercase; border-bottom: 2px solid #000; padding-bottom: 10px; font-size: 20px; }
          .meta { margin: 20px 0; font-size: 14px; line-height: 1.6; }
          table { width: 100%; border-collapse: collapse; margin: 25px 0; font-size: 14px; }
          th, td { border: 1px solid #333; padding: 8px 12px; text-align: left; }
          th { background: #f0f0f0; }
          .signatures { margin-top: 60px; display: flex; justify-content: space-between; font-size: 13px; }
          .sig-box { width: 45%; border-top: 1px solid #000; text-align: center; padding-top: 8px; }
        </style>
      </head>
      <body>
        <h1>Acta Oficial de Escrutinio y Resultados Electorales</h1>
        <div class="meta">
          <p><strong>Votación:</strong> ${this.escapeHtml(poll.title)}</p>
          <p><strong>Ámbito / Categoría:</strong> ${this.escapeHtml(poll.category || 'General')}</p>
          <p><strong>Fecha de Expedición:</strong> ${new Date().toLocaleString()}</p>
          <p><strong>Garantía Técnica:</strong> Sistema de Urna Ciega Criptográfica con Token de Un Solo Uso (Voto Secreto).</p>
        </div>

        <h3>Datos del Censo y Participación</h3>
        <table>
          <tr><th>Censo de Votantes Acreditados</th><td>${totalCensus} personas</td></tr>
          <tr><th>Votos Totales Depositados en Urna</th><td>${totalVotes} papeletas</td></tr>
          <tr><th>Votos en Blanco / Abstenciones</th><td>${blankVotes}</td></tr>
          <tr><th>Porcentaje de Participación</th><td>${turnout}%</td></tr>
          <tr><th>Quórum Mínimo Requerido</th><td>${poll.rules.quorumPercent || 0}% (${turnout >= (poll.rules.quorumPercent || 0) ? 'ALCANZADO' : 'NO ALCANZADO'})</td></tr>
        </table>

        <h3>Escrutinio por Opción</h3>
        <table>
          <thead><tr><th>Opción / Candidatura</th><th>Votos Obtenidos</th><th>Porcentaje</th></tr></thead>
          <tbody>${breakdownHtml}</tbody>
        </table>

        <div class="signatures">
          <div class="sig-box">Presidente / Moderador de la Mesa</div>
          <div class="sig-box">Secretario / Interventor de Escrutinio</div>
        </div>
      </body>
      </html>
    `);
    printWindow.document.close();
    printWindow.focus();
    setTimeout(() => {
      printWindow.print();
    }, 500);
  }

  // ===========================================================================
  // REAL-TIME MOBILE & P2P VOTING (PeerJS Serverless)
  // ===========================================================================

  initPeerRealtime() {
    if (!window.Peer) return;

    try {
      // Connect to public PeerJS cloud broker (free, no server setup needed)
      this.peer = new Peer({
        debug: 1
      });

      this.peer.on('open', (id) => {
        const roomEl = document.getElementById('p2pRoomCode');
        if (roomEl) roomEl.textContent = id;
        const connText = document.getElementById('connectionStatusText');
        if (connText) connText.textContent = 'En Vivo P2P Conectado';
      });

      this.peer.on('connection', (conn) => {
        this.peerConnections.push(conn);
        this.updatePeersCount();

        conn.on('data', (data) => {
          this.handleIncomingPeerMessage(conn, data);
        });

        conn.on('close', () => {
          this.peerConnections = this.peerConnections.filter(c => c !== conn);
          this.updatePeersCount();
        });
      });

      this.peer.on('error', (err) => {
        console.warn('PeerJS notice:', err);
      });
    } catch (e) {
      console.warn('Realtime P2P initialization skipped:', e);
    }
  }

  updatePeersCount() {
    const el = document.getElementById('p2pPeersCount');
    if (el) el.textContent = this.peerConnections.length;
  }

  handleIncomingPeerMessage(conn, data) {
    if (!data || !data.type) return;

    // Handle vote cast from a mobile peer
    if (data.type === 'PEER_CAST_VOTE') {
      const { pollId, token, selections } = data;
      const poll = this.polls.find(p => p.id === pollId);
      if (!poll || poll.status !== 'active') {
        conn.send({ type: 'VOTE_ERROR', error: 'Votación cerrada o no encontrada' });
        return;
      }

      const tokens = Storage.getTokens(pollId);
      const tokenRec = tokens.find(t => t.token === token);
      if (!tokenRec || tokenRec.status === 'used') {
        conn.send({ type: 'VOTE_ERROR', error: 'Código de votación inválido o ya consumido' });
        return;
      }

      // Quench token
      tokenRec.status = 'used';
      tokenRec.usedAt = new Date().toISOString();
      Storage.saveTokens(pollId, tokens);

      // Generate anonymous receipt & ballot
      const timestamp = new Date().toISOString();
      CryptoUtils.sha256(`${pollId}:${token}:${timestamp}:${Math.random()}`).then(receiptHash => {
        const ballots = Storage.getBallots(pollId);
        ballots.push({
          id: CryptoUtils.uuid(),
          pollId: pollId,
          selections: selections,
          castAt: timestamp,
          receiptHash: receiptHash
        });
        Storage.saveBallots(pollId, ballots);

        conn.send({ type: 'VOTE_SUCCESS', receiptHash, timestamp });

        // Update admin visuals live
        if (this.currentView === 'admin') this.renderAdminView();
        if (this.currentView === 'results') this.renderResultsView();
        this.showToast('¡Nuevo voto depositado desde un teléfono móvil!', 'info');
      });
    }
  }

  broadcastVoteP2P(data) {
    this.peerConnections.forEach(conn => {
      if (conn.open) {
        conn.send({ type: 'VOTE_BROADCAST', ...data });
      }
    });
  }

  renderQRCodeProjector() {
    if (!this.activePoll) return;
    const qrContainer = document.getElementById('qrcodeProjector');
    if (!qrContainer || !window.QRCode) return;

    qrContainer.innerHTML = '';
    const currentBaseUrl = window.location.origin + window.location.pathname;
    const voteUrl = `${currentBaseUrl}?poll=${this.activePoll.id}`;

    document.getElementById('shareablePollUrl').value = voteUrl;

    new QRCode(qrContainer, {
      text: voteUrl,
      width: 200,
      height: 200,
      colorDark: '#0f172a',
      colorLight: '#ffffff',
      correctLevel: QRCode.CorrectLevel.M
    });
  }

  copyShareableUrl() {
    const inp = document.getElementById('shareablePollUrl');
    this.copyText(inp.value, 'Enlace de votación copiado al portapapeles');
  }

  // ===========================================================================
  // UI HELPERS & MODALS
  // ===========================================================================

  renderHomePolls() {
    const container = document.getElementById('pollsListContainer');
    if (!container) return;
    container.innerHTML = '';

    if (this.polls.length === 0) {
      container.innerHTML = `
        <div class="col-span-full py-12 text-center space-y-3">
          <i data-lucide="inbox" class="w-10 h-10 mx-auto text-slate-300"></i>
          <p class="text-slate-500 font-medium text-sm">Aún no hay votaciones creadas.</p>
          <button onclick="app.openNewPollModal()" class="px-4 py-2 bg-emerald-600 text-white font-bold text-xs rounded-xl hover:bg-emerald-700">Crear la primera votación</button>
        </div>
      `;
      return;
    }

    this.polls.forEach(poll => {
      const tokens = Storage.getTokens(poll.id);
      const ballots = Storage.getBallots(poll.id);
      const turnout = tokens.length > 0 ? Math.round((ballots.length / tokens.length) * 100) : 0;

      const card = document.createElement('div');
      card.className = 'bg-white p-5 rounded-2xl border border-slate-200 hover:border-slate-300 hover:shadow-md transition space-y-4 flex flex-col justify-between';
      card.innerHTML = `
        <div class="space-y-2">
          <div class="flex items-center justify-between text-xs">
            <span class="px-2.5 py-0.5 rounded-full font-bold uppercase tracking-wider ${poll.status === 'active' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}">
              ${poll.status === 'active' ? '🟢 Abierta' : '⚪ Cerrada'}
            </span>
            <span class="text-slate-400 font-mono text-[11px]">${poll.options.length} opciones</span>
          </div>
          <h3 class="font-extrabold text-base text-slate-900 leading-snug line-clamp-2">${this.escapeHtml(poll.title)}</h3>
          <p class="text-xs text-slate-500 line-clamp-2">${this.escapeHtml(poll.description || 'Sin descripción adicional')}</p>
        </div>

        <div class="pt-3 border-t border-slate-100 space-y-3">
          <div class="flex items-center justify-between text-xs text-slate-600 font-mono">
            <span>Participación: <strong>${turnout}%</strong></span>
            <span>${ballots.length} / ${tokens.length} votos</span>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <button onclick="app.selectAndNavigate('${poll.id}', 'voter')" class="py-2 px-3 rounded-xl font-bold text-xs bg-emerald-600 hover:bg-emerald-700 text-white flex items-center justify-center space-x-1">
              <i data-lucide="check" class="w-3.5 h-3.5"></i>
              <span>Votar</span>
            </button>
            <button onclick="app.selectAndNavigate('${poll.id}', 'admin')" class="py-2 px-3 rounded-xl font-bold text-xs bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center space-x-1">
              <i data-lucide="sliders" class="w-3.5 h-3.5"></i>
              <span>Gestionar</span>
            </button>
          </div>
        </div>
      `;
      container.appendChild(card);
    });

    if (window.lucide) lucide.createIcons();
  }

  selectAndNavigate(pollId, targetView) {
    this.switchActivePoll(pollId);
    this.navigate(targetView);
  }

  openModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) {
      modal.classList.remove('hidden');
      if (window.lucide) lucide.createIcons();
    }
  }

  closeModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) modal.classList.add('hidden');
  }

  copyText(text, successMsg) {
    navigator.clipboard.writeText(text).then(() => {
      this.showToast(successMsg || 'Copiado al portapapeles', 'success');
    }).catch(() => {
      this.showToast('Selecciona y copia manualmente', 'info');
    });
  }

  showToast(message, type = 'info') {
    const container = document.getElementById('toastContainer');
    if (!container) return;

    const toast = document.createElement('div');
    const colors = {
      success: 'bg-emerald-900/90 text-white border-emerald-700',
      warning: 'bg-amber-900/90 text-white border-amber-700',
      info: 'bg-slate-900/90 text-white border-slate-700'
    };

    toast.className = `px-4 py-3 rounded-xl shadow-xl text-xs font-semibold flex items-center space-x-2 border pointer-events-auto backdrop-blur-md animate-scaleIn ${colors[type] || colors.info}`;
    toast.innerHTML = `
      <i data-lucide="${type === 'success' ? 'check-circle' : 'info'}" class="w-4 h-4 flex-shrink-0"></i>
      <span>${this.escapeHtml(message)}</span>
    `;

    container.appendChild(toast);
    if (window.lucide) lucide.createIcons();

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 0.3s ease';
      setTimeout(() => toast.remove(), 300);
    }, 3200);
  }

  escapeHtml(str) {
    if (!str) return '';
    return str.replace(/&/g, '&amp;')
              .replace(/</g, '&lt;')
              .replace(/>/g, '&gt;')
              .replace(/"/g, '&quot;')
              .replace(/'/g, '&#039;');
  }
}

// Global initialization
let app = null;
window.addEventListener('DOMContentLoaded', () => {
  app = new VotingApp();
});
