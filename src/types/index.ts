export type OrganizationType = 'SECAO_JUDICIARIA' | 'TRIBUNAL' | 'CONSELHO';

export interface Organization {
  id: string;
  name: string;
  acronym: string;
  type: OrganizationType;
  parentOrganizationId?: string;
  active: boolean;
  uf: string;
  totalFloorAreaM2: number;
  totalMagistratesStaff: number;
  /** Órgão virtual cujos valores são a soma dos demais (ex.: 1ª Região consolidada). Não recebe lançamentos. */
  isConsolidated?: boolean;
  /** Ordem de exibição nos seletores. */
  displayOrder?: number;
  /** Área territorial de jurisdição (km²), usada no IDS (gastos de transporte por km²). */
  jurisdictionAreaKm2?: number;
}

/**
 * Variável complementar anual do IDS vinda da fonte anual do CNJ, que não é um
 * indicador lançado mensalmente no iPLS (ex.: FTT, área total, TMR consolidado).
 */
/**
 * Permissão concedida dentro do iPLS (o AD só autentica).
 * - ADMIN: administrador regional (área de PLS/sustentabilidade do TRF1).
 * - MASTER: responsável pela sustentabilidade do órgão; lança dados, metas e plano de ação
 *   do próprio órgão e concede/revoga preenchedores dele.
 * - PREENCHEDOR: lança e corrige medições e documentos do próprio órgão.
 */
export type PermissionRole = 'ADMIN' | 'MASTER' | 'PREENCHEDOR';

export interface UserPermission {
  /** Login normalizado: usuario@dominio (ex.: joao.silva@ba.trf1.gov.br). */
  username: string;
  role: PermissionRole;
  /** Órgão (obrigatório para MASTER e PREENCHEDOR). */
  organizationId: string | null;
  displayName?: string;
  /** Data limite (AAAA-MM-DD), opcional. */
  expiresAt?: string;
  grantedBy: string;
  grantedAt: string;
  lastLoginAt?: string;
}

export interface IDSComplement {
  organizationId: string;
  year: number;
  field: 'ftt' | 'mtotal' | 'areakm' | 'redgee3' | 'tmr' | 'gcgraf' | 'pservcf' | 'pdesembpf';
  value: number;
  source: string;
}

export type UserRole = 
  | 'ADMIN' 
  | 'GESTOR_PLS' 
  | 'RESPONSAVEL_INDICADOR' 
  | 'CONSULTOR' 
  | 'AUDITOR';

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  organizationId: string;
  avatarUrl?: string;
}

export interface PLSCycle {
  id: string;
  organizationId: string;
  title: string;
  cycle: string;
  startDate: string;
  endDate: string;
  status: 'VIGENTE' | 'ENCERRADO' | 'EM_REVISAO';
  normativeBase: string[];
}

export interface PLSTheme {
  id: string;
  code: string;
  name: string;
  icon: string;
  description: string;
  cnjCategory: string;
  displayOrder: number;
}

export type TargetType = 
  | 'REDUCAO_PERCENTUAL' 
  | 'AUMENTO_PERCENTUAL' 
  | 'LIMITE_MAXIMO' 
  | 'LIMITE_MINIMO' 
  | 'ABSOLUTA' 
  | 'FAIXA_ACEITAVEL';

export type TargetDirection = 'MENOR_MELHOR' | 'MAIOR_MELHOR';

export type IndicatorPeriodicity = 'MENSAL' | 'ANUAL';

export type IndicatorDataType = 
  | 'QUANTIDADE' 
  | 'VALOR_MONETARIO' 
  | 'PERCENTUAL' 
  | 'INDICE' 
  | 'BOOLEAN' 
  | 'TEXTO';

export type IndicatorType = 'INPUT' | 'CALCULATED' | 'EXTERNAL';

export type IndicatorCategory = 'OFICIAL_CNJ' | 'INSTITUCIONAL';

