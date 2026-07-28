/**
 * CheckoutWidget
 * -----------------------------------------------------------------
 * Embeddable one-click checkout component.
 *
 * Usage (from any host storefront page):
 *
 *   <div id="checkout-widget"></div>
 *   <script src="mock-api.js"></script>
 *   <script src="checkout-widget.js"></script>
 *   <script>
 *     const widget = new CheckoutWidget({
 *       mountSelector: '#checkout-widget',
 *       customerId: 'cust_demo_1',
 *       amount: 2499,          // in smallest currency unit's display form, e.g. rupees
 *       currency: '₹',
 *       onSuccess: (txn) => console.log('paid', txn),
 *     });
 *     widget.mount();
 *   </script>
 *
 * Swap-to-real-backend note: this file only ever calls methods on
 * `this.api` (a MockPaymentAPI instance). Point `this.api` at a thin
 * wrapper around fetch() with the same method names and this file
 * does not need to change.
 */

class CheckoutWidget {
  constructor(opts) {
    this.opts = Object.assign(
      {
        mountSelector: "#checkout-widget",
        customerId: "guest",
        amount: 0,
        currency: "₹",
        onSuccess: () => {},
      },
      opts
    );
    this.api = new MockPaymentAPI();
    this.state = {
      view: "loading", // loading | one-click | new-card | otp | success | error
      savedCards: [],
      selectedToken: null,
      pendingTransactionId: null,
      sessionStart: Date.now(),
    };
    this._trackedShown = false;
  }

  async mount() {
    this.root = document.querySelector(this.opts.mountSelector);
    if (!this.root) throw new Error("CheckoutWidget: mount point not found");
    this.root.classList.add("scw-root");
    this._renderLoading();

    this._track("checkout_started", { customerId: this.opts.customerId, amount: this.opts.amount });

    const { cards } = await this.api.getSavedCards(this.opts.customerId);
    this.state.savedCards = cards;

    if (cards.length > 0) {
      this.state.view = "one-click";
      this.state.selectedToken = cards[0].token;
      this._track("one_click_shown", { savedCardCount: cards.length });
    } else {
      this.state.view = "new-card";
      this._track("card_form_shown", {});
    }
    this._render();
  }

  // ---------- rendering ----------

  _renderLoading() {
    this.root.innerHTML = `<div class="scw-card"><div class="scw-status">
      <div class="scw-status-icon">…</div>
      <div class="scw-status-sub">Loading checkout…</div>
    </div></div>`;
  }

  _render() {
    const { view } = this.state;
    if (view === "one-click") return this._renderOneClick();
    if (view === "new-card") return this._renderNewCard();
    if (view === "otp") return this._renderOtp();
    if (view === "success") return this._renderSuccess();
    if (view === "error") return this._renderError();
  }

  _header() {
    return `
      <div class="scw-header">
        <p class="scw-title">Checkout</p>
        <span class="scw-lock">🔒 Secured</span>
      </div>
      <div class="scw-amount" style="margin-bottom:16px;">${this.opts.currency}${this.opts.amount.toLocaleString()}</div>
    `;
  }

  _renderOneClick() {
    const card = this.state.savedCards.find((c) => c.token === this.state.selectedToken) || this.state.savedCards[0];
    const brandClass = card.brand === "visa" ? "scw-visa" : card.brand === "mastercard" ? "scw-mastercard" : "";
    this.root.innerHTML = `
      <div class="scw-card">
        ${this._header()}
        <div class="scw-saved-card scw-selected" data-token="${card.token}">
          <div class="scw-brand-badge ${brandClass}">${card.brand.toUpperCase().slice(0, 4)}</div>
          <div class="scw-card-meta">
            <div class="scw-card-number">•••• •••• •••• ${card.last4}</div>
            <div class="scw-card-sub">${card.name} · Expires ${card.expiry}</div>
          </div>
        </div>
        <button class="scw-link-btn" id="scw-use-other">Use a different card</button>
        <button class="scw-pay-btn" id="scw-pay-btn" style="margin-top:16px;">
          <span class="scw-spinner"></span>
          <span class="scw-pay-label">Pay ${this.opts.currency}${this.opts.amount.toLocaleString()}</span>
        </button>
        <div class="scw-analytics-hint">One-click payment · saved card on file</div>
      </div>
    `;
    this.root.querySelector("#scw-use-other").onclick = () => {
      this._track("switch_to_new_card", {});
      this.state.view = "new-card";
      this._render();
    };
    this.root.querySelector("#scw-pay-btn").onclick = () => this._handleCharge(card.token);
  }

