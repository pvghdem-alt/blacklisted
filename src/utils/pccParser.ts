import * as cheerio from 'cheerio';
import type { ParsedPccResult, PccRejectedRecord } from '../types/pcc.ts';

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function cleanText(input: string | undefined | null): string {
  if (!input) return '';
  return input.replace(/\s+/g, ' ').trim();
}

export function formatMinguoDateTime(date: Date = new Date()): string {
  // Format in Asia/Taipei timezone (UTC+8)
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  const rocYear = Number(get('year')) - 1911;
  return `${rocYear}/${get('month')}/${get('day')} ${get('hour')}:${get('minute')}`;
}

export function validateVendorInput(input: {
  taxId?: string;
  name?: string;
  noTaxId?: boolean;
}): { valid: boolean; errors: { taxId?: string; name?: string } } {
  const errors: { taxId?: string; name?: string } = {};
  const trimmedName = (input.name ?? '').trim();
  const trimmedTaxId = (input.taxId ?? '').trim().toUpperCase();
  const noTaxId = Boolean(input.noTaxId);

  if (trimmedName.length < 2) {
    errors.name = '廠商名稱至少需輸入 2 個字元';
  }

  if (!noTaxId) {
    if (!trimmedTaxId) {
      errors.taxId = '請輸入統一編號／廠商代碼，或勾選「無法查得廠商代碼」';
    } else if (!/^[A-Z0-9]+$/.test(trimmedTaxId)) {
      errors.taxId = '廠商代碼僅能輸入英文字母或數字';
    } else if (trimmedTaxId.length < 6 || trimmedTaxId.length > 10) {
      errors.taxId = '統一編號應為 8 碼數字（自然人為後 6 碼、外國廠商為 U 開頭 8 碼）';
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export function validateMinguoDateTimeInput(raw: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const cleaned = cleanText(raw);
  if (!cleaned) {
    return { valid: false, normalized: '', error: '請輸入資料取得時間' };
  }
  if (cleaned.length > 40) {
    return { valid: false, normalized: '', error: '資料取得時間長度不可超過 40 個字元' };
  }

  const match = cleaned.match(/^(\d{2,3})\/(\d{1,2})\/(\d{1,2})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (!match) {
    return {
      valid: false,
      normalized: '',
      error: '格式應為民國年/月/日 時:分（例如：115/12/08 14:30）',
    };
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31) {
    return {
      valid: false,
      normalized: '',
      error: '請輸入正確的民國年月日（月份 1–12、日期 1–31）',
    };
  }

  const pad2 = (n: number) => String(n).padStart(2, '0');
  const datePart = `${match[1]}/${pad2(month)}/${pad2(day)}`;

  if (match[4] === undefined) {
    return { valid: true, normalized: datePart };
  }

  const hour = Number(match[4]);
  const minute = Number(match[5]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return {
      valid: false,
      normalized: '',
      error: '請輸入正確的時間（小時 00–23、分鐘 00–59）',
    };
  }

  if (match[6] !== undefined) {
    const second = Number(match[6]);
    if (second < 0 || second > 59) {
      return {
        valid: false,
        normalized: '',
        error: '請輸入正確的時間秒數（00–59）',
      };
    }
    return {
      valid: true,
      normalized: `${datePart} ${pad2(hour)}:${pad2(minute)}:${pad2(second)}`,
    };
  }

  return {
    valid: true,
    normalized: `${datePart} ${pad2(hour)}:${pad2(minute)}`,
  };
}

export function sanitizePdfFilename(taxId: string, name: string, noTaxId?: boolean): string {
  const safeId = noTaxId || !taxId.trim() ? '無統編' : taxId.trim().replace(/[^A-Za-z0-9_-]/g, '');
  const safeName = name
    .trim()
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
    .replace(/\.+/g, '_')
    .replace(/\s+/g, '')
    .slice(0, 48);
  const finalName = safeName || '未命名廠商';
  return `${safeId}_${finalName}_拒絕往來查詢.pdf`;
}

export function parseBulkVendorText(text: string): {
  valid: Array<{ taxId: string; name: string; category: string; noTaxId: boolean }>;
  invalidLines: Array<{ lineNumber: number; raw: string; reason: string }>;
} {
  const lines = text.split(/\r?\n/);
  const valid: Array<{ taxId: string; name: string; category: string; noTaxId: boolean }> = [];
  const invalidLines: Array<{ lineNumber: number; raw: string; reason: string }> = [];

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw) continue;

    // Skip obvious header lines
    if (
      /^(統一編號|統編|廠商代碼|taxid|tax_id)/i.test(raw) &&
      /(廠商名稱|公司名稱|name)/i.test(raw)
    ) {
      continue;
    }

    // Split by tab, comma, Chinese comma, pipe, or multiple spaces
    let parts: string[] = [];
    if (raw.includes('\t')) {
      parts = raw.split('\t').map((s) => s.trim());
    } else if (raw.includes(',') || raw.includes('，')) {
      parts = raw.split(/[,，]/).map((s) => s.trim());
    } else if (raw.includes('|')) {
      parts = raw.split('|').map((s) => s.trim());
    } else {
      parts = raw.split(/\s+/).map((s) => s.trim());
    }

    let taxId = '';
    let name = '';
    let category = '';
    let noTaxId = false;

    if (parts.length === 1) {
      invalidLines.push({
        lineNumber: i + 1,
        raw,
        reason: '格式不完整，請提供「統一編號, 廠商名稱」（可用逗號、Tab 或空白分隔）',
      });
      continue;
    }

    // Support both "taxId, name" and "name, taxId"
    const p0 = parts[0].toUpperCase();
    const p1 = parts[1];
    if (p0 === '無' || p0 === '無統編' || p0 === '-') {
      noTaxId = true;
      taxId = '';
      name = p1;
      category = parts[2] ?? '';
    } else if (/^[A-Z0-9]{6,10}$/.test(p0)) {
      taxId = p0;
      name = p1;
      category = parts[2] ?? '';
    } else if (/^[A-Z0-9]{6,10}$/.test(p1.toUpperCase())) {
      taxId = p1.toUpperCase();
      name = parts[0];
      category = parts[2] ?? '';
    } else {
      taxId = p0;
      name = p1;
      category = parts[2] ?? '';
    }

    const check = validateVendorInput({ taxId, name, noTaxId });
    if (!check.valid) {
      const reason = check.errors.taxId || check.errors.name || '欄位格式錯誤';
      invalidLines.push({ lineNumber: i + 1, raw, reason });
      continue;
    }

    valid.push({ taxId, name: name.trim(), category: category.trim(), noTaxId });
  }

  return { valid, invalidLines };
}

export function parsePccResultHtml(
  html: string,
  fallbackQuery: { taxId: string; name: string; noTaxId?: boolean }
): ParsedPccResult {
  const $ = cheerio.load(html);
  const printArea = $('#printArea');

  if (printArea.length === 0) {
    // Check if an error message was returned on the form page
    const errMsg = cleanText($('#errorMsg').text()) || cleanText($('#notAllEmpty2').text());
    if (errMsg) {
      throw new Error(`採購網查詢驗證失敗：${errMsg}`);
    }
    throw new Error('無法解析政府電子採購網回傳內容（未包含查詢結果區塊）');
  }

  const dataTime = cleanText($('#dataTime').text()) || formatMinguoDateTime();

  // Extract 廠商現況 and condition metadata from #printArea summary table
  let vendorStatusText = '';
  let parsedTaxId = fallbackQuery.taxId;
  let parsedName = fallbackQuery.name;
  let taxIdNote = '';

  printArea.find('table').first().find('td').each((_, td) => {
    const text = cleanText($(td).text());
    if (text.startsWith('廠商現況：')) {
      vendorStatusText = cleanText(text.replace('廠商現況：', ''));
    } else if (text.startsWith('廠商名稱：')) {
      const extracted = cleanText(text.replace('廠商名稱：', ''));
      if (extracted) parsedName = extracted;
    } else if (text.startsWith('廠商代碼：')) {
      const rawCode = cleanText(text.replace('廠商代碼：', ''));
      const m = rawCode.match(/^([A-Za-z0-9]+)/);
      if (m && m[1]) parsedTaxId = m[1];
      const parenMatch = rawCode.match(/\(([^)]+)\)/);
      if (parenMatch && parenMatch[1]) {
        taxIdNote = cleanText(parenMatch[1]);
      }
    }
  });

  // Extract record count from #pagebanner e.g. "共有 0 筆資料"
  let recordCount = 0;
  const bannerText = cleanText($('#pagebanner').text());
  const countMatch = bannerText.match(/共有\s*(\d+)\s*筆資料/);
  if (countMatch) {
    recordCount = Number(countMatch[1]);
  }

  // Parse #rvvo result rows
  const records: PccRejectedRecord[] = [];
  $('#rvvo tbody tr').each((_, tr) => {
    const $tr = $(tr);
    if ($tr.hasClass('empty')) return;
    const tds = $tr.find('td');
    if (tds.length < 9) return;
    records.push({
      index: cleanText(tds.eq(0).text()),
      suppNo: cleanText(tds.eq(1).text()),
      suppName: cleanText(tds.eq(2).text()),
      principal: cleanText(tds.eq(3).text()),
      factoryOwner: cleanText(tds.eq(4).text()),
      remark: cleanText(tds.eq(5).text()),
      orgName: cleanText(tds.eq(6).text()),
      effectiveDate: cleanText(tds.eq(7).text()),
      expiryDate: cleanText(tds.eq(8).text()),
    });
  });

  if (!countMatch && records.length > 0) {
    recordCount = records.length;
  }

  return {
    taxId: parsedTaxId,
    name: parsedName,
    noTaxId: Boolean(fallbackQuery.noTaxId),
    vendorStatusText,
    taxIdNote: taxIdNote || null,
    dataTime,
    recordCount,
    isRejected: recordCount > 0 || records.length > 0,
    records,
  };
}

export function hasDisplayVendorStatus(statusText?: string | null): boolean {
  const trimmed = statusText ? statusText.trim() : '';
  return Boolean(trimmed && trimmed !== '未提供' && trimmed !== '無現況資料');
}

export function formatTaxIdParenText(
  result: Pick<ParsedPccResult, 'name' | 'taxIdNote' | 'vendorStatusText'>
): string {
  const note = result.taxIdNote ? result.taxIdNote.trim() : '';
  if (note) {
    return note === '公司登記或商業登記查無登記資料' ? `(${note})` : `( ${note} )`;
  }
  if ((result.vendorStatusText ?? '').trim() === '未提供') {
    return '(公司登記或商業登記查無登記資料)';
  }
  return `( ${result.name} )`;
}

export function buildOfficialPrintHtml(
  result: ParsedPccResult,
  printedAtMinguo: string
): string {
  const taxIdHtml = result.noTaxId || !result.taxId
    ? `廠商代碼：<br>（勾選無法查得廠商代碼）`
    : `廠商代碼： ${escapeHtml(result.taxId)}<br>${escapeHtml(formatTaxIdParenText(result))}`;
  const statusRowHtml = hasDisplayVendorStatus(result.vendorStatusText)
    ? `
              <tr>
                <td>廠商現況： ${escapeHtml(result.vendorStatusText)}</td>
              </tr>`
    : '';

  const rowsHtml = result.records.length > 0
    ? result.records
        .map(
          (row) => `
          <tr>
            <td class="tc">${escapeHtml(row.index)}</td>
            <td class="nowrap">${escapeHtml(row.suppNo)}</td>
            <td>${escapeHtml(row.suppName)}</td>
            <td class="nowrap">${escapeHtml(row.principal)}</td>
            <td>${escapeHtml(row.factoryOwner)}</td>
            <td class="nowrap">${escapeHtml(row.remark)}</td>
            <td>${escapeHtml(row.orgName)}</td>
            <td class="nowrap">${escapeHtml(row.effectiveDate)}</td>
            <td class="nowrap">${escapeHtml(row.expiryDate)}</td>
          </tr>`
        )
        .join('')
    : `<tr class="empty"><td colspan="9" class="empty-cell">無符合條件資料</td></tr>`;

  return `<!DOCTYPE html>
<html lang="zh-Hant-TW">
<head>
  <meta charset="UTF-8" />
  <title>拒絕往來廠商查詢 - ${escapeHtml(result.name)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Noto+Sans+TC:wght@400;500;700&display=swap" rel="stylesheet" />
  <style>
    @page {
      size: A4 portrait;
      margin: 12mm 10mm;
    }
    * {
      box-sizing: border-box;
    }
    body {
      margin: 0 auto;
      padding: 18px 22px;
      width: 100%;
      max-width: 900px;
      font-family: "Microsoft JhengHei", "微軟正黑體", "Noto Sans TC", "PingFang TC", sans-serif;
      font-size: 13px;
      line-height: 1.65;
      color: #000000;
      background: #ffffff;
    }
    @media print {
      body {
        width: 900px;
        max-width: none;
        margin: 0;
        padding: 0;
      }
    }
    .print-time {
      text-align: right;
      font-size: 13px;
      color: #000000;
      margin-bottom: 2px;
      padding-right: 4px;
    }
    .title_1 {
      font-size: 22px;
      font-weight: 700;
      color: #079ba2;
      border-bottom: 1.5px solid #079BA2;
      padding-bottom: 4px;
      margin-bottom: 10px;
      width: 100%;
    }
    .subtitle {
      font-size: 13.5px;
      color: #000000;
      margin: 8px 0 8px 0;
    }
    .divider {
      border: 0;
      border-top: 1px solid #8c8c8c;
      margin: 8px 0 12px 0;
    }
    .cond-outer {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 2px;
    }
    .cond-outer > tbody > tr > td {
      padding: 0;
      border: 0;
    }
    .cond-table {
      border-collapse: collapse;
      font-size: 13px;
      line-height: 1.75;
      color: #000000;
    }
    .cond-table td {
      border: 1px solid #ACBAFF;
      padding: 3px 6px;
      vertical-align: middle;
      text-align: left;
      background: #ffffff;
      white-space: nowrap;
    }
    .data-time-cell {
      text-align: right;
      vertical-align: bottom;
      font-size: 13px;
      color: #000000;
      padding-bottom: 2px;
      padding-right: 4px;
      white-space: nowrap;
    }
    .g_tb_01 {
      width: 100%;
      border-collapse: collapse;
      font-size: 12.5px;
      line-height: 1.6;
      color: #000000;
      margin-top: 2px;
    }
    .g_tb_01 th,
    .g_tb_01 td {
      border: 1px solid #81b1c9;
      background-color: #ffffff;
      padding: 8px 5px;
    }
    .g_tb_01 th {
      font-weight: 400;
      text-align: left;
      vertical-align: middle;
      white-space: nowrap;
    }
    .g_tb_01 td {
      vertical-align: top;
      word-break: break-word;
    }
    .tc {
      text-align: center;
    }
    .nowrap {
      white-space: nowrap;
      word-break: normal;
    }
    .empty-cell {
      text-align: center !important;
      vertical-align: middle !important;
      padding: 8px 5px;
      color: #000000;
    }
  </style>
</head>
<body>
  <div class="print-time">列印時間：${escapeHtml(printedAtMinguo)}</div>
  <div class="title_1">拒絕往來廠商查詢</div>
  <div class="subtitle">以廠商資料查詢拒絕往來廠商名單，查詢結果如下：</div>
  <hr class="divider" />

  <table class="cond-outer">
    <tbody>
      <tr>
        <td style="vertical-align: top;">
          <table class="cond-table">
            <tbody>
              <tr>
                <td>查詢特定條件為</td>
              </tr>
              <tr>
                <td>${taxIdHtml}</td>
              </tr>${statusRowHtml}
              <tr>
                <td>廠商名稱： ${escapeHtml(result.name)}</td>
              </tr>
            </tbody>
          </table>
        </td>
        <td class="data-time-cell">
          資料取得時間：${escapeHtml(result.dataTime)}
        </td>
      </tr>
    </tbody>
  </table>

  <table class="g_tb_01" id="rvvo">
    <thead>
      <tr>
        <th>項次</th>
        <th>廠商代碼</th>
        <th>廠商名稱</th>
        <th>負責人姓名</th>
        <th>工廠隸屬之事業主體統一編號及名稱</th>
        <th>備註</th>
        <th>機關名稱</th>
        <th>生效日</th>
        <th>截止日</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
  </table>
</body>
</html>`;
}
