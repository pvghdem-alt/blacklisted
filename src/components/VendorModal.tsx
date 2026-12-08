import { useEffect, useState } from 'react';
import { Clock, FileDown, X } from 'lucide-react';
import type { Vendor } from '../types/pcc.ts';
import {
  formatMinguoDateTime,
  validateMinguoDateTimeInput,
  validateVendorInput,
} from '../utils/pccParser.ts';

interface VendorModalProps {
  open: boolean;
  editingVendor: Vendor | null;
  onClose: () => void;
  onSave: (payload: {
    id?: string;
    taxId: string;
    name: string;
    noTaxId: boolean;
    category: string;
    note: string;
    lastMinguoTime?: string | null;
    regeneratePdf?: boolean;
  }) => Promise<void>;
}

export function VendorModal({ open, editingVendor, onClose, onSave }: VendorModalProps) {
  const [taxId, setTaxId] = useState('');
  const [name, setName] = useState('');
  const [noTaxId, setNoTaxId] = useState(false);
  const [category, setCategory] = useState('');
  const [note, setNote] = useState('');
  const [dataTime, setDataTime] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{
    taxId?: string;
    name?: string;
    dataTime?: string;
  }>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittingMode, setSubmittingMode] = useState<'save' | 'pdf' | null>(null);

  const hasExistingResult = Boolean(
    editingVendor &&
      editingVendor.lastPdfBatchId &&
      editingVendor.lastPdfFilename &&
      (editingVendor.lastStatus === 'clean' || editingVendor.lastStatus === 'rejected')
  );

  useEffect(() => {
    if (!open) return;
    if (editingVendor) {
      setTaxId(editingVendor.taxId);
      setName(editingVendor.name);
      setNoTaxId(editingVendor.noTaxId);
      setCategory(editingVendor.category);
      setNote(editingVendor.note);
      setDataTime(editingVendor.lastMinguoTime ?? '');
    } else {
      setTaxId('');
      setName('');
      setNoTaxId(false);
      setCategory('');
      setNote('');
      setDataTime('');
    }
    setFieldErrors({});
    setSubmitError(null);
    setSubmittingMode(null);
  }, [open, editingVendor]);

  if (!open) return null;

  const submitForm = async (regeneratePdf: boolean) => {
    setSubmitError(null);

    const check = validateVendorInput({ taxId, name, noTaxId });
    const nextErrors: { taxId?: string; name?: string; dataTime?: string } = {
      ...check.errors,
    };

    let normalizedDataTime: string | null | undefined = undefined;
    if (editingVendor && hasExistingResult) {
      const trimmedTime = dataTime.trim();
      if (regeneratePdf || trimmedTime !== (editingVendor.lastMinguoTime ?? '').trim()) {
        const timeCheck = validateMinguoDateTimeInput(trimmedTime);
        if (!timeCheck.valid) {
          nextErrors.dataTime = timeCheck.error;
        } else {
          normalizedDataTime = timeCheck.normalized;
        }
      }
    }

    if (nextErrors.taxId || nextErrors.name || nextErrors.dataTime) {
      setFieldErrors(nextErrors);
      return;
    }

    setFieldErrors({});
    setSubmittingMode(regeneratePdf ? 'pdf' : 'save');
    try {
      await onSave({
        id: editingVendor?.id,
        taxId: noTaxId ? '' : taxId.trim().toUpperCase(),
        name: name.trim(),
        noTaxId,
        category: category.trim(),
        note: note.trim(),
        ...(normalizedDataTime !== undefined ? { lastMinguoTime: normalizedDataTime } : {}),
        regeneratePdf,
      });
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : '儲存失敗，請稍後再試');
    } finally {
      setSubmittingMode(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitForm(false);
  };

  const isBusy = submittingMode !== null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="vendor-modal-title"
    >
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-lg shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h2 id="vendor-modal-title" className="text-base font-semibold text-slate-900">
            {editingVendor ? '編輯廠商資料' : '新增廠商資料'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉視窗"
            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {submitError && (
            <div className="p-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-md">
              {submitError}
            </div>
          )}

          <div>
            <label htmlFor="vendor-tax-id" className="block text-sm font-medium text-slate-700 mb-1">
              統一編號／廠商代碼
            </label>
            <input
              id="vendor-tax-id"
              type="text"
              value={taxId}
              disabled={noTaxId}
              onChange={(e) => setTaxId(e.target.value.toUpperCase())}
              placeholder="例如：22099131（外國廠商為 U 開頭 8 碼）"
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 disabled:bg-slate-100 disabled:text-slate-400"
            />
            {fieldErrors.taxId && (
              <p className="mt-1 text-xs text-red-600">{fieldErrors.taxId}</p>
            )}
            <label className="mt-2 inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={noTaxId}
                onChange={(e) => {
                  setNoTaxId(e.target.checked);
                  if (e.target.checked) setFieldErrors((prev) => ({ ...prev, taxId: undefined }));
                }}
                className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
              />
              <span>無法查得廠商代碼（僅以廠商名稱查詢）</span>
            </label>
          </div>

          <div>
            <label htmlFor="vendor-name" className="block text-sm font-medium text-slate-700 mb-1">
              廠商名稱 <span className="text-red-600">*</span>
            </label>
            <input
              id="vendor-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如：台灣積體電路製造股份有限公司"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
            />
            {fieldErrors.name && (
              <p className="mt-1 text-xs text-red-600">{fieldErrors.name}</p>
            )}
            <p className="mt-1 text-xs text-slate-500">
              依政府電子採購網規定，廠商名稱至少需 2 個字元（建議填寫完整公司名稱）。
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="vendor-category" className="block text-sm font-medium text-slate-700 mb-1">
                分類標籤（選填）
              </label>
              <input
                id="vendor-category"
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="例如：工程承攬、資訊設備"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
            </div>

            <div>
              <label htmlFor="vendor-note" className="block text-sm font-medium text-slate-700 mb-1">
                備註（選填）
              </label>
              <input
                id="vendor-note"
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="例如：115 年度開口契約廠商"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
            </div>
          </div>

          {editingVendor && (
            <div className="pt-4 border-t border-slate-200 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="vendor-data-time"
                  className="block text-sm font-medium text-slate-700"
                >
                  資料取得時間（民國年，用於 PDF 產出）
                </label>
                {hasExistingResult && (
                  <button
                    type="button"
                    onClick={() => {
                      setDataTime(formatMinguoDateTime());
                      setFieldErrors((prev) => ({ ...prev, dataTime: undefined }));
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 rounded hover:bg-blue-100 transition-colors whitespace-nowrap"
                  >
                    <Clock className="w-3 h-3" aria-hidden="true" />
                    <span>帶入目前時間</span>
                  </button>
                )}
              </div>

              {hasExistingResult ? (
                <>
                  <input
                    id="vendor-data-time"
                    type="text"
                    value={dataTime}
                    onChange={(e) => {
                      setDataTime(e.target.value);
                      if (fieldErrors.dataTime) {
                        setFieldErrors((prev) => ({ ...prev, dataTime: undefined }));
                      }
                    }}
                    placeholder="例如：115/12/08 14:30"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                  />
                  {fieldErrors.dataTime && (
                    <p className="text-xs text-red-600">{fieldErrors.dataTime}</p>
                  )}
                  <p className="text-xs text-slate-500">
                    格式範例：115/12/08 14:30；修正後點擊「儲存並重新產出 PDF」即可依新時間重新下載 PDF。
                  </p>
                </>
              ) : (
                <p className="px-3 py-2 text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-md">
                  此廠商尚未有查詢存檔紀錄，完成首次查詢後即可於此修正「資料取得時間」並重新產出 PDF。
                </p>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-4 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              disabled={isBusy}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={isBusy}
              className={`px-4 py-2 text-sm font-medium rounded-md disabled:opacity-60 transition-colors whitespace-nowrap ${
                hasExistingResult
                  ? 'text-slate-700 bg-white border border-slate-300 hover:bg-slate-50'
                  : 'text-white bg-blue-800 hover:bg-blue-900'
              }`}
            >
              {submittingMode === 'save'
                ? '儲存中...'
                : editingVendor
                ? '儲存變更'
                : '加入名冊'}
            </button>
            {hasExistingResult && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void submitForm(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-60 transition-colors whitespace-nowrap"
              >
                <FileDown className="w-4 h-4" aria-hidden="true" />
                <span>{submittingMode === 'pdf' ? '產出 PDF 中...' : '儲存並重新產出 PDF'}</span>
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
