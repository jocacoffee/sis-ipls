/**
 * Verificações automáticas de cada resposta do chat, sem chamar outra IA:
 *
 * - numero_sem_fonte: número citado na resposta que não aparece nos resultados das ferramentas
 *   (aceita arredondamento, formato pt-BR, %, "mil"/"milhões", kg↔t e contas simples entre dois
 *   valores: soma, diferença, razão e variação percentual);
 * - sem_ferramenta: resposta com dados sem nenhuma consulta;
 * - orgao_divergente / ano_divergente: órgão ou ano citado que não foi consultado nem perguntado;
 * - vazamento_ferramenta / vazamento_raciocinio: pseudo-chamada de ferramenta ou bloco <think>;
 * - resposta_vazia / resposta_cortada.
 *
 * O resultado não bloqueia a resposta: com alerta, a tela mostra "confira os números".
 */

export type CheckReasonCode =
  | 'numero_sem_fonte'
  | 'sem_ferramenta'
  | 'orgao_divergente'
  | 'ano_divergente'
  | 'vazamento_ferramenta'
  | 'vazamento_raciocinio'
  | 'resposta_vazia'
  | 'resposta_cortada';

export interface CheckReason {
  code: CheckReasonCode;
  detail: string;
}

export interface AnswerCheckResult {
  status: 'aprovada' | 'alerta';
  reasons: CheckReason[];
  /** Números conferidos e os que não foram encontrados nos resultados das ferramentas. */
  numbers: { checked: number; unverified: string[] };
  /** Verificação de números aplicada? (não se aplica ao chat com contexto fixo) */
  numbersApplicable: boolean;
}

export interface AnswerCheckInput {
  answer: string;
  query: string;
  /** Pergunta com conversa anterior (o usuário pode ter citado números e órgãos antes). */
  history?: string[];
  /** Resultados das ferramentas exatamente como foram enviados ao modelo (texto JSON). */
  toolResults: string[];
  /** Argumentos das ferramentas chamadas. */
  toolArgs: unknown[];
  toolNames: string[];
  knownToolNames: string[];
  /** Órgão e ano selecionados na tela. */
  orgAcronym: string;
  year: number;
  /** Siglas de todos os órgãos (para reconhecer citações). */
  orgAcronyms: string[];
  /** Siglas sempre aceitas (ex.: o tribunal e o consolidado regional, citados como instituição). */
  alwaysAllowedOrgs?: string[];
  /** Motivo de término informado pelo servidor de IA (ex.: "length" = cortada por limite de tokens). */
  finishReason?: string;
  /** false no chat com contexto fixo: os números não vêm de ferramentas e não dá para conferir. */
  checkNumbers?: boolean;
}

// ---------------------------------------------------------------- números

/** Interpretações possíveis de um número escrito (pt-BR, en ou JSON). */
export function numberReadings(token: string): number[] {
  const t = token.replace(/^[+−-]/, m => (m === '+' ? '' : '-'));
  const out = new Set<number>();
  const push = (s: string) => {
    const v = Number(s);
    if (Number.isFinite(v)) out.add(v);
  };
  // pt-BR: 1.234.567,89 ou 1234,5
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t) || /^-?\d+(,\d+)?$/.test(t)) push(t.replace(/\./g, '').replace(',', '.'));
  // en/JSON: 1,234,567.89 ou 1234.5
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t) || /^-?\d+(\.\d+)?$/.test(t)) push(t.replace(/,/g, ''));
  return [...out];
}

const NUM_TOKEN = /[+−-]?\d+(?:[.,]\d+)*/g;

/** Todos os números presentes nos resultados das ferramentas (texto JSON, inclusive dentro de textos). */
export function collectToolNumbers(results: string[]): number[] {
  const set = new Set<number>();
  for (const r of results) {
    for (const m of r.matchAll(NUM_TOKEN)) for (const v of numberReadings(m[0])) set.add(v);
  }
  return [...set].sort((a, b) => a - b);
}

