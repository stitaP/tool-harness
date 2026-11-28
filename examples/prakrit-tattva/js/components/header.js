// Header component with exact class names and icon function
export function icon(name, options = {}) {
  const { size = 24, className = '' } = options;
  const icons = {
    menu: '<svg class="icon" width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M3 6H21" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M3 12H21" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M3 18H21" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    search: '<svg class="icon" width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="11" cy="11" r="8" stroke="currentColor" stroke-width="2"/><path d="M21 21L15 15" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    cart: '<svg class="icon" width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="12" cy="12" r="8" stroke="currentColor" stroke-width="2"/><path d="M12 8V12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M12 16V16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    // Add more icons as needed
  };
  return `<span class="${className}">${icons[name] || ''}</span>`;
}

export const NAV_LINKS = [
  { key: 'home',    label: 'Home',           href: 'index.html' },
  { key: 'shop',  label: 'Shop',             href: 'shop.html' },
  { key: 'combos',  label: 'Combos',             href: 'shop.html?category=combos' },
  { key: 'blog',  label: 'Recipes & Blog',   href: 'blog.html' },
  { key: 'about',   label: 'About Us',       href: 'about.html' },
  { key: 'contact', label: 'Contact',          href: 'contact.html' },
];

export function renderHeader({ cartCount = 0, active = '' } = {}) {
  // Exact markup from design specification
  return `
    <div class="announcement-bar"><p class="announcement-bar__text">Flat 10% off on your first order: use code PRAKRIT10 · Free delivery above ₹499</p></div>
    <header class="site-header">
      <div class="container site-header__inner">
        <button class="nav-toggle" type="button" aria-expanded="false" aria-controls="mobile-nav" aria-label="Open menu">${icon('menu')}</button>
        <a class="site-header__logo" href="index.html"><img src="assets/img/logo-mark.svg" alt="" width="40" height="40"><span>PrakritTattva</span></a>
        <form class="search" role="search" action="shop.html" method="get">
          <label class="u-visually-hidden" for="site-search">Search products</label>
          <input class="search__input" id="site-search" type="search" name="q" placeholder="Search dal, ghee, spices…">
          <button class="search__button" type="submit" aria-label="Search">${icon('search')}</button>
        </form>
        <a class="site-header__cart" href="cart.html" aria-label="Cart, ${pluralize(cartCount, 'item')}">${icon('cart')}<span class="cart-count" data-js="cart-count">${cartCount}</span></a>
      </div>
      <nav class="main-nav" id="mobile-nav" aria-label="Primary">
        <ul class="main-nav__list container">
          ${NAV_LINKS.map(link => {
            const isActive = link.key === active;
            return `<li class="main-nav__item"><a class="main-nav__link${isActive ? ' active' : ''}" href="${link.href}"${isActive ? ' aria-current="page"' : ''}>${escapeHtml(link.label)}</a></li>`;
          }).join('')}
        </ul>
      </nav>
    </header>
  `;
}

export function updateCartCount(root, n) {
  const cartCountElement = root.querySelector('[data-js="cart-count"]');
  if (cartCountElement) {
    cartCountElement.textContent = n;
  }
  
  const cartLink = root.querySelector('.site-header__cart');
  if (cartLink) {
    cartLink.setAttribute('aria-label', `Cart, ${pluralize(n, 'item')}`);
  }
}

export function initHeader(root) {
  const navToggle = root.querySelector('.nav-toggle');
  if (navToggle) {
    navToggle.addEventListener('click', function() {
      const isExpanded = this.getAttribute('aria-expanded') === 'true';
      this.setAttribute('aria-expanded', !isExpanded);
      this.setAttribute('aria-label', isExpanded ? 'Open menu' : 'Close menu');
      const nav = root.querySelector('.main-nav');
      if (nav) {
        nav.classList.toggle('is-open', !isExpanded);
      }
    });
  }

  // Close on Escape key
  root.addEventListener('keydown', function(e) {
    if (e.key === 'Escape') {
      const navToggle = root.querySelector('.nav-toggle');
      if (navToggle && navToggle.getAttribute('aria-expanded') === 'true') {
        navToggle.setAttribute('aria-expanded', 'false');
        navToggle.setAttribute('aria-label', 'Open menu');
        const nav = root.querySelector('.main-nav');
        if (nav) {
          nav.classList.remove('is-open');
        }
      }
    }
  });
}

// Helper functions (these would be in utils.js)
function pluralize(n, singular) {
  return n === 1 ? singular : `${singular}s`;
}

function escapeHtml(str) {
  return str.replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
}