import { randomBytes } from 'crypto';
import express, { Request, Response } from 'express';
import { storage } from './storage';
import {
  generateGeminiExecutiveAnalysis,
  generateGeminiAnnualReport,
  executeRAGChatQuery,
  testLocalAIConnection
} from './geminiService';
import { calculateIndicatorPerformance, detectMeasurementInconsistencies } from '../services/calculationEngine';
import { buildFiveYearHistoricalSeries, getFiveYearSummaryStats } from '../services/historicalAnalytics';
import {
  ENERGY_COST_ACRONYM,
  ENERGY_KWH_ACRONYM,
  energyMeasurementsFor,
  extractEnergyInvoice,
  pdfToText,
  reviewReasons,
  sha256
} from './energyInvoice';
import { IndicatorMeasurement, AuditLog, PLSDocument, InconsistencyAlert } from '../types';
import {
  LEGACY_DEFAULT_ORG_ID,
  isConsolidatedOrg,
  orgDenominators,
  orgIdOf,
  scopeMeasurements,
  scopeTargets
} from '../services/orgScope';
import { canManageOrg, canWriteOrg, currentUser, requireLogin, requireRole } from './auth';
import { defaultAIProvider, publicAIConfig } from './localLLM';
import { calculateCNJIDS } from '../services/idsCalculator';
import { indicatorConsolidates, CONSOLIDATED_ORG_ID } from '../services/orgScope';
import { EntryMode, yearEntryMode } from '../services/periodicity';
import { legacyTargetType, resolveTarget } from '../services/targets';
import { isAutoIndicator } from '../services/autoCalc';
import { agentEnabled, knownToolNames, runChatAgent } from './agent/chatAgent';
import { checkAnswer, AnswerCheckResult } from './agent/answerChecks';
import { chatLogEnabled, chatWeeklyStats, hashUser, listChatInteractions, recordChatInteraction, setChatFeedback } from './obs/chatLog';
import { chatChecks, chatCheckReasons, chatDuration, chatFeedback, chatRequests, chatToolRounds } from './obs/metrics';
import { logger } from './obs/logger';
import { readinessReport } from './obs/health';
import { travelBIHistory } from './agent/travelBI';
import type { ChatInteraction, ChatMessage } from '../types';
import { ChatStage, clearChatStage, getChatStage, setChatStage, validRequestId } from './agent/chatProgress';
import { ingestEnergyInvoice } from './invoiceIngest';
import { computeGHGInventory, hasGHGData, sumGHGInventories } from '../services/ghgInventory';
import { runTravelBISync, travelBIStatus } from './agent/travelBI';

const log = logger('api');
const chatLog = logger('chat');