interface CitedNumber {
  raw: string;
  value: number;
  decimals: number;
  percent: boolean;
  multiplier: number;
}

/** Partes do texto que não contêm dados a conferir (links, código, fórmulas, normas, datas). */
function maskNonData(text: string): string {
  const blank = (m: string) => ' '.repeat(m.length);
  return text
    .replace(/```[\s\S]*?```/g, blank)
    .replace(/`[^`\n]*`/g, blank)
    .replace(/\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)/g, blank)
    .replace(/\]\([^)]*\)/g, blank)
    .replace(/https?:\/\/\S+/g, blank)
    .replace(/\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g, blank)
    .replace(/\b\d{1,2}h\d{0,2}\b/g, blank)
    .replace(/\b(n[º°o.]+|nº|n\.º|art\.?|artigo|§|inciso|lei|decreto|portaria|resolu[çc][ãa]o(?:\s+cnj)?|instru[çc][ãa]o normativa|in|ods|meta|tema|anexo|item|indicador|processo|sei)\s*(n[º°.]*\s*)?[\d./-]+/gi, blank)
    .replace(/\b\d+\/\d{2,4}\b/g, blank);
}

/** Linhas que o próprio texto declara como estimativa ou cálculo hipotético. */
const ESTIMATE_LINE = /estimativa|estimad|aproximad|cerca de|hipot[eé]tic|simula[çc]|proje[çc]|projetad|~|≈/i;

export function citedNumbers(answer: string): CitedNumber[] {
  const out: CitedNumber[] = [];
  const lines = maskNonData(answer).split('\n');
  for (const line of lines) {
    if (ESTIMATE_LINE.test(line)) continue;
    const re = /(?<![\w.,])([+−-]?\d+(?:[.,]\d+)*)(?![.,]?\d)(\s*%|\s*(?:mil(?![a-zà-ú])|milh(?:ão|ões|oes|ao)|bilh(?:ão|ões|oes|ao)))?/gi;
    for (const m of line.matchAll(re)) {
      const raw = m[1];
      const suffix = (m[2] || '').trim().toLowerCase();
      // Código de indicador/item (13.7, 1.2.3) e não número: ponto sem grupo de 3 dígitos
      if (/^\d+\.\d{1,2}(\.\d+)*$/.test(raw)) continue;
      const readings = numberReadings(raw);
      if (!readings.length) continue;
      // Prefere a leitura pt-BR (formato pedido ao modelo)
      const ptBR = /,/.test(raw) || /^\d{1,3}(\.\d{3})+$/.test(raw) ? Number(raw.replace(/\./g, '').replace(',', '.')) : readings[0];
      const value = Number.isFinite(ptBR) ? ptBR : readings[0];
      const decimals = (raw.split(',')[1] || '').length;
      const percent = suffix === '%';
      const multiplier = suffix.startsWith('mil') && suffix !== 'mil' ? 1e6 : suffix === 'mil' ? 1e3 : suffix.startsWith('bilh') ? 1e9 : 1;
      const isInt = decimals === 0 && Number.isInteger(value);
      // Contagens pequenas (3 órgãos, 12 meses) e anos ficam fora da conferência numérica
      if (isInt && !percent && multiplier === 1 && Math.abs(value) <= 31) continue;
      if (isInt && !percent && multiplier === 1 && value >= 1990 && value <= 2100) continue;
      out.push({ raw: `${raw}${m[2] || ''}`.trim(), value, decimals, percent, multiplier });
    }
  }
  return out;
}

function hasNear(sorted: number[], target: number, tol: number): boolean {
  let lo = 0;
  let hi = sorted.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < target - tol) lo = mid + 1;
    else if (sorted[mid] > target + tol) hi = mid - 1;
    else return true;
  }
  return false;
}

/** Valores que o número citado pode representar nos dados (escala, %, kg↔t), com a tolerância de cada um. */
function candidates(n: CitedNumber): { v: number; tol: number }[] {
  const base = n.value * n.multiplier;
  // Arredondamento pela precisão exibida (meia unidade da última casa), ou 0,1% do valor
  const step = 0.5 * Math.pow(10, -n.decimals) * n.multiplier;
  const scales = [1, 1 / 1000, 1000, ...(n.percent ? [1 / 100] : [])];
  return scales.map(f => ({ v: base * f, tol: Math.max(step * f, Math.abs(base * f) * 0.001) }));
}

/** Para as contas derivadas, só a tolerância de arredondamento (mais estrita, para não casar por acaso). */
function strictCandidates(n: CitedNumber): { v: number; tol: number }[] {
  const base = n.value * n.multiplier;
  const step = 0.5 * Math.pow(10, -n.decimals) * n.multiplier;
  const scales = [1, ...(n.percent ? [1 / 100] : [])];
  return scales.map(f => ({ v: base * f, tol: Math.max(step * f, Math.abs(base * f) * 0.0001) }));
}

function matchesDirect(n: CitedNumber, sorted: number[]): boolean {
  return candidates(n).some(c => hasNear(sorted, c.v, c.tol) || hasNear(sorted, -c.v, c.tol));
}

/** Contas simples entre dois valores das ferramentas (só com poucos valores, para não pesar). */
function matchesDerived(n: CitedNumber, sorted: number[]): boolean {
  const vals = sorted.filter(v => v !== 0);
  if (vals.length > 400) return false;
  const cands = strictCandidates(n);
  for (let i = 0; i < vals.length; i++) {
    for (let j = 0; j < vals.length; j++) {
      if (i === j) continue;
      const a = vals[i];
      const b = vals[j];
      const derived = [a + b, a - b, a / b, (a / b) * 100, ((a - b) / Math.abs(b)) * 100];
      for (const d of derived) {
        for (const c of cands) if (Math.abs(Math.abs(d) - Math.abs(c.v)) <= c.tol) return true;
      }
    }
  }
  return false;
}

// ---------------------------------------------------------------- vazamentos e cortes

const THINK = /<\/?think>/i;
const TOOL_MARKUP = /<\/?tool_call>|<function=|<parameter=|"tool_calls"\s*:|\{\s*"name"\s*:\s*"[\w-]+"\s*,\s*"arguments"/i;

function looksCut(answer: string): string | null {
  const t = answer.trim();
  if ((t.match(/```/g) || []).length % 2 === 1) return 'bloco de código aberto';
  if ((t.match(/\\\[/g) || []).length > (t.match(/\\\]/g) || []).length) return 'fórmula aberta';
  const last = t.split('\n').filter(l => l.trim()).pop()?.trim() || '';
  // Linha de tabela, lista, título ou emoji encerram bem; texto corrido sem pontuação final, não
  if (/^\||^[-*•]\s|^\d+[.)]\s|^#|^>/.test(last)) return null;
  if (/[.!?…:;)\]*_"”'`»]$|\p{Extended_Pictographic}$/u.test(last)) return null;
  if (/\b(e|de|da|do|das|dos|com|para|por|em|a|o|que|ou|no|na|ao)$/i.test(last)) return 'termina no meio da frase';
  return null;
}

