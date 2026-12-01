import React, { useCallback, useEffect, useState } from 'react';
import { Activity, CheckCircle2, XCircle, MinusCircle, RefreshCw, Loader2, AlertTriangle, ThumbsDown, MessageSquare } from 'lucide-react';
import type { ChatInteraction } from '../types';

type DepStatus = 'ok' | 'falha' | 'desativado';
interface HealthPayload {
  ready: { status: 'ok' | 'degradado' | 'falha'; checkedAt: string; dependencies: Record<string, { status: DepStatus; ms?: number; detail?: string }> };
  sei: {
    runs: { id: string; trigger: string; startedAt: string; finishedAt?: string; status: string; processes: number; newDocuments: number; launched: number; pending: number; errors: number }[];
  };
  travelBI: { runs: { at: string; trigger: string; ok: boolean; message: string; trips?: number; written?: number; ms?: number }[] };
  chat: { logEnabled: boolean; retentionDays: number; weeks: { week: string; total: number; alerts: number; fallback: number; rated: number; down: number }[] };
}

const DEP_LABEL: Record<string, string> = {
  postgres: 'Banco de dados (PostgreSQL)',
  ia_local: 'IA local',
  searxng: 'Busca na internet (SearXNG)',
  chromium: 'Chromium (PDFs)',
  ldap: 'Login de rede (LDAP/AD)'
};

const fmtDate = (iso?: string) =>
  iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';
const pct = (n: number, d: number) => (d ? `${((n / d) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%` : '—');
const secs = (ms?: number) => (ms == null ? '—' : `${(ms / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s`);

const StatusIcon: React.FC<{ status: DepStatus | boolean }> = ({ status }) =>
  status === 'ok' || status === true ? (
    <CheckCircle2 className="w-4 h-4 text-emerald-600" aria-label="ok" />
  ) : status === 'desativado' ? (
    <MinusCircle className="w-4 h-4 text-slate-400" aria-label="desativado" />
  ) : (
    <XCircle className="w-4 h-4 text-rose-600" aria-label="falha" />
  );

const card = 'bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 p-5';
const th = 'text-left font-semibold text-slate-600 dark:text-slate-300 px-2 py-1.5 border-b border-slate-200 dark:border-slate-700';
const td = 'px-2 py-1.5 border-b border-slate-100 dark:border-slate-800 align-top';

