import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FolderArchive,
  Loader2,
  Pencil,
  Play,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { BatchHistoryView } from './components/BatchHistoryView.tsx';
import { BatchProgressPanel } from './components/BatchProgressPanel.tsx';
import { BulkImportModal } from './components/BulkImportModal.tsx';
import { PdfPreviewModal, batchItemToParsedResult } from './components/PdfPreviewModal.tsx';
import { StatusLabel } from './components/StatusLabel.tsx';
import { VendorModal } from './components/VendorModal.tsx';
import { useFirebaseWorkspace } from './contexts/FirebaseContext.tsx';
import {
  bulkDeleteVendorDocs,
  bulkImportVendorDocs,
  createBatchDocs,
  createVendorDoc,
  deleteBatchAndItems,
  deleteVendorDoc,
  fetchBatchItems,
  fetchSingleBatchItem,
  markBatchItemQuerying,
  saveBatchItemFailure,
  saveBatchItemSuccess,
  subscribeBatches,
  subscribeVendors,
  updateVendorDoc,
} from './services/firestoreService.ts';
import type {
  BatchItemResult,
  BatchJob,
  ParsedPccResult,
  Vendor,
  VendorQueryStatus,
} from './types/pcc.ts';
import { ApiClientError, apiDownloadFile, apiFetchJson } from './utils/apiClient.ts';
import {
  AUTO_REFRESH_INTERVAL_MS,
  isRefreshDue,
  shouldDeferAutoRefresh,
} from './utils/autoRefresh.ts';
import {
  formatMinguoDateTime,
  hasDisplayVendorStatus,
  parseBulkVendorText,
  sanitizePdfFilename,
} from './utils/pccParser.ts';

type ActiveTab = 'directory' | 'history';
type StatusFilter = 'all' | VendorQueryStatus;

function makeClientBatchId(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const datePart = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(
    now.getHours()
  )}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const rand = Math.random().toString(36).slice(2, 8);
  return `${datePart}_${rand}`;
}

function makeUniqueFilename(baseFilename: string, usedNames: Set<string>): string {
  if (!usedNames.has(baseFilename)) {
    usedNames.add(baseFilename);
    return baseFilename;
  }
  const extIdx = baseFilename.lastIndexOf('.pdf');
  const stem = extIdx >= 0 ? baseFilename.slice(0, extIdx) : baseFilename;
  let counter = 2;
  while (usedNames.has(`${stem}_${counter}.pdf`)) {
    counter++;
  }
  const next = `${stem}_${counter}.pdf`;
  usedNames.add(next);
  return next;
}

