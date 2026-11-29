/**
 * VotoSecreto - Scouts de Aragón
 * Shared Storage, Cryptography and Models
 */

const SCOUTS_PURPLE = '#622599';
const SCOUTS_PURPLE_DARK = '#4a1575';
const SCOUTS_PURPLE_LIGHT = '#7c38b8';
const SCOUTS_GOLD = '#f59e0b';

const CryptoUtils = {
  // Generate random short alphanumeric token (e.g. "SA-8492-XQ")
  generateTokenCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let part1 = '';
    let part2 = '';
    const array = new Uint8Array(8);
    window.crypto.getRandomValues(array);
    for (let i = 0; i < 4; i++) {
      part1 += chars[array[i] % chars.length];
      part2 += chars[array[i + 4] % chars.length];
    }
    return `SA-${part1}-${part2}`;
  },

  async sha256(message) {
    const msgBuffer = new TextEncoder().encode(message);
    const hashBuffer = await crypto.subtle.digest('SHA-256', msgBuffer);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
  },

  uuid() {
    if (crypto.randomUUID) return crypto.randomUUID();
    return 'id-' + Math.random().toString(36).substring(2, 9) + '-' + Date.now().toString(36);
  }
};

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

  // URNA CIEGA: Ballot Box
  // Disassociated storage: No tokens, user names or IP addresses are stored here!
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
  },

  getAdminPin() {
    return localStorage.getItem('vs_admin_pin') || 'scouts2026';
  },

  setAdminPin(newPin) {
    localStorage.setItem('vs_admin_pin', newPin);
  }
};

// Seed demo poll for Scouts de Aragón if none exists
(function initDefaultScoutsPoll() {
  const polls = Storage.getPolls();
  if (polls.length === 0) {
    const demoId = 'asamblea-scouts-aragon-2026';
    const defaultPoll = {
      id: demoId,
      title: 'Asamblea General Ordinaria · Elección del Consejo Asociativo y Plan Trienal',
      description: 'Votación secreta de delegados de Grupos Scouts de Aragón para la ratificación del Plan Trienal y los cargos del Consejo Asociativo.',
      category: 'Asamblea General Scouts de Aragón',
      status: 'active',
      createdAt: new Date().toISOString(),
      closedAt: null,
      rules: {
        voteType: 'single',
        maxSelections: 1,
        allowBlank: true,
        visibility: 'blind', // blind until moderator closes
        quorumPercent: 50,
        majorityRequired: 'absolute'
      },
      options: [
        { id: 'opt-scout-1', label: 'Candidatura Unitaria · Equipo Kraal y Plan Trienal', description: 'Aprobación del proyecto marco asociativo y renovación de coordinaciones.', color: '#622599' },
        { id: 'opt-scout-2', label: 'Candidatura Alternativa · Impulso de Nuevos Grupos', description: 'Enfoque centrado en la expansión territorial en Huesca y Teruel.', color: '#16a34a' },
        { id: 'opt-scout-3', label: 'En contra (Rechazo y convocatoria extraordinaria)', description: 'Devolución de la propuesta para nueva redacción.', color: '#dc2626' }
      ]
    };

    const tokens = [];
    for (let i = 0; i < 20; i++) {
      tokens.push({
        token: CryptoUtils.generateTokenCode(),
        pollId: demoId,
        status: i < 7 ? 'used' : 'unused',
        usedAt: i < 7 ? new Date(Date.now() - (7 - i) * 600000).toISOString() : null,
        label: `Delegado Grupo Scout #${i + 1}`
      });
    }

    const ballots = [
      { id: CryptoUtils.uuid(), pollId: demoId, selections: ['opt-scout-1'], castAt: new Date(Date.now() - 6 * 600000).toISOString(), receiptHash: '8b7f3d2e1a90c4b5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9' },
      { id: CryptoUtils.uuid(), pollId: demoId, selections: ['opt-scout-1'], castAt: new Date(Date.now() - 5 * 600000).toISOString(), receiptHash: '1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b' },
      { id: CryptoUtils.uuid(), pollId: demoId, selections: ['opt-scout-1'], castAt: new Date(Date.now() - 4 * 600000).toISOString(), receiptHash: 'f0e1d2c3b4a5968778695a4b3c2d1e0ff0e1d2c3b4a5968778695a4b3c2d1e0f' },
      { id: CryptoUtils.uuid(), pollId: demoId, selections: ['opt-scout-2'], castAt: new Date(Date.now() - 3 * 600000).toISOString(), receiptHash: '4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e' },
      { id: CryptoUtils.uuid(), pollId: demoId, selections: ['opt-scout-1'], castAt: new Date(Date.now() - 2 * 600000).toISOString(), receiptHash: '7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b' },
      { id: CryptoUtils.uuid(), pollId: demoId, selections: ['opt-scout-2'], castAt: new Date(Date.now() - 1 * 600000).toISOString(), receiptHash: 'c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d1' },
      { id: CryptoUtils.uuid(), pollId: demoId, selections: ['__BLANK__'], castAt: new Date().toISOString(), receiptHash: 'e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d1e2f3' }
    ];

    Storage.savePolls([defaultPoll]);
    Storage.saveTokens(demoId, tokens);
    Storage.saveBallots(demoId, ballots);
  }
})();
