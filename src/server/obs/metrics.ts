/**
 * Métricas Prometheus do iPLS (prom-client), expostas em GET /metrics com METRICS_TOKEN.
 *
 * Rótulos sempre de baixa cardinalidade: rota (padrão do Express, não a URL), classe de status,
 * resultado. Nunca usuário, pergunta, órgão ou endereço.
 */
import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import client from 'prom-client';

export const registry = new client.Registry();
client.collectDefaultMetrics({ register: registry, prefix: 'ipls_' });

const SECONDS = [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60, 120];
const LONG_SECONDS = [0.5, 1, 2.5, 5, 10, 20, 30, 60, 120, 300, 600];

// ---------------------------------------------------------------- HTTP
export const httpDuration = new client.Histogram({
  name: 'ipls_http_request_duration_seconds',
  help: 'Duração das requisições HTTP por rota',
  labelNames: ['method', 'route', 'status_class'] as const,
  buckets: SECONDS,
  registers: [registry]
});
export const httpErrors = new client.Counter({
  name: 'ipls_http_request_errors_total',
  help: 'Respostas HTTP com status 5xx (erro do servidor) ou 4xx (recusadas), por rota',
  labelNames: ['method', 'route', 'status'] as const,
  registers: [registry]
});

// ---------------------------------------------------------------- Chat
export const chatDuration = new client.Histogram({
  name: 'ipls_chat_duration_seconds',
  help: 'Tempo total de resposta do chat, por caminho (agent = agente com ferramentas, fallback = contexto fixo após falha do agente, context = contexto fixo direto)',
  labelNames: ['path'] as const,
  buckets: LONG_SECONDS,
  registers: [registry]
});
export const chatLLMDuration = new client.Histogram({
  name: 'ipls_chat_llm_seconds',
  help: 'Tempo de cada chamada ao modelo local feita pelo agente do chat',
  buckets: LONG_SECONDS,
  registers: [registry]
});
export const chatToolRounds = new client.Histogram({
  name: 'ipls_chat_tool_rounds',
  help: 'Rodadas de ferramentas por pergunta ao agente',
  buckets: [0, 1, 2, 3, 4, 5, 6, 8, 10],
  registers: [registry]
});
export const chatRequests = new client.Counter({
  name: 'ipls_chat_requests_total',
  help: 'Perguntas ao chat por caminho (agent, fallback, context) e resultado (ok, erro)',
  labelNames: ['path', 'result'] as const,
  registers: [registry]
});
export const chatChecks = new client.Counter({
  name: 'ipls_chat_checks_total',
  help: 'Resultado das verificações automáticas das respostas do chat (aprovada, alerta)',
  labelNames: ['status'] as const,
  registers: [registry]
});
export const chatCheckReasons = new client.Counter({
  name: 'ipls_chat_check_reasons_total',
  help: 'Motivos de alerta nas verificações automáticas das respostas',
  labelNames: ['reason'] as const,
  registers: [registry]
});
export const chatFeedback = new client.Counter({
  name: 'ipls_chat_feedback_total',
  help: 'Avaliações dos usuários nas respostas do chat',
  labelNames: ['rating'] as const,
  registers: [registry]
});

// ---------------------------------------------------------------- Coletas
export const seiSyncRuns = new client.Counter({
  name: 'ipls_sei_sync_runs_total',
  help: 'Execuções da coleta do SEI por gatilho e situação final',
  labelNames: ['trigger', 'status'] as const,
  registers: [registry]
});
export const seiSyncDuration = new client.Histogram({
  name: 'ipls_sei_sync_duration_seconds',
  help: 'Duração da coleta do SEI',
  buckets: LONG_SECONDS,
  registers: [registry]
});
export const seiSyncDocuments = new client.Counter({
  name: 'ipls_sei_sync_documents_total',
  help: 'Documentos tratados pela coleta do SEI por resultado',
  labelNames: ['result'] as const,
  registers: [registry]
});
export const seiLastSuccess = new client.Gauge({
  name: 'ipls_sei_sync_last_success_timestamp_seconds',
  help: 'Momento (epoch) da última coleta do SEI sem erros',
  registers: [registry]
});
export const travelRuns = new client.Counter({
  name: 'ipls_travel_bi_runs_total',
  help: 'Execuções da coleta do BI de viagens por gatilho e resultado',
  labelNames: ['trigger', 'result'] as const,
  registers: [registry]
});
export const travelDuration = new client.Histogram({
  name: 'ipls_travel_bi_duration_seconds',
  help: 'Duração da coleta do BI de viagens',
  buckets: LONG_SECONDS,
  registers: [registry]
});
export const travelLastSuccess = new client.Gauge({
  name: 'ipls_travel_bi_last_success_timestamp_seconds',
  help: 'Momento (epoch) da última coleta do BI de viagens bem-sucedida',
  registers: [registry]
});

