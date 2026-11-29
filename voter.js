/**
 * VotoSecreto - Scouts de Aragón
 * Logic for Voter Portal (index.html)
 * Multi-device Cross-Browser Voting Engine (P2P WebRTC + Central API + LocalStorage)
 */

class VoterPortal {
  constructor() {
    this.poll = null;
    this.activeToken = null;
    this.hubId = null;
    this.pollId = null;
    this.peer = null;
    this.hubConn = null;
    this.isHubConnected = false;
    this.backendApi = null; // 'api.php' or '/api/' if available

    this.init();
  }

  async init() {
    if (window.lucide) lucide.createIcons();

    const urlParams = new URLSearchParams(window.location.search);
    this.hubId = urlParams.get('hub');
    this.pollId = urlParams.get('poll');
    const tokenParam = urlParams.get('token');

    // Detect if a local backend API is running (PHP or PowerShell server)
    await this.detectBackendApi();

    // If hubId is present (scanned from Admin QR or link), connect P2P via WebRTC
    if (this.hubId && window.Peer) {
      this.initPeerConnection();
    } else if (this.backendApi && this.pollId) {
      this.fetchPollFromBackend(this.pollId);
    } else {
      // Local check
      const polls = Storage.getPolls();
      if (this.pollId) {
        this.poll = polls.find(p => p.id === this.pollId);
      } else if (polls.length > 0) {
        this.poll = polls[0];
      }
    }

    // Listen for changes from Admin tab in the same browser
    window.addEventListener('storage', (e) => {
      if (e.key === 'vs_polls') {
        const polls = Storage.getPolls();
        const updated = this.pollId
          ? polls.find(p => p.id === this.pollId)
          : (this.poll ? polls.find(p => p.id === this.poll.id) : polls[0]);
        if (updated) {
          this.poll = updated;
          const ballotBox = document.getElementById('step-ballot');
          if (ballotBox && !ballotBox.classList.contains('hidden')) {
            this.renderBallot();
          }
        }
      }
    });

    if (tokenParam) {
      const input = document.getElementById('voterTokenInput');
      if (input) input.value = tokenParam.trim().toUpperCase();
      setTimeout(() => this.validateToken(), 500);
    }
  }

  async detectBackendApi() {
    const endpoints = ['api.php', '/api/'];
    for (const ep of endpoints) {
      try {
        const res = await fetch(`${ep}?action=get_polls`, { method: 'GET', cache: 'no-cache' });
        if (res.ok) {
          const json = await res.json();
          if (json && json.success) {
            this.backendApi = ep;
            break;
          }
        }
      } catch (e) {}
    }
  }

  async fetchPollFromBackend(pollId) {
    if (!this.backendApi) return;
    try {
      const res = await fetch(`${this.backendApi}?action=get_poll_data&pollId=${pollId}`);
      if (res.ok) {
        const json = await res.json();
        if (json && json.success && json.poll) {
          this.poll = json.poll;
        }
      }
    } catch (e) {}
  }

  // ===========================================================================
  // P2P WEBRTC CONNECTION TO ADMIN HUB
  // ===========================================================================

  initPeerConnection() {
    this.showFeedback('Conectando con la urna de la mesa electoral...', 'info');

    try {
      this.peer = new Peer({ debug: 1 });

      this.peer.on('open', myId => {
        // Connect to Admin Hub
        this.hubConn = this.peer.connect(this.hubId, { reliable: true });

        this.hubConn.on('open', () => {
          this.isHubConnected = true;
          this.showFeedback('⚜️ Conectado a la urna oficial de Scouts de Aragón.', 'success');
          // Request poll data
          this.hubConn.send({ type: 'GET_POLL', pollId: this.pollId });
        });

        this.hubConn.on('data', data => this.handleHubData(data));

        this.hubConn.on('close', () => {
          this.isHubConnected = false;
        });

        this.hubConn.on('error', err => {
          console.warn('P2P connection error', err);
        });
      });

      this.peer.on('error', err => {
        console.warn('Peer error', err);
        // Fallback to backend or local
      });
    } catch (e) {
      console.warn('PeerJS init failed', e);
    }
  }

