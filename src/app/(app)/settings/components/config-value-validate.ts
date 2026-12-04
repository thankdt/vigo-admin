// Validate giá trị config trước khi gửi lên backend.
//
// ⚠️ GIỮ ĐỒNG BỘ với backend `src/master-data/config-value-validate.ts` (repo
// vigo-backend) — đổi một bên PHẢI đổi bên kia, nếu không admin sẽ chặn cái
// backend cho phép (người vận hành tưởng hỏng) hoặc cho gửi cái backend từ chối
// (báo lỗi VAL_002 khó hiểu sau khi bấm Lưu).
//
// Đây là lớp UX (fail fast + thông báo tiếng Việt cụ thể). Lớp CHẶN thật nằm ở
// backend: `users.service.ts` / `zalo.service.ts` ghi thẳng bảng `system_config`
// không qua service, nên "validate ở service = mọi call path" là SAI.

// Gate CHỈ đúng `*_MAP_STYLE_URL`. KHÔNG được nới thành /_URL$/:
//   - CUSTOMER_APP_UPDATE_URL / DRIVER_APP_UPDATE_URL nhận deep link
//     `market://…`, `itms-apps://…` — hợp lệ với chúng, sẽ bị chặn oan.
//   - KOL_SHARE_BASE_URL đang cố ý để rỗng ở prod.
export const MAP_STYLE_KEY_RE = /_MAP_STYLE_URL$/;

// Allowlist hardcode trong code, KHÔNG để trong system_config (admin bị chiếm =
// ép hàng chục nghìn thiết bị fetch URL tuỳ ý → rò vị trí + IP).
// Khớp = bằng ĐÚNG host, hoặc là subdomain (`.` + host) của một trong các mục này.
export const MAP_STYLE_ALLOWED_HOSTS = ['maps.vietmap.vn', 'api.mapbox.com', 'vigogroup.vn'];

const MAX_LEN = 2048;
const WHITESPACE_RE = /\s/;

export const DRIVER_COMPLETE_RADIUS_KEY = 'DRIVER_COMPLETE_RADIUS_M';
export const DRIVER_COMPLETE_RADIUS_MAX_M = 500_000;
export const DRIVER_COMPLETE_RADIUS_INVALID_MSG =
  'Bán kính hoàn thành chuyến phải là số nguyên từ 0 đến 500000 (đơn vị mét; đặt 0 để không giới hạn khoảng cách).';

export const BOOKING_WEEKDAY_COMMISSION_RATE_KEY = 'BOOKING_WEEKDAY_COMMISSION_RATE';
export const WEEKDAY_COMMISSION_DAYS = [
  { key: '1', label: 'Thứ 2', shortLabel: 'T2' },
  { key: '2', label: 'Thứ 3', shortLabel: 'T3' },
  { key: '3', label: 'Thứ 4', shortLabel: 'T4' },
  { key: '4', label: 'Thứ 5', shortLabel: 'T5' },
  { key: '5', label: 'Thứ 6', shortLabel: 'T6' },
  { key: '6', label: 'Thứ 7', shortLabel: 'T7' },
  { key: '0', label: 'Chủ nhật', shortLabel: 'CN' },
] as const;
export type WeekdayCommissionKey = (typeof WEEKDAY_COMMISSION_DAYS)[number]['key'];
export type WeekdayCommissionMap = Partial<Record<WeekdayCommissionKey, number>>;

const WEEKDAY_ALLOWED_KEYS = new Set<string>(WEEKDAY_COMMISSION_DAYS.map((d) => d.key));
const WEEKDAY_LABEL_BY_KEY: Record<string, string> = Object.fromEntries(
  WEEKDAY_COMMISSION_DAYS.map((d) => [d.key, d.label]),
);

export const BOOKING_WEEKDAY_COMMISSION_INVALID_MSG =
  'Cấu hình phí nền tảng theo thứ phải là JSON hợp lệ dạng {"1": 0.15, ...} với khóa 0..6 (0=Chủ nhật, 1=Thứ 2..6=Thứ 7) và giá trị số từ 0 đến 1 (0%–100%).';

function roundCommissionRate(rate: number): number {
  return Math.round(rate * 10_000) / 10_000;
}

export function formatCommissionPercent(rate: number): string {
  const pct = Math.round(rate * 10_000) / 100;
  return Number.isInteger(pct) ? String(pct) : String(pct);
}

export function parseWeekdayCommissionRates(
  raw: string | null | undefined,
): WeekdayCommissionMap {
  if (!raw || typeof raw !== 'string') return {};
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '{}') return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  const out: WeekdayCommissionMap = {};
  for (const day of WEEKDAY_COMMISSION_DAYS) {
    if (!Object.prototype.hasOwnProperty.call(parsed, day.key)) continue;
    const val = (parsed as Record<string, unknown>)[day.key];
    if (val === null || val === undefined || val === '') continue;
    if (typeof val !== 'number' || !Number.isFinite(val) || val < 0 || val > 1) continue;
    out[day.key] = roundCommissionRate(val);
  }
  return out;
}

