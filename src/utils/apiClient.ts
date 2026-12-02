export class ApiClientError extends Error {
  readonly code: 'AUTH_EXPIRED' | 'SERVER_WARMING' | 'API_ERROR';
  readonly status: number;

  constructor(
    message: string,
    code: 'AUTH_EXPIRED' | 'SERVER_WARMING' | 'API_ERROR' = 'API_ERROR',
    status = 500
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.code = code;
    this.status = status;
  }
}

export function classifyNonJsonResponse(
  bodyText: string,
  status: number
): { code: 'AUTH_EXPIRED' | 'SERVER_WARMING' | 'API_ERROR'; message: string; retryable: boolean } {
  const lower = bodyText.toLowerCase();

  if (
    lower.includes('starting server') ||
    lower.includes('warmup') ||
    status === 502 ||
    status === 503 ||
    status === 504
  ) {
    return {
      code: 'SERVER_WARMING',
      message: '後端服務正在喚醒啟動中，請稍候幾秒後再試一次。',
      retryable: true,
    };
  }

  if (
    lower.includes('cookie check') ||
    lower.includes('applet-auth-bridge') ||
    lower.includes('__cookie_check') ||
    status === 401 ||
    status === 403
  ) {
    return {
      code: 'AUTH_EXPIRED',
      message: '頁面連線驗證已逾時，請點擊右側「重新整理頁面」以恢復連線。',
      retryable: false,
    };
  }

  return {
    code: 'API_ERROR',
    message: `無法連線至查詢後端服務（HTTP ${status}），請重新整理頁面後再試。`,
    retryable: false,
  };
}

export async function apiFetchJson<T>(
  url: string,
  init?: RequestInit,
  maxWarmupRetries = 3
): Promise<T> {
  for (let attempt = 0; attempt <= maxWarmupRetries; attempt++) {
    const res = await fetch(url, {
      credentials: 'same-origin',
      ...init,
      headers: {
        'X-Requested-With': 'XMLHttpRequest',
        ...(init?.headers ?? {}),
      },
    });

    const contentType = res.headers.get('content-type') ?? '';
    const rawText = await res.text();
    const looksLikeHtml =
      rawText.trimStart().startsWith('<') || contentType.toLowerCase().includes('text/html');

    if (looksLikeHtml || !contentType.toLowerCase().includes('application/json')) {
      // Try parsing as JSON anyway in case content-type header was omitted
      if (!looksLikeHtml && rawText.trim()) {
        try {
          const parsed = JSON.parse(rawText) as T & { error?: string };
          if (!res.ok) {
            throw new ApiClientError(parsed.error || `請求失敗（HTTP ${res.status}）`, 'API_ERROR', res.status);
          }
          return parsed;
        } catch (err) {
          if (err instanceof ApiClientError) throw err;
        }
      }

      const classified = classifyNonJsonResponse(rawText, res.status);
      if (classified.retryable && attempt < maxWarmupRetries) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        continue;
      }
      throw new ApiClientError(classified.message, classified.code, res.status);
    }

    let data: (T & { error?: string }) | null = null;
    try {
      data = rawText ? (JSON.parse(rawText) as T & { error?: string }) : ({} as T & { error?: string });
    } catch {
      throw new ApiClientError(`伺服器回傳格式錯誤（HTTP ${res.status}）`, 'API_ERROR', res.status);
    }

    if (!res.ok) {
      throw new ApiClientError(
        data?.error || `請求失敗（HTTP ${res.status}）`,
        res.status === 401 || res.status === 403 ? 'AUTH_EXPIRED' : 'API_ERROR',
        res.status
      );
    }

    return data as T;
  }

  throw new ApiClientError('後端服務目前無回應，請稍後再試。', 'SERVER_WARMING', 503);
}

export function validateBinaryMagicBytes(
  bytes: Uint8Array,
  expectedKind: 'pdf' | 'zip'
): boolean {
  if (expectedKind === 'pdf') {
    // "%PDF"
    return (
      bytes.length >= 5 &&
      bytes[0] === 0x25 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x44 &&
      bytes[3] === 0x46
    );
  }
  // ZIP: "PK\x03\x04" or "PK\x05\x06"
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    (bytes[2] === 0x03 || bytes[2] === 0x05) &&
    (bytes[3] === 0x04 || bytes[3] === 0x06)
  );
}

