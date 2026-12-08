import { useMemo, useState } from 'react';
import { Download, Loader2, X } from 'lucide-react';
import type { BatchItemResult, ParsedPccResult } from '../types/pcc.ts';
import { buildOfficialPrintHtml, formatMinguoDateTime } from '../utils/pccParser.ts';

export function batchItemToParsedResult(item: BatchItemResult): ParsedPccResult {
  return {
    taxId: item.taxId,
    name: item.name,
    noTaxId: item.noTaxId,
    vendorStatusText: item.vendorStatusText ?? '',
    taxIdNote: item.taxIdNote ?? null,
    dataTime: item.dataTime ?? formatMinguoDateTime(),
    recordCount: item.recordCount,
    isRejected: item.queryStatus === 'rejected',
    records: item.records ?? [],
  };
}

interface PdfPreviewModalProps {
  open: boolean;
  item: BatchItemResult | null;
  onDownloadPdf: (item: BatchItemResult) => Promise<void>;
  onClose: () => void;
}

export function PdfPreviewModal({
  open,
  item,
  onDownloadPdf,
  onClose,
}: PdfPreviewModalProps) {
  const [downloading, setDownloading] = useState(false);

  const previewHtml = useMemo(() => {
    if (!open || !item) return '';
    const printedAt = item.completedAt
      ? formatMinguoDateTime(new Date(item.completedAt))
      : formatMinguoDateTime();
    return buildOfficialPrintHtml(batchItemToParsedResult(item), printedAt);
  }, [open, item]);

  if (!open || !item || !item.pdfFilename) return null;

  const handleDownload = async () => {
    setDownloading(true);
    try {
      await onDownloadPdf(item);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdf-preview-title"
    >
      <div className="w-full max-w-4xl h-[88vh] bg-white border border-slate-200 rounded-lg shadow-xl flex flex-col overflow-hidden">
        <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-slate-200 shrink-0">
          <div className="min-w-0">
            <h2 id="pdf-preview-title" className="text-sm font-semibold text-slate-900 truncate">
              查詢結果 PDF 預覽 · {item.name}
            </h2>
            <p className="text-xs font-mono text-slate-500 truncate">{item.pdfFilename}</p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={downloading}
              onClick={() => void handleDownload()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              {downloading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{downloading ? '下載中...' : '下載 PDF'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="關閉 PDF 預覽"
              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 bg-slate-100 p-4 sm:p-6 overflow-hidden">
          <div className="w-full h-full bg-white border border-slate-200 rounded shadow-sm overflow-hidden flex items-center justify-center">
            <iframe
              title={`PDF 預覽 ${item.pdfFilename}`}
              srcDoc={previewHtml}
              className="w-full h-full border-0"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