export interface Indicator {
  id: string; // Identificador técnico único (ex: "indicator-6-1")
  organizationId: string;
  code: string; // Código normativo oficial do Anexo da Res. CNJ 400 (ex: "6.1")
  acronym?: string; // Sigla oficial (ex: "CEE", "CA", "MagP", "TMR")
  name: string; // Nome oficial (ex: "Consumo de energia elétrica")
  description: string;
  themeId: string;
  unit: string;
  periodicity: IndicatorPeriodicity;
  dataType: IndicatorDataType;
  indicatorType: IndicatorType;
  category: IndicatorCategory;
  formula?: string;
  formulaDescription?: string;
  dependencies?: string[]; // Códigos dos indicadores dependentes (ex: ["6.1", "1.17"])
  targetType?: TargetType;
  targetDirection?: TargetDirection;
  cnjIndicatorCode?: string; // Alias para compatibilidade com conectores
  requiresPlsJudInput: boolean;
  automaticCalculation: boolean;
  active: boolean;
  startValidity: string;
  endValidity?: string;
  normativeReference?: string;
  normativeVersion?: string;
  responsibleUnit?: string;
  defaultMonthlyTarget?: number;
  targetValue2026?: number;
  baselineYear?: number;
  baselineValue?: number;
  /** Regra do consolidado regional: SOMA dos órgãos ou NENHUMA (percentuais, razões, códigos). */
  consolidation?: 'SOMA' | 'NENHUMA';
  /** Indicador anual que também aceita lançamento mês a mês (ex.: combustíveis, km). */
  allowMonthlyEntry?: boolean;
  /** Referência oficial no Anexo da Res. CNJ nº 400/2021 (redação 2024/2025). */
  annex?: AnnexInfo;
}

/** Informação do Anexo da Res. CNJ 400/2021 associada a um indicador do iPLS. */
export interface AnnexInfo {
  /** ITEM = indicador do Anexo; VARIAVEL = variável usada na fórmula de um item; FORA = não consta do Anexo. */
  kind: 'ITEM' | 'VARIAVEL' | 'FORA';
  item?: string;
  acronym?: string;
  title?: string;
  definition?: string;
  unit?: string;
  periodicity?: string;
  plsJud?: string;
  formula?: string | null;
  variables?: { acronym: string; text: string }[] | null;
  amendments?: string[] | null;
  parent?: { item: string; acronym: string; title: string; formula?: string | null; unit?: string; periodicity?: string };
}

export type TargetCriticality = 'CRITICA' | 'NAO_CRITICA';
export type TargetCapability = 'CONSERVADORA' | 'MODERADA' | 'DESAFIADORA';

export interface IndicatorTarget {
  id: string;
  organizationId: string;
  indicatorId: string;
  year: number;
  targetValue: number;
  targetUnit: string;
  targetType: TargetType;
  baselineValue: number;
  baselineYear: number;
  reductionPercentage?: number;
  /** NUMERICA: valor informado; PERCENTUAL: base do ano-base × (1 + percentChange/100). */
  targetMode?: 'NUMERICA' | 'PERCENTUAL';
  /** Variação sobre a linha de base, em % (negativo = redução). */
  percentChange?: number;
  /** TETO: resultado deve ficar até a meta; PISO: resultado deve alcançar a meta. */
  limitKind?: 'TETO' | 'PISO';
  /** Meta percentual sem dado no ano-base (não avaliável). */
  baselineMissing?: boolean;
  notes?: string;
  plsMetaNumber?: number;
  criticality?: TargetCriticality;
  capability?: TargetCapability;
  longTermTarget?: string;
  responsibleGroup?: string;
  responsibleUnit?: string;
  referenceYear?: number;
  referenceValue?: number;
  formula?: string;
  normativeUpdateNotes?: string;
}

export type SourceType = 
  | 'manual' 
  | 'spreadsheet' 
  | 'API' 
  | 'SEI' 
  | 'document_extraction' 
  | 'imported' 
  | 'calculated';

