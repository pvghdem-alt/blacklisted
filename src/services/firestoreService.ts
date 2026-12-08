import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '../firebase.ts';
import type { BatchItemResult, BatchJob, Vendor, VendorQueryStatus } from '../types/pcc.ts';
import { OperationType, handleFirestoreError } from '../utils/firestoreErrors.ts';
import {
  BLUEPRINT_LIMITS,
  SEED_VENDORS,
  WORKSPACE_ID,
  buildBatchCreateData,
  buildBatchItemCreateData,
  buildBatchItemDataTimeUpdateData,
  buildBatchItemErrorData,
  buildBatchItemSuccessData,
  buildVendorCreateData,
  buildVendorEditData,
  buildVendorResultUpdateData,
  clampString,
} from '../utils/firestorePayloads.ts';

function toIsoString(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === 'string' && val) {
    return val;
  }
  return new Date().toISOString();
}

function mapVendorDoc(id: string, data: Record<string, unknown>): Vendor {
  return {
    id,
    taxId: typeof data.taxId === 'string' ? data.taxId : '',
    name: typeof data.name === 'string' ? data.name : '',
    noTaxId: Boolean(data.noTaxId),
    category: typeof data.category === 'string' ? data.category : '',
    note: typeof data.note === 'string' ? data.note : '',
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
    lastCheckedAt: typeof data.lastCheckedAt === 'string' ? data.lastCheckedAt : null,
    lastMinguoTime: typeof data.lastMinguoTime === 'string' ? data.lastMinguoTime : null,
    lastStatus: (data.lastStatus as VendorQueryStatus) || 'unqueried',
    lastRecordCount: typeof data.lastRecordCount === 'number' ? data.lastRecordCount : null,
    lastVendorStatusText:
      typeof data.lastVendorStatusText === 'string' ? data.lastVendorStatusText : null,
    lastTaxIdNote: typeof data.lastTaxIdNote === 'string' ? data.lastTaxIdNote : null,
    lastPdfBatchId: typeof data.lastPdfBatchId === 'string' ? data.lastPdfBatchId : null,
    lastPdfFilename: typeof data.lastPdfFilename === 'string' ? data.lastPdfFilename : null,
  };
}

function mapBatchItemDoc(data: Record<string, unknown>): BatchItemResult {
  return {
    vendorId: typeof data.vendorId === 'string' ? data.vendorId : '',
    taxId: typeof data.taxId === 'string' ? data.taxId : '',
    name: typeof data.name === 'string' ? data.name : '',
    noTaxId: Boolean(data.noTaxId),
    state: (data.state as BatchItemResult['state']) || 'pending',
    queryStatus: (data.queryStatus as VendorQueryStatus) || 'unqueried',
    vendorStatusText: typeof data.vendorStatusText === 'string' ? data.vendorStatusText : null,
    taxIdNote: typeof data.taxIdNote === 'string' ? data.taxIdNote : null,
    dataTime: typeof data.dataTime === 'string' ? data.dataTime : null,
    recordCount: typeof data.recordCount === 'number' ? data.recordCount : 0,
    records: Array.isArray(data.records) ? (data.records as BatchItemResult['records']) : [],
    pdfFilename: typeof data.pdfFilename === 'string' ? data.pdfFilename : null,
    pdfSizeBytes: typeof data.pdfSizeBytes === 'number' ? data.pdfSizeBytes : null,
    errorMessage: typeof data.errorMessage === 'string' ? data.errorMessage : null,
    completedAt: typeof data.completedAt === 'string' ? data.completedAt : null,
  };
}

function mapBatchDoc(batchId: string, data: Record<string, unknown>): BatchJob {
  return {
    batchId: typeof data.batchId === 'string' ? data.batchId : batchId,
    createdAt: toIsoString(data.createdAt),
    finishedAt: typeof data.finishedAt === 'string' ? data.finishedAt : null,
    status: (data.status as BatchJob['status']) || 'completed',
    totalCount: typeof data.totalCount === 'number' ? data.totalCount : 0,
    completedCount: typeof data.completedCount === 'number' ? data.completedCount : 0,
    cleanCount: typeof data.cleanCount === 'number' ? data.cleanCount : 0,
    rejectedCount: typeof data.rejectedCount === 'number' ? data.rejectedCount : 0,
    errorCount: typeof data.errorCount === 'number' ? data.errorCount : 0,
    items: [],
  };
}

