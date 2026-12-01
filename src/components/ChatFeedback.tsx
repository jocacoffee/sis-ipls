import React, { useState } from 'react';
import { AlertTriangle, ThumbsDown, ThumbsUp, Send } from 'lucide-react';

/** Aviso discreto quando a verificação automática da resposta encontrou algo a conferir. */
export const ChatQualityNotice: React.FC<{ reasons: string[] }> = ({ reasons }) => (
  <details className="mt-3 rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 px-3 py-2 text-[11.5px] text-amber-900 dark:text-amber-200">
    <summary className="cursor-pointer select-none flex items-center gap-1.5 font-semibold list-none">
      <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      Confira os números: a verificação automática encontrou pontos a revisar.
    </summary>
    {reasons.length > 0 && (
      <ul className="mt-1.5 ml-5 list-disc space-y-0.5 font-normal">
        {reasons.map((r, i) => (
          <li key={i}>{r}</li>
        ))}
      </ul>
    )}
  </details>
);

const REASONS = ['Número errado', 'Órgão ou ano errado', 'Não respondeu à pergunta', 'Resposta incompleta', 'Outro'];

/** Avaliação 👍/👎 da resposta, com motivo opcional no 👎. */
export const ChatFeedback: React.FC<{ interactionId: string }> = ({ interactionId }) => {
  const [rating, setRating] = useState<'up' | 'down' | null>(null);
  const [reason, setReason] = useState('');
  const [detail, setDetail] = useState('');
  const [reasonSent, setReasonSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async (r: 'up' | 'down', why?: string) => {
    setError(null);
    try {
      const res = await fetch('/api/chat/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ interactionId, rating: r, ...(why ? { reason: why } : {}) })
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `HTTP ${res.status}`);
      }
      return true;
    } catch (e: any) {
      setError(e?.message || 'Não foi possível registrar a avaliação.');
      return false;
    }
  };

  const rate = async (r: 'up' | 'down') => {
    const prev = rating;
    setRating(r);
    setReasonSent(false);
    if (!(await send(r))) setRating(prev);
  };

  const sendReason = async () => {
    const why = [reason, detail.trim()].filter(Boolean).join(': ');
    if (!why) return;
    if (await send('down', why)) setReasonSent(true);
  };

  const btn = (active: boolean) =>
    `flex items-center gap-1 rounded px-1 py-0.5 hover:text-slate-700 dark:hover:text-slate-200 ${active ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : ''}`;

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-1" role="group" aria-label="Avaliar a resposta">
        <button type="button" onClick={() => rate('up')} className={btn(rating === 'up')} aria-pressed={rating === 'up'} title="Resposta útil">
          <ThumbsUp className="w-3 h-3" aria-hidden="true" />
          <span className="sr-only">Resposta útil</span>
        </button>
        <button
          type="button"
          onClick={() => rate('down')}
          className={btn(rating === 'down').replace('text-emerald-700 dark:text-emerald-400', 'text-rose-700 dark:text-rose-400')}
          aria-pressed={rating === 'down'}
          title="Resposta com problema"
        >
          <ThumbsDown className="w-3 h-3" aria-hidden="true" />
          <span className="sr-only">Resposta com problema</span>
        </button>
        {rating && !error && <span className="text-[10px]" role="status">Obrigado pela avaliação.</span>}
        {error && <span className="text-[10px] text-rose-700 dark:text-rose-400" role="alert">{error}</span>}
      </div>
      {rating === 'down' && !reasonSent && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <label className="sr-only" htmlFor={`fb-reason-${interactionId}`}>Motivo</label>
          <select
            id={`fb-reason-${interactionId}`}
            value={reason}
            onChange={e => setReason(e.target.value)}
            className="rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-1.5 py-0.5"
          >
            <option value="">Motivo (opcional)</option>
            {REASONS.map(r => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
          <label className="sr-only" htmlFor={`fb-detail-${interactionId}`}>Detalhe</label>
          <input
            id={`fb-detail-${interactionId}`}
            value={detail}
            onChange={e => setDetail(e.target.value.slice(0, 300))}
            placeholder="Detalhe (opcional)"
            className="w-48 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-1.5 py-0.5"
          />
          <button
            type="button"
            onClick={sendReason}
            disabled={!reason && !detail.trim()}
            className="flex items-center gap-1 rounded bg-slate-200 dark:bg-slate-700 px-2 py-0.5 disabled:opacity-50"
          >
            <Send className="w-3 h-3" aria-hidden="true" /> Enviar
          </button>
        </div>
      )}
    </div>
  );
};