export function serializeWeekdayCommissionRates(map: WeekdayCommissionMap): string {
  const canonical: Record<string, number> = {};
  for (const day of WEEKDAY_COMMISSION_DAYS) {
    const val = map[day.key];
    if (val === undefined || val === null || !Number.isFinite(val)) continue;
    canonical[day.key] = roundCommissionRate(val);
  }
  return JSON.stringify(canonical);
}

function validateAndNormalizeWeekdayCommission(
  raw: string,
): { ok: true; normalized: string } | { ok: false; message: string } {
  const trimmed = (raw ?? '').trim();
  if (trimmed === '') return { ok: true, normalized: '{}' };
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { ok: false, message: BOOKING_WEEKDAY_COMMISSION_INVALID_MSG };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, message: BOOKING_WEEKDAY_COMMISSION_INVALID_MSG };
  }
  const obj = parsed as Record<string, unknown>;
  for (const k of Object.keys(obj)) {
    if (!WEEKDAY_ALLOWED_KEYS.has(k)) {
      return {
        ok: false,
        message: `Khóa thứ "${k}" không hợp lệ. Chỉ chấp nhận 0..6 (0=Chủ nhật, 1=Thứ 2..6=Thứ 7).`,
      };
    }
    const val = obj[k];
    if (val === null || val === undefined || val === '') continue;
    if (typeof val !== 'number' || !Number.isFinite(val) || val < 0 || val > 1) {
      const label = WEEKDAY_LABEL_BY_KEY[k] ?? k;
      return {
        ok: false,
        message: `Mức phí của ${label} phải nằm trong khoảng 0% đến 100%.`,
      };
    }
  }
  const canonical: Record<string, number> = {};
  for (const day of WEEKDAY_COMMISSION_DAYS) {
    if (!Object.prototype.hasOwnProperty.call(obj, day.key)) continue;
    const val = obj[day.key];
    if (val === null || val === undefined || val === '') continue;
    canonical[day.key] = roundCommissionRate(val as number);
  }
  return { ok: true, normalized: JSON.stringify(canonical) };
}

const canonicalDigits = (v: string): string | null =>
  /^\d{1,15}$/.test(v) ? String(Number(v)) : null;

const ROUND_TRIP_PREFIX = 'PRICING_ROUND_TRIP_';

function validateRoundTripConfig(
  key: string,
  value: string,
): { error: string | null; normalized: string } | null {
  if (!key.startsWith(ROUND_TRIP_PREFIX)) return null;
  const v = (value ?? '').trim();
  switch (key) {
    case 'PRICING_ROUND_TRIP_ENABLED':
    case 'PRICING_ROUND_TRIP_SAME_DAY_ONLY':
      return v === 'true' || v === 'false'
        ? { error: null, normalized: v }
        : { error: `${key} chỉ nhận đúng 'true' hoặc 'false' (chữ thường).`, normalized: v };
    case 'PRICING_ROUND_TRIP_RETURN_DISCOUNT_PERCENT': {
      const c = canonicalDigits(v);
      if (c === null || Number(c) < 0 || Number(c) > 90) {
        return { error: '% giảm giá chiều về phải là số nguyên từ 0 đến 90.', normalized: v };
      }
      return { error: null, normalized: c };
    }
    case 'PRICING_ROUND_TRIP_FREE_WAIT_HOURS': {
      if (!/^\d+(\.\d{1,2})?$/.test(v)) {
        return { error: 'Số giờ chờ miễn phí phải là số từ 0 đến 24 (tối đa 2 số lẻ, VD 1.5).', normalized: v };
      }
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0 || n > 24) {
        return { error: 'Số giờ chờ miễn phí phải từ 0 đến 24 giờ.', normalized: v };
      }
      return { error: null, normalized: String(Math.round(n * 100) / 100) };
    }
    case 'PRICING_ROUND_TRIP_WAIT_FEE_PER_HOUR': {
      const c = canonicalDigits(v);
      if (c === null || Number(c) < 0 || Number(c) > 1_000_000) {
        return { error: 'Phí chờ vượt miễn phí phải là số nguyên từ 0 đến 1.000.000 VNĐ/giờ.', normalized: v };
      }
      return { error: null, normalized: c };
    }
    case 'PRICING_ROUND_TRIP_MAX_HOURS': {
      const c = canonicalDigits(v);
      if (c === null || Number(c) < 1 || Number(c) > 72) {
        return { error: 'Thời gian tối đa giữa 2 chiều phải là số nguyên từ 1 đến 72 giờ.', normalized: v };
      }
      return { error: null, normalized: c };
    }
    default:
      return { error: 'Khoá PRICING_ROUND_TRIP_* không hợp lệ (sai tên cấu hình).', normalized: v };
  }
}

