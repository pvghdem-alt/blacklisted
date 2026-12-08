import type { BatchItemResult, PccRejectedRecord, Vendor, VendorQueryStatus } from '../types/pcc.ts';
import { validateVendorInput } from './pccParser.ts';

export const WORKSPACE_ID = 'default';

// Synchronized verbatim with firebase-blueprint.json & firestore.rules
export const BLUEPRINT_LIMITS = {
  ID_MAX: 128,
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  BATCH_ID_MAX: 80,
  TAX_ID_MAX: 10,
  TAX_ID_PATTERN: /^[A-Z0-9]{0,10}$/,
  NAME_MIN: 2,
  NAME_MAX: 120,
  CATEGORY_MAX: 60,
  NOTE_MAX: 300,
  STATUS_TEXT_MAX: 120,
  TAX_ID_NOTE_MAX: 160,
  TIME_MAX: 40,
  FILENAME_MAX: 120,
  ERROR_MAX: 500,
  BATCH_MAX_ITEMS: 100,
  RECORDS_MAX: 50,
} as const;

export const SEED_VENDORS: Array<{
  taxId: string;
  name: string;
  category: string;
  note: string;
  noTaxId: boolean;
}> = [
  {
    taxId: '22099131',
    name: '台灣積體電路製造股份有限公司',
    category: '半導體製造',
    note: '標案核心供應商（範例）',
    noTaxId: false,
  },
  {
    taxId: '04541302',
    name: '鴻海精密工業股份有限公司',
    category: '電子代工',
    note: '硬體設備採購廠商（範例）',
    noTaxId: false,
  },
  {
    taxId: '20828393',
    name: '宏碁股份有限公司',
    category: '資訊設備',
    note: '電腦與周邊標案廠商（範例）',
    noTaxId: false,
  },
  {
    taxId: '97161500',
    name: '中華電信股份有限公司',
    category: '電信網路',
    note: '專線與雲端服務廠商（範例）',
    noTaxId: false,
  },
  {
    taxId: '99472728',
    name: '金連盛企業社',
    category: '一般工程／示範對照',
    note: '供測試「查有拒絕往來紀錄」之公開公告樣本',
    noTaxId: false,
  },
];

export function clampString(input: string | null | undefined, maxLen: number): string {
  if (!input) return '';
  return String(input).trim().slice(0, maxLen);
}

export function clampOptionalString(
  input: string | null | undefined,
  maxLen: number
): string | null {
  if (input === null || input === undefined) return null;
  const trimmed = String(input).trim();
  return trimmed ? trimmed.slice(0, maxLen) : null;
}

export function sanitizeTaxId(rawTaxId: string | undefined, noTaxId: boolean): string {
  if (noTaxId) return '';
  return (rawTaxId ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, BLUEPRINT_LIMITS.TAX_ID_MAX);
}

export function sanitizeBatchRecords(records: PccRejectedRecord[]): PccRejectedRecord[] {
  if (!Array.isArray(records)) return [];
  return records.slice(0, BLUEPRINT_LIMITS.RECORDS_MAX).map((row) => ({
    index: clampString(row?.index, 20),
    suppNo: clampString(row?.suppNo, 30),
    suppName: clampString(row?.suppName, 160),
    principal: clampString(row?.principal, 80),
    factoryOwner: clampString(row?.factoryOwner, 200),
    remark: clampString(row?.remark, 120),
    orgName: clampString(row?.orgName, 160),
    effectiveDate: clampString(row?.effectiveDate, 40),
    expiryDate: clampString(row?.expiryDate, 40),
  }));
}

