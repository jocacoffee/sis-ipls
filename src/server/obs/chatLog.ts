/**
 * Registro das interações com o chat de IA (coleção chatInteractions, gravada no PostgreSQL como as
 * demais coleções do iPLS). Serve para medir a qualidade das respostas: verificações automáticas,
 * avaliação 👍/👎 do usuário e revisão pelo administrador na tela "Saúde do sistema".
 *
 * Privacidade: o usuário fica só em hash (HMAC com segredo do servidor), a pergunta e a resposta
 * são limitadas em tamanho e os registros mais antigos que CHAT_LOG_DAYS (padrão 90) são apagados.
 * Somente o administrador consulta (rotas /api/admin/*).
 *
 * Variáveis de ambiente:
 *   CHAT_LOG=off        não registra as interações (verificações e métricas continuam)
 *   CHAT_LOG_DAYS       retenção em dias (padrão 90)
 *   CHAT_LOG_SALT       segredo do hash do usuário (padrão: SESSION_SECRET)
 */
import crypto from 'crypto';
import { storage } from '../storage';
import type { ChatInteraction } from '../../types';
import { logger } from './logger';

const log = logger('chat-log');
const MAX_QUESTION = 2000;
const MAX_ANSWER = 12000;
const MAX_RECORDS = 20000;

export const chatLogEnabled = () => (process.env.CHAT_LOG || '').toLowerCase() !== 'off';
const retentionDays = () => Math.max(1, Number(process.env.CHAT_LOG_DAYS) || 90);

let fallbackSalt = '';
function salt(): string {
  const s = process.env.CHAT_LOG_SALT || process.env.SESSION_SECRET;
  if (s) return s;
  // Sem segredo configurado (desenvolvimento): hash estável só até reiniciar
  return (fallbackSalt ||= crypto.randomBytes(32).toString('hex'));
}

/** Hash do login: o mesmo usuário gera sempre o mesmo valor, sem revelar quem é. */
export const hashUser = (username: string) =>
  crypto.createHmac('sha256', salt()).update(username.trim().toLowerCase()).digest('hex').slice(0, 24);

const db = () => storage.getDatabase();

export function recordChatInteraction(rec: Omit<ChatInteraction, 'id' | 'createdAt'>): ChatInteraction | null {
  if (!chatLogEnabled()) return null;
  const full: ChatInteraction = {
    ...rec,
    id: `chat-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
    createdAt: new Date().toISOString(),
    question: rec.question.slice(0, MAX_QUESTION),
    answer: rec.answer.slice(0, MAX_ANSWER)
  };
  const list = (db().chatInteractions ||= []);
  list.unshift(full);
  if (list.length > MAX_RECORDS) list.splice(MAX_RECORDS);
  storage.scheduleSave();
  return full;
}

/** Avaliação do usuário. Só quem perguntou avalia a própria resposta. */
export function setChatFeedback(
  id: string,
  username: string,
  rating: 'up' | 'down',
  reason?: string
): 'ok' | 'nao_encontrada' | 'proibido' {
  const rec = (db().chatInteractions || []).find(r => r.id === id);
  if (!rec) return 'nao_encontrada';
  if (rec.userHash !== hashUser(username)) return 'proibido';
  rec.feedback = { rating, ...(reason ? { reason: reason.slice(0, 500) } : {}), at: new Date().toISOString() };
  storage.scheduleSave();
  return 'ok';
}

/** Apaga os registros fora da retenção. Devolve quantos saíram. */
export function pruneChatLog(): number {
  const list = db().chatInteractions || [];
  const limit = Date.now() - retentionDays() * 86400_000;
  const keep = list.filter(r => Date.parse(r.createdAt) >= limit);
  const removed = list.length - keep.length;
  if (removed) {
    list.splice(0, list.length, ...keep);
    storage.scheduleSave();
    log.info('Registros do chat fora da retenção apagados', { removed, days: retentionDays() });
  }
  return removed;
}

/** Limpeza na subida e a cada 6 horas. */
export function startChatLogRetention(): void {
  pruneChatLog();
  setInterval(() => pruneChatLog(), 6 * 3600_000).unref();
}

/** Segunda-feira (UTC) da semana da data, em AAAA-MM-DD. */
function weekOf(iso: string): string {
  const d = new Date(iso);
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day);
  return d.toISOString().slice(0, 10);
}

export interface ChatWeekStats {
  week: string;
  total: number;
  alerts: number;
  fallback: number;
  rated: number;
  down: number;
}

/** Taxa de alertas e de 👎 por semana (últimas `weeks` semanas, mais recente primeiro). */
export function chatWeeklyStats(weeks = 12): ChatWeekStats[] {
  const map = new Map<string, ChatWeekStats>();
  const since = Date.now() - weeks * 7 * 86400_000;
  for (const r of db().chatInteractions || []) {
    if (Date.parse(r.createdAt) < since) continue;
    const w = weekOf(r.createdAt);
    const s = map.get(w) || { week: w, total: 0, alerts: 0, fallback: 0, rated: 0, down: 0 };
    s.total++;
    if (r.check?.status === 'alerta') s.alerts++;
    if (r.path === 'fallback') s.fallback++;
    if (r.feedback) {
      s.rated++;
      if (r.feedback.rating === 'down') s.down++;
    }
    map.set(w, s);
  }
  return [...map.values()].sort((a, b) => b.week.localeCompare(a.week));
}

/** Lista para revisão (sem o hash do usuário). */
export function listChatInteractions(opts: { filter?: 'alerta' | 'down' | 'todas'; limit?: number }) {
  const limit = Math.min(500, Math.max(1, opts.limit || 100));
  const f = opts.filter || 'alerta';
  return (db().chatInteractions || [])
    .filter(r => f === 'todas' || (f === 'alerta' ? r.check?.status === 'alerta' : r.feedback?.rating === 'down'))
    .slice(0, limit)
    .map(({ userHash: _u, ...rest }) => rest);
}
