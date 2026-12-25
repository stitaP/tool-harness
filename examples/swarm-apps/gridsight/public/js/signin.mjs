/* GridSight Sign-in Component (2026-12-07).
 * Shows a centered sign-in card when /api/auth/me returns 401.
 * Uses existing /api/auth/login and /api/auth/register endpoints.
 */

class SignInManager {
  constructor(options = {}) {
    this.containerId = options.containerId || 'sign-in-container';
    this.apiBaseUrl = options.apiBaseUrl || '/api';
    this.onSignIn = options.onSignIn || (() => {});
    this.onShowSignUp = options.onShowSignUp || (() => {});
  }

  async checkAuth() {
    try {
      const response = await fetch(`${this.apiBaseUrl}/auth/me`);
      if (response.ok) {
        const data = await response.json();
        this.hide();
        return { signedIn: true, user: data };
      }
      return { signedIn: false, user: null };
    } catch (e) {
      return { signedIn: false, user: null };
    }
  }

  show() {
    const container = document.getElementById(this.containerId);
    if (!container) {
      return; // Container doesn't exist in HTML
    }
    
    // Always render the form content
    container.innerHTML = this.render();
    container.style.display = 'flex';
    
    this.bindEvents();
  }

  hide() {
    const el = document.getElementById(this.containerId);
    if (el) el.style.display = 'none';
  }

  remove() {
    const el = document.getElementById(this.containerId);
    if (el) el.remove();
  }

  render() {
    return `
      <div class="sign-in-card" role="dialog" aria-modal="true" aria-labelledby="sign-in-title">
        <h2 id="sign-in-title">Sign In</h2>
        <form id="sign-in-form">
          <label for="email">Email</label>
          <input type="email" id="email" name="email" required autocomplete="email" placeholder="you@example.com">
          <label for="password">Password</label>
          <input type="password" id="password" name="password" required autocomplete="current-password" placeholder="••••••••">
          <button type="submit" class="btn">Sign In</button>
        </form>
        <div class="switch-link">
          <a href="#" id="show-signup">Don't have an account? Create one</a>
        </div>
      </div>
    `;
  }

  bindEvents() {
    const form = document.getElementById('sign-in-form');
    const showSignup = document.getElementById('show-signup');

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      await this.handleSignIn(form);
    });

    showSignup.addEventListener('click', (e) => {
      e.preventDefault();
      this.remove();
      this.showSignUp();
    });
  }

  async handleSignIn(form) {
    const email = form.email.value.trim();
    const password = form.password.value;

    try {
      // First try to sign in
      let response = await fetch(`${this.apiBaseUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });

      // If user not found (401), try to create account
      if (!response.ok && response.status === 401) {
        response = await fetch(`${this.apiBaseUrl}/auth/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password })
        });
      }

      if (response.ok) {
        const data = await response.json();
        this.hide();
        this.onSignIn(data);
      } else {
        const error = await response.json().catch(() => ({}));
        this.showError(error.message || 'Sign in failed');
      }
    } catch (e) {
      this.showError('Network error');
    }
  }

  async showSignUp() {
    if (document.getElementById('sign-up-form')) {
      const box = document.getElementById(this.containerId); if (box) box.style.display = 'flex';
      return;
    }

    const container = document.getElementById(this.containerId);
    if (!container) return;

    container.innerHTML = `
      <div class="sign-in-card" role="dialog" aria-modal="true" aria-labelledby="sign-up-title">
        <h2 id="sign-up-title">Create Account</h2>
        <form id="sign-up-form">
          <label for="signup-email">Email</label>
          <input type="email" id="signup-email" name="email" required autocomplete="email" placeholder="you@example.com">
          <label for="signup-password">Password</label>
          <input type="password" id="signup-password" name="password" required autocomplete="new-password" placeholder="••••••••">
          <button type="submit" class="btn">Create Account</button>
        </form>
        <div class="switch-link">
          <a href="#" id="show-signin">Already have an account? Sign in</a>
        </div>
      </div>
    `;

    const form = document.getElementById('sign-up-form');
    const showSignin = document.getElementById('show-signin');

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      await this.handleSignUp(form);
    });

    showSignin.addEventListener('click', (e) => {
      e.preventDefault();
      this.remove();
      this.show();
    });
  }

  async handleSignUp(form) {
    const email = form.email.value.trim();
    const password = form.password.value;

    try {
      const response = await fetch(`${this.apiBaseUrl}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });

      if (response.ok) {
        const data = await response.json();
        this.hide();
        this.onSignIn(data);
      } else {
        const error = await response.json().catch(() => ({}));
        this.showError(error.message || 'Registration failed');
      }
    } catch (e) {
      this.showError('Network error');
    }
  }

  showError(message) {
    const existing = document.querySelector('.sign-in-error');
    if (existing) existing.remove();

    const errorEl = document.createElement('div');
    errorEl.className = 'sign-in-error';
    errorEl.style.cssText = 'color: var(--gs-bad); font-size: 13px; margin-top: 8px; padding: 4px 0;';
    errorEl.textContent = message;

    const form = document.getElementById('sign-in-form') || document.getElementById('sign-up-form');
    if (form) form.appendChild(errorEl);
  }
}

export { SignInManager };