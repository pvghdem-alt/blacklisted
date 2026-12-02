import dns from 'node:dns';
import * as cheerio from 'cheerio';
import { parsePccResultHtml } from '../src/utils/pccParser.ts';
import type { ParsedPccResult } from '../src/types/pcc.ts';

dns.setDefaultResultOrder('ipv4first');

const PCC_INDEX_URL = 'https://web.pcc.gov.tw/vms/rvlm/rvlmPublicSearch/indexSearchRvlmPublic';
const PCC_SEARCH_URL = 'https://web.pcc.gov.tw/vms/rvlm/rvlmPublicSearch/readRvlmPublic';
const USER_AGENT = 'Mozilla/5.0';

interface PccSession {
  csrf: string;
  cookieHeader: string;
}

function mergeCookies(existing: Map<string, string>, setCookieHeaders: string[]): void {
  for (const header of setCookieHeaders) {
    const firstPart = header.split(';')[0];
    const eqIdx = firstPart.indexOf('=');
    if (eqIdx > 0) {
      const key = firstPart.slice(0, eqIdx).trim();
      const val = firstPart.slice(eqIdx + 1).trim();
      existing.set(key, val);
    }
  }
}

function formatCookieHeader(cookies: Map<string, string>): string {
  return Array.from(cookies.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

async function createPccSession(): Promise<PccSession> {
  const res = await fetch(PCC_INDEX_URL, {
    method: 'GET',
    headers: {
      'User-Agent': USER_AGENT,
    },
    signal: AbortSignal.timeout(20000),
  });

  if (!res.ok) {
    throw new Error(`無法連線至政府電子採購網（HTTP ${res.status}）`);
  }

  const cookies = new Map<string, string>();
  const rawCookies = typeof res.headers.getSetCookie === 'function'
    ? res.headers.getSetCookie()
    : [];
  mergeCookies(cookies, rawCookies);

  const html = await res.text();
  const $ = cheerio.load(html);
  const csrf = $('input[name="_csrf"]').first().attr('value') ?? '';
  if (!csrf) {
    throw new Error('無法取得政府電子採購網查詢驗證權杖 (_csrf)');
  }

  return {
    csrf,
    cookieHeader: formatCookieHeader(cookies),
  };
}

export async function queryPccVendor(params: {
  taxId: string;
  name: string;
  noTaxId?: boolean;
}): Promise<ParsedPccResult> {
  const suppNo = params.noTaxId ? '' : params.taxId.trim().toUpperCase();
  const suppName = params.name.trim();
  const suppNoCheckbox = params.noTaxId ? 'true' : 'false';

  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const session = await createPccSession();
      const queryString = JSON.stringify([
        {
          supp_no: suppNo,
          supp_name: suppName,
        },
      ]);

      const formBody = new URLSearchParams({
        suppNo,
        suppName,
        rvlmStartDateStr: '',
        rvlmEndDateStr: '',
        rvlmStatus: '0',
        pk: '',
        viewRvlmDataType: '',
        suppNoCheckbox,
        disable: 'false',
        queryString,
        _csrf: session.csrf,
      });

      const res = await fetch(PCC_SEARCH_URL, {
        method: 'POST',
        headers: {
          'User-Agent': USER_AGENT,
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          Origin: 'https://web.pcc.gov.tw',
          Referer: PCC_INDEX_URL,
          ...(session.cookieHeader ? { Cookie: session.cookieHeader } : {}),
        },
        body: formBody.toString(),
        signal: AbortSignal.timeout(25000),
      });

      if (!res.ok) {
        throw new Error(`採購網查詢請求失敗（HTTP ${res.status}）`);
      }

      const resultHtml = await res.text();
      return parsePccResultHtml(resultHtml, {
        taxId: suppNo,
        name: suppName,
        noTaxId: Boolean(params.noTaxId),
      });
    } catch (err) {
      lastError = err;
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 400));
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error('查詢政府電子採購網時發生未知錯誤');
}
