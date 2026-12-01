/**
 * Logs estruturados do servidor: uma linha JSON por evento, com nível, componente, requestId
 * (quando o evento acontece dentro de uma requisição HTTP) e os campos do evento.
 *
 *   {"ts":"2026-12-01T12:00:00.000Z","level":"info","component":"sei","msg":"Coleta concluída","requestId":"…","ms":1234}
 *
 * Nunca registra senha, token, chave do SEI, cookie nem conteúdo de PDF/HTML: campos com esses
 * nomes são trocados por "[omitido]" (ver SENSITIVE_KEY) e textos longos são cortados.
 *
 * Variáveis de ambiente:
 *   LOG_LEVEL   debug | info | warn | error (padrão info)
 *   LOG_FORMAT  json (padrão) | pretty (texto legível, só para desenvolvimento)
 */
import { AsyncLocalStorage } from 'async_hooks';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
const ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

const minLevel = (): number => ORDER[(process.env.LOG_LEVEL || 'info').toLowerCase() as LogLevel] ?? ORDER.info;
const pretty = () => (process.env.LOG_FORMAT || '').toLowerCase() === 'pretty';

/** Contexto da requisição em andamento (requestId), propagado pelas chamadas assíncronas. */
const ctx = new AsyncLocalStorage<{ requestId: string }>();
export const runWithRequestId = <T>(requestId: string, fn: () => T): T => ctx.run({ requestId }, fn);
export const currentRequestId = (): string | undefined => ctx.getStore()?.requestId;

/** Nomes de campo que nunca vão para o log. */
const SENSITIVE_KEY = /pass|senha|secret|token|authorization|cookie|api[-_]?key|chave|credential|html|pdf|body/i;
const MAX_STRING = 500;
const MAX_DEPTH = 4;

function scrub(value: unknown, depth = 0): unknown {
  if (value == null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'string') return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
  if (value instanceof Error) return errorFields(value);
  if (typeof value !== 'object') return String(value);
  if (depth >= MAX_DEPTH) return '[…]';
  if (Array.isArray(value)) return value.slice(0, 30).map(v => scrub(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = SENSITIVE_KEY.test(k) ? '[omitido]' : scrub(v, depth + 1);
  }
  return out;
}

function errorFields(err: Error): Record<string, unknown> {
  const e = err as Error & { code?: unknown };
  return {
    name: e.name,
    message: String(e.message || '').slice(0, MAX_STRING),
    ...(e.code !== undefined ? { code: String(e.code) } : {}),
    ...(ORDER.debug >= minLevel() && e.stack ? { stack: e.stack.split('\n').slice(0, 8).join('\n') } : {})
  };
}

function write(level: LogLevel, component: string, msg: string, fields?: Record<string, unknown>) {
  if (ORDER[level] < minLevel()) return;
  const requestId = currentRequestId();
  const extra = fields ? (scrub(fields) as Record<string, unknown>) : {};
  const entry = { ts: new Date().toISOString(), level, component, msg, ...(requestId ? { requestId } : {}), ...extra };
  const line = pretty()
    ? `${entry.ts} ${level.toUpperCase().padEnd(5)} [${component}] ${msg}${Object.keys(extra).length || requestId ? ` ${JSON.stringify({ ...(requestId ? { requestId } : {}), ...extra })}` : ''}`
    : JSON.stringify(entry);
  (level === 'error' || level === 'warn' ? process.stderr : process.stdout).write(`${line}\n`);
}

export interface Logger {
  debug(msg: string, fields?: Record<string, unknown>): void;
  info(msg: string, fields?: Record<string, unknown>): void;
  warn(msg: string, fields?: Record<string, unknown>): void;
  error(msg: string, fields?: Record<string, unknown>): void;
}

/** Logger de um componente (ex.: logger('sei')). Para erros, passe { err } nos campos. */
export function logger(component: string): Logger {
  return {
    debug: (m, f) => write('debug', component, m, f),
    info: (m, f) => write('info', component, m, f),
    warn: (m, f) => write('warn', component, m, f),
    error: (m, f) => write('error', component, m, f)
  };
}