// ---------------------------------------------------------------- PDF, login, banco
export const pdfDuration = new client.Histogram({
  name: 'ipls_pdf_render_seconds',
  help: 'Tempo de geração de PDF pelo Chromium',
  buckets: LONG_SECONDS,
  registers: [registry]
});
export const pdfRenders = new client.Counter({
  name: 'ipls_pdf_renders_total',
  help: 'Gerações de PDF por resultado',
  labelNames: ['result'] as const,
  registers: [registry]
});
export const loginAttempts = new client.Counter({
  name: 'ipls_login_attempts_total',
  help: 'Tentativas de login por resultado (ok, credenciais, bloqueado, ad_indisponivel)',
  labelNames: ['result'] as const,
  registers: [registry]
});
export const pgPersistDuration = new client.Histogram({
  name: 'ipls_pg_persist_seconds',
  help: 'Duração das gravações no PostgreSQL (transação de diferenças)',
  buckets: SECONDS,
  registers: [registry]
});
export const pgPersist = new client.Counter({
  name: 'ipls_pg_persist_total',
  help: 'Gravações no PostgreSQL por resultado',
  labelNames: ['result'] as const,
  registers: [registry]
});
export const pgRows = new client.Counter({
  name: 'ipls_pg_rows_total',
  help: 'Linhas gravadas (upsert) ou excluídas no PostgreSQL',
  labelNames: ['op'] as const,
  registers: [registry]
});

/** Rota com o padrão do Express (ex.: /api/documents/:id), para não criar um rótulo por URL. */
function routeLabel(req: Request): string {
  const p = req.route?.path;
  if (typeof p === 'string') return `${req.baseUrl || ''}${p}` || '/';
  if (req.path.startsWith('/api/') || req.path.startsWith('/mcp')) return 'sem_rota';
  if (req.path.startsWith('/health') || req.path === '/metrics') return req.path;
  return 'estatico';
}

/** Mede cada requisição (latência por rota e erros). */
export function httpMetricsMiddleware(req: Request, res: Response, next: NextFunction) {
  const end = httpDuration.startTimer();
  res.on('finish', () => {
    const route = routeLabel(req);
    const status = res.statusCode;
    end({ method: req.method, route, status_class: `${Math.floor(status / 100)}xx` });
    if (status >= 400 && status !== 401 && status !== 404) httpErrors.inc({ method: req.method, route, status: String(status) });
  });
  next();
}

const tokenMatches = (given: string, expected: string) => {
  const a = crypto.createHash('sha256').update(given).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
};

/**
 * GET /metrics: exige METRICS_TOKEN (Authorization: Bearer <token>). Sem a variável, a rota fica
 * desligada (404), para não expor métricas por engano.
 */
export async function metricsHandler(req: Request, res: Response) {
  const expected = process.env.METRICS_TOKEN || '';
  if (!expected) return res.status(404).type('text/plain').send('Métricas desligadas (defina METRICS_TOKEN).');
  const auth = String(req.headers.authorization || '');
  const given = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!given || !tokenMatches(given, expected)) {
    res.setHeader('WWW-Authenticate', 'Bearer');
    return res.status(401).type('text/plain').send('Token inválido.');
  }
  res.setHeader('Content-Type', registry.contentType);
  res.setHeader('Cache-Control', 'no-store');
  res.send(await registry.metrics());
}
