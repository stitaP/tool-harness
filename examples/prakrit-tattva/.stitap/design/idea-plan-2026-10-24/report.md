# PrakritTattva Design System and Backend Foundation: design → board

Board: **PrakritTattva v3** (draft): 62 stories in 5 main features (MF001, MF002, MF003, MF004, MF005)
Source: <projects>/Idea_plan

## Summary
A comprehensive build plan for the PrakritTattva platform focusing on the design system foundation and backend infrastructure. This includes implementing CSS design tokens, base styles, and components for a consistent UI system, alongside the core backend services for user management, authentication, and staff console functionality.

Stack: CSS3, vanilla JavaScript, Node.js, JWT, SQLite, Express.js, HTML5, CSS Variables, BEM Methodology, DOM API, ES6 Modules, ESLint, jsdom, Node.js built-in test runner
Checking: Use Node.js built-in test runner for backend functionality, jsdom for DOM manipulation testing, and ESLint for code quality checks. Frontend components will be tested through DOM rendering verification.

## Research
16 of 18 questions answered (research.md), 0 PDF(s) read and saved in sources/.

## Prior art
- EricKit/nest-user-auth (MIT, 292★): **skip** — Do not use this repository as a starting point, as it focuses entirely on backend authentication and does not provide any frontend CSS or HTML structure needed for the design system.
- VirgilSecurity/demo-twilio-backend-nodejs (BSD-3-Clause, 129★): **skip** — Skip this repository entirely as it provides no relevant frontend CSS or component implementation for the design system foundation.
- EBEREGIT/auth-backend (MIT, 44★): **reference** — Use the repo's authentication flow and JWT handling logic as a reference for implementing similar user management and session handling in your backend, but do not attempt to build upon its frontend structure or CSS components.

## Story check
33 story(ies) rewritten by the check, 23 added for uncovered requirements, 36 still flagged for review, 1 dead reference link(s) removed.

## Requirements still uncovered (check before approving)
- No story covers implementing the CSS variables for font sizes using clamp() functions as required in the CSS design tokens
- No story covers creating the exact class names and icon() function for header markup as required in the design
- No story covers rendering header with cart count and active state as required in the design
- No story covers building links from NAV_LINKS and categories using .map().join('') with escapeHtml for labels as required in the design
- No story covers implementing updateCartCount(root, n) to set cart-count text and cart link aria-label as required in the design
- No story covers implementing initHeader(root) to toggle mobile nav on .nav-toggle click as required in the design
- No story covers adding content data for heroSlides, whyUs, testimonials, and blogPosts in js/data/content.js as required in the design
- No story covers implementing footer structure with 5 columns and newsletter form with validation as required in the design
- No story covers adding trust strip section with certification placeholders and delivery information as required in the design
- No story covers implementing why-us section using renderFeatureGrid with whyUs data as required in the design
- No story covers adding video feature section with play icon SVG as required in the design
- No story covers creating testimonials section using renderTestimonials with testimonials data as required in the design
- No story covers building blog section with blog cards using first 3 blog posts as required in the design
- No story covers adding CTA band with discount code and call-to-action button as required in the design
- No story covers mounting components in correct order in index.html as required in the design
- No story covers implementing order management in js/lib/order.js with buildOrder function as required in the design
- No story covers adding Indian states data in js/data/states.js as required in the design
- No story covers exporting readForm function that processes form elements into a plain object with proper value types as required in the design
- No story covers exporting applyErrors function that applies validation errors to form fields with proper accessibility attributes as required in the design
- No story covers implementing authenticate function that verifies JWT tokens against stored users as required in the design
- No story covers implementing requireUser and requireRole functions for route protection as required in the design
- No story covers creating publicUser function that strips passwordHash from user objects as required in the design
- No story covers implementing user validation functions that check name, email, and password requirements as required in the design
- No story covers implementing user creation with email uniqueness checks and password hashing as required in the design
- No story covers building JWT-based authentication system with role-based access control as required in the design

