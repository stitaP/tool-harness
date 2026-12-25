// GridSight UI Components - Main entry point
// Exports all design tokens and UI components

// Import the component factories so the default export below can reference them.
import {
  createButton,
  createPrimaryButton,
  createSecondaryButton,
  createDangerButton,
  createSuccessButton,
} from './components/button.mjs';
import {
  createInput,
  createTextarea,
  createInputWrapper,
} from './components/input.mjs';
import {
  createSelect,
  createSelectWrapper,
} from './components/select.mjs';
import {
  TOOLTIP_POSITION,
  createTooltip,
  attachTooltip,
  wrapWithTooltip,
} from './components/tooltip.mjs';
import {
  MODAL_SIZE,
  createModal,
  createModalWithContent,
} from './components/modal.mjs';
import {
  SHEET_SIZE,
  createSheet,
  createSheetWithContent,
} from './components/sheet.mjs';
import {
  createToolbar,
  createToolbarButton,
  createToolbarWithActions,
} from './components/toolbar.mjs';

// Re-export design tokens
export {
  // Color palette
  '--color-primary',
  '--color-primary-hover',
  '--color-primary-active',
  '--color-bg',
  '--color-bg-secondary',
  '--color-bg-tertiary',
  '--color-bg-inverse',
  '--color-fg',
  '--color-fg-secondary',
  '--color-fg-tertiary',
  '--color-fg-inverse',
  '--color-success',
  '--color-success-hover',
  '--color-warning',
  '--color-warning-hover',
  '--color-error',
  '--color-error-hover',
  '--color-border',
  '--color-border-strong',
  '--color-shadow',
  '--color-shadow-strong',
} from './tokens.css';

// Re-export typography tokens
export {
  '--font-family',
  '--font-family-mono',
  '--font-size-xs',
  '--font-size-sm',
  '--font-size-base',
  '--font-size-lg',
  '--font-size-xl',
  '--font-size-2xl',
  '--font-size-3xl',
  '--font-size-4xl',
  '--font-weight-regular',
  '--font-weight-medium',
  '--font-weight-semibold',
  '--font-weight-bold',
  '--line-height-tight',
  '--line-height-normal',
  '--line-height-relaxed',
} from './tokens.css';

// Re-export spacing tokens
export {
  '--space-1',
  '--space-2',
  '--space-3',
  '--space-4',
  '--space-5',
  '--space-6',
  '--space-7',
  '--space-8',
  '--space-9',
  '--space-10',
  '--space-11',
  '--space-12',
} from './tokens.css';

// Re-export border radius tokens
export {
  '--radius-xs',
  '--radius-sm',
  '--radius-md',
  '--radius-lg',
  '--radius-xl',
  '--radius-full',
} from './tokens.css';

// Re-export shadow tokens
export {
  '--shadow-sm',
  '--shadow-md',
  '--shadow-lg',
  '--shadow-xl',
  '--shadow-2xl',
} from './tokens.css';

// Re-export interaction tokens
export {
  '--transition-fast',
  '--transition-normal',
  '--transition-slow',
  '--focus-ring',
} from './tokens.css';

// Re-export component sizes
export {
  '--control-height-xs',
  '--control-height-sm',
  '--control-height-md',
  '--control-height-lg',
  '--button-height-sm',
  '--button-height-md',
  '--button-height-lg',
} from './tokens.css';

// Re-export Button component
export {
  createButton,
  createPrimaryButton,
  createSecondaryButton,
  createDangerButton,
  createSuccessButton,
} from './components/button.mjs';

// Re-export Input component
export {
  createInput,
  createTextarea,
  createInputWrapper,
} from './components/input.mjs';

// Re-export Select component
export {
  createSelect,
  createSelectWrapper,
} from './components/select.mjs';

// Re-export Tooltip component
export {
  TOOLTIP_POSITION,
  createTooltip,
  attachTooltip,
  wrapWithTooltip,
} from './components/tooltip.mjs';

// Re-export Modal component
export {
  MODAL_SIZE,
  createModal,
  createModalWithContent,
} from './components/modal.mjs';

// Re-export Sheet component
export {
  SHEET_SIZE,
  createSheet,
  createSheetWithContent,
} from './components/sheet.mjs';

// Re-export Toolbar component
export {
  createToolbar,
  createToolbarButton,
  createToolbarWithActions,
} from './components/toolbar.mjs';

// Default export - all tokens and components
export default {
  // Tokens
  tokens: {
    colors: {
      primary: '#2563eb',
      primaryHover: '#1d4ed8',
      primaryActive: '#1e40af',
      bg: '#ffffff',
      bgSecondary: '#f8fafc',
      bgTertiary: '#f1f5f9',
      bgInverse: '#0f172a',
      fg: '#0f172a',
      fgSecondary: '#475569',
      fgTertiary: '#64748b',
      fgInverse: '#ffffff',
      success: '#16a34a',
      warning: '#f59e0b',
      error: '#dc2626',
      border: '#e2e8f0',
      shadow: 'rgba(0, 0, 0, 0.1)',
    },
    fonts: {
      family: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      size: {
        xs: '0.75rem',
        sm: '0.875rem',
        base: '1rem',
        lg: '1.125rem',
        xl: '1.25rem',
        '2xl': '1.5rem',
        '3xl': '1.875rem',
        '4xl': '2.25rem',
      },
      weight: {
        regular: 400,
        medium: 500,
        semibold: 600,
        bold: 700,
      },
    },
    spacing: {
      1: '0.25rem',
      2: '0.5rem',
      3: '0.75rem',
      4: '1rem',
      5: '1.25rem',
      6: '1.5rem',
      7: '2rem',
      8: '2.5rem',
      9: '3rem',
      10: '4rem',
      11: '5rem',
      12: '6rem',
    },
    radius: {
      xs: '0.25rem',
      sm: '0.5rem',
      md: '0.75rem',
      lg: '1rem',
      xl: '1.5rem',
      full: '9999px',
    },
  },
  // Components
  components: {
    Button: { create: createButton },
    Input: { create: createInput, createWrapper: createInputWrapper },
    Select: { create: createSelect, createWrapper: createSelectWrapper },
    Tooltip: { create: createTooltip, attach: attachTooltip },
    Modal: { create: createModal, createWithContent: createModalWithContent },
    Sheet: { create: createSheet, createWithContent: createSheetWithContent },
    Toolbar: { create: createToolbar, createButton: createToolbarButton },
  },
};