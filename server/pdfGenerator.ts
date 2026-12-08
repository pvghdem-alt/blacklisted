import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import {
  formatMinguoDateTime,
  formatTaxIdParenText,
  hasDisplayVendorStatus,
} from '../src/utils/pccParser.ts';
import type { ParsedPccResult } from '../src/types/pcc.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REGULAR_FONT_PATH = path.resolve(__dirname, 'fonts/NotoSansTC-Regular.ttf');
const BOLD_FONT_PATH = path.resolve(__dirname, 'fonts/NotoSansTC-Bold.ttf');

const PAGE_WIDTH = 595.28; // A4 portrait width in pt
const PAGE_HEIGHT = 841.89; // A4 portrait height in pt
const MARGIN_X = 28;
const MARGIN_Y = 30;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2; // 539.28 pt

interface ColumnDef {
  label: string;
  width: number;
  align: 'left' | 'center';
}

const RESULT_COLUMNS: ColumnDef[] = [
  { label: '項次', width: 24, align: 'center' },
  { label: '廠商代碼', width: 48, align: 'left' },
  { label: '廠商名稱', width: 70, align: 'left' },
  { label: '負責人姓名', width: 50, align: 'left' },
  { label: '工廠隸屬之事業主體統一編號及名稱', width: 148, align: 'left' },
  { label: '備註', width: 34, align: 'left' },
  { label: '機關名稱', width: 75, align: 'left' },
  { label: '生效日', width: 45, align: 'left' },
  { label: '截止日', width: 45.28, align: 'left' },
];

function drawCellBorder(
  doc: PDFKit.PDFDocument,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string
): void {
  doc.save().strokeColor(color).lineWidth(0.6).rect(x, y, w, h).stroke().restore();
}

function drawTableHeader(doc: PDFKit.PDFDocument, y: number): number {
  const headerH = 22;
  let x = MARGIN_X;
  doc.font('NotoRegular').fontSize(7.5).fillColor('#000000');

  for (const col of RESULT_COLUMNS) {
    drawCellBorder(doc, x, y, col.width, headerH, '#81b1c9');
    const textH = doc.heightOfString(col.label, { width: col.width - 6, lineBreak: false });
    const textY = y + Math.max(4, (headerH - textH) / 2);
    doc.text(col.label, x + 3, textY, {
      width: col.width - 6,
      align: 'left',
      lineBreak: false,
    });
    x += col.width;
  }

  return y + headerH;
}