export function buildVendorCreateData(input: {
  taxId?: string;
  name: string;
  noTaxId?: boolean;
  category?: string;
  note?: string;
}) {
  const noTaxId = Boolean(input.noTaxId);
  const taxId = sanitizeTaxId(input.taxId, noTaxId);
  const name = clampString(input.name, BLUEPRINT_LIMITS.NAME_MAX);
  const check = validateVendorInput({ taxId, name, noTaxId });
  if (!check.valid) {
    throw new Error(check.errors.taxId || check.errors.name || '廠商資料格式錯誤');
  }

  return {
    workspaceId: WORKSPACE_ID,
    taxId,
    name,
    noTaxId,
    category: clampString(input.category, BLUEPRINT_LIMITS.CATEGORY_MAX),
    note: clampString(input.note, BLUEPRINT_LIMITS.NOTE_MAX),
    lastStatus: 'unqueried' as VendorQueryStatus,
    lastMinguoTime: null as string | null,
    lastRecordCount: null as number | null,
    lastVendorStatusText: null as string | null,
    lastPdfBatchId: null as string | null,
    lastPdfFilename: null as string | null,
    lastCheckedAt: null as string | null,
  };
}

export function buildVendorEditData(input: {
  taxId?: string;
  name: string;
  noTaxId?: boolean;
  category?: string;
  note?: string;
  lastMinguoTime?: string | null;
}) {
  const noTaxId = Boolean(input.noTaxId);
  const taxId = sanitizeTaxId(input.taxId, noTaxId);
  const name = clampString(input.name, BLUEPRINT_LIMITS.NAME_MAX);
  const check = validateVendorInput({ taxId, name, noTaxId });
  if (!check.valid) {
    throw new Error(check.errors.taxId || check.errors.name || '廠商資料格式錯誤');
  }

  const base = {
    taxId,
    name,
    noTaxId,
    category: clampString(input.category, BLUEPRINT_LIMITS.CATEGORY_MAX),
    note: clampString(input.note, BLUEPRINT_LIMITS.NOTE_MAX),
  };

  if (input.lastMinguoTime !== undefined) {
    return {
      ...base,
      lastMinguoTime: clampOptionalString(input.lastMinguoTime, BLUEPRINT_LIMITS.TIME_MAX),
    };
  }

  return base;
}

export function buildVendorResultUpdateData(params: {
  lastStatus: VendorQueryStatus;
  lastMinguoTime: string | null;
  lastRecordCount: number | null;
  lastVendorStatusText: string | null;
  lastTaxIdNote?: string | null;
  lastPdfBatchId: string | null;
  lastPdfFilename: string | null;
  lastCheckedAt: string | null;
}) {
  const count =
    params.lastRecordCount === null
      ? null
      : Math.max(0, Math.min(1000, Math.trunc(params.lastRecordCount)));
  return {
    lastStatus: params.lastStatus,
    lastMinguoTime: clampOptionalString(params.lastMinguoTime, BLUEPRINT_LIMITS.TIME_MAX),
    lastRecordCount: count,
    lastVendorStatusText: clampOptionalString(
      params.lastVendorStatusText,
      BLUEPRINT_LIMITS.STATUS_TEXT_MAX
    ),
    lastTaxIdNote: clampOptionalString(params.lastTaxIdNote, BLUEPRINT_LIMITS.TAX_ID_NOTE_MAX),
    lastPdfBatchId: clampOptionalString(params.lastPdfBatchId, BLUEPRINT_LIMITS.BATCH_ID_MAX),
    lastPdfFilename: clampOptionalString(params.lastPdfFilename, BLUEPRINT_LIMITS.FILENAME_MAX),
    lastCheckedAt: clampOptionalString(params.lastCheckedAt, BLUEPRINT_LIMITS.TIME_MAX),
  };
}

export function buildBatchCreateData(batchId: string, totalCount: number) {
  if (!BLUEPRINT_LIMITS.ID_PATTERN.test(batchId) || batchId.length > BLUEPRINT_LIMITS.BATCH_ID_MAX) {
    throw new Error('無效的批次編號');
  }
  const safeTotal = Math.trunc(totalCount);
  if (safeTotal < 1 || safeTotal > BLUEPRINT_LIMITS.BATCH_MAX_ITEMS) {
    throw new Error(`單次批次查詢最多支援 ${BLUEPRINT_LIMITS.BATCH_MAX_ITEMS} 家廠商`);
  }

  return {
    workspaceId: WORKSPACE_ID,
    batchId,
    status: 'running' as const,
    totalCount: safeTotal,
    completedCount: 0,
    cleanCount: 0,
    rejectedCount: 0,
    errorCount: 0,
    finishedAt: null as string | null,
  };
}

