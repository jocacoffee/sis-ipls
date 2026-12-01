/**
 * Base dos relatórios em PDF acessível (PDF marcado).
 *
 * O relatório é montado aqui em HTML semântico e convertido em PDF pelo Chromium do servidor
 * (POST /api/pdf). O Chromium transforma a estrutura do HTML em marcação do PDF:
 *  - h1–h4 viram títulos navegáveis (e o sumário de marcadores do PDF);
 *  - tabelas com <caption>, <th scope> viram tabelas com cabeçalho;
 *  - gráficos SVG com role="img" e aria-label viram figuras com texto alternativo;
 *  - <html lang="pt-BR"> e <title> definem o idioma e o título do documento.
 * Nada de script nem recurso externo: imagens e cores vão embutidas.
 */
import { BRASAO_REPUBLICA_PNG_DATA_URI } from '../../assets/brasaoDataUri';
import { chartSummary } from '../../utils/a11y';

export type RGB = [number, number, number];

export const esc = (v: unknown) =>
  String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const rgb = (c: RGB) => `rgb(${c[0]},${c[1]},${c[2]})`;
export const fmtNum = (v: number | null | undefined, digits = 0) =>
  v == null || Number.isNaN(v) ? '—' : v.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits });

const CSS = `
@page { size: A4; margin: 18mm 15mm 16mm 15mm;
  @top-center { content: var(--running, ""); font: 7pt "Noto Sans", "DejaVu Sans", Arial, sans-serif; color: #64748b; }
}
* { box-sizing: border-box; }
html { font-family: "Noto Sans", "DejaVu Sans", Arial, Helvetica, sans-serif; color: #1e293b; font-size: 9pt; line-height: 1.45; }
body { margin: 0; }
h1, h2, h3, h4 { color: #0f172a; break-after: avoid; margin: 0; }
h1 { font-size: 15pt; color: #064e3b; }
h2 { font-size: 11pt; color: #065f46; background: #f0fdf4; border: 0.6pt solid #bbf7d0; border-radius: 1.5mm; padding: 1.4mm 3mm; margin: 6mm 0 3mm; }
h3 { font-size: 10pt; margin: 4mm 0 2mm; }
h4 { font-size: 9pt; margin: 3mm 0 1.5mm; }
p { margin: 0 0 2mm; text-align: justify; }
ul { margin: 0 0 2mm; padding-left: 5mm; }
.cover { text-align: center; padding-top: 2mm; }
.cover img { width: 22mm; height: auto; }
.cover .inst { font-weight: 700; margin: 1.5mm 0 0; text-align: center; }
.cover .sub { color: #475569; font-size: 8.5pt; text-align: center; margin: 0.5mm 0 0; }
.title-box { margin: 6mm 0 4mm; border: 1.2pt solid #10b981; border-radius: 2.5mm; padding: 4mm; background: #f8fafc; text-align: center; }
.title-box h1 { margin-bottom: 1.5mm; }
.title-box p { text-align: center; margin: 0.6mm 0; }
table { border-collapse: collapse; width: 100%; margin: 1mm 0 4mm; font-size: 8pt; }
caption { caption-side: top; text-align: left; font-weight: 700; color: #0f172a; padding: 0 0 1.2mm; font-size: 8.5pt; }
th, td { border-bottom: 0.4pt solid #e2e8f0; padding: 1.2mm 1.6mm; vertical-align: top; text-align: left; }
thead th { background: #f1f5f9; color: #0f172a; font-weight: 700; }
tr { break-inside: avoid; }
td.n, th.n { text-align: right; white-space: nowrap; }
tr.total td, tr.total th { font-weight: 700; border-top: 0.8pt solid #94a3b8; }
.fig { margin: 2mm 0 4mm; break-inside: avoid; }
.figcap { font-weight: 700; font-size: 8.5pt; margin: 0 0 1mm; text-align: left; }
.kpis { display: flex; gap: 2.5mm; margin: 2mm 0 3mm; }
.kpi { flex: 1; border: 0.6pt solid #cbd5e1; border-radius: 1.5mm; padding: 2mm 2.5mm; break-inside: avoid; }
.kpi .v { font-size: 12pt; font-weight: 700; }
.kpi .l { font-size: 7.5pt; color: #475569; }
.note { font-size: 7.5pt; color: #475569; }
.alert { border-left: 2pt solid #d97706; background: #fffbeb; padding: 2mm 3mm; margin: 2mm 0 3mm; color: #92400e; break-inside: avoid; }
.highlight { display: flex; gap: 4mm; align-items: center; border: 0.6pt solid #a7f3d0; background: #f0fdf4; border-radius: 1.5mm; padding: 3mm 4mm; margin: 2mm 0 3mm; break-inside: avoid; }
.highlight .big { font-size: 15pt; font-weight: 700; color: #065f46; white-space: nowrap; }
.legend { display: flex; flex-wrap: wrap; gap: 3mm; font-size: 7.5pt; margin: 1mm 0 2mm; }
.legend span::before { content: ""; display: inline-block; width: 2.6mm; height: 2.6mm; margin-right: 1mm; vertical-align: -0.3mm; background: var(--c); }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.pb { break-before: page; }
.sign { display: flex; justify-content: space-around; margin-top: 16mm; text-align: center; font-size: 8pt; break-inside: avoid; }
.sign div { width: 65mm; border-top: 0.6pt solid #475569; padding-top: 1.5mm; }
`;

