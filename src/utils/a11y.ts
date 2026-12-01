/**
 * Apoio à acessibilidade (leitores de tela).
 *
 * Os gráficos são desenhos (SVG): para quem usa leitor de tela, cada um recebe role="img" e um
 * resumo em texto com os mesmos números (chartSummary). Os gráficos com visão em tabela continuam
 * oferecendo a tabela como alternativa completa.
 */
const fmt = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 2 });

export const MONTHS_PT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/** "Gráfico de barras: Consumo de energia (kWh). 2025: 1.234; 2026: 1.100. Meta: 1.000." */
export function chartSummary(
  kind: string,
  title: string,
  series: { label?: string; labels: (string | number)[]; values: (number | null | undefined)[] }[],
  opts: { unit?: string; extra?: string } = {}
): string {
  const parts = series.map(s => {
    const pts = s.labels
      .map((l, i) => (s.values[i] == null || Number.isNaN(s.values[i] as number) ? null : `${l}: ${fmt(s.values[i] as number)}`))
      .filter(Boolean);
    const body = pts.length ? pts.join('; ') : 'sem dados';
    return s.label ? `${s.label}: ${body}` : body;
  });
  return `${kind}: ${title}${opts.unit && !title.includes(opts.unit) ? ` (${opts.unit})` : ''}. ${parts.join('. ')}.${opts.extra ? ` ${opts.extra}` : ''}`;
}

/** Aciona com Enter ou Espaço um elemento que não é botão nativo (role="button"). */
export const onActivateKey = (fn: () => void) => (e: { key: string; preventDefault: () => void }) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    fn();
  }
};
