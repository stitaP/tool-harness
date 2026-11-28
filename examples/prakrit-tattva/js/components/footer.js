// Footer component
export function renderFooter() {
  return `<footer class="footer">
    <div class="container footer__inner">
      <div class="footer__section">
        <h3>Newsletter</h3>
        <form class="newsletter-form">
          <input type="email" placeholder="Enter your email" required>
          <button type="submit">Subscribe</button>
        </form>
      </div>
      <div class="footer__section">
        <h3>Quick Links</h3>
        <ul>
          <li><a href="about.html">About Us</a></li>
          <li><a href="contact.html">Contact</a></li>
          <li><a href="privacy.html">Privacy Policy</a></li>
        </ul>
      </div>
      <div class="footer__section">
        <h3>Contact</h3>
        <p>Email: info@prakrittattva.example</p>
        <p>Phone: +91 98765 43210</p>
      </div>
    </div>
  </footer>`;
}