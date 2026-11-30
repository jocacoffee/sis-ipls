/**
 * Filtro dos documentos do SEI lidos pelo agente de coleta, e categorias de processo monitorado.
 *
 * Cada processo tem uma lista de TERMOS (ex.: Fatura, Nota Fiscal, Faturamento, Nota) e uma lista
 * de EXCLUSÕES (ex.: Nota de Empenho, Nota Técnica). Um documento entra quando o tipo (série) ou o
 * nome do documento no SEI contém um termo no início de uma palavra — sem diferenciar maiúsculas
 * nem acentos ("fatura" pega "Fatura", "Faturamento" e "FATURA ENERGIA") — e nenhuma exclusão.
 *
 * A coleta começa pela energia elétrica. As demais categorias (água, telefonia, combustível…) já
 * podem ser cadastradas: o agente identifica os documentos pelo filtro, sem baixá-los, até que a
 * leitura automática daquela fatura exista (READER_KINDS).
 */
export type SeiProcessKind = 'ENERGIA' | 'AGUA' | 'TELEFONIA' | 'COMBUSTIVEL' | 'OUTRO';

export const SEI_KINDS: { kind: SeiProcessKind; label: string; indicators: string }[] = [
  { kind: 'ENERGIA', label: 'Energia elétrica', indicators: 'CEE (kWh) e GEE (R$)' },
  { kind: 'AGUA', label: 'Água e esgoto', indicators: 'CA (m³) e GA (R$)' },
  { kind: 'TELEFONIA', label: 'Telefonia', indicators: 'gastos com telefonia' },
  { kind: 'COMBUSTIVEL', label: 'Combustíveis', indicators: 'consumo e gasto com combustível' },
  { kind: 'OUTRO', label: 'Outro', indicators: '—' }
];

/** Categorias com leitura automática da fatura já implementada (as demais só identificam). */
export const READER_KINDS: SeiProcessKind[] = ['ENERGIA'];
export const hasReader = (kind: SeiProcessKind) => READER_KINDS.includes(kind);
export const kindLabel = (kind?: string) => SEI_KINDS.find(k => k.kind === kind)?.label || 'Energia elétrica';

/** "Nota" sozinho pega muita coisa: as exclusões padrão tiram as notas que não são cobrança e os documentos que só citam a fatura. */
const COMMON_EXCLUDE = [
  'Nota de Empenho',
  'Nota Técnica',
  'Nota Informativa',
  'Nota de Lançamento',
  'Nota Explicativa',
  'Nota de Sistema',
  'Nota de Anulação',
  // Documentos que só mencionam a fatura no nome (ex.: "Despacho - encaminha fatura para atesto")
  'Despacho',
  'Ofício',
  'Memorando',
  'E-mail'
];

export const SEI_KIND_DEFAULTS: Record<SeiProcessKind, { terms: string[]; exclude: string[] }> = {
  ENERGIA: { terms: ['Fatura', 'Nota Fiscal', 'Faturamento', 'Nota'], exclude: COMMON_EXCLUDE },
  AGUA: { terms: ['Fatura', 'Conta', 'Nota Fiscal', 'Faturamento'], exclude: COMMON_EXCLUDE },
  TELEFONIA: { terms: ['Fatura', 'Nota Fiscal', 'Faturamento', 'Conta'], exclude: COMMON_EXCLUDE },
  COMBUSTIVEL: { terms: ['Nota Fiscal', 'Fatura', 'Relatório de Abastecimento', 'Extrato'], exclude: COMMON_EXCLUDE },
  OUTRO: { terms: ['Fatura', 'Nota Fiscal'], exclude: COMMON_EXCLUDE }
};

export const normalizeTerm = (s: string) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** O termo aparece no início de uma palavra do texto (já normalizados)? */
function hasTerm(text: string, term: string): boolean {
  const t = normalizeTerm(term);
  if (!t) return false;
  return new RegExp(`(^|[^a-z0-9])${escapeRe(t)}`).test(text);
}

export interface SeiFilterResult {
  match: boolean;
  /** Termo que casou (para o histórico). */
  term?: string;
  /** Exclusão que barrou o documento. */
  excludedBy?: string;
}

/** Aplica termos e exclusões ao tipo e ao nome do documento. Sem termos = todos os documentos. */
export function matchSeiDocument(doc: { type?: string; name?: string }, terms: string[], exclude: string[] = []): SeiFilterResult {
  const text = normalizeTerm(`${doc.type || ''} ${doc.name || ''}`);
  const excludedBy = exclude.find(e => hasTerm(text, e));
  if (excludedBy) return { match: false, excludedBy };
  const wanted = terms.filter(t => normalizeTerm(t));
  if (!wanted.length) return { match: true };
  const term = wanted.find(t => hasTerm(text, t));
  return term ? { match: true, term } : { match: false };
}

/** Lista digitada ("Fatura, Nota Fiscal; Nota") → termos limpos, sem repetição. */
export function parseTerms(v: unknown, max = 15): string[] {
  const raw = Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[,;\n]/) : [];
  const out: string[] = [];
  for (const x of raw) {
    const t = String(x || '').trim().replace(/\s+/g, ' ').slice(0, 60);
    if (t && !out.some(o => normalizeTerm(o) === normalizeTerm(t))) out.push(t);
  }
  return out.slice(0, max);
}