export async function ensureWorkspaceSeeded(): Promise<void> {
  const configPath = 'config/workspace';
  const configRef = doc(db, 'config', 'workspace');
  let snap;
  try {
    snap = await getDoc(configRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, configPath);
  }

  if (!snap.exists()) {
    let existingVendorCount = 0;
    try {
      const existingSnap = await getDocs(
        query(collection(db, 'vendors'), where('workspaceId', '==', WORKSPACE_ID))
      );
      existingVendorCount = existingSnap.size;
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'vendors');
    }

    try {
      await setDoc(configRef, {
        seededDefaults: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, configPath);
    }

    if (existingVendorCount === 0) {
      try {
        const batch = writeBatch(db);
        for (const seed of SEED_VENDORS) {
          const vendorRef = doc(collection(db, 'vendors'));
          const payload = buildVendorCreateData(seed);
          batch.set(vendorRef, {
            ...payload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'vendors');
      }
    }
    return;
  }

  const data = snap.data() as { seededDefaults?: boolean };
  if (!data.seededDefaults) {
    try {
      const existingSnap = await getDocs(
        query(collection(db, 'vendors'), where('workspaceId', '==', WORKSPACE_ID))
      );
      if (existingSnap.empty) {
        const batch = writeBatch(db);
        for (const seed of SEED_VENDORS) {
          const vendorRef = doc(collection(db, 'vendors'));
          const payload = buildVendorCreateData(seed);
          batch.set(vendorRef, {
            ...payload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
      await updateDoc(configRef, {
        seededDefaults: true,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, configPath);
    }
  }
}

export function subscribeVendors(
  onData: (vendors: Vendor[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'vendors'), where('workspaceId', '==', WORKSPACE_ID));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) =>
        mapVendorDoc(d.id, d.data() as Record<string, unknown>)
      );
      list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      onData(list);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'vendors');
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function subscribeBatches(
  onData: (batches: BatchJob[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'batches'), where('workspaceId', '==', WORKSPACE_ID));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) =>
        mapBatchDoc(d.id, d.data() as Record<string, unknown>)
      );
      list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      onData(list);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'batches');
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function fetchBatchItems(batchId: string): Promise<BatchItemResult[]> {
  const path = `batches/${batchId}/items`;
  try {
    const q = query(
      collection(db, 'batches', batchId, 'items'),
      where('workspaceId', '==', WORKSPACE_ID),
      where('batchId', '==', batchId)
    );
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => mapBatchItemDoc(d.data() as Record<string, unknown>));
    items.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
    return items;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchSingleBatchItem(
  batchId: string,
  vendorId: string
): Promise<BatchItemResult | null> {
  const path = `batches/${batchId}/items/${vendorId}`;
  try {
    const snap = await getDoc(doc(db, 'batches', batchId, 'items', vendorId));
    if (!snap.exists()) return null;
    return mapBatchItemDoc(snap.data() as Record<string, unknown>);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function createVendorDoc(
  existingVendors: Vendor[],
  input: {
    taxId: string;
    name: string;
    noTaxId: boolean;
    category: string;
    note: string;
  }
): Promise<string> {
  const payload = buildVendorCreateData(input);
  const duplicate = existingVendors.find((v) =>
    payload.noTaxId
      ? v.noTaxId && v.name === payload.name
      : !v.noTaxId && v.taxId === payload.taxId && v.name === payload.name
  );
  if (duplicate) {
    throw new Error('此廠商（統編與名稱）已存在於名冊中');
  }

  const vendorRef = doc(collection(db, 'vendors'));
  try {
    await setDoc(vendorRef, {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return vendorRef.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `vendors/${vendorRef.id}`);
  }
}

export async function bulkImportVendorDocs(
  existingVendors: Vendor[],
  items: Array<{ taxId: string; name: string; category: string; noTaxId: boolean }>
): Promise<{ addedCount: number; skippedDuplicateCount: number; addedIds: string[] }> {
  const existingKeys = new Set(
    existingVendors.map((v) => `${v.noTaxId ? 'NONE' : v.taxId}::${v.name}`)
  );

  const toCreate: Array<{
    ref: ReturnType<typeof doc>;
    payload: ReturnType<typeof buildVendorCreateData>;
  }> = [];
  let skippedDuplicateCount = 0;

  for (const item of items) {
    const payload = buildVendorCreateData({
      taxId: item.taxId,
      name: item.name,
      noTaxId: item.noTaxId,
      category: item.category,
      note: '',
    });
    const key = `${payload.noTaxId ? 'NONE' : payload.taxId}::${payload.name}`;
    if (existingKeys.has(key)) {
      skippedDuplicateCount += 1;
      continue;
    }
    existingKeys.add(key);
    toCreate.push({ ref: doc(collection(db, 'vendors')), payload });
  }

  const addedIds: string[] = [];
  for (let i = 0; i < toCreate.length; i += 400) {
    const chunk = toCreate.slice(i, i + 400);
    const batch = writeBatch(db);
    for (const entry of chunk) {
      batch.set(entry.ref, {
        ...entry.payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      addedIds.push(entry.ref.id);
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'vendors');
    }
  }

  return {
    addedCount: addedIds.length,
    skippedDuplicateCount,
    addedIds,
  };
}

export async function updateVendorDoc(
  vendorId: string,
  input: {
    taxId: string;
    name: string;
    noTaxId: boolean;
    category: string;
    note: string;
    lastMinguoTime?: string | null;
    lastPdfBatchId?: string | null;
    syncBatchItemTime?: boolean;
  }
): Promise<BatchItemResult | null> {
  const payload = buildVendorEditData({
    taxId: input.taxId,
    name: input.name,
    noTaxId: input.noTaxId,
    category: input.category,
    note: input.note,
    ...(input.lastMinguoTime !== undefined ? { lastMinguoTime: input.lastMinguoTime } : {}),
  });
  const path = `vendors/${vendorId}`;
  const normalizedDataTime =
    'lastMinguoTime' in payload && typeof payload.lastMinguoTime === 'string'
      ? payload.lastMinguoTime
      : null;

  if (input.syncBatchItemTime && input.lastPdfBatchId && normalizedDataTime) {
    const itemRef = doc(db, 'batches', input.lastPdfBatchId, 'items', vendorId);
    const itemPath = `batches/${input.lastPdfBatchId}/items/${vendorId}`;
    let itemSnap;
    try {
      itemSnap = await getDoc(itemRef);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, itemPath);
    }

    if (itemSnap.exists()) {
      const existingData = itemSnap.data() as Record<string, unknown>;
      if (existingData.state === 'completed') {
        const itemPatch = buildBatchItemDataTimeUpdateData(
          normalizedDataTime,
          new Date().toISOString()
        );
        const batchOp = writeBatch(db);
        batchOp.update(doc(db, 'vendors', vendorId), {
          ...payload,
          updatedAt: serverTimestamp(),
        });
        batchOp.update(itemRef, {
          ...itemPatch,
          updatedAt: serverTimestamp(),
        });
        try {
          await batchOp.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, itemPath);
        }
        return mapBatchItemDoc({
          ...existingData,
          ...itemPatch,
        });
      }
    }
  }

  try {
    await updateDoc(doc(db, 'vendors', vendorId), {
      ...payload,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
  return null;
}

export async function deleteVendorDoc(vendorId: string): Promise<void> {
  const path = `vendors/${vendorId}`;
  try {
    await deleteDoc(doc(db, 'vendors', vendorId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function bulkDeleteVendorDocs(vendorIds: string[]): Promise<void> {
  for (let i = 0; i < vendorIds.length; i += 400) {
    const chunk = vendorIds.slice(i, i + 400);
    const batch = writeBatch(db);
    for (const id of chunk) {
      batch.delete(doc(db, 'vendors', id));
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, 'vendors');
    }
  }
}

export async function createBatchDocs(
  batchId: string,
  selectedVendors: Vendor[]
): Promise<void> {
  const batchHeader = buildBatchCreateData(batchId, selectedVendors.length);
  const batchPath = `batches/${batchId}`;

  try {
    await setDoc(doc(db, 'batches', batchId), {
      ...batchHeader,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, batchPath);
  }

  const writeOp = writeBatch(db);
  for (const vendor of selectedVendors) {
    const itemData = buildBatchItemCreateData(batchId, vendor);
    writeOp.set(doc(db, 'batches', batchId, 'items', clampString(vendor.id, BLUEPRINT_LIMITS.ID_MAX)), {
      ...itemData,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  try {
    await writeOp.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `${batchPath}/items`);
  }
}

export async function markBatchItemQuerying(batchId: string, vendorId: string): Promise<void> {
  const itemPath = `batches/${batchId}/items/${vendorId}`;
  try {
    await updateDoc(doc(db, 'batches', batchId, 'items', vendorId), {
      state: 'querying',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, itemPath);
  }
}

export async function saveBatchItemSuccess(params: {
  batchId: string;
  vendorId: string;
  itemSuccess: Parameters<typeof buildBatchItemSuccessData>[0];
  vendorResult: Parameters<typeof buildVendorResultUpdateData>[0];
  batchCounters: {
    completedCount: number;
    cleanCount: number;
    rejectedCount: number;
    errorCount: number;
  };
  finalStatus?: 'completed' | 'partial_error';
  finishedAt?: string;
}): Promise<void> {
  const itemData = buildBatchItemSuccessData(params.itemSuccess);
  const vendorData = buildVendorResultUpdateData(params.vendorResult);

  const batchOp = writeBatch(db);
  batchOp.update(doc(db, 'batches', params.batchId, 'items', params.vendorId), {
    ...itemData,
    updatedAt: serverTimestamp(),
  });
  batchOp.update(doc(db, 'vendors', params.vendorId), {
    ...vendorData,
    updatedAt: serverTimestamp(),
  });

  if (params.finalStatus && params.finishedAt) {
    batchOp.update(doc(db, 'batches', params.batchId), {
      status: params.finalStatus,
      ...params.batchCounters,
      finishedAt: params.finishedAt,
      updatedAt: serverTimestamp(),
    });
  } else {
    batchOp.update(doc(db, 'batches', params.batchId), {
      ...params.batchCounters,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batchOp.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `batches/${params.batchId}`);
  }
}

export async function saveBatchItemFailure(params: {
  batchId: string;
  vendorId: string;
  errorMessage: string;
  completedAt: string;
  batchCounters: {
    completedCount: number;
    cleanCount: number;
    rejectedCount: number;
    errorCount: number;
  };
  finalStatus?: 'completed' | 'partial_error';
  finishedAt?: string;
}): Promise<void> {
  const itemData = buildBatchItemErrorData(params.errorMessage, params.completedAt);
  const vendorData = buildVendorResultUpdateData({
    lastStatus: 'error',
    lastMinguoTime: null,
    lastRecordCount: null,
    lastVendorStatusText: null,
    lastPdfBatchId: null,
    lastPdfFilename: null,
    lastCheckedAt: params.completedAt,
  });

  const batchOp = writeBatch(db);
  batchOp.update(doc(db, 'batches', params.batchId, 'items', params.vendorId), {
    ...itemData,
    updatedAt: serverTimestamp(),
  });
  batchOp.update(doc(db, 'vendors', params.vendorId), {
    lastStatus: vendorData.lastStatus,
    lastCheckedAt: vendorData.lastCheckedAt,
    updatedAt: serverTimestamp(),
  });

  if (params.finalStatus && params.finishedAt) {
    batchOp.update(doc(db, 'batches', params.batchId), {
      status: params.finalStatus,
      ...params.batchCounters,
      finishedAt: params.finishedAt,
      updatedAt: serverTimestamp(),
    });
  } else {
    batchOp.update(doc(db, 'batches', params.batchId), {
      ...params.batchCounters,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batchOp.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `batches/${params.batchId}`);
  }
}

export async function deleteBatchAndItems(batchId: string): Promise<void> {
  const batchPath = `batches/${batchId}`;
  let itemRefs: Array<ReturnType<typeof doc>> = [];
  try {
    const snap = await getDocs(
      query(
        collection(db, 'batches', batchId, 'items'),
        where('workspaceId', '==', WORKSPACE_ID),
        where('batchId', '==', batchId)
      )
    );
    itemRefs = snap.docs.map((d) => d.ref);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `${batchPath}/items`);
  }

  for (let i = 0; i < itemRefs.length; i += 400) {
    const chunk = itemRefs.slice(i, i + 400);
    const delOp = writeBatch(db);
    for (const ref of chunk) {
      delOp.delete(ref);
    }
    try {
      await delOp.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `${batchPath}/items`);
    }
  }

  try {
    await deleteDoc(doc(db, 'batches', batchId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, batchPath);
  }
}
