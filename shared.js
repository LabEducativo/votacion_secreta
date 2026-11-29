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

// Clean up any old demo poll if present
(function cleanDemoPoll() {
  try {
    const polls = Storage.getPolls();
    const filtered = polls.filter(p => p.id !== 'asamblea-scouts-aragon-2026' && p.id !== 'demo-votacion-2026');
    if (filtered.length !== polls.length) {
      Storage.savePolls(filtered);
      localStorage.removeItem('vs_tokens_asamblea-scouts-aragon-2026');
      localStorage.removeItem('vs_ballots_asamblea-scouts-aragon-2026');
      localStorage.removeItem('vs_tokens_demo-votacion-2026');
      localStorage.removeItem('vs_ballots_demo-votacion-2026');
    }
  } catch (e) {}
})();
