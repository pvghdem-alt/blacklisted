import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, Eye, FileArchive, Loader2, X, XCircle } from 'lucide-react';
import type { BatchItemResult, BatchJob } from '../types/pcc.ts';

interface BatchProgressPanelProps {
  batch: BatchJob | null;
  onDismiss: () => void;
  onPreviewPdf: (item: BatchItemResult) => void;
  onDownloadPdf: (item: BatchItemResult) => Promise<void>;
  onDownloadZip: (batchId: string, items: BatchItemResult[]) => Promise<void>;
}

export function BatchProgressPanel({
  batch,
  onDismiss,
  onPreviewPdf,
  onDownloadPdf,
  onDownloadZip,
}: BatchProgressPanelProps) {
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);

  if (!batch) return null;

  const isRunning = batch.status === 'running';
  const progressPercent =
    batch.totalCount > 0 ? Math.round((batch.completedCount / batch.totalCount) * 100) : 0;
  const readyItems = batch.items.filter((i) => Boolean(i.pdfFilename));

  const runWithLoading = async (key: string, fn: () => Promise<void>) => {
    setDownloadingKey(key);
    try {
      await fn();
    } finally {
      setDownloadingKey(null);
    }
  };

  return (
    <section
      aria-label="批次查詢進度與結果"
      data-testid="batch-progress-panel"
      className="bg-white border border-slate-200 rounded-lg overflow-hidden"
    >
      <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            {isRunning && (
              <Loader2 className="w-4 h-4 text-blue-700 animate-spin shrink-0" aria-hidden="true" />
            )}
            <h2 className="text-sm font-semibold text-slate-900">
              {isRunning ? '正在批次查詢政府電子採購網並寫入雲端...' : '批次查詢與 PDF 產出完成'}
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-600 tabular-nums">
            進度 {batch.completedCount} / {batch.totalCount} 家
            {' · '}
            無紀錄 {batch.cleanCount} 家
            {batch.rejectedCount > 0 && (
              <>
                {' · '}
                <span className="text-red-700 font-semibold">列管中 {batch.rejectedCount} 家</span>
              </>
            )}
            {batch.errorCount > 0 && (
              <>
                {' · '}
                <span className="text-amber-700 font-medium">失敗 {batch.errorCount} 家</span>
              </>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {readyItems.length > 0 && !isRunning && (
            <button
              type="button"
              disabled={downloadingKey === 'zip'}
              onClick={() =>
                void runWithLoading('zip', () => onDownloadZip(batch.batchId, readyItems))
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              {downloadingKey === 'zip' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <FileArchive className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span className="tabular-nums">
                {downloadingKey === 'zip'
                  ? '打包下載中...'
                  : `打包下載全部 PDF (${readyItems.length} 份)`}
              </span>
            </button>
          )}
          {!isRunning && (
            <button
              type="button"
              onClick={onDismiss}
              aria-label="收合批次結果面板"
              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      <div className="h-1.5 bg-slate-100 w-full overflow-hidden">
        <div
          className={`h-full transition-all duration-200 ${
            batch.errorCount > 0 && !isRunning ? 'bg-amber-600' : 'bg-blue-700'
          }`}
          style={{ width: `${progressPercent}%` }}
        />
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
            <tr>
              <th className="px-4 py-2.5 font-medium whitespace-nowrap">統一編號</th>
              <th className="px-4 py-2.5 font-medium min-w-[180px] whitespace-nowrap">廠商名稱</th>
              <th className="px-4 py-2.5 font-medium whitespace-nowrap">廠商現況</th>
              <th className="px-4 py-2.5 font-medium whitespace-nowrap">查詢判定</th>
              <th className="px-4 py-2.5 font-medium text-right whitespace-nowrap">PDF 檔案操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {batch.items.map((item) => {
              const itemKey = `pdf-${item.vendorId}`;
              return (
                <tr key={item.vendorId} className="hover:bg-slate-50/70">
                  <td className="px-4 py-2.5 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                    {item.noTaxId || !item.taxId ? '無統編' : item.taxId}
                  </td>
                  <td className="px-4 py-2.5 font-medium text-slate-900 min-w-[180px]">{item.name}</td>
                  <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">
                    {item.vendorStatusText ?? '—'}
                  </td>
                  <td className="px-4 py-2.5 whitespace-nowrap">
                    {item.state === 'pending' && (
                      <span className="text-slate-400">排隊等待中</span>
                    )}
                    {item.state === 'querying' && (
                      <span className="inline-flex items-center gap-1.5 text-blue-700">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        <span>連線查詢採購網...</span>
                      </span>
                    )}
                    {item.state === 'generating_pdf' && (
                      <span className="inline-flex items-center gap-1.5 text-blue-700">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        <span>儲存查詢結果...</span>
                      </span>
                    )}
                    {item.state === 'completed' && item.queryStatus === 'clean' && (
                      <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>無拒絕往來紀錄</span>
                      </span>
                    )}
                    {item.state === 'completed' && item.queryStatus === 'rejected' && (
                      <span className="inline-flex items-center gap-1.5 text-red-700 font-semibold tabular-nums">
                        <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>列管中（{item.recordCount} 筆）</span>
                      </span>
                    )}
                    {item.state === 'failed' && (
                      <span
                        className="inline-flex items-center gap-1.5 text-amber-700"
                        title={item.errorMessage ?? ''}
                      >
                        <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>{item.errorMessage ?? '查詢失敗'}</span>
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                    {item.pdfFilename ? (
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onPreviewPdf(item)}
                          aria-label={`預覽 ${item.name} PDF`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors"
                        >
                          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>預覽</span>
                        </button>
                        <button
                          type="button"
                          disabled={downloadingKey === itemKey}
                          onClick={() =>
                            void runWithLoading(itemKey, () => onDownloadPdf(item))
                          }
                          aria-label={`下載 ${item.name} PDF`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 rounded hover:bg-blue-100 disabled:opacity-60 transition-colors"
                        >
                          {downloadingKey === itemKey ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <Download className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          <span>{downloadingKey === itemKey ? '下載中' : '下載 PDF'}</span>
                        </button>
                      </div>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