// ---------------------------------------------------------------- órgãos e anos

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();

function orgsIn(text: string, acronyms: string[]): Set<string> {
  const out = new Set<string>();
  const t = norm(text);
  for (const a of acronyms) {
    if (!a) continue;
    if (new RegExp(`(?<![A-Z0-9])${norm(a).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Z0-9])`).test(t)) out.add(norm(a));
  }
  return out;
}

const yearsIn = (text: string) =>
  new Set(
    [...maskNonData(text).matchAll(/(?<![\d.,/])(19[9]\d|20\d{2}|2100)(?![\d.,/])/g)].map(m => Number(m[1]))
  );

// ---------------------------------------------------------------- verificação

export function checkAnswer(input: AnswerCheckInput): AnswerCheckResult {
  const reasons: CheckReason[] = [];
  const answer = input.answer || '';
  const plain = answer.trim();
  const checkNumbers = input.checkNumbers !== false;

  if (plain.replace(/[\s>*_#-]/g, '').length < 15) {
    reasons.push({ code: 'resposta_vazia', detail: 'Resposta vazia ou curta demais.' });
  }
  if (input.finishReason === 'length') {
    reasons.push({ code: 'resposta_cortada', detail: 'O modelo atingiu o limite de tokens.' });
  } else if (plain.length >= 15) {
    const cut = looksCut(plain);
    if (cut) reasons.push({ code: 'resposta_cortada', detail: `Parece cortada (${cut}).` });
  }
  if (THINK.test(answer)) reasons.push({ code: 'vazamento_raciocinio', detail: 'Marcador <think> na resposta.' });
  const toolNameCall = input.knownToolNames.find(n => new RegExp(`\\b${n}\\s*\\(`).test(answer));
  if (TOOL_MARKUP.test(answer) || toolNameCall) {
    reasons.push({ code: 'vazamento_ferramenta', detail: toolNameCall ? `Chamada de ferramenta escrita no texto (${toolNameCall}).` : 'Marcação de chamada de ferramenta no texto.' });
  }

  // Números: ignora os que o próprio usuário escreveu
  const context = [input.query, ...(input.history || [])].join('\n');
  const userNumbers = collectToolNumbers([context]);
  const cited = citedNumbers(answer).filter(n => !matchesDirect(n, userNumbers));
  const unverified: string[] = [];
  const usedAnyTool = input.toolNames.length > 0;
  if (checkNumbers) {
    if (!usedAnyTool && cited.length) {
      reasons.push({ code: 'sem_ferramenta', detail: `Resposta com ${cited.length} número(s) sem nenhuma consulta à base.` });
    } else if (usedAnyTool) {
      const toolNumbers = collectToolNumbers(input.toolResults);
      for (const n of cited) {
        if (matchesDirect(n, toolNumbers) || matchesDerived(n, toolNumbers)) continue;
        unverified.push(n.raw);
      }
      if (unverified.length) {
        const shown = [...new Set(unverified)].slice(0, 8);
        reasons.push({
          code: 'numero_sem_fonte',
          detail: `${unverified.length} número(s) não encontrado(s) nos dados consultados: ${shown.join('; ')}${unverified.length > shown.length ? '…' : ''}.`
        });
      }
    }
  }

  // Órgãos e anos citados x consultados
  const consulted = [input.query, ...(input.history || []), JSON.stringify(input.toolArgs), ...input.toolResults].join('\n');
  const allowedOrgs = orgsIn(consulted, input.orgAcronyms);
  allowedOrgs.add(norm(input.orgAcronym));
  (input.alwaysAllowedOrgs || []).forEach(o => allowedOrgs.add(norm(o)));
  const foreignOrgs = [...orgsIn(answer, input.orgAcronyms)].filter(o => !allowedOrgs.has(o));
  if (foreignOrgs.length) {
    reasons.push({ code: 'orgao_divergente', detail: `Órgão citado sem ter sido consultado: ${foreignOrgs.join(', ')}.` });
  }
  const allowedYears = yearsIn(consulted);
  allowedYears.add(input.year);
  allowedYears.add(new Date().getFullYear());
  const foreignYears = [...yearsIn(answer)].filter(y => !allowedYears.has(y)).sort();
  if (foreignYears.length) {
    reasons.push({ code: 'ano_divergente', detail: `Ano citado sem ter sido consultado: ${foreignYears.join(', ')}.` });
  }

  return {
    status: reasons.length ? 'alerta' : 'aprovada',
    reasons,
    numbers: { checked: checkNumbers ? cited.length : 0, unverified: [...new Set(unverified)].slice(0, 20) },
    numbersApplicable: checkNumbers
  };
}