export type ValidationStatus = 'VALIDADO' | 'PENDENTE' | 'REJEITADO';

export interface IndicatorMeasurement {
  id: string;
  indicatorId: string;
  organizationId: string;
  year: number;
  month: number; // 1-12
  value: number;
  unit: string;
  sourceType: SourceType;
  sourceDocumentId?: string;
  sourceReference?: string;
  processNumber?: string;
  extractionMethod?: string;
  validationStatus: ValidationStatus;
  validatedBy?: string;
  validatedAt?: string;
  confidenceScore?: number; // 0-100
  notes?: string;
  /** Lançamento mensal de indicador anual (o total do ano é a soma dos meses). */
  isMonthlyEntry?: boolean;
  /** Só no consolidado regional: órgãos cujos lançamentos compõem o valor (cobertura do mês). */
  reportingOrgIds?: string[];
  createdAt: string;
  updatedAt: string;
}

export type DocumentType = 
  | 'FATURA' 
  | 'NOTA_FISCAL' 
  | 'ATESTO' 
  | 'CONTRATO' 
  | 'RELATORIO' 
  | 'NORMATIVO' 
  | 'PROCESSO_SEI';

export interface PLSDocument {
  id: string;
  organizationId: string;
  title: string;
  fileName: string;
  fileType: DocumentType;
  competence?: string; // YYYY-MM
  indicatorId?: string;
  processNumber?: string;
  supplier?: string;
  amount?: number;
  consumption?: number;
  unit?: string;
  status: 'PROCESSADO' | 'PENDENTE_VALIDACAO' | 'ERRO';
  extractionConfidence: number; // 0-100
  relatedDocumentIds?: string[];
  fileSize: string;
  uploadedAt: string;
  validatedAt?: string;
  validatedBy?: string;
  rawTextSnippet?: string;
  ocrConfidence?: number;
  /** Leitura real de fatura (energia): unidade consumidora, nº da fatura, origem e checagens. */
  consumerUnit?: string;
  invoiceNumber?: string;
  dueDate?: string;
  extractionMethod?: string;
  /** Motivos que impediram o lançamento automático (vazio = lançado). */
  reviewReasons?: string[];
  extractionNotes?: string[];
  contentHash?: string;
  sourceSystem?: 'UPLOAD' | 'SEI';
  seiDocumentId?: string;
  uploadedBy?: string;
  /** Mês já tinha valor lançado: o usuário manteve o valor ou o substituiu pela fatura. */
  measurementDecision?: 'MANTIDO' | 'ATUALIZADO';
  /** Faixas de consumo somadas (ex.: Ponta + Fora de ponta). */
  consumptionBreakdown?: { label: string; posto: string; kwh: number }[];
  /** Histórico de medição impresso na fatura, comparado com o lançado no iPLS (CEE do órgão). */
  consumptionHistory?: { competence: string; invoiceKwh: number; iplsKwh: number | null; diffPct: number | null }[];
}

export type ActionStatus = 'NAO_INICIADA' | 'EM_ANDAMENTO' | 'CONCLUIDA' | 'ATRASADA' | 'SUSPENSA';
export type PriorityLevel = 'BAIXA' | 'MEDIA' | 'ALTA' | 'CRITICA';

export interface ActionPlan {
  id: string;
  organizationId: string;
  year: number;
  title: string;
  description: string;
  responsibleUnit: string;
  responsibleUser: string;
  startDate: string;
  endDate: string;
  status: ActionStatus;
  percentageComplete: number;
  priority: PriorityLevel;
  relatedIndicatorIds: string[];
  expectedImpact: string;
  evidenceNotes?: string;
  actionType?: 'PROJETO' | 'ACAO_CONTINUA' | 'ACAO';
  grupoExecutivo?: string;
  eixoTematico?: string;
  normativeReference?: string;
  inconsistencyNote?: string;
  etapas?: string[];
  odsAssociated?: number[];
  statusHistory?: { date: string; note: string; status: ActionStatus }[];
}

