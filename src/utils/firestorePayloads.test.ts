import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BLUEPRINT_LIMITS,
  SEED_VENDORS,
  WORKSPACE_ID,
  buildBatchCreateData,
  buildBatchItemDataTimeUpdateData,
  buildBatchItemSuccessData,
  buildVendorCreateData,
  buildVendorEditData,
  sanitizeBatchRecords,
} from './firestorePayloads.ts';

test('buildVendorCreateData clamps fields to blueprint bounds and enforces validation', () => {
  const longName = '台灣'.repeat(80);
  const longNote = '備註'.repeat(200);
  const payload = buildVendorCreateData({
    taxId: '22099131',
    name: longName,
    noTaxId: false,
    category: '半導體'.repeat(30),
    note: longNote,
  });

  assert.equal(payload.workspaceId, WORKSPACE_ID);
  assert.equal(payload.taxId, '22099131');
  assert.equal(payload.name.length, BLUEPRINT_LIMITS.NAME_MAX);
  assert.equal(payload.category.length, BLUEPRINT_LIMITS.CATEGORY_MAX);
  assert.equal(payload.note.length, BLUEPRINT_LIMITS.NOTE_MAX);
  assert.equal(payload.lastStatus, 'unqueried');
  assert.equal(payload.lastMinguoTime, null);
  assert.equal(payload.lastRecordCount, null);
});

test('buildVendorCreateData and buildVendorEditData reject invalid inputs', () => {
  assert.throws(() =>
    buildVendorCreateData({
      taxId: '12',
      name: '測試公司',
      noTaxId: false,
    })
  );
  assert.throws(() =>
    buildVendorEditData({
      taxId: '',
      name: '甲',
      noTaxId: true,
    })
  );
});

test('buildBatchCreateData enforces batch ID format and max item bounds', () => {
  const valid = buildBatchCreateData('20261201_120000_ab12cd', 3);
  assert.equal(valid.workspaceId, WORKSPACE_ID);
  assert.equal(valid.totalCount, 3);
  assert.equal(valid.status, 'running');

  assert.throws(() => buildBatchCreateData('bad/id', 3));
  assert.throws(() => buildBatchCreateData('20261201_120000_ab12cd', 0));
  assert.throws(() => buildBatchCreateData('20261201_120000_ab12cd', 101));
});

test('sanitizeBatchRecords and buildBatchItemSuccessData bound record counts and field lengths', () => {
  const manyRecords = Array.from({ length: 65 }, (_, idx) => ({
    index: String(idx + 1),
    suppNo: '99472728',
    suppName: '測試廠商'.repeat(60),
    principal: '王小明',
    factoryOwner: '',
    remark: '',
    orgName: '某機關',
    effectiveDate: '115/01/01',
    expiryDate: '116/01/01',
  }));

  const bounded = sanitizeBatchRecords(manyRecords);
  assert.equal(bounded.length, BLUEPRINT_LIMITS.RECORDS_MAX);
  assert.ok(bounded[0].suppName.length <= 160);

  const itemData = buildBatchItemSuccessData({
    queryStatus: 'rejected',
    vendorStatusText: '01-核准設立',
    dataTime: '115/12/01 10:00',
    recordCount: 65,
    records: manyRecords,
    pdfFilename: '99472728_測試_拒絕往來查詢.pdf',
    completedAt: '2026-12-01T02:00:00.000Z',
  });
  assert.equal(itemData.state, 'completed');
  assert.equal(itemData.records.length, BLUEPRINT_LIMITS.RECORDS_MAX);
});

test('SEED_VENDORS all pass buildVendorCreateData validation', () => {
  for (const seed of SEED_VENDORS) {
    const built = buildVendorCreateData(seed);
    assert.equal(built.name, seed.name);
  }
});

test('buildVendorEditData supports optional lastMinguoTime clamping and buildBatchItemDataTimeUpdateData validates non-empty time', () => {
  const withoutTime = buildVendorEditData({
    taxId: '22099131',
    name: '台灣積體電路製造股份有限公司',
    noTaxId: false,
  });
  assert.equal('lastMinguoTime' in withoutTime, false);

  const withTime = buildVendorEditData({
    taxId: '22099131',
    name: '台灣積體電路製造股份有限公司',
    noTaxId: false,
    lastMinguoTime: ' 115/12/08 15:30 ',
  });
  assert.equal('lastMinguoTime' in withTime, true);
  if ('lastMinguoTime' in withTime) {
    assert.equal(withTime.lastMinguoTime, '115/12/08 15:30');
  }

  const itemTimePatch = buildBatchItemDataTimeUpdateData(
    ' 115/12/08 15:30 ',
    '2026-12-08T07:30:00.000Z'
  );
  assert.equal(itemTimePatch.dataTime, '115/12/08 15:30');
  assert.equal(itemTimePatch.completedAt, '2026-12-08T07:30:00.000Z');

  assert.throws(() => buildBatchItemDataTimeUpdateData('   ', '2026-12-08T07:30:00.000Z'));
});

