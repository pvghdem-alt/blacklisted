import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { parseBulkVendorText } from '../utils/pccParser.ts';

interface BulkImportModalProps {
  open: boolean;
  onClose: () => void;
  onImport: (text: string) => Promise<{ addedCount: number; skippedDuplicateCount: number }>;
}

const EXAMPLE_TEXT = `22099131, 台灣積體電路製造股份有限公司, 半導體
04541302, 鴻海精密工業股份有限公司, 電子製造
20828393, 宏碁股份有限公司, 資訊設備`;

export function BulkImportModal({ open, onClose, onImport }: BulkImportModalProps) {
  const [rawText, setRawText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const preview = useMemo(() => parseBulkVendorText(rawText), [rawText]);

  if (!open) return null;

  const handleImport = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (preview.valid.length === 0) {
      setErrorMsg('請先貼上至少一筆有效的「統一編號, 廠商名稱」資料');
      return;
    }

    setSubmitting(true);
    try {
      await onImport(rawText);
      setRawText('');
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '匯入失敗');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bulk-import-title"
    >
      <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-lg shadow-xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 shrink-0">
          <h2 id="bulk-import-title" className="text-base font-semibold text-slate-900">
            批次匯入廠商名冊
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉批次匯入視窗"
            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleImport} className="p-6 space-y-4 overflow-y-auto">
          <div className="flex items-center justify-between gap-4">
            <label htmlFor="bulk-vendor-textarea" className="text-sm font-medium text-slate-700">
              貼上廠商清單（支援從 Excel 直接複製貼上，每行一筆「統編, 廠商名稱, 分類(選填)」）
            </label>
            <button
              type="button"
              onClick={() => setRawText(EXAMPLE_TEXT)}
              className="text-xs font-medium text-blue-700 hover:text-blue-900 underline underline-offset-2 whitespace-nowrap shrink-0"
            >
              填入範例格式
            </button>
          </div>

          <textarea
            id="bulk-vendor-textarea"
            rows={6}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder={`22099131\t台灣積體電路製造股份有限公司\t半導體\n04541302, 鴻海精密工業股份有限公司\n無統編, 範例測試商行`}
            className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
          />

          {errorMsg && (
            <div className="p-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-md">
              {errorMsg}
            </div>
          )}

          {rawText.trim().length > 0 && (
            <div className="border border-slate-200 rounded-md overflow-hidden">
              <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs text-slate-600">
                <span className="tabular-nums">
                  解析結果：有效 <strong className="text-emerald-700">{preview.valid.length}</strong> 筆
                  {preview.invalidLines.length > 0 && (
                    <>
                      {' · '}格式有誤 <strong className="text-red-700">{preview.invalidLines.length}</strong> 行
                    </>
                  )}
                </span>
              </div>

              {preview.valid.length > 0 && (
                <div className="max-h-40 overflow-y-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="px-3 py-1.5 font-medium">統一編號</th>
                        <th className="px-3 py-1.5 font-medium">廠商名稱</th>
                        <th className="px-3 py-1.5 font-medium">分類</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {preview.valid.map((row, idx) => (
                        <tr key={`${row.taxId}-${row.name}-${idx}`}>
                          <td className="px-3 py-1.5 font-mono tabular-nums text-slate-700">
                            {row.noTaxId ? '無統編' : row.taxId}
                          </td>
                          <td className="px-3 py-1.5 text-slate-900">{row.name}</td>
                          <td className="px-3 py-1.5 text-slate-500">{row.category || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {preview.invalidLines.length > 0 && (
                <div className="p-3 bg-amber-50 border-t border-amber-200 text-xs text-amber-800 space-y-1">
                  {preview.invalidLines.map((err) => (
                    <div key={err.lineNumber} className="tabular-nums">
                      第 {err.lineNumber} 行（{err.raw}）：{err.reason}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={submitting || preview.valid.length === 0}
              className="px-4 py-2 text-sm font-medium text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-50 transition-colors whitespace-nowrap tabular-nums"
            >
              {submitting ? '匯入中...' : `確認匯入 ${preview.valid.length} 筆廠商`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
