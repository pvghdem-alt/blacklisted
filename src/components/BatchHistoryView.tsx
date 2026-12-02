import { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  FileArchive,
  FolderOpen,
  Loader2,
  Trash2,
} from 'lucide-react';
import type { BatchItemResult, BatchJob } from '../types/pcc.ts';
import { StatusLabel } from './StatusLabel.tsx';

interface BatchHistoryViewProps {
  batches: BatchJob[];
  batchItemsMap: Record<string, BatchItemResult[]>;
  loadingItemsMap: Record<string, boolean>;
  loading: boolean;
  onLoadBatchItems: (batchId: string) => Promise<BatchItemResult[]>;
  onPreviewPdf: (item: BatchItemResult) => void;
  onDownloadPdf: (item: BatchItemResult) => Promise<void>;
  onDownloadZip: (batchId: string, items: BatchItemResult[]) => Promise<void>;
  onDeleteBatch: (batchId: string) => Promise<void>;
  onSwitchToDirectory: () => void;
}

function formatIsoToLocal(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('zh-TW', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function BatchHistoryView({
  batches,
  batchItemsMap,
  loadingItemsMap,
  loading,
  onLoadBatchItems,
  onPreviewPdf,
  onDownloadPdf,
  onDownloadZip,
  onDeleteBatch,
  onSwitchToDirectory,
}: BatchHistoryViewProps) {
  const [expandedBatchId, setExpandedBatchId] = useState<string | null>(
    batches[0]?.batchId ?? null
  );
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);

  useEffect(() => {
    if (!expandedBatchId && batches.length > 0) {
      setExpandedBatchId(batches[0].batchId);
    }
  }, [batches, expandedBatchId]);

  useEffect(() => {
    if (!expandedBatchId) return;
    if (!batchItemsMap[expandedBatchId] && !loadingItemsMap[expandedBatchId]) {
      void onLoadBatchItems(expandedBatchId);
    }
  }, [expandedBatchId, batchItemsMap, loadingItemsMap, onLoadBatchItems]);

  const runWithLoading = async (key: string, fn: () => Promise<void>) => {
    setDownloadingKey(key);
    try {
      await fn();
    } finally {
      setDownloadingKey(null);
    }
  };

  if (loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-3">
        <div className="h-5 w-48 bg-slate-100 rounded animate-pulse" />
        <div className="h-12 w-full bg-slate-100 rounded animate-pulse" />
        <div className="h-12 w-full bg-slate-100 rounded animate-pulse" />
      </div>
    );
  }

  if (batches.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-12 text-center">
        <FolderOpen className="w-9 h-9 text-slate-300 mx-auto mb-3" aria-hidden="true" />
        <h2 className="text-base font-semibold text-slate-900">尚無批次查詢與 PDF 存檔紀錄</h2>
        <p className="mt-1.5 text-sm text-slate-500 max-w-md mx-auto">
          前往「廠商名冊與批次查詢」，勾選需要查核的廠商並執行查詢後，系統會將各家查詢結果同步存檔於 Firebase 雲端資料庫中。
        </p>
        <button
          type="button"
          onClick={onSwitchToDirectory}
          className="mt-5 px-4 py-2 text-sm font-medium text-white bg-blue-800 rounded-md hover:bg-blue-900 transition-colors"
        >
          前往廠商名冊
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {batches.map((batch) => {
        const isExpanded = expandedBatchId === batch.batchId;
        const items = batchItemsMap[batch.batchId] ?? batch.items ?? [];
        const isLoadingItems = Boolean(loadingItemsMap[batch.batchId]);
        const readyItems = items.filter((item) => Boolean(item.pdfFilename));
        const zipKey = `zip-${batch.batchId}`;
        const hasDownloadableCount = readyItems.length > 0 ? readyItems.length : batch.cleanCount + batch.rejectedCount;

        return (
          <div
            key={batch.batchId}
            className="bg-white border border-slate-200 rounded-lg overflow-hidden"
          >
            <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors">
              <button
                type="button"
                onClick={() => setExpandedBatchId(isExpanded ? null : batch.batchId)}
                aria-expanded={isExpanded}
                className="flex items-center gap-3 text-left min-w-0 flex-1"
              >
                {isExpanded ? (
                  <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
                ) : (
                  <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
                )}
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900">
                    <span className="font-mono tabular-nums">{formatIsoToLocal(batch.createdAt)}</span>
                    <span className="text-slate-300" aria-hidden="true">/</span>
                    <span className="text-slate-600 font-normal text-xs font-mono">{batch.batchId}</span>
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500 tabular-nums">
                    共查詢 {batch.totalCount} 家 · 無紀錄 {batch.cleanCount} 家
                    {batch.rejectedCount > 0 && (
                      <span className="text-red-700 font-semibold">
                        {' '}
                        · 列管中 {batch.rejectedCount} 家
                      </span>
                    )}
                    {batch.errorCount > 0 && (
                      <span className="text-amber-700"> · 失敗 {batch.errorCount} 家</span>
                    )}
                  </div>
                </div>
              </button>

              <div className="flex items-center gap-2 shrink-0">
                {hasDownloadableCount > 0 && (
                  <button
                    type="button"
                    disabled={downloadingKey === zipKey}
                    onClick={() =>
                      void runWithLoading(zipKey, async () => {
                        const loaded =
                          readyItems.length > 0
                            ? readyItems
                            : (await onLoadBatchItems(batch.batchId)).filter((i) =>
                                Boolean(i.pdfFilename)
                              );
                        await onDownloadZip(batch.batchId, loaded);
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 disabled:opacity-60 transition-colors whitespace-nowrap"
                  >
                    {downloadingKey === zipKey ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <FileArchive className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span className="tabular-nums">
                      {downloadingKey === zipKey
                        ? '打包中...'
                        : `打包 ZIP (${hasDownloadableCount})`}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={deletingId === batch.batchId}
                  onClick={async () => {
                    setDeletingId(batch.batchId);
                    try {
                      await onDeleteBatch(batch.batchId);
                    } finally {
                      setDeletingId(null);
                    }
                  }}
                  aria-label={`刪除批次紀錄 ${batch.batchId}`}
                  className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-md transition-colors disabled:opacity-50"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            {isExpanded && (
              <div className="border-t border-slate-200 overflow-x-auto">
                {isLoadingItems ? (
                  <div className="p-6 flex items-center justify-center gap-2 text-xs text-slate-500">
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    <span>正在讀取批次查詢明細...</span>
                  </div>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="px-4 py-2 font-medium whitespace-nowrap">統一編號</th>
                        <th className="px-4 py-2 font-medium min-w-[180px] whitespace-nowrap">廠商名稱</th>
                        <th className="px-4 py-2 font-medium whitespace-nowrap">資料取得時間</th>
                        <th className="px-4 py-2 font-medium whitespace-nowrap">查詢判定</th>
                        <th className="px-4 py-2 font-medium text-right whitespace-nowrap">PDF 存檔</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {items.map((item) => {
                        const itemKey = `pdf-${batch.batchId}-${item.vendorId}`;
                        return (
                          <tr key={item.vendorId} className="hover:bg-slate-50/70">
                            <td className="px-4 py-2.5 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                              {item.noTaxId || !item.taxId ? '無統編' : item.taxId}
                            </td>
                            <td className="px-4 py-2.5 font-medium text-slate-900 min-w-[180px]">
                              {item.name}
                            </td>
                            <td className="px-4 py-2.5 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                              {item.dataTime ?? '—'}
                            </td>
                            <td className="px-4 py-2.5 whitespace-nowrap">
                              <StatusLabel status={item.queryStatus} recordCount={item.recordCount} />
                            </td>
                            <td className="px-4 py-2.5 text-right whitespace-nowrap">
                              {item.pdfFilename ? (
                                <div className="inline-flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => onPreviewPdf(item)}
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
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 rounded hover:bg-blue-100 disabled:opacity-60 transition-colors"
                                  >
                                    {downloadingKey === itemKey ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                                    ) : (
                                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                                    )}
                                    <span>{downloadingKey === itemKey ? '下載中' : '下載'}</span>
                                  </button>
                                </div>
                              ) : (
                                <span className="text-slate-400">{item.errorMessage ?? '未產出'}</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
