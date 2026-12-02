import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { Vendor } from '../types/pcc.ts';
import { validateVendorInput } from '../utils/pccParser.ts';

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
  }) => Promise<void>;
}

export function VendorModal({ open, editingVendor, onClose, onSave }: VendorModalProps) {
  const [taxId, setTaxId] = useState('');
  const [name, setName] = useState('');
  const [noTaxId, setNoTaxId] = useState(false);
  const [category, setCategory] = useState('');
  const [note, setNote] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ taxId?: string; name?: string }>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingVendor) {
      setTaxId(editingVendor.taxId);
      setName(editingVendor.name);
      setNoTaxId(editingVendor.noTaxId);
      setCategory(editingVendor.category);
      setNote(editingVendor.note);
    } else {
      setTaxId('');
      setName('');
      setNoTaxId(false);
      setCategory('');
      setNote('');
    }
    setFieldErrors({});
    setSubmitError(null);
  }, [open, editingVendor]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    const check = validateVendorInput({ taxId, name, noTaxId });
    if (!check.valid) {
      setFieldErrors(check.errors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      await onSave({
        id: editingVendor?.id,
        taxId: noTaxId ? '' : taxId.trim().toUpperCase(),
        name: name.trim(),
        noTaxId,
        category: category.trim(),
        note: note.trim(),
      });
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : '儲存失敗，請稍後再試');
    } finally {
      setSubmitting(false);
    }
  };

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
              disabled={submitting}
              className="px-4 py-2 text-sm font-medium text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              {submitting ? '儲存中...' : editingVendor ? '儲存變更' : '加入名冊'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