export function formatCompleteRadiusHint(value: string): string | null {
  const c = canonicalDigits((value ?? '').trim());
  if (c === null) return null;
  const n = Number(c);
  if (!Number.isFinite(n) || n < 0 || n > DRIVER_COMPLETE_RADIUS_MAX_M) return null;
  if (n === 0) return 'Không giới hạn khoảng cách hoàn thành chuyến.';
  if (n < 1000) return `Tối đa ${n} m tính từ điểm trả.`;
  const km = n / 1000;
  const kmLabel = Number.isInteger(km) ? String(km) : km.toFixed(1).replace(/\.0$/, '');
  return `Tối đa ${kmLabel} km tính từ điểm trả (đặt 0 để không giới hạn).`;
}

/**
 * Chuẩn hoá giá trị TRƯỚC khi gửi lên backend — mirror của giá trị mà
 * `assertValidConfigValue` bên backend TRẢ VỀ và ghi xuống DB
 * (`master-data.service.ts#setSystemConfig` lưu `normalized`, không lưu chuỗi thô).
 *
 * Phải gọi ở mọi chỗ admin gửi giá trị đi, nếu không snapshot local sẽ giữ chuỗi
 * chưa trim trong khi DB giữ chuỗi đã trim → mở lại trang thấy giá trị "tự đổi".
 * Key ngoài diện kiểm trả nguyên giá trị (giữ nguyên hành vi ~150 config khác).
 */
export function normalizeConfigValue(key: string, value: string): string {
  const rt = validateRoundTripConfig(key, value);
  if (rt !== null) return rt.normalized;
  if (key === DRIVER_COMPLETE_RADIUS_KEY) {
    const trimmed = (value ?? '').trim();
    return canonicalDigits(trimmed) ?? trimmed;
  }
  if (key === BOOKING_WEEKDAY_COMMISSION_RATE_KEY) {
    const res = validateAndNormalizeWeekdayCommission(value);
    return res.ok ? res.normalized : (value ?? '').trim();
  }
  if (!MAP_STYLE_KEY_RE.test(key)) return value;
  return value.trim();
}

/**
 * @returns `null` nếu hợp lệ, ngược lại là message lỗi tiếng Việt để hiển thị.
 *
 * Key không khớp `MAP_STYLE_KEY_RE` luôn hợp lệ (không áp luật nào).
 * Giá trị rỗng (sau `trim`) là HỢP LỆ — nghĩa là "xoá cấu hình", app sẽ quay về
 * bản đồ mặc định cài sẵn.
 */
export function validateConfigValue(key: string, value: string): string | null {
  const rt = validateRoundTripConfig(key, value);
  if (rt !== null) return rt.error;
  if (key === DRIVER_COMPLETE_RADIUS_KEY) {
    const c = canonicalDigits((value ?? '').trim());
    if (c === null || Number(c) > DRIVER_COMPLETE_RADIUS_MAX_M) {
      return DRIVER_COMPLETE_RADIUS_INVALID_MSG;
    }
    return null;
  }
  if (key === BOOKING_WEEKDAY_COMMISSION_RATE_KEY) {
    const res = validateAndNormalizeWeekdayCommission(value);
    return res.ok ? null : res.message;
  }
  if (!MAP_STYLE_KEY_RE.test(key)) return null;

  // TRIM TRƯỚC rồi mới áp luật — y hệt backend (`const v = (value ?? '').trim()`).
  // Backend CỐ Ý nhận khoảng trắng đầu/cuối và tự trim khi ghi (spec BE:
  // "trim khoảng trắng đầu/cuối trước khi ghi"). Nếu admin soi chuỗi thô thì một
  // URL dán kèm space/newline ở cuối — ca thường gặp nhất khi copy từ chat/email —
  // sẽ bị admin chặn cứng dù backend chấp nhận. Sau khi trim, luật `\s` bên dưới
  // chỉ còn bắt khoảng trắng Ở GIỮA, đúng như backend.
  const v = normalizeConfigValue(key, value);

  // Rỗng = xoá cấu hình (ngữ nghĩa 3 trạng thái: vắng / rỗng / URL).
  if (v === '') return null;

  if (v.length > MAX_LEN) {
    return `URL quá dài (${v.length} ký tự, tối đa ${MAX_LEN}).`;
  }

  if (WHITESPACE_RE.test(v)) {
    return 'URL không được chứa khoảng trắng (kể cả xuống dòng hay tab).';
  }

  let url: URL;
  try {
    url = new URL(v);
  } catch {
    return 'URL không hợp lệ — hãy dán đầy đủ, bắt đầu bằng https://';
  }

  if (url.protocol !== 'https:') {
    return 'URL phải dùng https:// (không chấp nhận http hay scheme khác).';
  }

  const host = url.hostname.toLowerCase();
  const allowed = MAP_STYLE_ALLOWED_HOSTS.some((h) => host === h || host.endsWith('.' + h));
  if (!allowed) {
    return `Tên miền "${host}" không được phép. Chỉ chấp nhận: ${MAP_STYLE_ALLOWED_HOSTS.join(
      ', ',
    )} (và tên miền con của chúng).`;
  }

  return null;
}