export async function apiFetchText(
  url: string,
  maxWarmupRetries = 3
): Promise<string> {
  for (let attempt = 0; attempt <= maxWarmupRetries; attempt++) {
    const res = await fetch(url, {
      credentials: 'same-origin',
      headers: {
        'X-Requested-With': 'XMLHttpRequest',
      },
    });

    const text = await res.text();
    const lower = text.toLowerCase();
    const isAuthOrWarmupHtml =
      lower.includes('starting server') ||
      lower.includes('warmup') ||
      lower.includes('cookie check') ||
      lower.includes('applet-auth-bridge') ||
      lower.includes('__cookie_check') ||
      res.status === 502 ||
      res.status === 503 ||
      res.status === 504;

    if (!res.ok || isAuthOrWarmupHtml) {
      const classified = classifyNonJsonResponse(text, res.status);
      if (classified.retryable && attempt < maxWarmupRetries) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        continue;
      }
      if (isAuthOrWarmupHtml) {
        throw new ApiClientError(classified.message, classified.code, res.status);
      }
      throw new ApiClientError(text || `請求失敗（HTTP ${res.status}）`, 'API_ERROR', res.status);
    }

    return text;
  }

  throw new ApiClientError('後端服務目前無回應，請稍後再試。', 'SERVER_WARMING', 503);
}

export async function apiDownloadFile(
  url: string,
  filename: string,
  expectedKind: 'pdf' | 'zip',
  init?: RequestInit,
  maxWarmupRetries = 3
): Promise<void> {
  for (let attempt = 0; attempt <= maxWarmupRetries; attempt++) {
    const res = await fetch(url, {
      credentials: 'same-origin',
      ...init,
      headers: {
        'X-Requested-With': 'XMLHttpRequest',
        ...(init?.headers ?? {}),
      },
    });

    const contentType = (res.headers.get('content-type') ?? '').toLowerCase();

    if (!res.ok || contentType.includes('text/html') || contentType.includes('application/json')) {
      const bodyText = await res.text();
      if (contentType.includes('application/json')) {
        try {
          const parsed = JSON.parse(bodyText) as { error?: string };
          throw new ApiClientError(
            parsed.error || `下載失敗（HTTP ${res.status}）`,
            res.status === 401 || res.status === 403 ? 'AUTH_EXPIRED' : 'API_ERROR',
            res.status
          );
        } catch (err) {
          if (err instanceof ApiClientError) throw err;
        }
      }

      const classified = classifyNonJsonResponse(bodyText, res.status);
      if (classified.retryable && attempt < maxWarmupRetries) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        continue;
      }
      throw new ApiClientError(classified.message, classified.code, res.status);
    }

    const buffer = await res.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    if (!validateBinaryMagicBytes(bytes, expectedKind)) {
      // Check if body actually contains HTML auth/warmup text without text/html content-type
      const headText = new TextDecoder().decode(bytes.subarray(0, 512));
      if (headText.trimStart().startsWith('<')) {
        const classified = classifyNonJsonResponse(headText, res.status);
        if (classified.retryable && attempt < maxWarmupRetries) {
          await new Promise((resolve) => setTimeout(resolve, 1500));
          continue;
        }
        throw new ApiClientError(classified.message, classified.code, res.status);
      }
      throw new ApiClientError(
        `下載的${expectedKind === 'pdf' ? ' PDF ' : ' ZIP '}檔案格式無效，請重新整理頁面或重新查詢後再試。`,
        'API_ERROR',
        res.status
      );
    }

    const mimeType = expectedKind === 'pdf' ? 'application/pdf' : 'application/zip';
    const blob = new Blob([buffer], { type: mimeType });
    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
    return;
  }

  throw new ApiClientError('後端服務目前無回應，請稍後再試。', 'SERVER_WARMING', 503);
}

