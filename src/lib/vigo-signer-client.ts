export const VIGO_SIGNER_BASE_URL = 'http://127.0.0.1:17890';
export const VIGO_SIGNER_WINDOWS_DOWNLOAD_URL = '/downloads/vigo-signer-windows.zip';

export interface VigoSignerHealth {
  ok: true;
  app: string;
  version: string;
  platform: string;
}

export interface VigoSignerCertificate {
  thumbprint: string;
  subject: string;
  cn: string;
  issuer: string;
  serialNumber: string;
  taxCode: string | null;
  validFrom: string;
  validTo: string;
  isExpired: boolean;
  isNotYetValid?: boolean;
  certBase64: string;
}

export function normalizeVnTaxCodeClient(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw
    .trim()
    .toUpperCase()
    .replace(/^(?:VN[-:\s]*)?(?:MST|TAXID|TIN)[:\s-]*/i, '')
    .replace(/\s+/g, '');
  const m = /^(\d{10})(?:-?(\d{3}))?$/.exec(cleaned);
  if (!m) return null;
  return m[2] ? `${m[1]}-${m[2]}` : m[1];
}

export function isTaxCodeMismatchClient(
  certTaxCode?: string | null,
  htxTaxCode?: string | null,
): boolean {
  const c = normalizeVnTaxCodeClient(certTaxCode);
  const h = normalizeVnTaxCodeClient(htxTaxCode);
  if (!c || !h) return false;
  if (c === h) return false;
  if (c.slice(0, 10) === h.slice(0, 10) && (c.length === 10 || h.length === 10)) {
    return false;
  }
  return true;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function checkVigoSignerHealth(timeoutMs = 1800): Promise<VigoSignerHealth | null> {
  try {
    const res = await fetchWithTimeout(
      `${VIGO_SIGNER_BASE_URL}/health`,
      { method: 'GET', cache: 'no-store' },
      timeoutMs,
    );
    if (!res.ok) return null;
    const body = await res.json();
    if (body && body.ok === true && body.app === 'vigo-signer') {
      return body as VigoSignerHealth;
    }
    return null;
  } catch {
    return null;
  }
}

export async function listVigoSignerCertificates(
  timeoutMs = 4000,
): Promise<VigoSignerCertificate[]> {
  const res = await fetchWithTimeout(
    `${VIGO_SIGNER_BASE_URL}/certificates`,
    { method: 'GET', cache: 'no-store' },
    timeoutMs,
  );
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.ok) {
    throw new Error(
      body?.message || 'Không đọc được danh sách chứng thư số từ Vigo Signer.',
    );
  }
  return Array.isArray(body.certificates) ? (body.certificates as VigoSignerCertificate[]) : [];
}

export async function signCmsWithVigoSigner(
  thumbprint: string,
  dataBase64: string,
  timeoutMs = 120_000,
): Promise<{ pkcs7Base64: string; certBase64?: string }> {
  let res: Response;
  try {
    res = await fetchWithTimeout(
      `${VIGO_SIGNER_BASE_URL}/sign-cms`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ thumbprint, dataBase64 }),
      },
      timeoutMs,
    );
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Hết thời gian chờ nhập mã PIN USB Token (2 phút). Vui lòng thử lại.');
    }
    throw new Error(
      'Mất kết nối tới Vigo Signer trên máy tính. Vui lòng kiểm tra cửa sổ Vigo Signer đang mở và USB Token đã cắm chắc.',
    );
  }

  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.ok || !body?.pkcs7Base64) {
    throw new Error(
      body?.message ||
        'Không thể ký số bằng USB Token (kiểm tra lại mã PIN hoặc cắm lại USB Token).',
    );
  }
  return {
    pkcs7Base64: String(body.pkcs7Base64),
    certBase64: typeof body.certBase64 === 'string' ? body.certBase64 : undefined,
  };
}
