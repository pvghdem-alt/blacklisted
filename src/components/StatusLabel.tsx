import { AlertTriangle, CheckCircle2, Clock, XCircle } from 'lucide-react';
import type { VendorQueryStatus } from '../types/pcc.ts';

interface StatusLabelProps {
  status: VendorQueryStatus;
  recordCount?: number | null;
}

export function StatusLabel({ status, recordCount }: StatusLabelProps) {
  if (status === 'clean') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
        <span>無拒絕往來紀錄</span>
      </span>
    );
  }

  if (status === 'rejected') {
    const count = recordCount ?? 1;
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 whitespace-nowrap">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-red-600" aria-hidden="true" />
        <span className="tabular-nums">列管中（{count} 筆）</span>
      </span>
    );
  }

  if (status === 'error') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 whitespace-nowrap">
        <XCircle className="w-3.5 h-3.5 shrink-0 text-amber-600" aria-hidden="true" />
        <span>查詢失敗</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-slate-500 whitespace-nowrap">
      <Clock className="w-3.5 h-3.5 shrink-0 text-slate-400" aria-hidden="true" />
      <span>尚未查詢</span>
    </span>
  );
}
