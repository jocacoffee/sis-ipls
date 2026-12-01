/**
 * Relatório anual do PLS em HTML acessível (vira PDF marcado no servidor).
 * Mesmo conteúdo do PDF em jsPDF (services/pdfGenerator.ts → generateProgrammaticPdf), que fica
 * como reserva: capa, sumário executivo, painel de cumprimento, temas (cores da tela) com tabela,
 * gráfico e análise de cada indicador, ODS buscados, capítulos do relatório e assinaturas.
 */
import type { AnnualReportAIData, AnnualReportSection, FiveYearIndicatorSeries, Indicator, IndicatorCalculationResult, IndicatorTarget, PLSTheme } from '../../types';
import { OFFICIAL_THEMES } from '../../data/officialThemes';
import { odsForTheme } from '../../data/themeOds';
import { generateIndicatorNarrativeAnalysis } from '../indicatorAnalysisText';
import { themePdfColors } from '../themePdfPalette';
import { coverHtml, esc, htmlDocument, rgb, segmentedBarSvg, tableHtml, vbarsSvg } from './base';

type Perf = { indicator: Indicator; target?: IndicatorTarget; result: IndicatorCalculationResult };

const STATUS_LABEL: Record<string, string> = {
  META_ATINGIDA: 'Meta atingida',
  EM_CONFORMIDADE: 'Em conformidade',
  ATENCAO: 'Atenção',
  EM_VALIDACAO: 'Atenção',
  RISCO: 'Risco de desvio',
  SEM_DADOS: 'Sem dados',
  SEM_META: 'Sem meta',
  VARIAVEL_GERAL: 'Variável geral'
};
const STATUS_COLOR: Record<string, string> = {
  META_ATINGIDA: '#047857',
  EM_CONFORMIDADE: '#0f766e',
  ATENCAO: '#b45309',
  EM_VALIDACAO: '#b45309',
  RISCO: '#b91c1c',
  SEM_DADOS: '#64748b',
  SEM_META: '#64748b',
  VARIAVEL_GERAL: '#64748b'
};

const num = (v?: number | null, keepZero = false) =>
  v === undefined || v === null || (!keepZero && v <= 0) ? '—' : Math.abs(v) >= 1000 ? Math.round(v).toLocaleString('pt-BR') : Number(v.toFixed(1)).toLocaleString('pt-BR');