export default function App() {
  const { workspaceReady, initError } = useFirebaseWorkspace();

  const [activeTab, setActiveTab] = useState<ActiveTab>('directory');
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [loadingVendors, setLoadingVendors] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  const [vendorModalOpen, setVendorModalOpen] = useState(false);
  const [editingVendor, setEditingVendor] = useState<Vendor | null>(null);
  const [bulkImportOpen, setBulkImportOpen] = useState(false);

  const [activeBatch, setActiveBatch] = useState<BatchJob | null>(null);
  const [batches, setBatches] = useState<BatchJob[]>([]);
  const [loadingBatches, setLoadingBatches] = useState(false);
  const [batchItemsMap, setBatchItemsMap] = useState<Record<string, BatchItemResult[]>>({});
  const [loadingItemsMap, setLoadingItemsMap] = useState<Record<string, boolean>>({});

  const [previewItem, setPreviewItem] = useState<BatchItemResult | null>(null);

  const [bannerMessage, setBannerMessage] = useState<{
    type: 'success' | 'error';
    text: string;
    needsReload?: boolean;
    previewItem?: BatchItemResult;
  } | null>(null);

  const isBatchRunning = activeBatch?.status === 'running';
  const hasOpenModal = vendorModalOpen || bulkImportOpen || Boolean(previewItem);
  const [pendingAutoRefresh, setPendingAutoRefresh] = useState(false);
  const refreshGuardRef = useRef({ isBatchRunning: false, hasOpenModal: false });
  refreshGuardRef.current = { isBatchRunning, hasOpenModal };

  useEffect(() => {
    const startedAt = Date.now();
    const attemptReload = () => {
      if (shouldDeferAutoRefresh(refreshGuardRef.current)) {
        setPendingAutoRefresh(true);
        void fetch('/api/health', { cache: 'no-store' }).catch(() => {});
        return;
      }
      window.location.reload();
    };

    const timerId = window.setTimeout(attemptReload, AUTO_REFRESH_INTERVAL_MS);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible' && isRefreshDue(startedAt, Date.now())) {
        attemptReload();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.clearTimeout(timerId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  useEffect(() => {
    if (!pendingAutoRefresh) return;
    if (!shouldDeferAutoRefresh({ isBatchRunning, hasOpenModal })) {
      window.location.reload();
    }
  }, [pendingAutoRefresh, isBatchRunning, hasOpenModal]);

  useEffect(() => {
    if (!workspaceReady) return;

    setLoadingVendors(true);
    setLoadingBatches(true);
    setLoadError(null);

    const unsubVendors = subscribeVendors(
      (list) => {
        setVendors(list);
        setLoadingVendors(false);
      },
      (err) => {
        setLoadError(err.message);
        setLoadingVendors(false);
      }
    );

    const unsubBatches = subscribeBatches(
      (list) => {
        setBatches(list);
        setLoadingBatches(false);
      },
      () => {
        setLoadingBatches(false);
      }
    );

    return () => {
      unsubVendors();
      unsubBatches();
    };
  }, [workspaceReady]);

  const handleLoadBatchItems = useCallback(
    async (batchId: string): Promise<BatchItemResult[]> => {
      if (batchItemsMap[batchId]) {
        return batchItemsMap[batchId];
      }
      setLoadingItemsMap((prev) => ({ ...prev, [batchId]: true }));
      try {
        const items = await fetchBatchItems(batchId);
        setBatchItemsMap((prev) => ({ ...prev, [batchId]: items }));
        return items;
      } catch (err) {
        setBannerMessage({
          type: 'error',
          text: err instanceof Error ? err.message : '無法讀取批次明細資料',
        });
        return [];
      } finally {
        setLoadingItemsMap((prev) => ({ ...prev, [batchId]: false }));
      }
    },
    [batchItemsMap]
  );

  const filteredVendors = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return vendors.filter((v) => {
      if (statusFilter !== 'all' && v.lastStatus !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        v.name.toLowerCase().includes(q) ||
        v.taxId.toLowerCase().includes(q) ||
        v.category.toLowerCase().includes(q) ||
        v.note.toLowerCase().includes(q)
      );
    });
  }, [vendors, searchQuery, statusFilter]);

  const allFilteredSelected =
    filteredVendors.length > 0 && filteredVendors.every((v) => selectedIds.has(v.id));

  const toggleSelectAllFiltered = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        for (const v of filteredVendors) next.delete(v.id);
      } else {
        for (const v of filteredVendors) next.add(v.id);
      }
      return next;
    });
  };

  const toggleVendor = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const executeDownloadPdfItem = useCallback(async (item: BatchItemResult) => {
    if (!item.pdfFilename) return;
    const printedAtMinguo = item.completedAt
      ? formatMinguoDateTime(new Date(item.completedAt))
      : formatMinguoDateTime();
    await apiDownloadFile('/api/pcc/pdf', item.pdfFilename, 'pdf', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        result: batchItemToParsedResult(item),
        printedAtMinguo,
        filename: item.pdfFilename,
      }),
    });
  }, []);

  const handleSaveVendor = async (payload: {
    id?: string;
    taxId: string;
    name: string;
    noTaxId: boolean;
    category: string;
    note: string;
    lastMinguoTime?: string | null;
    regeneratePdf?: boolean;
  }) => {
    const isEdit = Boolean(payload.id);

    if (isEdit) {
      const targetVendor = vendors.find((v) => v.id === payload.id) ?? editingVendor;
      const lastPdfBatchId = targetVendor?.lastPdfBatchId ?? null;
      const timeChanged =
        payload.lastMinguoTime !== undefined &&
        payload.lastMinguoTime !== (targetVendor?.lastMinguoTime ?? null);
      const syncBatchItemTime = Boolean(
        lastPdfBatchId && (payload.regeneratePdf || timeChanged)
      );

      const updatedItem = await updateVendorDoc(payload.id!, {
        taxId: payload.taxId,
        name: payload.name,
        noTaxId: payload.noTaxId,
        category: payload.category,
        note: payload.note,
        ...(payload.lastMinguoTime !== undefined
          ? { lastMinguoTime: payload.lastMinguoTime }
          : {}),
        lastPdfBatchId,
        syncBatchItemTime,
      });

      if (updatedItem && lastPdfBatchId) {
        setBatchItemsMap((prev) => {
          const list = prev[lastPdfBatchId];
          if (!list) return prev;
          return {
            ...prev,
            [lastPdfBatchId]: list.map((item) =>
              item.vendorId === updatedItem.vendorId ? updatedItem : item
            ),
          };
        });
        setActiveBatch((prev) => {
          if (!prev || prev.batchId !== lastPdfBatchId) return prev;
          return {
            ...prev,
            items: prev.items.map((item) =>
              item.vendorId === updatedItem.vendorId ? updatedItem : item
            ),
          };
        });
      }

      if (payload.regeneratePdf) {
        if (!updatedItem) {
          throw new Error('找不到該廠商的查詢存檔明細（可能已被刪除），請重新執行一次查詢。');
        }
        await executeDownloadPdfItem(updatedItem);
        setBannerMessage({
          type: 'success',
          text: `已將「${payload.name}」資料取得時間修正為 ${updatedItem.dataTime}，並重新產出 PDF`,
          previewItem: updatedItem,
        });
        return;
      }
    } else {
      const newId = await createVendorDoc(vendors, payload);
      setSelectedIds((prev) => new Set(prev).add(newId));
    }

    setBannerMessage({
      type: 'success',
      text: isEdit ? `已更新「${payload.name}」資料` : `已加入「${payload.name}」並自動勾選`,
    });
  };

  const handleBulkImport = async (text: string) => {
    const parsed = parseBulkVendorText(text);
    if (parsed.valid.length === 0) {
      throw new Error('沒有符合格式的有效廠商資料');
    }

    const result = await bulkImportVendorDocs(vendors, parsed.valid);
    if (result.addedIds.length > 0) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const id of result.addedIds) next.add(id);
        return next;
      });
    }

    setBannerMessage({
      type: 'success',
      text: `成功匯入 ${result.addedCount} 筆廠商${
        result.skippedDuplicateCount ? `（略過重複 ${result.skippedDuplicateCount} 筆）` : ''
      }`,
    });
    return {
      addedCount: result.addedCount,
      skippedDuplicateCount: result.skippedDuplicateCount,
    };
  };

  const handleDeleteVendor = async (vendor: Vendor) => {
    try {
      await deleteVendorDoc(vendor.id);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(vendor.id);
        return next;
      });
      setBannerMessage({ type: 'success', text: `已從名冊移除「${vendor.name}」` });
    } catch (err) {
      setBannerMessage({
        type: 'error',
        text: err instanceof Error ? err.message : `刪除「${vendor.name}」失敗`,
      });
    }
  };

  const handleBulkDelete = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    try {
      await bulkDeleteVendorDocs(ids);
      setSelectedIds(new Set());
      setBannerMessage({ type: 'success', text: `已刪除所選 ${ids.length} 筆廠商資料` });
    } catch (err) {
      setBannerMessage({
        type: 'error',
        text: err instanceof Error ? err.message : '批次刪除失敗',
      });
    }
  };

  const handleDownloadPdfItem = useCallback(
    async (item: BatchItemResult) => {
      try {
        await executeDownloadPdfItem(item);
      } catch (err) {
        setBannerMessage({
          type: 'error',
          text: err instanceof Error ? err.message : '下載 PDF 失敗，請稍後再試',
          needsReload: err instanceof ApiClientError && err.code === 'AUTH_EXPIRED',
        });
      }
    },
    [executeDownloadPdfItem]
  );

  const handleDownloadZip = useCallback(async (batchId: string, items: BatchItemResult[]) => {
    const ready = items.filter((item) => Boolean(item.pdfFilename));
    if (ready.length === 0) {
      setBannerMessage({ type: 'error', text: '此批次尚未有可下載的 PDF 檔案' });
      return;
    }

    try {
      await apiDownloadFile('/api/pcc/zip', `拒絕往來廠商查詢結果_${batchId}.zip`, 'zip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          batchId,
          items: ready.map((item) => ({
            result: batchItemToParsedResult(item),
            printedAtMinguo: item.completedAt
              ? formatMinguoDateTime(new Date(item.completedAt))
              : formatMinguoDateTime(),
            filename: item.pdfFilename,
          })),
        }),
      });
    } catch (err) {
      setBannerMessage({
        type: 'error',
        text: err instanceof Error ? err.message : '打包 ZIP 失敗，請稍後再試',
        needsReload: err instanceof ApiClientError && err.code === 'AUTH_EXPIRED',
      });
    }
  }, []);

  const resolveVendorLatestItem = useCallback(
    async (vendor: Vendor): Promise<BatchItemResult | null> => {
      if (!vendor.lastPdfBatchId || !vendor.lastPdfFilename) return null;
      const cachedList = batchItemsMap[vendor.lastPdfBatchId];
      const cached = cachedList?.find((i) => i.vendorId === vendor.id);
      if (cached) return cached;
      if (activeBatch?.batchId === vendor.lastPdfBatchId) {
        const activeFound = activeBatch.items.find((i) => i.vendorId === vendor.id);
        if (activeFound) return activeFound;
      }
      return fetchSingleBatchItem(vendor.lastPdfBatchId, vendor.id);
    },
    [batchItemsMap, activeBatch]
  );

  const handleVendorRowPreview = async (vendor: Vendor) => {
    try {
      const item = await resolveVendorLatestItem(vendor);
      if (!item) {
        setBannerMessage({ type: 'error', text: '找不到該次查詢明細，請重新執行查詢' });
        return;
      }
      setPreviewItem(item);
    } catch (err) {
      setBannerMessage({
        type: 'error',
        text: err instanceof Error ? err.message : '無法讀取預覽資料',
      });
    }
  };

  const handleVendorRowDownload = async (vendor: Vendor) => {
    try {
      const item = await resolveVendorLatestItem(vendor);
      if (!item) {
        setBannerMessage({ type: 'error', text: '找不到該次查詢明細，請重新執行查詢' });
        return;
      }
      await handleDownloadPdfItem(item);
    } catch (err) {
      setBannerMessage({
        type: 'error',
        text: err instanceof Error ? err.message : '無法下載 PDF',
      });
    }
  };

  const startBatchQuery = async (vendorIds: string[]) => {
    if (vendorIds.length === 0) {
      setBannerMessage({ type: 'error', text: '請先勾選至少一家廠商再執行查詢' });
      return;
    }

    const vendorMap = new Map(vendors.map((v) => [v.id, v]));
    const selectedVendors = vendorIds
      .map((id) => vendorMap.get(id))
      .filter((v): v is Vendor => Boolean(v));

    if (selectedVendors.length === 0) {
      setBannerMessage({ type: 'error', text: '找不到已勾選的廠商資料' });
      return;
    }

    if (selectedVendors.length > 100) {
      setBannerMessage({ type: 'error', text: '單次批次查詢最多支援 100 家廠商' });
      return;
    }

    setBannerMessage(null);
    setActiveTab('directory');

    const batchId = makeClientBatchId();
    const initialItems: BatchItemResult[] = selectedVendors.map((v) => ({
      vendorId: v.id,
      taxId: v.taxId,
      name: v.name,
      noTaxId: v.noTaxId,
      state: 'pending',
      queryStatus: 'unqueried',
      vendorStatusText: null,
      dataTime: null,
      recordCount: 0,
      records: [],
      pdfFilename: null,
      pdfSizeBytes: null,
      errorMessage: null,
      completedAt: null,
    }));

    const localBatch: BatchJob = {
      batchId,
      createdAt: new Date().toISOString(),
      finishedAt: null,
      status: 'running',
      totalCount: initialItems.length,
      completedCount: 0,
      cleanCount: 0,
      rejectedCount: 0,
      errorCount: 0,
      items: initialItems,
    };

    setActiveBatch(localBatch);

    try {
      await createBatchDocs(batchId, selectedVendors);
    } catch (err) {
      setActiveBatch(null);
      setBannerMessage({
        type: 'error',
        text: err instanceof Error ? err.message : '建立批次查詢作業失敗',
      });
      return;
    }

    const usedNames = new Set<string>();
    const workingItems = initialItems.map((i) => ({ ...i }));
    let completedCount = 0;
    let cleanCount = 0;
    let rejectedCount = 0;
    let errorCount = 0;

    for (let i = 0; i < workingItems.length; i++) {
      const current = workingItems[i];
      current.state = 'querying';
      setActiveBatch((prev) =>
        prev && prev.batchId === batchId
          ? { ...prev, items: workingItems.map((x) => ({ ...x })) }
          : prev
      );

      try {
        await markBatchItemQuerying(batchId, current.vendorId);

        const res = await apiFetchJson<{ result?: ParsedPccResult }>('/api/pcc/query', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            taxId: current.taxId,
            name: current.name,
            noTaxId: current.noTaxId,
          }),
        });

        if (!res.result) {
          throw new Error('採購網查詢回傳格式不完整');
        }

        const parsed = res.result;
        const queryStatus: 'clean' | 'rejected' = parsed.isRejected ? 'rejected' : 'clean';
        const rawFilename = sanitizePdfFilename(
          parsed.taxId || current.taxId,
          parsed.name || current.name,
          current.noTaxId
        );
        const uniqueFilename = makeUniqueFilename(rawFilename, usedNames);
        const completedAt = new Date().toISOString();

        completedCount += 1;
        if (queryStatus === 'rejected') {
          rejectedCount += 1;
        } else {
          cleanCount += 1;
        }

        const isLast = i === workingItems.length - 1;
        const finalStatus = isLast ? (errorCount > 0 ? 'partial_error' : 'completed') : undefined;
        const finishedAt = isLast ? completedAt : undefined;

        await saveBatchItemSuccess({
          batchId,
          vendorId: current.vendorId,
          itemSuccess: {
            queryStatus,
            vendorStatusText: parsed.vendorStatusText,
            taxIdNote: parsed.taxIdNote ?? null,
            dataTime: parsed.dataTime,
            recordCount: parsed.recordCount,
            records: parsed.records,
            pdfFilename: uniqueFilename,
            completedAt,
          },
          vendorResult: {
            lastStatus: queryStatus,
            lastMinguoTime: parsed.dataTime,
            lastRecordCount: parsed.recordCount,
            lastVendorStatusText: parsed.vendorStatusText || null,
            lastTaxIdNote: parsed.taxIdNote ?? null,
            lastPdfBatchId: batchId,
            lastPdfFilename: uniqueFilename,
            lastCheckedAt: completedAt,
          },
          batchCounters: { completedCount, cleanCount, rejectedCount, errorCount },
          finalStatus,
          finishedAt,
        });

        current.state = 'completed';
        current.queryStatus = queryStatus;
        current.vendorStatusText = parsed.vendorStatusText || null;
        current.taxIdNote = parsed.taxIdNote ?? null;
        current.dataTime = parsed.dataTime;
        current.recordCount = parsed.recordCount;
        current.records = parsed.records;
        current.pdfFilename = uniqueFilename;
        current.completedAt = completedAt;
      } catch (err) {
        const message = err instanceof Error ? err.message : '查詢或儲存失敗';
        const completedAt = new Date().toISOString();
        completedCount += 1;
        errorCount += 1;

        const isLast = i === workingItems.length - 1;
        const finalStatus = isLast ? 'partial_error' : undefined;
        const finishedAt = isLast ? completedAt : undefined;

        try {
          await saveBatchItemFailure({
            batchId,
            vendorId: current.vendorId,
            errorMessage: message,
            completedAt,
            batchCounters: { completedCount, cleanCount, rejectedCount, errorCount },
            finalStatus,
            finishedAt,
          });
        } catch {
          // surface error in row state even if Firestore write failed
        }

        current.state = 'failed';
        current.queryStatus = 'error';
        current.errorMessage = message;
        current.completedAt = completedAt;
      }

      const isLast = i === workingItems.length - 1;
      const nextStatus: BatchJob['status'] = isLast
        ? errorCount > 0
          ? 'partial_error'
          : 'completed'
        : 'running';

      setActiveBatch((prev) =>
        prev && prev.batchId === batchId
          ? {
              ...prev,
              status: nextStatus,
              finishedAt: isLast ? new Date().toISOString() : null,
              completedCount,
              cleanCount,
              rejectedCount,
              errorCount,
              items: workingItems.map((x) => ({ ...x })),
            }
          : prev
      );

      if (i < workingItems.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, 350));
      }
    }

    setBatchItemsMap((prev) => ({
      ...prev,
      [batchId]: workingItems.map((x) => ({ ...x })),
    }));
  };

  const handleDeleteBatch = async (batchId: string) => {
    try {
      await deleteBatchAndItems(batchId);
      if (activeBatch?.batchId === batchId) {
        setActiveBatch(null);
      }
      setBatchItemsMap((prev) => {
        const next = { ...prev };
        delete next[batchId];
        return next;
      });
    } catch (err) {
      setBannerMessage({
        type: 'error',
        text: err instanceof Error ? err.message : '刪除查詢紀錄失敗',
      });
    }
  };

  const handleExportCsv = () => {
    const rows = [
      ['統一編號', '廠商名稱', '分類', '備註', '最近查詢狀態', '資料取得時間'],
      ...vendors.map((v) => [
        v.noTaxId ? '無統編' : v.taxId,
        v.name,
        v.category,
        v.note,
        v.lastStatus === 'clean'
          ? '無拒絕往來紀錄'
          : v.lastStatus === 'rejected'
          ? `列管中(${v.lastRecordCount ?? 1}筆)`
          : v.lastStatus === 'error'
          ? '查詢失敗'
          : '尚未查詢',
        v.lastMinguoTime ?? '',
      ]),
    ];
    const csv =
      '\uFEFF' + rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = '廠商名冊與查核紀錄.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!workspaceReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-lg p-6 text-center space-y-3">
          {initError ? (
            <>
              <p className="text-sm text-red-700 break-words">{initError}</p>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-3 py-1.5 text-xs font-medium text-white bg-blue-800 rounded-md hover:bg-blue-900"
              >
                重新整理
              </button>
            </>
          ) : (
            <div className="flex items-center justify-center gap-2 text-sm text-slate-600">
              <Loader2 className="w-4 h-4 animate-spin text-blue-800" aria-hidden="true" />
              <span>正在連線 Firebase 廠商名冊...</span>
            </div>
          )}
        </div>
      </div>
    );
  }

  const rejectedCount = vendors.filter((v) => v.lastStatus === 'rejected').length;

  return (
    <div className="min-h-screen flex flex-col xl:flex-row bg-slate-50 text-slate-900">
      {/* Sidebar */}
      <aside className="w-full xl:w-60 shrink-0 bg-white border-b xl:border-b-0 xl:border-r border-slate-200 flex flex-col justify-between">
        <div>
          <div className="px-5 py-4 border-b border-slate-200">
            <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
              採購合規查詢台
            </span>
          </div>

          <nav className="p-3 flex xl:flex-col gap-1 overflow-x-auto" aria-label="主要功能導覽">
            <button
              type="button"
              onClick={() => setActiveTab('directory')}
              className={`xl:w-full flex items-center justify-between gap-2 px-3 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                activeTab === 'directory'
                  ? 'bg-blue-50 text-blue-900'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <span className="inline-flex items-center gap-2">
                <Building2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>廠商名冊與批次查詢</span>
              </span>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {vendors.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className={`xl:w-full flex items-center justify-between gap-2 px-3 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                activeTab === 'history'
                  ? 'bg-blue-50 text-blue-900'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <span className="inline-flex items-center gap-2">
                <FolderArchive className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>查詢紀錄與 PDF 存檔</span>
              </span>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {batches.length}
              </span>
            </button>
          </nav>

          <div className="hidden xl:block px-5 py-4 mt-2 border-t border-slate-100 space-y-3 text-xs text-slate-600">
            <div className="flex items-center justify-between">
              <span>已勾選待查詢</span>
              <span className="font-mono tabular-nums font-semibold text-slate-900">
                {selectedIds.size} 家
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span>已建檔廠商總數</span>
              <span className="font-mono tabular-nums font-semibold text-slate-900">
                {vendors.length} 家
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span>曾查得列管廠商</span>
              <span
                className={`font-mono tabular-nums font-semibold ${
                  rejectedCount > 0 ? 'text-red-700' : 'text-slate-900'
                }`}
              >
                {rejectedCount} 家
              </span>
            </div>
          </div>
        </div>

        <div className="hidden xl:block p-4 border-t border-slate-200 text-xs text-slate-500 space-y-2">
          <a
            href="https://web.pcc.gov.tw/vms/rvlm/rvlmPublicSearch/indexSearchRvlmPublic"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-slate-600 hover:text-blue-800 transition-colors"
          >
            <span>開啟採購網原始查詢頁</span>
            <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          </a>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Header */}
        <header className="bg-white border-b border-slate-200 px-6 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-base font-semibold text-slate-900 truncate">
              {activeTab === 'directory'
                ? '拒絕往來廠商名冊與批次 PDF 產出'
                : '批次查詢紀錄與 PDF 存檔庫'}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {activeTab === 'directory'
                ? '廠商名冊已同步至 Firebase 雲端資料庫；勾選廠商點擊查詢，即可產生官方格式 PDF。'
                : '檢視雲端保存的歷次批次查核結果，可即時預覽單家 PDF 或打包下載整批 ZIP。'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => {
                setEditingVendor(null);
                setVendorModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>新增廠商</span>
            </button>

            <button
              type="button"
              onClick={() => setBulkImportOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span>批次匯入</span>
            </button>

            <button
              type="button"
              disabled={selectedIds.size === 0 || isBatchRunning}
              onClick={() => void startBatchQuery(Array.from(selectedIds))}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap tabular-nums"
            >
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {isBatchRunning
                  ? '批次查詢執行中...'
                  : `查詢已選並產出 PDF (${selectedIds.size})`}
              </span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 space-y-5 max-w-[1360px] w-full mx-auto">
          {bannerMessage && (
            <div
              role="status"
              className={`px-4 py-3 text-sm border rounded-md flex flex-wrap items-center justify-between gap-3 ${
                bannerMessage.type === 'error'
                  ? 'bg-red-50 border-red-200 text-red-800'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
              }`}
            >
              <span>{bannerMessage.text}</span>
              <div className="flex items-center gap-3 shrink-0">
                {bannerMessage.previewItem && (
                  <button
                    type="button"
                    onClick={() => setPreviewItem(bannerMessage.previewItem!)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-900 bg-white border border-emerald-300 rounded hover:bg-emerald-100 transition-colors"
                  >
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>預覽更新版 PDF</span>
                  </button>
                )}
                {bannerMessage.needsReload && (
                  <button
                    type="button"
                    onClick={() => window.location.reload()}
                    className="px-2.5 py-1 text-xs font-medium text-white bg-red-700 rounded hover:bg-red-800 transition-colors"
                  >
                    重新整理頁面
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setBannerMessage(null)}
                  className="text-xs underline underline-offset-2 shrink-0"
                >
                  關閉
                </button>
              </div>
            </div>
          )}

          {activeTab === 'directory' ? (
            <>
              <BatchProgressPanel
                batch={activeBatch}
                onDismiss={() => setActiveBatch(null)}
                onPreviewPdf={(item) => setPreviewItem(item)}
                onDownloadPdf={handleDownloadPdfItem}
                onDownloadZip={handleDownloadZip}
              />

              {/* Filter & Batch Toolbar */}
              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[240px]">
                    <div className="relative w-full sm:w-64">
                      <Search
                        className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        type="search"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        aria-label="搜尋統一編號或廠商名稱"
                        placeholder="搜尋統編、廠商名稱或分類..."
                        className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                      />
                    </div>

                    <div
                      className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-md"
                      role="group"
                      aria-label="依查詢狀態篩選"
                    >
                      {(
                        [
                          { id: 'all', label: '全部' },
                          { id: 'unqueried', label: '未查詢' },
                          { id: 'clean', label: '無紀錄' },
                          { id: 'rejected', label: '列管中' },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setStatusFilter(tab.id)}
                          className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                            statusFilter === tab.id
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {selectedIds.size > 0 && (
                      <button
                        type="button"
                        onClick={() => void handleBulkDelete()}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-md hover:bg-red-100 transition-colors whitespace-nowrap"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span className="tabular-nums">刪除已選 ({selectedIds.size})</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={handleExportCsv}
                      disabled={vendors.length === 0}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>匯出名冊 CSV</span>
                    </button>
                  </div>
                </div>

                {/* Vendor Table */}
                {loadingVendors ? (
                  <div className="p-6 space-y-3">
                    <div className="h-10 bg-slate-100 rounded animate-pulse" />
                    <div className="h-10 bg-slate-100 rounded animate-pulse" />
                    <div className="h-10 bg-slate-100 rounded animate-pulse" />
                  </div>
                ) : loadError ? (
                  <div className="p-8 text-center text-sm text-red-700 space-y-2">
                    <p>{loadError}</p>
                    <button
                      type="button"
                      onClick={() => window.location.reload()}
                      className="mt-3 px-3 py-1.5 text-xs font-medium text-white bg-blue-800 rounded-md"
                    >
                      重新整理
                    </button>
                  </div>
                ) : filteredVendors.length === 0 ? (
                  <div className="p-12 text-center">
                    <p className="text-sm font-medium text-slate-700">
                      {vendors.length === 0 ? '尚未建立任何廠商資料' : '找不到符合篩選條件的廠商'}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {vendors.length === 0
                        ? '點擊右上角「新增廠商」或「批次匯入」開始建立常用廠商名冊。'
                        : '請嘗試清除搜尋關鍵字或切換狀態篩選條件。'}
                    </p>
                    {vendors.length === 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingVendor(null);
                          setVendorModalOpen(true);
                        }}
                        className="mt-4 px-4 py-2 text-xs font-medium text-white bg-blue-800 rounded-md hover:bg-blue-900"
                      >
                        新增第一家廠商
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm" data-testid="vendor-table">
                      <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                        <tr>
                          <th className="w-10 px-4 py-2.5">
                            <input
                              type="checkbox"
                              checked={allFilteredSelected}
                              onChange={toggleSelectAllFiltered}
                              aria-label="全選目前顯示廠商"
                              className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600 cursor-pointer"
                            />
                          </th>
                          <th className="px-3 py-2.5 font-medium whitespace-nowrap">統一編號</th>
                          <th className="px-3 py-2.5 font-medium">廠商名稱與備註</th>
                          <th className="px-3 py-2.5 font-medium whitespace-nowrap">最近查詢結果</th>
                          <th className="px-3 py-2.5 font-medium whitespace-nowrap">資料取得時間</th>
                          <th className="px-4 py-2.5 font-medium text-right whitespace-nowrap">操作</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredVendors.map((vendor) => {
                          const checked = selectedIds.has(vendor.id);
                          const hasPdf = Boolean(vendor.lastPdfBatchId && vendor.lastPdfFilename);
                          return (
                            <tr
                              key={vendor.id}
                              className={`transition-colors ${
                                checked ? 'bg-blue-50/40' : 'hover:bg-slate-50/70'
                              }`}
                            >
                              <td className="px-4 py-2.5 align-middle">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleVendor(vendor.id)}
                                  aria-label={`選取 ${vendor.name}`}
                                  className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600 cursor-pointer"
                                />
                              </td>

                              <td className="px-3 py-2.5 font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                                {vendor.noTaxId || !vendor.taxId ? '無統編' : vendor.taxId}
                              </td>

                              <td className="px-3 py-2.5 min-w-[220px]">
                                <div className="font-medium text-slate-900 text-sm">
                                  {vendor.name}
                                </div>
                                {(() => {
                                  const statusBadgeText = hasDisplayVendorStatus(vendor.lastVendorStatusText)
                                    ? `現況：${vendor.lastVendorStatusText}`
                                    : vendor.lastTaxIdNote === '公司登記或商業登記查無登記資料'
                                    ? vendor.lastTaxIdNote
                                    : '';
                                  if (!vendor.category && !vendor.note && !statusBadgeText) {
                                    return null;
                                  }
                                  return (
                                    <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5">
                                      {vendor.category && <span>{vendor.category}</span>}
                                      {vendor.category && (vendor.note || statusBadgeText) && (
                                        <span aria-hidden="true">·</span>
                                      )}
                                      {vendor.note && <span>{vendor.note}</span>}
                                      {vendor.note && statusBadgeText && (
                                        <span aria-hidden="true">·</span>
                                      )}
                                      {statusBadgeText && <span>{statusBadgeText}</span>}
                                    </div>
                                  );
                                })()}
                              </td>

                              <td className="px-3 py-2.5 whitespace-nowrap">
                                <StatusLabel
                                  status={vendor.lastStatus}
                                  recordCount={vendor.lastRecordCount}
                                />
                              </td>

                              <td className="px-3 py-2.5 font-mono text-xs tabular-nums text-slate-500 whitespace-nowrap">
                                {vendor.lastMinguoTime ?? '—'}
                              </td>

                              <td className="px-4 py-2.5 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={isBatchRunning}
                                    onClick={() => void startBatchQuery([vendor.id])}
                                    aria-label={`單筆查詢 ${vendor.name}`}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 rounded hover:bg-blue-100 disabled:opacity-50 transition-colors"
                                  >
                                    <Play className="w-3 h-3" aria-hidden="true" />
                                    <span>查詢</span>
                                  </button>

                                  {hasPdf && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => void handleVendorRowPreview(vendor)}
                                        aria-label={`預覽 ${vendor.name} 最新 PDF`}
                                        className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors"
                                      >
                                        <Eye className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => void handleVendorRowDownload(vendor)}
                                        aria-label={`下載 ${vendor.name} 最新 PDF`}
                                        className="p-1.5 text-slate-600 hover:text-blue-800 hover:bg-blue-50 rounded transition-colors"
                                      >
                                        <Download className="w-3.5 h-3.5" />
                                      </button>
                                    </>
                                  )}

                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingVendor(vendor);
                                      setVendorModalOpen(true);
                                    }}
                                    aria-label={`編輯 ${vendor.name}`}
                                    className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteVendor(vendor)}
                                    aria-label={`刪除 ${vendor.name}`}
                                    className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          ) : (
            <BatchHistoryView
              batches={batches}
              batchItemsMap={batchItemsMap}
              loadingItemsMap={loadingItemsMap}
              loading={loadingBatches}
              onLoadBatchItems={handleLoadBatchItems}
              onPreviewPdf={(item) => setPreviewItem(item)}
              onDownloadPdf={handleDownloadPdfItem}
              onDownloadZip={handleDownloadZip}
              onDeleteBatch={handleDeleteBatch}
              onSwitchToDirectory={() => setActiveTab('directory')}
            />
          )}
        </main>
      </div>

      <VendorModal
        open={vendorModalOpen}
        editingVendor={editingVendor}
        onClose={() => {
          setVendorModalOpen(false);
          setEditingVendor(null);
        }}
        onSave={handleSaveVendor}
      />

      <BulkImportModal
        open={bulkImportOpen}
        onClose={() => setBulkImportOpen(false)}
        onImport={handleBulkImport}
      />

      <PdfPreviewModal
        open={Boolean(previewItem)}
        item={previewItem}
        onDownloadPdf={handleDownloadPdfItem}
        onClose={() => setPreviewItem(null)}
      />
    </div>
  );
}