/** Documento completo. `running` é o texto do cabeçalho de todas as páginas. */
export function htmlDocument(opts: { title: string; running: string; body: string; extraCss?: string }): string {
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<title>${esc(opts.title)}</title>
<style>${CSS}
:root { --running: "${opts.running.replace(/["\\]/g, '')}"; }
@page {
  @top-center { content: "${opts.running.replace(/["\\]/g, '')}"; }
  @bottom-left { content: "Gerado pelo iPLS em ${new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}"; font: 7pt "Noto Sans", "DejaVu Sans", Arial, sans-serif; color: #64748b; }
  @bottom-right { content: "Página " counter(page) " de " counter(pages); font: 7pt "Noto Sans", "DejaVu Sans", Arial, sans-serif; color: #64748b; }
}
${opts.extraCss || ''}</style>
</head>
<body>
${opts.body}
</body>
</html>`;
}

/** Capa institucional com o brasão (imagem com texto alternativo). */
export function coverHtml(o: { lines: string[]; title: string; subtitle: string[] }): string {
  return `<header class="cover">
  <img src="${BRASAO_REPUBLICA_PNG_DATA_URI}" alt="Brasão da República Federativa do Brasil">
  ${o.lines.map((l, i) => `<p class="${i === 0 ? 'inst' : 'sub'}">${esc(l)}</p>`).join('\n  ')}
  <div class="title-box">
    <h1>${esc(o.title)}</h1>
    ${o.subtitle.map(s => `<p>${esc(s)}</p>`).join('\n    ')}
  </div>
</header>`;
}

export interface Col {
  title: string;
  num?: boolean;
  width?: string;
}

/**
 * Tabela acessível: legenda (caption), cabeçalho de coluna (th scope=col) e primeira coluna como
 * cabeçalho de linha (th scope=row), para o leitor dizer "Escopo 2, Emissões: 1.234".
 */
export function tableHtml(caption: string, cols: Col[], rows: (string | number | null)[][], opts: { totalLast?: boolean; captionHidden?: boolean; headBg?: string } = {}): string {
  const head = cols
    .map(c => {
      const style = [c.width ? `width:${c.width}` : '', opts.headBg ? `background:${opts.headBg}` : ''].filter(Boolean).join(';');
      return `<th scope="col"${c.num ? ' class="n"' : ''}${style ? ` style="${style}"` : ''}>${esc(c.title)}</th>`;
    })
    .join('');
  const body = rows
    .map((r, i) => {
      const cells = r
        .map((v, k) => {
          const cls = cols[k]?.num ? ' class="n"' : '';
          return k === 0 ? `<th scope="row"${cls}>${esc(v)}</th>` : `<td${cls}>${esc(v)}</td>`;
        })
        .join('');
      return `<tr${opts.totalLast && i === rows.length - 1 ? ' class="total"' : ''}>${cells}</tr>`;
    })
    .join('\n');
  return `<table>
<caption${opts.captionHidden ? ' class="sr"' : ''}>${esc(caption)}</caption>
<thead><tr>${head}</tr></thead>
<tbody>
${body}
</tbody>
</table>`;
}

// ------------------------------------------------------------------ gráficos (SVG com texto alternativo)

const svgOpen = (w: number, h: number, alt: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(alt)}" viewBox="0 0 ${w} ${h}" width="100%" style="max-height:${Math.round(h * 0.75)}pt" font-family="Noto Sans, DejaVu Sans, Arial, sans-serif">`;

/** Barras horizontais, uma série. */
export function hbarsSvg(title: string, items: { label: string; value: number | null; color?: RGB }[], o: { unit?: string; fmt: (v: number) => string; color?: RGB }): string {
  const rowH = 18;
  const w = 520;
  const labelW = 150;
  const valueW = 70;
  const barW = w - labelW - valueW - 8;
  const h = items.length * rowH + 6;
  const max = Math.max(...items.map(i => i.value ?? 0), 0) || 1;
  const alt = chartSummary('Gráfico de barras', title, [{ labels: items.map(i => i.label), values: items.map(i => i.value) }], { unit: o.unit });
  const rows = items
    .map((it, k) => {
      const y = k * rowH + 3;
      const bw = it.value == null ? 0 : Math.max(1, (it.value / max) * barW);
      return `<text x="0" y="${y + 12}" font-size="10" fill="#334155">${esc(it.label.length > 28 ? it.label.slice(0, 27) + '…' : it.label)}</text>
<rect x="${labelW}" y="${y + 2}" width="${barW}" height="11" fill="#f1f5f9" rx="2"/>
${it.value == null ? '' : `<rect x="${labelW}" y="${y + 2}" width="${bw}" height="11" fill="${rgb(it.color || o.color || [5, 150, 105])}" rx="2"/>`}
<text x="${w}" y="${y + 12}" font-size="10" text-anchor="end" fill="#334155">${it.value == null ? 'sem cálculo' : esc(o.fmt(it.value))}</text>`;
    })
    .join('\n');
  return `<div class="fig"><p class="figcap">${esc(title)}</p>${svgOpen(w, h, alt)}${rows}</svg></div>`;
}

/** Barras verticais por categoria (ex.: anos), com destaque opcional e linha de meta. */
export function vbarsSvg(
  title: string,
  items: { label: string; value: number | null; strong?: boolean }[],
  o: { unit?: string; fmt: (v: number) => string; color?: RGB; strongColor?: RGB; target?: number | null; height?: number }
): string {
  const w = 520;
  const h = o.height || 170;
  const top = 18;
  const base = h - 22;
  const vals = items.map(i => i.value ?? 0);
  const max = Math.max(...vals, o.target || 0, 0) * 1.12 || 1;
  const slot = w / Math.max(1, items.length);
  const bw = Math.min(44, slot * 0.6);
  const alt = chartSummary('Gráfico de barras', title, [{ labels: items.map(i => i.label), values: items.map(i => i.value) }], {
    unit: o.unit,
    extra: o.target ? `Meta: ${o.fmt(o.target)}.` : undefined
  });
  const bars = items
    .map((it, k) => {
      const cx = slot * k + slot / 2;
      const v = it.value ?? 0;
      const bh = v > 0 ? Math.max(1, (v / max) * (base - top)) : 0;
      const col = rgb(it.strong ? o.strongColor || [6, 78, 59] : o.color || [5, 150, 105]);
      return `${bh ? `<rect x="${cx - bw / 2}" y="${base - bh}" width="${bw}" height="${bh}" fill="${col}" rx="2"/>` : ''}
<text x="${cx}" y="${base - bh - 4}" font-size="9.5" text-anchor="middle" fill="#334155"${it.strong ? ' font-weight="700"' : ''}>${it.value == null ? '—' : esc(o.fmt(v))}</text>
<text x="${cx}" y="${base + 14}" font-size="10" text-anchor="middle" fill="${it.strong ? '#0f172a' : '#64748b'}"${it.strong ? ' font-weight="700"' : ''}>${esc(it.label)}</text>`;
    })
    .join('\n');
  const target =
    o.target && o.target > 0
      ? (() => {
          const ty = base - (o.target / max) * (base - top);
          return `<line x1="0" x2="${w}" y1="${ty}" y2="${ty}" stroke="#d97706" stroke-width="1.4" stroke-dasharray="5 3"/><text x="${w}" y="${ty - 3}" font-size="9" text-anchor="end" fill="#b45309">Meta: ${esc(o.fmt(o.target))}</text>`;
        })()
      : '';
  return `<div class="fig"><p class="figcap">${esc(title)}</p>${svgOpen(w, h, alt)}<line x1="0" x2="${w}" y1="${base}" y2="${base}" stroke="#cbd5e1"/>${bars}${target}</svg></div>`;
}

/** Barras empilhadas por ano (séries com cor própria), com legenda em texto. */
export function stackedSvg(
  title: string,
  years: { label: string; parts: (number | null)[]; total: number | null; strong?: boolean }[],
  series: { name: string; color: RGB }[],
  o: { unit?: string; fmt: (v: number) => string }
): string {
  const w = 520;
  const h = 190;
  const top = 16;
  const base = h - 22;
  const max = Math.max(...years.map(y => y.total || 0), 0) * 1.12 || 1;
  const slot = w / Math.max(1, years.length);
  const bw = Math.min(50, slot * 0.55);
  const alt = chartSummary(
    'Gráfico de barras empilhadas',
    title,
    [
      ...series.map((s, i) => ({ label: s.name, labels: years.map(y => y.label), values: years.map(y => y.parts[i]) })),
      { label: 'Total', labels: years.map(y => y.label), values: years.map(y => y.total) }
    ],
    { unit: o.unit }
  );
  const bars = years
    .map((y, k) => {
      const cx = slot * k + slot / 2;
      let yTop = base;
      const segs = y.parts
        .map((v, i) => {
          if (!v || v <= 0) return '';
          const bh = (v / max) * (base - top);
          yTop -= bh;
          return `<rect x="${cx - bw / 2}" y="${yTop}" width="${bw}" height="${bh}" fill="${rgb(series[i].color)}" stroke="#fff" stroke-width="0.8"/>`;
        })
        .join('');
      return `${segs}<text x="${cx}" y="${yTop - 4}" font-size="9.5" text-anchor="middle" fill="#334155"${y.strong ? ' font-weight="700"' : ''}>${y.total == null ? '' : esc(o.fmt(y.total))}</text>
<text x="${cx}" y="${base + 14}" font-size="10" text-anchor="middle" fill="${y.strong ? '#0f172a' : '#64748b'}"${y.strong ? ' font-weight="700"' : ''}>${esc(y.label)}</text>`;
    })
    .join('\n');
  const legend = `<div class="legend" aria-hidden="true">${series.map(s => `<span style="--c:${rgb(s.color)}">${esc(s.name)}</span>`).join('')}</div>`;
  return `<div class="fig"><p class="figcap">${esc(title)}</p>${legend}${svgOpen(w, h, alt)}<line x1="0" x2="${w}" y1="${base}" y2="${base}" stroke="#cbd5e1"/>${bars}</svg></div>`;
}

/** Barra horizontal segmentada (partes de um todo), com legenda em texto. */
export function segmentedBarSvg(title: string, parts: { label: string; value: number; color: RGB }[]): string {
  const total = parts.reduce((s, p) => s + p.value, 0) || 1;
  const w = 520;
  let x = 0;
  const segs = parts
    .map(p => {
      const sw = (p.value / total) * w;
      const r = sw > 0 ? `<rect x="${x}" y="0" width="${sw}" height="14" fill="${rgb(p.color)}"/>` : '';
      x += sw;
      return r;
    })
    .join('');
  const alt = `${title}: ${parts.map(p => `${p.label} ${p.value} (${fmtNum((p.value / total) * 100, 0)}%)`).join('; ')}.`;
  const legend = `<div class="legend" aria-hidden="true">${parts.map(p => `<span style="--c:${rgb(p.color)}">${esc(p.label)}: ${p.value}</span>`).join('')}</div>`;
  return `<div class="fig"><p class="figcap">${esc(title)}</p>${svgOpen(w, 14, alt)}<rect width="${w}" height="14" fill="#f1f5f9"/>${segs}</svg>${legend}</div>`;
}

// ------------------------------------------------------------------ envio ao servidor

/** Gera o PDF acessível no servidor e baixa o arquivo. Lança erro se o servidor não conseguir. */
export async function downloadAccessiblePdf(html: string, filename: string): Promise<void> {
  const res = await fetch('/api/pdf', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ html, filename })
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `HTTP ${res.status}`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
