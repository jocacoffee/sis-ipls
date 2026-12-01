/**
 * Download dos PDFs do iPLS: primeiro o PDF acessível (marcado, gerado pelo Chromium do servidor
 * a partir de HTML semântico); se o servidor não puder gerar, o PDF em jsPDF de antes, como reserva.
 */
import { generateGHGInventoryPdf } from '../ghgPdf';
import { generateProgrammaticPdf, GeneratePdfOptions } from '../pdfGenerator';
import { GHGInventoryData } from '../ghgReport';
import { annualReportHtml } from './annualHtml';
import { downloadAccessiblePdf } from './base';
import { ghgInventoryHtml } from './ghgHtml';

export interface PdfOutcome {
  accessible: boolean;
  /** Motivo de ter usado a reserva (para avisar o usuário). */
  fallbackReason?: string;
}

async function withFallback(accessible: () => Promise<void>, fallback: () => void): Promise<PdfOutcome> {
  try {
    await accessible();
    return { accessible: true };
  } catch (e: any) {
    console.warn('[PDF] PDF acessível indisponível, usando o gerador antigo:', e?.message || e);
    fallback();
    return { accessible: false, fallbackReason: e?.message || 'servidor indisponível' };
  }
}

export function downloadAnnualReportPdf(opts: GeneratePdfOptions): Promise<PdfOutcome> {
  const file = `Relatorio_Anual_PLS_${opts.year}_${opts.orgLabels?.fileTag || 'iPLS'}.pdf`;
  return withFallback(
    () => downloadAccessiblePdf(annualReportHtml(opts), file),
    () => generateProgrammaticPdf(opts)
  );
}

export function downloadGhgInventoryPdf(opts: {
  data: GHGInventoryData;
  year: number;
  labels: { acronym: string; fileTag: string; letterhead: string };
  organizationName: string;
}): Promise<PdfOutcome> {
  return withFallback(
    () => downloadAccessiblePdf(ghgInventoryHtml(opts), `Inventario_GEE_${opts.labels.fileTag}_${opts.year}.pdf`),
    () => generateGHGInventoryPdf(opts)
  );
}
