/**
 * SafeRoute Obsidian & Lumina Design System
 * Enterprise-grade geospatial safety design tokens:
 * - Ultra-deep midnight slate surfaces & calibrated glass tokens
 * - Micro-contrast borders, refined atmospheric gradients
 * - Editorial typography scale with strict letter-spacing
 * - Calibrated risk indicators (Emerald, Amber, Crimson, SOS)
 */
import { Platform, ViewStyle, TextStyle } from 'react-native';

const makeShadow = (
  color: string,
  height: number,
  opacity: number,
  radius: number,
  elevation: number,
  webCss: string
): ViewStyle =>
  (Platform.select({
    web: { boxShadow: webCss } as ViewStyle,
    default: {
      shadowColor: color,
      shadowOffset: { width: 0, height },
      shadowOpacity: opacity,
      shadowRadius: radius,
      elevation,
    },
  }) ?? {}) as ViewStyle;

export const Theme = {
  colors: {
    // Brand Midnight Obsidian Foundations
    obsidian: '#080C15',          // Deepest void slate for sidebars & nav
    obsidianElevated: '#0F1626',  // Elevated dark surface / dark cards
    obsidianSurface: '#151E32',   // Interactive dark surfaces / hovers
    obsidianBorder: '#1E293B',    // Dark structural divider
    obsidianBorderSubtle: 'rgba(255, 255, 255, 0.08)',

    // Premium Core Canvas & Light Surfaces
    canvas: '#F4F7FB',            // Soft atmospheric slate canvas
    canvasSubtle: '#EDF2F7',      // Secondary surface fill
    surfaceLight: '#FFFFFF',      // Crisp elevated card surface
    surfaceGlass: 'rgba(255, 255, 255, 0.88)', // Translucent frosted glass
    surfaceDarkGlass: 'rgba(8, 12, 21, 0.85)', // Translucent dark glass

    // Structural Borders & Dividers
    borderLight: 'rgba(226, 232, 240, 0.85)',
    borderSubtle: 'rgba(15, 23, 42, 0.06)',
    borderCard: '#E2E8F0',
    borderActive: '#0D9488',
    borderFocus: '#0284C7',

    // Luminescent Accents (Primary & Telemetry)
    teal: '#0D9488',              // Lumina signature teal
    tealGlow: 'rgba(13, 148, 136, 0.18)',
    tealLight: '#F0FDFA',
    tealDark: '#0F766E',
    tealBorder: 'rgba(13, 148, 136, 0.3)',

    cyan: '#0284C7',              // Spatial telemetry sky / cyan
    cyanGlow: 'rgba(2, 132, 199, 0.16)',
    cyanLight: '#E0F2FE',
    cyanDark: '#0369A1',

    // Calibrated Geospatial Safety Indicators
    emerald: '#059669',           // Low Risk / Safe Passage
    emeraldBg: '#ECFDF5',
    emeraldBorder: '#A7F3D0',
    emeraldGlow: 'rgba(5, 150, 105, 0.2)',

    amber: '#D97706',             // Moderate Risk / Caution Required
    amberBg: '#FFFBEB',
    amberBorder: '#FDE68A',
    amberGlow: 'rgba(217, 119, 6, 0.2)',

    crimson: '#DC2626',           // High Hazard / Avoid Corridor
    crimsonBg: '#FEF2F2',
    crimsonBorder: '#FECACA',
    crimsonGlow: 'rgba(220, 38, 38, 0.25)',

    sosRed: '#B91C1C',            // Emergency SOS trigger
    sosGlow: 'rgba(220, 38, 38, 0.35)',

    // Typographic Hierarchy
    textPrimary: '#0A0F1D',       // High-contrast primary reading text
    textSecondary: '#475569',     // Balanced descriptive body
    textMuted: '#64748B',         // Secondary hints & timestamps
    textTertiary: '#94A3B8',      // Inactive states & placeholders
    textInverse: '#FFFFFF',       // Text on dark/obsidian surfaces
    textInverseSecondary: '#CBD5E1',
    textInverseMuted: '#94A3B8',  // Secondary on dark surfaces
  },

  typography: {
    hero: {
      fontSize: 32,
      fontWeight: '800',
      letterSpacing: -0.8,
      lineHeight: 38,
      color: '#0A0F1D',
    } as TextStyle,
    h1: {
      fontSize: 24,
      fontWeight: '700',
      letterSpacing: -0.5,
      lineHeight: 30,
      color: '#0A0F1D',
    } as TextStyle,
    h2: {
      fontSize: 18,
      fontWeight: '700',
      letterSpacing: -0.3,
      lineHeight: 24,
      color: '#0A0F1D',
    } as TextStyle,
    h3: {
      fontSize: 15,
      fontWeight: '600',
      lineHeight: 20,
      color: '#0A0F1D',
    } as TextStyle,
    body: {
      fontSize: 14,
      fontWeight: '400',
      lineHeight: 21,
      color: '#475569',
    } as TextStyle,
    bodyMedium: {
      fontSize: 14,
      fontWeight: '500',
      lineHeight: 21,
      color: '#0A0F1D',
    } as TextStyle,
    telemetryLabel: {
      fontSize: 10,
      fontWeight: '700',
      letterSpacing: 1.2,
      textTransform: 'uppercase',
      color: '#64748B',
    } as TextStyle,
    caption: {
      fontSize: 12,
      fontWeight: '500',
      lineHeight: 16,
      color: '#64748B',
    } as TextStyle,
    captionBold: {
      fontSize: 12,
      fontWeight: '700',
      lineHeight: 16,
      color: '#475569',
    } as TextStyle,
  },

  radii: {
    xs: 4,
    sm: 8,
    md: 12,
    lg: 16,
    xl: 22,
    full: 9999,
  },

  shadows: {
    soft: makeShadow('#0F172A', 1, 0.04, 4, 2, '0px 1px 4px rgba(15, 23, 42, 0.04)'),
    card: makeShadow('#0F172A', 3, 0.06, 12, 3, '0px 3px 12px rgba(15, 23, 42, 0.06)'),
    cardElevated: makeShadow('#080C15', 8, 0.08, 20, 6, '0px 8px 20px rgba(8, 12, 21, 0.08)'),
    floating: makeShadow('#080C15', 10, 0.14, 24, 10, '0px 10px 24px rgba(8, 12, 21, 0.14)'),
    glowTeal: makeShadow('#0D9488', 4, 0.25, 10, 6, '0px 4px 10px rgba(13, 148, 136, 0.25)'),
    glowCyan: makeShadow('#0284C7', 4, 0.25, 10, 6, '0px 4px 10px rgba(2, 132, 199, 0.25)'),
    glowSOS: makeShadow('#DC2626', 4, 0.35, 14, 6, '0px 4px 14px rgba(220, 38, 38, 0.35)'),
  },
};

export default Theme;
