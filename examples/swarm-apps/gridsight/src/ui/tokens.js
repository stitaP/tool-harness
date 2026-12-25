// GridSight Design Tokens - JavaScript values
// Original design - no copy from Material, Fluent, or Bootstrap

// Color palette - semantic names
export const colorBg = '#ffffff';
export const colorBgHover = '#f8fafc';
export const colorBgDisabled = '#f1f5f9';
export const colorFg = '#0f172a';
export const colorFgMuted = '#64748b';
export const colorBorder = '#e2e8f0';
export const colorPrimary = '#2563eb';
export const colorPrimaryHover = '#1d4ed8';
export const colorPrimaryActive = '#1e40af';
export const colorPrimaryLight = '#dbeafe';
export const colorPrimaryLightest = '#eff6ff';
export const colorOnPrimary = '#ffffff';
export const colorSecondary = '#64748b';
export const colorSecondaryHover = '#475569';
export const colorSecondaryActive = '#334155';
export const colorOnSecondary = '#ffffff';
export const colorDanger = '#dc2626';
export const colorDangerHover = '#b91c1c';
export const colorDangerActive = '#991b1b';
export const colorOnDanger = '#ffffff';
export const colorSuccess = '#05665d';
export const colorSuccessHover = '#05665d';
export const colorSuccessActive = '#05665d';
export const colorOnSuccess = '#ffffff';
export const colorWarning = '#d97706';
export const colorWarningHover = '#ca8a04';
export const colorWarningActive = '#a16207';
export const colorOnWarning = '#ffffff';

// Typography scale
export const fontFamily = 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Oxygen, Ubuntu, Cantarell, sans-serif';
export const fontSizeXs = '0.75rem';
export const fontSizeSm = '0.875rem';
export const fontSizeMd = '1rem';
export const fontSizeLg = '1.125rem';
export const fontSizeXl = '1.25rem';
export const fontSize2xl = '1.5rem';
export const fontSize3xl = '1.875rem';
export const fontSize4xl = '2.25rem';
export const fontWeightRegular = 400;
export const fontWeightMedium = 500;
export const fontWeightSemiBold = 600;
export const fontWeightBold = 700;

// Spacing scale (4px base)
export const space1 = '0.25rem';
export const space2 = '0.5rem';
export const space3 = '0.75rem';
export const space4 = '1rem';
export const space5 = '1.25rem';
export const space6 = '1.5rem';
export const space7 = '1.75rem';
export const space8 = '2rem';
export const space9 = '2.25rem';
export const space10 = '2.5rem';
export const space11 = '2.75rem';
export const space12 = '3rem';

// Border radius
export const radiusXs = '2px';
export const radiusSm = '4px';
export const radiusMd = '6px';
export const radiusLg = '8px';
export const radiusXl = '12px';
export const radiusFull = '9999px';

// Shadows
export const shadowXs = '0 1px 2px rgba(15, 23, 42, 0.05)';
export const shadowSm = '0 1px 3px rgba(15, 23, 42, 0.1), 0 1px 2px rgba(15, 23, 42, 0.06)';
export const shadowMd = '0 4px 6px rgba(15, 23, 42, 0.1), 0 2px 4px rgba(15, 23, 42, 0.06)';
export const shadowLg = '0 10px 15px rgba(15, 23, 42, 0.1), 0 4px 6px rgba(15, 23, 42, 0.06)';
export const shadowXl = '0 20px 25px rgba(15, 23, 42, 0.1), 0 8px 10px rgba(15, 23, 42, 0.06)';
export const shadow2xl = '0 25px 50px rgba(15, 23, 42, 0.1)';

// Default export with all tokens
export default {
  colors: {
    primary: colorPrimary,
    primaryHover: colorPrimaryHover,
    primaryActive: colorPrimaryActive,
    bg: colorBg,
    bgHover: colorBgHover,
    bgDisabled: colorBgDisabled,
    fg: colorFg,
    fgMuted: colorFgMuted,
    border: colorBorder,
    danger: colorDanger,
    dangerHover: colorDangerHover,
    success: colorSuccess,
    successHover: colorSuccessHover,
    warning: colorWarning,
    warningHover: colorWarningHover,
  },
  fonts: {
    family: fontFamily,
    size: {
      xs: fontSizeXs,
      sm: fontSizeSm,
      md: fontSizeMd,
      lg: fontSizeLg,
      xl: fontSizeXl,
      '2xl': fontSize2xl,
      '3xl': fontSize3xl,
      '4xl': fontSize4xl,
    },
    weight: {
      regular: fontWeightRegular,
      medium: fontWeightMedium,
      semibold: fontWeightSemiBold,
      bold: fontWeightBold,
    },
  },
  spacing: {
    1: space1,
    2: space2,
    3: space3,
    4: space4,
    5: space5,
    6: space6,
    7: space7,
    8: space8,
    9: space9,
    10: space10,
    11: space11,
    12: space12,
  },
  radius: {
    xs: radiusXs,
    sm: radiusSm,
    md: radiusMd,
    lg: radiusLg,
    xl: radiusXl,
    full: radiusFull,
  },
  shadows: {
    xs: shadowXs,
    sm: shadowSm,
    md: shadowMd,
    lg: shadowLg,
    xl: shadowXl,
    '2xl': shadow2xl,
  },
};