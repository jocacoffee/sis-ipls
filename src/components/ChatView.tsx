import React, { useState, useRef, useEffect } from 'react';
import { reportOrgLabels } from '../services/annualReportSections';
import { ChatMarkdown } from './ChatMarkdown';
import { ChatThinking } from './ChatThinking';
import { ChatFeedback, ChatQualityNotice } from './ChatFeedback';
import type { Organization } from '../types';
import {
  MessageSquare,
  Send,
  Sparkles,
  FileText,
  Database,
  BookOpen,
  HelpCircle,
  TrendingUp,
  AlertCircle,
  Copy,
  Check,
  Building2,
  RefreshCw,
  CornerDownLeft,
  Settings,
  Server,
  Cpu,
  Zap,
  Globe,
  Wifi,
  WifiOff,
  CheckCircle2,
  XCircle,
  Loader2,
  Sliders,
  ChevronDown,
  Info
} from 'lucide-react';
import {
  ChatMessage,
  Indicator,
  IndicatorMeasurement,
  IndicatorTarget,
  ActionPlan,
  PLSDocument,
  InconsistencyAlert,
  AIProviderMode,
  LocalAIConfig
} from '../types';

interface ChatViewProps {
  organizationName: string;
  organizationId: string;
  /** Órgão selecionado (seção, TRF1 2º grau ou consolidado), para a saudação. */
  organization?: Organization;
  selectedYear: number;
  indicators: Indicator[];
  measurements: IndicatorMeasurement[];
  targets: IndicatorTarget[];
  actionPlans: ActionPlan[];
  documents: PLSDocument[];
  alerts: InconsistencyAlert[];
  initialQuery?: string;
  onClearInitialQuery?: () => void;
}

const DEFAULT_LOCAL_CONFIG: LocalAIConfig = {
  endpoint: 'http://localhost:11434/v1',
  model: 'llama3.3',
  apiKey: '',
  temperature: 0.2
};