## Stories
- US0011 Implement CSS design tokens
- US0012 Create base CSS styles (after US0011)
- US0013 Build button component styles (after US0011, US0012)
- US0014 Implement badge component (after US0011)
- US0015 Create form component styles (after US0011) ⚑
- US0016 Build rating component (after US0011)
- US0017 Create utilities CSS (after US0011) ⚑
- US0018 Build styleguide page (after US0011, US0012, US0013, US0014, US0015, US0016) ⚑
- US0019 Implement CSS font size variables with clamp() (after US0011)
- US00110 Define spacing variables from --space-1 to --space-16 (after US0011) ⚑
- US00111 Create radius variables for border styling (after US0011)
- US00112 Implement shadow variables for depth effects (after US0011) ⚑
- US00113 Set up layout variables for responsive design (after US0011)
- US00114 Create CSS rules in specified order for base.css (after US0012) ⚑
- US0021 Build header component with XSS protection
- US0022 Build footer component with semantic HTML
- US0023 Create page shell template with meta tags
- US0024 Implement app.js boot functionality with localStorage
- US0025 Build page scripts with active page tracking (after US0024) ⚑
- US0026 Implement layout CSS patterns with responsive design
- US0027 Test layout components (after US0021, US0022, US0023, US0024, US0026) ⚑
- US0028 Build header component with cart count (after US0021) ⚑
- US0029 Update cart count in header DOM (after US0021)
- US00210 Initialize header with event listeners (after US0021) ⚑
- US00211 Build links from NAV_LINKS and categories (after US0021) ⚑
- US00212 Add content data for homepage sections (after US0023) ⚑
- US00213 Implement footer structure with newsletter form (after US0022)
- US00214 Add trust strip section with certifications (after US0023) ⚑
- US00215 Implement why-us section with feature grid (after US0023) ⚑
- US00216 Add video feature section with play icon (after US0023) ⚑
- US00217 Create testimonials section with review data (after US0023) ⚑
- US00218 Build blog section with featured posts (after US0023) ⚑
- US00219 Add CTA band with discount code (after US0023) ⚑
- US00220 Mount components in correct order in index.html (after US0023)
- US0031 Setup JWT secret and environment config ⚑
- US0032 Implement JWT token verification middleware (after US0031) ⚑
- US0033 Create user validation functions (after US0031) ⚑
- US0034 Implement user creation with password hashing (after US0031, US0033) ⚑
- US0035 Build role-based access control system (after US0032) ⚑
- US0036 Create admin user creation endpoint (after US0034, US0035)
- US0037 Implement user authentication endpoint (after US0032, US0034)
- US0038 Add health check endpoint
- US0039 Implement order management in js/lib/order.js (after US0034)
- US00310 Add Indian states data in js/data/states.js (after US0033) ⚑
- US00311 Export readForm function for form processing (after US0035) ⚑
- US00312 Export applyErrors function for form validation ⚑
- US0041 Create session management module with error handling
- US0042 Implement API client with configurable token handling ⚑
- US0043 Build admin boot function with race condition handling (after US0041, US0042)
- US0044 Create login page with form validation and duplicate submission protection (after US0042) ⚑
- US0045 Implement dashboard page with role-based data loading and error handling (after US0043) ⚑
- US0046 Create admin CSS styles with BEM methodology and design token validation (after US0011) ⚑
- US0047 Add admin page templates with navigation testing (after US0043) ⚑
- US0048 Implement admin shell rendering with XSS protection (after US0043) ⚑
- US0051 Validate contact form fields and handle API errors ⚑
- US0052 Implement authentication forms with redirect and error handling
- US0053 Display account header and order history with empty state (after US0052) ⚑
- US0054 Create support ticket form with comprehensive validation (after US0052)
- US0055 Create account and support page templates ⚑
- US0056 Add CSS styles for account and support pages
- US0057 Implement ticket list and thread display with verification (after US0054) ⚑
- US0058 Update README with backend and security info