function compareCodes(a: string, b: string): number {
  const pa = a.split('.').map(x => parseInt(x, 10) || 0);
  const pb = b.split('.').map(x => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return a.localeCompare(b);
}

const paragraphs = (t: string) =>
  String(t || '')
    .split(/\n\s*\n|\n/)
    .map(s => s.trim())
    .filter(Boolean)
    .map(s => `<p>${esc(s)}</p>`)
    .join('\n');

export function annualReportHtml(o: {
  organizationName: string;
  orgLabels?: { acronym: string; fileTag: string; letterhead: string; directionRole: string };
  year: number;
  sections: AnnualReportSection[];
  aiData?: AnnualReportAIData | null;
  historicalSeries: FiveYearIndicatorSeries[];
  performances: Perf[];
  themes?: PLSTheme[];
}): string {
  const { organizationName, orgLabels, year, sections, aiData, historicalSeries, performances } = o;
  const themes = o.themes && o.themes.length ? o.themes : OFFICIAL_THEMES;
  const acr = orgLabels?.acronym || organizationName;
  const out: string[] = [];

  out.push(
    coverHtml({
      lines: ['REPÚBLICA FEDERATIVA DO BRASIL', 'PODER JUDICIÁRIO FEDERAL', orgLabels?.letterhead || `JUSTIÇA FEDERAL — ${organizationName.toUpperCase()}`, 'Comissão Permanente de Gestão Socioambiental do PLS'],
      title: 'Relatório Anual de Acompanhamento e Cumprimento do PLS',
      subtitle: [
        `Exercício de referência: ${year} · Ciclo quinquenal 2021–2026`,
        'Conformidade normativa: art. 22 da Resolução CNJ nº 400/2021 e Resolução CNJ nº 594/2024 (Justiça Carbono Zero)'
      ]
    })
  );
  out.push('<main>');

  // Sumário executivo
  const executive = aiData?.executiveSummary || sections[0]?.content || '';
  if (executive) out.push('<h2>Sumário executivo da administração (destaques do exercício)</h2>', paragraphs(executive));

  // 1. Painel
  const count = (...st: string[]) => performances.filter(p => st.includes(p.result.status)).length;
  const total = performances.length;
  const ating = count('META_ATINGIDA');
  const conf = count('EM_CONFORMIDADE');
  const aten = count('ATENCAO', 'EM_VALIDACAO');
  const risco = count('RISCO');
  const semDados = count('SEM_DADOS');
  const semMeta = count('SEM_META', 'VARIAVEL_GERAL');
  const pct = (n: number) => `${Math.round((n / Math.max(1, total)) * 100)}%`;
  out.push(`<h2>1. Painel executivo de cumprimento das metas socioambientais (${year})</h2>`);
  out.push(`<div class="kpis">
  <div class="kpi"><div class="l">Total de indicadores</div><div class="v">${total}</div><div class="l">${themes.length} temas do PLS</div></div>
  <div class="kpi" style="border-color:#6ee7b7"><div class="l">Metas atingidas</div><div class="v" style="color:#047857">${ating} (${pct(ating)})</div></div>
  <div class="kpi" style="border-color:#99f6e4"><div class="l">Em conformidade</div><div class="v" style="color:#0f766e">${conf} (${pct(conf)})</div></div>
  <div class="kpi" style="border-color:#fde68a"><div class="l">Em atenção ou risco</div><div class="v" style="color:#b45309">${aten + risco}</div></div>
</div>`);
  out.push(
    segmentedBarSvg('Situação dos indicadores no exercício', [
      { label: 'Atingidas', value: ating, color: [16, 185, 129] },
      { label: 'Em conformidade', value: conf, color: [20, 184, 166] },
      { label: 'Em atenção', value: aten, color: [245, 158, 11] },
      { label: 'Risco de desvio', value: risco, color: [239, 68, 68] },
      { label: 'Sem dados', value: semDados, color: [148, 163, 184] },
      { label: 'Sem meta ou variável geral', value: semMeta, color: [203, 213, 225] }
    ])
  );

  // 2. Temas
  out.push(
    '<h2 class="pb">2. Demonstrativo analítico dos temas, metas e gráficos do PLS</h2>',
    `<p>Demonstrativo por indicador e meta, com gráficos da série histórica (${year - 4} a ${year}) e textos explicativos.</p>`
  );
  const sortedThemes = [...themes].sort((a, b) => (parseInt(a.code, 10) || 0) - (parseInt(b.code, 10) || 0));
  for (const theme of sortedThemes) {
    const perfs = performances
      .filter(p => p.indicator.themeId === theme.id || p.indicator.code.startsWith(`${theme.code}.`))
      .sort((a, b) => compareCodes(a.indicator.code, b.indicator.code));
    if (!perfs.length) continue;
    const tc = themePdfColors(theme.code);
    out.push(`<section aria-label="Tema ${esc(theme.code)}: ${esc(theme.name)}">`);
    out.push(
      `<h3 style="background:${rgb(tc.light)};border:0.6pt solid ${rgb(tc.border)};border-left:2.5mm solid ${rgb(tc.main)};color:${rgb(tc.text)};padding:1.6mm 3mm;border-radius:1.2mm">` +
        `Tema ${esc(theme.code)} — ${esc(theme.name)} <span style="font-weight:400;font-size:8pt">(${esc(theme.cnjCategory || 'CNJ')} · ${perfs.length} indicadores)</span></h3>`
    );
    out.push(
      tableHtml(
        `Indicadores do tema ${theme.code} — ${theme.name}, exercício ${year}`,
        [
          { title: 'Indicador' },
          { title: 'Unidade' },
          { title: 'Baseline', num: true },
          { title: `Meta ${year}`, num: true },
          { title: 'Realizado', num: true },
          { title: 'Projeção', num: true },
          { title: 'Situação' }
        ],
        perfs.map(p => [
          `${p.indicator.code} ${p.indicator.name}`,
          p.indicator.unit,
          num(p.result.baselineValue),
          num(p.result.targetValue),
          num(p.result.accumulatedValue),
          num(p.result.annualProjection),
          STATUS_LABEL[p.result.status] || p.result.status
        ]),
        { captionHidden: true, headBg: rgb(tc.border) }
      )
    );

    const seriesList = historicalSeries.filter(s => s.themeId === theme.id || s.code.startsWith(`${theme.code}.`));
    for (const series of seriesList) {
      const perf = perfs.find(p => p.indicator.id === series.indicatorId || p.indicator.code === series.code);
      const target = perf?.target;
      const st = perf?.result?.status || 'SEM_DADOS';
      const narrative = generateIndicatorNarrativeAnalysis(series, target, perf?.result, year);
      const years = [year - 4, year - 3, year - 2, year - 1, year];
      const targetVal = series.target2026 || target?.targetValue || 0;
      out.push(`<article style="border:0.6pt solid #e2e8f0;border-left:1.2mm solid ${rgb(tc.main)};border-radius:1.5mm;padding:2mm 2.5mm;margin:0 0 2.5mm;break-inside:avoid">`);
      out.push(
        `<h4>${esc(series.code)} — ${esc(series.name)} (${esc(series.unit)}) <span style="font-weight:700;color:${STATUS_COLOR[st] || '#334155'}">· ${esc(STATUS_LABEL[st] || st)}</span></h4>`
      );
      out.push(
        `<p class="note">Baseline: ${num(series.baseline?.value ?? target?.baselineValue)} · Meta ${year}: ${num(series.target2026 ?? target?.targetValue)} · ` +
          `Realizado ${year}: ${num(series.years[year]?.total, true)} · Variação em 5 anos: ${series.fiveYearChangePct > 0 ? '+' : ''}${series.fiveYearChangePct}%</p>`
      );
      out.push('<div style="display:flex;gap:3.5mm;align-items:flex-start"><div style="flex:0 0 36%">');
      out.push(
        vbarsSvg(
          `${series.code} ${series.name}: série ${year - 4}–${year} (${series.unit})`,
          years.map(y => ({ label: String(y), value: series.years[y]?.total ?? null, strong: y === year })),
          { unit: series.unit, fmt: v => num(v, true), color: tc.main, strongColor: tc.text, target: targetVal || null, height: 230 }
        )
      );
      out.push('</div><div class="narr" style="flex:1;font-size:7.6pt;line-height:1.35">');
      out.push(
        `<p style="font-size:8.5pt;font-weight:700;margin:1mm 0;color:${rgb(tc.text)}">Análise da meta e evolução quinquenal</p>`,
        `<p><strong>Meta aprovada:</strong> ${esc(narrative.targetDescription)}</p>`,
        `<p><strong>Alcance do indicador:</strong> ${esc(narrative.achievementDescription)}</p>`,
        `<p><strong>Comparação com anos anteriores (${year - 4}–${year}):</strong> ${esc(narrative.historicalComparison)}</p>`,
        '</div></div>',
        '</article>'
      );
    }

    const ods = odsForTheme(theme.code);
    if (ods.length) {
      out.push(
        `<footer style="border-top:0.6pt solid ${rgb(tc.border)};padding-top:1.5mm;margin:1mm 0 5mm">` +
          `<p class="note" style="font-weight:700">Objetivos de Desenvolvimento Sustentável (Agenda 2030 da ONU) buscados com este tema:</p><ul style="list-style:none;padding:0;display:flex;flex-wrap:wrap;gap:3mm">` +
          ods
            .map(
              d =>
                `<li style="display:flex;align-items:center;gap:1.5mm"><span aria-hidden="true" style="display:inline-block;background:${rgb(d.rgb)};color:#fff;font-weight:700;border-radius:1mm;padding:0.6mm 1.6mm;font-size:8pt">ODS ${d.number}</span>` +
                `<span style="font-size:8pt;font-weight:700;color:${rgb(d.rgb.map(c => Math.round(c * 0.7)) as [number, number, number])}">ODS ${d.number} — ${esc(d.name)}</span></li>`
            )
            .join('') +
          '</ul></footer>'
      );
    }
    out.push('</section>');
  }

  // Capítulos do relatório
  out.push('<h2 class="pb">3. Capítulos do relatório anual</h2>');
  for (const sec of sections) {
    out.push(`<section><h3>${esc(sec.title)}</h3>`);
    if (sec.highlight) {
      out.push(`<div class="highlight"><div><div class="big">${esc(sec.highlight.value)}</div><div class="note">${esc(sec.highlight.label)}</div></div><p class="note">${esc(sec.highlight.note)}</p></div>`);
    }
    out.push(paragraphs(sec.content), '</section>');
  }

  out.push(
    `<p class="note" style="margin-top:8mm"><em>Relatório emitido pela plataforma iPLS em ${new Date().toLocaleDateString('pt-BR')} às ${new Date().toLocaleTimeString('pt-BR')}, com rastreabilidade ao SEI / PLS-Jud e conformidade com as Resoluções CNJ 400/2021 e 594/2024.</em></p>`,
    `<div class="sign"><div>Coordenação da Comissão Gestora do PLS — ${esc(acr)}</div><div>${esc(orgLabels?.directionRole || 'Direção do Foro')}</div></div>`,
    '</main>'
  );

  return htmlDocument({
    title: `Relatório Anual do PLS ${year} — ${acr}`,
    running: `PODER JUDICIÁRIO · JUSTIÇA FEDERAL (${organizationName.toUpperCase()}) · RELATÓRIO ANUAL DO PLS ${year}`,
    body: out.join('\n'),
    extraCss: '.narr p { text-align: left; margin: 0 0 1.2mm; } article h4 { margin-top: 0; } article .fig { margin: 0; } article .figcap { font-size: 7pt; }'
  });
}
