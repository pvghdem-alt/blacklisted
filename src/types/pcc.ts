export type VendorQueryStatus = 'unqueried' | 'clean' | 'rejected' | 'error';

export interface Vendor {
  id: string;
  taxId: string;
  name: string;
  noTaxId: boolean;
  category: string;
  note: string;
  createdAt: string;
  updatedAt: string;
  lastCheckedAt: string | null;
  lastMinguoTime: string | null;
  lastStatus: VendorQueryStatus;
  lastRecordCount: number | null;
  lastVendorStatusText: string | null;
  lastTaxIdNote?: string | null;
  lastPdfBatchId: string | null;
  lastPdfFilename: string | null;
}

export interface PccRejectedRecord {
  index: string;
  suppNo: string;
  suppName: string;
  principal: string;
  factoryOwner: string;
  remark: string;
  orgName: string;
  effectiveDate: string;
  expiryDate: string;
}

export interface ParsedPccResult {
  taxId: string;
  name: string;
  noTaxId: boolean;
  vendorStatusText: string;
  taxIdNote?: string | null;
  dataTime: string;
  recordCount: number;
  isRejected: boolean;
  records: PccRejectedRecord[];
}

export type BatchItemState = 'pending' | 'querying' | 'generating_pdf' | 'completed' | 'failed';

export interface BatchItemResult {
  vendorId: string;
  taxId: string;
  name: string;
  noTaxId: boolean;
  state: BatchItemState;
  queryStatus: VendorQueryStatus;
  vendorStatusText: string | null;
  taxIdNote?: string | null;
  dataTime: string | null;
  recordCount: number;
  records: PccRejectedRecord[];
  pdfFilename: string | null;
  pdfSizeBytes: number | null;
  errorMessage: string | null;
  completedAt: string | null;
}

export interface BatchJob {
  batchId: string;
  createdAt: string;
  finishedAt: string | null;
  status: 'running' | 'completed' | 'partial_error';
  totalCount: number;
  completedCount: number;
  cleanCount: number;
  rejectedCount: number;
  errorCount: number;
  items: BatchItemResult[];
}
