/**
 * Cores de cada Tema do PLS para o PDF (jsPDF usa RGB), na mesma família de cores da tela
 * (src/components/themeStyles.ts). Tons da paleta do Tailwind:
 * light = 50 (fundo), border = 200, main = 500 (barras), strong = 600 (ano corrente), text = 800.
 */
type RGB = [number, number, number];
export interface ThemePdfColors {
  light: RGB;
  border: RGB;
  main: RGB;
  strong: RGB;
  text: RGB;
}

const hex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const fam = (light: string, border: string, main: string, strong: string, text: string): ThemePdfColors => ({
  light: hex(light),
  border: hex(border),
  main: hex(main),
  strong: hex(strong),
  text: hex(text)
});

const FAMILIES = {
  slate: fam('#f8fafc', '#e2e8f0', '#64748b', '#475569', '#1e293b'),
  amber: fam('#fffbeb', '#fde68a', '#f59e0b', '#d97706', '#92400e'),
  orange: fam('#fff7ed', '#fed7aa', '#f97316', '#ea580c', '#9a3412'),
  cyan: fam('#ecfeff', '#a5f3fc', '#06b6d4', '#0891b2', '#155e75'),
  zinc: fam('#fafafa', '#e4e4e7', '#71717a', '#52525b', '#27272a'),
  yellow: fam('#fefce8', '#fef08a', '#eab308', '#ca8a04', '#854d0e'),
  blue: fam('#eff6ff', '#bfdbfe', '#3b82f6', '#2563eb', '#1e40af'),
  lime: fam('#f7fee7', '#d9f99d', '#84cc16', '#65a30d', '#3f6212'),
  stone: fam('#fafaf9', '#e7e5e4', '#78716c', '#57534e', '#292524'),
  teal: fam('#f0fdfa', '#99f6e4', '#14b8a6', '#0d9488', '#115e59'),
  indigo: fam('#eef2ff', '#c7d2fe', '#6366f1', '#4f46e5', '#3730a3'),
  violet: fam('#f5f3ff', '#ddd6fe', '#8b5cf6', '#7c3aed', '#5b21b6'),
  sky: fam('#f0f9ff', '#bae6fd', '#0ea5e9', '#0284c7', '#075985'),
  red: fam('#fef2f2', '#fecaca', '#ef4444', '#dc2626', '#991b1b'),
  gray: fam('#f9fafb', '#e5e7eb', '#6b7280', '#4b5563', '#1f2937'),
  fuchsia: fam('#fdf4ff', '#f5d0fe', '#d946ef', '#c026d3', '#86198f'),
  pink: fam('#fdf2f8', '#fbcfe8', '#ec4899', '#db2777', '#9d174d'),
  purple: fam('#faf5ff', '#e9d5ff', '#a855f7', '#9333ea', '#6b21a8'),
  rose: fam('#fff1f2', '#fecdd3', '#f43f5e', '#e11d48', '#9f1239'),
  green: fam('#f0fdf4', '#bbf7d0', '#22c55e', '#16a34a', '#166534'),
  emerald: fam('#ecfdf5', '#a7f3d0', '#10b981', '#059669', '#065f46')
};

/** Mesma ordem de themeStyles.ts (tema 1 = slate … tema 21 = emerald). */
const BY_THEME: (keyof typeof FAMILIES)[] = [
  'slate', 'amber', 'orange', 'cyan', 'zinc', 'yellow', 'blue', 'lime', 'stone', 'teal', 'indigo',
  'violet', 'sky', 'red', 'gray', 'fuchsia', 'pink', 'purple', 'rose', 'green', 'emerald'
];

export function themePdfColors(code?: string | null): ThemePdfColors {
  const n = Number(String(code || '').replace(/\D+/g, ''));
  return FAMILIES[BY_THEME[n - 1]] || FAMILIES.emerald;
}