  _renderNewCard() {
    this.root.innerHTML = `
      <div class="scw-card">
        ${this._header()}
        <form id="scw-card-form" novalidate>
          <div class="scw-field">
            <label>Cardholder name</label>
            <input type="text" id="scw-name" placeholder="Name on card" autocomplete="cc-name" required />
            <div class="scw-field-error">Enter the name on your card</div>
          </div>
          <div class="scw-field">
            <label>Card number</label>
            <input type="text" id="scw-number" placeholder="1234 5678 9012 3456" inputmode="numeric" maxlength="19" autocomplete="cc-number" required />
            <div class="scw-field-error">Enter a valid 16-digit card number</div>
          </div>
          <div class="scw-row">
            <div class="scw-field">
              <label>Expiry</label>
              <input type="text" id="scw-expiry" placeholder="MM/YY" maxlength="5" autocomplete="cc-exp" required />
              <div class="scw-field-error">MM/YY</div>
            </div>
            <div class="scw-field">
              <label>CVC</label>
              <input type="text" id="scw-cvc" placeholder="123" inputmode="numeric" maxlength="4" autocomplete="cc-csc" required />
              <div class="scw-field-error">3-4 digits</div>
            </div>
          </div>
          <div class="scw-checkbox-row">
            <input type="checkbox" id="scw-save" checked />
            <label for="scw-save" style="margin:0;">Save this card for one-click payment next time</label>
          </div>
          <button type="submit" class="scw-pay-btn" id="scw-pay-btn">
            <span class="scw-spinner"></span>
            <span class="scw-pay-label">Pay ${this.opts.currency}${this.opts.amount.toLocaleString()}</span>
          </button>
        </form>
        <div class="scw-analytics-hint">Card details are tokenized — raw numbers are never stored</div>
      </div>
    `;

    const numberInput = this.root.querySelector("#scw-number");
    numberInput.addEventListener("input", (e) => {
      e.target.value = e.target.value.replace(/\D/g, "").replace(/(.{4})/g, "$1 ").trim();
    });
    const expiryInput = this.root.querySelector("#scw-expiry");
    expiryInput.addEventListener("input", (e) => {
      let v = e.target.value.replace(/\D/g, "");
      if (v.length >= 3) v = v.slice(0, 2) + "/" + v.slice(2, 4);
      e.target.value = v;
    });

    this.root.querySelector("#scw-card-form").onsubmit = (e) => {
      e.preventDefault();
      this._handleNewCardSubmit();
    };
  }

  _validateNewCardForm() {
    const name = this.root.querySelector("#scw-name");
    const number = this.root.querySelector("#scw-number");
    const expiry = this.root.querySelector("#scw-expiry");
    const cvc = this.root.querySelector("#scw-cvc");
    const fields = [
      { el: name, valid: name.value.trim().length > 1 },
      { el: number, valid: number.value.replace(/\s/g, "").length === 16 },
      { el: expiry, valid: /^\d{2}\/\d{2}$/.test(expiry.value) },
      { el: cvc, valid: cvc.value.length >= 3 },
    ];
    let allValid = true;
    fields.forEach(({ el, valid }) => {
      const errorEl = el.parentElement.querySelector(".scw-field-error");
      el.classList.toggle("scw-invalid", !valid);
      errorEl.classList.toggle("scw-show", !valid);
      if (!valid) allValid = false;
    });
    return allValid;
  }

