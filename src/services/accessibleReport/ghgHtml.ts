/**
 * Inventário de GEE de um órgão e exercício em HTML acessível (vira PDF marcado no servidor).
 * Mesmo conteúdo do PDF em jsPDF (services/ghgPdf.ts), que fica como reserva.
 */
import {
  commercialFuelFactors,
  FUEL_EF,
  FUGITIVE_GASES,
  GWP,
  TREE_BIOMES,
  treeBiomeFor,
  treeFactorNote,
  YEAR_FACTORS
} from '../ghgInventory';
import { comparableVariation, fmtT, GHGInventoryData, topEntries, treesOf as treesOfOrg } from '../ghgReport';
import { coverHtml, esc, fmtNum, hbarsSvg, htmlDocument, RGB, stackedSvg, tableHtml, vbarsSvg } from './base';

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const SCOPE_COLOR: Record<1 | 2 | 3, RGB> = { 1: [5, 150, 105], 2: [217, 119, 6], 3: [37, 99, 235] };

export function ghgInventoryHtml(o: {
  data: GHGInventoryData;
  year: number;
  labels: { acronym: string; fileTag: string; letterhead: string };
  organizationName: string;
}): string {
  const { data, year, labels, organizationName } = o;
  const inv = data.series.find(s => s.year === year);
  if (!inv) throw new Error(`Sem inventário calculado para ${year}.`);
  const prev = data.series.find(s => s.year === year - 1);
  const travel = data.travel[year];
  const biome = treeBiomeFor(data.orgId);
  const treesOf = (t: number | null | undefined) => treesOfOrg(t, data.orgId);
  const p = (t: string, cls = '') => `<p${cls ? ` class="${cls}"` : ''}>${esc(t)}</p>`;
  const parts: string[] = [];

  parts.push(
    coverHtml({
      lines: ['PODER JUDICIÁRIO', labels.letterhead],
      title: 'Inventário de Emissões de Gases de Efeito Estufa',
      subtitle: [
        `Exercício de ${year} · ${organizationName}`,
        'Programa Justiça Carbono Zero (Resolução CNJ nº 594/2024) · Ferramenta GHG Protocol (Programa Brasileiro GHG Protocol/FGV)'
      ]
    })
  );

  // 1. Emissões por escopo
  parts.push('<main>', '<h2>1. Emissões por escopo</h2>');
  const totalTrees = treesOf(inv.total);
  if (inv.total != null && totalTrees) {
    parts.push(`<div class="highlight">
  <div><div class="big">${esc(fmtT(inv.total))} tCO₂e</div><div class="note">emitidas em ${year}</div></div>
  <div><div class="big">${esc(totalTrees.toLocaleString('pt-BR'))}</div><div class="note">árvores equivalentes</div></div>
  <p class="note">Número de árvores nativas ${esc(TREE_BIOMES[biome].of)} necessárias para fixar, em 20 anos de crescimento, as emissões de ${year} (${esc(treeFactorNote(biome))}). Estimativa de divulgação, não fator oficial de compensação.</p>
</div>`);
  }
  const scope1Fug = inv.lines.filter(l => l.key.startsWith('fugitiva-') && !l.excluded).reduce((s, l) => s + (l.tCO2e || 0), 0);
  parts.push(
    tableHtml(
      `Emissões de ${year} por escopo`,
      [{ title: 'Escopo' }, { title: 'Fontes' }, { title: 'Emissões (tCO₂e)', num: true }, { title: 'Árvores equivalentes', num: true }],
      [
        ['Escopo 1', `Combustão móvel (gasolina, etanol, diesel)${scope1Fug > 0 ? ' e emissões fugitivas' : ''}`, fmtT(inv.scope1), fmtNum(treesOf(inv.scope1))],
        ['Escopo 2', 'Energia elétrica adquirida (abordagem por localização)', fmtT(inv.scope2), fmtNum(treesOf(inv.scope2))],
        ['Escopo 3', 'Viagens aéreas a serviço', fmtT(inv.scope3), fmtNum(treesOf(inv.scope3))],
        ['Total', '', fmtT(inv.total), fmtNum(treesOf(inv.total))]
      ],
      { totalLast: true }
    )
  );
  parts.push(
    hbarsSvg(
      'Emissões por escopo (tCO₂e)',
      ([1, 2, 3] as const).map(sc => ({ label: `Escopo ${sc}`, value: sc === 1 ? inv.scope1 : sc === 2 ? inv.scope2 : inv.scope3, color: SCOPE_COLOR[sc] })),
      { unit: 'tCO₂e', fmt: v => fmtT(v) }
    )
  );
  const v = comparableVariation(inv, prev);
  if (inv.biogenic != null && inv.biogenic > 0) parts.push(p(`Emissões de CO₂ biogênico (relatadas à parte, fora do total): ${fmtT(inv.biogenic)} tCO₂.`));
  if (v != null) parts.push(p(`Variação do total em relação a ${year - 1} (${fmtT(prev!.total)} tCO₂e): ${v > 0 ? '+' : ''}${fmtT(v, 1)}%.`));
  if (inv.reported12 != null) parts.push(p(`Escopos 1 e 2 informados ao CNJ (GEE1e2): ${fmtT(inv.reported12)} tCO₂e; calculados pelo iPLS: ${fmtT(inv.total12)} tCO₂e.`));
  if (inv.scope3Reported != null) parts.push(p(`Escopo 3 informado ao CNJ (GEE-Esc3): ${fmtT(inv.scope3Reported)} tCO₂e; viagens calculadas pelo iPLS: ${fmtT(inv.scope3)} tCO₂e.`));
  if (inv.injectedKwh != null && inv.injectedKwh > 0) {
    parts.push(
      p(
        `Geração própria: ${fmtNum(Math.round(inv.injectedKwh))} kWh injetados na rede (kWhI)` +
          (inv.avoidedTCO2e != null ? `, que evitaram cerca de ${fmtT(inv.avoidedTCO2e)} tCO₂ na geração da rede` : '') +
          '. Valor informativo, fora do total: pelo GHG Protocol, a energia exportada não abate o escopo 2.'
      )
    );
  }
  const notes = [...inv.warnings];
  if (inv.energyMonths > 0 && inv.energyMonths < 12) notes.push(`Exercício parcial: energia elétrica lançada em ${inv.energyMonths} de 12 meses.`);
  if (inv.provisional) notes.push('Há fator de emissão provisório (fator do SIN do ano ainda não publicado pelo MCTI; usado o último disponível).');
  if (notes.length) parts.push(`<section class="alert" aria-label="Observações"><h3>Observações</h3><ul>${notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul></section>`);

  // 2. Memória de cálculo
  parts.push('<h2>2. Memória de cálculo</h2>');
  parts.push(
    tableHtml(
      'Memória de cálculo por fonte de emissão',
      [{ title: 'Fonte' }, { title: 'Escopo' }, { title: 'Dado de atividade', num: true }, { title: 'Fator', num: true }, { title: 'Origem do fator' }, { title: 'tCO₂e', num: true }],
      inv.lines.map(l => [
        `${l.source} (${l.indicatorCode})${l.excluded ? ' — fora do total' : ''}`,
        String(l.scope),
        l.activity == null ? 'sem dado' : `${l.activityUnit === 'tCO₂e' ? fmtT(l.activity) : fmtNum(l.activity)} ${l.activityUnit}`,
        l.factor == null ? '—' : `${fmtT(l.factor, l.factorUnit.startsWith('GWP') ? 1 : 4)} ${l.factorUnit}`,
        `${l.factorSource}${l.provisional ? ' (provisório)' : ''}${l.warning ? `. ${l.warning}` : ''}`,
        l.tCO2e == null ? '—' : fmtT(l.tCO2e)
      ])
    )
  );

  // 3. Viagens
  let n = 3;
  if (travel && travel.trips > 0) {
    parts.push(`<h2>${n++}. Viagens a serviço (escopo 3)</h2>`);
    parts.push(
      p(
        `${fmtNum(travel.trips)} trechos aéreos, ${fmtNum(travel.km)} km e ${fmtT(travel.tCO2e)} tCO₂e (${fmtNum(treesOf(travel.tCO2e))} árvores equivalentes). ` +
          'Fonte: painel de BI de viagens; emissões somadas trecho a trecho (distância do trecho × fator da faixa de distância).' +
          (travel.panelRefreshedAt ? ` Painel atualizado em ${new Date(travel.panelRefreshedAt).toLocaleDateString('pt-BR')}.` : '')
      )
    );
    parts.push(hbarsSvg('Destinos mais escolhidos (trechos)', topEntries(travel.byDestination, x => x, 8).map(([k, c]) => ({ label: k, value: c })), { unit: 'trechos', fmt: x => fmtNum(x) }));
    parts.push(hbarsSvg('Trajetos de maior emissão (tCO₂e)', topEntries(travel.byRoute, x => x.t, 8).map(([k, r]) => ({ label: k, value: r.t })), { unit: 'tCO₂e', fmt: x => fmtT(x, 1) }));
    const byUnit = travel.byOrg.length > 1;
    parts.push(
      vbarsSvg(
        byUnit ? 'Emissão por unidade (tCO₂e)' : 'Emissão por mês (tCO₂e)',
        byUnit
          ? [...travel.byOrg].sort((a, b) => b.t - a.t).map(x => ({ label: x.acronym.replace('TRF1-2G', 'TRF1'), value: x.t }))
          : travel.byMonth.map((m, i) => ({ label: MONTHS[i], value: m.t })),
        { unit: 'tCO₂e', fmt: x => fmtT(x, x >= 100 ? 0 : 1) }
      )
    );
    parts.push(
      tableHtml(
        'Trechos por faixa de distância',
        [{ title: 'Faixa de distância' }, { title: 'Trechos', num: true }, { title: '% dos trechos', num: true }, { title: 'km', num: true }, { title: 'tCO₂e', num: true }],
        Object.entries(travel.byCategory).map(([k, c]) => [k, fmtNum(c.trips), `${fmtT((c.trips / travel.trips) * 100, 1)}%`, fmtNum(c.km), fmtT(c.t)])
      )
    );
    parts.push(
      tableHtml('Destinos mais escolhidos', [{ title: 'Destino' }, { title: 'Trechos', num: true }], topEntries(travel.byDestination, x => x, 10).map(([k, c]) => [k, fmtNum(c)]))
    );
    parts.push(
      tableHtml(
        'Trajetos de maior emissão',
        [{ title: 'Trajeto' }, { title: 'Trechos', num: true }, { title: 'tCO₂e', num: true }],
        topEntries(travel.byRoute, x => x.t, 10).map(([k, r]) => [k, fmtNum(r.trips), fmtT(r.t)])
      )
    );
    if (byUnit) {
      parts.push(
        tableHtml(
          'Viagens por unidade',
          [{ title: 'Unidade' }, { title: 'Trechos', num: true }, { title: 'tCO₂e', num: true }, { title: 'Árvores equivalentes', num: true }],
          [...travel.byOrg].sort((a, b) => b.t - a.t).map(x => [x.acronym, fmtNum(x.trips), fmtT(x.t), fmtNum(treesOfOrg(x.t, x.acronym))])
        )
      );
    } else {
      parts.push(
        tableHtml(
          'Viagens por mês',
          [{ title: 'Mês' }, { title: 'Trechos', num: true }, { title: 'tCO₂e', num: true }],
          travel.byMonth.map((m, i) => [`${MONTHS[i]}/${year}`, fmtNum(m.trips), fmtT(m.t)]).filter(r => r[1] !== '0')
        )
      );
    }
  }

  // Série histórica
  parts.push(`<h2>${n++}. Série histórica (tCO₂e)</h2>`);
  parts.push(
    stackedSvg(
      'Emissões por escopo e ano (tCO₂e)',
      data.series.map(s => ({
        label: `${s.year}${s.energyMonths > 0 && s.energyMonths < 12 ? '*' : ''}${s.warnings.length ? '†' : ''}`,
        parts: [s.scope1, s.scope2, s.scope3],
        total: s.total,
        strong: s.year === year
      })),
      [
        { name: 'Escopo 1', color: SCOPE_COLOR[1] },
        { name: 'Escopo 2', color: SCOPE_COLOR[2] },
        { name: 'Escopo 3', color: SCOPE_COLOR[3] }
      ],
      { unit: 'tCO₂e', fmt: x => fmtT(x, 0) }
    )
  );
  parts.push(p('* exercício parcial   † ano com escopo sem cálculo (ver observações)', 'note'));
  parts.push(
    tableHtml(
      'Série histórica das emissões',
      [{ title: 'Ano' }, { title: 'Escopo 1', num: true }, { title: 'Escopo 2', num: true }, { title: 'Escopo 3', num: true }, { title: 'Total iPLS', num: true }, { title: 'Informado 1 e 2', num: true }, { title: 'Informado 3', num: true }],
      data.series.map(s => [
        `${s.year}${s.energyMonths > 0 && s.energyMonths < 12 ? ' (parcial)' : ''}${s.warnings.length ? ' †' : ''}`,
        fmtT(s.scope1), fmtT(s.scope2), fmtT(s.scope3), fmtT(s.total), fmtT(s.reported12), fmtT(s.scope3Reported)
      ])
    )
  );

  // Metodologia
  const fuel = commercialFuelFactors(year);
  parts.push(`<h2>${n}. Metodologia e fatores de emissão</h2>`);
  parts.push(
    p(
      `Escopo 1, combustíveis: fatores da Ferramenta GHG Protocol. O CO₂ entra só da parcela fóssil (gasolina pura ${fmtT(FUEL_EF.gasolinaPura.co2, 3)} e diesel puro ${fmtT(FUEL_EF.dieselPuro.co2, 3)} kg CO₂/L); ` +
        `o CH₄ e o N₂O de todas as parcelas, pelo GWP do AR5 (CH₄ = ${GWP.CH4}; N₂O = ${GWP.N2O}). Em ${year}: gasolina C com ${fmtT(fuel.etanolNaGasolina * 100, 1)}% de etanol anidro ` +
        `(${fmtT(fuel.gasolinaC.co2e, 3)} kg CO₂e/L) e diesel B com ${fmtT(fuel.biodieselNoDiesel * 100, 1)}% de biodiesel (${fmtT(fuel.dieselB.co2e, 3)} kg CO₂e/L). ` +
        'O CO₂ do etanol e do biodiesel é biogênico e fica fora do total.'
    )
  );
  parts.push(
    p(
      `Escopo 1, emissões fugitivas: massa de gás refrigerante reposta e de CO₂ recarregado em extintores × GWP do AR5 (${FUGITIVE_GASES.map(g => `${g.acronym} ${fmtNum(g.gwp)}`).join('; ')}). ` +
        'O R-22 (Protocolo de Montreal) é relatado fora do total.'
    )
  );
  parts.push(
    p(
      'Escopo 2: abordagem por localização; consumo de cada mês × fator mensal do Sistema Interligado Nacional (MCTI) ou, sem fator mensal, a média anual ' +
        `(${Object.keys(YEAR_FACTORS).map(Number).filter(y => YEAR_FACTORS[y].sin != null).map(y => `${y}: ${fmtT(YEAR_FACTORS[y].sin!, 4)}`).join('; ')} tCO₂/MWh). ` +
        'Em sistema isolado (Roraima até 2025), usa-se o fator do sistema Boa Vista calculado com os dados da EPE (PASI, geração da CCEE; 2023–2025) ou o fator informado pelo órgão.'
    )
  );
  parts.push(p('Escopo 3: viagens aéreas a serviço, do painel de BI de viagens, somadas trecho a trecho com o fator da faixa de distância de cada trecho.'));
  parts.push(p('Os dados de atividade são os lançados no iPLS pelos órgãos; o consolidado regional é a soma dos inventários dos órgãos.', 'note'));
  parts.push('</main>');

  return htmlDocument({
    title: `Inventário de Emissões de GEE ${year} — ${labels.acronym}`,
    running: `PODER JUDICIÁRIO · JUSTIÇA FEDERAL (${labels.acronym}) · INVENTÁRIO DE EMISSÕES DE GEE ${year}`,
    body: parts.join('\n')
  });
}
