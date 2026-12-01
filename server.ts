import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { fileURLToPath } from 'url';
import { createApiRouter } from './src/server/api';
import { createPdfRouter } from './src/server/pdfRender';
import { storage } from './src/server/storage';
import { authMiddleware, createAuthRouter } from './src/server/auth';
import { createMcpRouter } from './src/server/agent/mcpServer';
import { createSeiRouter } from './src/server/agent/seiRoutes';
import { startSeiScheduler } from './src/server/agent/seiSync';
import { startTravelBIScheduler } from './src/server/agent/travelBI';
import { randomUUID } from 'crypto';
import { logger, runWithRequestId } from './src/server/obs/logger';
import { httpMetricsMiddleware, metricsHandler } from './src/server/obs/metrics';
import { liveHandler, readyHandler } from './src/server/obs/health';
import { startChatLogRetention } from './src/server/obs/chatLog';

const log = logger('servidor');
const httpLog = logger('http');
const validId = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{8,64}$/.test(v);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const port = process.env.PORT || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  // Cabeçalhos de segurança (a CSP só em produção: o Vite de desenvolvimento usa scripts inline e WebSocket)
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    if (isProd) {
      res.setHeader(
        'Content-Security-Policy',
        [
          "default-src 'self'",
          "script-src 'self'",
          "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
          "font-src 'self' data: https://fonts.gstatic.com",
          "img-src 'self' data: blob:",
          "connect-src 'self'",
          "worker-src 'self' blob:",
          "frame-src 'self' blob:",
          "object-src 'none'",
          "base-uri 'self'",
          "form-action 'self'",
          "frame-ancestors 'none'"
        ].join('; ')
      );
      if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=15552000');
    }
    next();
  });

  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  // requestId (cabeçalho X-Request-Id, o id da pergunta do chat ou um novo), log de acesso e métricas HTTP
  app.use((req, res, next) => {
    const requestId = validId(req.headers['x-request-id']) ? req.headers['x-request-id'] : validId(req.body?.requestId) ? req.body.requestId : randomUUID();
    res.setHeader('X-Request-Id', requestId);
    const t0 = process.hrtime.bigint();
    const tracked = req.path.startsWith('/api/') || req.path.startsWith('/mcp') || req.path.startsWith('/health') || req.path === '/metrics';
    if (tracked) {
      res.on('finish', () => {
        const ms = Math.round(Number(process.hrtime.bigint() - t0) / 1e6);
        const route = req.route?.path ? `${req.baseUrl || ''}${req.route.path}` : req.path.replace(/\/[^/]*\d[^/]*/g, '/:id');
        const quiet = req.path === '/api/ai/chat/progress' || req.path.startsWith('/health');
        const fields = { method: req.method, route, status: res.statusCode, ms };
        runWithRequestId(requestId, () => {
          if (res.statusCode >= 500) httpLog.error('Requisição', fields);
          else if (quiet) httpLog.debug('Requisição', fields);
          else httpLog.info('Requisição', fields);
        });
      });
    }
    runWithRequestId(requestId, () => next());
  });
  app.use(httpMetricsMiddleware);

  // Carrega a base (PostgreSQL se DATABASE_URL estiver definida; senão data/database.json)
  await storage.init();

  // Health checks: /health/live (processo) e /health/ready (dependências); /health = live (compatibilidade)
  app.get('/health', liveHandler);
  app.get('/health/live', liveHandler);
  app.get('/health/ready', readyHandler);
  // Métricas Prometheus (exige METRICS_TOKEN)
  app.get('/metrics', metricsHandler);

  // Servidor MCP (somente leitura, chave de serviço em MCP_TOKENS): LM Studio e outros assistentes
  app.use('/mcp', createMcpRouter());

  // Sessão do usuário (visitantes navegam sem login; escrita exige login no AD)
  app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? 1 : false);
  app.use('/api', authMiddleware);
  app.use('/api', createAuthRouter());

  // Mount API router
  app.use('/api', createApiRouter());
  // Coleta automática do SEI (Fase 3): processos monitorados, execuções e agendamento diário
  app.use('/api', createSeiRouter());
  // PDF acessível (marcado) dos relatórios, gerado pelo Chromium a partir de HTML semântico
  app.use('/api', createPdfRouter());
  startSeiScheduler();
  startTravelBIScheduler();
  startChatLogRetention();

  if (!isProd) {
    // Development mode with Vite dev middleware
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    // Production mode
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  app.listen(port, () => {
    log.info('Servidor ativo', { port: Number(port), env: isProd ? 'production' : 'development', storage: storage.backend });
  });
}

startServer().catch((err) => {
  log.error('Falha ao iniciar o servidor', { err });
  process.exit(1);
});
