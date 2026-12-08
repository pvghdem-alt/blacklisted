import path from 'node:path';
import express from 'express';
import JSZip from 'jszip';
import { createServer as createViteServer } from 'vite';
import { queryPccVendor } from './server/pccService.ts';
import { generateVendorPdfBuffer } from './server/pdfGenerator.ts';
import {
  formatMinguoDateTime,
  sanitizePdfFilename,
  validateVendorInput,
} from './src/utils/pccParser.ts';
import type { ParsedPccResult } from './src/types/pcc.ts';

function resolvePort(): number {
  const portFlagIdx = process.argv.indexOf('--port');
  if (portFlagIdx !== -1 && process.argv[portFlagIdx + 1]) {
    const cliPort = Number(process.argv[portFlagIdx + 1]);
    if (Number.isFinite(cliPort) && cliPort > 0) {
      return cliPort;
    }
  }
  return Number(process.env.PORT) || 3000;
}

const PORT = resolvePort();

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

function normalizeParsedResult(raw: unknown): ParsedPccResult | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const name = typeof obj.name === 'string' ? obj.name.trim() : '';
  if (!name) return null;

  const recordsRaw = Array.isArray(obj.records) ? obj.records.slice(0, 50) : [];
  const records = recordsRaw.map((row) => {
    const r = (row && typeof row === 'object' ? row : {}) as Record<string, unknown>;
    return {
      index: String(r.index ?? ''),
      suppNo: String(r.suppNo ?? ''),
      suppName: String(r.suppName ?? ''),
      principal: String(r.principal ?? ''),
      factoryOwner: String(r.factoryOwner ?? ''),
      remark: String(r.remark ?? ''),
      orgName: String(r.orgName ?? ''),
      effectiveDate: String(r.effectiveDate ?? ''),
      expiryDate: String(r.expiryDate ?? ''),
    };
  });

  return {
    taxId: typeof obj.taxId === 'string' ? obj.taxId.trim() : '',
    name,
    noTaxId: Boolean(obj.noTaxId),
    vendorStatusText:
      typeof obj.vendorStatusText === 'string' && obj.vendorStatusText.trim()
        ? obj.vendorStatusText.trim()
        : '',
    taxIdNote:
      typeof obj.taxIdNote === 'string' && obj.taxIdNote.trim() ? obj.taxIdNote.trim() : null,
    dataTime:
      typeof obj.dataTime === 'string' && obj.dataTime.trim()
        ? obj.dataTime.trim()
        : formatMinguoDateTime(),
    recordCount: typeof obj.recordCount === 'number' && obj.recordCount >= 0 ? obj.recordCount : records.length,
    isRejected: Boolean(obj.isRejected) || records.length > 0,
    records,
  };
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Stateless PCC query endpoint (proxies web.pcc.gov.tw; persistence lives in Firebase Firestore)
  app.post('/api/pcc/query', async (req, res) => {
    try {
      const body = req.body as {
        taxId?: string;
        name?: string;
        noTaxId?: boolean;
      };
      const check = validateVendorInput(body);
      if (!check.valid) {
        res.status(400).json({ error: check.errors.taxId || check.errors.name || '廠商資料格式錯誤' });
        return;
      }

      const noTaxId = Boolean(body.noTaxId);
      const taxId = noTaxId ? '' : (body.taxId ?? '').trim().toUpperCase();
      const name = (body.name ?? '').trim();

      const result = await queryPccVendor({ taxId, name, noTaxId });
      res.json({ result });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : '連線政府電子採購網查詢失敗',
      });
    }
  });

  // Stateless single-PDF rendering from PCC result payload
  app.post('/api/pcc/pdf', async (req, res) => {
    try {
      const body = req.body as {
        result?: unknown;
        printedAtMinguo?: string;
        filename?: string;
      };
      const normalized = normalizeParsedResult(body.result);
      if (!normalized) {
        res.status(400).json({ error: '缺少有效的廠商查詢結果資料，無法產出 PDF' });
        return;
      }

      const printedAt =
        typeof body.printedAtMinguo === 'string' && body.printedAtMinguo.trim()
          ? body.printedAtMinguo.trim()
          : formatMinguoDateTime();

      const pdfBuffer = await generateVendorPdfBuffer({
        result: normalized,
        printedAtMinguo: printedAt,
      });

      const downloadName =
        typeof body.filename === 'string' && body.filename.trim().toLowerCase().endsWith('.pdf')
          ? path.basename(body.filename.trim())
          : sanitizePdfFilename(normalized.taxId, normalized.name, normalized.noTaxId);

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="result.pdf"; filename*=UTF-8''${encodeURIComponent(downloadName)}`
      );
      res.send(pdfBuffer);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : '產出 PDF 失敗',
      });
    }
  });

  // Stateless batch ZIP archive rendering from stored Firestore batch items
  app.post('/api/pcc/zip', async (req, res) => {
    try {
      const body = req.body as {
        batchId?: string;
        items?: Array<{
          result?: unknown;
          printedAtMinguo?: string;
          filename?: string;
        }>;
      };

      if (!Array.isArray(body.items) || body.items.length === 0) {
        res.status(400).json({ error: '此批次尚未有可打包的查詢結果' });
        return;
      }
      if (body.items.length > 100) {
        res.status(400).json({ error: '單次 ZIP 打包最多支援 100 份檔案' });
        return;
      }

      const zip = new JSZip();
      const usedFilenames = new Set<string>();
      let fileCount = 0;

      for (const entry of body.items) {
        const normalized = normalizeParsedResult(entry.result);
        if (!normalized) continue;

        const printedAt =
          typeof entry.printedAtMinguo === 'string' && entry.printedAtMinguo.trim()
            ? entry.printedAtMinguo.trim()
            : formatMinguoDateTime();

        const pdfBuffer = await generateVendorPdfBuffer({
          result: normalized,
          printedAtMinguo: printedAt,
        });

        const baseFilename =
          typeof entry.filename === 'string' && entry.filename.trim().toLowerCase().endsWith('.pdf')
            ? path.basename(entry.filename.trim())
            : sanitizePdfFilename(normalized.taxId, normalized.name, normalized.noTaxId);
        const uniqueName = makeUniqueFilename(baseFilename, usedFilenames);

        zip.file(uniqueName, pdfBuffer);
        fileCount += 1;
      }

      if (fileCount === 0) {
        res.status(404).json({ error: '此批次尚未有可下載的 PDF 檔案' });
        return;
      }

      const batchId =
        typeof body.batchId === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(body.batchId)
          ? body.batchId
          : 'batch';
      const zipBuffer = await zip.generateAsync({ type: 'nodebuffer' });
      const zipFilename = `拒絕往來廠商查詢結果_${batchId}.zip`;

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="pcc_results.zip"; filename*=UTF-8''${encodeURIComponent(zipFilename)}`
      );
      res.send(zipBuffer);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : '打包 ZIP 失敗',
      });
    }
  });

  // Ensure /api/* routes always return JSON and never fall through to SPA HTML
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: '找不到對應的 API 端點' });
  });

  app.use(
    '/api',
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      const message = err instanceof Error ? err.message : '伺服器內部發生錯誤';
      res.status(500).json({ error: message });
    }
  );

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PCC Compliance Workstation running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
