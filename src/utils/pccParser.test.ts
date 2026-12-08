import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOfficialPrintHtml,
  parseBulkVendorText,
  parsePccResultHtml,
  sanitizePdfFilename,
  validateMinguoDateTimeInput,
  validateVendorInput,
} from './pccParser.ts';

const SAMPLE_CLEAN_HTML = `
<div id="printArea">
  <table>
    <tbody>
      <tr><td>查詢特定條件為</td></tr>
      <tr><td>廠商代碼：22099131 (台灣積體電路製造股份有限公司)</td></tr>
      <tr><td>廠商現況： 01-核准設立 </td></tr>
      <tr><td>廠商名稱： 台灣積體電路製造股份有限公司 </td></tr>
    </tbody>
  </table>
  <span id="dataTime">115/11/30 16:05</span>
  <table id="rvvo">
    <thead><tr><th>項次</th></tr></thead>
    <tbody><tr class="empty"><td colspan="10">無符合條件資料</td></tr></tbody>
  </table>
  <span id="pagebanner">共有<span class="red"> 0 </span>筆資料</span>
</div>`;

const SAMPLE_REJECTED_HTML = `
<div id="printArea">
  <table>
    <tbody>
      <tr><td>查詢特定條件為</td></tr>
      <tr><td>廠商代碼：99472728 (金連盛企業社)</td></tr>
      <tr><td>廠商現況： 01-核准設立 </td></tr>
      <tr><td>廠商名稱： 金連盛企業社 </td></tr>
    </tbody>
  </table>
  <span id="dataTime">115/11/30 16:06</span>
  <table id="rvvo">
    <thead><tr><th>項次</th></tr></thead>
    <tbody>
      <tr class="tb_b2">
        <td> 1 </td>
        <td> 99472728 </td>
        <td> 金連盛企業社 </td>
        <td> 詹宜霖 </td>
        <td> </td>
        <td> (一般) </td>
        <td> 衛生福利部玉里醫院 </td>
        <td> 115/10/30 </td>
        <td> 118/10/29 </td>
        <td class="noPrint">檢視</td>
      </tr>
    </tbody>
  </table>
  <span id="pagebanner">共有<span class="red"> 1 </span>筆資料</span>
</div>`;

test('parsePccResultHtml parses clean vendor result with 0 records', () => {
  const res = parsePccResultHtml(SAMPLE_CLEAN_HTML, {
    taxId: '22099131',
    name: '台灣積體電路製造股份有限公司',
  });
  assert.equal(res.taxId, '22099131');
  assert.equal(res.name, '台灣積體電路製造股份有限公司');
  assert.equal(res.vendorStatusText, '01-核准設立');
  assert.equal(res.dataTime, '115/11/30 16:05');
  assert.equal(res.recordCount, 0);
  assert.equal(res.isRejected, false);
  assert.equal(res.records.length, 0);
});

test('parsePccResultHtml parses rejected vendor result with 1 record', () => {
  const res = parsePccResultHtml(SAMPLE_REJECTED_HTML, {
    taxId: '99472728',
    name: '金連盛企業社',
  });
  assert.equal(res.recordCount, 1);
  assert.equal(res.isRejected, true);
  assert.equal(res.records.length, 1);
  assert.deepEqual(res.records[0], {
    index: '1',
    suppNo: '99472728',
    suppName: '金連盛企業社',
    principal: '詹宜霖',
    factoryOwner: '',
    remark: '(一般)',
    orgName: '衛生福利部玉里醫院',
    effectiveDate: '115/10/30',
    expiryDate: '118/10/29',
  });
});

test('validateVendorInput enforces valid taxId or noTaxId checkbox and >= 2 char name', () => {
  assert.equal(validateVendorInput({ taxId: '22099131', name: '台積電' }).valid, true);
  assert.equal(validateVendorInput({ taxId: '', name: '台積電', noTaxId: true }).valid, true);
  assert.equal(validateVendorInput({ taxId: '22099131', name: '台' }).valid, false);
  assert.equal(validateVendorInput({ taxId: '', name: '台積電', noTaxId: false }).valid, false);
  assert.equal(validateVendorInput({ taxId: '2209-131', name: '台積電' }).valid, false);
});

test('parseBulkVendorText handles CSV, TSV, reversed order, header skip, and invalid lines', () => {
  const input = [
    '統一編號,廠商名稱,分類',
    '22099131, 台灣積體電路製造股份有限公司, 半導體',
    '鴻海精密工業股份有限公司\t04541302\t製造業',
    '無統編, 某商行測試有限公司',
    '123, 太短統編公司',
    '單欄沒有統編',
  ].join('\n');

  const parsed = parseBulkVendorText(input);
  assert.equal(parsed.valid.length, 3);
  assert.equal(parsed.valid[0].taxId, '22099131');
  assert.equal(parsed.valid[0].category, '半導體');
  assert.equal(parsed.valid[1].taxId, '04541302');
  assert.equal(parsed.valid[1].name, '鴻海精密工業股份有限公司');
  assert.equal(parsed.valid[2].noTaxId, true);
  assert.equal(parsed.invalidLines.length, 2);
});