  handleHubData(data) {
    if (!data || !data.type) return;

    if (data.type === 'POLL_DATA' || data.type === 'POLL_UPDATED') {
      if (data.poll) {
        this.poll = data.poll;
        const ballotBox = document.getElementById('step-ballot');
        if (ballotBox && !ballotBox.classList.contains('hidden')) {
          this.renderBallot();
        }
      }
      return;
    }

    if (data.type === 'VERIFY_RESULT') {
      if (data.success && data.poll) {
        this.poll = data.poll;
        this.activeToken = data.token;
        this.showFeedback('✅ Código acreditado. Abriendo papeleta secreta...', 'success');
        setTimeout(() => this.renderBallot(), 400);
      } else {
        this.showFeedback(`❌ ${data.error || 'Código no válido o ya consumido.'}`, 'error');
      }
      return;
    }

    if (data.type === 'VOTE_SUCCESS') {
      this.onVoteSuccess(data.receiptHash, data.timestamp);
      return;
    }

    if (data.type === 'VOTE_ERROR') {
      alert(`Error al depositar el voto: ${data.error}`);
    }
  }

  // ===========================================================================
  // TOKEN VALIDATION (Cross-Browser Multi-Device)
  // ===========================================================================

  async pasteToken() {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        document.getElementById('voterTokenInput').value = text.trim().toUpperCase();
        this.validateToken();
      }
    } catch (e) {
      this.showFeedback('Pega el código manualmente en la casilla.', 'info');
    }
  }

  async validateToken() {
    const input = document.getElementById('voterTokenInput');
    const tokenVal = input ? input.value.trim().toUpperCase() : '';

    if (!tokenVal) {
      this.showFeedback('Por favor introduce el código de votación recibido.', 'error');
      return;
    }

    this.showFeedback('Comprobando código en el padrón electoral...', 'info');

    // 1. If connected to Admin via P2P Hub (WebRTC)
    if (this.isHubConnected && this.hubConn && this.hubConn.open) {
      this.hubConn.send({
        type: 'VERIFY_TOKEN',
        pollId: this.pollId,
        token: tokenVal
      });
      return;
    }

    // 2. If Backend API is available (server.ps1 or api.php)
    if (this.backendApi) {
      try {
        const res = await fetch(`${this.backendApi}?action=verify_token&token=${encodeURIComponent(tokenVal)}`);
        if (res.ok) {
          const json = await res.json();
          if (json.success && json.poll) {
            this.poll = json.poll;
            this.activeToken = json.token;
            this.showFeedback('✅ Código acreditado. Abriendo papeleta...', 'success');
            setTimeout(() => this.renderBallot(), 400);
            return;
          } else {
            this.showFeedback(`❌ ${json.error || 'Código no encontrado en el padrón.'}`, 'error');
            return;
          }
        }
      } catch (e) {}
    }

    // 3. Fallback: LocalStorage check (same browser)
    const polls = Storage.getPolls();
    let matchingPoll = null;
    let foundToken = null;

    for (const p of polls) {
      const tokens = Storage.getTokens(p.id);
      const match = tokens.find(t => t.token === tokenVal);
      if (match) {
        matchingPoll = p;
        foundToken = match;
        break;
      }
    }

    if (!foundToken) {
      this.showFeedback('❌ Código no reconocido en el padrón electoral.', 'error');
      return;
    }

    if (foundToken.status === 'used') {
      const dateText = foundToken.usedAt ? new Date(foundToken.usedAt).toLocaleTimeString() : '';
      this.showFeedback(`⚠️ Este código ya fue consumido${dateText ? ' a las ' + dateText : ''}. Cada delegado solo puede votar una vez.`, 'error');
      return;
    }

    if (matchingPoll.status !== 'active') {
      this.showFeedback('🔒 La votación se encuentra cerrada temporalmente por la mesa electoral.', 'warning');
      return;
    }

    this.poll = matchingPoll;
    this.activeToken = foundToken.token;
    this.showFeedback('✅ Código acreditado. Abriendo papeleta secreta...', 'success');
    setTimeout(() => this.renderBallot(), 400);
  }

  // ===========================================================================
  // BALLOT INTERFACE
  // ===========================================================================

  renderBallot() {
    if (!this.poll) {
      this.showFeedback('Error: No se han podido cargar los datos de la votación.', 'error');
      return;
    }

    document.getElementById('step-auth').classList.add('hidden');
    document.getElementById('step-ballot').classList.remove('hidden');

    document.getElementById('ballotPollTitle').textContent = this.poll.title;
    document.getElementById('ballotPollCategory').textContent = this.poll.category || 'Asamblea Scouts de Aragón';
    document.getElementById('ballotPollDesc').textContent = this.poll.description || '';
    document.getElementById('ballotTokenDisplay').textContent = `Padrón: ${this.activeToken}`;

    const isMultiple = this.poll.rules.voteType === 'multiple';
    const max = this.poll.rules.maxSelections || 1;
    document.getElementById('ballotInstruction').textContent = isMultiple
      ? `Selecciona hasta un máximo de ${max} opciones:`
      : 'Selecciona una sola opción:';

    const container = document.getElementById('optionsContainer');
    container.innerHTML = '';

    this.poll.options.forEach(opt => {
      const label = document.createElement('label');
      label.className = 'ballot-option-card flex items-start space-x-3.5 p-4 rounded-2xl border-2 border-slate-200 hover:border-purple-300 cursor-pointer transition select-none bg-white';
      label.id = `card-${opt.id}`;

      const inputType = isMultiple ? 'checkbox' : 'radio';
      const inputName = isMultiple ? `opt_${opt.id}` : 'ballotChoiceRadio';

      label.innerHTML = `
        <input type="${inputType}" name="${inputName}" value="${opt.id}" onchange="voterApp.onSelectionChange()" class="mt-1 w-5 h-5 text-[#622599] focus:ring-purple-600 rounded">
        <div class="flex-1">
          <div class="flex items-center space-x-2">
            <span class="w-3.5 h-3.5 rounded-full flex-shrink-0" style="background-color: ${opt.color || '#622599'}"></span>
            <span class="font-extrabold text-slate-900 text-base leading-snug">${this.escape(opt.label)}</span>
          </div>
          ${opt.description ? `<p class="mt-1 text-xs text-slate-500">${this.escape(opt.description)}</p>` : ''}
        </div>
      `;
      container.appendChild(label);
    });

    const blankWrap = document.getElementById('blankVoteContainer');
    const isBlankAllowed = this.poll.rules && (this.poll.rules.allowBlank === true || this.poll.rules.allowBlank === 'true');
    if (isBlankAllowed) {
      blankWrap.classList.remove('hidden');
    } else {
      blankWrap.classList.add('hidden');
    }

    this.onSelectionChange();
    if (window.lucide) lucide.createIcons();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  onSelectionChange() {
    const isMultiple = this.poll.rules.voteType === 'multiple';
    const max = this.poll.rules.maxSelections || 1;
    const btn = document.getElementById('btnSubmitVote');

    let selected = [];

    if (isMultiple) {
      const checkboxes = document.querySelectorAll('#optionsContainer input[type="checkbox"]:checked');
      selected = Array.from(checkboxes).map(c => c.value);

      const blankRadio = document.querySelector('input[name="ballotChoiceRadio"]:checked');
      if (blankRadio && blankRadio.value === '__BLANK__') {
        checkboxes.forEach(c => c.checked = false);
        selected = ['__BLANK__'];
      }

      if (selected.length > max) {
        alert(`Has superado el máximo de ${max} opciones permitidas.`);
        return;
      }
    } else {
      const radio = document.querySelector('input[name="ballotChoiceRadio"]:checked');
      if (radio) selected = [radio.value];
    }

    document.querySelectorAll('.ballot-option-card').forEach(c => c.classList.remove('selected'));
    selected.forEach(val => {
      const card = document.getElementById(`card-${val}`);
      if (card) card.classList.add('selected');
    });

    if (selected.length > 0) {
      btn.disabled = false;
      btn.className = 'w-full py-4 px-6 rounded-2xl bg-[#622599] hover:bg-[#4a1575] active:scale-[0.99] text-white font-extrabold text-base shadow-lg shadow-purple-900/20 cursor-pointer flex items-center justify-center space-x-2 transition';
    } else {
      btn.disabled = true;
      btn.className = 'w-full py-4 px-6 rounded-2xl bg-slate-200 text-slate-400 font-extrabold text-base shadow-none cursor-not-allowed flex items-center justify-center space-x-2 transition';
    }
  }

  async submitVote() {
    if (!this.poll || !this.activeToken) return;

    let selected = [];
    if (this.poll.rules.voteType === 'multiple') {
      const checkboxes = document.querySelectorAll('#optionsContainer input[type="checkbox"]:checked');
      selected = Array.from(checkboxes).map(c => c.value);
    }
    const blankRadio = document.querySelector('input[name="ballotChoiceRadio"]:checked');
    if (blankRadio && blankRadio.value === '__BLANK__') {
      selected = ['__BLANK__'];
    } else if (this.poll.rules.voteType !== 'multiple') {
      const radio = document.querySelector('input[name="ballotChoiceRadio"]:checked');
      if (radio) selected = [radio.value];
    }

    if (selected.length === 0) {
      alert('Debes elegir una opción antes de depositar el voto.');
      return;
    }

    const confirmModal = confirm(
      '¿Deseas confirmar y depositar definitivamente tu voto en la urna?\n\n' +
      '⚜️ Tu código de votación se anulará en este instante para impedir el doble voto.\n' +
      '🔒 Tu elección se guardará en la urna de forma 100% secreta y desvinculada de tu identidad.'
    );

    if (!confirmModal) return;

    // 1. Submit via P2P Hub to Admin
    if (this.isHubConnected && this.hubConn && this.hubConn.open) {
      this.hubConn.send({
        type: 'PEER_CAST_VOTE',
        pollId: this.poll.id,
        token: this.activeToken,
        selections: selected
      });
      return;
    }

    // 2. Submit via Backend API
    if (this.backendApi) {
      try {
        const res = await fetch(`${this.backendApi}?action=cast_vote`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            pollId: this.poll.id,
            token: this.activeToken,
            selections: selected
          })
        });
        if (res.ok) {
          const json = await res.json();
          if (json.success) {
            this.onVoteSuccess(json.receiptHash, json.timestamp);
            return;
          } else {
            alert(`Error: ${json.error}`);
            return;
          }
        }
      } catch (e) {}
    }

    // 3. Submit locally (if same browser)
    const tokens = Storage.getTokens(this.poll.id);
    const tokenRec = tokens.find(t => t.token === this.activeToken);
    if (!tokenRec || tokenRec.status === 'used') {
      alert('Este código ya fue consumido anteriormente.');
      window.location.reload();
      return;
    }

    tokenRec.status = 'used';
    tokenRec.usedAt = new Date().toISOString();
    Storage.saveTokens(this.poll.id, tokens);

    const timestamp = new Date().toISOString();
    const receiptHash = await CryptoUtils.sha256(`${this.poll.id}:${this.activeToken}:${timestamp}:${Math.random()}`);

    const ballots = Storage.getBallots(this.poll.id);
    ballots.push({
      id: CryptoUtils.uuid(),
      pollId: this.poll.id,
      selections: selected,
      castAt: timestamp,
      receiptHash: receiptHash
    });
    Storage.saveBallots(this.poll.id, ballots);

    this.onVoteSuccess(receiptHash, timestamp);
  }

  onVoteSuccess(receiptHash, timestamp) {
    const cardEl = document.getElementById('step-ballot');
    cardEl.classList.add('ballot-dropping');

    setTimeout(() => {
      cardEl.classList.remove('ballot-dropping');
      cardEl.classList.add('hidden');

      const successEl = document.getElementById('step-success');
      successEl.classList.remove('hidden');

      document.getElementById('receiptHashText').textContent = receiptHash;
      document.getElementById('receiptTimeText').textContent = new Date(timestamp).toLocaleTimeString();

      if (window.confetti) {
        confetti({
          particleCount: 100,
          spread: 80,
          origin: { y: 0.6 }
        });
      }
    }, 700);
  }

  copyReceipt() {
    const text = document.getElementById('receiptHashText').textContent;
    navigator.clipboard.writeText(text).then(() => {
      alert('Recibo de voto copiado al portapapeles');
    });
  }

  resetPortal() {
    window.location.href = window.location.pathname;
  }

  showFeedback(msg, type) {
    const el = document.getElementById('tokenFeedbackMsg');
    if (!el) return;
    el.textContent = msg;
    const colors = {
      error: 'text-rose-600 font-bold',
      warning: 'text-amber-700 font-bold',
      success: 'text-emerald-700 font-bold',
      info: 'text-slate-600 font-medium'
    };
    el.className = `mt-2 text-xs text-center ${colors[type] || colors.info}`;
  }

  escape(str) {
    if (!str) return '';
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
}

let voterApp = null;
window.addEventListener('DOMContentLoaded', () => {
  voterApp = new VoterPortal();
});