export const ChatView: React.FC<ChatViewProps> = ({
  organizationName,
  organizationId,
  organization,
  selectedYear,
  indicators,
  measurements,
  targets,
  actionPlans,
  documents,
  alerts,
  initialQuery,
  onClearInitialQuery
}) => {
  // AI Provider & Local AI settings
  const [providerMode, setProviderMode] = useState<AIProviderMode>('local');
  const [serverAI, setServerAI] = useState<{ defaultProvider: AIProviderMode; localModel: string | null; localAvailable: boolean } | null>(null);
  useEffect(() => {
    fetch('/api/ai/config')
      .then(r => r.json())
      .then(cfg => {
        setServerAI(cfg);
        setProviderMode(cfg.defaultProvider);
      })
      .catch(() => setProviderMode('heuristic'));
  }, []);

  const [localConfig, setLocalConfig] = useState<LocalAIConfig>(() => {
    try {
      const saved = localStorage.getItem('ipls_local_ai_config');
      return saved ? JSON.parse(saved) : DEFAULT_LOCAL_CONFIG;
    } catch {
      return DEFAULT_LOCAL_CONFIG;
    }
  });

  const [showConfigModal, setShowConfigModal] = useState<boolean>(false);
  const [testingConnection, setTestingConnection] = useState<boolean>(false);
  const [connectionTestResult, setConnectionTestResult] = useState<{
    success: boolean;
    message: string;
    latencyMs?: number;
    models?: string[];
  } | null>(null);

  // Saudação conforme o órgão selecionado: seção judiciária, TRF1 2º grau ou consolidado da 1ª Região
  const buildWelcome = (): ChatMessage => {
    const labels = reportOrgLabels(organization, organizationName);
    const scopeName = organization?.isConsolidated
      ? '**Justiça Federal da 1ª Região — dados consolidados**'
      : organization?.id === 'org-trf1-2g'
      ? 'do **Tribunal Regional Federal da 1ª Região (2º grau)**'
      : `da **${organization?.name || organizationName}**`;
    // "da SJRR", "do TRF1-2G", "da 1ª Região" (com o artigo certo)
    const ofOrg = organization?.isConsolidated
      ? 'da 1ª Região'
      : organization?.id === 'org-trf1-2g'
      ? `do ${labels.acronym}`
      : `da ${labels.acronym}`;
    const intro = organization?.isConsolidated
      ? `Olá! Sou o assistente de análise do PLS da ${scopeName}.\n\nOs números são a soma das 13 seções judiciárias e do TRF1 2º grau nos indicadores somáveis; percentuais e índices não são somados.`
      : `Olá! Sou o assistente de análise do PLS ${scopeName}.`;
    return {
      id: 'welcome',
      sender: 'assistant',
      timestamp: new Date().toISOString(),
      text: `${intro}\n\nRespondo com base nas medições ${ofOrg} registradas no iPLS e nas Resoluções CNJ nº 400/2021 e nº 594/2024. Quando um dado não estiver no sistema, eu aviso.\n\nComo posso ajudar?`,
      suggestedQuestions: [
        `Como evoluiu o consumo de energia elétrica ${ofOrg} de 2021 a 2025?`,
        'Quais indicadores têm alertas de qualidade de dados?',
        'Como está o consumo de papel no exercício atual?',
        organization?.isConsolidated
          ? 'Quais unidades mais contribuem para o consumo de energia da 1ª Região?'
          : 'Quais dados existem sobre a Resolução CNJ 594/2024 (Justiça Carbono Zero)?'
      ],
      providerUsed: 'local',
      modelUsed: 'Assistente iPLS'
    };
  };

  const [messages, setMessages] = useState<ChatMessage[]>(() => [buildWelcome()]);
  // Leitores de tela: anuncia cada resposta nova do assistente (texto sem marcação), uma vez
  const [srAnnounce, setSrAnnounce] = useState('');
  const announcedId = useRef<string | null>(null);
  useEffect(() => {
    const last = messages[messages.length - 1];
    if (!last || last.sender === 'user' || last.id === 'welcome' || announcedId.current === last.id) return;
    announcedId.current = last.id;
    const plain = last.text
      .replace(/```[\s\S]*?```/g, ' (trecho de código) ')
      .replace(/\\[()[\]]/g, ' ')
      .replace(/[#>*_`|]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    setSrAnnounce(`Resposta do assistente: ${plain}`);
  }, [messages]);

  // Ao trocar de órgão: refaz a saudação se a conversa ainda não começou; senão, registra a troca
  const lastOrgRef = useRef(organizationId);
  useEffect(() => {
    const welcome = buildWelcome();
    if (lastOrgRef.current === organizationId) {
      // Nomes do órgão podem chegar depois do carregamento inicial
      setMessages(prev => (prev.length === 1 && prev[0].id === 'welcome' ? [welcome] : prev));
      return;
    }
    lastOrgRef.current = organizationId;
    setMessages(prev =>
      prev.length === 1 && prev[0].id === 'welcome'
        ? [welcome]
        : [
            ...prev,
            {
              ...welcome,
              id: `org-change-${Date.now()}`,
              text: organization?.isConsolidated
                ? 'Órgão alterado. A partir de agora, as respostas usam os **dados consolidados da 1ª Região**.'
                : `Órgão alterado. A partir de agora, as respostas usam os dados de **${reportOrgLabels(organization, organizationName).acronym}**.`
            }
          ]
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organizationId, organization?.name]);

  const [inputQuery, setInputQuery] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  /** Id da pergunta em andamento, para o indicador de espera consultar a etapa real do agente. */
  const [requestId, setRequestId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);

  // Rola só a área de mensagens. scrollIntoView rolaria também os contêineres de fora
  // (inclusive o layout principal, que é fixo), deixando a tela deslocada.
  const scrollToBottom = () => {
    const box = messagesContainerRef.current;
    if (box) box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' });
  };
  /** Coloca o início de uma mensagem no topo da área de mensagens (para ler a resposta do começo). */
  const scrollToMessageStart = (id: string) => {
    const box = messagesContainerRef.current;
    const el = box?.querySelector<HTMLElement>(`[data-msg-id="${CSS.escape(id)}"]`);
    if (!box || !el) return;
    const top = el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - 12;
    box.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
  };

  /** Resposta sendo escrita (streaming), antes da versão final com as fontes. */
  const [draft, setDraft] = useState<{ id: string; text: string } | null>(null);
  // Próxima rolagem: 'bottom' (pergunta enviada) ou o id da resposta que começou
  const scrollTarget = useRef<'bottom' | string | null>('bottom');

  useEffect(() => {
    const target = scrollTarget.current;
    if (!target) return;
    scrollTarget.current = null;
    if (target === 'bottom') scrollToBottom();
    else requestAnimationFrame(() => scrollToMessageStart(target));
  }, [messages, isLoading, draft?.id]);

  // Save provider choice in localStorage
  useEffect(() => {
    localStorage.setItem('ipls_ai_provider', providerMode);
  }, [providerMode]);

  // Save localConfig in localStorage
  useEffect(() => {
    localStorage.setItem('ipls_local_ai_config', JSON.stringify(localConfig));
  }, [localConfig]);

  // Execute initial query if passed from other views
  useEffect(() => {
    if (initialQuery && initialQuery.trim().length > 0) {
      handleSendMessage(initialQuery);
      if (onClearInitialQuery) onClearInitialQuery();
    }
  }, [initialQuery]);

  const handleTestLocalConnection = async () => {
    setTestingConnection(true);
    setConnectionTestResult(null);
    try {
      const res = await fetch('/api/ai/test-local', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(localConfig)
      });
      const data = await res.json();
      setConnectionTestResult(data);
    } catch (err: any) {
      setConnectionTestResult({
        success: false,
        message: `Falha de rede ao testar endpoint: ${err?.message || 'Host inacessível'}`
      });
    } finally {
      setTestingConnection(false);
    }
  };

  const handleSendMessage = async (textToSend: string) => {
    const q = textToSend.trim();
    if (!q || isLoading) return;

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      sender: 'user',
      timestamp: new Date().toISOString(),
      text: q
    };

    const nextHistory = [...messages, userMsg];
    scrollTarget.current = 'bottom';
    setMessages(nextHistory);
    setInputQuery('');
    const rid = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `q-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    setRequestId(rid);
    setIsLoading(true);

    try {
      // Build conversation history for context
      const conversationHistory = nextHistory
        .filter(m => m.id !== 'welcome')
        .slice(-6)
        .map(m => ({
          role: (m.sender === 'user' ? 'user' : 'assistant') as 'user' | 'assistant',
          content: m.text
        }));

      // Call server endpoint with RAG + Gemini / Local AI
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: q,
          year: selectedYear,
          orgId: organizationId,
          provider: providerMode,
          conversationHistory,
          requestId: rid,
          stream: true
        })
      });

      const isStream = res.ok && (res.headers.get('content-type') || '').includes('ndjson') && !!res.body;
      if (isStream) {
        // NDJSON: rascunho crescendo ("draft"), descarte ("reset"), resposta final ("done") ou erro
        const draftId = `draft-${rid}`;
        let started = false;
        let final: ChatMessage | null = null;
        const reader = res.body!.getReader();
        const decoder = new TextDecoder();
        let buf = '';
        const handle = (line: string) => {
          if (!line.trim()) return;
          let evt: any;
          try {
            evt = JSON.parse(line);
          } catch {
            return;
          }
          if (evt.type === 'draft' && typeof evt.text === 'string') {
            if (!started) {
              started = true;
              scrollTarget.current = draftId;
            }
            setDraft({ id: draftId, text: evt.text });
          } else if (evt.type === 'reset') {
            started = false;
            setDraft(null);
          } else if (evt.type === 'done' && evt.message) {
            final = evt.message as ChatMessage;
          } else if (evt.type === 'error') {
            throw new Error(evt.error || 'Falha no servidor.');
          }
        };
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          let nl: number;
          while ((nl = buf.indexOf('\n')) >= 0) {
            handle(buf.slice(0, nl));
            buf = buf.slice(nl + 1);
          }
        }
        handle(buf);
        if (!final) throw new Error('A resposta foi interrompida. Tente novamente.');
        const finalMsg: ChatMessage = final;
        // Sem rascunho (ex.: Gemini, contexto fixo): rola para o início da resposta final
        if (!started) scrollTarget.current = finalMsg.id;
        setDraft(null);
        setMessages(prev => [...prev, finalMsg]);
      } else if (res.ok) {
        const aiResponse: ChatMessage = await res.json();
        scrollTarget.current = aiResponse.id;
        setMessages(prev => [...prev, aiResponse]);
      } else {
        const body = await res.json().catch(() => ({}));
        throw new Error(
          res.status === 401
            ? 'Entre com seu usuário de rede (botão "Entrar", na barra lateral) para usar o chat.'
            : body.error || `Falha no servidor (HTTP ${res.status}).`
        );
      }
    } catch (err: any) {
      // Sem resposta inventada: apenas informa o erro
      setDraft(null);
      setMessages(prev => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          sender: 'assistant',
          timestamp: new Date().toISOString(),
          text: `> ⚠️ ${err?.message || 'Não foi possível consultar o servidor. Tente novamente.'}`,
          providerUsed: providerMode
        }
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleCopyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Sem permissão de área de transferência: copia por seleção temporária
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  /** Coloca uma pergunta anterior na caixa de texto, para ajustar e reenviar. */
  const handleReuseQuestion = (text: string) => {
    setInputQuery(text);
    setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(text.length, text.length);
    }, 0);
  };

  return (
    <div className="flex flex-col h-[calc(100vh-8.5rem)] rounded-2xl border border-slate-200/80 bg-white shadow-xs overflow-hidden transition-colors dark:border-slate-800/80 dark:bg-slate-900">
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">{srAnnounce}</div>
      {/* Header com Seletor de IA (Gemini RAG vs IA Local SJRR) */}
      <div className="p-4 sm:px-6 border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-emerald-700 text-white shadow-xs">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Inteligência do PLS
              </h3>
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-mono font-bold text-emerald-700 border border-emerald-200/60 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-800">
                RAG Normativo & Auditado
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Análise com Gemini Cloud API e suporte a IA Local (On-Premise na SJRR)
            </p>
          </div>
        </div>

        {/* Engine Switcher & Local Settings Button */}
        <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
          {/* Provider Toggle Pill */}
          <div className="flex items-center rounded-xl bg-slate-200/70 dark:bg-slate-800 p-0.5 border border-slate-300/60 dark:border-slate-700 text-xs">
            <button
              onClick={() => setProviderMode('gemini')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition-all ${
                providerMode === 'gemini'
                  ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-2xs font-bold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
              title="Utiliza a API Google Gemini com RAG completo"
            >
              <Globe className="w-3.5 h-3.5 text-blue-500" />
              <span>Gemini Nuvem</span>
            </button>

            <button
              onClick={() => setProviderMode('local')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition-all ${
                providerMode === 'local'
                  ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-2xs font-bold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
              title="Utiliza o servidor de IA local nas dependências da SJRR (Ollama / Rede Local)"
            >
              <Server className="w-3.5 h-3.5 text-amber-500" />
              <span>IA Local (SJRR)</span>
            </button>

            <button
              onClick={() => setProviderMode('heuristic')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition-all ${
                providerMode === 'heuristic'
                  ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-2xs font-bold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
              title="Motor determinístico interno (100% offline)"
            >
              <Zap className="w-3.5 h-3.5 text-emerald-500" />
              <span>Offline</span>
            </button>
          </div>

          {/* Config Local AI Button */}
          <button
            onClick={() => setShowConfigModal(true)}
            className="p-2 rounded-xl border border-slate-300/80 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 transition-colors flex items-center gap-1 text-xs font-semibold shadow-2xs"
            title="Configurar IA Local para uso nas dependências da SJRR"
          >
            <Settings className="w-4 h-4 text-slate-500" />
            <span className="hidden sm:inline">Configurar IA Local</span>
          </button>
        </div>
      </div>

      {/* Active Mode Notice Banner */}
      <div className="px-4 py-2 bg-slate-100/70 dark:bg-slate-800/60 border-b border-slate-200/80 dark:border-slate-700 flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300">
        <div className="flex items-center gap-2">
          {providerMode === 'gemini' && (
            <>
              <span className="w-2 h-2 rounded-full bg-blue-500 animate-pulse"></span>
              <span><strong>Modo Gemini API (RAG Ativo):</strong> Análise com <em>gemini-3.8-flash</em> cruzando Resoluções CNJ 400/2021 e 594/2024 com dados reais de {selectedYear}.</span>
            </>
          )}
          {providerMode === 'local' && (
            <>
              <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse"></span>
              <span><strong>IA local:</strong> modelo <strong>{serverAI?.localModel || 'não configurado'}</strong>, configurado no servidor do iPLS, que consulta a base do iPLS por ferramentas (somente leitura) antes de responder.</span>
            </>
          )}
          {providerMode === 'heuristic' && (
            <>
              <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
              <span><strong>Modo Offline Interno:</strong> Motor de inferência e cálculo relacional sem conexão externa.</span>
            </>
          )}
        </div>

        <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 hidden md:inline">
          {organizationName} · {selectedYear}
        </span>
      </div>

      {/* Message Thread */}
      <div ref={messagesContainerRef} className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
        {messages.map(msg => {
          const isUser = msg.sender === 'user';

          return (
            <div
              key={msg.id}
              data-msg-id={msg.id}
              className={`flex flex-col ${isUser ? 'items-end' : 'items-start'} max-w-3xl ${
                isUser ? 'ml-auto' : 'mr-auto'
              }`}
            >
              <div
                className={`p-4 sm:p-5 rounded-3xl font-chat text-[13.5px] leading-[1.6] antialiased ${
                  isUser
                    ? 'bg-emerald-600 text-white rounded-br-xs shadow-xs font-medium'
                    : 'bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 text-slate-900 dark:text-slate-100 rounded-bl-xs shadow-xs'
                }`}
              >
                {/* Provider / Model Badge if available */}
                {!isUser && msg.modelUsed && (
                  <div className="flex items-center gap-2 mb-2 pb-2 border-b border-slate-200/60 dark:border-slate-700/60 text-[10px]">
                    <span className="flex items-center gap-1 font-semibold text-emerald-800 dark:text-emerald-300">
                      <Sparkles className="w-3 h-3 text-emerald-600" />
                      {msg.modelUsed}
                    </span>
                    {msg.providerUsed === 'gemini' && (
                      <span className="px-1.5 py-0.2 rounded bg-blue-100 text-blue-800 font-bold dark:bg-blue-950 dark:text-blue-300">
                        Google Gemini
                      </span>
                    )}
                    {msg.providerUsed === 'local' && (
                      <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 font-bold dark:bg-amber-950 dark:text-amber-300">
                        IA Local SJRR
                      </span>
                    )}
                  </div>
                )}

                {/* Text Content */}
                {isUser ? (
                  <div className="whitespace-pre-wrap font-sans">{msg.text}</div>
                ) : (
                  <ChatMarkdown text={msg.text} />
                )}

                {/* Verificação automática: aviso discreto, sem bloquear a resposta */}
                {!isUser && msg.quality?.status === 'alerta' && <ChatQualityNotice reasons={msg.quality.reasons} />}

                {/* Evidence & Sources */}
                {msg.sources && msg.sources.length > 0 && (
                  <div className="mt-4 pt-3 border-t border-slate-200/60 dark:border-slate-700/60 space-y-2">
                    <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider block">
                      Evidências e Fontes Utilizadas:
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {msg.sources.map((s, idx) => (
                        <div
                          key={idx}
                          className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11.5px] shadow-2xs"
                        >
                          {s.type === 'DADO_ESTRUTURADO' && <Database className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />}
                          {s.type === 'DOCUMENTO' && <FileText className="w-3 h-3 text-blue-600 dark:text-blue-400" />}
                          {s.type === 'NORMATIVA' && <BookOpen className="w-3 h-3 text-purple-600 dark:text-purple-400" />}
                          {s.type === 'INTERNET' && <Globe className="w-3 h-3 text-sky-600 dark:text-sky-400" />}
                          <span className="font-semibold text-slate-800 dark:text-slate-200">{s.title}:</span>
                          {s.type === 'INTERNET' && /^https?:\/\//.test(s.reference) ? (
                            <a
                              href={s.reference}
                              target="_blank"
                              rel="noopener noreferrer nofollow"
                              title={s.details || s.reference}
                              className="text-sky-700 dark:text-sky-300 underline underline-offset-2 text-[10px] max-w-[260px] truncate"
                            >
                              {s.details || s.reference}
                            </a>
                          ) : (
                            <span className="text-slate-500 dark:text-slate-400 font-mono text-[10px]">{s.reference}</span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Suggested Questions */}
                {msg.suggestedQuestions && msg.suggestedQuestions.length > 0 && (
                  <div className="mt-4 pt-3 border-t border-slate-200/60 dark:border-slate-700/60">
                    <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider block mb-2">
                      Perguntas Recomendadas:
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {msg.suggestedQuestions.map((q, idx) => (
                        <button
                          key={idx}
                          onClick={() => handleSendMessage(q)}
                          className="text-[11.5px] font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 px-3 py-1.5 rounded-xl transition-colors text-left"
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Timestamp & Copy */}
              <div className="mt-1 flex items-center gap-2 px-2 text-[10px] text-slate-500 dark:text-slate-400">
                <span>{new Date(msg.timestamp).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>
                {isUser && (
                  <button
                    onClick={() => handleReuseQuestion(msg.text)}
                    className="hover:text-slate-600 dark:hover:text-slate-300 flex items-center gap-1 ml-1"
                    title="Colocar esta pergunta na caixa de texto para ajustar e reenviar"
                  >
                    <CornerDownLeft className="w-3 h-3" />
                    <span>Reusar</span>
                  </button>
                )}
                {
                  <button
                    onClick={() => handleCopyText(msg.id, msg.text)}
                    className="hover:text-slate-600 dark:hover:text-slate-300 flex items-center gap-1 ml-1"
                    title={isUser ? 'Copiar a pergunta' : 'Copiar a resposta'}
                  >
                    {copiedId === msg.id ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-600" />
                        <span className="text-emerald-600 font-semibold">Copiado</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Copiar</span>
                      </>
                    )}
                  </button>
                }
                {!isUser && msg.interactionId && (
                  <span className="ml-2">
                    <ChatFeedback interactionId={msg.interactionId} />
                  </span>
                )}
              </div>
            </div>
          );
        })}

        {isLoading && draft && (
          <div data-msg-id={draft.id} className="flex flex-col items-start max-w-3xl mr-auto" aria-busy="true">
            <div className="p-4 sm:p-5 rounded-3xl font-chat text-[13.5px] leading-[1.6] antialiased bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 text-slate-900 dark:text-slate-100 rounded-bl-xs shadow-xs">
              <div className="flex items-center gap-2 mb-2 pb-2 border-b border-slate-200/60 dark:border-slate-700/60 text-[10px] font-semibold text-emerald-800 dark:text-emerald-300">
                <Sparkles className="w-3 h-3 text-emerald-600 animate-pulse" />
                Escrevendo a resposta…
              </div>
              <ChatMarkdown text={draft.text} />
              <span className="inline-block w-1.5 h-3.5 ml-0.5 align-middle bg-emerald-500 animate-pulse rounded-sm" aria-hidden="true" />
            </div>
          </div>
        )}

        {isLoading && (
          // Fica montado (só escondido) enquanto há rascunho, para não recomeçar as etapas se ele for descartado
          <div className={draft ? 'hidden' : undefined}>
            <ChatThinking mode={providerMode} model={serverAI?.localModel} requestId={requestId} />
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Input Bar */}
      <div className="p-3.5 sm:p-4 border-t border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
        <form
          onSubmit={e => {
            e.preventDefault();
            handleSendMessage(inputQuery);
          }}
          className="flex items-center gap-2"
        >
          <input aria-label="Pergunta para o assistente de IA"
            ref={inputRef}
            type="text"
            value={inputQuery}
            onChange={e => setInputQuery(e.target.value)}
            placeholder="Pergunte sobre consumo, metas, relatórios, faturas ou ações estruturantes..."
            className="flex-1 font-chat text-[13.5px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500 shadow-2xs"
          />

          <button
            type="submit"
            disabled={!inputQuery.trim() || isLoading}
            className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold text-xs flex items-center gap-1.5 shadow-xs transition-colors shrink-0"
          >
            <Send className="w-4 h-4" />
            <span className="hidden sm:inline">Enviar</span>
          </button>
        </form>
      </div>

      {/* Modal de Configuração de IA Local para as Dependências da SJRR */}
      {showConfigModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="w-full max-w-lg rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                  <Server className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    Configurar IA Local (SJRR)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Execução on-premise nas dependências e rede interna da Justiça Federal
                  </p>
                </div>
              </div>

              <button
                onClick={() => setShowConfigModal(false)}
                className="w-8 h-8 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-sm font-bold"
              >
                ✕
              </button>
            </div>

            <div className="space-y-4 text-xs">
              {/* Endpoint URL */}
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Endpoint da IA Local (Compatível com OpenAI / Ollama / vLLM):
                </label>
                <input aria-label="Endpoint da IA Local (Compatível com OpenAI / Ollama / vLLM)"
                  type="text"
                  value={localConfig.endpoint}
                  onChange={e => setLocalConfig(prev => ({ ...prev, endpoint: e.target.value }))}
                  placeholder="http://localhost:11434/v1 ou http://10.x.x.x:11434/v1"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-mono text-xs focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                />
                <span className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 block">
                  Exemplos: <code>http://localhost:11434/v1</code> (Ollama padrão), <code>http://192.168.1.50:11434/v1</code> ou endereço do servidor de IA da SJRR.
                </span>
              </div>

              {/* Model Name */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Nome do Modelo:
                  </label>
                  <input aria-label="Nome do Modelo"
                    type="text"
                    value={localConfig.model}
                    onChange={e => setLocalConfig(prev => ({ ...prev, model: e.target.value }))}
                    placeholder="llama3.3, mistral, deepseek-r1..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-mono text-xs focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Temperatura (0.0 a 1.0):
                  </label>
                  <input aria-label="Temperatura (0.0 a 1.0)"
                    type="number"
                    step="0.05"
                    min="0"
                    max="1"
                    value={localConfig.temperature ?? 0.2}
                    onChange={e => setLocalConfig(prev => ({ ...prev, temperature: parseFloat(e.target.value) || 0.2 }))}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-mono text-xs focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* Bearer Token / API Key if required */}
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Chave / Token de Acesso (Opcional):
                </label>
                <input aria-label="Chave / Token de Acesso (Opcional)"
                  type="password"
                  value={localConfig.apiKey || ''}
                  onChange={e => setLocalConfig(prev => ({ ...prev, apiKey: e.target.value }))}
                  placeholder="Deixe em branco se o Ollama não requerer autenticação"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-mono text-xs focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                />
              </div>

              {/* Informative Security & Offline Note */}
              <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/80 p-3.5 flex items-start gap-2.5">
                <Info className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="text-[11px] text-amber-900 dark:text-amber-200 leading-relaxed">
                  <strong>Privacidade Absoluta e Soberania de Dados:</strong> No modo de IA Local, nenhuma pergunta ou dado de auditoria sai das instalações da Seção Judiciária de Roraima. As inferências ocorrem 100% no hardware interno do TRF1/SJRR com injeção do RAG institucional.
                </div>
              </div>

              {/* Connection Test Results */}
              {connectionTestResult && (
                <div
                  className={`rounded-2xl p-3.5 border flex items-start gap-2.5 ${
                    connectionTestResult.success
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-200'
                      : 'bg-red-50 border-red-200 text-red-900 dark:bg-red-950/40 dark:border-red-800 dark:text-red-200'
                  }`}
                >
                  {connectionTestResult.success ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  )}
                  <div className="text-[11px] leading-relaxed">
                    <span className="font-semibold block">{connectionTestResult.message}</span>
                    {connectionTestResult.latencyMs && (
                      <span className="text-[10px] opacity-80 block mt-0.5">
                        Latência aferida: <strong>{connectionTestResult.latencyMs}ms</strong>
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Actions */}
            <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={handleTestLocalConnection}
                disabled={testingConnection}
                className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold text-xs flex items-center gap-2 transition-colors disabled:opacity-50"
              >
                {testingConnection ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-600" />
                    <span>Testando...</span>
                  </>
                ) : (
                  <>
                    <Wifi className="w-3.5 h-3.5 text-amber-600" />
                    <span>Testar Conexão</span>
                  </>
                )}
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setProviderMode('local');
                    setShowConfigModal(false);
                  }}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-xs transition-colors"
                >
                  Salvar e Usar IA Local
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