test('sanitizePdfFilename removes path traversal and invalid filename characters', () => {
  const filename = sanitizePdfFilename('../22099131', '測試/公司:名稱*<script>');
  assert.equal(filename.includes('..'), false);
  assert.equal(filename.includes('/'), false);
  assert.equal(filename.includes('\\'), false);
  assert.equal(filename.endsWith('.pdf'), true);
});

test('buildOfficialPrintHtml escapes XSS payloads cleanly', () => {
  const html = buildOfficialPrintHtml(
    {
      taxId: '22099131',
      name: '<script>alert(1)</script>測試公司',
      noTaxId: false,
      vendorStatusText: '01-核准設立',
      dataTime: '115/11/30 16:05',
      recordCount: 0,
      isRejected: false,
      records: [],
    },
    '115/11/30 16:05'
  );
  assert.equal(html.includes('<script>alert(1)</script>'), false);
  assert.equal(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), true);
});

test('buildOfficialPrintHtml matches official PCC print structure and colors', () => {
  const html = buildOfficialPrintHtml(
    {
      taxId: '20828393',
      name: '宏碁股份有限公司',
      noTaxId: false,
      vendorStatusText: '01-核准設立',
      dataTime: '115/12/01 09:23',
      recordCount: 0,
      isRejected: false,
      records: [],
    },
    '115/12/01 09:23'
  );
  assert.equal(html.includes('#079ba2'), true);
  assert.equal(html.includes('#ACBAFF'), true);
  assert.equal(html.includes('#81b1c9'), true);
  assert.equal(html.includes('列印時間：115/12/01 09:23'), true);
  assert.equal(html.includes('資料取得時間：115/12/01 09:23'), true);
  assert.equal(html.includes('無符合條件資料'), true);
  assert.equal(html.includes('查詢判定：'), false);
});

test('validateMinguoDateTimeInput normalizes valid Minguo timestamps and rejects malformed input', () => {
  const full = validateMinguoDateTimeInput(' 115/1/5   9:05 ');
  assert.equal(full.valid, true);
  assert.equal(full.normalized, '115/01/05 09:05');

  const withSec = validateMinguoDateTimeInput('115/12/08 14:30:45');
  assert.equal(withSec.valid, true);
  assert.equal(withSec.normalized, '115/12/08 14:30:45');

  const dateOnly = validateMinguoDateTimeInput('115/12/8');
  assert.equal(dateOnly.valid, true);
  assert.equal(dateOnly.normalized, '115/12/08');

  assert.equal(validateMinguoDateTimeInput('').valid, false);
  assert.equal(validateMinguoDateTimeInput('2026-12-08').valid, false);
  assert.equal(validateMinguoDateTimeInput('115/13/08 10:00').valid, false);
  assert.equal(validateMinguoDateTimeInput('115/12/08 25:00').valid, false);
});

const SAMPLE_UNREGISTERED_TAXID_HTML = `
<div id="printArea">
  <table>
    <tbody>
      <tr><td>查詢特定條件為</td></tr>
      <tr><td>廠商代碼： 12345678 <br> (公司登記或商業登記查無登記資料)</td></tr>
      <tr><td>廠商名稱： 332</td></tr>
    </tbody>
  </table>
  <span id="dataTime">115/12/08 15:37</span>
  <table id="rvvo">
    <thead><tr><th>項次</th></tr></thead>
    <tbody><tr class="empty"><td colspan="10">無符合條件資料</td></tr></tbody>
  </table>
  <span id="pagebanner">共有<span class="red"> 0 </span>筆資料</span>
</div>`;

test('parsePccResultHtml extracts unregistered taxId note and omits vendorStatusText when absent', () => {
  const res = parsePccResultHtml(SAMPLE_UNREGISTERED_TAXID_HTML, {
    taxId: '12345678',
    name: '332',
  });
  assert.equal(res.taxId, '12345678');
  assert.equal(res.name, '332');
  assert.equal(res.vendorStatusText, '');
  assert.equal(res.taxIdNote, '公司登記或商業登記查無登記資料');

  const html = buildOfficialPrintHtml(res, '115/12/08 15:37');
  assert.equal(html.includes('(公司登記或商業登記查無登記資料)'), true);
  assert.equal(html.includes('廠商現況：'), false);
  assert.equal(html.includes('( 332 )'), false);
});



