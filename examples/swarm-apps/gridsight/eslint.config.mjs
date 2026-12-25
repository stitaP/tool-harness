// ESLint flat config for GridSight (card US01012).
// Rule of the card: src/ is pure logic — no browser globals.
// Reference: https://eslint.org/docs/latest/rules/no-restricted-globals
// TODO_VERIFY: @typescript-eslint/parser version is whatever npm installed (see package.json);
// the card/spec do not pin a version.

import tsParser from '@typescript-eslint/parser';

const browserGlobals = [
  'window',
  'document',
  'navigator',
  'CanvasRenderingContext2D',
  'WebGLRenderingContext',
];

export default [
  {
    files: ['src/**/*.{js,mjs,cjs,ts,mts,cts}'],
    languageOptions: {
      parser: tsParser,
      ecmaVersion: 'latest',
      sourceType: 'module',
    },
    plugins: {},
    rules: {
      'no-restricted-globals': [
        'error',
        ...browserGlobals.map((name) => ({
          name,
          message: `src/ is pure logic: "${name}" is a browser API. Use Node.js-compatible code only (card US01012).`,
        })),
      ],
      'no-undef': 'off', // type-aware linting is out of scope here; tsc covers undefined names
    },
  },
];