export function buildBatchItemCreateData(batchId: string, vendor: Vendor) {
  return {
    workspaceId: WORKSPACE_ID,
    batchId,
    vendorId: clampString(vendor.id, BLUEPRINT_LIMITS.ID_MAX),
    taxId: sanitizeTaxId(vendor.taxId, vendor.noTaxId),
    name: clampString(vendor.name, BLUEPRINT_LIMITS.NAME_MAX),
    noTaxId: Boolean(vendor.noTaxId),
    state: 'pending' as const,
    queryStatus: 'unqueried' as const,
    vendorStatusText: null as string | null,
    taxIdNote: null as string | null,
    dataTime: null as string | null,
    recordCount: 0,
    records: [] as PccRejectedRecord[],
    pdfFilename: null as string | null,
    pdfSizeBytes: null as number | null,
    errorMessage: null as string | null,
    completedAt: null as string | null,
  };
}

export function buildBatchItemSuccessData(params: {
  queryStatus: 'clean' | 'rejected';
  vendorStatusText: string;
  taxIdNote?: string | null;
  dataTime: string;
  recordCount: number;
  records: PccRejectedRecord[];
  pdfFilename: string;
  completedAt: string;
}) {
  return {
    state: 'completed' as const,
    queryStatus: params.queryStatus,
    vendorStatusText: clampOptionalString(params.vendorStatusText, BLUEPRINT_LIMITS.STATUS_TEXT_MAX),
    taxIdNote: clampOptionalString(params.taxIdNote, BLUEPRINT_LIMITS.TAX_ID_NOTE_MAX),
    dataTime: clampOptionalString(params.dataTime, BLUEPRINT_LIMITS.TIME_MAX),
    recordCount: Math.max(0, Math.min(1000, Math.trunc(params.recordCount))),
    records: sanitizeBatchRecords(params.records),
    pdfFilename: clampOptionalString(params.pdfFilename, BLUEPRINT_LIMITS.FILENAME_MAX),
    pdfSizeBytes: null as number | null,
    errorMessage: null as string | null,
    completedAt: clampOptionalString(params.completedAt, BLUEPRINT_LIMITS.TIME_MAX),
  };
}

export function buildBatchItemDataTimeUpdateData(dataTime: string, completedAt: string) {
  const safeDataTime = clampString(dataTime, BLUEPRINT_LIMITS.TIME_MAX);
  if (!safeDataTime) {
    throw new Error('請提供有效的資料取得時間');
  }
  const safeCompletedAt = clampOptionalString(completedAt, BLUEPRINT_LIMITS.TIME_MAX);
  return {
    dataTime: safeDataTime,
    completedAt: safeCompletedAt,
  };
}

export function buildBatchItemErrorData(errorMessage: string, completedAt: string) {
  return {
    state: 'failed' as const,
    queryStatus: 'error' as const,
    vendorStatusText: null as string | null,
    dataTime: null as string | null,
    recordCount: 0,
    records: [] as PccRejectedRecord[],
    pdfFilename: null as string | null,
    pdfSizeBytes: null as number | null,
    errorMessage: clampOptionalString(errorMessage, BLUEPRINT_LIMITS.ERROR_MAX),
    completedAt: clampOptionalString(completedAt, BLUEPRINT_LIMITS.TIME_MAX),
  };
}

export function buildBatchItemStateForClient(
  item: Omit<BatchItemResult, 'vendorId'> & { vendorId: string }
): BatchItemResult {
  return {
    ...item,
    records: sanitizeBatchRecords(item.records),
  };
}