export async function generateVendorPdfBuffer(params: {
  result: ParsedPccResult;
  printedAtMinguo?: string;
}): Promise<Buffer> {
  await fs.access(REGULAR_FONT_PATH);
  await fs.access(BOLD_FONT_PATH);

  const printedAtMinguo = params.printedAtMinguo || formatMinguoDateTime(new Date());
  const { result } = params;

  const pdfBuffer = await new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: MARGIN_Y, bottom: MARGIN_Y, left: MARGIN_X, right: MARGIN_X },
      info: {
        Title: `拒絕往來廠商查詢 - ${result.name}`,
        Author: '採購合規查詢台',
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.registerFont('NotoRegular', REGULAR_FONT_PATH);
    doc.registerFont('NotoBold', BOLD_FONT_PATH);

    let y = MARGIN_Y;

    // 1. Top-right print timestamp
    doc.font('NotoRegular').fontSize(8).fillColor('#000000');
    doc.text(`列印時間：${printedAtMinguo}`, MARGIN_X, y, {
      width: CONTENT_WIDTH,
      align: 'right',
    });
    y += 14;

    // 2. Teal title & underline (#079ba2)
    doc.font('NotoBold').fontSize(14).fillColor('#079ba2');
    doc.text('拒絕往來廠商查詢', MARGIN_X, y, { width: CONTENT_WIDTH, align: 'left' });
    y += 22;
    doc
      .save()
      .strokeColor('#079BA2')
      .lineWidth(1.0)
      .moveTo(MARGIN_X, y)
      .lineTo(MARGIN_X + CONTENT_WIDTH, y)
      .stroke()
      .restore();
    y += 8;

    // 3. Subtitle & gray divider
    doc.font('NotoRegular').fontSize(8.5).fillColor('#000000');
    doc.text('以廠商資料查詢拒絕往來廠商名單，查詢結果如下：', MARGIN_X, y, {
      width: CONTENT_WIDTH,
      align: 'left',
    });
    y += 15;
    doc
      .save()
      .strokeColor('#8c8c8c')
      .lineWidth(0.6)
      .moveTo(MARGIN_X, y)
      .lineTo(MARGIN_X + CONTENT_WIDTH, y)
      .stroke()
      .restore();
    y += 10;

    // 4. Condition box (#ACBAFF) + right-aligned 資料取得時間
    const condLines = [
      '查詢特定條件為',
      result.noTaxId || !result.taxId
        ? '廠商代碼：\n（勾選無法查得廠商代碼）'
        : `廠商代碼： ${result.taxId}\n${formatTaxIdParenText(result)}`,
      ...(hasDisplayVendorStatus(result.vendorStatusText)
        ? [`廠商現況： ${result.vendorStatusText}`]
        : []),
      `廠商名稱： ${result.name}`,
    ];

    doc.font('NotoRegular').fontSize(8).fillColor('#000000');
    const maxLineW = condLines.reduce((max, text) => {
      for (const part of text.split('\n')) {
        max = Math.max(max, doc.widthOfString(part));
      }
      return max;
    }, 0);
    const condBoxWidth = Math.min(270, Math.max(125, maxLineW + 14));
    const condTextWidth = condBoxWidth - 10;

    const condStartY = y;
    for (const lineText of condLines) {
      const textH = doc.heightOfString(lineText, { width: condTextWidth, lineGap: 2 });
      const rowH = Math.max(18, textH + 7);
      drawCellBorder(doc, MARGIN_X, y, condBoxWidth, rowH, '#ACBAFF');
      doc.text(lineText, MARGIN_X + 5, y + 3.5, {
        width: condTextWidth,
        align: 'left',
        lineGap: 2,
      });
      y += rowH;
    }

    // Align 資料取得時間 to bottom-right of condition box
    const dataTimeText = `資料取得時間：${result.dataTime}`;
    const dataTimeY = Math.max(condStartY, y - 12);
    doc.font('NotoRegular').fontSize(8).fillColor('#000000');
    doc.text(dataTimeText, MARGIN_X + condBoxWidth + 8, dataTimeY, {
      width: CONTENT_WIDTH - condBoxWidth - 8,
      align: 'right',
    });

    y += 3;

    // 5. Result table (#81b1c9)
    y = drawTableHeader(doc, y);

    if (result.records.length === 0) {
      const emptyH = 22;
      drawCellBorder(doc, MARGIN_X, y, CONTENT_WIDTH, emptyH, '#81b1c9');
      doc.font('NotoRegular').fontSize(8).fillColor('#000000');
      const textH = doc.heightOfString('無符合條件資料', { width: CONTENT_WIDTH - 10 });
      doc.text('無符合條件資料', MARGIN_X + 5, y + (emptyH - textH) / 2, {
        width: CONTENT_WIDTH - 10,
        align: 'center',
      });
      y += emptyH;
    } else {
      for (const row of result.records) {
        const cellValues = [
          row.index,
          row.suppNo,
          row.suppName,
          row.principal,
          row.factoryOwner,
          row.remark,
          row.orgName,
          row.effectiveDate,
          row.expiryDate,
        ];

        doc.font('NotoRegular').fontSize(7.5).fillColor('#000000');
        let maxTextH = 10;
        for (let i = 0; i < RESULT_COLUMNS.length; i++) {
          const val = cellValues[i] || '';
          const h = val
            ? doc.heightOfString(val, { width: RESULT_COLUMNS[i].width - 6, lineGap: 1.5 })
            : 10;
          if (h > maxTextH) maxTextH = h;
        }
        const rowH = Math.max(20, maxTextH + 8);

        if (y + rowH > PAGE_HEIGHT - MARGIN_Y) {
          doc.addPage();
          y = drawTableHeader(doc, MARGIN_Y);
        }

        let x = MARGIN_X;
        for (let i = 0; i < RESULT_COLUMNS.length; i++) {
          const col = RESULT_COLUMNS[i];
          const val = cellValues[i] || '';
          drawCellBorder(doc, x, y, col.width, rowH, '#81b1c9');
          if (val) {
            doc.text(val, x + 3, y + 4, {
              width: col.width - 6,
              align: col.align,
              lineGap: 1.5,
            });
          }
          x += col.width;
        }
        y += rowH;
      }
    }

    doc.end();
  });

  if (pdfBuffer.length === 0) {
    throw new Error('產出的 PDF 檔案為空');
  }
  return pdfBuffer;
}

export async function generateVendorPdfFile(params: {
  result: ParsedPccResult;
  outputPath: string;
}): Promise<number> {
  const buf = await generateVendorPdfBuffer({ result: params.result });
  await fs.mkdir(path.dirname(params.outputPath), { recursive: true });
  await fs.writeFile(params.outputPath, buf);
  return buf.length;
}
