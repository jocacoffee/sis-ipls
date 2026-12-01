import { IndicatorInfo } from './IndicatorInfo';
import React, { useState } from 'react';
import { Search, Filter, LayoutGrid, List, Sparkles, Sliders, Edit3, Copy } from 'lucide-react';
import { Indicator, PLSTheme, IndicatorCalculationResult, IndicatorTarget } from '../types';
import { StatusPill } from './Charts';
import { isAutoIndicator } from '../services/autoCalc';
import { themeStyle } from './themeStyles';
import { MonthlyMiniBars } from './MonthlyMiniBars';
import { acceptsMonthlyEntry } from '../services/periodicity';

interface IndicatorsViewProps {
  indicators: Indicator[];
  themes: PLSTheme[];
  targets: IndicatorTarget[];
  performances: { indicator: Indicator; target?: IndicatorTarget; result: IndicatorCalculationResult }[];
  selectedYear: number;
  onSelectIndicator: (indicator: Indicator) => void;
  onOpenDataIngestion: (indicatorId: string) => void;
  onOpenChatWithQuery: (q: string) => void;
  onEditIndicator: (indicator: Indicator) => void;
  onOpenReplicateModal?: () => void;
}

export const IndicatorsView: React.FC<IndicatorsViewProps> = ({
  indicators,
  themes,
  targets,
  performances,
  selectedYear,
  onSelectIndicator,
  onOpenDataIngestion,
  onOpenChatWithQuery,
  onEditIndicator,
  onOpenReplicateModal
}) => {
  const [selectedTheme, setSelectedTheme] = useState<string>('ALL');
  const [selectedPeriodicity, setSelectedPeriodicity] = useState<string>('ALL');
  const [selectedStatus, setSelectedStatus] = useState<string>('ALL');
  // Forma de preenchimento: mensal (lançado mês a mês), anual ou cálculo automático
  const [selectedEntry, setSelectedEntry] = useState<'ALL' | 'MENSAL_MANUAL' | 'ANUAL_MANUAL' | 'AUTOMATICO'>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [viewMode, setViewMode] = useState<'themes' | 'list'>('themes');

  const filteredIndicators = indicators.filter(ind => {
    if (selectedTheme !== 'ALL' && ind.themeId !== selectedTheme) return false;
    if (selectedPeriodicity !== 'ALL' && ind.periodicity !== selectedPeriodicity) return false;
    if (selectedEntry !== 'ALL') {
      const auto = isAutoIndicator(ind);
      if (selectedEntry === 'AUTOMATICO' && !auto) return false;
      // Mensal = lançado mês a mês, inclusive os anuais que aceitam preenchimento mensal (combustíveis, km...)
      if (selectedEntry === 'MENSAL_MANUAL' && (auto || !acceptsMonthlyEntry(ind))) return false;
      if (selectedEntry === 'ANUAL_MANUAL' && (auto || ind.periodicity !== 'ANUAL')) return false;
    }

    const perf = performances.find(p => p.indicator.id === ind.id);
    if (selectedStatus !== 'ALL') {
      if (selectedStatus === 'CONFORME' && perf?.result.status !== 'EM_CONFORMIDADE' && perf?.result.status !== 'META_ATINGIDA') {
        return false;
      }
      if (selectedStatus === 'ATENCAO' && perf?.result.status !== 'ATENCAO') return false;
      if (selectedStatus === 'RISCO' && perf?.result.status !== 'RISCO') return false;
      if (selectedStatus === 'SEM_DADOS' && perf?.result.status !== 'SEM_DADOS') return false;
      if (selectedStatus === 'SEM_META' && perf?.result.status !== 'SEM_META') return false;
      if (selectedStatus === 'VARIAVEL_GERAL' && perf?.result.status !== 'VARIAVEL_GERAL') return false;
    }

    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      return (
        ind.name.toLowerCase().includes(q) ||
        ind.code.toLowerCase().includes(q) ||
        (ind.acronym && ind.acronym.toLowerCase().includes(q)) ||
        (ind.cnjIndicatorCode && ind.cnjIndicatorCode.toLowerCase().includes(q)) ||
        (ind.responsibleUnit && ind.responsibleUnit.toLowerCase().includes(q))
      );
    }
    return true;
  });

  return (
    <div className="space-y-6 pb-12">
      {/* 15. Header da Tela de Indicadores */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs transition-colors">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700">
            <span className="flex h-2 w-2 rounded-full bg-emerald-500"></span>
            <span>Resolução CNJ nº 400/2021 & PLS-Jud</span>
          </div>
          <h2 className="text-xl font-bold text-slate-900 mt-1">
            Indicadores do PLS
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Monitoramento de consumo, gastos, índices de eficiência e conformidade normativa
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          {/* Alternância Lista ↔ Temas */}
          <div className="flex items-center rounded-xl bg-slate-100 p-1 border border-slate-200/80">
            <button
              onClick={() => setViewMode('themes')}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                viewMode === 'themes'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span>Por Temas</span>
            </button>
            <button
              onClick={() => setViewMode('list')}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                viewMode === 'list'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <List className="h-3.5 w-3.5" />
              <span>Lista Geral</span>
            </button>
          </div>

          {onOpenReplicateModal && (
            <button
              onClick={onOpenReplicateModal}
              className="flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 transition-colors shadow-2xs cursor-pointer"
              title="Copiar variáveis gerais de força de trabalho e área a partir de anos anteriores"
            >
              <Copy className="h-3.5 w-3.5 text-emerald-600" />
              <span>Repetir Variáveis Gerais</span>
            </button>
          )}

          <button
            onClick={() => onOpenChatWithQuery(`Apresente um resumo geral da situação dos indicadores do PLS da SJRR em ${selectedYear}.`)}
            className="flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 transition-colors cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
            <span className="hidden sm:inline">Análise Global</span>
          </button>
        </div>
      </div>

      {/* Resumo Rápido em Cards Claros */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Total Monitorados</span>
            <span className="flex h-2 w-2 rounded-full bg-slate-400"></span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold text-slate-900">{indicators.length}</span>
            <span className="text-xs text-slate-500">indicadores</span>
          </div>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Distribuição nos {themes.length} temas CNJ</p>
        </div>

        <div className="rounded-2xl border border-emerald-200/90 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-emerald-700 font-medium">
            <span>Em Conformidade</span>
            <span className="flex h-2 w-2 rounded-full bg-emerald-500"></span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold text-emerald-700">
              {performances.filter(p => p.result.status === 'EM_CONFORMIDADE' || p.result.status === 'META_ATINGIDA').length}
            </span>
            <span className="text-xs text-emerald-600 font-medium">metas no alvo</span>
          </div>
          <p className="mt-1 text-[11px] text-slate-500">Consumo dentro do planejado</p>
        </div>

        <div className="rounded-2xl border border-amber-200/90 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-amber-700 font-medium">
            <span>Em Atenção</span>
            <span className="flex h-2 w-2 rounded-full bg-amber-500"></span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold text-amber-700">
              {performances.filter(p => p.result.status === 'ATENCAO').length}
            </span>
            <span className="text-xs text-amber-600 font-medium">alerta de ritmo</span>
          </div>
          <p className="mt-1 text-[11px] text-slate-500">Exige acompanhamento setorial</p>
        </div>

        <div className="rounded-2xl border border-rose-200/90 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-rose-700 font-medium">
            <span>Em Risco</span>
            <span className="flex h-2 w-2 rounded-full bg-rose-500"></span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold text-rose-700">
              {performances.filter(p => p.result.status === 'RISCO').length}
            </span>
            <span className="text-xs text-rose-600 font-medium">acima do limite</span>
          </div>
          <p className="mt-1 text-[11px] text-slate-500">Demanda plano de contenção</p>
        </div>
      </div>

      {/* Barra de Filtros Modernos */}
      <div className="flex flex-col lg:flex-row items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
        <div className="relative w-full lg:w-80">
          <Search className="h-3.5 w-3.5 absolute left-3 top-3 text-slate-500 dark:text-slate-400" />
          <input aria-label="Buscar indicador por código, nome ou sigla"
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Buscar por código, nome ou sigla..."
            className="w-full rounded-xl bg-slate-50 border border-slate-200 pl-9 pr-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-1 focus:ring-emerald-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
          {/* Tema */}
          <select aria-label="Filtrar por tema"
            value={selectedTheme}
            onChange={e => setSelectedTheme(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:outline-none focus:ring-1 focus:ring-emerald-500"
          >
            <option value="ALL">Todos os Temas ({themes.length})</option>
            {themes.map(t => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>

          {/* Periodicidade */}
          <select aria-label="Filtrar por periodicidade"
            value={selectedPeriodicity}
            onChange={e => setSelectedPeriodicity(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:outline-none focus:ring-1 focus:ring-emerald-500"
          >
            <option value="ALL">Periodicidade: Todas</option>
            <option value="MENSAL">Mensal</option>
            <option value="ANUAL">Anual</option>
          </select>

          {/* Forma de preenchimento */}
          <select aria-label="Filtrar por forma de lançamento"
            value={selectedEntry}
            onChange={e => setSelectedEntry(e.target.value as typeof selectedEntry)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:outline-none focus:ring-1 focus:ring-emerald-500"
          >
            <option value="ALL">Preenchimento: Todos</option>
            <option value="MENSAL_MANUAL">Preenchimento mensal</option>
            <option value="ANUAL_MANUAL">Preenchimento anual</option>
            <option value="AUTOMATICO">Cálculo automático</option>
          </select>

          {/* Status */}
          <select aria-label="Filtrar por situação"
            value={selectedStatus}
            onChange={e => setSelectedStatus(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:outline-none focus:ring-1 focus:ring-emerald-500"
          >
            <option value="ALL">Status: Todos</option>
            <option value="CONFORME">Em Conformidade</option>
            <option value="ATENCAO">Em Atenção</option>
            <option value="RISCO">Em Risco</option>
            <option value="SEM_DADOS">Sem Dados</option>
            <option value="SEM_META">Sem meta definida</option>
            <option value="VARIAVEL_GERAL">Variáveis gerais</option>
          </select>
          {/* Atalho: só o que é lançado mês a mês (sem os de cálculo automático) */}
          <button
            onClick={() => setSelectedEntry(selectedEntry === 'MENSAL_MANUAL' ? 'ALL' : 'MENSAL_MANUAL')}
            className={`rounded-xl px-3 py-2 text-xs font-bold transition-all border flex items-center gap-1.5 cursor-pointer ${
              selectedEntry === 'MENSAL_MANUAL'
                ? 'bg-sky-700 text-white border-sky-800 shadow-xs ring-2 ring-sky-500/20'
                : 'bg-sky-50 text-sky-800 border-sky-200 hover:bg-sky-100'
            }`}
            title="Mostrar apenas os indicadores que podem ser lançados mês a mês (exclui os de cálculo automático)"
          >
            <Edit3 className="h-3.5 w-3.5" />
            <span>Preenchimento mensal</span>
          </button>
          {/* Quick Filter: Variáveis Gerais (Tema 1) */}
          <button
            onClick={() => {
              if (selectedTheme === 'theme-1') {
                setSelectedTheme('ALL');
              } else {
                setSelectedTheme('theme-1');
              }
            }}
            className={`rounded-xl px-3 py-2 text-xs font-bold transition-all border flex items-center gap-1.5 cursor-pointer ${
              selectedTheme === 'theme-1'
                ? 'bg-emerald-700 text-white border-emerald-800 shadow-xs ring-2 ring-emerald-500/20'
                : 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
            }`}
          >
            <Sliders className="h-3.5 w-3.5" />
            <span>Variáveis Gerais (Tema 1)</span>
          </button>
        </div>
      </div>

      {/* 16. Visualização por Temas */}
      {viewMode === 'themes' && (
        <div className="space-y-6">
          {themes.map(theme => {
            const themeIndicators = filteredIndicators.filter(i => i.themeId === theme.id);
            if (themeIndicators.length === 0 && selectedTheme !== 'ALL') return null;
            if (themeIndicators.length === 0) return null;

            const style = themeStyle(theme);
            const ThemeIcon = style.icon;

            return (
              <div
                key={theme.id}
                className={`rounded-2xl border border-slate-200/80 border-l-4 ${style.accent} bg-white shadow-xs overflow-hidden transition-colors`}
              >
                {/* Theme Header Bar */}
                <div className={`border-b border-slate-200/80 ${style.header} p-4 sm:p-5 flex items-center justify-between`}>
                  <div className="flex items-center gap-3">
                    <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${style.iconBox}`}>
                      <ThemeIcon className="h-5 w-5" />
                    </span>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 font-mono">
                          {theme.code}
                        </span>
                        <h3 className="text-sm font-bold text-slate-900">
                          {theme.name}
                        </h3>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {theme.description}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="rounded-lg bg-slate-50 px-2.5 py-1 text-xs font-mono font-semibold text-slate-700 border border-slate-200">
                      {themeIndicators.length} indicador{themeIndicators.length > 1 ? 'es' : ''}
                    </span>
                  </div>
                </div>

                {/* Theme Indicators Grid */}
                <div className="p-4 sm:p-5 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 bg-slate-50/40">
                  {themeIndicators.map(ind => {
                    const perf = performances.find(p => p.indicator.id === ind.id);
                    const res = perf?.result;

                    return (
                      <div
                        key={ind.id}
                        onClick={() => onSelectIndicator(ind)}
                        className={`group flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-4.5 shadow-xs ${style.cardHover} hover:shadow-md transition-all duration-150 cursor-pointer`}
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2 mb-2.5">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-mono text-xs font-bold text-slate-800 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-lg">
                                {ind.code}
                              </span>
                              {ind.acronym && (
                                <span className="text-[10px] font-mono font-bold text-emerald-800 bg-emerald-50 border border-emerald-200/70 px-1.5 py-0.5 rounded-md">
                                  {ind.acronym}
                                </span>
                              )}
                              <span className={`text-[10px] font-bold font-mono px-1.5 py-0.5 rounded-md border ${
                                ind.periodicity === 'ANUAL'
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : 'bg-slate-100 text-slate-600 border-slate-200'
                              }`}>
                                {ind.periodicity}
                              </span>
                              {ind.periodicity === 'ANUAL' && ind.allowMonthlyEntry && (
                                <span className="text-[10px] font-bold font-mono px-1.5 py-0.5 rounded-md border bg-sky-50 text-sky-800 border-sky-200" title="Anual, mas cada órgão pode lançar mês a mês">
                                  OU MENSAL
                                </span>
                              )}
                              {isAutoIndicator(ind) && (
                                <span className="text-[10px] font-bold font-mono px-1.5 py-0.5 rounded-md border bg-sky-50 text-sky-800 border-sky-200" title={`Cálculo automático: ${ind.formula}`}>
                                  AUTOMÁTICO
                                </span>
                              )}
                            </div>

                            {res && <StatusPill status={res.status} />}
                          </div>

                          <h4 className="text-xs font-bold text-slate-900 line-clamp-2 group-hover:text-emerald-700 transition-colors flex items-start gap-1">
                            <span>{ind.name}</span>
                            <IndicatorInfo indicator={ind} className="mt-0.5" />
                          </h4>

                          {/* Data strip */}
                          <div className="mt-3.5 rounded-xl bg-slate-50/80 p-3 text-xs space-y-1.5 border border-slate-100">
                            <div className="flex items-center justify-between">
                              <span className="text-slate-500 text-[11px]">Realizado:</span>
                              <span className="font-mono font-bold text-slate-900 tabular-nums">
                                {res ? `${res.accumulatedValue.toLocaleString('pt-BR')} ${ind.unit}` : '—'}
                              </span>
                            </div>
                            <div className="flex items-center justify-between">
                              <span className="text-slate-500 text-[11px]">Meta {selectedYear}:</span>
                              <span className="font-mono font-bold text-emerald-700 tabular-nums">
                                {!res ? '—' : res.status === 'VARIAVEL_GERAL' ? <span className="font-sans font-normal text-slate-500 dark:text-slate-400">não se aplica</span> : !perf?.target ? <span className="font-sans font-normal text-slate-500 dark:text-slate-400">sem meta definida</span> : `${res.targetValue.toLocaleString('pt-BR')} ${ind.unit}`}
                              </span>
                            </div>
                            {/* Barras dos meses (indicadores mensais e anuais lançados mês a mês) */}
                            {res && (ind.periodicity === 'MENSAL' || (ind.allowMonthlyEntry && res.monthlyValues.filter(v => v !== null).length > 1)) && (
                              <MonthlyMiniBars
                                values={res.monthlyValues}
                                unit={ind.unit}
                                year={selectedYear}
                                colorClass={style.bar}
                                monthlyTarget={perf?.target && res.targetValue > 0 ? res.targetValue / 12 : undefined}
                              />
                            )}
                          </div>
                        </div>

                        <div
                          className="mt-3.5 pt-3 border-t border-slate-100 flex items-center justify-between text-xs"
                          onClick={e => e.stopPropagation()}
                        >
                          <span className="text-[10px] text-slate-500 truncate max-w-[100px]">
                            {ind.responsibleUnit || 'SJRR'}
                          </span>

                          <div className="flex items-center gap-1.5">
                            <button
                              onClick={() => onEditIndicator(ind)}
                              aria-label={`Editar indicador ${ind.code} — ${ind.name}`}
                              className="rounded-lg bg-white border border-slate-200 hover:bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-700 transition-colors flex items-center gap-1 cursor-pointer"
                              title="Editar texto de definição e periodicidade"
                            >
                              <Sliders className="w-3 h-3 text-emerald-700" />
                              <span>Editar</span>
                            </button>
                            {!isAutoIndicator(ind) ? (
                            <button
                              onClick={() => onOpenDataIngestion(ind.id)}
                              aria-label={`Lançar dado do indicador ${ind.code} — ${ind.name}`}
                              className="rounded-lg bg-emerald-50 border border-emerald-200/60 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 transition-colors cursor-pointer"
                            >
                              + Dado
                            </button>
                            ) : (
                              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400" title="Cálculo automático: não aceita lançamento">Automático</span>
                            )}
                            <button
                              onClick={() => onSelectIndicator(ind)}
                              aria-label={`Ver indicador ${ind.code} — ${ind.name}`}
                              className="rounded-lg bg-slate-100 border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-200 transition-colors cursor-pointer"
                            >
                              Ver
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Visualização em Lista Geral / Tabela */}
      {viewMode === 'list' && (
        <div className="rounded-2xl border border-slate-200/80 bg-white shadow-xs overflow-hidden transition-colors">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                <tr>
                  <th scope="col" className="py-3 px-4">Código</th>
                  <th scope="col" className="py-3 px-3">Indicador</th>
                  <th scope="col" className="py-3 px-3">Tema</th>
                  <th scope="col" className="py-3 px-3">Periodicidade</th>
                  <th scope="col" className="py-3 px-3 text-right">Realizado</th>
                  <th scope="col" className="py-3 px-3 text-right">Meta ({selectedYear})</th>
                  <th scope="col" className="py-3 px-3 text-center">Status</th>
                  <th scope="col" className="py-3 px-4 text-center">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredIndicators.map(ind => {
                  const perf = performances.find(p => p.indicator.id === ind.id);
                  const res = perf?.result;
                  const theme = themes.find(t => t.id === ind.themeId);

                  return (
                    <tr
                      key={ind.id}
                      className="hover:bg-slate-50/80 transition-colors cursor-pointer"
                      onClick={() => onSelectIndicator(ind)}
                    >
                      <td className="py-3 px-4">
                        <span className="font-mono font-bold text-slate-900 bg-slate-100 px-2 py-0.5 rounded text-[11px]">
                          {ind.code}
                        </span>
                      </td>

                      <td className="py-3 px-3">
                        <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                          {ind.name}
                          <IndicatorInfo indicator={ind} />
                          {ind.acronym && (
                            <span className="font-mono text-[10px] font-bold text-emerald-800 bg-emerald-50 px-1 rounded">
                              {ind.acronym}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1">{ind.description}</div>
                      </td>

                      <td className="py-3 px-3 text-slate-600">
                        {theme ? (() => {
                          const st = themeStyle(theme);
                          const Icon = st.icon;
                          return (
                            <span className={`inline-flex items-center gap-1.5 rounded-md border px-1.5 py-0.5 text-[11px] font-semibold ${st.chip}`}>
                              <Icon className="h-3 w-3" />
                              {theme.name}
                            </span>
                          );
                        })() : 'Geral'}
                      </td>

                      <td className="py-3 px-3 text-slate-500 font-medium">
                        {ind.periodicity}
                        {ind.periodicity === 'ANUAL' && ind.allowMonthlyEntry && (
                          <span className="ml-1.5 text-[10px] font-bold font-mono px-1.5 py-0.5 rounded-md border bg-sky-50 text-sky-800 border-sky-200" title="Anual, mas cada órgão pode lançar mês a mês">
                            OU MENSAL
                          </span>
                        )}
                        {isAutoIndicator(ind) && (
                          <span className="ml-1.5 text-[10px] font-bold font-mono px-1.5 py-0.5 rounded-md border bg-sky-50 text-sky-800 border-sky-200" title={`Cálculo automático: ${ind.formula}`}>
                            AUTO
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-3 text-right font-mono font-bold text-slate-900 tabular-nums">
                        {res ? `${res.accumulatedValue.toLocaleString('pt-BR')} ${ind.unit}` : '—'}
                      </td>

                      <td className="py-3 px-3 text-right font-mono font-semibold text-slate-700 tabular-nums">
                        {!res ? '—' : res.status === 'VARIAVEL_GERAL' ? <span className="font-sans font-normal text-slate-500 dark:text-slate-400">não se aplica</span> : !perf?.target ? <span className="font-sans font-normal text-slate-500 dark:text-slate-400">sem meta definida</span> : `${res.targetValue.toLocaleString('pt-BR')} ${ind.unit}`}
                      </td>

                      <td className="py-3 px-3 text-center">
                        {res && <StatusPill status={res.status} />}
                      </td>

                      <td className="py-3 px-4 text-center" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            onClick={() => onEditIndicator(ind)}
                            aria-label={`Editar indicador ${ind.code} — ${ind.name}`}
                            className="px-2 py-1 rounded-lg bg-white hover:bg-slate-100 text-slate-700 text-[11px] font-semibold border border-slate-200 flex items-center gap-1 cursor-pointer"
                            title="Editar definição e periodicidade"
                          >
                            <Sliders className="w-3 h-3 text-emerald-700" />
                            <span>Editar</span>
                          </button>
                          <button
                            onClick={() => onSelectIndicator(ind)}
                            aria-label={`Ver indicador ${ind.code} — ${ind.name}`}
                            className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold cursor-pointer"
                          >
                            Ver
                          </button>
                          {!isAutoIndicator(ind) ? (
                          <button
                            onClick={() => onOpenDataIngestion(ind.id)}
                            aria-label={`Lançar dado do indicador ${ind.code} — ${ind.name}`}
                            className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[11px] font-semibold cursor-pointer"
                          >
                            + Dado
                          </button>
                          ) : (
                            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400" title="Cálculo automático: não aceita lançamento">Automático</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
