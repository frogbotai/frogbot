import type { SlideFace } from './schema.js';

export type SlideThemeLook = {
  id: string;
  name: string;
  description: string;
  palette: {
    bg: string;
    bgDark: string;
    surface: string;
    ink: string;
    inkMuted: string;
    inkOnDark: string;
    inkOnDarkMuted: string;
    accent: string;
    accentSoft: string;
    line: string;
  };
  displayFont: SlideFace;
  bodyFont: SlideFace;
};

export const SLIDE_THEMES: readonly SlideThemeLook[] = [
  {
    id: 'editorial-warm',
    name: 'Editorial Warm',
    description: 'Warm alabaster paper, ink charcoal, and cobalt accent',
    palette: {
      bg: '#f8f7f4',
      bgDark: '#141821',
      surface: '#ffffff',
      ink: '#141821',
      inkMuted: '#525b6c',
      inkOnDark: '#f8f7f4',
      inkOnDarkMuted: '#b4bcc9',
      accent: '#2563eb',
      accentSoft: '#dbeafe',
      line: '#e2e5ec',
    },
    displayFont: {
      family: 'Space Grotesk',
      href: 'https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;600;700&display=swap',
    },
    bodyFont: {
      family: 'Inter',
      href: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap',
    },
  },
  {
    id: 'executive-serif',
    name: 'Executive Serif',
    description: 'Cream editorial canvas with Source Serif 4 & deep teal',
    palette: {
      bg: '#fbfaf6',
      bgDark: '#0f2a3d',
      surface: '#ffffff',
      ink: '#0f2a3d',
      inkMuted: '#4a5d6e',
      inkOnDark: '#fbfaf6',
      inkOnDarkMuted: '#a8c0cf',
      accent: '#1f7a73',
      accentSoft: '#ccece8',
      line: '#e3e6e4',
    },
    displayFont: {
      family: 'Source Serif 4',
      href: 'https://fonts.googleapis.com/css2?family=Source+Serif+4:wght@500;600;700&display=swap',
    },
    bodyFont: {
      family: 'DM Sans',
      href: 'https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&display=swap',
    },
  },
  {
    id: 'midnight-ink',
    name: 'Midnight Ink',
    description: 'Deep navy slate deck with luminous sky accent',
    palette: {
      bg: '#0f172a',
      bgDark: '#070b14',
      surface: '#1e293b',
      ink: '#f1f5f9',
      inkMuted: '#94a3b8',
      inkOnDark: '#f8fafc',
      inkOnDarkMuted: '#94a3b8',
      accent: '#38bdf8',
      accentSoft: '#0c4a6e',
      line: '#334155',
    },
    displayFont: {
      family: 'Plus Jakarta Sans',
      href: 'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@600;700;800&display=swap',
    },
    bodyFont: {
      family: 'Inter',
      href: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&display=swap',
    },
  },
  {
    id: 'terracotta-craft',
    name: 'Terracotta Craft',
    description: 'Sandstone warmth paired with clay terracotta and espresso',
    palette: {
      bg: '#f7f3ed',
      bgDark: '#231b16',
      surface: '#fffdf9',
      ink: '#231b16',
      inkMuted: '#6d5d53',
      inkOnDark: '#f7f3ed',
      inkOnDarkMuted: '#cbbdb3',
      accent: '#c25934',
      accentSoft: '#f6d8cc',
      line: '#e6ddd2',
    },
    displayFont: {
      family: 'Fraunces',
      href: 'https://fonts.googleapis.com/css2?family=Fraunces:wght@500;600;700&display=swap',
    },
    bodyFont: {
      family: 'Work Sans',
      href: 'https://fonts.googleapis.com/css2?family=Work+Sans:wght@400;500;600&display=swap',
    },
  },
  {
    id: 'emerald-studio',
    name: 'Emerald Studio',
    description: 'Crisp mint-tinted white with forest emerald authority',
    palette: {
      bg: '#f5f9f6',
      bgDark: '#0c261c',
      surface: '#ffffff',
      ink: '#0f291e',
      inkMuted: '#486659',
      inkOnDark: '#f2faf5',
      inkOnDarkMuted: '#9ec5b2',
      accent: '#059669',
      accentSoft: '#d1fae5',
      line: '#d9e7df',
    },
    displayFont: {
      family: 'Outfit',
      href: 'https://fonts.googleapis.com/css2?family=Outfit:wght@500;600;700&display=swap',
    },
    bodyFont: {
      family: 'Manrope',
      href: 'https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700&display=swap',
    },
  },
  {
    id: 'swiss-minimal',
    name: 'Swiss Minimal',
    description: 'Stark gallery white, graphite black, and vermilion signal',
    palette: {
      bg: '#fafafa',
      bgDark: '#121212',
      surface: '#ffffff',
      ink: '#121212',
      inkMuted: '#595959',
      inkOnDark: '#fafafa',
      inkOnDarkMuted: '#a3a3a3',
      accent: '#dc2626',
      accentSoft: '#fee2e2',
      line: '#e5e5e5',
    },
    displayFont: {
      family: 'Inter',
      href: 'https://fonts.googleapis.com/css2?family=Inter:wght@500;600;700;800&display=swap',
    },
    bodyFont: {
      family: 'Inter',
      href: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&display=swap',
    },
  },
  {
    id: 'obsidian-gold',
    name: 'Obsidian Gold',
    description: 'High-contrast charcoal keynote with warm amber gold',
    palette: {
      bg: '#161618',
      bgDark: '#0b0b0c',
      surface: '#222226',
      ink: '#f4f4f5',
      inkMuted: '#a1a1aa',
      inkOnDark: '#fafafa',
      inkOnDarkMuted: '#a1a1aa',
      accent: '#eab308',
      accentSoft: '#422006',
      line: '#323238',
    },
    displayFont: {
      family: 'Playfair Display',
      href: 'https://fonts.googleapis.com/css2?family=Playfair+Display:wght@500;600;700&display=swap',
    },
    bodyFont: {
      family: 'DM Sans',
      href: 'https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600&display=swap',
    },
  },
  {
    id: 'ocean-clarity',
    name: 'Ocean Clarity',
    description: 'Cool ice-blue canvas with sapphire & indigo hierarchy',
    palette: {
      bg: '#f2f6fb',
      bgDark: '#10203a',
      surface: '#ffffff',
      ink: '#10203a',
      inkMuted: '#475b78',
      inkOnDark: '#f2f6fb',
      inkOnDarkMuted: '#a5b9d6',
      accent: '#4f46e5',
      accentSoft: '#e0e7ff',
      line: '#d8e2f0',
    },
    displayFont: {
      family: 'Manrope',
      href: 'https://fonts.googleapis.com/css2?family=Manrope:wght@600;700;800&display=swap',
    },
    bodyFont: {
      family: 'Open Sans',
      href: 'https://fonts.googleapis.com/css2?family=Open+Sans:wght@400;500;600&display=swap',
    },
  },
];