export interface NormativeInconsistency {
  id: string;
  theme: string;
  indicatorCode?: string;
  originalTextPLS: string;
  normativeConflict: string;
  lawOrResolution: string;
  severity: 'ALTA' | 'MEDIA' | 'CRITICA';
  systemAdjustment: string;
  status: 'ATUALIZADO' | 'CONFORME';
}

export type IndicatorStatus = 
  | 'EM_CONFORMIDADE' 
  | 'ATENCAO' 
  | 'RISCO' 
  | 'META_ATINGIDA' 
  | 'SEM_DADOS' 
  | 'EM_VALIDACAO'
  /** Indicador sem meta cadastrada no exercício: não se avalia cumprimento. */
  | 'SEM_META'
  /** Variável geral (tema 1): base de cálculo, nunca tem meta. */
  | 'VARIAVEL_GERAL';

export interface IndicatorCalculationResult {
  indicatorId: string;
  year: number;
  monthsReported: number;
  accumulatedValue: number;
  monthlyAverage: number;
  baselineValue: number;
  targetValue: number;
  annualProjection: number;
  fulfillmentPercentage: number;
  distanceToTarget: number;
  requiredMonthlyRunRate: number;
  status: IndicatorStatus;
  statusReason: string;
  yoyVariationPercent?: number; // Accumulated vs same period last year
  yoyAbsoluteVariation?: number;
  monthlyValues: (number | null)[]; // 12 elements
}

export interface InconsistencyAlert {
  id: string;
  /** Órgão a que o alerta se refere (ausente = alerta geral). */
  organizationId?: string;
  indicatorId: string;
  indicatorName: string;
  month: number;
  year: number;
  type: 'SPIKE' | 'MISSING' | 'NEGATIVE' | 'UNIT_MISMATCH' | 'UNVALIDATED_DOC';
  severity: 'CRITICA' | 'ATENCAO' | 'INFO';
  message: string;
  detectedValue: number | string;
  referenceValue?: number | string;
  suggestedAction: string;
  createdAt: string;
  resolved: boolean;
}

export interface AuditLog {
  id: string;
  organizationId: string;
  userId: string;
  userName: string;
  action: 'CRIACAO' | 'ALTERACAO' | 'EXCLUSAO' | 'VALIDACAO' | 'IMPORTACAO' | 'EXTRAÇÃO_OCR';
  timestamp: string;
  entityType: 'MEASUREMENT' | 'INDICATOR' | 'TARGET' | 'DOCUMENT' | 'ACTION_PLAN' | 'GHG' | 'PERMISSION' | 'INTEGRACAO';
  entityId: string;
  indicatorCode?: string;
  previousValue?: string;
  newValue?: string;
  reason?: string;
  source: string;
}

export interface EmissionSource {
  id: string;
  scope: 1 | 2 | 3;
  name: string;
  category: string;
  activityUnit: string;
  emissionFactor: number; // kg CO2e per unit
  factorSource: string;
  factorYear: number;
}

export interface GHGCalculation {
  id: string;
  organizationId: string;
  year: number;
  sourceId: string;
  sourceName: string;
  scope: 1 | 2 | 3;
  activityData: number;
  activityUnit: string;
  emissionFactor: number;
  factorSource: string;
  calculatedCO2eTons: number;
  evidenceDocumentId?: string;
}

export interface PLSJudMapping {
  id: string;
  indicatorId: string;
  indicatorName: string;
  cnjCode: string;
  cnjFieldName: string;
  unit: string;
  periodicity: string;
  sendRule: string;
  status: 'NAO_ENVIADO' | 'PREPARADO' | 'AGUARDANDO_VALIDACAO' | 'ENVIADO' | 'CONFIRMADO' | 'ERRO' | 'RETIFICACAO';
  lastTransmissionDate?: string;
  receiptProtocol?: string;
}

