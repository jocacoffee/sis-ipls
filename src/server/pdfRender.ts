/**
 * Geração de PDF acessível (PDF marcado / "tagged") a partir de HTML, com o Chromium do servidor.
 *
 * Os relatórios do iPLS são montados em HTML semântico no navegador (títulos, tabelas com
 * cabeçalho, gráficos SVG com texto alternativo, idioma pt-BR) e convertidos aqui. O Chromium
 * grava a estrutura do documento no PDF (StructTreeRoot), que é o que os leitores de tela usam
 * para navegar por títulos e tabelas.
 *
 * Segurança (a rota é pública, como os painéis):
 *  - o HTML é saneado: sem scripts, iframes, objetos, links externos nem atributos de evento;
 *    imagens e fontes só embutidas (data:);
 *  - uma política CSP na página bloqueia qualquer carregamento externo;
 *  - scripts ficam bloqueados pela CSP (default-src 'none') e o Chromium roda com a rede desviada
 *    para um proxy inexistente;
 *  - limite de tamanho, tempo e de duas gerações simultâneas.
 *
 * Variáveis: CHROMIUM_PATH (padrão: /usr/bin/chromium-browser ou /usr/bin/chromium),
 *            PDF_TIMEOUT_S (padrão 90).
 */
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import express, { Request, Response } from 'express';
import { logger } from './obs/logger';
import { pdfDuration, pdfRenders } from './obs/metrics';

const log = logger('pdf');

const MAX_HTML = 9 * 1024 * 1024;
const MAX_PARALLEL = 2;
let active = 0;
const waiting: (() => void)[] = [];

export function chromiumPath(): string | null {
  const candidates = [process.env.CHROMIUM_PATH, '/usr/bin/chromium-browser', '/usr/bin/chromium', '/usr/bin/google-chrome'].filter(Boolean) as string[];
  return candidates.find(p => fs.existsSync(p)) || null;
}

/** Remove tudo o que pode executar código ou buscar recursos fora do documento. */
export function sanitizeReportHtml(html: string): string {
  let s = html;
  s = s.replace(/<!--[\s\S]*?-->/g, '');
  s = s.replace(/<(script|iframe|object|embed|frame|frameset|applet|portal|template|noscript)\b[\s\S]*?<\/\1\s*>/gi, '');
  s = s.replace(/<(script|iframe|object|embed|frame|frameset|applet|portal|link|base|meta|form|input|button|textarea|select)\b[^>]*>/gi, m =>
    /^<meta\s+charset=/i.test(m) ? m : ''
  );
  s = s.replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  // src/href/xlink:href/srcset/action só com data: ou âncora interna
  s = s.replace(/\s(src|href|xlink:href|srcset|action|formaction|poster|background)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/gi, (m, _a, _v, d1, d2, d3) => {
    const v = String(d1 ?? d2 ?? d3 ?? '').trim();
    return /^(data:(image|font)\/|#)/i.test(v) ? m : '';
  });
  s = s.replace(/url\(\s*(['"]?)(?!data:|#)[^)]*\1\s*\)/gi, 'none');
  s = s.replace(/@import[^;]+;/gi, '');
  return s;
}

const CSP =
  `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'">`;

async function slot(): Promise<() => void> {
  if (active >= MAX_PARALLEL) await new Promise<void>(r => waiting.push(r));
  active++;
  return () => {
    active--;
    waiting.shift()?.();
  };
}

export async function renderPdfFromHtml(html: string): Promise<Buffer> {
  const exe = chromiumPath();
  if (!exe) throw new Error('Chromium não instalado no servidor.');
  if (html.length > MAX_HTML) throw new Error('Relatório grande demais para gerar o PDF.');
  const clean = sanitizeReportHtml(html).replace(/<head([^>]*)>/i, `<head$1>${CSP}`);

  const release = await slot();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ipls-pdf-'));
  try {
    const input = path.join(dir, 'relatorio.html');
    const output = path.join(dir, 'relatorio.pdf');
    fs.writeFileSync(input, clean, 'utf-8');
    const args = [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--disable-extensions',
      '--disable-background-networking',
      '--disable-sync',
      '--no-first-run',
      '--mute-audio',
      '--proxy-server=http://127.0.0.1:9',
      '--proxy-bypass-list=<-loopback>',
      `--user-data-dir=${path.join(dir, 'perfil')}`,
      '--no-pdf-header-footer',
      '--generate-pdf-document-outline',
      `--print-to-pdf=${output}`,
      `file://${input}`
    ];
    const timeoutMs = Number(process.env.PDF_TIMEOUT_S || 90) * 1000;
    await new Promise<void>((resolve, reject) => {
      const child = spawn(exe, args, { stdio: ['ignore', 'ignore', 'pipe'] });
      let err = '';
      child.stderr.on('data', d => (err = (err + d).slice(-2000)));
      const t = setTimeout(() => {
        child.kill('SIGKILL');
        reject(new Error('Tempo esgotado gerando o PDF.'));
      }, timeoutMs);
      child.on('error', e => {
        clearTimeout(t);
        reject(e);
      });
      child.on('close', code => {
        clearTimeout(t);
        if (fs.existsSync(output) && fs.statSync(output).size > 0) resolve();
        else reject(new Error(`Chromium não gerou o PDF (código ${code}). ${err.split('\n').filter(l => /error/i.test(l)).slice(-2).join(' ')}`.trim()));
      });
    });
    return fs.readFileSync(output);
  } finally {
    release();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** POST /api/pdf { html, filename } → application/pdf. GET /api/pdf/status informa se está disponível. */
export function createPdfRouter() {
  const router = express.Router();
  const hits = new Map<string, number[]>();

  router.get('/pdf/status', (_req, res) => res.json({ available: !!chromiumPath() }));

  router.post('/pdf', async (req: Request, res: Response) => {
    // Limite simples por IP: 12 PDFs por minuto
    const ip = req.ip || 'x';
    const now = Date.now();
    const recent = (hits.get(ip) || []).filter(t => now - t < 60_000);
    if (recent.length >= 12) return res.status(429).json({ error: 'Muitos PDFs em pouco tempo. Aguarde um minuto.' });
    hits.set(ip, [...recent, now]);

    const html = typeof req.body?.html === 'string' ? req.body.html : '';
    if (!/^\s*<!doctype html>/i.test(html)) return res.status(400).json({ error: 'HTML do relatório ausente.' });
    const name = String(req.body?.filename || 'relatorio.pdf').replace(/[^\w.\-]+/g, '_').slice(0, 120);
    const t0 = Date.now();
    try {
      const pdf = await renderPdfFromHtml(html);
      pdfRenders.inc({ result: 'ok' });
      pdfDuration.observe((Date.now() - t0) / 1000);
      log.info('PDF gerado', { ms: Date.now() - t0, kb: Math.round(pdf.length / 1024) });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${name.endsWith('.pdf') ? name : `${name}.pdf`}"`);
      res.send(pdf);
    } catch (e: any) {
      pdfRenders.inc({ result: 'erro' });
      pdfDuration.observe((Date.now() - t0) / 1000);
      log.error('Falha ao gerar o PDF', { ms: Date.now() - t0, err: e });
      res.status(503).json({ error: e?.message || 'Falha ao gerar o PDF.' });
    }
  });
  return router;
}
