/**
 * Health checks do iPLS.
 *
 *   GET /health        compatibilidade: igual ao /health/live
 *   GET /health/live   o processo está de pé (não testa dependências; use no healthcheck do Docker)
 *   GET /health/ready  testa as dependências, cada uma com tempo limite curto:
 *                      PostgreSQL, IA local, SearXNG, Chromium e LDAP.
 *
 * Status por dependência: ok | falha | desativado. O /health/ready responde 503 só se falhar uma
 * dependência obrigatória (HEALTH_REQUIRED, padrão "postgres"); as demais deixam o status
 * "degradado" com HTTP 200. As mensagens são genéricas, sem endereços internos.
 *
 * Variáveis de ambiente:
 *   HEALTH_TIMEOUT_MS   tempo limite de cada teste (padrão 2000)
 *   HEALTH_REQUIRED     dependências obrigatórias, separadas por vírgula (padrão postgres)
 */
import net from 'net';
import type { Request, Response } from 'express';
import { storage } from '../storage';
import { localLLMSettings } from '../localLLM';
import { searchUrl, webSearchEnabled } from '../agent/webTools';
import { chromiumPath } from '../pdfRender';

export type DepStatus = 'ok' | 'falha' | 'desativado';
export interface DepResult {
  status: DepStatus;
  ms?: number;
  detail?: string;
}
export interface ReadinessReport {
  status: 'ok' | 'degradado' | 'falha';
  checkedAt: string;
  dependencies: Record<string, DepResult>;
}

const timeoutMs = () => Math.min(10_000, Math.max(200, Number(process.env.HEALTH_TIMEOUT_MS) || 2000));
const required = () =>
  new Set(
    (process.env.HEALTH_REQUIRED || 'postgres')
      .split(',')
      .map(s => s.trim().toLowerCase())
      .filter(Boolean)
  );

/** Mensagem sem endereço nem detalhe interno. */
function genericError(err: unknown): string {
  const e = err as { name?: string; code?: string; message?: string };
  const code = e?.code || '';
  if (e?.name === 'AbortError' || e?.name === 'TimeoutError' || code === 'ETIMEDOUT' || /tempo/i.test(e?.message || '')) return 'tempo esgotado';
  if (code === 'ECONNREFUSED') return 'conexão recusada';
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return 'nome não resolvido';
  if (code === 'ECONNRESET') return 'conexão interrompida';
  if (/^HTTP \d+$/.test(e?.message || '')) return e!.message!;
  if (/^(28|3D|57|08)/.test(code)) return 'banco recusou a conexão';
  return 'indisponível';
}

async function timed(fn: (signal: AbortSignal) => Promise<string | void>): Promise<DepResult> {
  const t0 = Date.now();
  const ctl = new AbortController();
  const limit = timeoutMs();
  let timer: NodeJS.Timeout | undefined;
  try {
    const detail = await Promise.race([
      fn(ctl.signal),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          ctl.abort();
          reject(Object.assign(new Error('tempo'), { name: 'TimeoutError' }));
        }, limit);
      })
    ]);
    return { status: 'ok', ms: Date.now() - t0, ...(detail ? { detail } : {}) };
  } catch (err) {
    return { status: 'falha', ms: Date.now() - t0, detail: genericError(err) };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function httpOk(url: string, signal: AbortSignal, headers: Record<string, string> = {}) {
  const res = await fetch(url, { signal, headers });
  await res.arrayBuffer().catch(() => undefined);
  if (res.status >= 500 || res.status === 404) throw new Error(`HTTP ${res.status}`);
}

function tcpConnect(host: string, port: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const sock = net.connect({ host, port });
    const done = (err?: Error) => {
      sock.destroy();
      err ? reject(err) : resolve();
    };
    sock.once('connect', () => done());
    sock.once('error', done);
    signal.addEventListener('abort', () => done(Object.assign(new Error('tempo'), { name: 'AbortError' })));
  });
}

const CHECKS: Record<string, () => Promise<DepResult>> = {
  postgres: async () => {
    if (!process.env.DATABASE_URL) return { status: 'desativado', detail: 'modo arquivo (sem DATABASE_URL)' };
    return timed(async () => {
      await storage.ping(timeoutMs());
    });
  },
  ia_local: async () => {
    const s = localLLMSettings();
    if (!s.endpoint || !s.model) return { status: 'desativado', detail: 'LOCAL_AI_ENDPOINT/LOCAL_AI_MODEL não definidos' };
    return timed(signal => httpOk(`${s.endpoint}/models`, signal, s.apiKey ? { Authorization: `Bearer ${s.apiKey}` } : {}));
  },
  searxng: async () => {
    if (!webSearchEnabled()) return { status: 'desativado', detail: 'WEB_SEARCH=off' };
    return timed(signal => httpOk(`${searchUrl()}/healthz`, signal));
  },
  chromium: async () =>
    timed(async () => {
      if (!chromiumPath()) throw Object.assign(new Error('ausente'), { code: 'ENOENT' });
      return 'instalado';
    }).then(r => (r.status === 'falha' ? { ...r, detail: 'Chromium não encontrado' } : r)),
  ldap: async () => {
    if ((process.env.AUTH_MODE || 'ldap').toLowerCase() !== 'ldap') return { status: 'desativado', detail: 'AUTH_MODE=dev' };
    const raw = process.env.LDAP_URL;
    if (!raw) return { status: 'falha', detail: 'LDAP_URL não definido' };
    let host = '';
    let port = 0;
    try {
      const u = new URL(raw);
      host = u.hostname;
      port = Number(u.port) || (u.protocol === 'ldaps:' ? 636 : 389);
    } catch {
      return { status: 'falha', detail: 'LDAP_URL inválido' };
    }
    return timed(signal => tcpConnect(host, port, signal));
  }
};

let cache: { at: number; report: ReadinessReport } | null = null;
let inflight: Promise<ReadinessReport> | null = null;
const CACHE_MS = 5000;

/** Testa todas as dependências em paralelo (resultado reaproveitado por 5 s). */
export async function readinessReport(): Promise<ReadinessReport> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.report;
  if (inflight) return inflight;
  inflight = (async () => {
    const names = Object.keys(CHECKS);
    const results = await Promise.all(names.map(n => CHECKS[n]().catch(err => ({ status: 'falha' as const, detail: genericError(err) }))));
    const dependencies = Object.fromEntries(names.map((n, i) => [n, results[i]]));
    const req = required();
    const failedRequired = names.some(n => req.has(n) && dependencies[n].status === 'falha');
    const anyFailed = names.some(n => dependencies[n].status === 'falha');
    const report: ReadinessReport = {
      status: failedRequired ? 'falha' : anyFailed ? 'degradado' : 'ok',
      checkedAt: new Date().toISOString(),
      dependencies
    };
    cache = { at: Date.now(), report };
    return report;
  })().finally(() => {
    inflight = null;
  });
  return inflight;
}

export function liveHandler(_req: Request, res: Response) {
  res.set('Cache-Control', 'no-store');
  res.json({ status: 'ok', service: 'ipls-sjrr', storage: storage.backend, uptime: Math.round(process.uptime()), timestamp: new Date().toISOString() });
}

export async function readyHandler(_req: Request, res: Response) {
  const report = await readinessReport();
  res.set('Cache-Control', 'no-store');
  res.status(report.status === 'falha' ? 503 : 200).json(report);
}