export interface SEIConnector {
  id: string;
  processNumber: string;
  description: string;
  expectedDocumentType: DocumentType;
  periodicity: IndicatorPeriodicity;
  indicatorId: string;
  indicatorName: string;
  active: boolean;
  lastSyncDate?: string;
  lastFoundDocNumber?: string;
  status: 'ATIVO' | 'SINCRONIZADO' | 'PENDENTE';
}

/** Processo SEI acompanhado pelo agente de coleta (ex.: contrato de energia de um órgão). */
export interface SeiMonitoredProcess {
  id: string;
  organizationId: string;
  /** Número do processo como aparece no SEI (ex.: 0001234-56.2024.4.01.8013). */
  processNumber: string;
  description?: string;
  /** Categoria do processo (energia, água, telefonia, combustível…). Ver services/seiDocumentFilter. */
  kind: 'ENERGIA' | 'AGUA' | 'TELEFONIA' | 'COMBUSTIVEL' | 'OUTRO';
  /**
   * Termos procurados no tipo e no nome do documento no SEI (ex.: "Fatura", "Nota Fiscal",
   * "Faturamento", "Nota"), sem diferenciar maiúsculas nem acentos. Vazio = todos.
   */
  documentTypes: string[];
  /** Termos que excluem o documento mesmo que case com os de cima (ex.: "Nota de Empenho"). */
  excludeTerms?: string[];
  /** Unidades consumidoras esperadas (opcional, só conferência). */
  consumerUnits?: string[];
  active: boolean;
  createdAt: string;
  createdBy: string;
  lastSyncAt?: string;
  lastSyncStatus?: 'OK' | 'ERRO';
  lastSyncMessage?: string;
}

/** Documento do SEI já visto pelo agente (evita reprocessar). */
export interface SeiSyncedDocument {
  id: string;
  processId: string;
  organizationId: string;
  seiDocumentId: string;
  seiDocumentNumber?: string;
  documentType: string;
  /** Nome do documento na árvore do processo, quando o SEI informa. */
  documentName?: string;
  documentDate?: string;
  /** IDENTIFICADO: passou no filtro, mas a categoria ainda não tem leitura automática (não baixado). */
  status: 'LANCADO' | 'PENDENTE' | 'IGNORADO' | 'IDENTIFICADO' | 'ERRO';
  message?: string;
  plsDocumentId?: string;
  syncedAt: string;
}

/** Execução da coleta do SEI (agendada ou manual). */
/** Estatísticas agregadas de viagens a serviço de um órgão no ano (painel de BI; sem dados pessoais). */
export interface TravelStats {
  id: string;
  organizationId: string;
  year: number;
  trips: number;
  km: number;
  tCO2e: number;
  /** Trechos por cidade de destino. */
  byDestination: Record<string, number>;
  /** Trechos e emissões por trajeto (ex.: BSB-SSA). */
  byRoute: Record<string, { trips: number; t: number }>;
  /** Trechos, distância e emissões por faixa de distância (Curta, Média, Longa). */
  byCategory: Record<string, { trips: number; km: number; t: number }>;
  /** Trechos e emissões por mês (índice 0 = janeiro). */
  byMonth: { trips: number; t: number }[];
  panelRefreshedAt?: string;
  updatedAt: string;
}

export interface SeiSyncRun {
  id: string;
  trigger: 'AGENDADO' | 'MANUAL';
  triggeredBy?: string;
  organizationId?: string;
  clientMode: string;
  startedAt: string;
  finishedAt?: string;
  status: 'EM_ANDAMENTO' | 'OK' | 'PARCIAL' | 'ERRO';
  processes: number;
  newDocuments: number;
  launched: number;
  pending: number;
  ignored: number;
  /** Documentos identificados pelo filtro em categorias ainda sem leitura automática. */
  identified?: number;
  errors: number;
  log: string[];
}

export interface RAGDocumentChunk {
  id: string;
  documentTitle: string;
  documentType: DocumentType;
  organizationId: string;
  year: number;
  themeCode?: string;
  indicatorCode?: string;
  section: string;
  content: string;
  sourceReference: string;
  metadata: Record<string, string | number>;
}