export const CURATED_GOOGLE_FONTS: readonly SlideFace[] = [
  {
    family: 'Inter',
    href: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap',
  },
  {
    family: 'Space Grotesk',
    href: 'https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;500;600;700&display=swap',
  },
  {
    family: 'DM Sans',
    href: 'https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&display=swap',
  },
  {
    family: 'Plus Jakarta Sans',
    href: 'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap',
  },
  {
    family: 'Manrope',
    href: 'https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&display=swap',
  },
  {
    family: 'Outfit',
    href: 'https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700&display=swap',
  },
  {
    family: 'Work Sans',
    href: 'https://fonts.googleapis.com/css2?family=Work+Sans:wght@400;500;600;700&display=swap',
  },
  {
    family: 'Open Sans',
    href: 'https://fonts.googleapis.com/css2?family=Open+Sans:wght@400;500;600;700&display=swap',
  },
  {
    family: 'Source Serif 4',
    href: 'https://fonts.googleapis.com/css2?family=Source+Serif+4:wght@400;500;600;700&display=swap',
  },
  {
    family: 'Playfair Display',
    href: 'https://fonts.googleapis.com/css2?family=Playfair+Display:wght@500;600;700&display=swap',
  },
  {
    family: 'Fraunces',
    href: 'https://fonts.googleapis.com/css2?family=Fraunces:wght@500;600;700&display=swap',
  },
  {
    family: 'Roboto Mono',
    href: 'https://fonts.googleapis.com/css2?family=Roboto+Mono:wght@400;500;600&display=swap',
  },
  {
    family: 'Bebas Neue',
    href: 'https://fonts.googleapis.com/css2?family=Bebas+Neue&display=swap',
  },
  {
    family: 'Caveat',
    href: 'https://fonts.googleapis.com/css2?family=Caveat:wght@500;600;700&display=swap',
  },
];
