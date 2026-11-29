/**
 * VotoSecreto - Scouts de Aragón
 * Logic for Voter Portal (index.html)
 * Strictly client-side voter interface with zero administrative capabilities
 */

class VoterPortal {
  constructor() {
    this.poll = null;
    this.activeToken = null;
    this.init();
  }

  init() {
    if (window.lucide) lucide.createIcons();

    // Check if URL has pre-filled poll and token
    const urlParams = new URLSearchParams(window.location.search);
    const tokenParam = urlParams.get('token');
    const pollParam = urlParams.get('poll');

    if (tokenParam) {
      const input = document.getElementById('voterTokenInput');
      if (input) input.value = tokenParam.trim().toUpperCase();
      this.validateToken();
    }
  }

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

  validateToken() {
    const input = document.getElementById('voterTokenInput');
    const tokenVal = input ? input.value.trim().toUpperCase() : '';
    const feedback = document.getElementById('tokenFeedbackMsg');

    if (!tokenVal) {
      this.showFeedback('Por favor introduce el código de votación recibido.', 'error');
      return;
    }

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
      this.showFeedback('❌ Código no válido o no encontrado en el padrón.', 'error');
      return;
    }

    if (foundToken.status === 'used') {
      const dateText = foundToken.usedAt ? new Date(foundToken.usedAt).toLocaleTimeString() : '';
      this.showFeedback(`⚠️ Este código ya fue utilizado${dateText ? ' a las ' + dateText : ''}. Cada código solo permite un único voto secreto.`, 'error');
      return;
    }

    if (matchingPoll.status !== 'active') {
      this.showFeedback('🔒 La votación se encuentra cerrada temporalmente por la mesa electoral.', 'warning');
      return;
    }

    // Success: prepare ballot
    this.poll = matchingPoll;
    this.activeToken = foundToken.token;
    this.showFeedback('✅ Código acreditado. Abriendo papeleta secreta...', 'success');

    setTimeout(() => {
      this.renderBallot();
    }, 400);
  }

  renderBallot() {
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
        <input type="${inputType}" name="${inputName}" value="${opt.id}" onchange="voterApp.onSelectionChange()" class="mt-1 w-5 h-5 text-purple-700 focus:ring-purple-600 rounded">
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

    // Blank vote wrapper
    const blankWrap = document.getElementById('blankVoteContainer');
    if (this.poll.rules.allowBlank) {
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

    // Highlight styles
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

    // Invalidate token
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

    // Cryptographic Blind Ballot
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

    // Drop animation & show success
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
