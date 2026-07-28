/**
 * MockPaymentAPI
 * -----------------------------------------------------------------
 * Stands in for the real backend described in the architecture:
 *   POST /api/save-card
 *   GET  /api/saved-cards/:customerId
 *   POST /api/charge
 *   POST /api/verify-otp
 *   POST /api/analytics/event
 *
 * Every method here has the exact same name + shape as the real
 * fetch() call will have. When the backend is ready, replace the
 * body of each method with a fetch() and nothing else in the widget
 * needs to change. Data persists in localStorage so the "returning
 * customer" demo survives a page reload.
 *
 * IMPORTANT: this mock never stores a raw card number — it strips
 * everything except last4 + brand before "storing" it, exactly like
 * the real vault should.
 */

const OTP_THRESHOLD = 5000; // amount above which OTP/3DS simulation triggers
const DEV_OTP_CODE = "123456"; // fixed code so demos are reliable

class MockPaymentAPI {
  constructor() {
    this._delay = (ms = 500) => new Promise((res) => setTimeout(res, ms));
  }

  _readTokens(customerId) {
    const raw = localStorage.getItem(`scw_tokens_${customerId}`);
    return raw ? JSON.parse(raw) : [];
  }

  _writeTokens(customerId, tokens) {
    localStorage.setItem(`scw_tokens_${customerId}`, JSON.stringify(tokens));
  }

  _detectBrand(cardNumber) {
    const first = cardNumber.trim()[0];
    if (first === "4") return "visa";
    if (first === "5") return "mastercard";
    return "card";
  }

  async getSavedCards(customerId) {
    await this._delay(350);
    return { cards: this._readTokens(customerId) };
  }

  async saveCard(customerId, { cardNumber, expiry, name }) {
    await this._delay(600);
    const clean = cardNumber.replace(/\s/g, "");
    const token = {
      token: "tok_" + Math.random().toString(36).slice(2, 12),
      last4: clean.slice(-4),
      brand: this._detectBrand(clean),
      name,
      expiry,
      created_at: new Date().toISOString(),
    };
    const tokens = this._readTokens(customerId);
    tokens.unshift(token);
    this._writeTokens(customerId, tokens);
    return { token };
  }

  async charge(customerId, { token, amount }) {
    await this._delay(700);
    const requiresOtp = amount >= OTP_THRESHOLD;
    return {
      transaction_id: "txn_" + Math.random().toString(36).slice(2, 10),
      requires_otp: requiresOtp,
      status: requiresOtp ? "pending_otp" : "success",
    };
  }

  async verifyOtp(transactionId, code) {
    await this._delay(900);
    const ok = code === DEV_OTP_CODE;
    return { status: ok ? "success" : "failed", transaction_id: transactionId };
  }

  async logEvent(event, payload) {
    // Fire-and-forget, mirrors POST /api/analytics/event
    const key = "scw_analytics_events";
    const events = JSON.parse(localStorage.getItem(key) || "[]");
    events.push({ event, payload, ts: Date.now() });
    localStorage.setItem(key, JSON.stringify(events));
    window.dispatchEvent(new CustomEvent("scw:analytics", { detail: { event, payload } }));
  }
}

window.MockPaymentAPI = MockPaymentAPI;
window.SCW_OTP_THRESHOLD = OTP_THRESHOLD;
window.SCW_DEV_OTP_CODE = DEV_OTP_CODE;