export function createApiRouter() {
  const router = express.Router();
  const db = storage.getDatabase();

  /** Dados do órgão selecionado: medições próprias (ou consolidadas) e metas. */
  const scopeFor = (orgId: string) => {
    const measurements = scopeMeasurements(orgId, db.measurements, db.indicators, db.organizations);
    return {
      measurements,
      targets: scopeTargets(orgId, db.targets).map(t =>
        resolveTarget(t, db.indicators.find(i => i.id === t.indicatorId), measurements)
      ),
      ...orgDenominators(orgId, db.organizations)
    };
  };

  const consolidatedWriteError = (orgId: string) =>
    isConsolidatedOrg(orgId, db.organizations)
      ? 'O consolidado regional é calculado a partir dos órgãos e não aceita lançamentos diretos. Selecione um órgão.'
      : null;

  // ---- Validação de entrada: nada inválido entra na memória (senão a gravação no banco falharia
  // e travaria as gravações seguintes de todos os órgãos).
  const isValidYear = (y: unknown) => Number.isInteger(Number(y)) && Number(y) >= 2000 && Number(y) <= 2100;
  const isValidMonth = (m: unknown) => Number.isInteger(Number(m)) && Number(m) >= 1 && Number(m) <= 12;
  /** Número finito de verdade (rejeita '', null, booleanos, NaN e Infinity). */
  const isFiniteNumber = (v: unknown) =>
    (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '')) && Number.isFinite(Number(v));
  /** Texto opcional, limitado. */
  const optText = (v: unknown, max: number) =>
    v === undefined || v === null || v === '' ? undefined : String(v).slice(0, max);
  /** Id gerado no servidor (nunca vindo do navegador), com sufixo aleatório para não colidir. */
  const newId = (prefix: string) => `${prefix}-${Date.now()}-${randomBytes(3).toString('hex')}`;
  const orgExists = (orgId: unknown) => typeof orgId === 'string' && db.organizations.some(o => o.id === orgId);
  const indicatorExists = (id: unknown) => typeof id === 'string' && db.indicators.some(i => i.id === id);

  // Helper for audit logging
  const logAudit = (
    userId: string,
    userName: string,
    action: AuditLog['action'],
    entityType: AuditLog['entityType'],
    entityId: string,
    previousValue?: string,
    newValue?: string,
    reason?: string,
    source: string = 'API'
  ) => {
    const sessionUser = currentUser();
    const entry: AuditLog = {
      id: `audit-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
      organizationId: sessionUser?.organizationId || LEGACY_DEFAULT_ORG_ID,
      userId: sessionUser?.username || userId,
      userName: sessionUser?.displayName || userName,
      action,
      timestamp: new Date().toISOString(),
      entityType,
      entityId,
      previousValue,
      newValue,
      reason,
      source
    };
    db.auditLogs.unshift(entry);
    storage.scheduleSave();
    return entry;
  };

  // GET /api/health
  router.get('/health', (req: Request, res: Response) => {
    res.json({
      status: 'ok',
      service: 'iPLS API',
      version: '2.0.0 (Full-Stack com Persistência & Gemini API)',
      persistedRecords: db.measurements.length,
      lastSavedAt: db.lastSavedAt,
      hasGeminiKey: !!process.env.GEMINI_API_KEY,
      timestamp: new Date().toISOString()
    });
  });

  // GET /api/bootstrap - Complete payload for initial load
  router.get('/bootstrap', (req: Request, res: Response) => {
    const year = Number(req.query.year) || 2026;
    const orgId = (req.query.orgId as string) || LEGACY_DEFAULT_ORG_ID;
    const scoped = scopeFor(orgId);
    // Visitantes (sem login) não recebem auditoria nem documentos (logins, nomes e texto das faturas)
    const viewer = currentUser();

    // Recalculate indicator metrics (somente dados do órgão selecionado)
    const indicatorPerformances = db.indicators.map(ind => {
      const target = scoped.targets.find(t => t.indicatorId === ind.id && t.year === year);
      return {
        indicator: ind,
        target,
        result: calculateIndicatorPerformance(ind, scoped.measurements, target, year, scoped.areaM2, scoped.ftt)
      };
    });

    // Detect inconsistencies
    const dynamicAlerts = detectMeasurementInconsistencies(db.indicators, scoped.measurements, year);
    const allAlerts = db.alerts.filter(a => !a.organizationId || a.organizationId === orgId);
    dynamicAlerts.forEach(da => {
      if (!allAlerts.some(a => a.id === da.id || (a.indicatorId === da.indicatorId && a.month === da.month && a.type === da.type))) {
        allAlerts.push(da);
      }
    });

    res.json({
      organizations: db.organizations,
      users: db.users,
      plsCycles: db.plsCycles,
      themes: db.themes,
      indicators: db.indicators,
      targets: scoped.targets,
      measurements: scoped.measurements,
      selectedOrgId: orgId,
      idsComplements: (db.idsComplements || []).filter(c => c.organizationId === orgId),
      // Documentos do órgão (no consolidado, de todos)
      documents: !viewer
        ? []
        : isConsolidatedOrg(orgId, db.organizations) ? db.documents : db.documents.filter(d => d.organizationId === orgId),
      actionPlans: db.actionPlans,
      emissionSources: db.emissionSources,
      ghgCalculations: db.ghgCalculations,
      plsJudMappings: db.plsJudMappings,
      seiConnectors: db.seiConnectors,
      auditLogs: viewer ? db.auditLogs : [],
      alerts: allAlerts,
      indicatorPerformances,
      hasGeminiApiKey: !!process.env.GEMINI_API_KEY,
      lastSavedAt: db.lastSavedAt
    });
  });

  // GET /api/indicators
  /**
   * GET /api/consolidated/breakdown?year=AAAA
   * Contribuição de cada órgão (2º grau e seções) para o consolidado da 1ª Região:
   * - totais do exercício por indicador somável (consumos, gastos, quantidades);
   * - IDS de cada órgão e do consolidado (o IDS é um índice: não se soma).
   */
  /**
   * GET /api/ghg/inventory?orgId=
   * Inventário de GEE de cada exercício, calculado no servidor órgão a órgão (cada órgão com o
   * seu fator de energia: SIN ou sistema isolado). O consolidado é a soma dos órgãos.
   */
  router.get('/ghg/inventory', (req: Request, res: Response) => {
    const orgId = typeof req.query.orgId === 'string' ? req.query.orgId : CONSOLIDATED_ORG_ID;
    if (!db.organizations.some(o => o.id === orgId)) return res.status(404).json({ error: 'Órgão não encontrado.' });
    const parts = isConsolidatedOrg(orgId, db.organizations)
      ? db.organizations.filter(o => !o.isConsolidated).map(o => o.id)
      : [orgId];
    const scoped = parts.map(id => ({ id, ms: scopeMeasurements(id, db.measurements, db.indicators, db.organizations) }));
    const years = [...new Set(scoped.flatMap(p => p.ms.map(m => m.year)))].filter(y => y >= 2021).sort((a, b) => a - b);
    const series = years
      .map(year => {
        const inv = scoped.map(p => computeGHGInventory(p.ms, db.indicators, year, p.id));
        return inv.length === 1 ? inv[0] : sumGHGInventories(inv, year);
      })
      .filter(hasGHGData);

    // Viagens a serviço (gráficos): soma das estatísticas dos órgãos por ano
    const partSet = new Set(parts);
    const travel: Record<number, unknown> = {};
    for (const st of (db.travelStats || []).filter(t => partSet.has(t.organizationId))) {
      const y = (travel[st.year] ||= {
        trips: 0, km: 0, tCO2e: 0, byDestination: {}, byRoute: {}, byCategory: {},
        byMonth: Array.from({ length: 12 }, () => ({ trips: 0, t: 0 })), byOrg: [], panelRefreshedAt: st.panelRefreshedAt
      }) as any;
      y.trips += st.trips; y.km += st.km; y.tCO2e += st.tCO2e;
      for (const [k, v] of Object.entries(st.byDestination)) y.byDestination[k] = (y.byDestination[k] || 0) + v;
      for (const [k, v] of Object.entries(st.byRoute)) {
        const r = (y.byRoute[k] ||= { trips: 0, t: 0 }); r.trips += v.trips; r.t += v.t;
      }
      for (const [k, v] of Object.entries(st.byCategory)) {
        const c = (y.byCategory[k] ||= { trips: 0, km: 0, t: 0 }); c.trips += v.trips; c.km += v.km; c.t += v.t;
      }
      st.byMonth.forEach((m, i) => { y.byMonth[i].trips += m.trips; y.byMonth[i].t += m.t; });
      const org = db.organizations.find(o => o.id === st.organizationId);
      y.byOrg.push({ orgId: st.organizationId, acronym: org?.acronym || st.organizationId, trips: st.trips, t: st.tCO2e });
    }
    res.json({ orgId, series, travel });
  });

  /** Coleta das viagens do painel de BI: situação (pública) e execução manual (administrador). */
  router.get('/travel-bi/status', (_req: Request, res: Response) => res.json(travelBIStatus()));
  router.post('/travel-bi/sync', requireRole('ADMIN'), async (_req: Request, res: Response) => {
    const run = await runTravelBISync('MANUAL');
    res.status(run.ok ? 200 : 502).json(run);
  });

  router.get('/consolidated/breakdown', (req: Request, res: Response) => {
    const year = Number(req.query.year) || new Date().getFullYear();
    const parts = db.organizations.filter(o => !o.isConsolidated);
    const summable = db.indicators.filter(indicatorConsolidates);
    const summableIds = new Set(summable.map(i => i.id));

    // Totais por indicador e órgão no exercício
    const totals: Record<string, Record<string, { total: number; months: number }>> = {};
    const orgMeasurements = parts.flatMap(o =>
      scopeMeasurements(o.id, db.measurements, db.indicators, db.organizations).filter(m => m.year === year)
    );
    for (const m of orgMeasurements) {
      if (m.year !== year || !summableIds.has(m.indicatorId)) continue;
      const org = m.organizationId || LEGACY_DEFAULT_ORG_ID;
      if (org === CONSOLIDATED_ORG_ID) continue;
      const byOrg = (totals[m.indicatorId] ||= {});
      const cell = (byOrg[org] ||= { total: 0, months: 0 });
      cell.total += m.value;
      cell.months += 1;
    }

    const idsFor = (orgId: string) => {
      const org = db.organizations.find(o => o.id === orgId)!;
      const scoped = scopeFor(orgId);
      const r = calculateCNJIDS(scoped.measurements, year, {
        context: {
          indicators: db.indicators,
          complements: (db.idsComplements || []).filter(c => c.organizationId === orgId),
          organization: org
        }
      });
      return { score: r.hasScore ? r.idsScore : null, available: r.coverage.available, total: r.coverage.total };
    };

    res.json({
      year,
      organizations: parts
        .filter(o => o.active !== false || Object.values(totals).some(t => t[o.id]))
        .map(o => ({ id: o.id, acronym: o.acronym, name: o.name, type: o.type })),
      indicators: summable
        .filter(i => totals[i.id])
        .map(i => ({ id: i.id, code: i.code, acronym: i.acronym, name: i.name, unit: i.unit, periodicity: i.periodicity, themeId: i.themeId, annex: i.annex })),
      totals,
      ids: {
        consolidated: idsFor(CONSOLIDATED_ORG_ID),
        byOrganization: Object.fromEntries(parts.filter(o => o.active !== false).map(o => [o.id, idsFor(o.id)]))
      }
    });
  });

  router.get('/indicators', (req: Request, res: Response) => {
    res.json(db.indicators);
  });

  // PUT /api/indicators/:id - Update indicator/variable definition, periodicity, and metadata
  router.put('/indicators/:id', requireRole('ADMIN'), (req: Request, res: Response) => {
    const { id } = req.params;
    const {
      name,
      acronym,
      description,
      periodicity,
      unit,
      normativeReference,
      responsibleUnit,
      formulaDescription,
      allowMonthlyEntry,
      reason,
      userId = 'usr-1',
      userName = 'Dr. Roberto Magalhães'
    } = req.body;

    const indIndex = db.indicators.findIndex(i => i.id === id);
    if (indIndex === -1) {
      return res.status(404).json({ error: 'Indicador/Variável não encontrada.' });
    }

    const old = db.indicators[indIndex];
    const newPeriodicity = periodicity === 'ANUAL' || periodicity === 'MENSAL' ? periodicity : old.periodicity;
    // Lançamento mês a mês opcional: só para indicador anual lançado pelo órgão (não Tema 1 nem cálculo automático)
    const canBeFlexible = newPeriodicity === 'ANUAL' && old.themeId !== 'theme-1' && !isAutoIndicator(old);
    const newFlexible = canBeFlexible && (typeof allowMonthlyEntry === 'boolean' ? allowMonthlyEntry : !!old.allowMonthlyEntry);
    if (old.allowMonthlyEntry && !newFlexible && db.measurements.some(m => m.indicatorId === old.id && m.isMonthlyEntry)) {
      return res.status(409).json({
        error: 'Há órgãos com lançamentos mês a mês neste indicador. Para desativar o preenchimento mensal, esses lançamentos precisam ser substituídos pelo total anual antes.'
      });
    }
    const updated = {
      ...old,
      name: name !== undefined ? String(name).trim() : old.name,
      acronym: acronym !== undefined ? (String(acronym).trim() || undefined) : old.acronym,
      description: description !== undefined ? String(description).trim() : old.description,
      periodicity: newPeriodicity,
      allowMonthlyEntry: newFlexible || undefined,
      unit: unit !== undefined ? String(unit).trim() : old.unit,
      normativeReference: normativeReference !== undefined ? (String(normativeReference).trim() || undefined) : old.normativeReference,
      responsibleUnit: responsibleUnit !== undefined ? (String(responsibleUnit).trim() || undefined) : old.responsibleUnit,
      formulaDescription: formulaDescription !== undefined ? (String(formulaDescription).trim() || undefined) : old.formulaDescription
    };

    db.indicators[indIndex] = updated;

    const changes: string[] = [];
    if (old.periodicity !== updated.periodicity) {
      changes.push(`Periodicidade: ${old.periodicity} → ${updated.periodicity}`);
    }
    if (old.description !== updated.description) {
      changes.push(`Texto de definição atualizado`);
    }
    if (old.name !== updated.name) {
      changes.push(`Nome: ${old.name} → ${updated.name}`);
    }
    if (old.acronym !== updated.acronym) {
      changes.push(`Sigla: ${old.acronym || '—'} → ${updated.acronym || '—'}`);
    }
    if (old.unit !== updated.unit) {
      changes.push(`Unidade: ${old.unit} → ${updated.unit}`);
    }
    if (!!old.allowMonthlyEntry !== !!updated.allowMonthlyEntry) {
      changes.push(`Preenchimento mês a mês: ${updated.allowMonthlyEntry ? 'permitido' : 'desativado'}`);
    }

    const auditDesc = changes.length > 0 ? changes.join('; ') : 'Parâmetros metodológicos do indicador atualizados';

    const auditEntry = logAudit(
      userId,
      userName,
      'ALTERACAO',
      'INDICATOR',
      updated.id,
      `${old.name} [${old.periodicity}]`,
      `${updated.name} [${updated.periodicity}]`,
      reason || auditDesc,
      'Gestão Metodológica de Indicadores'
    );

    storage.scheduleSave();
    res.json({ success: true, indicator: updated, auditLog: auditEntry });
  });

  // GET /api/analytics/indicators
  router.get('/analytics/indicators', (req: Request, res: Response) => {
    const year = Number(req.query.year) || 2026;
    const scoped = scopeFor((req.query.orgId as string) || LEGACY_DEFAULT_ORG_ID);
    const results = db.indicators.map(ind => {
      const target = scoped.targets.find(t => t.indicatorId === ind.id && t.year === year);
      return calculateIndicatorPerformance(ind, scoped.measurements, target, year, scoped.areaM2, scoped.ftt);
    });
    res.json(results);
  });

  // POST /api/measurements - Add or update measurement with validation, audit & disk persistence
  router.post('/measurements', requireRole('ADMIN', 'MASTER', 'PREENCHEDOR'), async (req: Request, res: Response) => {
    const {
      indicatorId,
      year,
      month,
      value,
      unit,
      sourceType,
      sourceReference,
      processNumber,
      notes,
      reason,
      organizationId = LEGACY_DEFAULT_ORG_ID,
      userId = 'usr-1',
      userName = 'Dr. Roberto Magalhães'
    } = req.body;

    if (!indicatorId || !year || !month || value === undefined) {
      return res.status(400).json({ error: 'Campos obrigatórios ausentes (indicatorId, year, month, value).' });
    }
    if (!isValidYear(year)) {
      return res.status(400).json({ error: 'Ano inválido (2000 a 2100).' });
    }
    if (!isFiniteNumber(value)) {
      return res.status(400).json({ error: 'Valor numérico inválido.' });
    }
    if (typeof organizationId !== 'string') {
      return res.status(400).json({ error: 'Órgão inválido.' });
    }

    const writeError = consolidatedWriteError(organizationId);
    if (writeError) {
      return res.status(400).json({ error: writeError });
    }
    if (!canWriteOrg(currentUser(), organizationId)) {
      return res.status(403).json({ error: 'Você só pode lançar dados do seu próprio órgão.' });
    }
    if (!db.organizations.some(o => o.id === organizationId)) {
      return res.status(404).json({ error: 'Órgão não encontrado.' });
    }

    const ind = db.indicators.find(i => i.id === indicatorId);
    if (!ind) {
      return res.status(404).json({ error: 'Indicador não encontrado.' });
    }
    if (isAutoIndicator(ind)) {
      return res.status(400).json({ error: `${ind.acronym || ind.code} é de cálculo automático (${ind.formula}) e não aceita lançamento: informe as variáveis da fórmula.` });
    }

    // Periodicidade: anual = total no mês 12; anual com lançamento mensal = um modo por exercício
    let effMonth = Number(month);
    let isMonthlyEntry: boolean | undefined;
    if (ind.periodicity === 'ANUAL') {
      const requested: EntryMode = ind.allowMonthlyEntry && req.body.entryMode === 'MENSAL' ? 'MENSAL' : 'ANUAL';
      const current = yearEntryMode(db.measurements, indicatorId, organizationId, Number(year));
      if (current && current !== requested) {
        return res.status(409).json({
          error: current === 'ANUAL'
            ? `Já existe um total anual de ${year} para este indicador. Para lançar mês a mês, o total anual precisa ser removido antes.`
            : `Este indicador já está sendo lançado mês a mês em ${year}. Continue informando os meses (o total do ano é a soma).`
        });
      }
      if (requested === 'ANUAL') {
        effMonth = 12;
      } else {
        if (!(effMonth >= 1 && effMonth <= 12)) {
          return res.status(400).json({ error: 'Informe o mês (1 a 12).' });
        }
        isMonthlyEntry = true;
      }
    } else if (!(effMonth >= 1 && effMonth <= 12)) {
      return res.status(400).json({ error: 'Informe o mês (1 a 12).' });
    }

    const existingIndex = db.measurements.findIndex(
      m =>
        m.indicatorId === indicatorId &&
        m.year === Number(year) &&
        m.month === effMonth &&
        orgIdOf(m) === organizationId
    );

    let measurement: IndicatorMeasurement;

    if (existingIndex >= 0) {
      const oldVal = db.measurements[existingIndex];
      measurement = {
        ...oldVal,
        value: Number(value),
        unit: optText(unit, 40) || ind.unit,
        sourceType: (optText(sourceType, 40) as IndicatorMeasurement['sourceType']) || 'manual',
        sourceReference: optText(sourceReference, 500) || oldVal.sourceReference,
        processNumber: optText(processNumber, 60) || oldVal.processNumber,
        notes: optText(notes, 2000) || oldVal.notes,
        validationStatus: 'VALIDADO',
        validatedBy: userId,
        validatedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      db.measurements[existingIndex] = measurement;

      logAudit(
        userId,
        userName,
        'ALTERACAO',
        'MEASUREMENT',
        measurement.id,
        `${oldVal.value} ${oldVal.unit}`,
        `${measurement.value} ${measurement.unit}`,
        reason || 'Alteração manual informada pelo usuário gestor.',
        'Módulo de Entrada Manual'
      );
    } else {
      measurement = {
        id: newId(`m-${indicatorId}-${Number(year)}-${effMonth}`),
        indicatorId,
        organizationId,
        year: Number(year),
        month: effMonth,
        ...(isMonthlyEntry ? { isMonthlyEntry: true } : {}),
        value: Number(value),
        unit: optText(unit, 40) || ind.unit,
        sourceType: (optText(sourceType, 40) as IndicatorMeasurement['sourceType']) || 'manual',
        sourceReference: optText(sourceReference, 500),
        processNumber: optText(processNumber, 60),
        validationStatus: 'VALIDADO',
        validatedBy: userId,
        validatedAt: new Date().toISOString(),
        confidenceScore: 100,
        notes: optText(notes, 2000),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      db.measurements.push(measurement);

      logAudit(
        userId,
        userName,
        'CRIACAO',
        'MEASUREMENT',
        measurement.id,
        undefined,
        `${measurement.value} ${measurement.unit}`,
        reason || 'Lançamento manual inicial de competência.',
        'Módulo de Entrada Manual'
      );
    }

    try {
      await storage.saveNow();
    } catch (err) {
      log.error('Falha ao gravar no banco', { err });
      return res.status(500).json({ error: 'Falha ao gravar no banco de dados. O lançamento não foi confirmado.' });
    }
    res.json({ success: true, measurement, persisted: true });
  });

  // POST /api/measurements/batch - Ingest batch of measurements from spreadsheet (2021-2025)
  router.post('/measurements/batch', requireRole('ADMIN', 'MASTER', 'PREENCHEDOR'), async (req: Request, res: Response) => {
    const {
      measurements: items,
      sourceDescription = 'Importação de Planilha PLS SJRR',
      userId = 'usr-1',
      userName = 'Dr. Roberto Magalhães'
    } = req.body;

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Nenhuma medição fornecida no lote.' });
    }
    if (items.length > 20000) {
      return res.status(400).json({ error: 'Lote grande demais (máximo de 20.000 medições).' });
    }

    let insertedCount = 0;
    let updatedCount = 0;
    let rejectedCount = 0;
    const now = new Date().toISOString();

    items.forEach(item => {
      if (!item || typeof item !== 'object') {
        rejectedCount++;
        return;
      }
      const itemOrgId: string = item.organizationId || LEGACY_DEFAULT_ORG_ID;
      const year = item.year !== undefined ? Number(item.year) : 2026;
      const month = item.month !== undefined ? Number(item.month) : 1;
      // Tudo validado antes de tocar na memória; o id é sempre gerado aqui
      if (
        !indicatorExists(item.indicatorId) ||
        isAutoIndicator(db.indicators.find(i => i.id === item.indicatorId)) ||
        !orgExists(itemOrgId) ||
        consolidatedWriteError(itemOrgId) ||
        !canWriteOrg(currentUser(), itemOrgId) ||
        !isValidYear(year) ||
        !isValidMonth(month) ||
        !isFiniteNumber(item.value)
      ) {
        rejectedCount++;
        return;
      }
      const val = Number(item.value);
      const sourceType = (optText(item.sourceType, 40) as IndicatorMeasurement['sourceType']) || 'spreadsheet';

      const existingIndex = db.measurements.findIndex(
        m => m.indicatorId === item.indicatorId && m.year === year && m.month === month && orgIdOf(m) === itemOrgId
      );

      if (existingIndex >= 0) {
        db.measurements[existingIndex] = {
          ...db.measurements[existingIndex],
          value: val,
          unit: optText(item.unit, 40) || db.measurements[existingIndex].unit,
          sourceType,
          sourceReference: optText(item.sourceReference, 500) || String(sourceDescription).slice(0, 500),
          processNumber: optText(item.processNumber, 60) || db.measurements[existingIndex].processNumber || undefined,
          validationStatus: 'VALIDADO',
          validatedBy: userId,
          validatedAt: now,
          updatedAt: now
        };
        updatedCount++;
      } else {
        const newRecord: IndicatorMeasurement = {
          id: newId(`m-batch-${year}-${month}-${item.indicatorId}`),
          indicatorId: item.indicatorId,
          organizationId: itemOrgId,
          year,
          month,
          value: val,
          unit: optText(item.unit, 40) || 'unidades',
          sourceType,
          sourceReference: optText(item.sourceReference, 500) || String(sourceDescription).slice(0, 500),
          processNumber: optText(item.processNumber, 60),
          validationStatus: 'VALIDADO',
          validatedBy: userId,
          validatedAt: now,
          confidenceScore: 99,
          notes: optText(item.notes, 2000) || `Importado via planilha (${year})`,
          createdAt: now,
          updatedAt: now
        };
        db.measurements.push(newRecord);
        insertedCount++;
      }
    });

    logAudit(
      userId,
      userName,
      'IMPORTACAO',
      'MEASUREMENT',
      `batch-${Date.now()}`,
      undefined,
      `${insertedCount} novos registros, ${updatedCount} atualizados. Total: ${items.length}.`,
      sourceDescription,
      'Módulo de Importação de Planilhas'
    );

    try {
      await storage.saveNow();
    } catch (err) {
      log.error('Falha ao gravar no banco', { err });
      return res.status(500).json({ error: 'Falha ao gravar no banco de dados. O lançamento não foi confirmado.' });
    }
    res.json({
      success: true,
      totalProcessed: items.length,
      insertedCount,
      updatedCount,
      rejectedCount,
      totalInDatabase: db.measurements.length,
      persisted: true
    });
  });

  // ---------------------------------------------------------------- faturas de energia (PDF)
  // POST /api/documents/upload — lê a fatura (texto do PDF + IA local + conferência) e, se tudo
  // conferir, lança CEE (kWh) e GEE (R$) do mês; senão o documento fica pendente de validação.
  router.post('/documents/upload', requireRole('ADMIN', 'MASTER', 'PREENCHEDOR'), async (req: Request, res: Response) => {
    const { organizationId, fileName, contentBase64, processNumber } = req.body || {};
    const user = currentUser();
    if (typeof organizationId !== 'string' || !db.organizations.some(o => o.id === organizationId)) {
      return res.status(400).json({ error: 'Órgão inválido.' });
    }
    const consolidatedError = consolidatedWriteError(organizationId);
    if (consolidatedError) return res.status(400).json({ error: consolidatedError });
    if (!canWriteOrg(user, organizationId)) return res.status(403).json({ error: 'Sem permissão para lançar dados neste órgão.' });
    if (typeof contentBase64 !== 'string' || !contentBase64) return res.status(400).json({ error: 'Envie o PDF da fatura.' });

    const result = await ingestEnergyInvoice({
      organizationId,
      fileName: String(fileName || 'fatura.pdf'),
      data: Buffer.from(contentBase64, 'base64'),
      processNumber: typeof processNumber === 'string' ? processNumber : undefined,
      actor: { username: user?.username || '', displayName: user?.displayName || '' },
      source: 'UPLOAD'
    });
    if (result.kind === 'invalid') return res.status(400).json({ error: result.error });
    if (result.kind === 'duplicate') {
      return res.status(409).json({ error: `Este PDF já foi enviado (${result.existing.fileName}).`, document: result.existing });
    }
    res.json({ success: true, document: result.document, measurements: result.measurements });
  });

  // POST /api/documents/:id/validate — confirma (e corrige, se preciso) a leitura e lança CEE/GEE.
  router.post('/documents/:id/validate', requireRole('ADMIN', 'MASTER', 'PREENCHEDOR'), async (req: Request, res: Response) => {
    const doc = db.documents.find(d => d.id === req.params.id);
    if (!doc) return res.status(404).json({ error: 'Documento não encontrado.' });
    const user = currentUser();
    if (!canWriteOrg(user, doc.organizationId)) return res.status(403).json({ error: 'Sem permissão para este órgão.' });

    const { kwh, amount, competence, mode } = req.body || {};
    const k = kwh !== undefined ? Number(kwh) : Number(doc.consumption);
    const a = amount !== undefined ? Number(amount) : Number(doc.amount);
    const comp = typeof competence === 'string' && /^\d{4}-\d{2}$/.test(competence) ? competence : doc.competence;
    if (!comp) return res.status(400).json({ error: 'Informe o mês de referência (AAAA-MM).' });
    const [cy, cm] = comp.split('-').map(Number);
    if (!isValidYear(cy) || !isValidMonth(cm)) return res.status(400).json({ error: 'Mês de referência inválido (AAAA-MM).' });
    if (!(Number.isFinite(k) && k > 0) || !(Number.isFinite(a) && a > 0)) {
      return res.status(400).json({ error: 'Informe consumo (kWh) e valor (R$) maiores que zero.' });
    }
    const [y, m] = comp.split('-').map(Number);
    const cee = db.indicators.find(i => i.acronym === ENERGY_KWH_ACRONYM);
    const gee = db.indicators.find(i => i.acronym === ENERGY_COST_ACRONYM);
    // Já há valor manual/importado no mês: o usuário escolhe manter (mode=keep) ou atualizar (mode=overwrite)
    const existing = db.measurements.filter(
      x => x.organizationId === doc.organizationId && x.year === y && x.month === m &&
        (x.indicatorId === cee?.id || x.indicatorId === gee?.id) && x.sourceType !== 'document_extraction'
    );
    if (existing.length && mode !== 'keep' && mode !== 'overwrite') {
      return res.status(409).json({
        error: `Já existe valor lançado de energia para ${String(m).padStart(2, '0')}/${y}. Escolha manter o valor atual ou atualizar com a fatura.`,
        conflict: {
          competence: comp,
          kwh: existing.find(x => x.indicatorId === cee?.id)?.value ?? null,
          amount: existing.find(x => x.indicatorId === gee?.id)?.value ?? null
        }
      });
    }
    const keptIds = new Set(mode === 'keep' ? existing.map(x => x.indicatorId) : []);

    const before = `${doc.consumption ?? '-'} kWh / R$ ${doc.amount ?? '-'} (${doc.competence ?? '-'})`;
    Object.assign(doc, {
      consumption: k,
      amount: a,
      unit: 'kWh',
      competence: comp,
      indicatorId: cee?.id,
      status: 'PROCESSADO' as const,
      validatedAt: new Date().toISOString(),
      validatedBy: user?.username,
      reviewReasons: [],
      measurementDecision: existing.length ? (mode === 'keep' ? 'MANTIDO' : 'ATUALIZADO') : undefined
    });
    const computed = energyMeasurementsFor(
      {
        organizationId: doc.organizationId,
        indicators: db.indicators,
        measurements: db.measurements.filter(x => x.organizationId === doc.organizationId),
        documents: db.documents
      },
      comp,
      user?.username || ''
    );
    // "Manter": só preenche o indicador que ainda não tem valor no mês
    const measurements = computed.filter(meas => !keptIds.has(meas.indicatorId));
    for (const meas of measurements) {
      const i = db.measurements.findIndex(x => x.id === meas.id);
      const old = i >= 0 ? db.measurements[i] : undefined;
      if (i >= 0) db.measurements[i] = meas; else db.measurements.push(meas);
      if (old && old.sourceType !== 'document_extraction') {
        const ind = db.indicators.find(x => x.id === meas.indicatorId);
        logAudit(
          user?.username || '',
          user?.displayName || '',
          'ALTERACAO',
          'MEASUREMENT',
          meas.id,
          `${ind?.acronym ?? meas.indicatorId} ${String(m).padStart(2, '0')}/${y}: ${old.value} ${old.unit} (${old.sourceType})`,
          `${meas.value} ${meas.unit} (fatura)`,
          `Valor substituído pela leitura da fatura ${doc.fileName}, por escolha do usuário.`,
          'Leitura de faturas de energia'
        );
      }
    }
    logAudit(
      user?.username || '',
      user?.displayName || '',
      'VALIDACAO',
      'DOCUMENT',
      doc.id,
      before,
      `${k} kWh / R$ ${a} (${comp})`,
      existing.length
        ? `Leitura da fatura confirmada pelo usuário; ${mode === 'keep' ? 'valor já lançado mantido' : 'valor já lançado substituído pela fatura'}.`
        : 'Leitura da fatura confirmada pelo usuário.',
      'Leitura de faturas de energia'
    );
    await storage.saveNow();
    res.json({ success: true, document: doc, measurements });
  });

  // DELETE /api/documents/:id — exclui fatura que ainda não foi lançada (pendente de conferência ou com erro).
  // Documento já lançado (PROCESSADO) não sai por aqui: os valores estão nos indicadores.
  router.delete('/documents/:id', requireRole('ADMIN', 'MASTER', 'PREENCHEDOR'), async (req: Request, res: Response) => {
    const idx = db.documents.findIndex(d => d.id === req.params.id);
    if (idx < 0) return res.status(404).json({ error: 'Documento não encontrado.' });
    const doc = db.documents[idx];
    const user = currentUser();
    if (!canWriteOrg(user, doc.organizationId)) return res.status(403).json({ error: 'Sem permissão para este órgão.' });
    if (doc.status === 'PROCESSADO') {
      return res.status(409).json({ error: 'Esta fatura já foi lançada nos indicadores e não pode ser excluída.' });
    }
    db.documents.splice(idx, 1);
    logAudit(
      user?.username || '',
      user?.displayName || '',
      'EXCLUSAO',
      'DOCUMENT',
      doc.id,
      `${doc.fileName} (${doc.status}${doc.competence ? `, ${doc.competence}` : ''}${doc.consumption ? `, ${doc.consumption} kWh` : ''}${doc.amount ? `, R$ ${doc.amount}` : ''})`,
      undefined,
      typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim().slice(0, 300)
        : 'Fatura pendente de conferência excluída pelo usuário.',
      'Leitura de faturas de energia'
    );
    await storage.saveNow();
    res.json({ success: true, id: doc.id });
  });

  // POST /api/chat and /api/ai/chat - Query AI assistant with Gemini API, RAG, and On-Premise Local AI
  const handleChatRequest = async (req: Request, res: Response) => {
    const {
      query,
      year = 2026,
      orgId = 'org-sjrr',
      conversationHistory = []
    } = req.body;
    // Provedor e endereço da IA são do servidor; só o administrador pode testar outro endpoint/modelo
    const isAdmin = currentUser()?.role === 'ADMIN';
    const requested = req.body.provider;
    const provider = requested === 'heuristic' || (isAdmin && (requested === 'local' || requested === 'gemini'))
      ? requested
      : defaultAIProvider();
    const localConfig = isAdmin && req.body.localConfig?.endpoint ? req.body.localConfig : undefined;

    if (!query || typeof query !== 'string') {
      return res.status(400).json({ error: 'Mensagem vazia.' });
    }

    const org = db.organizations.find(o => o.id === orgId) || db.organizations[0];

    // Etapa em andamento, consultada pelo indicador de espera do chat
    const requestId = validRequestId(req.body.requestId) ? req.body.requestId : null;
    const stageUser = currentUser()?.username || '';
    const onStage = requestId && stageUser ? (s: ChatStage) => setChatStage(requestId, stageUser, s) : undefined;
    res.on('finish', () => requestId && clearChatStage(requestId));
    onStage?.('pensando');

    // Streaming (stream: true): resposta em NDJSON, uma linha JSON por evento:
    //   {"type":"draft","text":"..."}  texto acumulado enquanto o modelo escreve
    //   {"type":"reset"}               o rascunho era uma rodada de ferramentas: descartar
    //   {"type":"done","message":{…}}  resposta final (com fontes)
    //   {"type":"error","error":"..."}
    const streaming = req.body.stream === true;
    if (streaming) {
      res.status(200);
      res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders();
    }
    const emit = (evt: unknown) => {
      if (!res.writableEnded) res.write(`${JSON.stringify(evt)}\n`);
    };
    const finish = (message: unknown) => (streaming ? (emit({ type: 'done', message }), res.end()) : res.json(message));
    const fail = (status: number, error: string) =>
      streaming ? (emit({ type: 'error', error }), res.end()) : res.status(status).json({ error });

    const startedAt = Date.now();
    const cleanQuery = query.trim().slice(0, 4000);
    const history: { role: 'user' | 'assistant'; content: string }[] = Array.isArray(conversationHistory) ? conversationHistory : [];
    const selectedYear = Number(year) || new Date().getFullYear();
    const username = currentUser()?.username || '';

    /**
     * Verifica a resposta, registra a interação (com o resultado e os tempos) e acrescenta à mensagem
     * o id do registro (para a avaliação 👍/👎) e o aviso de qualidade.
     */
    const finalize = (
      message: ChatMessage,
      info: {
        path: ChatInteraction['path'];
        trace?: { tool: string; args: unknown; ok: boolean; ms: number }[];
        toolResults?: string[];
        llmMs?: number;
        llmCalls?: number;
        toolRounds?: number;
        finishReason?: string;
        model?: string;
        agentError?: string;
      }
    ): ChatMessage => {
      const totalMs = Date.now() - startedAt;
      const trace = info.trace || [];
      let check: AnswerCheckResult;
      try {
        check = checkAnswer({
          answer: message.text || '',
          query: cleanQuery,
          history: history.filter(h => h?.role === 'user').map(h => String(h.content || '').slice(0, 2000)),
          toolResults: info.toolResults || [],
          toolArgs: trace.map(t => t.args),
          toolNames: trace.map(t => t.tool),
          knownToolNames: knownToolNames(),
          orgAcronym: org.acronym,
          year: selectedYear,
          orgAcronyms: db.organizations.map(o => o.acronym).filter(Boolean),
          alwaysAllowedOrgs: db.organizations.filter(o => o.isConsolidated || o.id === CONSOLIDATED_ORG_ID).map(o => o.acronym),
          finishReason: info.finishReason,
          // No chat com contexto fixo os números vêm do contexto enviado, não de ferramentas
          checkNumbers: info.path === 'agent'
        });
      } catch (err) {
        chatLog.error('Falha nas verificações automáticas', { err });
        check = { status: 'aprovada', reasons: [], numbers: { checked: 0, unverified: [] }, numbersApplicable: false };
      }

      chatDuration.observe({ path: info.path }, totalMs / 1000);
      chatRequests.inc({ path: info.path, result: 'ok' });
      chatChecks.inc({ status: check.status });
      check.reasons.forEach(r => chatCheckReasons.inc({ reason: r.code }));
      if (info.path === 'agent') chatToolRounds.observe(info.toolRounds || 0);

      const rec = username
        ? recordChatInteraction({
            requestId: requestId || undefined,
            userHash: hashUser(username),
            organizationId: org.id,
            organizationAcronym: org.acronym,
            year: selectedYear,
            question: cleanQuery,
            answer: message.text || '',
            path: info.path,
            provider: String(message.providerUsed || provider),
            model: info.model || message.modelUsed,
            tools: trace.map(t => ({ tool: t.tool, ok: t.ok, ms: t.ms })),
            timings: { totalMs, llmMs: info.llmMs, llmCalls: info.llmCalls, toolRounds: info.toolRounds },
            ...(info.agentError ? { agentError: info.agentError.slice(0, 300) } : {}),
            check: {
              status: check.status,
              reasons: check.reasons,
              numbersChecked: check.numbers.checked,
              unverifiedNumbers: check.numbers.unverified
            }
          })
        : null;

      chatLog.info('Resposta do chat', {
        path: info.path,
        org: org.acronym,
        year: selectedYear,
        ms: totalMs,
        llmMs: info.llmMs,
        llmCalls: info.llmCalls,
        toolRounds: info.toolRounds,
        tools: trace.map(t => `${t.tool}${t.ok ? '' : '(erro)'}`),
        check: check.status,
        reasons: check.reasons.map(r => r.code),
        interactionId: rec?.id
      });

      return {
        ...message,
        ...(rec ? { interactionId: rec.id } : {}),
        quality: { status: check.status, reasons: check.reasons.map(r => r.detail) }
      };
    };

    // Agente com ferramentas (modelo local consulta a base sob demanda); se falhar, usa o chat com contexto fixo
    let agentError: string | undefined;
    if (provider === 'local' && !localConfig && agentEnabled()) {
      try {
        const { trace, diagnostics, ...message } = await runChatAgent({
          query: cleanQuery,
          conversationHistory: history,
          organizationAcronym: org.acronym,
          organizationName: org.name,
          isConsolidated: isConsolidatedOrg(org.id, db.organizations),
          year: selectedYear,
          onStage,
          ...(streaming
            ? { onDraft: (text: string) => emit({ type: 'draft', text }), onDraftReset: () => emit({ type: 'reset' }) }
            : {})
        });
        return finish(
          finalize(message, {
            path: 'agent',
            trace,
            toolResults: diagnostics.toolResults,
            llmMs: diagnostics.llmMs,
            llmCalls: diagnostics.llmCalls,
            toolRounds: diagnostics.toolRounds,
            finishReason: diagnostics.finishReason,
            model: diagnostics.model
          })
        );
      } catch (err: any) {
        agentError = String(err?.message || err);
        chatLog.warn('Agente falhou; usando o chat com contexto fixo', { err });
        if (streaming) emit({ type: 'reset' });
      }
    }

    const scoped = scopeFor(org.id);
    try {
      const responseMessage = await executeRAGChatQuery({
        query: query.trim(),
        conversationHistory,
        provider,
        localConfig,
        context: {
          organizationName: org.name,
          organizationId: org.id,
          year: Number(year),
          indicators: db.indicators,
          measurements: scoped.measurements,
          targets: scoped.targets,
          actionPlans: db.actionPlans.filter(a => (a.organizationId || LEGACY_DEFAULT_ORG_ID) === org.id),
          documents: isConsolidatedOrg(org.id, db.organizations) ? db.documents : db.documents.filter(d => d.organizationId === org.id),
          alerts: db.alerts.filter(a => !a.organizationId || a.organizationId === org.id)
        }
      });

      return finish(finalize(responseMessage, { path: agentError ? 'fallback' : 'context', agentError }));
    } catch (err: any) {
      chatRequests.inc({ path: agentError ? 'fallback' : 'context', result: 'erro' });
      chatLog.error('Erro ao processar chat', { err, ms: Date.now() - startedAt });
      return fail(500, 'Não foi possível processar a pergunta. Tente novamente.');
    }
  };

  // Avaliação 👍/👎 da resposta, por quem perguntou
  router.post('/chat/feedback', requireLogin, (req: Request, res: Response) => {
    const { interactionId, rating, reason } = req.body || {};
    if (typeof interactionId !== 'string' || !/^chat-[\w-]{4,60}$/.test(interactionId)) {
      return res.status(400).json({ error: 'Resposta não identificada.' });
    }
    if (rating !== 'up' && rating !== 'down') return res.status(400).json({ error: 'Avaliação inválida.' });
    if (!chatLogEnabled()) return res.status(404).json({ error: 'O registro do chat está desligado.' });
    const r = setChatFeedback(interactionId, currentUser()?.username || '', rating, optText(reason, 500)?.trim());
    if (r === 'nao_encontrada') return res.status(404).json({ error: 'Resposta não encontrada (pode ter saído da retenção).' });
    if (r === 'proibido') return res.status(403).json({ error: 'Só quem fez a pergunta pode avaliar a resposta.' });
    chatFeedback.inc({ rating });
    chatLog.info('Avaliação do usuário', { interactionId, rating, withReason: !!reason });
    res.json({ ok: true });
  });

  // ---- Saúde do sistema (somente administrador)
  router.get('/admin/system-health', requireRole('ADMIN'), async (_req: Request, res: Response) => {
    const ready = await readinessReport();
    res.set('Cache-Control', 'no-store');
    res.json({
      ready,
      sei: {
        runs: db.seiSyncRuns.slice(0, 10).map(r => ({
          id: r.id, trigger: r.trigger, startedAt: r.startedAt, finishedAt: r.finishedAt, status: r.status,
          processes: r.processes, newDocuments: r.newDocuments, launched: r.launched, pending: r.pending, errors: r.errors,
          organizationId: r.organizationId
        }))
      },
      travelBI: { runs: travelBIHistory() },
      chat: {
        logEnabled: chatLogEnabled(),
        retentionDays: Math.max(1, Number(process.env.CHAT_LOG_DAYS) || 90),
        weeks: chatWeeklyStats(12)
      }
    });
  });

  router.get('/admin/chat-interactions', requireRole('ADMIN'), (req: Request, res: Response) => {
    const f = req.query.filter;
    const filter = f === 'down' || f === 'todas' ? f : 'alerta';
    res.set('Cache-Control', 'no-store');
    res.json({ items: listChatInteractions({ filter, limit: Number(req.query.limit) || 100 }) });
  });

  // Configuração pública da IA (sem segredos)
  router.get('/ai/config', (_req: Request, res: Response) => {
    res.json(publicAIConfig());
  });

  router.post('/chat', requireLogin, handleChatRequest);
  // Etapa real da pergunta em andamento (só para quem perguntou)
  router.get('/ai/chat/progress', requireLogin, (req: Request, res: Response) => {
    const id = req.query.id;
    const user = currentUser()?.username || '';
    if (!validRequestId(id) || !user) return res.status(400).json({ error: 'Pedido inválido.' });
    res.set('Cache-Control', 'no-store');
    res.json(getChatStage(id, user) || { stage: null, seen: [] });
  });
  router.post('/ai/chat', requireLogin, handleChatRequest);

  // POST /api/ai/test-local - Test connectivity to on-premise Local AI endpoint (Ollama/vLLM)
  router.post('/ai/test-local', requireRole('ADMIN'), async (req: Request, res: Response) => {
    const { endpoint, model, apiKey, temperature } = req.body;
    try {
      const result = await testLocalAIConnection({
        endpoint: endpoint || 'http://localhost:11434/v1',
        model: model || 'llama3.3',
        apiKey,
        temperature
      });
      res.json(result);
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: `Falha no teste de conexão: ${err?.message || 'Erro inesperado'}`
      });
    }
  });

  // GET /api/annual-report/history - 5-year historical series for charts & compliance
  router.get('/annual-report/history', (req: Request, res: Response) => {
    const year = Number(req.query.year) || 2026;
    const orgId = (req.query.orgId as string) || LEGACY_DEFAULT_ORG_ID;
    const scoped = scopeFor(orgId);
    const fiveYearSeries = buildFiveYearHistoricalSeries(db.indicators, scoped.measurements, scoped.targets, year);
    const summaryStats = getFiveYearSummaryStats(fiveYearSeries);
    const rollingYears = Array.from({ length: 5 }, (_, i) => year - 4 + i);

    res.json({
      year,
      historicalYears: rollingYears,
      fiveYearSeries,
      summaryStats
    });
  });

  // POST /api/annual-report/generate - Generate annual follow-up report via LLM (Gemini 3.8 Flash)
  router.post('/annual-report/generate', requireLogin, async (req: Request, res: Response) => {
    const { year = 2026, orgId = 'org-sjrr', customFocus } = req.body;
    const org = db.organizations.find(o => o.id === orgId) || db.organizations[0];
    const scoped = scopeFor(org.id);

    const fiveYearSeries = buildFiveYearHistoricalSeries(db.indicators, scoped.measurements, scoped.targets, Number(year));

    try {
      const generated = await generateGeminiAnnualReport({
        organizationName: org.name,
        year: Number(year),
        customFocus,
        indicators: db.indicators,
        measurements: scoped.measurements,
        targets: scoped.targets,
        actionPlans: db.actionPlans.filter(a => (a.organizationId || LEGACY_DEFAULT_ORG_ID) === org.id),
        alerts: db.alerts.filter(a => !a.organizationId || a.organizationId === org.id),
        fiveYearSeries,
        provider: defaultAIProvider()
      });

      logAudit(
        'usr-1',
        'Dr. Roberto Magalhães',
        'CRIACAO',
        'DOCUMENT',
        `rel-anual-${year}`,
        undefined,
        `Relatório Anual ${year} Gerado`,
        `Geração assistida por Inteligência Artificial (Modelo: ${generated.aiModel})`,
        'Módulo de Relatórios'
      );

      res.json({
        ...generated,
        fiveYearComparisons: fiveYearSeries
      });
    } catch (err: any) {
      log.error('Erro ao gerar relatório anual com LLM', { err });
      res.status(500).json({
        error: 'Falha na geração do relatório anual.',
        details: err?.message || 'Erro interno no servidor'
      });
    }
  });

  // POST /api/action-plans - Update or create action
  router.post('/action-plans', requireRole('ADMIN', 'MASTER'), (req: Request, res: Response) => {
    const { action } = req.body;
    if (!action || !action.title) {
      return res.status(400).json({ error: 'Dados da ação incompletos.' });
    }

    const existingIdx = db.actionPlans.findIndex(a => a.id === action.id);
    const actionOrgId: string =
      (existingIdx >= 0 ? db.actionPlans[existingIdx].organizationId : action.organizationId) || LEGACY_DEFAULT_ORG_ID;
    if (consolidatedWriteError(actionOrgId)) {
      return res.status(400).json({ error: consolidatedWriteError(actionOrgId) });
    }
    if (!canManageOrg(currentUser(), actionOrgId)) {
      return res.status(403).json({ error: 'Somente o master do órgão (ou o administrador) altera o plano de ação.' });
    }
    if (existingIdx >= 0) {
      db.actionPlans[existingIdx] = { ...db.actionPlans[existingIdx], ...action, organizationId: actionOrgId };
      logAudit(
        'usr-1',
        'Dr. Roberto Magalhães',
        'ALTERACAO',
        'ACTION_PLAN',
        action.id,
        undefined,
        `Status: ${action.status}, Progresso: ${action.percentageComplete}%`,
        'Atualização do Plano de Ação Anual',
        'Módulo do Plano de Ação'
      );
    } else {
      const newAction = {
        ...action,
        id: `act-${Date.now()}`,
        organizationId: actionOrgId
      };
      db.actionPlans.push(newAction);
      logAudit(
        'usr-1',
        'Dr. Roberto Magalhães',
        'CRIACAO',
        'ACTION_PLAN',
        newAction.id,
        undefined,
        newAction.title,
        'Inclusão de nova ação estruturante no Plano de Ação',
        'Módulo do Plano de Ação'
      );
    }

    storage.scheduleSave();
    res.json({ success: true, actionPlans: db.actionPlans });
  });

  // POST /api/targets - Create or update PLS indicator target
  router.post('/targets', requireRole('ADMIN', 'MASTER'), (req: Request, res: Response) => {
    const {
      target,
      reason,
      userId = 'usr-1',
      userName = 'Dr. Roberto Magalhães'
    } = req.body;

    if (!target || !target.indicatorId || (target.targetMode !== 'PERCENTUAL' && target.targetValue === undefined)) {
      return res.status(400).json({ error: 'Dados da meta incompletos (indicador e valor da meta, ou percentual e ano-base).' });
    }

    const year = Number(target.year) || 2026;
    const targetOrgId: string = target.organizationId || LEGACY_DEFAULT_ORG_ID;
    if (!isValidYear(year)) {
      return res.status(400).json({ error: 'Ano da meta inválido (2000 a 2100).' });
    }
    if (!orgExists(targetOrgId)) {
      return res.status(404).json({ error: 'Órgão não encontrado.' });
    }
    const writeError = consolidatedWriteError(targetOrgId);
    if (writeError) {
      return res.status(400).json({ error: writeError });
    }
    if (!canManageOrg(currentUser(), targetOrgId)) {
      return res.status(403).json({ error: 'Somente o master do órgão (ou o administrador) altera metas.' });
    }

    // Meta numérica ou percentual sobre a linha de base (teto ou piso)
    const targetInd = db.indicators.find(i => i.id === target.indicatorId);
    if (!targetInd) return res.status(404).json({ error: 'Indicador não encontrado.' });
    if (targetInd.themeId === 'theme-1') {
      return res.status(400).json({ error: 'Variáveis gerais são base de cálculo e não recebem meta.' });
    }
    const mode: 'NUMERICA' | 'PERCENTUAL' = target.targetMode === 'PERCENTUAL' ? 'PERCENTUAL' : 'NUMERICA';
    const limit: 'TETO' | 'PISO' = target.limitKind === 'PISO' ? 'PISO' : 'TETO';
    target.targetMode = mode;
    target.limitKind = limit;
    if (mode === 'PERCENTUAL') {
      const pct = Number(target.percentChange);
      const baseYear = Number(target.baselineYear);
      if (!Number.isFinite(pct) || pct <= -100 || pct > 1000) {
        return res.status(400).json({ error: 'Informe um percentual válido (maior que −100%).' });
      }
      if (!Number.isInteger(baseYear) || baseYear >= year) {
        return res.status(400).json({ error: 'O ano-base deve ser anterior ao exercício da meta.' });
      }
      const resolved = resolveTarget(
        { ...target, percentChange: pct, baselineYear: baseYear, year, organizationId: targetOrgId } as any,
        targetInd,
        scopeMeasurements(targetOrgId, db.measurements, db.indicators, db.organizations)
      );
      if (resolved.baselineMissing) {
        return res.status(400).json({ error: `Não há dado de ${targetInd.acronym || targetInd.name} em ${baseYear} para este órgão: escolha outro ano-base ou use meta numérica.` });
      }
      target.percentChange = pct;
      target.baselineYear = baseYear;
      target.baselineValue = resolved.baselineValue;
      target.targetValue = resolved.targetValue;
      target.reductionPercentage = pct;
    } else {
      if (!Number.isFinite(Number(target.targetValue))) {
        return res.status(400).json({ error: 'Informe o valor numérico da meta.' });
      }
      delete target.percentChange;
    }
    target.targetType = legacyTargetType(mode, limit, target.percentChange);
    delete target.baselineMissing;

    const existingIdx = db.targets.findIndex(
      t =>
        t.indicatorId === target.indicatorId &&
        t.year === year &&
        (t.organizationId || LEGACY_DEFAULT_ORG_ID) === targetOrgId
    );

    let updatedTarget: any;

    if (existingIdx >= 0) {
      const oldTarget = db.targets[existingIdx];
      updatedTarget = {
        ...oldTarget,
        ...target,
        id: oldTarget.id,
        organizationId: targetOrgId,
        year,
        targetValue: Number(target.targetValue),
        baselineValue: target.baselineValue !== undefined ? Number(target.baselineValue) : oldTarget.baselineValue
      };
      if (mode === 'NUMERICA') {
        delete updatedTarget.percentChange;
        delete updatedTarget.reductionPercentage;
      }
      db.targets[existingIdx] = updatedTarget;

      const ind = db.indicators.find(i => i.id === target.indicatorId);
      logAudit(
        userId,
        userName,
        'ALTERACAO',
        'TARGET',
        updatedTarget.id,
        `Meta: ${oldTarget.targetValue} ${oldTarget.targetUnit || ind?.unit}, Baseline: ${oldTarget.baselineValue}`,
        `Meta: ${updatedTarget.targetValue} ${updatedTarget.targetUnit || ind?.unit}, Baseline: ${updatedTarget.baselineValue}`,
        reason || 'Alteração manual de meta informada pelo gestor no sistema.',
        'Módulo de Gestão de Metas'
      );
    } else {
      const ind = db.indicators.find(i => i.id === target.indicatorId);
      updatedTarget = {
        ...target,
        id: newId(`target-${targetOrgId}-${target.indicatorId}-${year}`),
        organizationId: targetOrgId,
        year,
        targetValue: Number(target.targetValue),
        targetUnit: target.targetUnit || ind?.unit || 'unidades',
        baselineValue: Number(target.baselineValue) || 0
      };
      db.targets.push(updatedTarget);

      logAudit(
        userId,
        userName,
        'CRIACAO',
        'TARGET',
        updatedTarget.id,
        undefined,
        `Meta: ${updatedTarget.targetValue} ${updatedTarget.targetUnit}`,
        reason || 'Definição inicial de meta para o indicador no ciclo.',
        'Módulo de Gestão de Metas'
      );
    }

    // Metas pertencem ao órgão: não são mais copiadas para o indicador (catálogo global).
    storage.scheduleSave();
    res.json({ success: true, target: updatedTarget, targets: scopeTargets(targetOrgId, db.targets), persisted: true });
  });

  // DELETE /api/targets/:id - Remove PLS indicator target
  router.delete('/targets/:id', requireRole('ADMIN', 'MASTER'), (req: Request, res: Response) => {
    const { id } = req.params;
    const {
      indicatorId = req.query.indicatorId as string,
      year = req.query.year ? Number(req.query.year) : 2026,
      reason = req.query.reason as string,
      organizationId = (req.query.orgId as string) || LEGACY_DEFAULT_ORG_ID,
      userId = 'usr-1',
      userName = 'Dr. Roberto Magalhães'
    } = req.body || {};

    if (!canManageOrg(currentUser(), organizationId)) {
      return res.status(403).json({ error: 'Somente o master do órgão (ou o administrador) altera metas.' });
    }
    const targetIndex = db.targets.findIndex(t => {
      if ((t.organizationId || LEGACY_DEFAULT_ORG_ID) !== organizationId) return false;
      if (id && id !== 'undefined' && id !== ':id' && id !== 'by-indicator' && t.id === id) return true;
      if (indicatorId && year && t.indicatorId === indicatorId && t.year === Number(year)) return true;
      return false;
    });

    let removedTarget: any = null;
    if (targetIndex >= 0) {
      removedTarget = db.targets.splice(targetIndex, 1)[0];
    }

    const effIndicatorId = removedTarget?.indicatorId || indicatorId;
    const ind = db.indicators.find(i => i.id === effIndicatorId);

    if (!removedTarget && !ind) {
      return res.status(404).json({ error: 'Meta ou indicador não encontrado para exclusão.' });
    }

    logAudit(
      userId,
      userName,
      'EXCLUSAO',
      'TARGET',
      removedTarget?.id || `target-${effIndicatorId}-${year}`,
      `Meta do exercício ${year}: ${removedTarget?.targetValue ?? ind?.targetValue2026 ?? ''} ${removedTarget?.targetUnit || ind?.unit || ''}`,
      undefined,
      reason || 'Exclusão de meta do indicador homologada pelo gestor.',
      'Módulo de Gestão de Metas'
    );

    storage.scheduleSave();
    res.json({ success: true, removedTarget, targets: scopeTargets(organizationId, db.targets), persisted: true });
  });

  return router;
}
