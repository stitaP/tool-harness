# Prior art for PrakritTattva Design System and Backend Foundation

Free-licensed repositories that already do part of this. They were downloaded read-only (shallow clone); nothing in them was run.

## EricKit/nest-user-auth — SKIP
https://github.com/EricKit/nest-user-auth · MIT · 292★ · last push 2023-04-11 · TypeScript · local copy: .stitap/design/idea-plan-2026-10-24/prior-art/EricKit__nest-user-auth

The repo implements user authentication with NestJS, GraphQL, and MongoDB, focusing on backend services rather than frontend design systems or CSS components. It provides a solid foundation for authentication but does not address CSS design tokens, base styles, or frontend components as required.

How to use it: Do not use this repository as a starting point, as it focuses entirely on backend authentication and does not provide any frontend CSS or HTML structure needed for the design system.

Already does:
- user management
- authentication
- JWT implementation
- GraphQL API

Missing:
- CSS design tokens and variables

Risks:
- Stack mismatch (TypeScript vs. vanilla JS/CSS3)
- Stale repository (last push 2023-04-11)
- No frontend UI implementation
- No HTML/CSS component structure

## VirgilSecurity/demo-twilio-backend-nodejs — SKIP
https://github.com/VirgilSecurity/demo-twilio-backend-nodejs · BSD-3-Clause · 129★ · last push 2022-12-30 · JavaScript · local copy: .stitap/design/idea-plan-2026-10-24/prior-art/VirgilSecurity__demo-twilio-backend-nodejs

The VirgilSecurity/demo-twilio-backend-nodejs repository is focused on JWT generation for Twilio and Virgil services, with no frontend CSS or design system implementation. It lacks any CSS variables, component structures, or UI patterns relevant to the PrakritTattva design system requirements.

How to use it: Skip this repository entirely as it provides no relevant frontend CSS or component implementation for the design system foundation.

Missing:
- No CSS design tokens or variables implementation
- No frontend UI components or HTML structure
- No BEM methodology or utility classes
- No styleguide or component showcase
- No form handling or order management logic

Risks:
- Stack mismatch: Node.js/Express backend vs. CSS/HTML frontend requirements
- No frontend assets or CSS implementation
- Repository is stale with last commit in 2022
- License is BSD-3-Clause but not directly applicable to design system needs

## EBEREGIT/auth-backend — REFERENCE
https://github.com/EBEREGIT/auth-backend · MIT · 44★ · last push 2024-05-18 · JavaScript · local copy: .stitap/design/idea-plan-2026-10-24/prior-art/EBEREGIT__auth-backend

The repo provides a basic authentication backend structure with JWT and MongoDB integration, but it lacks the CSS design system components and frontend implementation requirements needed for PrakritTattva. It offers foundational knowledge of authentication flow and user management but does not align with the frontend CSS design tokens, components, or HTML structure requirements.

How to use it: Use the repo's authentication flow and JWT handling logic as a reference for implementing similar user management and session handling in your backend, but do not attempt to build upon its frontend structure or CSS components.

Already does:
- User authentication with JWT
- Basic Express.js server setup
- MongoDB user model
- Environment variable handling with dotenv

Missing:
- No CSS design tokens or variables implementation
- No frontend HTML/CSS components or structure
- No BEM methodology or utility classes
- No frontend JavaScript for DOM manipulation or event handling
- No frontend data rendering or component mounting logic
- No HTML structure for header, footer, or styleguide
- No implementation of cart count, navigation, or form handling
- No state management or data fetching for frontend components
- No support for SQLite or specific frontend stack (vanilla JS, CSS3, HTML5)

Risks:
- Stack mismatch: Uses MongoDB instead of SQLite
- Outdated dependencies: Mongoose v5.10.5 and bcrypt v5.0.0
- No frontend focus: Only backend auth logic
- License compatibility: MIT, but not suitable for frontend UI system