  async _handleNewCardSubmit() {
    if (!this._validateNewCardForm()) {
      this._track("card_form_validation_failed", {});
      return;
    }
    const btn = this.root.querySelector("#scw-pay-btn");
    btn.disabled = true;
    btn.classList.add("scw-loading");

    const name = this.root.querySelector("#scw-name").value.trim();
    const cardNumber = this.root.querySelector("#scw-number").value;
    const expiry = this.root.querySelector("#scw-expiry").value;
    const shouldSave = this.root.querySelector("#scw-save").checked;

    let token = null;
    if (shouldSave) {
      const { token: newToken } = await this.api.saveCard(this.opts.customerId, { cardNumber, expiry, name });
      token = newToken.token;
      this._track("card_saved", { brand: newToken.brand });
    } else {
      token = "tok_oneoff_" + Math.random().toString(36).slice(2, 10);
    }
    this._handleCharge(token);
  }

  async _handleCharge(token) {
    const btn = this.root.querySelector("#scw-pay-btn");
    if (btn) {
      btn.disabled = true;
      btn.classList.add("scw-loading");
    }
    this._track("payment_attempted", { token, amount: this.opts.amount });

    const result = await this.api.charge(this.opts.customerId, { token, amount: this.opts.amount });

    if (result.requires_otp) {
      this.state.pendingTransactionId = result.transaction_id;
      this.state.view = "otp";
      this._track("otp_shown", { transactionId: result.transaction_id, amount: this.opts.amount });
      this._render();
      return;
    }
    this._track("payment_success", { transactionId: result.transaction_id });
    this.state.view = "success";
    this.state.lastTransactionId = result.transaction_id;
    this._render();
    this.opts.onSuccess(result);
  }

  _renderOtp() {
    this.root.innerHTML = `
      <div class="scw-card">
        <div class="scw-modal-overlay">
          <div class="scw-modal">
            <h3>Verify it's you</h3>
            <p>Enter the 6-digit code sent to your registered mobile number to complete this ${this.opts.currency}${this.opts.amount.toLocaleString()} payment.</p>
            <div class="scw-dev-banner">Demo mode — OTP is <strong>${window.SCW_DEV_OTP_CODE}</strong></div>
            <input type="text" id="scw-otp-input" class="scw-otp-input" maxlength="6" inputmode="numeric" placeholder="------" />
            <button class="scw-pay-btn" id="scw-otp-submit">
              <span class="scw-spinner"></span>
              <span class="scw-pay-label">Verify & pay</span>
            </button>
          </div>
        </div>
      </div>
    `;
    this.root.querySelector("#scw-otp-submit").onclick = async () => {
      const code = this.root.querySelector("#scw-otp-input").value;
      const btn = this.root.querySelector("#scw-otp-submit");
      btn.disabled = true;
      btn.classList.add("scw-loading");
      const result = await this.api.verifyOtp(this.state.pendingTransactionId, code);
      if (result.status === "success") {
        this._track("payment_success", { transactionId: result.transaction_id, otp: true });
        this.state.view = "success";
        this.state.lastTransactionId = result.transaction_id;
        this._render();
        this.opts.onSuccess(result);
      } else {
        this._track("otp_failed", { transactionId: result.transaction_id });
        btn.disabled = false;
        btn.classList.remove("scw-loading");
        const input = this.root.querySelector("#scw-otp-input");
        input.classList.add("scw-invalid");
      }
    };
  }

  _renderSuccess() {
    const elapsed = ((Date.now() - this.state.sessionStart) / 1000).toFixed(1);
    this.root.innerHTML = `
      <div class="scw-card">
        <div class="scw-status">
          <div class="scw-status-icon">✓</div>
          <div class="scw-status-title">Payment successful</div>
          <div class="scw-status-sub">${this.state.lastTransactionId} · completed in ${elapsed}s</div>
        </div>
      </div>
    `;
  }

  _renderError() {
    this.root.innerHTML = `
      <div class="scw-card">
        <div class="scw-status">
          <div class="scw-status-icon" style="background:var(--scw-error-soft);color:var(--scw-error);">!</div>
          <div class="scw-status-title">Something went wrong</div>
          <div class="scw-status-sub">Please try again</div>
        </div>
      </div>
    `;
  }

  // ---------- analytics ----------

  _track(event, payload) {
    this.api.logEvent(event, { ...payload, elapsed_ms: Date.now() - this.state.sessionStart });
  }
}

window.CheckoutWidget = CheckoutWidget;