export type AIProviderMode = 'gemini' | 'local' | 'heuristic';

export interface LocalAIConfig {
  endpoint: string;
  model: string;
  apiKey?: string;
  temperature?: number;
}

export interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  timestamp: string;
  text: string;
  sources?: {
    title: string;
    reference: string;
    type: 'DADO_ESTRUTURADO' | 'DOCUMENTO' | 'NORMATIVA' | 'PROCESSO_SEI' | 'INTERNET';
    details?: string;
  }[];
  indicatorsMentioned?: string[];
  suggestedQuestions?: string[];
  isProjection?: boolean;
  providerUsed?: AIProviderMode;
  modelUsed?: string;
  /** Registro da interação no servidor (para a avaliação 👍/👎). */
  interactionId?: string;
  /** Verificações automáticas da resposta: com alerta, a tela pede para conferir os números. */
  quality?: { status: 'aprovada' | 'alerta'; reasons: string[] };
}

/** Motivo de alerta das verificações automáticas de uma resposta do chat. */
export interface ChatCheckReason {
  code: string;
  detail: string;
}

/**
 * Interação com o chat de IA, registrada para avaliar a qualidade das respostas
 * (retenção CHAT_LOG_DAYS; consulta só pelo administrador). O usuário fica só em hash.
 */
export interface ChatInteraction {
  id: string;
  requestId?: string;
  createdAt: string;
  /** HMAC do login (não identifica a pessoa sem o segredo do servidor). */
  userHash: string;
  organizationId: string;
  organizationAcronym: string;
  year: number;
  question: string;
  answer: string;
  /** agent = agente com ferramentas; fallback = contexto fixo após falha do agente; context = contexto fixo direto. */
  path: 'agent' | 'fallback' | 'context';
  provider: string;
  model?: string;
  tools: { tool: string; ok: boolean; ms: number }[];
  timings: { totalMs: number; llmMs?: number; llmCalls?: number; toolRounds?: number };
  agentError?: string;
  check: {
    status: 'aprovada' | 'alerta';
    reasons: ChatCheckReason[];
    numbersChecked: number;
    unverifiedNumbers: string[];
  };
  feedback?: { rating: 'up' | 'down'; reason?: string; at: string };
}

export interface HistoricalYearData {
  year: number;
  total: number;
  monthlyAverage?: number;
  perCapita?: number;
  perSquareMeter?: number;
  target?: number;
  monthsReported: number;
  isProjected?: boolean;
}

export interface FiveYearIndicatorSeries {
  indicatorId: string;
  code: string;
  name: string;
  acronym?: string;
  unit: string;
  themeId: string;
  themeName: string;
  years: Record<number, HistoricalYearData>;
  fiveYearChangePct: number; // 2026 vs 2022
  yoyChangePct: number; // 2026 vs 2025
  direction: 'MELHORA' | 'PIORA' | 'ESTAVEL';
  target2026?: number;
  baseline?: { year: number; value: number };
}

export interface AnnualReportSection {
  id: number;
  title: string;
  content: string;
  category?: 'INSTITUCIONAL' | 'METODOLOGIA' | 'DESEMPENHO' | 'HISTORICO' | 'PLANO_ACAO' | 'DESCARBONIZACAO' | 'CONCLUSAO';
  isAiGenerated?: boolean;
  statusBadge?: string;
  /** Número em destaque no início da seção (ex.: árvores equivalentes do inventário de GEE). */
  highlight?: { value: string; label: string; note: string };
}

export interface AnnualReportAIData {
  sections: AnnualReportSection[];
  executiveSummary: string;
  keyAchievements: string[];
  criticalAlerts: string[];
  priorityRecommendations: string[];
  historicalHighlights: string[];
  generatedAt: string;
  aiModel: string;
  fiveYearComparisons?: FiveYearIndicatorSeries[];
}