/** Saúde do sistema (somente administrador): dependências, coletas e qualidade do chat de IA. */
export const SystemHealthView: React.FC = () => {
  const [data, setData] = useState<HealthPayload | null>(null);
  const [items, setItems] = useState<Omit<ChatInteraction, 'userHash'>[]>([]);
  const [filter, setFilter] = useState<'alerta' | 'down' | 'todas'>('alerta');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [h, c] = await Promise.all([fetch('/api/admin/system-health'), fetch(`/api/admin/chat-interactions?filter=${filter}&limit=100`)]);
      if (!h.ok || !c.ok) throw new Error(`Falha ao carregar (HTTP ${h.ok ? c.status : h.status}).`);
      setData(await h.json());
      setItems((await c.json()).items || []);
    } catch (e: any) {
      setError(e?.message || 'Falha ao carregar.');
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    void load();
  }, [load]);

  const overall = data?.ready.status;

  return (
    <div className="space-y-5 pb-10">
      <div className={card}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Activity className="w-5 h-5 text-emerald-600" aria-hidden="true" />
              Saúde do sistema
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              Dependências do servidor, últimas coletas automáticas e qualidade das respostas do chat de IA.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="flex items-center gap-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60"
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />}
            Atualizar
          </button>
        </div>
        {error && <p className="mt-3 text-sm text-rose-700" role="alert">{error}</p>}
      </div>

      {data && (
        <>
          <section className={card} aria-labelledby="sh-deps">
            <h3 id="sh-deps" className="text-sm font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2">
              Dependências
              <span
                className={`text-[11px] px-2 py-0.5 rounded-full font-semibold ${
                  overall === 'ok'
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                    : overall === 'degradado'
                      ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                      : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                }`}
              >
                {overall === 'ok' ? 'tudo ok' : overall === 'degradado' ? 'degradado' : 'falha'}
              </span>
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">Verificado em {fmtDate(data.ready.checkedAt)}</p>
            <ul className="mt-3 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
              {Object.entries(data.ready.dependencies).map(([k, d]) => (
                <li key={k} className="flex items-start gap-2 rounded-lg border border-slate-200 dark:border-slate-700 p-2.5 text-sm">
                  <StatusIcon status={d.status} />
                  <div>
                    <div className="font-semibold text-slate-800 dark:text-slate-200">{DEP_LABEL[k] || k}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {d.status}
                      {d.ms != null ? ` · ${d.ms} ms` : ''}
                      {d.detail ? ` · ${d.detail}` : ''}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            <section className={card} aria-labelledby="sh-sei">
              <h3 id="sh-sei" className="text-sm font-bold text-slate-800 dark:text-slate-200">Coleta do SEI — últimas execuções</h3>
              {data.sei.runs.length === 0 ? (
                <p className="text-sm text-slate-500 mt-2">Nenhuma execução registrada.</p>
              ) : (
                <div className="overflow-x-auto mt-2">
                  <table className="w-full text-xs">
                    <thead>
                      <tr>
                        <th className={th} scope="col">Início</th>
                        <th className={th} scope="col">Gatilho</th>
                        <th className={th} scope="col">Situação</th>
                        <th className={th} scope="col">Processos</th>
                        <th className={th} scope="col">Lançados</th>
                        <th className={th} scope="col">Pendentes</th>
                        <th className={th} scope="col">Erros</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.sei.runs.map(r => (
                        <tr key={r.id}>
                          <td className={td}>{fmtDate(r.startedAt)}</td>
                          <td className={td}>{r.trigger}</td>
                          <td className={td}>
                            <span className={r.status === 'OK' ? 'text-emerald-700' : r.status === 'ERRO' ? 'text-rose-700 font-semibold' : 'text-amber-700'}>{r.status}</span>
                          </td>
                          <td className={td}>{r.processes}</td>
                          <td className={td}>{r.launched}</td>
                          <td className={td}>{r.pending}</td>
                          <td className={td}>{r.errors}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className={card} aria-labelledby="sh-bi">
              <h3 id="sh-bi" className="text-sm font-bold text-slate-800 dark:text-slate-200">BI de viagens — últimas execuções</h3>
              <p className="text-[11px] text-slate-500 mt-0.5">Desde a última reinicialização do servidor.</p>
              {data.travelBI.runs.length === 0 ? (
                <p className="text-sm text-slate-500 mt-2">Nenhuma execução desde que o servidor subiu.</p>
              ) : (
                <div className="overflow-x-auto mt-2">
                  <table className="w-full text-xs">
                    <thead>
                      <tr>
                        <th className={th} scope="col">Quando</th>
                        <th className={th} scope="col">Gatilho</th>
                        <th className={th} scope="col">Resultado</th>
                        <th className={th} scope="col">Duração</th>
                        <th className={th} scope="col">Mensagem</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.travelBI.runs.map((r, i) => (
                        <tr key={`${r.at}-${i}`}>
                          <td className={td}>{fmtDate(r.at)}</td>
                          <td className={td}>{r.trigger}</td>
                          <td className={td}><StatusIcon status={r.ok} /></td>
                          <td className={td}>{secs(r.ms)}</td>
                          <td className={`${td} max-w-[280px]`}>{r.message}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>

          <section className={card} aria-labelledby="sh-chat">
            <h3 id="sh-chat" className="text-sm font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-emerald-600" aria-hidden="true" />
              Qualidade do chat de IA por semana
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {data.chat.logEnabled
                ? `Registro ligado, com retenção de ${data.chat.retentionDays} dias. Semanas começando na segunda-feira.`
                : 'Registro das interações desligado (CHAT_LOG=off).'}
            </p>
            {data.chat.weeks.length === 0 ? (
              <p className="text-sm text-slate-500 mt-2">Nenhuma interação registrada nas últimas 12 semanas.</p>
            ) : (
              <div className="overflow-x-auto mt-2">
                <table className="w-full text-xs">
                  <thead>
                    <tr>
                      <th className={th} scope="col">Semana</th>
                      <th className={th} scope="col">Perguntas</th>
                      <th className={th} scope="col">Com alerta</th>
                      <th className={th} scope="col">Taxa de alerta</th>
                      <th className={th} scope="col">Contexto fixo (falha do agente)</th>
                      <th className={th} scope="col">Avaliadas</th>
                      <th className={th} scope="col">👎</th>
                      <th className={th} scope="col">Taxa de 👎</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.chat.weeks.map(w => (
                      <tr key={w.week}>
                        <td className={td}>{new Date(`${w.week}T12:00:00Z`).toLocaleDateString('pt-BR')}</td>
                        <td className={td}>{w.total}</td>
                        <td className={td}>{w.alerts}</td>
                        <td className={`${td} font-semibold`}>{pct(w.alerts, w.total)}</td>
                        <td className={td}>{w.fallback}</td>
                        <td className={td}>{w.rated}</td>
                        <td className={td}>{w.down}</td>
                        <td className={`${td} font-semibold`}>{pct(w.down, w.rated)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className={card} aria-labelledby="sh-review">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id="sh-review" className="text-sm font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600" aria-hidden="true" />
                Respostas para revisão
              </h3>
              <div className="flex gap-1 text-xs" role="group" aria-label="Filtro">
                {(
                  [
                    ['alerta', 'Com alerta'],
                    ['down', 'Com 👎'],
                    ['todas', 'Todas']
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setFilter(k)}
                    aria-pressed={filter === k}
                    className={`rounded-lg px-2.5 py-1 border ${
                      filter === k ? 'bg-emerald-600 text-white border-emerald-600' : 'border-slate-300 dark:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {items.length === 0 ? (
              <p className="text-sm text-slate-500 mt-3">Nenhuma resposta neste filtro.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {items.map(it => (
                  <li key={it.id} className="rounded-lg border border-slate-200 dark:border-slate-700">
                    <button
                      type="button"
                      onClick={() => setOpen(open === it.id ? null : it.id)}
                      aria-expanded={open === it.id}
                      className="w-full text-left p-3 flex flex-col gap-1 hover:bg-slate-50 dark:hover:bg-slate-800/60 rounded-lg"
                    >
                      <span className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                        <span>{fmtDate(it.createdAt)}</span>
                        <span>· {it.organizationAcronym} · {it.year}</span>
                        <span>· {it.path === 'agent' ? 'agente' : it.path === 'fallback' ? 'contexto fixo (falha do agente)' : 'contexto fixo'}</span>
                        <span>· {secs(it.timings?.totalMs)}</span>
                        {it.check.status === 'alerta' && <span className="text-amber-700 font-semibold">· alerta</span>}
                        {it.feedback?.rating === 'down' && (
                          <span className="text-rose-700 font-semibold flex items-center gap-0.5">
                            · <ThumbsDown className="w-3 h-3" aria-hidden="true" /> {it.feedback.reason || ''}
                          </span>
                        )}
                        {it.feedback?.rating === 'up' && <span className="text-emerald-700">· 👍</span>}
                      </span>
                      <span className="text-sm font-semibold text-slate-800 dark:text-slate-200 line-clamp-2">{it.question}</span>
                      {it.check.reasons.length > 0 && (
                        <span className="text-xs text-amber-800 dark:text-amber-300">{it.check.reasons.map(r => r.detail).join(' ')}</span>
                      )}
                    </button>
                    {open === it.id && (
                      <div className="px-3 pb-3 space-y-2 text-xs">
                        <div className="text-slate-500">
                          Modelo: {it.model || '—'} · LLM: {secs(it.timings?.llmMs)} em {it.timings?.llmCalls ?? 0} chamada(s) · rodadas de ferramentas:{' '}
                          {it.timings?.toolRounds ?? 0} · números conferidos: {it.check.numbersChecked}
                        </div>
                        {it.tools.length > 0 && (
                          <div className="text-slate-600 dark:text-slate-400">
                            Ferramentas: {it.tools.map(t => `${t.tool}${t.ok ? '' : ' (erro)'} ${t.ms} ms`).join(' · ')}
                          </div>
                        )}
                        {it.agentError && <div className="text-rose-700">Erro do agente: {it.agentError}</div>}
                        <pre className="whitespace-pre-wrap font-sans text-[12.5px] leading-relaxed bg-slate-50 dark:bg-slate-800 rounded-lg p-3 max-h-96 overflow-y-auto">
                          {it.answer}
                        </pre>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
};
