// Main application template
import { renderHeader } from '../components/header.js';
import { renderFooter } from '../components/footer.js';

export function renderApp({ cartCount = 0, activePage = '' }) {
  return `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>PrakritTattva</title>
      <link rel="stylesheet" href="../css/layout.css">
      <link rel="stylesheet" href="../css/tokens.css">
      <link rel="stylesheet" href="../css/base.css">
    </head>
    <body>
      ${renderHeader({ cartCount, active: activePage })}
      <main class="main-content">
        <!-- Page content will be inserted here -->
      </main>
      ${renderFooter()}
    </body>
    </html>
  `;
}