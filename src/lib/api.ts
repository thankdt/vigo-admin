'use client';
import type { DriverPresence } from './driver-presence';
import { KM_TABLES_KEY, serializeKmTables, type KmTables, type KmTablesResponse } from '@/lib/km-tables';
import {
  HOLIDAY_PRICING_RULES_KEY,
  serializeHolidayPricingConfig,
  type HolidayPricingConfig,
  type HolidayPricingResponse,
} from '@/lib/holiday-pricing';
import { Driver, User, Booking, AdminUnit, Route, BookingStatus, SystemConfig, Promotion, PromotionAssignee, VoucherCampaign, VoucherCampaignStats, ScheduledNotification, NotificationTargetType, NotificationTargetData, NotificationAudience, News, Banner, TransportCompany, AppPopup, DriverFeedback, LeakageTraceRow, LeakageTraceStatus, LeakageVerdict, DriverCancelStat, DriverCancelTrip, DriverCancelCheckStatus, DriverCancelCheckEvent, CustomerCallStatus, CustomerCallFilter, TestTripFilter, DuplicateTripFilter, AdminCreatedTripFilter, BookingCustomerCallEvent, AdminMe, AdminRole, FunctionOverride, FunctionCatalogItem, AdminAssignmentUser, DriverReputation, DriverTripRating, DriverReputationRanking, RecentDriverRating, DriverTeamStage, TeamMemberState, TeamProvinceRow, TeamDriverRow, TeamSummary, DriverTeamEvent, DriverTeamDetail, TeamOwner, TeamMemberRow, PricingMacroRule, PricingMacroRulePage, PricingMacroRuleHistoryResponse, SavedPricingMacroRule, MacroBandWarnings, BulkCreatePricingMacroRulesRequest, BulkCreatePricingMacroRulesResult, BulkDeletePricingMacroRulesResult, BulkDisablePricingMacroRulesResult, ProvinceOption, WardOption, SimulatePricingMacroDto, SimulatePricingMacroResult, SpecialZone, SpecialZoneFlatPrice, UpsertSpecialZoneFlatPriceRequest, WardGroup, UpsertWardGroupRequest, WardLegacyProvince, WardLegacyWard } from '@/lib/types';
import type { DriverOnlineState } from '@/lib/driver-presence';
import {
  buildRankingQuery,
  buildRecentRatingsQuery,
  type RankingQueryInput,
  type RecentRatingsQueryInput,
} from '@/lib/driver-reputation-query';
import { ApiError, buildApiError } from '@/lib/api-error';
import { redirectTo } from '@/lib/redirect';
import { parseProvinceOptions } from '@/lib/province-labels';
import { sortByNameVi } from '@/lib/vi-sort';
import {
  buildReportParams,
  type ReportSpec,
  type ReportMeta,
  type ReportResult,
  type ReportSeries,
  type ReportRowsResult,
} from '@/lib/report-query';

export { ApiError } from '@/lib/api-error';
export type { ReportSpec, ReportMeta, ReportResult, ReportSeries, ReportRow, ReportRowsResult } from '@/lib/report-query';

// Overridable per-environment. Dev (docker/next dev) sets
// NEXT_PUBLIC_API_BASE_URL=https://api.vigodev.online; prod builds fall back to
// the production API. NEXT_PUBLIC_* is read at runtime in `next dev` and inlined
// at build time for `next build`.
export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL || 'https://api.vigogroup.vn';

// On an unrecoverable 401 we bounce to a login page. Pick the one for the current area so a KOL
// (passwordless) isn't stranded on the admin password login, and HTX owners land on their own login.
function loginPathForCurrentArea(): string {
  if (typeof window === 'undefined') return '/';
  const p = window.location.pathname;
  // Khớp theo ranh giới segment: '/htx-reconciliation' là route admin, không phải portal HTX.
  const inArea = (prefix: string) => p === prefix || p.startsWith(prefix + '/');
  if (inArea('/kol-portal')) return '/kol-portal/login';
  if (inArea('/agent-portal')) return '/agent-portal/login';
  if (inArea('/htx')) return '/htx/login';
  return '/';
}

let isRefreshing = false;
let failedQueue: Array<{
  resolve: (value: unknown) => void;
  reject: (reason?: any) => void;
}> = [];

const processQueue = (error: any, token: string | null = null) => {
  failedQueue.forEach(prom => {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve(token);
    }
  });

  failedQueue = [];
};

async function fetchWithAuth(url: string, options: RequestInit = {}): Promise<Response> {
  // KHÔNG nhận token qua URL (?token= / ?sso_token=): link chứa token của kẻ xấu sẽ đăng
  // nhập nạn nhân vào tài khoản kẻ xấu (login CSRF). SSO webview ghi thẳng vào localStorage.
  const token = typeof window !== 'undefined' ? localStorage.getItem('access_token') : null;
  const headers = new Headers(options.headers || {});

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  if (!headers.has('Content-Type') && !(options.body instanceof FormData) && !(options.body instanceof File)) {
    headers.set('Content-Type', 'application/json');
  }

  const fullUrl = url.startsWith('http') ? url : `${API_BASE_URL}${url}`;
  // `options.method` vắng mặt với mọi lời gọi GET — thiếu fallback thì payload
  // nút Sao chép in "undefined /drivers/..." cho toàn bộ lỗi GET.
  const requestPath = `${(options.method ?? 'GET').toUpperCase()} ${url}`;

  try {
    const response = await fetch(fullUrl, {
      ...options,
      headers,
    });

    if (!response.ok) {
      if (response.status === 401 && typeof window !== 'undefined' && window.location.pathname !== '/') {
        const refreshToken = localStorage.getItem('refresh_token');

        if (refreshToken && !url.includes('/auth/refresh')) {
          if (isRefreshing) {
            return new Promise((resolve, reject) => {
              failedQueue.push({ resolve, reject });
            }).then(() => {
              return fetchWithAuth(url, options);
            }).catch(err => {
              throw err;
            });
          }

          isRefreshing = true;

          try {
            const refreshResponse = await fetch(`${API_BASE_URL}/auth/refresh`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ refresh_token: refreshToken }),
            });

            if (refreshResponse.ok) {
              const refreshData = await refreshResponse.json();
              const newAccessToken = refreshData.data?.access_token || refreshData.access_token;

              if (newAccessToken) {
                localStorage.setItem('access_token', newAccessToken);
                if (refreshData.data?.refresh_token) {
                  localStorage.setItem('refresh_token', refreshData.data.refresh_token);
                }
                processQueue(null, newAccessToken);
                return fetchWithAuth(url, options);
              }
            }

            throw new Error('Refresh failed');
          } catch (refreshError) {
            // Các request đang xếp hàng bị reject bằng chính lỗi này. Trước đây
            // nó là `Error('Refresh failed')` — tiếng Anh, không có mã — nên
            // request thứ hai toast "Refresh failed" ngay lúc trang đang chuyển
            // về màn đăng nhập. Reject bằng ApiError 401 để câu hiện ra là tiếng Việt.
            processQueue(
              buildApiError({ httpStatus: 401, path: requestPath }),
              null,
            );
            localStorage.removeItem('access_token');
            localStorage.removeItem('refresh_token');
            redirectTo(loginPathForCurrentArea());
            // Return a never-resolving promise to prevent further error propagation during redirect
            return new Promise<Response>(() => {});
          } finally {
            isRefreshing = false;
          }
        } else {
          localStorage.removeItem('access_token');
          localStorage.removeItem('refresh_token');
          // Không có refresh token — vd webview "Đặt hộ" của app chỉ ghi access_token.
          // Về login của khu vực hiện tại, không phải login admin.
          redirectTo(loginPathForCurrentArea());
          // Return a never-resolving promise to prevent further error propagation during redirect
          return new Promise<Response>(() => {});
        }
      }

      // BẤT BIẾN: fetchWithAuth KHÔNG BAO GIỜ trả về response có `ok === false`
      // — hoặc ném ở đây, hoặc trả promise không resolve khi đang redirect 401.
      // Vì vậy `if (!response.ok)` đặt sau một lời gọi fetchWithAuth là CODE CHẾT.
      // Từng có 10 khối như vậy trong file này, mang theo 4 câu tiếng Anh
      // ('Clawback failed', 'Approve failed'…) mà không ai từng thấy trên màn hình.
      //
      // Body có thể không phải JSON (HTML 502/504 từ ALB) — khi đó `body` là
      // undefined và buildApiError tự chọn câu chuẩn theo status.
      const errorData = await response.json().catch(() => undefined);
      throw buildApiError({
        body: errorData,
        httpStatus: response.status,
        path: requestPath,
      });
    }

    return response;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    // `fetch` chỉ ném khi chưa nhận được response nào: mất mạng, DNS hỏng, CORS,
    // abort. Trước đây lỗi này lọt nguyên "TypeError: Failed to fetch" lên toast.
    throw buildApiError({ networkError: error, path: requestPath });
  }
}

export async function getPresignedUrl(filename: string, contentType: string): Promise<{ url: string; key: string }> {
  // ... (unchanged)
  const finalContentType = contentType || 'application/octet-stream';
  console.log('[S3] Requesting presigned URL for:', filename, 'Type:', finalContentType);

  const response = await fetchWithAuth('/s3/presigned-url', {
    method: 'POST',
    body: JSON.stringify({ filename, contentType: finalContentType }),
  });
  const result = await response.json();
  console.log('[S3] Presigned URL result:', result);
  return result.data;
}

export async function uploadToS3(url: string, file: File): Promise<Response> {
  const contentType = file.type || 'application/octet-stream';
  console.log('[S3] Uploading file to:', url);
  console.log('[S3] File Details - Name:', file.name, 'Size:', file.size, 'Type:', contentType);

  const response = await fetch(url, {
    method: 'PUT',
    headers: {
      'Content-Type': contentType,
    },
    body: file,
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error("[S3] Upload Failed. Status:", response.status, "Error:", errorText);
    // Trước đây ném Error tiếng Anh không có mã, nên 5 call-site upload ảnh
    // (tài xế, banner, tin tức, popup, tuyến) toast nguyên câu tiếng Anh.
    throw new ApiError({
      message: 'Tải ảnh lên không thành công. Vui lòng thử lại.',
      code: `S3_${response.status}`,
      httpStatus: response.status,
      path: 'PUT <S3 presigned URL>',
      rawMessage: errorText || undefined,
    });
  }

  console.log('[S3] Upload Successful');
  return response;
}


export async function login(phone: string, pass: string): Promise<any> {
  const response = await fetch(`${API_BASE_URL}/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ phone, pass }),
  });

  if (!response.ok) {
    // BUG cũ: đọc `errorData.message`, nhưng envelope backend là
    // `{ success, error: { code, message }, timestamp, path }` nên giá trị đó
    // LUÔN undefined → admin sai mật khẩu thì thấy 'Login failed' bằng tiếng Anh
    // trong khi backend đã gửi 'Thông tin đăng nhập không đúng.' (AUTH_002).
    // Đây là màn hình đầu tiên và được nhìn nhiều nhất của toàn bộ admin.
    const errorData = await response.json().catch(() => undefined);
    throw buildApiError({
      body: errorData,
      httpStatus: response.status,
      path: 'POST /auth/login',
    });
  }

  const responseData = await response.json();
  if (responseData.data && responseData.data.access_token && typeof window !== 'undefined') {
    localStorage.setItem('access_token', responseData.data.access_token);
    if (responseData.data.refresh_token) {
      localStorage.setItem('refresh_token', responseData.data.refresh_token);
    }
  }
  return responseData;
}

type GetApiResponse<T> = {
  data: T[];
  meta: {
    total: number;
    page: number;
    limit: number;
  }
}

export async function getUsers(params: { page?: number; limit?: number; search?: string; role?: string; includeDrivers?: boolean; deleted?: 'only' | 'all' } = {}): Promise<GetApiResponse<User>> {
  const query = new URLSearchParams({
    page: params.page?.toString() || '1',
    limit: params.limit?.toString() || '20',
    ...(params.search && { search: params.search }),
    ...(params.role && { role: params.role }),
    ...(params.includeDrivers && { includeDrivers: 'true' }),
    ...(params.deleted && { deleted: params.deleted }),
  });

  const response = await fetchWithAuth(`/users/admin/list?${query.toString()}`);
  return response.json();
}

export async function lockUser(id: string): Promise<void> {
  await fetchWithAuth(`/users/admin/${id}/lock`, { method: 'POST' });
}

export async function unlockUser(id: string): Promise<void> {
  await fetchWithAuth(`/users/admin/${id}/unlock`, { method: 'POST' });
}

// Khôi phục user đã soft-delete (đảo deletedAt). Khác lock/unlock (isActive).
export async function restoreUser(id: string): Promise<{ success: boolean; message: string }> {
  const response = await fetchWithAuth(`/users/admin/${id}/restore`, { method: 'POST' });
  const json = await response.json();
  return json?.data ?? json;
}

export type AdminUserDetail = {
  id: string;
  role: 'USER' | 'DRIVER' | 'ADMIN' | 'TRANSPORT_COMPANY_OWNER';
  phone: string;
  email?: string | null;
  fullName?: string | null;
  avatar?: string;
  isActive: boolean;
  // DEPRECATED (loyalty redesign 2026-06) — cột mirror cũ ở BE. Dùng `rewardPoints`
  // (Vcoin thật, tiêu được) cho hiển thị mới; giữ field này lại vì kiểu response BE
  // vẫn trả, không phải vì FE nên đọc nó.
  loyaltyPoints: number;
  rewardPoints: number;
  loyaltyTier: 'MEMBER' | 'SILVER' | 'GOLD' | 'DIAMOND';
  referralCode?: string | null;
  bankInfo?: { bankName: string; accountNumber: string; accountHolder: string } | null;
  // Thông tin xuất hoá đơn VAT khách nhập ở hồ sơ.
  companyName?: string | null;
  taxCode?: string | null;
  companyAddress?: string | null;
  invoiceEmail?: string | null;
  createdAt?: string;
  updatedAt?: string;
  deletedAt?: string | null;
  wallets: { type: string; balance: number; lockedBalance: number }[];
  bookingCount: number;
  bookingCountByStatus: Record<string, number>;
  totalWithdrawn?: number;
};

export async function getAdminUserDetail(id: string): Promise<AdminUserDetail> {
  const response = await fetchWithAuth(`/users/admin/${id}`);
  // Backend TransformInterceptor wraps every response as { success, data, ... };
  // unwrap so callers can use the user shape directly. Fall back to the raw
  // body if a future endpoint stops wrapping.
  const json = await response.json();
  return json?.data ?? json;
}

export async function deleteAdminUser(id: string): Promise<{ success: boolean; message: string }> {
  const response = await fetchWithAuth(`/users/admin/${id}`, { method: 'DELETE' });
  const json = await response.json();
  // softDelete returns { success, message }; TransformInterceptor sees the
  // `message` key and re-wraps as { success: true, data: { success, message }, ... }.
  // Either shape is fine — unwrap if present.
  return json?.data ?? json;
}

export async function adminAdjustDriverWallet(driverId: string, body: {
  wallet: 'DRIVER_DEPOSIT' | 'DRIVER_MAIN';
  operation: 'credit' | 'debit';
  amount: number;
  note?: string;
  secondaryPassword: string;
}): Promise<{ wallet: string; operation: 'credit' | 'debit'; amount: number; newBalance: number }> {
  const response = await fetchWithAuth(`/wallets/admin/drivers/${driverId}/adjust`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
  const data = await response.json();
  return data.data || data;
}

export async function createAdminUser(body: {
  phone: string;
  password: string;
  fullName?: string;
  email?: string;
}): Promise<User> {
  const response = await fetchWithAuth('/users/admin/create', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  const data = await response.json();
  return data.data || data;
}

// Super admin sửa 1 tài khoản admin (tên + reset mật khẩu). Phone bất biến.
export async function updateAdminUser(id: string, body: { fullName?: string; password?: string }): Promise<void> {
  await fetchWithAuth(`/users/admin/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
}

// Self: user đang đăng nhập tự đổi mật khẩu (cần mật khẩu hiện tại).
export async function changeOwnPassword(currentPassword: string, newPassword: string): Promise<void> {
  await fetchWithAuth('/auth/change-password', { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) });
}

export async function getDrivers(params: {
  page?: number;
  limit?: number;
  search?: string;
  isApproved?: 'true' | 'false' | 'pending' | 'unsubmitted';
  name?: string;
  phone?: string;
  plate?: string;
  transportCompanyId?: string;
  linkedTransportCompanyId?: string;
  anyTransportCompanyId?: string;
  htxPartnerType?: 'partner' | 'direct' | 'linked' | 'none';
  hasLinkedTransportCompany?: 'true' | 'false';
  transportCompanyName?: string;
  // Mã tỉnh gis (2 số) trong `driver_service_provinces`. Server echo `meta.provinceCode`.
  provinceCode?: string;
  needsReview?: 'true' | 'false';
  unconfirmedTransportCompany?: 'true' | 'false';
  csCalled?: 'true' | 'false';
  // CSKH: lọc theo mốc "lịch sử làm việc" gần nhất + khoảng ngày làm việc (VN YYYY-MM-DD).
  csLastCallType?: 'CALLED' | 'UNREACHED' | 'CALLBACK' | 'HANDLED' | 'REMINDER' | 'NOTE';
  csNeverWorked?: 'true';
  csWorkedFrom?: string;
  csWorkedTo?: string;
  tripReceiveHidden?: 'true' | 'false';
  // Trạng thái online như badge (`driverOnlineState`). Server echo `meta.onlineState` khi
  // đã áp dụng — BE cũ bỏ qua param im lặng, xem `onlineFilterWarning`.
  onlineState?: DriverOnlineState;
  sort?: 'name' | 'isApproved' | 'createdAt' | 'csLastCallAt';
  order?: 'asc' | 'desc';
} = {}): Promise<GetApiResponse<Driver> & {
  meta?: {
    onlineState?: string;
    provinceCode?: string;
    htxPartnerType?: string;
    anyTransportCompanyId?: string;
    presenceUnavailable?: boolean;
  };
}> {
  const query = new URLSearchParams({
    page: params.page?.toString() || '1',
    limit: params.limit?.toString() || '20',
  });
  if (params.search) query.set('search', params.search);
  if (params.isApproved) query.set('isApproved', params.isApproved);
  if (params.name) query.set('name', params.name);
  if (params.phone) query.set('phone', params.phone);
  if (params.plate) query.set('plate', params.plate);
  if (params.transportCompanyId) query.set('transportCompanyId', params.transportCompanyId);
  if (params.linkedTransportCompanyId) query.set('linkedTransportCompanyId', params.linkedTransportCompanyId);
  if (params.anyTransportCompanyId) query.set('anyTransportCompanyId', params.anyTransportCompanyId);
  if (params.htxPartnerType) query.set('htxPartnerType', params.htxPartnerType);
  if (params.hasLinkedTransportCompany) query.set('hasLinkedTransportCompany', params.hasLinkedTransportCompany);
  if (params.transportCompanyName) query.set('transportCompanyName', params.transportCompanyName);
  if (params.provinceCode) query.set('provinceCode', params.provinceCode);
  if (params.needsReview) query.set('needsReview', params.needsReview);
  if (params.unconfirmedTransportCompany) query.set('unconfirmedTransportCompany', params.unconfirmedTransportCompany);
  if (params.csCalled) query.set('csCalled', params.csCalled);
  if (params.csLastCallType) query.set('csLastCallType', params.csLastCallType);
  if (params.csNeverWorked) query.set('csNeverWorked', params.csNeverWorked);
  if (params.csWorkedFrom) query.set('csWorkedFrom', params.csWorkedFrom);
  if (params.csWorkedTo) query.set('csWorkedTo', params.csWorkedTo);
  if (params.tripReceiveHidden) query.set('tripReceiveHidden', params.tripReceiveHidden);
  if (params.onlineState) query.set('onlineState', params.onlineState);
  if (params.sort) query.set('sort', params.sort);
  if (params.order) query.set('order', params.order);

  const response = await fetchWithAuth(`/drivers/admin/list?${query.toString()}`);
  return response.json();
}

// CSKH đánh dấu đã gọi điện tài xế + ghi chú (theo dõi liên hệ). Chỉ gửi field muốn đổi:
// csCalled true→backend stamp thời điểm+CSKH, false→xoá; csNote chuỗi rỗng = xoá ghi chú.
export async function updateDriverCsStatus(
  driverId: string,
  body: { csCalled?: boolean; csNote?: string },
): Promise<Driver> {
  const response = await fetchWithAuth(`/drivers/admin/${driverId}/cs-status`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
  const result = await response.json();
  return result.data || result;
}

// ── Danh mục ghi chú tài xế (spec 2026-10-12). Đọc: quyền `drivers`; thêm/đổi tên/xoá: quyền
// RIÊNG `driver-note-presets`. Xoá mục đang có tài xế dùng → 409 (message tiếng Việt từ BE).
export type DriverNotePreset = { id: string; label: string; sortOrder: number };

export async function getDriverNotePresets(): Promise<DriverNotePreset[]> {
  const response = await fetchWithAuth('/drivers/admin/note-presets');
  const result = await response.json();
  return result.data || result;
}

export async function createDriverNotePreset(label: string): Promise<DriverNotePreset> {
  const response = await fetchWithAuth('/drivers/admin/note-presets', {
    method: 'POST',
    body: JSON.stringify({ label }),
  });
  const result = await response.json();
  return result.data || result;
}

export async function renameDriverNotePreset(id: string, label: string): Promise<DriverNotePreset> {
  const response = await fetchWithAuth(`/drivers/admin/note-presets/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ label }),
  });
  const result = await response.json();
  return result.data || result;
}

export async function deleteDriverNotePreset(id: string): Promise<void> {
  await fetchWithAuth(`/drivers/admin/note-presets/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function approveDriver(id: string, enabledServices: string[], note?: string): Promise<Driver> {
  const response = await fetchWithAuth(`/drivers/admin/${id}/approve`, {
    method: 'POST',
    body: JSON.stringify({ enabledServices, note: note?.trim() || undefined }),
  });
  const data = await response.json();
  return data.data || data;
}

export async function moveDriverBackToPending(id: string, note?: string): Promise<Driver> {
  const response = await fetchWithAuth(`/drivers/admin/${id}/move-back-to-pending`, {
    method: 'POST',
    body: JSON.stringify({ note: note?.trim() || undefined }),
  });
  const data = await response.json();
  return data.data || data;
}

export async function rejectDriver(id: string, reason: string, note?: string): Promise<Driver> {
  const response = await fetchWithAuth(`/drivers/admin/${id}/reject`, {
    method: 'POST',
    body: JSON.stringify({ reason, note: note?.trim() || undefined }),
  });
  const data = await response.json();
  return data.data || data;
}

// Admin khoá cứng tài khoản tài xế (chặn đăng nhập + dispatch + force-logout).
// Lý do bắt buộc — hiển thị cho tài xế khi họ cố đăng nhập.
export async function banDriver(id: string, reason: string, note?: string): Promise<Driver> {
  const response = await fetchWithAuth(`/drivers/admin/${id}/ban`, {
    method: 'POST',
    body: JSON.stringify({ reason, note: note?.trim() || undefined }),
  });
  const data = await response.json();
  return data.data || data;
}

// Mở khoá — backend không đụng isActive/isApproved (giữ nguyên trạng thái trước ban).
export async function unbanDriver(id: string, note?: string): Promise<Driver> {
  const response = await fetchWithAuth(`/drivers/admin/${id}/unban`, {
    method: 'POST',
    body: JSON.stringify({ note: note?.trim() || undefined }),
  });
  const data = await response.json();
  return data.data || data;
}

// Tạm khoá NHẬN CHUYẾN có hẹn giờ (chỉ chặn dispatch, tự hết hạn). Đặt bằng
// durationMinutes (presets) HOẶC until (ISO tuyệt đối — FE quy đổi từ giờ VN).
export async function suspendDriver(
  id: string,
  opts: { until?: string; durationMinutes?: number; reason: string },
): Promise<Driver> {
  const body: { reason: string; until?: string; durationMinutes?: number } = { reason: opts.reason };
  if (typeof opts.durationMinutes === 'number') body.durationMinutes = opts.durationMinutes;
  else if (opts.until) body.until = opts.until;
  const response = await fetchWithAuth(`/drivers/admin/${id}/suspend`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
  const data = await response.json();
  return data.data || data;
}

// Gỡ tạm khoá nhận chuyến (mở sớm).
export async function unsuspendDriver(id: string, note?: string): Promise<Driver> {
  const response = await fetchWithAuth(`/drivers/admin/${id}/unsuspend`, {
    method: 'POST',
    body: JSON.stringify({ note: note?.trim() || undefined }),
  });
  const data = await response.json();
  return data.data || data;
}

// Bật/tắt khoá ẩn nhận chuyến (admin-only, im lặng: không push/socket tới tài xế).
export async function setDriverHiddenTripLock(
  id: string,
  hidden: boolean,
  note?: string,
): Promise<Driver> {
  const body: { hidden: boolean; note?: string } = { hidden };
  if (note?.trim()) body.note = note.trim();
  const response = await fetchWithAuth(`/drivers/admin/${id}/hidden-trip-lock`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
  const data = await response.json();
  return data.data || data;
}

export type DriverApprovalAction =
  | 'APPROVED'
  | 'REJECTED'
  | 'SUBMITTED'
  | 'MOVED_BACK_TO_PENDING'
  | 'BANNED'
  | 'UNBANNED'
  | 'SUSPENDED'
  | 'UNSUSPENDED'
  | 'HIDDEN_TRIP_LOCKED'
  | 'HIDDEN_TRIP_UNLOCKED';

export type DriverApprovalEvent = {
  id: string;
  driverId: string;
  action: DriverApprovalAction;
  reason: string | null;
  note?: string | null;
  byAdminUserId: string | null;
  byAdmin?: {
    id: string;
    fullName?: string | null;
    phone?: string | null;
  } | null;
  createdAt: string;
};

export async function getDriverApprovalHistory(id: string): Promise<DriverApprovalEvent[]> {
  const response = await fetchWithAuth(`/drivers/admin/${id}/approval-history`);
  const data = await response.json();
  return data.data || data;
}

// CSKH "lịch sử làm việc" với tài xế (timeline).
export type DriverCallEventType =
  | 'CALLED'      // Gọi được
  | 'UNREACHED'   // Không nghe máy
  | 'CALLBACK'    // Hẹn gọi lại
  | 'HANDLED'     // Đã xử lý
  | 'REMINDER'    // Nhắc nhở
  | 'NOTE';       // Ghi chú

export type DriverCallEvent = {
  id: string;
  type: DriverCallEventType;
  note?: string | null;
  byAdminUserId: string | null;
  byAdmin?: { id: string; fullName?: string | null; phone?: string | null } | null;
  createdAt: string;
};

export async function getDriverCallHistory(id: string): Promise<DriverCallEvent[]> {
  const response = await fetchWithAuth(`/drivers/admin/${id}/customer-call-history`);
  const data = await response.json();
  return data.data || data;
}

// Loại liên hệ (CALLED/UNREACHED/CALLBACK) tự tick "đã gọi" phía backend.
export async function recordDriverCall(
  id: string,
  body: { type: DriverCallEventType; note?: string },
): Promise<DriverCallEvent> {
  const response = await fetchWithAuth(`/drivers/admin/${id}/customer-call`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
  const data = await response.json();
  return data.data || data;
}

export async function updateDriverServices(id: string, enabledServices: string[]): Promise<Driver> {
  const response = await fetchWithAuth(`/drivers/admin/${id}/services`, {
    method: 'PATCH',
    body: JSON.stringify({ enabledServices }),
  });
  const data = await response.json();
  return data.data || data;
}

export async function updateDriverProfile(
  id: string,
  data: {
    fullName?: string;
    vehicleRegistration?: {
      plateNumber?: string;
      brand?: string;
      model?: string;
      color?: string;
      /** TỔNG ghế kể cả ghế lái. BE chỉ nhận 5 hoặc 7 (`@IsIn([5,7])`). */
      seats?: number;
    };
    // S3 key ảnh giấy xác nhận HTX (admin upload hộ). Gửi = tải lên/thay ảnh.
    htxConfirmationImage?: string;
  },
): Promise<Driver> {
  const response = await fetchWithAuth(`/drivers/admin/${id}/profile`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
  const json = await response.json();
  return json.data || json;
}

// Admin đặt tỉnh hoạt động của tài (PUT /drivers/admin/:id/provinces).
// `provinceCodes` (mã gis) là khoá chính: thắng `provinceIds` khi có cả hai. `provinceIds` (id tỉnh
// cũ) gửi kèm cho ảnh backend cũ lúc rollback — ảnh đó chỉ hiểu `provinceIds`. Backend trả 400
// VAL_003 nếu thiếu CẢ HAI trường; mảng rỗng là lệnh "gỡ hết tỉnh" (tài không bật được Sẵn sàng).
export async function updateDriverProvinces(
  id: string,
  selection: { provinceCodes: string[]; provinceIds?: number[] },
): Promise<Driver> {
  const response = await fetchWithAuth(`/drivers/admin/${id}/provinces`, {
    method: 'PUT',
    body: JSON.stringify(selection),
  });
  const json = await response.json();
  return json.data || json;
}

// Get surviving provinces (34 provinces after 2025 merger). Mỗi mục có `id` (tỉnh cũ) + `gisCode`.
export async function getSurvivingProvinces(): Promise<AdminUnit[]> {
  const response = await fetchWithAuth('/drivers/provinces');
  const json = await response.json();
  return json.data || json;
}

/**
 * Danh sách 34 tỉnh (mã gis) cho bộ lọc/nhãn tỉnh của chuyến. Lấy từ `/drivers/provinces` — cùng
 * nguồn với màn tài xế; backend để route này KHÔNG có guard nào nên không đòi quyền master-data
 * như `/pricing/macro-rules/provinces`. Backend trả `gisCode` + `name` ('01' = "Nội đô Hà Nội");
 * dòng thiếu `gisCode` (backend cũ) bị bỏ — mã `code` cũ KHÔNG phải mã gis.
 */
export async function getProvinceOptions(): Promise<ProvinceOption[]> {
  const response = await fetchWithAuth('/drivers/provinces');
  const json = await response.json();
  return parseProvinceOptions(json.data ?? json);
}

// ── Điểm uy tín & đánh giá tài xế ────────────────────────────────────────────
// ⚠️ Đường dẫn là `/admin/driver-reputation/...` (KHÁC mẫu `/drivers/admin/...`
// ở trên) — theo đúng hợp đồng API, đừng "sửa cho đồng bộ".
// Chỉ số `null` nghĩa là CHƯA CÓ DỮ LIỆU, không phải 0 — xem
// src/lib/driver-reputation-format.ts trước khi render.

export async function getDriverReputation(driverId: string): Promise<DriverReputation> {
  const response = await fetchWithAuth(`/admin/driver-reputation/${driverId}`);
  const json = await response.json();
  return json.data || json;
}

export async function getDriverRatings(
  driverId: string,
  params: { limit?: number; offset?: number } = {},
): Promise<{ items: DriverTripRating[]; total: number }> {
  const query = new URLSearchParams();
  if (params.limit != null) query.set('limit', String(params.limit));
  if (params.offset != null) query.set('offset', String(params.offset));
  const qs = query.toString();
  const response = await fetchWithAuth(
    `/admin/driver-reputation/${driverId}/ratings${qs ? `?${qs}` : ''}`,
  );
  const json = await response.json();
  return json.data || json;
}

/**
 * Bảng xếp hạng điểm uy tín (trang /driver-reputation, tab "Bảng xếp hạng").
 *
 * Phân trang Ở BACKEND (limit/offset) chứ không tải hết rồi cắt ở client như
 * vài màn cũ: bảng này quét toàn bộ tài xế (~11.7k dòng).
 *
 * `minRatings` mặc định 1 — xem `buildRankingQuery`. Muốn xem cả tài chưa có
 * đánh giá thì truyền THẲNG 0.
 */
export async function getDriverReputationRanking(
  params: RankingQueryInput = {},
): Promise<DriverReputationRanking> {
  const qs = buildRankingQuery(params);
  const response = await fetchWithAuth(`/admin/driver-reputation${qs ? `?${qs}` : ''}`);
  const json = await response.json();
  const data = json.data || json;
  // Backend cũ (chưa có endpoint) hoặc payload lạ ⇒ danh sách rỗng, KHÔNG undefined:
  // nơi gọi map thẳng `items` nên undefined là màn hình trắng kèm lỗi runtime.
  return {
    items: Array.isArray(data?.items) ? data.items : [],
    total: Number(data?.total) || 0,
    minRatingsToShow: Number(data?.minRatingsToShow) || 0,
  };
}

/**
 * Đánh giá mới nhất TOÀN HỆ THỐNG (tab "Đánh giá gần đây").
 * `maxStars` = lọc "chỉ xem đánh giá thấp" — thứ admin cần theo dõi hằng ngày.
 */
export async function getRecentDriverRatings(
  params: RecentRatingsQueryInput = {},
): Promise<{ items: RecentDriverRating[]; total: number }> {
  const qs = buildRecentRatingsQuery(params);
  const response = await fetchWithAuth(
    `/admin/driver-reputation/ratings/recent${qs ? `?${qs}` : ''}`,
  );
  const json = await response.json();
  const data = json.data || json;
  return {
    items: Array.isArray(data?.items) ? data.items : [],
    total: Number(data?.total) || 0,
  };
}

export type EInvoiceStatus =
  | 'PENDING'
  | 'SUBMITTING'
  | 'SUBMITTED'
  | 'ISSUED'
  | 'FAILED_RETRYABLE'
  | 'FAILED_PERMANENT'
  | 'SKIPPED';

export type AdminInvoiceState = {
  id: string;
  status: EInvoiceStatus | string;
  skipReason: string | null;
  invNo: string | null;
  invSeries?: string | null;
  lookupCode: string | null;
  lookupUrl: string | null;
  issuedAt: string | null;
  invDate: string;
  attempts: number;
  lastErrorCode: string | null;
  lastError: string | null;
  nextAttemptAt: string | null;
};

export type AdminInvoiceRow = {
  id: string;
  tripDate: string;
  bookingCode: string;
  contractNo: string;
  pickupAddress: string;
  dropoffAddress: string;
  totalWithVat: number;
  vat: number;
  vehiclePlate: string;
  transportCompanyName: string;
  // Thông tin xuất hoá đơn VAT (snapshot lúc complete). null ⇒ "Khách lẻ".
  customerName?: string | null;
  vatInfo?: {
    companyName?: string | null;
    taxCode?: string | null;
    companyAddress?: string | null;
    invoiceEmail?: string | null;
  } | null;
  // Trạng thái hoá đơn điện tử MISA (S6). null = chưa có dòng `invoices` (cờ MISA tắt / ngoài cửa sổ START_AT / chưa tới lượt).
  invoice?: AdminInvoiceState | null;
};

export type AdminInvoiceListResponse = {
  data: AdminInvoiceRow[];
  meta: { page: number; limit: number; total: number; totalPages: number };
};

export type ReopenAdminInvoiceBody = {
  reason: string;
  confirmNotIssuedManually: boolean;
};

export type ReopenAdminInvoiceResponse = {
  id: string;
  status: 'PENDING';
};

/**
 * Mở lại một dòng hoá đơn MISA đang kẹt (FAILED_RETRYABLE / FAILED_PERMANENT / SKIPPED) về PENDING.
 * Gate bằng quyền đặc biệt `invoice-reopen` ở backend (`POST /admin/invoices/:id/reopen`).
 */
export async function reopenAdminInvoice(
  invoiceId: string,
  body: ReopenAdminInvoiceBody,
): Promise<ReopenAdminInvoiceResponse> {
  const response = await fetchWithAuth(`/admin/invoices/${encodeURIComponent(invoiceId)}/reopen`, {
    method: 'POST',
    body: JSON.stringify({
      reason: body.reason.trim(),
      confirmNotIssuedManually: body.confirmNotIssuedManually,
    }),
  });
  return unwrap<ReopenAdminInvoiceResponse>(response);
}

// Returns a Blob of the contract PDF. Caller wires the download (object URL + click).
export async function downloadAdminContractPdf(bookingId: string): Promise<Blob> {
  const response = await fetchWithAuth(`/bookings/admin/${bookingId}/contract.pdf`);
  return response.blob();
}

export async function getAdminInvoices(params: {
  page?: number;
  limit?: number;
  from?: string;
  to?: string;
  search?: string;
  transportCompanyId?: string;
  driverId?: string;
} = {}): Promise<AdminInvoiceListResponse> {
  const q = new URLSearchParams();
  q.set('page', String(params.page ?? 1));
  q.set('limit', String(params.limit ?? 20));
  if (params.from) q.set('from', params.from);
  if (params.to) q.set('to', params.to);
  if (params.search) q.set('search', params.search);
  if (params.transportCompanyId) q.set('transportCompanyId', params.transportCompanyId);
  if (params.driverId) q.set('driverId', params.driverId);
  const response = await fetchWithAuth(`/bookings/admin/invoices?${q.toString()}`);
  return unwrap<AdminInvoiceListResponse>(response);
}

// Download the e-contract PDF for a booking. Hits the admin endpoint backed by
// the SAME ContractService as the customer/driver apps, so the document is
// byte-for-byte identical across all three. Returns the raw PDF blob; the caller
// triggers the browser download.
export async function getAdminContractPdfBlob(bookingId: string): Promise<Blob> {
  const response = await fetchWithAuth(`/bookings/admin/${bookingId}/contract.pdf`);
  return response.blob();
}

export async function getBookings(params: {
  page?: number;
  limit?: number;
  status?: string;
  // UUID — used by UserBookingsCard for direct customer-detail drill-down.
  // BE validates UUID format; invalid input is silently dropped.
  customerId?: string;
  driverId?: string;
  processingState?: 'unclaimed' | 'claimed';
  // LEGACY (bỏ tuyến 10/2026): chuyến mới KHÔNG còn routeId, nên tham số này chỉ còn lọc
  // được chuyến LỊCH SỬ tạo trước khi bỏ tuyến. Numeric route id → exact match.
  routeId?: number;
  // Lọc theo TỈNH (mã gis, '01'…): chuyến có điểm ĐÓN HOẶC điểm TRẢ thuộc tỉnh đó. 'none' =
  // chuyến còn thiếu mã tỉnh ở ít nhất một đầu (tín hiệu soát lỗi). BE bỏ qua giá trị sai dạng
  // và chưa deploy thì bỏ qua cả tham số — không bao giờ 400.
  provinceCode?: string;
  // Free-text search — BE LIKE %q% on customer name/phone OR driver name/phone
  // OR the senderInfo snapshot name/phone (tên/SĐT lưu trên chuyến lúc đặt).
  q?: string;
  // Booking ID prefix match — BE casts UUID to text and matches 'q%'.
  bookingId?: string;
  // Sắp xếp server-side (sắp cả bảng, không chỉ trang hiện tại). BE whitelist cột:
  // createdAt|updatedAt|completedAt|price|status|scheduledTime. Mặc định createdAt DESC.
  sortBy?: string;
  order?: 'ASC' | 'DESC';
  // Lọc loại chuyến cho 2 tab admin "Chuyến thường / Đặt lịch". true = đặt lịch
  // (scheduledTime IS NOT NULL), false = thường (IS NULL). undefined = không lọc (tab "Tất cả").
  scheduled?: boolean;
  // Lọc "gọi check khách": 'called' = đã gọi được, 'unreached' = gọi không được,
  // 'uncalled' = chưa gọi. undefined = không lọc.
  customerCall?: CustomerCallFilter;
  // Lọc khoảng ngày ĐẶT chuyến (createdAt) — VN-local YYYY-MM-DD. Backend hiểu ranh giới VN (+07:00).
  from?: string;
  to?: string;
  // true = chỉ chuyến do ĐẠI LÝ đặt hộ (booking.agentUserId IS NOT NULL). Nguồn của trang
  // "Đơn đặt hộ" — trước đây trang đó đọc bảng multi_stop_order (rỗng trên prod) nên hiện trắng.
  // undefined = không lọc.
  agentOnly?: boolean;
  // Lọc riêng từng pha gọi CSKH. Hai pha độc lập nên dùng đồng thời được, vd
  // callBefore='called' + callAfter='uncalled' = "đã gọi trước, CHƯA gọi lại sau hoàn thành".
  callBefore?: CustomerCallFilter;
  callAfter?: CustomerCallFilter;
  // ─── Hàng đợi CSKH (/crm-queue) ────────────────────────────────────────────
  // Chỉ chuyến admin này đang GIỮ VIỆC chưa xong ở một trong hai pha (BE lọc
  // callBeforeById/callAfterById + trạng thái CLAIMED).
  claimedBy?: string;
  // CSV trạng thái cần loại trừ, vd 'COMPLETED,CANCELLED'.
  excludeStatus?: string;
  // true = chỉ chuyến hoàn thành quá lâu mà chưa gọi sau. Ngưỡng giờ do BE đọc từ
  // system_config (CSKH_CALL_AFTER_OVERDUE_HOURS) — FE cố ý KHÔNG biết con số này.
  overdue?: boolean;
  // true = việc ĐANG có người giữ (CLAIMED chưa ghi kết quả), của BẤT KỲ ai. Khác
  // `claimedBy` (chỉ việc của một người). Nguồn của tab "Đang giữ".
  claimed?: boolean;
  // Cờ "chuyến test": 'exclude' = ẩn chuyến test, 'only' = chỉ chuyến test.
  // undefined = hiện cả hai (mặc định — admin phải thấy chuyến mình đánh dấu để
  // sửa nếu gạt nhầm). Caller truyền undefined thay vì 'all' để param không bị
  // gửi thừa, và để an toàn khi backend chưa deploy.
  testFilter?: TestTripFilter;
  // Ô "Tìm theo địa chỉ" của danh sách chuyến: BE khớp điểm ĐÓN hoặc điểm TRẢ, BỎ DẤU
  // (gõ "da nang" ra "Đà Nẵng"). Gửi NGUYÊN VĂN chuỗi admin gõ — việc bỏ dấu/tách token
  // do BE làm, để hai vế so khớp dùng chung một bảng map. BE dùng POSITION nên `%`/`_`
  // là ký tự thường, không phải wildcard. undefined/rỗng = không lọc.
  address?: string;
  // Cờ "chuyến trùng": 'exclude' = ẩn chuyến trùng, 'only' = chỉ chuyến trùng.
  // undefined = hiện cả hai (mặc định — cùng lý do với `testFilter`: admin phải thấy
  // chuyến mình đánh dấu để sửa nếu gạt nhầm), và để an toàn khi backend chưa deploy.
  duplicateFilter?: DuplicateTripFilter;
  // Tab "Huỷ sau khi nhận": 'afterAccept' = chuyến huỷ mà ĐÃ có tài xế (BE lọc
  // driverId IS NOT NULL). CHỈ có nghĩa kèm status='CANCELLED' — gửi một mình thì BE bỏ qua.
  // undefined = không lọc (và an toàn khi backend chưa deploy).
  cancelledState?: 'afterAccept';
  // Cờ "Admin đặt": 'only' = chỉ chuyến Admin tạo, 'exclude' = ẩn chuyến Admin tạo.
  // undefined = hiện cả hai (mặc định — an toàn khi backend chưa deploy).
  adminCreatedFilter?: AdminCreatedTripFilter;
  // Cờ "Bao xe 2 chiều": 'only' = chỉ chuyến 2 chiều, 'exclude' = chỉ chuyến 1 chiều.
  roundTripFilter?: 'only' | 'exclude';
} = {}): Promise<{ data: Booking[]; total: number; page: number; limit: number; totalPages: number }> {
  const query = new URLSearchParams({
    page: params.page?.toString() || '1',
    limit: params.limit?.toString() || '20',
    ...(params.status && { status: params.status }),
    ...(params.customerId && { customerId: params.customerId }),
    ...(params.driverId && { driverId: params.driverId }),
    ...(params.processingState && { processingState: params.processingState }),
    ...(params.routeId !== undefined && { routeId: String(params.routeId) }),
    ...(params.provinceCode && { provinceCode: params.provinceCode }),
    ...(params.q && { q: params.q }),
    ...(params.bookingId && { bookingId: params.bookingId }),
    ...(params.sortBy && { sortBy: params.sortBy }),
    ...(params.order && { order: params.order }),
    ...(params.scheduled !== undefined && { scheduled: String(params.scheduled) }),
    ...(params.customerCall && { customerCall: params.customerCall }),
    ...(params.from && { from: params.from }),
    ...(params.to && { to: params.to }),
    ...(params.agentOnly && { agentOnly: 'true' }),
    ...(params.callBefore && { callBefore: params.callBefore }),
    ...(params.callAfter && { callAfter: params.callAfter }),
    ...(params.claimedBy && { claimedBy: params.claimedBy }),
    ...(params.excludeStatus && { excludeStatus: params.excludeStatus }),
    ...(params.overdue && { overdue: 'true' }),
    ...(params.claimed && { claimed: 'true' }),
    ...(params.testFilter && { testFilter: params.testFilter }),
    ...(params.address && { address: params.address }),
    ...(params.duplicateFilter && { duplicateFilter: params.duplicateFilter }),
    ...(params.cancelledState && { cancelledState: params.cancelledState }),
    ...(params.adminCreatedFilter && { adminCreatedFilter: params.adminCreatedFilter }),
    ...(params.roundTripFilter && { roundTripFilter: params.roundTripFilter }),
  });

  const response = await fetchWithAuth(`/bookings/admin/list?${query.toString()}`);
  const result = await response.json();
  return {
    data: result.data || [],
    total: result.meta?.total ?? result.total ?? 0,
    page: result.meta?.page ?? result.page ?? 1,
    limit: result.meta?.limit ?? result.limit ?? 20,
    totalPages: result.meta?.totalPages ?? result.totalPages ?? 1,
  };
}

// Admin clicks "Nhận xử lý" on a PROCESSING booking — backend stamps
// adminClaimedAt/By, scheduler stops the 5-min auto-cancel + Telegram nags.
export async function claimProcessingBooking(id: string): Promise<Booking> {
  const response = await fetchWithAuth(`/bookings/admin/${id}/claim`, {
    method: 'POST',
  });
  const result = await response.json();
  return result.data || result;
}

export async function getBookingDetails(id: string): Promise<Booking> {
  const response = await fetchWithAuth(`/bookings/admin/${id}`);
  const result = await response.json();
  return result.data;
}

export async function updateBookingStatus(id: string, status: BookingStatus, note?: string): Promise<Booking> {
  const response = await fetchWithAuth(`/bookings/admin/${id}/status`, {
    method: 'POST',
    body: JSON.stringify({ status, ...(note && { note }) }),
  });
  const result = await response.json();
  return result.data;
}

/**
 * Gạt công tắc "chuyến test". Backend loại chuyến khỏi mọi số liệu tổng hợp
 * (dashboard, tài chính, hoá đơn VAT, đối soát HTX) và ghi vết vào adminNote.
 *
 * Trả về payload GỌN `{ id, isTestTrip }` — CỐ Ý không phải cả Booking: response
 * của backend không kèm quan hệ customer/driver, nên caller phải vá đúng field
 * `isTestTrip` vào state chứ đừng thay cả object (sẽ làm trắng dialog chi tiết).
 *
 * Lưu ý nghiệp vụ: nếu chuyến ĐÃ hoàn thành thì tiền (ví tài xế, hoa hồng) đã
 * chuyển rồi — cờ này chỉ giấu chuyến khỏi báo cáo, không hoàn tiền. Muốn đảo
 * ngược thật phải dùng `voidCompletedBooking`.
 */
export async function setBookingTestFlag(
  id: string,
  isTest: boolean,
): Promise<{ id: string; isTestTrip: boolean }> {
  const response = await fetchWithAuth(`/bookings/admin/${id}/test-flag`, {
    method: 'POST',
    body: JSON.stringify({ isTest }),
  });
  return unwrap<{ id: string; isTestTrip: boolean }>(response);
}

/**
 * Gạt công tắc "chuyến trùng" — nhãn vận hành cho chuyến khách đặt lặp, CSKH khỏi gọi lại.
 *
 * ⚠️ KHÔNG cùng hệ quả với `setBookingTestFlag` dù cơ chế giống hệt. Cờ này KHÔNG đụng
 * tiền, KHÔNG loại chuyến khỏi báo cáo/hoá đơn/đối soát, KHÔNG đụng hàng đợi CSKH — chuyến
 * trùng vẫn nằm trong /crm-queue. Backend chỉ ghi cột + để lại vết trong adminNote.
 *
 * Trả về payload GỌN `{ id, isDuplicateTrip }` — CỐ Ý không phải cả Booking (giống
 * `setBookingTestFlag`): response không kèm quan hệ customer/driver, caller phải vá đúng
 * field vào state chứ đừng thay cả object (sẽ làm trắng dialog chi tiết).
 *
 * Quyền: endpoint yêu cầu function `bookings`. User CSKH tuyến đầu (chỉ có `crm-queue`) mở
 * dialog từ /crm-queue sẽ nhận 403 — ĐÃ BIẾT và chấp nhận, y hệt công tắc chuyến test.
 */
export async function setBookingDuplicateFlag(
  id: string,
  isDuplicate: boolean,
): Promise<{ id: string; isDuplicateTrip: boolean }> {
  const response = await fetchWithAuth(`/bookings/admin/${id}/duplicate-flag`, {
    method: 'POST',
    body: JSON.stringify({ isDuplicate }),
  });
  return unwrap<{ id: string; isDuplicateTrip: boolean }>(response);
}

/**
 * [DISABLED 2026-08-24] KHÔNG CÒN CALLER. Cột "Ghi chú" (ô nhập `adminMemo`) đã bị gỡ khỏi
 * danh sách chuyến ngay trong ngày nó lên prod — vận hành thấy nó chiếm chỗ của cột
 * "Gọi trước HT" quan trọng hơn.
 *
 * GIỮ LẠI hàm này (và cột DB + endpoint `PUT /bookings/admin/:id/memo`) chứ không xoá:
 * dữ liệu admin đã gõ trong ngày vẫn nằm nguyên trong `booking.adminMemo`, và nếu dựng
 * lại ô nhập ở đâu đó thì chỉ cần gọi lại. Xoá hàm là mất luôn tài liệu về contract.
 *
 * ⚠️ Muốn dùng lại thì phải dựng lại CẢ chỗ hiển thị — hiện KHÔNG có UI nào đọc
 * `booking.adminMemo`, nên gọi hàm này sẽ ghi vào một cột không ai nhìn thấy.
 *
 * Ghi ĐÈ memo vận hành của admin cho một chuyến.
 *
 * `memo` là chuỗi BẮT BUỘC — backend cố ý không nhận `null`/thiếu field: endpoint này ghi
 * đè, nên một request `{}` do lỗi client sẽ xoá trắng ghi chú người khác vừa gõ. Muốn xoá
 * thì gửi chuỗi rỗng, backend trim rồi ghi NULL.
 *
 * Trả về payload GỌN `{ id, adminMemo }` — CỐ Ý không phải cả Booking (giống
 * `setBookingTestFlag`): response không kèm quan hệ customer/driver, nên caller phải vá
 * đúng field `adminMemo` vào state chứ đừng thay cả object (sẽ làm trắng dòng/dialog).
 */
export async function updateBookingAdminMemo(
  id: string,
  memo: string,
): Promise<{ id: string; adminMemo: string | null }> {
  const response = await fetchWithAuth(`/bookings/admin/${id}/memo`, {
    method: 'PUT',
    body: JSON.stringify({ memo }),
  });
  return unwrap<{ id: string; adminMemo: string | null }>(response);
}

// CSKH ghi nhận đã gọi check khách cho chuyến (append-only + denormalize trạng thái
// mới nhất lên booking). note nội bộ, tách khỏi booking.note (không lộ cho tài/khách).
export async function recordBookingCustomerCall(
  bookingId: string,
  body: { status: CustomerCallStatus; note?: string; reason?: string },
): Promise<void> {
  await fetchWithAuth(`/bookings/admin/${bookingId}/customer-call`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/**
 * Danh mục lý do cho dropdown "gọi check khách". Đọc từ system_config ở backend nên
 * ops sửa được qua trang Cài đặt mà không cần deploy lại admin.
 */
export async function getCustomerCallReasons(): Promise<string[]> {
  const response = await fetchWithAuth('/bookings/admin/customer-call-reasons');
  return unwrap<string[]>(response);
}

// Lịch sử gọi check của 1 chuyến (mới nhất trước) — hiển thị trong dialog chi tiết.
export async function getBookingCustomerCallHistory(bookingId: string): Promise<BookingCustomerCallEvent[]> {
  const response = await fetchWithAuth(`/bookings/admin/${bookingId}/customer-call-history`);
  return unwrap<BookingCustomerCallEvent[]>(response);
}

// Void a COMPLETED booking (reverse commission + affiliate clawback + CANCELLED).
// Requires the "password cấp 2" (same as wallet adjustments).
export async function voidCompletedBooking(
  id: string,
  secondaryPassword: string,
  reason?: string,
): Promise<{ success: boolean; affiliateClawedBack: number }> {
  const response = await fetchWithAuth(`/bookings/admin/${id}/void`, {
    method: 'POST',
    body: JSON.stringify({ secondaryPassword, ...(reason && { reason }) }),
  });
  const result = await response.json();
  return result.data ?? result;
}

/**
 * Danh sách tài xế cho màn gán chuyến.
 *
 * `scheduledFrom`/`scheduledTo` (ISO) = khung giờ đón của chuyến đang tạo/đang
 * đổi tài. Backend dùng nó để chỉ ẩn tài THẬT SỰ chồng giờ; không gửi thì backend
 * coi như chuyến đi ngay, và tài đang giữ cam kết ở khung khác vẫn hiện.
 */
export async function getAvailableDrivers(opts?: {
  lat?: number;
  long?: number;
  scheduledFrom?: string;
  scheduledTo?: string;
  /** Chuyến đang đổi tài — không tính là cam kết cản trở của tài đang giữ nó. */
  excludeBookingId?: string;
  /**
   * Hiện CẢ tài đang chồng giờ (ca chiều về: khách đặt lượt về cho ĐÚNG tài đang
   * chở lượt đi). Backend chỉ nới bước lọc chồng giờ — gate duyệt/hồ sơ/khoá giữ
   * nguyên. Tài lọt thêm luôn mang `overlapsCandidate: true` → nhãn đỏ cảnh báo.
   */
  includeBusy?: boolean;
}): Promise<Driver[]> {
  const query = new URLSearchParams();
  if (opts?.lat) query.set('lat', String(opts.lat));
  if (opts?.long) query.set('long', String(opts.long));
  if (opts?.scheduledFrom) query.set('scheduledFrom', opts.scheduledFrom);
  if (opts?.scheduledTo) query.set('scheduledTo', opts.scheduledTo);
  if (opts?.excludeBookingId) query.set('excludeBookingId', opts.excludeBookingId);
  // Chỉ gửi khi BẬT: backend đọc 'true'/'1', và không gửi = hành vi cũ y nguyên.
  if (opts?.includeBusy) query.set('includeBusy', 'true');
  const response = await fetchWithAuth(`/bookings/admin/available-drivers?${query.toString()}`);
  const result = await response.json();
  return result.data;
}

export async function reassignBooking(bookingId: string, driverId: string): Promise<Booking> {
  const response = await fetchWithAuth(`/bookings/admin/${bookingId}/reassign`, {
    method: 'PUT',
    body: JSON.stringify({ driverId }),
  });
  const result = await response.json();
  return result.data;
}

export interface AdminReopenBookingResult extends Booking {
  reopened: boolean;
  previousStatus?: string;
  reopenedToStatus?: string;
  refundedAmount?: number;
  removedDriverId?: string;
}

/**
 * Admin gỡ tài xế khỏi chuyến đã nhận (ACCEPTED / ARRIVED / DELAYED_WAITING) và
 * tự động phát lại chuyến để tìm tài xế mới.
 */
export async function adminReopenBooking(
  bookingId: string,
  payload: { reason: string; refundCommission?: boolean },
): Promise<AdminReopenBookingResult> {
  const response = await fetchWithAuth(`/bookings/admin/${bookingId}/reopen`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const result = await response.json();
  return result.data;
}

// ─── Pass chuyến vào Nhóm Zalo qua Vizio MCP ────────────────────────────────

export interface ZaloPassProvinceCatalogEntry {
  provinceKey: string;
  provinceLabel: string;
  defaultGroupId: string;
  defaultGroupName: string;
}

export interface ZaloPassConfig {
  vizioUrl: string;
  mcpKey: string;
  channelId: string;
  defaultGroupId: string;
  defaultGroupName: string;
  mentionAll: boolean;
  autoPassOnCreate: boolean;
  provinceGroupMap: Record<string, { groupId: string; groupName?: string }>;
  provinceCatalog: ZaloPassProvinceCatalogEntry[];
}

export interface VizioZaloGroup {
  id: string;
  name: string;
  totalMember?: number;
  avatar?: string;
}

export interface VizioZaloChannel {
  channel_id: string;
  name: string;
  type: string;
  status: string;
  phone?: string;
  zalo_name?: string;
}

export interface SendBookingZaloPassResult {
  success: boolean;
  bookingId: string;
  groupId: string;
  groupName: string;
  mentionAll: boolean;
  matchedProvinceKey: string | null;
  matchedProvinceLabel: string | null;
  isFallbackDefault: boolean;
  message: string;
}

export async function getZaloPassConfig(): Promise<ZaloPassConfig> {
  const response = await fetchWithAuth('/bookings/admin/zalo-pass/config');
  return unwrap<ZaloPassConfig>(response);
}

export async function updateZaloPassConfig(
  dto: Partial<Omit<ZaloPassConfig, 'provinceCatalog'>>,
): Promise<ZaloPassConfig> {
  const response = await fetchWithAuth('/bookings/admin/zalo-pass/config', {
    method: 'PUT',
    body: JSON.stringify(dto),
  });
  return unwrap<ZaloPassConfig>(response);
}

export async function getZaloPassGroups(opts?: {
  vizioUrl?: string;
  mcpKey?: string;
  channelId?: string;
  refresh?: boolean;
}): Promise<{
  channels: VizioZaloChannel[];
  channelId: string;
  channelName: string;
  total: number;
  groups: VizioZaloGroup[];
}> {
  const q = new URLSearchParams();
  if (opts?.vizioUrl) q.set('vizioUrl', opts.vizioUrl);
  if (opts?.mcpKey) q.set('mcpKey', opts.mcpKey);
  if (opts?.channelId) q.set('channelId', opts.channelId);
  if (opts?.refresh) q.set('refresh', '1');
  const qs = q.toString();
  const response = await fetchWithAuth(`/bookings/admin/zalo-pass/groups${qs ? `?${qs}` : ''}`);
  return unwrap(response);
}

export async function sendBookingPassToZalo(
  bookingId: string,
  body?: { message?: string; groupId?: string; mentionAll?: boolean },
): Promise<SendBookingZaloPassResult> {
  const response = await fetchWithAuth(`/bookings/admin/zalo-pass/${bookingId}/send`, {
    method: 'POST',
    body: JSON.stringify(body ?? {}),
  });
  return unwrap<SendBookingZaloPassResult>(response);
}


// Look up a customer by exact phone (create-booking form "Kiểm tra" button, và ô
// chọn khách khi gán voucher TARGETED ở trang khuyến mãi).
//
// `id` là field MỚI của backend. Giữ `?? null` thay vì coi là bắt buộc để bản BE cũ
// (chưa deploy xong) không làm vỡ form tạo chuyến — lúc đó chỉ phần gán voucher là
// chưa dùng được, và UI báo rõ chứ không im lặng gán nhầm.
export async function lookupCustomerByPhone(
  phone: string,
): Promise<{ exists: boolean; id: string | null; fullName: string | null }> {
  const response = await fetchWithAuth(`/users/admin/by-phone?phone=${encodeURIComponent(phone)}`);
  const result = await response.json();
  const data = result.data ?? {};
  return {
    exists: !!data.exists,
    id: data.id ?? null,
    fullName: data.fullName ?? null,
  };
}

// Price estimate for the create-booking form "Tính giá" button.
export async function estimateTripPrice(body: {
  pickup: { address: string; lat: number; long: number };
  dropoff: { address: string; lat: number; long: number };
  serviceType?: 'RIDE' | 'DELIVERY' | 'CARPOOL';
  requestedVehicleType?: 'CAR_4' | 'CAR_7';
  // CARPOOL nhân giá theo số ghế — truyền vào để ước tính khớp giá tạo chuyến.
  requestedSeats?: number;
  // Voucher áp thử để xem giá sau giảm. BE validate ở context admin (userId =
  // admin); với voucher công khai (pointCost=0) kết quả khớp lúc tạo chuyến.
  promotionId?: number;
  // Thời điểm đi (ISO) — quyết định phụ phí cuối tuần/lễ theo NGÀY ĐI, không phải
  // ngày đặt. Bỏ trống (đi ngay) → backend tính theo hiện tại.
  departureTime?: string;
  // Bao xe 2 chiều (chỉ áp cho RIDE).
  isRoundTrip?: boolean;
  returnScheduledTime?: string;
  returnScheduledToTime?: string;
}): Promise<{
  price: number;
  finalPrice: number;
  distanceKm?: number;
  discount?: number;
  priceBeforeDiscount?: number;
  breakdown?: Booking['priceBreakdown'];
}> {
  const response = await fetchWithAuth('/pricing/calculate', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  const result = await response.json();
  const data = result.data ?? result;
  return {
    price: data.price,
    finalPrice: data.finalPrice,
    distanceKm: data.distanceKm,
    discount: data.discount,
    // VAT-inclusive total trước khi trừ khuyến mãi — backend tính sẵn để hiển
    // thị giá gạch ngang chính xác (tránh tự cộng discount trước-thuế vào giá
    // sau-thuế gây lệch làm tròn).
    priceBeforeDiscount: data.breakdown?.priceBeforeDiscount,
    breakdown: data.breakdown,
  };
}

export async function createAdminBooking(data: {
  customerPhone: string;
  customerName?: string;
  pickupAddress: { address: string; lat: number; long: number };
  dropoffAddress: { address: string; lat: number; long: number };
  serviceType?: 'RIDE' | 'DELIVERY' | 'CARPOOL';
  requestedVehicleType?: 'CAR_4' | 'CAR_7';
  // Số lượng hành khách (default 1). Với CARPOOL nó nhân giá ở backend.
  requestedSeats?: number;
  // Tên các hành khách đi cùng (nếu có) — in lên hợp đồng/hoá đơn.
  passengerNames?: string[];
  // SĐT người đi cùng (tuỳ chọn). Gửi số đã chuẩn hoá; backend âm thầm bỏ số sai
  // định dạng và lưu null nếu trùng SĐT khách → không bao giờ làm hỏng việc tạo chuyến.
  companionPhone?: string;
  note?: string;
  driverId?: string;
  // ISO 8601 timestamp (e.g. new Date(...).toISOString()). Omit for an
  // immediate (SEARCHING) booking; set for a SCHEDULED trip.
  // For a pickup-window trip send scheduledTime = scheduledFromTime so a backend
  // without window support (whitelist strips the unknown fields) still schedules
  // at the window start instead of silently falling back to "now".
  scheduledTime?: string;
  // Pickup-window [from, to] (ISO). Backend with window support prefers these;
  // omit (all three undefined) for an immediate trip.
  scheduledFromTime?: string;
  scheduledToTime?: string;
  // Bao xe 2 chiều (RIDE only).
  isRoundTrip?: boolean;
  returnScheduledTime?: string;
  returnScheduledToTime?: string;
  // Voucher áp cho chuyến (tuỳ chọn). BE tính giảm giá, lưu lên booking và đếm
  // lượt dùng ở compl() — dùng lại y luồng khách tự đặt.
  promotionId?: number;
  /** Giá cước tự cấu hình (đã bao gồm thuế VAT, tối thiểu 150.000₫) */
  customPrice?: number;
  /** Tiền típ thêm cho tài xế (VNĐ, 0% hoa hồng/thuế, tối đa 1.000.000₫) */
  tipAmount?: number;
  /** Thông tin xuất hoá đơn VAT riêng cho chuyến (tuỳ chọn; bỏ trống = xuất dạng Khách lẻ) */
  vatInfo?: {
    companyName?: string;
    taxCode?: string;
    companyAddress?: string;
    invoiceEmail?: string;
  };
}): Promise<Booking> {
  const response = await fetchWithAuth('/bookings/admin/create', {
    method: 'POST',
    body: JSON.stringify(data),
  });
  const result = await response.json();
  return result.data || result;
}

/**
 * Đặt hộ: an ACTIVE agent (đại lý) creates ONE normal trip on a customer's behalf. Same body as
 * createAdminBooking MINUS driverId (an agent can't force-assign). The server injects agentUserId from
 * the JWT → the agent commission is credited at COMPLETE (driver→ví khuyến mại, user→ví affiliate).
 */
export async function createAgentBooking(data: {
  customerPhone: string;
  customerName?: string;
  pickupAddress: { address: string; lat: number; long: number };
  dropoffAddress: { address: string; lat: number; long: number };
  serviceType?: 'RIDE' | 'DELIVERY' | 'CARPOOL';
  requestedVehicleType?: 'CAR_4' | 'CAR_7';
  requestedSeats?: number;
  passengerNames?: string[];
  // SĐT người đi cùng (tuỳ chọn) — y hệt createAdminBooking.
  companionPhone?: string;
  note?: string;
  scheduledTime?: string;
  scheduledFromTime?: string;
  scheduledToTime?: string;
  isRoundTrip?: boolean;
  returnScheduledTime?: string;
  returnScheduledToTime?: string;
  promotionId?: number;
  /** Giá cước tự cấu hình (đã bao gồm thuế VAT, tối thiểu 150.000₫) */
  customPrice?: number;
  /** Tiền típ thêm cho tài xế (VNĐ, 0% hoa hồng/thuế, tối đa 1.000.000₫) */
  tipAmount?: number;
  /** Thông tin xuất hoá đơn VAT riêng cho chuyến đặt hộ (tuỳ chọn; bỏ trống = xuất dạng Khách lẻ) */
  vatInfo?: {
    companyName?: string;
    taxCode?: string;
    companyAddress?: string;
    invoiceEmail?: string;
  };
}): Promise<Booking> {
  const response = await fetchWithAuth('/agent/bookings', {
    method: 'POST',
    body: JSON.stringify(data),
  });
  const result = await response.json();
  return result.data || result;
}

export interface RetailPassengerInput {
  bookingId?: string;
  bookingCode?: string;
  shareLink?: string;
  name?: string;
  phone: string;
  pickupAddress: { address: string; lat: number; long: number };
  dropoffAddress: { address: string; lat: number; long: number };
  seats?: number;
  hasCustomPrice?: boolean;
  price?: number;
  minPrice?: number;
  needVat?: boolean;
  vatInfo?: {
    companyName?: string;
    taxCode?: string;
    companyAddress?: string;
    invoiceEmail?: string;
  };
}

export interface DriverReturnTripResult {
  id: string;
  code?: string;
  price: number;
  status: string;
  customerPhone?: string;
  customerName?: string;
  pickupAddress: { address: string; lat: number; long?: number; lng?: number };
  dropoffAddress: { address: string; lat: number; long?: number; lng?: number };
  driverId?: string;
  minPrice?: number;
  shareLink?: string;
  requestedSeats?: number;
  passengerNames?: string[];
  tripMode?: 'GROUP' | 'RETAIL';
  retailPassengers?: RetailPassengerInput[];
  createdBookings?: DriverReturnTripResult[];
  vatInfo?: {
    companyName?: string;
    taxCode?: string;
    companyAddress?: string;
    invoiceEmail?: string;
  };
}

/**
 * Tự đặt chuyến: tài xế tự đặt cuốc cho chính mình (hoặc chỉ định tài xế theo SĐT).
 * Hỗ trợ 2 chế độ:
 * - GROUP: Bao xe (1 chặng đón/trả chung, xuất VAT gộp).
 * - RETAIL: Khách lẻ (nhiều khách, đón/trả riêng, cấu hình giá từng khách, VAT riêng, hợp đồng riêng từng khách).
 */
export async function createDriverReturnTrip(data: {
  tripMode?: 'GROUP' | 'RETAIL';
  customerPhone?: string;
  customerName?: string;
  pickupAddress?: { address: string; lat: number; long: number };
  dropoffAddress?: { address: string; lat: number; long: number };
  customPrice: number;
  driverPhone?: string;
  note?: string;
  requestedSeats?: number;
  passengerNames?: string[];
  retailPassengers?: RetailPassengerInput[];
  vatInfo?: {
    companyName?: string;
    taxCode?: string;
    companyAddress?: string;
    invoiceEmail?: string;
  };
}): Promise<DriverReturnTripResult> {
  const response = await fetchWithAuth('/agent/bookings/return-trip', {
    method: 'POST',
    body: JSON.stringify(data),
  });
  const result = await response.json();
  if (!response.ok) {
    throw new Error(result.message || 'Không thể tự đặt chuyến');
  }
  return result.data || result;
}

/**
 * Tải hợp đồng điện tử PDF cho booking.
 * Cho phép truyền passengerIndex để tải hợp đồng riêng của từng khách lẻ (đối với chuyến RETAIL).
 */
export async function downloadBookingContractPdf(bookingId: string, passengerIndex?: number): Promise<void> {
  const query = passengerIndex !== undefined ? `?passengerIndex=${passengerIndex}` : '';
  const res = await fetchWithAuth(`/bookings/${bookingId}/contract.pdf${query}`);
  if (!res.ok) {
    let errMessage = 'Không thể tải hợp đồng';
    try {
      const err = await res.json();
      if (err?.message) errMessage = err.message;
    } catch (_) {}
    throw new Error(errMessage);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `hop-dong-${bookingId}${passengerIndex !== undefined ? `-khach-${passengerIndex + 1}` : ''}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// [DISABLED 2026-07-09] "admin ôm chuyến về operator" — endpoint BE (admin/:id/accept) đã tắt
// vì gán về tài khoản ảo, 0 commission => vỡ dòng tiền. Dùng reassign tài xế THẬT thay thế.
/*
export async function adminAcceptBooking(bookingId: string): Promise<Booking> {
  const response = await fetchWithAuth(`/bookings/admin/${bookingId}/accept`, {
    method: 'POST',
  });
  const result = await response.json();
  return result.data || result;
}
*/


// Master Data APIs
export async function getAdminUnits(): Promise<AdminUnit[]> {
  const response = await fetchWithAuth('/master-data/admin-units');
  const result = await response.json();
  return result.data;
}

export async function createAdminUnit(data: {
  name: string;
  level: 'PROVINCE' | 'DISTRICT' | 'WARD';
  parentId?: number;
  aliases?: string[];
  // Flip true when creating a POI (sân bay / điểm du lịch …). The pricing
  // manager filters its POI picker by this flag.
  isPoi?: boolean;
}): Promise<AdminUnit> {
  const response = await fetchWithAuth('/master-data/admin-units', {
    method: 'POST',
    body: JSON.stringify(data),
  });
  return response.json();
}

/**
 * Danh sách tuyến đường.
 *
 * BẮT BUỘC truyền `limit`: backend `GET /master-data/routes` mặc định `limit = 20`
 * (master-data.controller.ts). Trước đây hàm này không gửi param nào nên admin CHỈ
 * bao giờ nhận 20 tuyến — prod đang có 27, tức 7 tuyến vô hình ở mọi nơi dùng hàm
 * này (combobox chọn tuyến, bộ lọc tài xế, bộ lọc chuyến — các màn quản lý tuyến/bảng giá
 * theo tuyến đã gỡ cùng spec bỏ-tuyến).
 *
 * Mặc định 1000 để mọi call-site cũ tự khỏi bệnh mà không phải sửa. Số tuyến là dữ
 * liệu danh mục (hàng chục, không phải hàng vạn) nên tải hết một lần là hợp lý.
 */
export async function getRoutes(
  includeDeleted = false,
  opts?: { search?: string; page?: number; limit?: number },
): Promise<Route[]> {
  const q = new URLSearchParams();
  if (includeDeleted) q.set('includeDeleted', 'true');
  if (opts?.search) q.set('search', opts.search);
  if (opts?.page) q.set('page', String(opts.page));
  q.set('limit', String(opts?.limit ?? 1000));
  const response = await fetchWithAuth(`/master-data/routes?${q.toString()}`);
  const result = await response.json();
  return result.data;
}

export type RouteUsage = {
  routeId: number;
  routeName: string;
  isDeleted: boolean;
  driverCount: number;
  pricingCount: number;
};

// System Config APIs
export async function getSystemConfigs(): Promise<SystemConfig[]> {
  const response = await fetchWithAuth('/master-data/system-config');
  const result = await response.json();
  return result.data;
}

export async function updateSystemConfig(key: string, value: string, description: string): Promise<SystemConfig> {
  const response = await fetchWithAuth('/master-data/system-config', {
    method: 'POST',
    body: JSON.stringify({ key, value, description }),
  });
  return response.json();
}

// Bảng giá theo km (tab "Bảng giá theo km" ở master-data). Đọc: GET master-data/km-tables (luôn trả bảng
// hiệu lực, mặc định nếu chưa chỉnh). Ghi: MỘT đường duy nhất là system-config (quyền settings.pricing);
// `version` là số phiên bản đã tải — lệch ⇒ BE từ chối vì có người vừa lưu.
export async function getKmTables(): Promise<KmTablesResponse> {
  const response = await fetchWithAuth('/master-data/km-tables');
  return unwrap<KmTablesResponse>(response);
}

export async function saveKmTables(version: number, tables: KmTables): Promise<void> {
  await updateSystemConfig(KM_TABLES_KEY, serializeKmTables(version, tables), 'Bảng giá theo km (ghép / bao xe 4–5 chỗ / bao xe 7 chỗ)');
}

export async function getHolidayPricing(year?: number): Promise<HolidayPricingResponse> {
  const qs = typeof year === 'number' && Number.isInteger(year) ? `?year=${year}` : '';
  const response = await fetchWithAuth(`/master-data/holiday-pricing${qs}`);
  return unwrap<HolidayPricingResponse>(response);
}

export async function saveHolidayPricing(
  version: number,
  config: HolidayPricingConfig,
): Promise<void> {
  await updateSystemConfig(
    HOLIDAY_PRICING_RULES_KEY,
    serializeHolidayPricingConfig(version, config),
    'Lịch phụ phí ngày lễ theo ngày / khoảng ngày (JSON — chỉnh tại Vùng & Giá khu vực → Giá ngày lễ)',
  );
}

// Promotions API
// Endpoint này KHÔNG phân trang. Backend mặc định loại voucher do chiến dịch tự
// sinh (`campaignId IS NOT NULL`) — nếu không, sau vài tuần chạy chiến dịch trang
// admin sẽ ngập hàng chục nghìn mã dùng-một-lần mà chẳng mã nào sửa bằng tay.
// `includeCampaign` chỉ dùng khi cần soi một mã tự sinh cụ thể.
export async function getVouchers(includeCampaign = false): Promise<Promotion[]> {
  const response = await fetchWithAuth(
    `/promotions/management${includeCampaign ? '?includeCampaign=true' : ''}`,
  );
  const result = await response.json();
  return result.data;
}

// `assignUserIds` KHÔNG phải cột của promotion — nó là tham số request để backend
// tạo voucher và gán khách trong CÙNG một lần gọi. Tách thành hai request thì
// request thứ hai hỏng sẽ để lại một voucher TARGETED không ai nhìn thấy.
export async function createVoucher(
  data: Omit<Promotion, 'id' | 'usageCount'> & { assignUserIds?: string[] },
): Promise<Promotion> {
  const response = await fetchWithAuth('/promotions', {
    method: 'POST',
    body: JSON.stringify({
      ...data,
      discountType: data.discountType === 'FIXED_AMOUNT' ? 'FIXED' : 'PERCENTAGE',
    }),
  });
  const result = await response.json();
  return result.data;
}

export async function updateVoucher(
  id: number,
  data: Partial<Omit<Promotion, 'id' | 'usageCount' | 'code'>>,
): Promise<Promotion> {
  // Same FIXED_AMOUNT → FIXED mapping as create. discountType is optional on
  // update so only translate when present.
  const body = {
    ...data,
    ...(data.discountType !== undefined && {
      discountType: data.discountType === 'FIXED_AMOUNT' ? 'FIXED' : 'PERCENTAGE',
    }),
  };
  const response = await fetchWithAuth(`/promotions/${id}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
  const result = await response.json();
  return result.data ?? result;
}

// ── Gán voucher TARGETED cho khách cụ thể ───────────────────────────────────────
// Voucher TARGETED chỉ tới tay khách qua bảng `user_promotion`; ba hàm dưới là
// đường duy nhất để admin tạo/xem/gỡ liên kết đó. Thiếu chúng thì chọn TARGETED ở
// form là tạo ra một mã không ai nhìn thấy.

export async function assignPromotionToUsers(
  promotionId: number,
  userIds: string[],
): Promise<{ assigned: number; skipped: number }> {
  const response = await fetchWithAuth(`/promotions/${promotionId}/assign`, {
    method: 'POST',
    body: JSON.stringify({ userIds }),
  });
  const result = await response.json();
  return result.data ?? result;
}

export async function getPromotionAssignees(
  promotionId: number,
): Promise<PromotionAssignee[]> {
  const response = await fetchWithAuth(`/promotions/${promotionId}/assignees`);
  const result = await response.json();
  return result.data ?? [];
}

export async function revokePromotionFromUser(
  promotionId: number,
  userId: string,
): Promise<{ revoked: number }> {
  const response = await fetchWithAuth(`/promotions/${promotionId}/assign/${userId}`, {
    method: 'DELETE',
  });
  const result = await response.json();
  return result.data ?? result;
}

// ── Chiến dịch "tặng mã giữ khách" ──────────────────────────────────────────────
// Bảng chỉ có MỘT dòng nên API không kèm id. Gác bằng đúng function `promotions`
// như trang khuyến mãi cũ — không phát sinh quyền mới cần cấp phát lại.

export async function getVoucherCampaign(): Promise<VoucherCampaign> {
  const response = await fetchWithAuth('/voucher-campaign');
  const result = await response.json();
  return result.data ?? result;
}

export async function updateVoucherCampaign(
  data: Partial<Omit<VoucherCampaign, 'id'>>,
): Promise<VoucherCampaign> {
  const response = await fetchWithAuth('/voucher-campaign', {
    method: 'PUT',
    body: JSON.stringify(data),
  });
  const result = await response.json();
  return result.data ?? result;
}

export async function getVoucherCampaignStats(): Promise<VoucherCampaignStats> {
  const response = await fetchWithAuth('/voucher-campaign/stats');
  const result = await response.json();
  return result.data ?? result;
}

// Scheduled Notifications API
export async function getScheduledNotifications(params: { page?: number; limit?: number } = {}): Promise<GetApiResponse<ScheduledNotification>> {
  const query = new URLSearchParams({
    page: params.page?.toString() || '1',
    limit: params.limit?.toString() || '20',
  });
  const response = await fetchWithAuth(`/notifications/schedule?${query.toString()}`);
  return response.json();
}

/** Nội dung + đối tượng nhận, dùng chung cho lên lịch và bắn ngay. */
export type NotificationPayload = {
  title: string;
  body: string;
  imageUrl?: string;
  targetType?: NotificationTargetType;
  targetData?: NotificationTargetData;
};

export async function createScheduledNotification(
  data: NotificationPayload & { scheduleTime?: string; cronExpression?: string },
): Promise<ScheduledNotification> {
  const response = await fetchWithAuth('/notifications/schedule', {
    method: 'POST',
    body: JSON.stringify(data),
  });
  const result = await response.json();
  return result.data ?? result;
}

/**
 * Bắn ngay, không qua AWS Scheduler. Không hoàn tác được — luôn hỏi xác nhận
 * kèm số người nhận từ `previewNotificationAudience` trước khi gọi.
 */
export async function broadcastNotificationNow(
  data: NotificationPayload,
): Promise<ScheduledNotification & { estimated: NotificationAudience }> {
  const response = await fetchWithAuth('/notifications/broadcast-now', {
    method: 'POST',
    body: JSON.stringify(data),
  });
  const result = await response.json();
  return result.data ?? result;
}

/** Đếm trước số người nhận theo đúng bộ lọc backend sẽ dùng lúc bắn. */
export async function previewNotificationAudience(data: {
  targetType?: NotificationTargetType;
  targetData?: NotificationTargetData;
}): Promise<NotificationAudience> {
  const response = await fetchWithAuth('/notifications/broadcast-preview', {
    method: 'POST',
    body: JSON.stringify(data),
  });
  const result = await response.json();
  return result.data ?? result;
}

export async function cancelScheduledNotification(id: number): Promise<ScheduledNotification> {
  const response = await fetchWithAuth(`/notifications/schedule/${id}`, {
    method: 'DELETE',
  });
  const result = await response.json();
  return result.data || result;
}

// News API
export async function getNews(params: { page?: number; limit?: number } = {}): Promise<GetApiResponse<News>> {
  const query = new URLSearchParams({
    page: params.page?.toString() || '1',
    limit: params.limit?.toString() || '20',
  });
  const response = await fetchWithAuth(`/news/admin?${query.toString()}`);
  return response.json();
}

export async function createNews(data: { title: string; description: string; imageUrl?: string; link?: string; isActive?: boolean }): Promise<News> {
  const response = await fetchWithAuth('/news', {
    method: 'POST',
    body: JSON.stringify(data),
  });
  const result = await response.json();
  return result.data || result;
}

export async function updateNews(id: number, data: { title?: string; description?: string; imageUrl?: string; link?: string; isActive?: boolean }): Promise<News> {
  const response = await fetchWithAuth(`/news/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
  const result = await response.json();
  return result.data || result;
}

export async function deleteNews(id: number): Promise<void> {
  await fetchWithAuth(`/news/${id}`, {
    method: 'DELETE',
  });
}

// Banner API
export async function getBanners(): Promise<Banner[]> {
  const response = await fetchWithAuth('/banners/admin');
  // User said "Response: List of all banners". Assuming array or { data: [] }.
  const result = await response.json();
  return result.data || result;
}

export async function createBanner(data: { imageUrl: string; priority: number; isActive: boolean }): Promise<Banner> {
  const response = await fetchWithAuth('/banners', {
    method: 'POST',
    body: JSON.stringify(data),
  });
  const result = await response.json();
  return result.data || result;
}

export async function updateBanner(id: number, data: { priority?: number; isActive?: boolean }): Promise<Banner> {
  const response = await fetchWithAuth(`/banners/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
  const result = await response.json();
  return result.data || result;
}

export async function deleteBanner(id: number): Promise<void> {
  await fetchWithAuth(`/banners/${id}`, {
    method: 'DELETE',
  });
}

// App Popup API
export type AppPopupPayload = {
  imageUrl: string;
  linkUrl?: string | null;
  displayMode: 'ALWAYS' | 'DISMISSIBLE' | 'ONCE';
  audience: 'CUSTOMER' | 'DRIVER' | 'BOTH';
  isActive: boolean;
  priority: number;
  startAt?: string | null;
  endAt?: string | null;
};

export async function getAppPopups(): Promise<AppPopup[]> {
  const response = await fetchWithAuth('/app-popups/admin');
  const result = await response.json();
  return result.data || result;
}

export async function createAppPopup(data: AppPopupPayload): Promise<AppPopup> {
  const response = await fetchWithAuth('/app-popups', {
    method: 'POST',
    body: JSON.stringify(data),
  });
  const result = await response.json();
  return result.data || result;
}

export async function updateAppPopup(id: string, data: Partial<AppPopupPayload>): Promise<AppPopup> {
  const response = await fetchWithAuth(`/app-popups/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
  const result = await response.json();
  return result.data || result;
}

export async function deleteAppPopup(id: string): Promise<void> {
  await fetchWithAuth(`/app-popups/${id}`, {
    method: 'DELETE',
  });
}

// ── Maps / Autocomplete ──────────────────────────────────────────────

export interface AutocompleteResult {
  description: string;
  place_id: string;
  structured_formatting?: {
    main_text: string;
    secondary_text: string;
  };
  compound?: {
    district: string;
    commune: string;
    province: string;
  };
}

export interface PlaceDetail {
  place_id: string;
  formatted_address: string;
  name?: string;
  geometry: {
    location: {
      lat: number;
      lng: number;
    };
  };
  compound?: {
    district: string;
    commune: string;
    province: string;
  };
}

export async function searchAddress(input: string): Promise<AutocompleteResult[]> {
  const response = await fetchWithAuth(`/maps/autocomplete?input=${encodeURIComponent(input)}`);
  const result = await response.json();
  return result.data || result;
}

export async function getPlaceDetail(placeId: string): Promise<PlaceDetail> {
  const response = await fetchWithAuth(`/maps/place-detail?place_id=${encodeURIComponent(placeId)}`);
  const result = await response.json();
  return result.data || result;
}

// Transport Company APIs
export async function getTransportCompanies(params: { page?: number; limit?: number; search?: string } = {}): Promise<GetApiResponse<TransportCompany>> {
  const query = new URLSearchParams({
    page: params.page?.toString() || '1',
    limit: params.limit?.toString() || '20',
    ...(params.search && { search: params.search }),
  });
  const response = await fetchWithAuth(`/transport-companies/admin?${query.toString()}`);
  return response.json();
}

export async function createTransportCompany(data: { name: string; ownerName?: string; ownerPhone?: string; isActive?: boolean; isLinkedPartner?: boolean; htxCommissionRate?: number; taxCode?: string; address?: string; htxHotline?: string; accountingHotline?: string }): Promise<TransportCompany> {
  const response = await fetchWithAuth('/transport-companies', {
    method: 'POST',
    body: JSON.stringify(data),
  });
  const result = await response.json();
  return result.data || result;
}

export async function getTransportCompany(id: string): Promise<TransportCompany> {
  const response = await fetchWithAuth(`/transport-companies/${id}`);
  const result = await response.json();
  return result.data || result;
}

export async function updateTransportCompany(id: string, data: { name?: string; ownerName?: string; ownerPhone?: string; isActive?: boolean; isLinkedPartner?: boolean; htxCommissionRate?: number; taxCode?: string; address?: string; htxHotline?: string; accountingHotline?: string }): Promise<TransportCompany> {
  const response = await fetchWithAuth(`/transport-companies/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
  const result = await response.json();
  return result.data || result;
}

export async function deleteTransportCompany(id: string): Promise<void> {
  await fetchWithAuth(`/transport-companies/${id}`, {
    method: 'DELETE',
  });
}

// Admin: link a User account to this TC so the owner can sign into htx.vigogroup.vn.
// Backend creates the user if missing, or upgrades an existing one to TRANSPORT_COMPANY_OWNER.
export async function assignTransportCompanyOwner(
  id: string,
  data: { phone: string; password: string; fullName?: string },
): Promise<TransportCompany> {
  const response = await fetchWithAuth(`/transport-companies/${id}/assign-owner`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
  return response.json();
}

// Persist a rotated image: backend rotates + recompresses the S3 object in place
// (key must be under uploads/). degrees = CSS clockwise (0/90/180/270).
export async function rotateUploadImage(key: string, degrees: number): Promise<void> {
  // Không cần giữ response: fetchWithAuth đã ném ApiError khi lỗi.
  await fetchWithAuth('/uploads/rotate', {
    method: 'POST',
    body: JSON.stringify({ key, degrees }),
  });
}

// ─────────────────────────────────────────────────────────────────────
// HTX portal — endpoints for the cooperative owner (htx.vigogroup.vn).
// All require an access token belonging to a TRANSPORT_COMPANY_OWNER.
// ─────────────────────────────────────────────────────────────────────

export type HtxUsbTokenInfo = {
  mode: 'USB_LOCAL_AGENT' | 'USB_PDF_UPLOAD' | string;
  subjectCn: string | null;
  subjectO?: string | null;
  issuerCn: string | null;
  issuerO?: string | null;
  serialNumber: string | null;
  taxCode: string | null;
  taxCodeMatch?: 'MATCHED' | 'MISSING_HTX_TAX_CODE' | 'NO_MST_IN_CERT' | string | null;
  validFrom: string | null;
  validTo: string | null;
  signingTime: string | null;
  digestAlgorithm: string | null;
  verified: boolean;
};

export type HtxSignatureInfo = {
  signedTransportCompanyId?: string | null;
  contractNumber?: string | null;
  contractNumberUpdatedAt?: string | null;
  signerName?: string | null;
  signedAt?: string | null;
  driverSignedAt?: string | null;
  method?: string | null;
  rejectionReason?: string | null;
  rejectedAt?: string | null;
  usbToken?: HtxUsbTokenInfo | null;
  [key: string]: any;
};

export type HtxDriverRow = {
  id: string;
  userId: string;
  fullName: string | null;
  phone: string | null;
  avatar: string | null;
  status: 'ONLINE' | 'BUSY' | 'OFFLINE' | string;
  // Tín hiệu THẬT từ Redis. Optional: BE bỏ field này khi Redis lỗi.
  presence?: DriverPresence;
  isActive: boolean;
  isApproved: boolean;
  isSubmittedForApproval?: boolean;
  rejectionReason?: string | null;
  isBanned?: boolean;
  bannedAt?: string | null;
  canUnban?: boolean;
  createdAt: string;
  vehicleRegistration: { plateNumber?: string; brand?: string; model?: string; seats?: number } | null;
  tripCount: number;
  lifetimeIncome: number;
  lifetimeTax: number;
  contractPdfUrl?: string | null;
  contractPdfSignedUrl?: string | null;
  contractSignatureUrl?: string | null;
  contractSignatureSignedUrl?: string | null;
  contractSignedAt?: string | null;
  contractNumber?: string | null;
  htxApprovalStatus?: 'NONE' | 'PENDING_HTX' | 'HTX_APPROVED' | 'HTX_REJECTED' | string | null;
  htxApprovedAt?: string | null;
  htxSignatureInfo?: HtxSignatureInfo | null;
  contractRejectionReason?: string | null;
  isCurrentHtxElectronicContract?: boolean;
  hasElectronicContract?: boolean;
  linkedTransportCompanyId?: string | null;
  isLinkedDriver?: boolean;
  originalTransportCompanyName?: string | null;
  linkedContractFiles?: string[];
  linkedContractUploadedAt?: string | null;
  linkedContractUploadedBy?: string | null;
  hasLinkedContract?: boolean;
};

export type HtxDriverDetail = {
  id: string;
  userId: string;
  fullName: string | null;
  phone: string | null;
  avatar: string | null;
  status: 'ONLINE' | 'BUSY' | 'OFFLINE' | string;
  isActive: boolean;
  isApproved: boolean;
  isSubmittedForApproval: boolean;
  rejectionReason: string | null;
  isBanned?: boolean;
  bannedAt?: string | null;
  canUnban?: boolean;
  enabledServices: string[] | null;
  licenseImages: string[] | string | null;
  cccdImages: string[] | string | null;
  vehicleRegistration: {
    plateNumber?: string;
    brand?: string;
    model?: string;
    color?: string;
    seats?: number;
    registrationImages?: string[] | string;
    inspectionImages?: string[] | string;
    insuranceImages?: string[] | string;
    images?: string[] | string;
  } | null;
  htxConfirmationImage: string | null;
  contractPdfUrl?: string | null;
  contractPdfSignedUrl?: string | null;
  contractSignatureUrl?: string | null;
  contractSignatureSignedUrl?: string | null;
  contractSignedAt?: string | null;
  contractNumber?: string | null;
  htxApprovalStatus?: 'NONE' | 'PENDING_HTX' | 'HTX_APPROVED' | 'HTX_REJECTED' | string | null;
  htxApprovedAt?: string | null;
  htxSignatureInfo?: HtxSignatureInfo | null;
  contractRejectionReason?: string | null;
  isCurrentHtxElectronicContract?: boolean;
  hasElectronicContract?: boolean;
  linkedTransportCompanyId?: string | null;
  isLinkedDriver?: boolean;
  originalTransportCompanyName?: string | null;
  linkedContractFiles?: string[];
  linkedContractUploadedAt?: string | null;
  linkedContractUploadedBy?: string | null;
  hasLinkedContract?: boolean;
  createdAt: string;
};

export type HtxApproveDriverResponse = HtxDriverDetail & {
  warnings?: string[];
};

export async function htxSignContract(driverId: string, icaData?: any): Promise<any> {
  const response = await fetchWithAuth(`/transport-companies/contract/${driverId}/htx-sign`, {
    method: 'POST',
    body: JSON.stringify(icaData || {}),
  });
  return unwrap(response);
}

export async function htxRejectContract(driverId: string, reason?: string): Promise<any> {
  const response = await fetchWithAuth(`/transport-companies/contract/${driverId}/htx-reject`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
  return unwrap(response);
}

export async function getHtxContractPreview(driverId?: string): Promise<any> {
  const q = driverId ? `?driverId=${driverId}` : '';
  const response = await fetchWithAuth(`/transport-companies/contract/preview${q}`);
  return unwrap(response);
}

export type HtxDashboard = {
  period: 'day' | 'month' | 'year';
  date: string;
  range: { start: string; end: string };
  vehicleCount: number;
  liveOnlineCount?: number;
  onlineVehicleCount: number;
  ticketCount: number;
  cancelledTripCount: number;
  grossRevenue: number;
  finalRevenue: number;
  vatAmount: number;
  commissionRate: number;
  commissionAmount: number;
  pitAmount: number;
  htxCommissionRate: number;
  htxCommissionAmount: number;
};

// NestJS wraps responses globally as { data, success, ... } so every htx/* call has to
// unwrap .data — the rest of the app does the same with master-data + transport-companies.
async function unwrap<T>(response: Response): Promise<T> {
  const body = await response.json();
  if (body && typeof body === 'object') {
    // Paginated response — backend's TransformInterceptor wraps as {success, data, meta}.
    // Caller's typed shape is `{data, meta}`, so return the whole body (minus `success`)
    // rather than peeling off `data` alone, otherwise we lose pagination metadata.
    if ('data' in body && 'meta' in body) return body as T;
    // Standard wrapped response: return just the data field.
    if ('data' in body) return body.data as T;
  }
  // Unwrapped (rare — e.g. raw POST returning the entity directly): use the body as-is.
  return body as T;
}

export async function htxGetMe(): Promise<TransportCompany> {
  const response = await fetchWithAuth('/htx/me');
  return unwrap<TransportCompany>(response);
}

async function putFileToPresignedUrl(
  url: string,
  file: Blob | File,
  contentType: string,
): Promise<void> {
  const response = await fetch(url, {
    method: 'PUT',
    headers: {
      'Content-Type': contentType || file.type || 'application/octet-stream',
    },
    body: file,
  });
  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    throw new ApiError({
      message: 'Tải tệp lên hệ thống lưu trữ không thành công. Vui lòng thử lại.',
      code: `S3_${response.status}`,
      httpStatus: response.status,
      path: 'PUT <R2 presigned URL>',
      rawMessage: errorText || undefined,
    });
  }
}

export async function htxUploadContractTemplate(file: File): Promise<{
  id: string;
  name: string;
  contractTemplateUrl: string | null;
  contractTemplateName: string | null;
  contractTemplateUpdatedAt: string | null;
}> {
  const presignRes = await fetchWithAuth('/htx/me/contract-template/presign', {
    method: 'POST',
    body: JSON.stringify({
      filename: file.name,
      contentType: file.type || undefined,
      size: file.size || undefined,
    }),
  });
  const presigned = await unwrap<{
    url: string;
    key: string;
    contentType: string;
    displayName: string;
  }>(presignRes);

  await putFileToPresignedUrl(presigned.url, file, presigned.contentType);

  const commitRes = await fetchWithAuth('/htx/me/contract-template', {
    method: 'POST',
    body: JSON.stringify({
      templateKey: presigned.key,
      templateName: presigned.displayName || file.name,
    }),
  });
  return unwrap(commitRes);
}

export async function htxDeleteContractTemplate(): Promise<{
  id: string;
  contractTemplateUrl: null;
  contractTemplateName: null;
  contractTemplateUpdatedAt: null;
}> {
  const response = await fetchWithAuth('/htx/me/contract-template', {
    method: 'DELETE',
  });
  return unwrap(response);
}

export type HtxSignatureAssetKind = 'signature' | 'stamp';

export type HtxSignatureAssetResult = {
  id: string;
  htxSignatureUrl: string | null;
  htxSignatureSignedUrl: string | null;
  htxStampUrl: string | null;
  htxStampSignedUrl: string | null;
};

export async function htxUploadMySignatureAsset(
  kind: HtxSignatureAssetKind,
  fileOrBlob: File | Blob,
  filename?: string,
): Promise<HtxSignatureAssetResult> {
  const resolvedName =
    filename ||
    (fileOrBlob instanceof File && fileOrBlob.name ? fileOrBlob.name : `${kind}.png`);
  const contentType = fileOrBlob.type || 'image/png';
  const presignRes = await fetchWithAuth('/htx/me/signature/presign', {
    method: 'POST',
    body: JSON.stringify({
      kind,
      filename: resolvedName,
      contentType,
      size: fileOrBlob.size || undefined,
    }),
  });
  const presigned = await unwrap<{
    url: string;
    key: string;
    contentType: string;
  }>(presignRes);

  await putFileToPresignedUrl(presigned.url, fileOrBlob, presigned.contentType);

  const commitRes = await fetchWithAuth('/htx/me/signature', {
    method: 'POST',
    body: JSON.stringify({
      kind,
      signatureKey: presigned.key,
    }),
  });
  return unwrap<HtxSignatureAssetResult>(commitRes);
}

export async function htxDeleteMySignatureAsset(
  kind: HtxSignatureAssetKind,
): Promise<HtxSignatureAssetResult> {
  const response = await fetchWithAuth(`/htx/me/signature?kind=${encodeURIComponent(kind)}`, {
    method: 'DELETE',
  });
  return unwrap<HtxSignatureAssetResult>(response);
}

export type HtxESignDriverPayload = {
  signerName?: string;
  signatureBlob?: Blob | File | null;
  saveAsDefaultSignature?: boolean;
  useSavedSignature?: boolean;
  useSavedStamp?: boolean;
  approveAfterSign?: boolean;
  enabledServices?: string[];
  note?: string;
};

export type HtxESignDriverResponse = HtxDriverDetail & {
  signed: boolean;
  approved: boolean;
  warnings: string[];
  approvalError: { code: string; message: string } | null;
  htxSignatureUrl: string | null;
  htxSignatureSignedUrl: string | null;
};

export async function htxESignDriverContract(
  driverId: string,
  payload: HtxESignDriverPayload,
): Promise<HtxESignDriverResponse> {
  let signatureKey: string | undefined;
  if (payload.signatureBlob) {
    const file = payload.signatureBlob;
    const filename = file instanceof File && file.name ? file.name : 'htx-signature.png';
    const contentType = file.type || 'image/png';
    const presignRes = await fetchWithAuth(`/htx/drivers/${driverId}/e-sign/presign`, {
      method: 'POST',
      body: JSON.stringify({
        filename,
        contentType,
        size: file.size || undefined,
      }),
    });
    const presigned = await unwrap<{
      url: string;
      key: string;
      contentType: string;
    }>(presignRes);
    await putFileToPresignedUrl(presigned.url, file, presigned.contentType);
    signatureKey = presigned.key;
  }

  const body: Record<string, unknown> = {
    signerName: payload.signerName?.trim() || undefined,
    signatureKey,
    saveAsDefaultSignature: Boolean(payload.saveAsDefaultSignature),
    useSavedSignature: payload.useSavedSignature,
    useSavedStamp: payload.useSavedStamp,
    approveAfterSign: Boolean(payload.approveAfterSign),
    note: payload.note?.trim() || undefined,
  };
  if (payload.approveAfterSign && Array.isArray(payload.enabledServices) && payload.enabledServices.length > 0) {
    body.enabledServices = payload.enabledServices;
  }

  const response = await fetchWithAuth(`/htx/drivers/${driverId}/e-sign`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return unwrap<HtxESignDriverResponse>(response);
}

export async function htxRejectDriverESign(
  driverId: string,
  reason: string,
): Promise<HtxDriverDetail> {
  const response = await fetchWithAuth(`/htx/drivers/${driverId}/e-sign/reject`, {
    method: 'POST',
    body: JSON.stringify({ reason: reason.trim() }),
  });
  return unwrap<HtxDriverDetail>(response);
}

export type HtxUsbCertSummary = {
  subjectCn: string;
  subjectO: string | null;
  issuerCn: string;
  issuerO: string | null;
  serialNumber: string;
  taxCode: string | null;
  taxCodeMatch: 'MATCHED' | 'MISSING_HTX_TAX_CODE' | 'NO_MST_IN_CERT';
  validFrom: string;
  validTo: string;
};

export type HtxUsbPrepareResponse = {
  sessionId: string;
  contractNumber: string;
  digestSha256: string;
  dataToSignBase64: string;
  expiresInSec: number;
  certSummary: HtxUsbCertSummary;
};

export type HtxUsbSignDriverResponse = HtxDriverDetail & {
  signed: boolean;
  approved: boolean;
  warnings: string[];
  approvalError: { code: string; message: string } | null;
  usbToken: HtxUsbTokenInfo | null;
};

export async function htxSetDriverContractNumber(
  driverId: string,
  contractNumber: string,
): Promise<HtxDriverDetail> {
  const response = await fetchWithAuth(`/htx/drivers/${driverId}/contract-number`, {
    method: 'POST',
    body: JSON.stringify({ contractNumber: contractNumber.trim() }),
  });
  return unwrap<HtxDriverDetail>(response);
}

export async function htxDownloadUnsignedContractPdf(
  driverId: string,
  contractNumber?: string,
): Promise<{ blob: Blob; filename: string }> {
  const q = contractNumber?.trim()
    ? `?contractNumber=${encodeURIComponent(contractNumber.trim())}`
    : '';
  const response = await fetchWithAuth(`/htx/drivers/${driverId}/e-sign/unsigned-pdf${q}`, {
    method: 'GET',
  });
  const blob = await response.blob();
  const cd = response.headers.get('content-disposition') || '';
  const match = /filename="?([^";]+)"?/i.exec(cd);
  const filename = match?.[1]?.trim() || `hop-dong-${driverId.slice(0, 8)}.pdf`;
  return { blob, filename };
}

export async function htxPrepareUsbTokenSign(
  driverId: string,
  payload: { certBase64: string; signerName?: string; contractNumber?: string },
): Promise<HtxUsbPrepareResponse> {
  const response = await fetchWithAuth(`/htx/drivers/${driverId}/e-sign/usb-prepare`, {
    method: 'POST',
    body: JSON.stringify({
      certBase64: payload.certBase64,
      signerName: payload.signerName?.trim() || undefined,
      contractNumber: payload.contractNumber?.trim() || undefined,
    }),
  });
  return unwrap<HtxUsbPrepareResponse>(response);
}

export async function htxCompleteUsbTokenSign(
  driverId: string,
  payload: {
    sessionId: string;
    pkcs7Base64: string;
    approveAfterSign?: boolean;
    enabledServices?: string[];
    note?: string;
  },
): Promise<HtxUsbSignDriverResponse> {
  const body: Record<string, unknown> = {
    sessionId: payload.sessionId,
    pkcs7Base64: payload.pkcs7Base64,
    approveAfterSign: Boolean(payload.approveAfterSign),
    note: payload.note?.trim() || undefined,
  };
  if (
    payload.approveAfterSign &&
    Array.isArray(payload.enabledServices) &&
    payload.enabledServices.length > 0
  ) {
    body.enabledServices = payload.enabledServices;
  }
  const response = await fetchWithAuth(`/htx/drivers/${driverId}/e-sign/usb-complete`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return unwrap<HtxUsbSignDriverResponse>(response);
}

export async function htxUploadUsbSignedPdf(
  driverId: string,
  file: File,
  opts: {
    signerName?: string;
    contractNumber?: string;
    approveAfterSign?: boolean;
    enabledServices?: string[];
    note?: string;
  } = {},
): Promise<HtxUsbSignDriverResponse> {
  const formData = new FormData();
  formData.append('file', file);
  if (opts.signerName?.trim()) {
    formData.append('signerName', opts.signerName.trim());
  }
  if (opts.contractNumber?.trim()) {
    formData.append('contractNumber', opts.contractNumber.trim());
  }
  if (opts.approveAfterSign !== undefined) {
    formData.append('approveAfterSign', String(Boolean(opts.approveAfterSign)));
  }
  if (opts.approveAfterSign && Array.isArray(opts.enabledServices) && opts.enabledServices.length > 0) {
    formData.append('enabledServices', JSON.stringify(opts.enabledServices));
  }
  if (opts.note?.trim()) {
    formData.append('note', opts.note.trim());
  }
  const response = await fetchWithAuth(`/htx/drivers/${driverId}/e-sign/usb-upload`, {
    method: 'POST',
    body: formData,
  });
  return unwrap<HtxUsbSignDriverResponse>(response);
}

export async function htxUploadDriverLinkedContract(
  driverId: string,
  files: File[],
  mode: 'append' | 'replace' = 'append',
): Promise<HtxDriverDetail> {
  const presignRes = await fetchWithAuth(`/htx/drivers/${driverId}/linked-contract/presign`, {
    method: 'POST',
    body: JSON.stringify({
      files: files.map((f) => ({
        filename: f.name,
        contentType: f.type || undefined,
        size: f.size || undefined,
      })),
    }),
  });
  const { uploads } = await unwrap<{
    uploads: Array<{ url: string; key: string; contentType: string }>;
  }>(presignRes);

  await Promise.all(
    uploads.map((slot, idx) => putFileToPresignedUrl(slot.url, files[idx], slot.contentType)),
  );

  const commitRes = await fetchWithAuth(`/htx/drivers/${driverId}/linked-contract`, {
    method: 'POST',
    body: JSON.stringify({
      mode,
      fileKeys: uploads.map((u) => u.key),
    }),
  });
  return unwrap<HtxDriverDetail>(commitRes);
}

export async function htxDeleteDriverLinkedContract(
  driverId: string,
  fileKey?: string,
): Promise<HtxDriverDetail> {
  const q = fileKey ? `?key=${encodeURIComponent(fileKey)}` : '';
  const response = await fetchWithAuth(`/htx/drivers/${driverId}/linked-contract${q}`, {
    method: 'DELETE',
  });
  return unwrap<HtxDriverDetail>(response);
}

export async function adminUploadContractTemplate(
  companyId: string,
  file: File,
): Promise<{
  id: string;
  name: string;
  contractTemplateUrl: string | null;
  contractTemplateName: string | null;
  contractTemplateUpdatedAt: string | null;
}> {
  const presignRes = await fetchWithAuth(`/transport-companies/${companyId}/contract-template/presign`, {
    method: 'POST',
    body: JSON.stringify({
      filename: file.name,
      contentType: file.type || undefined,
      size: file.size || undefined,
    }),
  });
  const presigned = await unwrap<{
    url: string;
    key: string;
    contentType: string;
    displayName: string;
  }>(presignRes);

  await putFileToPresignedUrl(presigned.url, file, presigned.contentType);

  const commitRes = await fetchWithAuth(`/transport-companies/${companyId}/contract-template`, {
    method: 'POST',
    body: JSON.stringify({
      templateKey: presigned.key,
      templateName: presigned.displayName || file.name,
    }),
  });
  return unwrap(commitRes);
}

export async function adminDeleteContractTemplate(companyId: string): Promise<void> {
  await fetchWithAuth(`/transport-companies/${companyId}/contract-template`, {
    method: 'DELETE',
  });
}

export async function adminUploadCompanySignatureAsset(
  companyId: string,
  kind: HtxSignatureAssetKind,
  fileOrBlob: File | Blob,
  filename?: string,
): Promise<HtxSignatureAssetResult> {
  const resolvedName =
    filename ||
    (fileOrBlob instanceof File && fileOrBlob.name ? fileOrBlob.name : `${kind}.png`);
  const contentType = fileOrBlob.type || 'image/png';
  const presignRes = await fetchWithAuth(`/transport-companies/${companyId}/signature/presign`, {
    method: 'POST',
    body: JSON.stringify({
      kind,
      filename: resolvedName,
      contentType,
      size: fileOrBlob.size || undefined,
    }),
  });
  const presigned = await unwrap<{
    url: string;
    key: string;
    contentType: string;
  }>(presignRes);

  await putFileToPresignedUrl(presigned.url, fileOrBlob, presigned.contentType);

  const commitRes = await fetchWithAuth(`/transport-companies/${companyId}/signature`, {
    method: 'POST',
    body: JSON.stringify({
      kind,
      signatureKey: presigned.key,
    }),
  });
  return unwrap<HtxSignatureAssetResult>(commitRes);
}

export async function adminDeleteCompanySignatureAsset(
  companyId: string,
  kind: HtxSignatureAssetKind,
): Promise<HtxSignatureAssetResult> {
  const response = await fetchWithAuth(
    `/transport-companies/${companyId}/signature?kind=${encodeURIComponent(kind)}`,
    {
      method: 'DELETE',
    },
  );
  return unwrap<HtxSignatureAssetResult>(response);
}

export type AdminDriverContractUrls = {
  driverId: string;
  contractPdfUrl: string | null;
  contractPdfSignedUrl: string | null;
  contractSignatureUrl: string | null;
  contractSignatureSignedUrl: string | null;
};

export async function adminGetDriverContractUrl(
  driverId: string,
): Promise<AdminDriverContractUrls> {
  const response = await fetchWithAuth(`/drivers/admin/${driverId}/contract-url`);
  return unwrap<AdminDriverContractUrls>(response);
}

export async function adminUploadDriverLinkedContract(
  driverId: string,
  files: File[],
  mode: 'append' | 'replace' = 'append',
): Promise<{
  id: string;
  linkedContractFiles: string[];
  linkedContractUploadedAt: string | null;
  linkedContractUploadedBy: string | null;
  hasLinkedContract: boolean;
}> {
  const presignRes = await fetchWithAuth(
    `/transport-companies/admin/drivers/${driverId}/linked-contract/presign`,
    {
      method: 'POST',
      body: JSON.stringify({
        files: files.map((f) => ({
          filename: f.name,
          contentType: f.type || undefined,
          size: f.size || undefined,
        })),
      }),
    },
  );
  const { uploads } = await unwrap<{
    uploads: Array<{ url: string; key: string; contentType: string }>;
  }>(presignRes);

  await Promise.all(
    uploads.map((slot, idx) => putFileToPresignedUrl(slot.url, files[idx], slot.contentType)),
  );

  const commitRes = await fetchWithAuth(
    `/transport-companies/admin/drivers/${driverId}/linked-contract`,
    {
      method: 'POST',
      body: JSON.stringify({
        mode,
        fileKeys: uploads.map((u) => u.key),
      }),
    },
  );
  return unwrap(commitRes);
}

export async function adminDeleteDriverLinkedContract(
  driverId: string,
  fileKey?: string,
): Promise<{
  id: string;
  linkedContractFiles: string[];
  linkedContractUploadedAt: string | null;
  linkedContractUploadedBy: string | null;
  hasLinkedContract: boolean;
}> {
  const q = fileKey ? `?key=${encodeURIComponent(fileKey)}` : '';
  const response = await fetchWithAuth(
    `/transport-companies/admin/drivers/${driverId}/linked-contract${q}`,
    {
      method: 'DELETE',
    },
  );
  return unwrap(response);
}

export type PublicHtxContractTemplate = {
  id: string;
  name: string;
  isActive?: boolean;
  htxHotline: string | null;
  contractTemplateUrl: string | null;
  contractTemplateName: string | null;
  contractTemplateUpdatedAt: string | null;
};

export type PublicLinkedContractLookupResult = {
  maskedName: string;
  maskedPlate: string | null;
  requiresPlateVerify: boolean;
  isLinkedDriver?: boolean;
  hasContractNumber?: boolean;
  isApproved: boolean;
  isBanned: boolean;
  hasSubmittedContract: boolean;
  submittedFileCount: number;
  linkedContractUploadedAt: string | null;
  htxApprovalStatus?: 'NONE' | 'PENDING_HTX' | 'HTX_APPROVED' | 'HTX_REJECTED' | string;
  isCurrentHtxElectronicContract?: boolean;
  hasElectronicContract?: boolean;
  contractSignedAt?: string | null;
  htxApprovedAt?: string | null;
  contractRejectionReason?: string | null;
  canElectronicSign?: boolean;
  htx: PublicHtxContractTemplate;
};

export type PublicLinkedESignPreview = {
  contractNumber: string | null;
  hasContractNumber?: boolean;
  isLinkedDriver?: boolean;
  signDate: string;
  linkedHtx: {
    id: string;
    name: string;
    isActive?: boolean;
    address: string;
    taxCode: string;
    representative: string;
    phone: string;
    province: string;
  };
  driverInfo: {
    fullName: string;
    phone: string;
    licenseNumber: string;
    plateNumber: string;
    brand: string;
    model: string;
    color: string;
    year: string | number;
    seats: number;
    operatingProvince: string;
    originalHtxName: string;
  };
  platform: {
    name: string;
    address: string;
    taxCode: string;
  };
  terms: string[];
  htxApprovalStatus: 'NONE' | 'PENDING_HTX' | 'HTX_APPROVED' | 'HTX_REJECTED' | string;
  isCurrentHtxElectronicContract: boolean;
  isApproved: boolean;
  isBanned: boolean;
  canSign: boolean;
  contractSignedAt: string | null;
  htxApprovedAt: string | null;
  contractRejectionReason: string | null;
  contractPdfSignedUrl: string | null;
  htxSignerName: string | null;
};

export type PublicLinkedESignSubmitResult = {
  contractNumber: string;
  contractSignedAt: string;
  htxApprovalStatus: string;
  contractPdfUrl: string;
  contractPdfSignedUrl: string | null;
  htxName: string;
};

async function parsePublicApiResponse<T>(response: Response): Promise<T> {
  let body: any = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (!response.ok) {
    const msg =
      (Array.isArray(body?.message) ? body.message.join(', ') : body?.message) ||
      body?.error?.message ||
      `Yêu cầu thất bại (${response.status})`;
    throw new Error(msg);
  }
  return (body && typeof body === 'object' && 'data' in body ? body.data : body) as T;
}

export async function publicGetHtxContractTemplate(
  companyId: string,
): Promise<PublicHtxContractTemplate> {
  const response = await fetch(
    `${API_BASE_URL}/htx/public/company/${encodeURIComponent(companyId)}/contract-template`,
  );
  return parsePublicApiResponse<PublicHtxContractTemplate>(response);
}

export async function publicLookupLinkedContractDriver(
  phone: string,
): Promise<PublicLinkedContractLookupResult> {
  const response = await fetch(`${API_BASE_URL}/htx/public/linked-contract/lookup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone }),
  });
  return parsePublicApiResponse<PublicLinkedContractLookupResult>(response);
}

export async function publicSubmitLinkedContract(
  phone: string,
  files: File[],
  plateLast4?: string,
  mode: 'replace' | 'append' = 'replace',
): Promise<{
  fileCount: number;
  linkedContractUploadedAt: string;
  htxName: string;
}> {
  const presignRes = await fetch(`${API_BASE_URL}/htx/public/linked-contract/presign`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      phone,
      plateLast4: plateLast4?.trim() || undefined,
      files: files.map((f) => ({
        filename: f.name,
        contentType: f.type || undefined,
        size: f.size || undefined,
      })),
    }),
  });
  const { uploads } = await parsePublicApiResponse<{
    uploads: Array<{ url: string; key: string; contentType: string }>;
  }>(presignRes);

  await Promise.all(
    uploads.map((slot, idx) => putFileToPresignedUrl(slot.url, files[idx], slot.contentType)),
  );

  const commitRes = await fetch(`${API_BASE_URL}/htx/public/linked-contract/submit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      phone,
      plateLast4: plateLast4?.trim() || undefined,
      mode,
      fileKeys: uploads.map((u) => u.key),
    }),
  });
  return parsePublicApiResponse(commitRes);
}

export async function publicPreviewLinkedESign(
  phone: string,
  plateLast4: string,
): Promise<PublicLinkedESignPreview> {
  const response = await fetch(`${API_BASE_URL}/htx/public/linked-contract/e-sign/preview`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      phone: phone.trim(),
      plateLast4: plateLast4.trim(),
    }),
  });
  return parsePublicApiResponse<PublicLinkedESignPreview>(response);
}

export async function publicSignLinkedContract(
  phone: string,
  plateLast4: string,
  signatureBlob: Blob | File,
): Promise<PublicLinkedESignSubmitResult> {
  const filename =
    signatureBlob instanceof File && signatureBlob.name
      ? signatureBlob.name
      : 'driver-signature.png';
  const contentType = signatureBlob.type || 'image/png';

  const presignRes = await fetch(`${API_BASE_URL}/htx/public/linked-contract/e-sign/presign`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      phone: phone.trim(),
      plateLast4: plateLast4.trim(),
      filename,
      contentType,
      size: signatureBlob.size || undefined,
    }),
  });
  const presigned = await parsePublicApiResponse<{
    url: string;
    key: string;
    contentType: string;
  }>(presignRes);

  await putFileToPresignedUrl(presigned.url, signatureBlob, presigned.contentType);

  const commitRes = await fetch(`${API_BASE_URL}/htx/public/linked-contract/e-sign/submit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      phone: phone.trim(),
      plateLast4: plateLast4.trim(),
      signatureKey: presigned.key,
      agreed: true,
    }),
  });
  return parsePublicApiResponse<PublicLinkedESignSubmitResult>(commitRes);
}

export type HtxDriverListResponse = {
  data: HtxDriverRow[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    onlineState?: DriverOnlineState;
    presenceUnavailable?: boolean;
  };
};

export async function htxListDrivers(params: {
  page?: number;
  limit?: number;
  search?: string;
  isApproved?: 'true' | 'false' | 'pending' | 'unsubmitted';
  status?: 'ONLINE' | 'OFFLINE' | 'BUSY';
  onlineState?: DriverOnlineState;
  isActive?: 'true' | 'false';
  isBanned?: 'true' | 'false';
  scope?: 'direct' | 'linked' | 'all';
  hasContract?: 'true' | 'false';
} = {}): Promise<HtxDriverListResponse> {
  const q = new URLSearchParams({
    page: String(params.page ?? 1),
    limit: String(params.limit ?? 20),
  });
  if (params.search) q.set('search', params.search);
  if (params.isApproved) q.set('isApproved', params.isApproved);
  if (params.status) q.set('status', params.status);
  if (params.onlineState) q.set('onlineState', params.onlineState);
  if (params.isActive) q.set('isActive', params.isActive);
  if (params.isBanned) q.set('isBanned', params.isBanned);
  if (params.scope) q.set('scope', params.scope);
  if (params.hasContract) q.set('hasContract', params.hasContract);
  const response = await fetchWithAuth(`/htx/drivers?${q.toString()}`);
  return unwrap<HtxDriverListResponse>(response);
}

export async function htxToggleDriverActive(driverId: string): Promise<{ id: string; isActive: boolean }> {
  const response = await fetchWithAuth(`/htx/drivers/${driverId}/toggle-active`, {
    method: 'POST',
  });
  return unwrap<{ id: string; isActive: boolean }>(response);
}

export async function htxGetDriverDetail(driverId: string): Promise<HtxDriverDetail> {
  const response = await fetchWithAuth(`/htx/drivers/${driverId}`);
  return unwrap<HtxDriverDetail>(response);
}

export async function htxApproveDriver(
  driverId: string,
  enabledServices?: string[],
  note?: string,
): Promise<HtxApproveDriverResponse> {
  const response = await fetchWithAuth(`/htx/drivers/${driverId}/approve`, {
    method: 'POST',
    body: JSON.stringify({
      ...(enabledServices ? { enabledServices } : {}),
      ...(note?.trim() ? { note: note.trim() } : {}),
    }),
  });
  return unwrap<HtxApproveDriverResponse>(response);
}

export async function htxRejectDriver(
  driverId: string,
  reason?: string,
  note?: string,
): Promise<HtxDriverDetail> {
  const response = await fetchWithAuth(`/htx/drivers/${driverId}/reject`, {
    method: 'POST',
    body: JSON.stringify({
      ...(reason?.trim() ? { reason: reason.trim() } : {}),
      ...(note?.trim() ? { note: note.trim() } : {}),
    }),
  });
  return unwrap<HtxDriverDetail>(response);
}

export async function htxBanDriver(
  driverId: string,
  reason: string,
  note?: string,
): Promise<HtxDriverDetail> {
  const response = await fetchWithAuth(`/htx/drivers/${driverId}/ban`, {
    method: 'POST',
    body: JSON.stringify({
      reason: reason.trim(),
      ...(note?.trim() ? { note: note.trim() } : {}),
    }),
  });
  return unwrap<HtxDriverDetail>(response);
}

export async function htxUnbanDriver(
  driverId: string,
  note?: string,
): Promise<HtxDriverDetail> {
  const response = await fetchWithAuth(`/htx/drivers/${driverId}/unban`, {
    method: 'POST',
    body: JSON.stringify({
      ...(note?.trim() ? { note: note.trim() } : {}),
    }),
  });
  return unwrap<HtxDriverDetail>(response);
}

export type HtxDashboardRange =
  | { mode: 'period'; period: 'day' | 'month' | 'year'; dateISO?: string }
  | { mode: 'range'; from: string; to: string };

export async function htxGetDashboard(range: HtxDashboardRange): Promise<HtxDashboard> {
  const query = new URLSearchParams();
  if (range.mode === 'period') {
    query.set('period', range.period);
    if (range.dateISO) query.set('date', range.dateISO);
  } else {
    query.set('from', range.from);
    query.set('to', range.to);
  }
  const response = await fetchWithAuth(`/htx/dashboard?${query.toString()}`);
  return unwrap<HtxDashboard>(response);
}

// Một chuyến trong lịch sử HTX. Backend CỐ Ý không trả SĐT / ghi chú của khách
// (xem HtxService.listTrips) — đừng thêm field khách vào type này khi backend chưa
// đổi, sẽ chỉ nhận undefined.
export type HtxOwnerTripRow = {
  id: string;
  status: 'COMPLETED' | 'CANCELLED';
  serviceType: string;
  isVinow: boolean;
  createdAt: string;
  acceptedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  /** Mốc hiển thị: chuyến huỷ = lúc huỷ, còn lại = lúc hoàn thành. Cũng là mốc lọc + sắp xếp. */
  eventAt: string;
  pickup: string | null;
  dropoff: string | null;
  distanceKm: number | null;
  customerName: string | null;
  driver: { id: string; name: string | null; phone: string | null; plate: string | null };
  price: number | null;
  finalPrice: number | null;
  cancelledByRole: 'CUSTOMER' | 'DRIVER' | 'ADMIN' | 'SYSTEM' | null;
  /** null khi admin huỷ (ô này dùng chung với ghi chú nội bộ) → hiện nhãn theo vai trò. */
  cancelReason: string | null;
};

export type HtxOwnerTripListResponse = {
  data: HtxOwnerTripRow[];
  meta: { page: number; limit: number; total: number; totalPages: number };
};

export async function htxListTrips(
  params: {
    page?: number;
    limit?: number;
    /** Ngày VN (YYYY-MM-DD). Bỏ trống → backend lấy 30 ngày gần nhất. */
    from?: string;
    to?: string;
    status?: 'completed' | 'cancelled' | 'all';
    driverId?: string;
    search?: string;
  } = {},
): Promise<HtxOwnerTripListResponse> {
  const q = new URLSearchParams({
    page: String(params.page ?? 1),
    limit: String(params.limit ?? 20),
  });
  if (params.from) q.set('from', params.from);
  if (params.to) q.set('to', params.to);
  if (params.status) q.set('status', params.status);
  if (params.driverId) q.set('driverId', params.driverId);
  if (params.search) q.set('search', params.search);
  const response = await fetchWithAuth(`/htx/trips?${q.toString()}`);
  return unwrap<HtxOwnerTripListResponse>(response);
}

// Admin view of a company's stats (same numbers the HTX owner dashboard shows)
// plus the driver approval-state breakdown. Reuses the HTX dashboard shape +
// range model so the two stay in sync.
export type CompanyStats = HtxDashboard & {
  totalTripCount: number;
  driverCounts: { total: number; approved: number; pending: number; rejected: number };
};

export async function getTransportCompanyStats(
  id: string,
  range: HtxDashboardRange,
): Promise<CompanyStats> {
  const query = new URLSearchParams();
  if (range.mode === 'period') {
    query.set('period', range.period);
    if (range.dateISO) query.set('date', range.dateISO);
  } else {
    query.set('from', range.from);
    query.set('to', range.to);
  }
  const response = await fetchWithAuth(`/transport-companies/${id}/stats?${query.toString()}`);
  return unwrap<CompanyStats>(response);
}

// ─────────────────────────────────────────────────────────────────────
// Affiliate / referrals (admin)
// ─────────────────────────────────────────────────────────────────────

export type AdminReferralRow = {
  id: string;
  referrer: { id: string; phone?: string; fullName?: string };
  referee: { id: string; phone?: string; fullName?: string };
  codeUsed: string;
  signupRewardCredited: boolean;
  tripCountUsed: number;
  tripRewardTotal: number;
  // Net amount = signup bonus + trip rewards - clawbacks. Sourced from referral_event sum.
  totalAmount: number;
  createdAt: string;
};

export type AdminReferralListResponse = {
  data: AdminReferralRow[];
  meta: { page: number; limit: number; total: number; totalPages: number; hasNext: boolean; hasPrevious: boolean };
};

// ChottuLink fixed-bucket counts (total / last 7d / last 30d).
export type ReferralLinkCounts = { total: number; last7: number; last30: number };

export type AdminReferrerSummary = {
  id: string;
  phone?: string;
  fullName?: string;
  referralCode?: string | null;
  refereeCount: number;
  tripCount: number;
  /**
   * CHỈ tiền đi qua referral_event (thưởng đăng ký + hoa hồng chuyến), giá trị THÔ — có thể ÂM
   * nếu bị thu hồi vượt. Không phải tổng thật, và KHÔNG dùng để khép số (dùng signupReward +
   * tripReward). Giữ nguyên vì `sort=amount` sắp theo đúng cột này.
   */
  totalReward: number;
  // ── Additive; BE cũ không trả → undefined ──
  // Bất biến BE bảo đảm:
  //   signupReward + tripReward + agentReward + kolOverride + adjustment = lifetimeTotal
  /** Thưởng đăng ký, ĐÃ clamp về ≥ 0 — cùng công thức app dùng, để hai màn hình khớp nhau. */
  signupReward?: number;
  /** Hoa hồng chuyến, ĐÃ clamp về ≥ 0. */
  tripReward?: number;
  /** Hoa hồng đặt hộ (agent_commission_event, phần vào ví USER_REFERRAL). */
  agentReward?: number;
  /** Thưởng thủ lĩnh KOL: % trên hoa hồng KOL tuyến dưới kiếm được (kol_override_event). */
  kolOverride?: number;
  /** Số dư ví affiliate HIỆN TẠI (đã trừ phần đang giữ cho lệnh rút). */
  walletBalance?: number;
  /** Đã gửi lệnh rút, tiền rời ví nhưng chưa chuyển — admin còn có thể từ chối. */
  withdrawalHeld?: number;
  /** Đã chuyển khoản xong. */
  withdrawn?: number;
  /** Lũy kế thật = walletBalance + withdrawalHeld + withdrawn. */
  lifetimeTotal?: number;
  /** PHẦN DƯ: khoản bù anti-farm, backfill, nguồn chưa quy được về đâu. Có thể ÂM. */
  adjustment?: number;
  // ChottuLink referral-link + analytics (additive; null = no link minted / not synced yet).
  shortUrl?: string | null;
  clicks?: ReferralLinkCounts | null;
  installs?: ReferralLinkCounts | null;
  // true when install-analytics returned 403 (no premium subscription) → installs left null on purpose.
  installsUnavailable?: boolean;
  analyticsSyncedAt?: string | null;
};

export type AdminReferrerListResponse = {
  data: AdminReferrerSummary[];
  meta: { page: number; limit: number; total: number; totalPages: number; hasNext: boolean; hasPrevious: boolean };
};

// `amount` = chỉ referral_event (nghĩa cũ, giữ nguyên). `lifetime` = lũy kế thật của ví,
// gồm cả đặt hộ / KOL override / khoản bù — dùng cái này cho cột "Tổng tiền".
export type ReferrerSort = 'amount' | 'trips' | 'referees' | 'clicks' | 'installs' | 'lifetime';

export async function adminListReferrers(params: {
  page?: number;
  limit?: number;
  search?: string;
  sort?: ReferrerSort;
} = {}): Promise<AdminReferrerListResponse> {
  const q = new URLSearchParams();
  if (params.page) q.set('page', String(params.page));
  if (params.limit) q.set('limit', String(params.limit));
  if (params.search) q.set('search', params.search);
  if (params.sort) q.set('sort', params.sort);
  const qs = q.toString();
  const response = await fetchWithAuth(`/referrals/admin/referrers${qs ? '?' + qs : ''}`);
  return unwrap<AdminReferrerListResponse>(response);
}

// Trigger a ChottuLink referral-link sync now (mint missing links + refresh clicks/installs).
// Backend shares the cron's Redis lock, so this no-ops if a run is already in progress.
export async function adminTriggerLinkSync(): Promise<{ ranBy: string; skipped: boolean; discovered: number; synced: number }> {
  const response = await fetchWithAuth('/referrals/admin/link-sync', { method: 'POST' });
  return unwrap<{ ranBy: string; skipped: boolean; discovered: number; synced: number }>(response);
}

export async function adminListReferrals(params: { page?: number; limit?: number; referrerId?: string } = {}): Promise<AdminReferralListResponse> {
  const q = new URLSearchParams();
  if (params.page) q.set('page', String(params.page));
  if (params.limit) q.set('limit', String(params.limit));
  if (params.referrerId) q.set('referrerId', params.referrerId);
  const qs = q.toString();
  const response = await fetchWithAuth(`/referrals/admin${qs ? '?' + qs : ''}`);
  return unwrap<AdminReferralListResponse>(response);
}

// ── Sổ hoa hồng theo CHUYẾN của một người giới thiệu (đối soát) ──────────
// Gộp cả BA nguồn tiền, đã net thu hồi, mỗi (nguồn, đơn hàng) một dòng. Backend phải
// deploy TRƯỚC admin: BE cũ chưa có route này sẽ trả 404 và UI hiện banner "chưa hỗ trợ"
// thay vì toast lỗi đỏ.
export type ReferrerTripSource = 'TRIP' | 'AGENT' | 'KOL_OVERRIDE';

export type AdminReferrerTripRow = {
  /** `${source}:${orderKey}` — cùng một chuyến có thể ra 2 dòng hợp lệ (khác nguồn). */
  key: string;
  source: ReferrerTripSource;
  orderId: string | null;
  /** MULTI_STOP = đơn bao xe (đặt hộ), UNKNOWN = không khớp bảng nào / dòng chưa gắn chuyến. */
  orderKind: 'BOOKING' | 'MULTI_STOP' | 'UNKNOWN';
  /** Chỉ có khi chuyến TỒN TẠI trong bảng booking ⇒ chỉ dòng này mới mở được chi tiết. */
  bookingId: string | null;
  /** Đã net thu hồi — có thể 0, hoặc ÂM với dòng cũ bị thu hồi trùng. */
  amount: number;
  /** Số ghi có ban đầu, trước thu hồi. */
  grossAmount: number;
  clawedBack: boolean;
  /** DRIVER_MAIN = hoa hồng đặt hộ trả vào ví TÀI XẾ, không nằm trong lũy kế affiliate. */
  walletType: string | null;
  creditedAt: string;
  clawedBackAt: string | null;
  yearMonthVn: string | null;
  /** Snapshot gốc lúc tính hoa hồng — mỗi nguồn một nghĩa, xem BE. */
  base: number | null;
  percent: number | null;
  /** Người được mời (TRIP) / KOL tuyến dưới (KOL_OVERRIDE) / khách của chuyến (AGENT). */
  counterparty: { id: string; fullName: string | null; phone: string | null } | null;
  booking: {
    status: string;
    price: number;
    createdAt: string;
    completedAt: string | null;
    scheduledFromTime: string | null;
    isTestTrip: boolean;
    pickupAddress: string | null;
    dropoffAddress: string | null;
  } | null;
};

export type AdminReferrerTripsResponse = {
  data: AdminReferrerTripRow[];
  meta: {
    page: number; limit: number; total: number; totalPages: number;
    hasNext: boolean; hasPrevious: boolean;
    totals: {
      trip: number;
      agent: number;
      kolOverride: number;
      /** trip + agent + kolOverride — so được với `lifetimeTotal` (ví USER_REFERRAL). */
      affiliate: number;
      /** Đặt hộ trả vào ví tài xế — CỐ Ý tách, không cộng vào affiliate. */
      agentDriverWallet: number;
    };
  };
};

export async function adminListReferrerTrips(
  referrerId: string,
  params: {
    page?: number;
    limit?: number;
    /** Ngày VN `YYYY-MM-DD`. Phải gửi CẶP from+to, BE trả 400 nếu chỉ có một đầu. */
    from?: string;
    to?: string;
    source?: ReferrerTripSource;
  } = {},
): Promise<AdminReferrerTripsResponse> {
  const q = new URLSearchParams();
  if (params.page) q.set('page', String(params.page));
  if (params.limit) q.set('limit', String(params.limit));
  if (params.from && params.to) {
    q.set('from', params.from);
    q.set('to', params.to);
  }
  if (params.source) q.set('source', params.source);
  const qs = q.toString();
  const response = await fetchWithAuth(
    `/referrals/admin/referrers/${referrerId}/trips${qs ? '?' + qs : ''}`,
  );
  return unwrap<AdminReferrerTripsResponse>(response);
}

export type AdminReferralDetail = AdminReferralRow & {
  events: Array<{ id: string; type: 'SIGNUP' | 'TRIP' | 'CLAWBACK'; amount: number; bookingId: string | null; note: string | null; createdAt: string; createdByAdminId: string | null }>;
};

export async function adminGetReferralDetail(id: string): Promise<AdminReferralDetail> {
  const response = await fetchWithAuth(`/referrals/admin/${id}`);
  return unwrap<AdminReferralDetail>(response);
}

export async function adminClawbackReferralEvent(eventId: string, reason: string): Promise<{ id: string }> {
  const response = await fetchWithAuth(`/referrals/admin/events/${eventId}/clawback`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
  return unwrap(response);
}

// Same shape the end user sees on the mobile app — for admin support to look up a specific
// customer's affiliate balance + recent referees on their behalf.
export type AdminUserReferralStats = {
  code: string;
  shareLink: string;
  balance: number;
  refereeCount: number;
  referees: Array<{
    refereeId: string;
    refereePhone: string | null;
    refereeName: string | null;
    signupRewardCredited: boolean;
    tripCountUsed: number;
    tripRewardTotal: number;
    createdAt: string;
  }>;
};

export async function adminGetUserReferralStats(userId: string): Promise<AdminUserReferralStats> {
  const response = await fetchWithAuth(`/referrals/admin/users/${userId}/stats`);
  return unwrap<AdminUserReferralStats>(response);
}

// ─────────────────────────────────────────────────────────────────────
// Withdrawals (admin)
// ─────────────────────────────────────────────────────────────────────

export type WithdrawalStatus = 'PENDING' | 'APPROVED' | 'TRANSFERRED' | 'REJECTED';

export type AdminWithdrawalRow = {
  id: string;
  userId: string;
  userPhone?: string;
  userName?: string;
  amount: number;
  bankName: string;
  accountNumber: string;
  accountHolder: string;
  status: WithdrawalStatus;
  adminNote?: string | null;
  createdAt: string;
  reviewedAt?: string | null;
};

export type AdminWithdrawalListResponse = {
  data: AdminWithdrawalRow[];
  meta: { page: number; limit: number; total: number; totalPages: number; hasNext: boolean; hasPrevious: boolean };
};

export async function adminListWithdrawals(params: { status?: WithdrawalStatus; page?: number; limit?: number } = {}): Promise<AdminWithdrawalListResponse> {
  const q = new URLSearchParams();
  if (params.status) q.set('status', params.status);
  if (params.page) q.set('page', String(params.page));
  if (params.limit) q.set('limit', String(params.limit));
  const qs = q.toString();
  const response = await fetchWithAuth(`/withdrawals${qs ? '?' + qs : ''}`);
  return unwrap<AdminWithdrawalListResponse>(response);
}

export async function adminApproveWithdrawal(id: string, note?: string): Promise<AdminWithdrawalRow> {
  const response = await fetchWithAuth(`/withdrawals/${id}/approve`, {
    method: 'POST',
    body: JSON.stringify({ note }),
  });
  return unwrap(response);
}

export async function adminRejectWithdrawal(id: string, note: string): Promise<AdminWithdrawalRow> {
  const response = await fetchWithAuth(`/withdrawals/${id}/reject`, {
    method: 'POST',
    body: JSON.stringify({ note }),
  });
  return unwrap(response);
}

export async function adminMarkWithdrawalTransferred(id: string): Promise<AdminWithdrawalRow> {
  const response = await fetchWithAuth(`/withdrawals/${id}/mark-transferred`, {
    method: 'POST',
  });
  return unwrap(response);
}

// ─────────────────────────────────────────────────────────────────────
// KOL / KOC (admin)
// ─────────────────────────────────────────────────────────────────────

export type KolKind = 'STANDARD' | 'LEADER';
export type KolStatus = 'PENDING' | 'ACTIVE' | 'REVOKED';

export type AdminKolRow = {
  userId: string;
  userFullName: string | null;
  userPhone: string | null;
  kind: KolKind;
  status: KolStatus;
  commissionPercent: number | null;
  leaderId: string | null;
  leaderName: string | null;
  displayName: string | null;
  note: string | null;
  // Mức điểm khách nhận khi đăng ký qua MÃ CÁ NHÂN của KOL này (link chia sẻ
  // mang mã cá nhân, KHÔNG mang kol_code). 0 = tắt → khách nhận welcome bonus
  // chung. Additive — backend cũ không trả thì coi như 0.
  refereeRewardPoints?: number;
  // Trần số lượt được thưởng qua mã cá nhân. 0 = không giới hạn. Đường mã cá
  // nhân không có kol_code để bump usedCount nên đây là trần DUY NHẤT của nó.
  refereeRewardUsageLimit?: number;
  createdAt: string;
};

export type AdminKolListResponse = {
  data: AdminKolRow[];
  meta: { page: number; limit: number; total: number; totalPages: number; hasNext: boolean; hasPrevious: boolean };
};

export async function adminListKols(params: {
  page?: number;
  limit?: number;
  search?: string;
  kind?: KolKind;
  status?: KolStatus;
} = {}): Promise<AdminKolListResponse> {
  const q = new URLSearchParams();
  if (params.page) q.set('page', String(params.page));
  if (params.limit) q.set('limit', String(params.limit));
  if (params.search) q.set('search', params.search);
  if (params.kind) q.set('kind', params.kind);
  if (params.status) q.set('status', params.status);
  const qs = q.toString();
  const response = await fetchWithAuth(`/kol/admin/kols${qs ? '?' + qs : ''}`);
  return unwrap<AdminKolListResponse>(response);
}

// Promote / approve a user to KOL (also re-activates a REVOKED profile). Sets status ACTIVE.
export async function adminPromoteKol(userId: string, body: {
  kind: KolKind;
  commissionPercent?: number | null;
  refereeRewardPoints?: number;
  refereeRewardUsageLimit?: number;
  leaderId?: string;
  displayName?: string;
  note?: string;
}): Promise<AdminKolRow> {
  const response = await fetchWithAuth(`/kol/admin/users/${userId}`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return unwrap<AdminKolRow>(response);
}

export async function adminUpdateKol(userId: string, body: {
  kind?: KolKind;
  commissionPercent?: number | null;
  refereeRewardPoints?: number;
  refereeRewardUsageLimit?: number;
  leaderId?: string | null;
  displayName?: string;
  note?: string;
  status?: KolStatus;
}): Promise<AdminKolRow> {
  const response = await fetchWithAuth(`/kol/admin/kols/${userId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
  return unwrap<AdminKolRow>(response);
}

export async function adminAssignKolLeader(userId: string, leaderId: string): Promise<AdminKolRow> {
  const response = await fetchWithAuth(`/kol/admin/kols/${userId}/assign-leader`, {
    method: 'POST',
    body: JSON.stringify({ leaderId }),
  });
  return unwrap<AdminKolRow>(response);
}

export async function adminRevokeKol(userId: string): Promise<AdminKolRow> {
  const response = await fetchWithAuth(`/kol/admin/kols/${userId}/revoke`, {
    method: 'POST',
  });
  return unwrap<AdminKolRow>(response);
}

// ── Mã ưu đãi của KOL (kol_code): khách dùng mã → khách được cộng điểm thưởng ──

export type KolCodeRow = {
  id: string;
  code: string;
  ownerUserId: string;
  refereeRewardPoints: number;
  isActive: boolean;
  campaignName: string | null;
  startDate: string | null;
  endDate: string | null;
  usageLimit: number;
  dailyLimit: number;
  usedCount: number;
  createdAt: string;
};

export type KolCodeReport = {
  code: string;
  isActive: boolean;
  usageLimit: number;
  usedCount: number;
  dailyLimit: number;
  refereeRewardPoints: number;
  totalReferees: number;
  converted: number;
  totalPointsCredited: number;
};

export async function adminListKolCodes(userId: string): Promise<KolCodeRow[]> {
  const response = await fetchWithAuth(`/kol/admin/kols/${userId}/codes`);
  return unwrap<KolCodeRow[]>(response);
}

export async function adminCreateKolCode(
  userId: string,
  body: {
    code?: string;
    refereeRewardPoints: number;
    usageLimit: number;
    dailyLimit?: number;
    campaignName?: string;
    startDate?: string;
    endDate?: string;
  },
): Promise<KolCodeRow> {
  const response = await fetchWithAuth(`/kol/admin/kols/${userId}/codes`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return unwrap<KolCodeRow>(response);
}

export async function adminUpdateKolCode(
  id: string,
  body: {
    refereeRewardPoints?: number;
    usageLimit?: number;
    dailyLimit?: number;
    isActive?: boolean;
    campaignName?: string;
    startDate?: string;
    endDate?: string;
  },
): Promise<KolCodeRow> {
  const response = await fetchWithAuth(`/kol/admin/codes/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
  return unwrap<KolCodeRow>(response);
}

export async function adminDeactivateKolCode(id: string): Promise<{ ok: true }> {
  const response = await fetchWithAuth(`/kol/admin/codes/${id}/deactivate`, {
    method: 'POST',
  });
  return unwrap<{ ok: true }>(response);
}

// Hard-delete — backend chỉ cho xoá mã SẠCH (chưa dùng / chưa referral); mã đã dùng trả 400,
// buộc dùng deactivate. Toast lỗi backend cho người dùng.
export async function adminDeleteKolCode(id: string): Promise<{ ok: true }> {
  const response = await fetchWithAuth(`/kol/admin/codes/${id}`, {
    method: 'DELETE',
  });
  return unwrap<{ ok: true }>(response);
}

export async function adminKolCodeReport(id: string): Promise<KolCodeReport> {
  const response = await fetchWithAuth(`/kol/admin/codes/${id}/report`);
  return unwrap<KolCodeReport>(response);
}

// ─────────────────────────────────────────────────────────────────────
// Booking-agent (đại lý đặt hộ) — admin management
// ─────────────────────────────────────────────────────────────────────

export type AgentStatus = 'PENDING' | 'ACTIVE' | 'REVOKED';

export type AdminAgentRow = {
  id: string;
  userId: string;
  status: AgentStatus;
  commissionPercent: number | null; // null ⇒ dùng mức nhóm (BOOKING_AGENT_COMMISSION_PERCENT)
  displayName: string | null;
  note: string | null;
  userFullName: string | null;
  userPhone: string | null;
  isDriver: boolean; // tài khoản này cũng là tài xế?
  createdAt: string;
};

export type AdminAgentListResponse = {
  data: AdminAgentRow[];
  meta: { page: number; limit: number; total: number; totalPages: number; hasNext: boolean; hasPrevious: boolean };
};

export async function adminListAgents(params: {
  page?: number;
  limit?: number;
  search?: string;
  status?: AgentStatus;
} = {}): Promise<AdminAgentListResponse> {
  const q = new URLSearchParams();
  if (params.page) q.set('page', String(params.page));
  if (params.limit) q.set('limit', String(params.limit));
  if (params.search) q.set('search', params.search);
  if (params.status) q.set('status', params.status);
  const qs = q.toString();
  return unwrap<AdminAgentListResponse>(await fetchWithAuth(`/agent/admin/agents${qs ? '?' + qs : ''}`));
}

// Promote / approve an account (USER or DRIVER) to booking-agent (also re-activates REVOKED). → ACTIVE.
export async function adminPromoteAgent(userId: string, body: {
  commissionPercent?: number | null;
  displayName?: string;
  note?: string;
}): Promise<AdminAgentRow> {
  return unwrap<AdminAgentRow>(await fetchWithAuth(`/agent/admin/users/${userId}`, {
    method: 'POST',
    body: JSON.stringify(body),
  }));
}

export async function adminUpdateAgent(userId: string, body: {
  commissionPercent?: number | null;
  displayName?: string;
  note?: string;
  status?: AgentStatus;
}): Promise<AdminAgentRow> {
  return unwrap<AdminAgentRow>(await fetchWithAuth(`/agent/admin/agents/${userId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  }));
}

export async function adminRevokeAgent(userId: string): Promise<AdminAgentRow> {
  return unwrap<AdminAgentRow>(await fetchWithAuth(`/agent/admin/agents/${userId}/revoke`, {
    method: 'POST',
  }));
}

// ── admin browse + void of đặt-hộ orders ──
export type AdminAgentOrder = {
  id: string;
  status: 'DRAFT' | 'SEARCHING' | 'ACCEPTED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
  billingMode: 'BAO' | 'GHEP';
  waypoints: AgentWaypoint[];
  passengers: AgentPassenger[];
  capacityRequired: number;
  totalFare: number | null;
  commissionAmount: number | null;
  paymentMethod: string | null;
  contractNumber: string | null;
  createdAt: string;
  completedAt: string | null;
  agentUserId: string;
  agentName: string | null;
  agentPhone: string | null;
  driverId: string | null;
  driverName: string | null;
  driverPhone: string | null;
  customerName: string | null;
  /** Tuyến hệ thống xếp cho chuyến. Khác tuyến chuyến chủ = ghép theo hành lang. */
  routeName: string | null;
  customerPhone: string | null;
};

export type AdminAgentOrderListResponse = {
  data: AdminAgentOrder[];
  meta: { page: number; limit: number; total: number; totalPages: number; hasNext: boolean; hasPrevious: boolean };
};

export async function adminListAgentOrders(params: {
  page?: number;
  limit?: number;
  status?: AdminAgentOrder['status'];
  search?: string;
} = {}): Promise<AdminAgentOrderListResponse> {
  const q = new URLSearchParams();
  if (params.page) q.set('page', String(params.page));
  if (params.limit) q.set('limit', String(params.limit));
  if (params.status) q.set('status', params.status);
  if (params.search) q.set('search', params.search);
  const qs = q.toString();
  return unwrap<AdminAgentOrderListResponse>(await fetchWithAuth(`/agent/admin/orders${qs ? '?' + qs : ''}`));
}

/** Void a COMPLETED order → clawback the agent commission. */
export async function adminVoidAgentOrder(id: string, reason?: string): Promise<AdminAgentOrder> {
  return unwrap<AdminAgentOrder>(await fetchWithAuth(`/agent/admin/orders/${id}/void`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  }));
}

// ─────────────────────────────────────────────────────────────────────
// KOL / KOC portal (self-service — the KOL logs in here to see their own dashboard)
// ─────────────────────────────────────────────────────────────────────

// Passwordless login for the KOL portal.
export async function sendKolLoginOtp(phone: string): Promise<{ message: string }> {
  const response = await fetch(`${API_BASE_URL}/auth/send-login-otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone }),
  });
  if (!response.ok) {
    const e = await response.json().catch(() => ({}));
    throw buildApiError({
      body: e,
      httpStatus: response.status,
      path: 'POST /auth/send-login-otp',
      fallbackMessage: 'Gửi OTP thất bại. Vui lòng thử lại.',
    });
  }
  return response.json().then((b) => b.data ?? b);
}

// Verify OTP → tokens. Stores them (single-session: this invalidates the KOL's mobile session).
export async function kolLoginOtp(phone: string, otp: string): Promise<any> {
  const response = await fetch(`${API_BASE_URL}/auth/login-otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, otp }),
  });
  if (!response.ok) {
    const e = await response.json().catch(() => ({}));
    throw buildApiError({
      body: e,
      httpStatus: response.status,
      path: 'POST /auth/login-otp',
      fallbackMessage: 'Đăng nhập thất bại. Vui lòng thử lại.',
    });
  }
  const data = await response.json();
  if (data?.data?.access_token && typeof window !== 'undefined') {
    localStorage.setItem('access_token', data.data.access_token);
    if (data.data.refresh_token) localStorage.setItem('refresh_token', data.data.refresh_token);
  }
  return data;
}

export type KolBankInfo = { bankName: string; accountNumber: string; accountHolder: string };

export type KolMe = {
  kind: KolKind;
  status: KolStatus;
  displayName: string | null;
  code: string;
  shareLink: string | null;
  commissionPercent: number | null;
  balance: number;
  tripRewardTotal: number;
  refereeCount: number;
  tripCount: number;
  bankInfo: KolBankInfo | null;
};

export async function getKolMe(): Promise<KolMe> {
  const response = await fetchWithAuth('/kol/me');
  return unwrap<KolMe>(response);
}

// ─────────────────────────── Booking-agent (đặt hộ) portal ───────────────────────────
export type AgentMe = {
  status: string;
  displayName: string | null;
  commissionPercent: number | null;
  bankInfo: KolBankInfo | null;
  // Số dư ví hoa hồng (additive — có thể undefined nếu backend cũ). walletType để UI đặt nhãn đúng:
  // USER_REFERRAL = ví hoa hồng (đại lý là khách), DRIVER_MAIN = ví tài xế (đại lý là tài xế).
  walletBalance?: number;
  walletType?: 'USER_REFERRAL' | 'DRIVER_MAIN';
  // Số dư ví affiliate (USER_REFERRAL) — additive, backend LUÔN trả kể cả khi
  // walletType là DRIVER_MAIN. Tài xế kiếm hoa hồng đặt hộ lúc CHƯA DUYỆT thì
  // tiền nằm ở ví này; sau khi được duyệt walletType đổi sang DRIVER_MAIN, nếu
  // gate phần rút chỉ theo walletType thì số tiền đó biến mất khỏi màn hình và
  // không rút được nữa dù vẫn là tiền của họ.
  referralBalance?: number;
  // Tiền ĐANG BỊ GIỮ cho lệnh rút chưa xong (PENDING/APPROVED). Lúc gửi lệnh,
  // backend TRỪ HẲN tiền khỏi ví affiliate sang ví trung gian ⇒ referralBalance
  // về 0. Không có field này thì gate `referralBalance > 0` sẽ ẩn cả khối rút
  // lẫn lịch sử đúng lúc người dùng đang chờ chuyển khoản — mất dấu tiền.
  referralHeld?: number;
  // Mức rút tối thiểu (BOK_004 nếu gửi thấp hơn). Hiện trước thay vì để người
  // dùng bấm rồi ăn lỗi.
  referralMinWithdrawal?: number;
  phone?: string | null;
  role?: string | null;
};
export type AgentWaypoint = { label?: string | null; address: string; lat: number; lng: number };
export type AgentPassenger = {
  name: string; phone: string; pickupIdx: number; dropoffIdx: number; note?: string | null;
};
export type AgentOrder = {
  id: string;
  status: 'DRAFT' | 'SEARCHING' | 'ACCEPTED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
  billingMode: 'BAO' | 'GHEP';
  waypoints: AgentWaypoint[];
  passengers: AgentPassenger[];
  capacityRequired: number;
  totalFare: number | null;
  priceBreakdown: Record<string, any> | null;
  perPassengerFare: { passengerIdx: number; amount: number }[] | null;
  driverId: string | null;
  commissionAmount: number | null;
  createdAt: string;
};

export async function sendAgentLoginOtp(phone: string): Promise<{ message: string }> {
  const response = await fetch(`${API_BASE_URL}/auth/send-login-otp`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone }),
  });
  if (!response.ok) {
    const e = await response.json().catch(() => ({}));
    throw buildApiError({
      body: e,
      httpStatus: response.status,
      path: 'POST /auth/send-otp',
      fallbackMessage: 'Không gửi được mã OTP. Vui lòng thử lại.',
    });
  }
  return response.json();
}
export async function agentLoginOtp(phone: string, otp: string): Promise<any> {
  const response = await fetch(`${API_BASE_URL}/auth/login-otp`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone, otp }),
  });
  if (!response.ok) {
    const e = await response.json().catch(() => ({}));
    throw buildApiError({
      body: e,
      httpStatus: response.status,
      path: 'POST /auth/login-otp',
      fallbackMessage: 'Đăng nhập thất bại. Vui lòng thử lại.',
    });
  }
  const data = await response.json();
  if (data?.data?.access_token && typeof window !== 'undefined') {
    localStorage.setItem('access_token', data.data.access_token);
    if (data.data.refresh_token) localStorage.setItem('refresh_token', data.data.refresh_token);
  }
  return data;
}
export async function getAgentMe(): Promise<AgentMe> {
  return unwrap<AgentMe>(await fetchWithAuth('/agent/me'));
}

// ───────── Đăng ký tài khoản tự phục vụ (mirror app khách) + ứng tuyển đại lý ─────────
// Cổng đại lý (backend) mở cho MỌI tài khoản đã đăng nhập, nên đăng ký = tạo tài khoản role
// USER (đúng hợp đồng /auth/* mà app khách đang dùng) rồi tự đăng nhập thẳng vào cổng.

// Bước 1: gửi OTP đăng ký (6 số, hết hạn 5 phút, gửi qua Zalo/SMS). Không cần auth.
export async function sendRegistrationOtp(phone: string): Promise<{ message: string }> {
  const response = await fetch(`${API_BASE_URL}/auth/send-registration-otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone }),
  });
  if (!response.ok) {
    const e = await response.json().catch(() => ({}));
    throw buildApiError({
      body: e,
      httpStatus: response.status,
      path: 'POST /auth/send-otp',
      fallbackMessage: 'Không gửi được mã OTP. Vui lòng thử lại.',
    });
  }
  return response.json().then((b) => b.data ?? b);
}

// Bước 2: tạo tài khoản (role USER) + lưu token → đăng nhập luôn. Cùng body-shape app khách gửi
// (role mặc định USER; referralCode tuỳ chọn — chỉ gửi khi có, tránh 400 do rỗng).
export async function registerAccount(body: {
  phone: string;
  pass: string;
  fullName?: string;
  otp: string;
  referralCode?: string;
}): Promise<{ access_token?: string; refresh_token?: string; user?: any; requirePhoneUpdate?: boolean }> {
  const response = await fetch(`${API_BASE_URL}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, role: 'USER' }),
  });
  if (!response.ok) {
    const e = await response.json().catch(() => ({}));
    throw buildApiError({
      body: e,
      httpStatus: response.status,
      path: 'POST /auth/register',
      fallbackMessage: 'Đăng ký thất bại. Vui lòng thử lại.',
    });
  }
  const data = await response.json();
  const tokens = data?.data ?? data;
  if (tokens?.access_token && typeof window !== 'undefined') {
    localStorage.setItem('access_token', tokens.access_token);
    if (tokens.refresh_token) localStorage.setItem('refresh_token', tokens.refresh_token);
  }
  return tokens;
}

// Ứng tuyển làm đại lý đặt hộ — CẦN đã đăng nhập (gọi sau register/login). Best-effort: tạo hồ sơ
// PENDING để admin thấy trong danh sách đại lý và cấp % hoa hồng riêng. Server idempotent; nếu đã
// ACTIVE nó ném lỗi → caller nuốt lỗi, đừng chặn UX.
export async function applyAgent(note?: string): Promise<{ status?: string; commissionPercent?: number | null }> {
  return unwrap(await fetchWithAuth('/agent/apply', { method: 'POST', body: JSON.stringify({ note }) }));
}

// CỔNG AN TOÀN TIỀN: ví hoa hồng đại lý chỉ TỰ RÚT được khi là ví USER_REFERRAL (đại lý là khách) —
// luồng /referrals/me/withdrawals hard-code vào ví USER_REFERRAL. Đại lý là TÀI XẾ → hoa hồng vào ví
// tài xế (DRIVER_MAIN), backend CHƯA có API tự rút → cổng chỉ hiển thị số dư, KHÔNG cho gửi lệnh rút.
export function agentCanSelfWithdraw(walletType: AgentMe['walletType']): boolean {
  return walletType === 'USER_REFERRAL';
}

/**
 * Có được gửi lệnh rút không — dùng cho CỔNG UI (phần "Tạo lệnh rút" + tài khoản
 * nhận tiền). Rộng hơn `agentCanSelfWithdraw` đúng một ca:
 *
 * Tài xế kiếm hoa hồng đặt hộ lúc CHƯA DUYỆT → tiền vào ví affiliate. Sau khi
 * admin duyệt, walletType chuyển sang DRIVER_MAIN và gate cũ sẽ ẩn phần rút —
 * khoá luôn số tiền họ đã kiếm. Nên còn tiền trong ví affiliate thì vẫn cho rút,
 * bất kể walletType hiện là gì.
 *
 * Vẫn KHÔNG mở đường rút cho ví tài xế: /referrals/me/withdrawals hard-code ví
 * USER_REFERRAL, nên lệnh rút chỉ động vào đúng số dư affiliate này.
 */
export function agentCanRequestWithdrawal(
  me: Pick<AgentMe, 'walletType' | 'referralBalance' | 'referralHeld'>,
): boolean {
  const coTien = (me.referralBalance ?? 0) > 0 || (me.referralHeld ?? 0) > 0;
  return agentCanSelfWithdraw(me.walletType) || coTien;
}
export async function listAgentOrders(page = 1, limit = 20): Promise<{ data: AgentOrder[]; meta: any }> {
  return unwrap(await fetchWithAuth(`/agent/orders?page=${page}&limit=${limit}`));
}

export type AgentBookingInvoice = {
  status: string;
  invNo: string | null;
  invSeries?: string | null;
  lookupCode: string | null;
  lookupUrl: string | null;
  issuedAt: string | null;
  invDate: string;
};

// Đặt hộ chuyến-thường (POST /agent/bookings) → "Đơn của tôi". Slim shape from the backend.
export type AgentBooking = {
  id: string;
  status: string;
  serviceType: 'RIDE' | 'DELIVERY' | 'CARPOOL';
  pickupAddress: { address?: string } | null;
  dropoffAddress: { address?: string } | null;
  finalPrice: number | null;
  tipAmount?: number | null;
  agentCommissionAmount: number | null;
  agentCommissionPercent: number | null;
  // Hoa hồng "dự kiến" cho đơn CHƯA hoàn thành (null nếu đã có số thật / không phát sinh). additive.
  agentCommissionEstimate?: number | null;
  customerName: string | null;
  /** Tuyến hệ thống xếp cho chuyến. Khác tuyến chuyến chủ = ghép theo hành lang. */
  routeName: string | null;
  customerPhone: string | null;
  passengerNames: string[] | null;
  vatInfo?: {
    companyName?: string | null;
    taxCode?: string | null;
    companyAddress?: string | null;
    invoiceEmail?: string | null;
  } | null;
  invoice?: AgentBookingInvoice | null;
  createdAt: string;
};
export async function listAgentBookings(page = 1, limit = 50): Promise<{ data: AgentBooking[]; meta: any }> {
  return unwrap(await fetchWithAuth(`/agent/bookings?page=${page}&limit=${limit}`));
}
export async function cancelAgentBooking(id: string, reason?: string): Promise<void> {
  // Không cần kiểm `res.ok`: fetchWithAuth đã ném ApiError kèm câu tiếng Việt.
  await fetchWithAuth(`/agent/bookings/${id}/cancel`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}
export async function getAgentOrder(id: string): Promise<AgentOrder> {
  return unwrap<AgentOrder>(await fetchWithAuth(`/agent/orders/${id}`));
}
export async function createAgentOrder(body: {
  billingMode: 'BAO' | 'GHEP';
  waypoints: AgentWaypoint[];
  passengers: AgentPassenger[];
  paymentMethod?: string;
}): Promise<AgentOrder> {
  return unwrap<AgentOrder>(await fetchWithAuth('/agent/orders', { method: 'POST', body: JSON.stringify(body) }));
}
export async function quoteAgentOrder(id: string): Promise<AgentOrder> {
  return unwrap<AgentOrder>(await fetchWithAuth(`/agent/orders/${id}/quote`, { method: 'POST' }));
}
export async function submitAgentOrder(id: string): Promise<AgentOrder> {
  return unwrap<AgentOrder>(await fetchWithAuth(`/agent/orders/${id}/submit`, { method: 'POST' }));
}
export async function redispatchAgentOrder(id: string): Promise<{ offered: number }> {
  return unwrap(await fetchWithAuth(`/agent/orders/${id}/redispatch`, { method: 'POST' }));
}
export async function cancelAgentOrder(id: string): Promise<AgentOrder> {
  return unwrap<AgentOrder>(await fetchWithAuth(`/agent/orders/${id}/cancel`, { method: 'POST' }));
}
/**
 * Fetch the contract PDF WITH the auth header and hand it to the browser (a bare URL can't carry
 * the JWT). We use a synthetic <a download> click rather than window.open: the fetch+blob awaits
 * push us out of the click gesture, so window.open would be popup-blocked in Safari/others. A
 * download-anchor click is not gated by the popup blocker. Rejects on fetch/blob failure so the
 * caller can surface it (don't swallow — otherwise the button silently does nothing).
 */
export async function openAgentContract(id: string): Promise<void> {
  const res = await fetchWithAuth(`/agent/orders/${id}/contract.pdf`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `hop-dong-dat-ho-${id}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// ── Đại lý "đi ghép": tạo booking carpool hộ từng khách (giá theo tuyến) ──
export type AgentGhepAddr = { address: string; lat: number; long: number };
export type AgentGhepPassenger = {
  phone: string;
  name?: string;
  pickupAddress: AgentGhepAddr;
  dropoffAddress: AgentGhepAddr;
  promotionId?: number;
};
export type AgentGhepResult = {
  count: number;
  bookings: Array<{ id: string; shareLink?: string; customerPhone?: string; finalPrice?: number | null }>;
  failed: Array<{ phone: string; error: string }>;
};

export async function createAgentGhepBookings(body: {
  passengers: AgentGhepPassenger[];
  note?: string;
  scheduledTime?: string;
}): Promise<AgentGhepResult> {
  return unwrap<AgentGhepResult>(
    await fetchWithAuth('/agent/bookings/ghep', { method: 'POST', body: JSON.stringify(body) }),
  );
}

export type KolReferee = {
  refereeId: string;
  refereeName: string | null;
  refereePhone: string | null;
  firstTripDone: boolean;
  firstTripAt: string | null;
  commissionEarned: number;
  createdAt: string;
};

export async function getKolReferees(page = 1, limit = 20): Promise<{ data: KolReferee[]; meta: { total: number; page: number; limit: number; totalPages: number } }> {
  const response = await fetchWithAuth(`/kol/me/referees?page=${page}&limit=${limit}`);
  return unwrap(response);
}

export type KolLeaderDashboard = {
  kind: KolKind;
  yearMonthVn: string;
  teamEarningsThisMonth: number;
  threshold: number;
  currentRate: number;
  overrideEarnedMonth: number;
  overrideEarnedTotal: number;
  subKols: Array<{ subKolUserId: string; name: string | null; earnings: number; myOverride: number }>;
};

export async function getKolLeaderDashboard(): Promise<KolLeaderDashboard> {
  const response = await fetchWithAuth('/kol/me/leader');
  return unwrap<KolLeaderDashboard>(response);
}

export type KolEarningsSeries = {
  kind: KolKind;
  granularity: 'hour' | 'day' | 'month';
  points: Array<{ label: string; value: number }>;
};

export async function getKolEarnings(from: string, to: string): Promise<KolEarningsSeries> {
  const response = await fetchWithAuth(`/kol/me/earnings?from=${from}&to=${to}`);
  return unwrap<KolEarningsSeries>(response);
}

// Withdrawal (reused from the referral module; the KOL uses the same USER_REFERRAL balance).
export type KolWithdrawal = {
  id: string;
  amount: number;
  bankName: string;
  accountNumber: string;
  accountHolder: string;
  status: 'PENDING' | 'APPROVED' | 'TRANSFERRED' | 'REJECTED';
  adminNote: string | null;
  createdAt: string;
  reviewedAt: string | null;
};

export async function updateMyBankInfo(body: KolBankInfo): Promise<KolBankInfo> {
  const response = await fetchWithAuth('/referrals/me/bank-info', {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
  return unwrap<KolBankInfo>(response);
}

export async function getMyWithdrawals(): Promise<KolWithdrawal[]> {
  const response = await fetchWithAuth('/referrals/me/withdrawals');
  const rows = await unwrap<KolWithdrawal[]>(response);
  // amount is a numeric column → pg serializes it as a string; coerce so the `number` type is honest.
  return rows.map((w) => ({ ...w, amount: Number(w.amount) }));
}

export async function submitMyWithdrawal(amount: number): Promise<KolWithdrawal> {
  const response = await fetchWithAuth('/referrals/me/withdrawals', {
    method: 'POST',
    body: JSON.stringify({ amount }),
  });
  return unwrap<KolWithdrawal>(response);
}

export async function assignTransportCompany(driverId: string, transportCompanyId: string): Promise<Driver> {
  const response = await fetchWithAuth(`/drivers/admin/${driverId}/transport-company`, {
    method: 'PUT',
    body: JSON.stringify({ transportCompanyId }),
  });
  const result = await response.json();
  return result.data || result;
}

export async function assignLinkedTransportCompany(
  driverId: string,
  linkedTransportCompanyId: string | null,
): Promise<Driver> {
  const response = await fetchWithAuth(`/drivers/admin/${driverId}/linked-transport-company`, {
    method: 'PUT',
    body: JSON.stringify({ linkedTransportCompanyId }),
  });
  const result = await response.json();
  return result.data || result;
}

export async function getTransportCompanyList(): Promise<TransportCompany[]> {
  const response = await fetchWithAuth('/transport-companies');
  const result = await response.json();
  return result.data || result;
}

export type FinanceDashboard = {
  range: { from: string; to: string };
  cashFlow: {
    driverPayosTopUp: number;
    driverAdminPromoCredit: number;
    driverDeducted: number;
    totalTripIncludingTax: number;
  };
  breakdown: {
    vigoRevenue: number;
    totalVat: number;
    vigoVatRemit: number;
    htxTotalReceived: number;
    driverTotalReceived: number;
    totalPit: number;
    affiliateCredited: number;
    affiliateWithdrawn: number;
  };
  topHtx: Array<{
    id: string;
    name: string;
    bookingCount: number;
    grossRevenue: number;
    commissionAmount: number;
    netIncome: number;
  }>;
  topDrivers: Array<{
    id: string;
    fullName: string;
    phone: string;
    bookingCount: number;
    netEarnings: number;
  }>;
  topAffiliates: Array<{
    id: string;
    fullName: string;
    phone: string;
    tripCount: number;
    totalCredited: number;
  }>;
};

export async function getFinanceDashboard(from: string, to: string): Promise<FinanceDashboard> {
  const qs = new URLSearchParams({ from, to });
  const response = await fetchWithAuth(`/admin/finance/dashboard?${qs.toString()}`);
  const result = await response.json();
  return result.data;
}

export type FinanceSeries = {
  metric: string;
  granularity: 'hour' | 'day' | 'month';
  points: Array<{ label: string; value: number }>;
};

export async function getFinanceSeries(metric: string, from: string, to: string): Promise<FinanceSeries> {
  const qs = new URLSearchParams({ metric, from, to });
  const response = await fetchWithAuth(`/admin/finance/series?${qs.toString()}`);
  const result = await response.json();
  return result.data;
}

export type AdminOverview = {
  range: { from: string; to: string };
  realtime: { activeTrips: number; waitingCustomers: number; onlineDrivers: number; busyDrivers: number };
  today: { created: number; completed: number; cancelled: number; completionRate: number; newUsers: number };
  queues: { awaitingClaim: number; processing: number; driversPendingApproval: number; withdrawalsPending: number };
  // Field `?: number | null` = số "chuyến xe khách" (bao xe + đi chung, bỏ giao hàng/xe máy):
  // backend cũ chưa có (undefined) hoặc bộ đếm lỗi (null) → UI hiện "—", KHÔNG hiện 0.
  business: {
    completedTripsInPeriod: number; createdInPeriod: number; cancelledInPeriod: number;
    tripsInPeriod?: number | null; rideTripsInPeriod?: number | null; carpoolTripsInPeriod?: number | null;
    completedPassengerTripsInPeriod?: number | null; cancelledPassengerTripsInPeriod?: number | null;
    passengersServedInPeriod?: number | null;
  };
  supply: { totalDrivers: number; onlineDrivers: number; pendingApproval: number; newDriversInPeriod: number; activeDriversInPeriod?: number | null };
  demand: { totalCustomers: number; newCustomersInPeriod: number; activeCustomersInPeriod: number; bookingCustomersInPeriod?: number | null };
};

export async function getAdminOverview(from: string, to: string): Promise<AdminOverview> {
  const qs = new URLSearchParams({ from, to });
  const response = await fetchWithAuth(`/admin/overview?${qs.toString()}`);
  const result = await response.json();
  return result.data;
}

// Chuỗi thời gian cho một ô ĐẾM của dashboard (quyền `dashboard`, không cần `finance`).
// Cùng shape với getFinanceSeries để vẽ chung một biểu đồ.
export async function getOverviewSeries(metric: string, from: string, to: string): Promise<FinanceSeries> {
  const qs = new URLSearchParams({ metric, from, to });
  const response = await fetchWithAuth(`/admin/overview/series?${qs.toString()}`);
  const result = await response.json();
  return result.data;
}

// ─── Acquisition ("Nguồn khách") — where customers come from ────────────────
export type AcquisitionData = {
  range: { from: string; to: string; granularity: 'hour' | 'day' | 'month' };
  // First-party = OUR real customers (source of truth): signups over a VN-day series + referral split.
  firstParty: {
    totalSignups: number;
    viaReferral: number;
    direct: number;
    granularity: 'hour' | 'day' | 'month';
    byDay: Array<{ date: string; label: string; signups: number }>;
  };
  // GA4 acquisition-by-channel (best-effort). `available: false` when GA4 is unconfigured or failed.
  ga4:
    | {
        available: true;
        byChannel: Array<{ channel: string; newUsers: number; totalUsers: number; signups: number }>;
      }
    | { available: false; byChannel: [] };
  // Meta paid-ads registrations (best-effort). `available: false` when unconfigured or failed.
  meta:
    | {
        available: true;
        spend: number;
        impressions: number;
        clicks: number;
        registrations: number;
        campaigns: Array<{
          name: string;
          spend: number;
          impressions: number;
          clicks: number;
          registrations: number;
        }>;
      }
    | { available: false };
  // ChottuLink referral-link CUMULATIVE totals (not range-bounded) — labeled "tổng hiện tại".
  chottulink: {
    totalClicks: number;
    totalInstalls: number;
    linkCount: number;
    referrerCount: number;
    installsUnavailable: boolean;
  };
};

export async function getAcquisition(from: string, to: string): Promise<AcquisitionData> {
  const qs = new URLSearchParams({ from, to });
  const response = await fetchWithAuth(`/admin/acquisition?${qs.toString()}`);
  const result = await response.json();
  return result.data;
}

export type CashflowCategory =
  | 'payos' | 'km' | 'earnings' | 'admin_credit' | 'refund'
  | 'admin_debit' | 'tax' | 'commission' | 'other';
/** Ví tài xế bị trừ / được cộng ở giao dịch này. */
export type DriverWalletType = 'DRIVER_MAIN' | 'DRIVER_DEPOSIT';

export type DriverCashflowRow = {
  id: string;
  amount: number;
  direction: 'in' | 'out';
  category: CashflowCategory;
  createdAt: string;
  description: string;
  refCode: string;
  walletType: DriverWalletType;
  driverUserId: string;
  driverName: string;
  driverPhone: string;
  htxName: string;
  plate: string;
};
export type DriverCashflowResponse = {
  data: DriverCashflowRow[];
  meta: { page: number; limit: number; total: number; totalPages: number; totalIn: number; totalOut: number };
};

export type HtxReconRow = {
  id: string;
  name: string;
  bookingCount: number;
  grossRevenue: number;
  totalVat: number;
  htxCommission: number;
  htxVatRemit: number;
  htxTotalReceived: number;
  vigoCommission: number;
  vigoVatRemit: number;
  platformFeeGross: number;
  km: number;
};
export type HtxReconTotals = Omit<HtxReconRow, 'id' | 'name'>;
export type HtxTripRow = {
  bookingId: string;
  createdAt: string;
  /** Mốc hoàn thành chuyến — backend mới trả (additive); FE hiển thị mốc này,
   *  fallback createdAt khi backend cũ chưa deploy. */
  completedAt?: string;
  driverName: string;
  driverPhone: string;
  plate: string;
  grossRevenue: number;
  totalVat: number;
  htxCommission: number;
  htxVatRemit: number;
  htxTotalReceived: number;
  vigoCommission: number;
  vigoVatRemit: number;
  platformFeeGross: number;
  km: number;
};

export async function getHtxReconciliation(from: string, to: string): Promise<{ data: HtxReconRow[]; totals: HtxReconTotals }> {
  const qs = new URLSearchParams({ from, to });
  const response = await fetchWithAuth(`/admin/finance/htx-reconciliation?${qs.toString()}`);
  const result = await response.json();
  return result.data ?? { data: [], totals: {} as HtxReconTotals };
}

export async function getHtxTrips(id: string, from: string, to: string): Promise<{ htx: { id: string; name: string }; bookingCount: number; trips: HtxTripRow[]; totals: HtxReconTotals }> {
  const qs = new URLSearchParams({ from, to });
  const response = await fetchWithAuth(`/admin/finance/htx-reconciliation/${encodeURIComponent(id)}?${qs.toString()}`);
  const result = await response.json();
  return result.data ?? { htx: { id, name: '' }, bookingCount: 0, trips: [], totals: {} as HtxReconTotals };
}

export async function getDriverCashflow(params: {
  from: string;
  to: string;
  page?: number;
  limit?: number;
  search?: string;
  category?: string;
}): Promise<DriverCashflowResponse> {
  const qs = new URLSearchParams({
    from: params.from,
    to: params.to,
    page: String(params.page ?? 1),
    limit: String(params.limit ?? 20),
  });
  if (params.search?.trim()) qs.set('search', params.search.trim());
  if (params.category) qs.set('category', params.category);
  const response = await fetchWithAuth(`/admin/finance/driver-cashflow?${qs.toString()}`);
  const result = await response.json();
  // TransformInterceptor hoists a paginated {data, meta} to { success, data: [...],
  // meta: {...} } — so the rows live on result.data and meta at the top level (same
  // shape getBookings reads). Returning result.data alone (the array) made the page
  // read res.data/res.meta = undefined → "Cannot read properties of undefined".
  return {
    data: result.data ?? [],
    meta: result.meta ?? {
      page: params.page ?? 1,
      limit: params.limit ?? 20,
      total: 0,
      totalPages: 1,
      totalIn: 0,
      totalOut: 0,
    },
  };
}

export async function getFeedback(params: {
  page?: number;
  limit?: number;
  category?: string;
  from?: string;
  to?: string;
  phone?: string;
} = {}): Promise<{ data: DriverFeedback[]; total: number; page: number; limit: number; totalPages: number }> {
  const query = new URLSearchParams({
    page: params.page?.toString() || '1',
    limit: params.limit?.toString() || '20',
    ...(params.category && { category: params.category }),
    ...(params.from && { from: params.from }),
    ...(params.to && { to: params.to }),
    ...(params.phone && { phone: params.phone }),
  });

  const response = await fetchWithAuth(`/feedback/admin?${query.toString()}`);
  const result = await response.json();
  return {
    data: result.data || [],
    total: result.meta?.total ?? 0,
    page: result.meta?.page ?? 1,
    limit: result.meta?.limit ?? 20,
    totalPages: result.meta?.totalPages ?? 1,
  };
}

export async function updateFeedbackNote(
  id: string,
  adminNote: string | null,
): Promise<{
  id: string;
  adminNote: string | null;
  adminNoteUpdatedAt: string | null;
  adminNoteUpdatedBy: string | null;
  adminNoteUpdatedByUser?: { id: string; fullName: string | null } | null;
}> {
  const response = await fetchWithAuth(`/feedback/admin/${id}/note`, {
    method: 'PATCH',
    body: JSON.stringify({ adminNote }),
  });
  return unwrap(response);
}

// --- Cancel-leakage detection (anti-fraud) ---

/** Suspicious cancel-leakage traces for admin review. The backend filters/sorts
 *  by `eventAt` (when the customer cancelled), not by detection time. */
export async function getLeakageTraces(
  params: {
    status?: LeakageTraceStatus;
    verdict?: LeakageVerdict;
    confidence?: 'HIGH' | 'LOW';
    driverUserId?: string;
    from?: string; // VN YYYY-MM-DD
    to?: string;   // VN YYYY-MM-DD
  } = {},
): Promise<LeakageTraceRow[]> {
  const query = new URLSearchParams({
    ...(params.status && { status: params.status }),
    ...(params.verdict && { verdict: params.verdict }),
    ...(params.confidence && { confidence: params.confidence }),
    ...(params.driverUserId && { driverUserId: params.driverUserId }),
    ...(params.from && { from: params.from }),
    ...(params.to && { to: params.to }),
  });
  const qs = query.toString();
  const response = await fetchWithAuth(`/admin/leakage-traces${qs ? `?${qs}` : ''}`);
  return unwrap<LeakageTraceRow[]>(response);
}

export async function updateLeakageTraceStatus(id: string, status: LeakageTraceStatus): Promise<void> {
  await fetchWithAuth(`/admin/leakage-traces/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}

export async function getDriverCancelStats(from?: string, to?: string): Promise<DriverCancelStat[]> {
  const q = new URLSearchParams();
  if (from) q.set('from', from);
  if (to) q.set('to', to);
  const qs = q.toString();
  const res = await fetchWithAuth(`/admin/driver-cancel-stats${qs ? `?${qs}` : ''}`);
  return unwrap<DriverCancelStat[]>(res);
}

// Per-driver list of cancelled trips backing the detail sheet's "Danh sách chuyến
// huỷ". Anchored on cancelledAt (not createdAt) and does NOT exclude VINOW/test
// bookings the way the stats row's customerCancels does — counts can legitimately
// differ, see DriverCancelTrip's doc comment.
export async function getDriverCancelDetail(driverId: string, from?: string, to?: string): Promise<DriverCancelTrip[]> {
  const q = new URLSearchParams();
  if (from) q.set('from', from);
  if (to) q.set('to', to);
  const qs = q.toString();
  const res = await fetchWithAuth(`/admin/driver-cancel-stats/${driverId}/detail${qs ? `?${qs}` : ''}`);
  return unwrap<DriverCancelTrip[]>(res);
}

// Admin ghi nhận trạng thái xử lý case tỉ lệ huỷ: CHECKING ("tôi đang check") /
// CHECKED ("đã check xong") + note nội bộ cho admin khác. Append-only phía backend.
export async function upsertDriverCancelCheck(
  driverEntityId: string,
  body: { status: DriverCancelCheckStatus; note?: string },
): Promise<void> {
  await fetchWithAuth(`/admin/driver-cancel-stats/${driverEntityId}/check`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

// Lịch sử check của 1 tài xế (mới nhất trước) — hiển thị trong dialog chi tiết.
export async function getDriverCancelCheckHistory(driverEntityId: string): Promise<DriverCancelCheckEvent[]> {
  const res = await fetchWithAuth(`/admin/driver-cancel-stats/${driverEntityId}/check-history`);
  return unwrap<DriverCancelCheckEvent[]>(res);
}

// --- RBAC (phân quyền admin theo function) ---
// Admin-only endpoints; backend là nguồn an ninh, các hàm này chỉ phục vụ UI gating.

// Quyền hiệu lực của admin đang đăng nhập (functions rỗng nếu super = thấy tất).
export async function getAdminMe(): Promise<AdminMe> {
  const res = await fetchWithAuth('/admin/me');
  return unwrap<AdminMe>(res);
}

// Đăng xuất ĐÚNG: gọi backend (best-effort) rồi xoá CẢ hai token. UserNav cũ chỉ xoá
// access_token — refresh_token còn lại có thể tự đăng nhập lại (spec §5.4).
export async function logout(): Promise<void> {
  try {
    await fetchWithAuth('/auth/logout', { method: 'POST' });
  } catch {
    /* best-effort — vẫn xoá token cục bộ dù backend lỗi/hết hạn */
  }
  if (typeof window !== 'undefined') {
    localStorage.removeItem('access_token');
    localStorage.removeItem('refresh_token');
  }
}

// CRUD role (super-only ở backend).
export async function adminListRoles(): Promise<AdminRole[]> {
  const res = await fetchWithAuth('/admin/roles');
  return unwrap<AdminRole[]>(res);
}
export async function adminCreateRole(body: { key: string; name: string; description?: string; functions: string[] }): Promise<AdminRole> {
  const res = await fetchWithAuth('/admin/roles', { method: 'POST', body: JSON.stringify(body) });
  return unwrap<AdminRole>(res);
}
export async function adminUpdateRole(id: string, body: Partial<{ name: string; description: string; functions: string[] }>): Promise<AdminRole> {
  const res = await fetchWithAuth(`/admin/roles/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
  return unwrap<AdminRole>(res);
}
export async function adminDeleteRole(id: string): Promise<void> {
  await fetchWithAuth(`/admin/roles/${id}`, { method: 'DELETE' });
}

// Catalog function (key + nhãn + nhóm) để UI render danh sách tick.
export async function adminGetFunctions(): Promise<FunctionCatalogItem[]> {
  const res = await fetchWithAuth('/admin/functions');
  return unwrap<FunctionCatalogItem[]>(res);
}

// Danh sách user admin cho màn gán quyền (kèm isSuperAdmin + role/override hiện tại).
export async function adminListAssignableUsers(): Promise<AdminAssignmentUser[]> {
  const res = await fetchWithAuth('/admin/users?role=ADMIN');
  return unwrap<AdminAssignmentUser[]>(res);
}

// Gán role / override / cờ super cho 1 user admin (set-replace, last-write-wins).
export async function adminSetUserRoles(userId: string, roleIds: string[]): Promise<void> {
  await fetchWithAuth(`/admin/users/${userId}/roles`, { method: 'POST', body: JSON.stringify({ roleIds }) });
}
export async function adminSetUserOverrides(userId: string, overrides: FunctionOverride[]): Promise<void> {
  await fetchWithAuth(`/admin/users/${userId}/overrides`, { method: 'PUT', body: JSON.stringify({ overrides }) });
}
export async function adminSetUserSuper(userId: string, value: boolean): Promise<void> {
  await fetchWithAuth(`/admin/users/${userId}/super`, { method: 'PATCH', body: JSON.stringify({ value }) });
}

// --- Giám sát hoạt động CSKH (/cskh-activity) ---
// Gộp 2 log cuộc gọi có sẵn (gọi check khách theo chuyến + làm việc với tài xế) thành
// một nhật ký chung. Chỉ đọc; quyền riêng 'cskh-activity' ở backend.

export type CskhActivityKind = 'BOOKING' | 'DRIVER';

/** Một mốc CSKH đã chuẩn hoá từ 1 trong 2 bảng nguồn. */
export type CskhCallRow = {
  id: string;
  kind: CskhActivityKind;
  createdAt: string;
  byAdminUserId: string | null;
  byAdminName: string | null;
  /** Mã kết quả: CLAIMED/CALLED/UNREACHED (khách) hoặc CALLED/…/NOTE (tài xế). */
  outcome: string;
  /** Có được tính là CUỘC GỌI THẬT không (backend quyết, xem cskh-call-labels.ts). */
  isContact: boolean;
  /** Chỉ luồng khách — bảng sự kiện tài xế không có cột lý do. */
  reason: string | null;
  /** Chỉ luồng khách: BEFORE_COMPLETE / AFTER_COMPLETE. */
  phase: string | null;
  note: string | null;
  /** bookingId hoặc driverId tuỳ `kind`. */
  targetId: string;
  personId: string | null;
  targetName: string | null;
  targetPhone: string | null;
};

export type CskhStaffStat = {
  adminUserId: string | null;
  adminName: string | null;
  total: number;
  contactCalls: number;
  called: number;
  unreached: number;
  callback: number;
  claimed: number;
  bookingEvents: number;
  driverEvents: number;
  /** Số khách/tài xế KHÁC NHAU đã thực sự gọi được/gọi tới. */
  distinctTargets: number;
  firstAt: string | null;
  lastAt: string | null;
};

export type CskhActivitySummary = {
  range: { from: string; to: string };
  totals: {
    total: number;
    contactCalls: number;
    staffCount: number;
    distinctTargets: number;
    activeStaff: number;
    staffListed: number;
  };
  byStaff: CskhStaffStat[];
  byDay: Array<{ date: string; label: string; total: number; contactCalls: number }>;
  byHour: Array<{ hour: number; label: string; total: number; contactCalls: number }>;
  byReason: Array<{ reason: string; total: number }>;
  byOutcome: Array<{ kind: CskhActivityKind; outcome: string; total: number }>;
};

export type CskhActivityFilters = {
  from: string;
  to: string;
  adminUserId?: string;
  kind?: CskhActivityKind;
  outcome?: string;
  contactOnly?: boolean;
};

/** Chỉ đẩy lên query những filter thực sự có giá trị — tránh `?kind=undefined`. */
function cskhActivityQuery(f: CskhActivityFilters): URLSearchParams {
  const qs = new URLSearchParams({ from: f.from, to: f.to });
  if (f.adminUserId) qs.set('adminUserId', f.adminUserId);
  if (f.kind) qs.set('kind', f.kind);
  if (f.outcome) qs.set('outcome', f.outcome);
  if (f.contactOnly) qs.set('contactOnly', 'true');
  return qs;
}

export async function getCskhActivityFeed(
  f: CskhActivityFilters & { page?: number; limit?: number },
): Promise<{ data: CskhCallRow[]; meta: { total: number; page: number; limit: number; totalPages: number } }> {
  const qs = cskhActivityQuery(f);
  if (f.page) qs.set('page', String(f.page));
  if (f.limit) qs.set('limit', String(f.limit));
  const res = await fetchWithAuth(`/admin/cskh-activity?${qs.toString()}`);
  return unwrap(res);
}

export async function getCskhActivitySummary(f: CskhActivityFilters): Promise<CskhActivitySummary> {
  const res = await fetchWithAuth(`/admin/cskh-activity/summary?${cskhActivityQuery(f).toString()}`);
  return unwrap<CskhActivitySummary>(res);
}

/** Danh sách nhân viên admin (id + tên) cho dropdown lọc. */
export async function getCskhActivityStaff(): Promise<Array<{ id: string; fullName: string | null }>> {
  const res = await fetchWithAuth('/admin/cskh-activity/staff');
  return unwrap<Array<{ id: string; fullName: string | null }>>(res);
}

// ---- Đội tài chuyên nghiệp (/driver-team) ----
// Quyền RIÊNG 'driver-team' ở backend. KHÔNG dùng adminListAssignableUsers() cho
// dropdown người phụ trách: GET /admin/users gắn SuperOnlyGuard nên tài khoản chỉ
// có function driver-team sẽ nhận 403.

export async function getTeamSummary(range: { from: string; to: string }): Promise<TeamSummary> {
  const q = new URLSearchParams({ from: range.from, to: range.to });
  return unwrap<TeamSummary>(await fetchWithAuth(`/admin/driver-team/summary?${q}`));
}

/**
 * Cấp 1 theo TỈNH (thay trục tuyến). Shape trả về là {provinces, unknown, range, bucketNote} —
 * cố ý KHÔNG phải {data, meta}: TransformInterceptor của backend thấy cặp data+meta sẽ dựng lại
 * response và VỨT mọi field khác, làm `unknown` biến mất im lặng.
 *
 * `provinces` luôn gồm MỌI tỉnh trong danh mục (kể cả 0 chuyến); `unknown` là hàng "Chưa xác định
 * tỉnh". Chuyến X↔Y nằm ở cả X và Y — đừng cộng các dòng để ra tổng chuyến.
 */
export async function getTeamProvinces(params: {
  from: string;
  to: string;
  sort?: string;
  order?: string;
  /** Lọc theo TÊN (hoặc mã) TỈNH — bớt dòng ở cấp 1. */
  q?: string;
  /**
   * Tìm theo TÊN/SĐT TÀI XẾ. KHÔNG lọc bớt tỉnh — chỉ để backend đếm
   * matchedDriverCount mỗi tỉnh, FE tự bung đúng những tỉnh có người khớp.
   */
  driverQ?: string;
}): Promise<{ provinces: TeamProvinceRow[]; unknown: TeamProvinceRow | null; bucketNote?: string }> {
  const q = new URLSearchParams({ from: params.from, to: params.to });
  if (params.sort) q.set('sort', params.sort);
  if (params.order) q.set('order', params.order);
  if (params.q) q.set('q', params.q);
  if (params.driverQ) q.set('driverQ', params.driverQ);
  return unwrap<{ provinces: TeamProvinceRow[]; unknown: TeamProvinceRow | null; bucketNote?: string }>(
    await fetchWithAuth(`/admin/driver-team/provinces?${q}`),
  );
}

/**
 * Cấp 2 theo TỈNH. `provinceCode` = mã gis 2 chữ số, hoặc 'none' = nhóm chưa xác định tỉnh
 * (giữ NGUYÊN chuỗi 'none' trong path).
 */
export async function getTeamProvinceDrivers(
  provinceCode: string,
  params: {
    from: string;
    to: string;
    stage?: string;
    ownerAdminUserId?: string;
    minTrips?: number;
    q?: string;
    sort?: string;
    order?: string;
    page?: number;
    limit?: number;
  },
): Promise<{
  data: TeamDriverRow[];
  meta: { page: number; limit: number; total: number; totalPages: number };
}> {
  const q = new URLSearchParams({ from: params.from, to: params.to });
  if (params.stage) q.set('stage', params.stage);
  if (params.ownerAdminUserId) q.set('ownerAdminUserId', params.ownerAdminUserId);
  if (params.minTrips) q.set('minTrips', String(params.minTrips));
  if (params.q) q.set('q', params.q);
  if (params.sort) q.set('sort', params.sort);
  if (params.order) q.set('order', params.order);
  if (params.page) q.set('page', String(params.page));
  if (params.limit) q.set('limit', String(params.limit));
  const res = await fetchWithAuth(
    `/admin/driver-team/provinces/${encodeURIComponent(provinceCode)}/drivers?${q}`,
  );
  const body = await res.json();
  return {
    data: body.data ?? [],
    meta: body.meta ?? { page: 1, limit: 10, total: 0, totalPages: 0 },
  };
}

export async function getTeamOwners(): Promise<TeamOwner[]> {
  return unwrap<TeamOwner[]>(await fetchWithAuth('/admin/driver-team/owners'));
}

export async function getTeamDriverDetail(
  driverId: string,
  range: { from: string; to: string },
): Promise<DriverTeamDetail> {
  const q = new URLSearchParams({ from: range.from, to: range.to });
  return unwrap<DriverTeamDetail>(await fetchWithAuth(`/admin/driver-team/${driverId}?${q}`));
}

/**
 * Chỉ gửi field muốn đổi — field vắng mặt KHÔNG bị backend ghi đè null.
 * note: '' = XOÁ ghi chú; ownerAdminUserId: null = gỡ người phụ trách.
 */
export async function patchTeamMember(
  driverId: string,
  body: {
    stage?: DriverTeamStage;
    /** Tỉnh giao cho tài (mã gis). `[]` = bỏ hết; mã ngoài danh mục → backend 400. */
    assignedProvinceCodes?: string[];
    ownerAdminUserId?: string | null;
    nextFollowUpAt?: string | null;
    note?: string;
  },
): Promise<TeamMemberState> {
  return unwrap<TeamMemberState>(
    await fetchWithAuth(`/admin/driver-team/${driverId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  );
}

/**
 * Danh sách thành viên đội (cấp phẳng, đi thẳng từ driver_team_member). Shape trả
 * về là {members} — cố ý KHÔNG phải {data, meta}: TransformInterceptor của backend
 * thấy cặp data+meta sẽ dựng lại response và VỨT mọi field khác (xem getTeamProvinces
 * ở trên, cùng bẫy). unwrap() vẫn đúng ở đây vì body chỉ có {success, data}.
 */
export async function getTeamMembers(params: {
  from: string;
  to: string;
  stage?: string;
  q?: string;
  ownerId?: string;
}): Promise<{ members: TeamMemberRow[] }> {
  const q = new URLSearchParams({ from: params.from, to: params.to });
  if (params.stage) q.set('stage', params.stage);
  if (params.q) q.set('q', params.q);
  if (params.ownerId) q.set('ownerId', params.ownerId);
  return unwrap<{ members: TeamMemberRow[] }>(
    await fetchWithAuth(`/admin/driver-team/members?${q}`),
  );
}

/** Số liệu ưu đãi (forgone commission + cash loss thực) cho khoảng ngày đang xem. */
export async function getTeamSubsidySummary(
  range: { from: string; to: string },
): Promise<{ forgone: number; cashLoss: number }> {
  const q = new URLSearchParams({ from: range.from, to: range.to });
  return unwrap<{ forgone: number; cashLoss: number }>(
    await fetchWithAuth(`/admin/driver-team/subsidy-summary?${q}`),
  );
}

/**
 * Sửa % hoa hồng riêng của một tài. Chỉ super admin gọi được — non-super nhận 403
 * (SuperOnlyGuard ở backend). `rate` BẮT BUỘC gửi thật trong body kể cả khi là `0`
 * hay `null`: `0` là giá trị HỢP LỆ ("miễn hoa hồng"), `null` là "gỡ mức riêng,
 * dùng mức chung" — hai nghĩa khác nhau, TUYỆT ĐỐI không lọc bằng `||`/truthiness.
 */
export async function updateTeamCommissionRate(
  driverId: string,
  rate: number | null,
): Promise<TeamMemberState> {
  return unwrap<TeamMemberState>(
    await fetchWithAuth(`/admin/driver-team/${driverId}/commission-rate`, {
      method: 'PATCH',
      body: JSON.stringify({ commissionRate: rate }),
    }),
  );
}

export async function addTeamEvent(
  driverId: string,
  body: { type: 'CALL' | 'NOTE'; note?: string },
): Promise<DriverTeamEvent> {
  return unwrap<DriverTeamEvent>(
    await fetchWithAuth(`/admin/driver-team/${driverId}/events`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Phạt vi phạm tài xế (/driver-penalties)
//
// Phạt = thu lại đúng khoản commission của chuyến ĐÃ HUỶ, thay vì để hệ thống hoàn
// về ví tài xế. Số tiền do backend tính từ ledger lịch sử — admin KHÔNG nhập tay.
// ─────────────────────────────────────────────────────────────────────────────

export type PenaltyReasonCode =
  | 'OFF_PLATFORM'
  | 'NO_SHOW'
  | 'FORCED_CANCEL'
  | 'FAKE_TRIP'
  | 'OTHER';
export type PenaltyStatus = 'ACTIVE' | 'REVERSED';
export type PenaltySource = 'PENALTY_PAGE' | 'CANCEL_REVIEW' | 'LEAKAGE_REVIEW';
/**
 * Việc đã xử lý xong chưa. `pending` = còn phải phạt (mặc định của hàng đợi),
 * `dismissed` = đã đánh dấu "Không phạt" (rời hàng đợi mà không mất dấu vết).
 */
export type PenaltyQueueState = 'pending' | 'all' | 'penalized' | 'dismissed';
/** Hệ thống thấy dấu hiệu gì. Tách khỏi `state` để lọc được "nghi rò rỉ mà CHƯA phạt". */
export type PenaltyQueueSignal = 'all' | 'leakage' | 'cancelAlert';

/** Mã chặn — câu hiển thị lấy từ `blockedMessage` (backend là nguồn duy nhất). */
export type PenaltyBlockedReason =
  | 'NOT_CANCELLED'
  | 'WAS_COMPLETED'
  | 'ALREADY_PENALIZED'
  | 'NO_COMMISSION'
  | 'NOT_REFUNDED'
  /** Chuyến quá cũ: sổ ví không nhúng mức hoa hồng nên không tự tính được. */
  | 'LEGACY_LEDGER'
  | 'LEDGER_ANOMALY'
  | 'DRIVER_NOT_FOUND'
  /** Chuyến đang ở trạng thái "Không phạt" — phải Khôi phục trước khi phạt. */
  | 'DISMISSED';

export type PenaltyPreview = {
  amount: number;
  /** Số tiền ví ký quỹ sẽ ÂM sau khi phạt (0 = không âm). Không lộ số dư thô. */
  willOweDeposit: number;
  blockedReason: PenaltyBlockedReason | null;
  blockedMessage: string | null;
};

export type PenaltyQueueRow = {
  bookingId: string;
  cancelledAt: string | null;
  cancelReason: string | null;
  cancelledByRole: string | null;
  pickupAddress: string | null;
  dropoffAddress: string | null;
  driverEntityId: string;
  driverName: string | null;
  driverPhone: string | null;
  leakageVerdict: string | null;
  leakageConfidence: 'HIGH' | 'LOW' | null;
  cancelAlertRule: string | null;
  cancelAlertAction: string | null;
  cancelAlertRatePct: number | null;
  cancelAlertShadow: boolean | null;
  /** Câu giải thích kèm số liệu do rule engine sinh ra — dùng làm tooltip. */
  cancelAlertReason: string | null;
  penaltyId: string | null;
  penaltyStatus: PenaltyStatus | null;
  penaltyAmount: number | null;
  /**
   * Bản ghi "Không phạt" CÒN HIỆU LỰC (null = chuyến chưa bị bỏ qua). Backend cũ chưa
   * deploy thì cả 4 field này vắng mặt → undefined, mọi chỗ đọc phải chịu được điều đó.
   */
  dismissalId: string | null;
  dismissNote: string | null;
  dismissedAt: string | null;
  dismissedByName: string | null;
  collectibleAmount: number;
};

/**
 * Hàng trong LỊCH SỬ phạt — có các field JOIN thêm (tên tài xế, tên người phạt).
 * `createPenalty`/`reversePenalty` KHÔNG trả những field này (backend trả entity thô),
 * nên hai hàm đó dùng `DriverPenaltyEntity` bên dưới.
 */
export type DriverPenaltyRow = {
  id: string;
  bookingId: string;
  driverEntityId: string;
  driverName: string | null;
  driverPhone: string | null;
  amount: number;
  fromMain: number;
  fromDeposit: number;
  reasonCode: PenaltyReasonCode;
  note: string | null;
  source: PenaltySource;
  status: PenaltyStatus;
  createdByName: string | null;
  createdAt: string;
  reversedByName: string | null;
  reversedAt: string | null;
  reverseNote: string | null;
};

/** Entity thô backend trả về khi tạo/huỷ phạt — thiếu mọi field JOIN của danh sách. */
export type DriverPenaltyEntity = Omit<
  DriverPenaltyRow,
  'driverName' | 'driverPhone' | 'createdByName' | 'reversedByName'
>;

type PenaltyMeta = { page: number; limit: number; total: number; totalPages: number };

export async function getPenaltyQueue(params: {
  from: string;
  to: string;
  state?: PenaltyQueueState;
  signal?: PenaltyQueueSignal;
  q?: string;
  page?: number;
  limit?: number;
}): Promise<{ data: PenaltyQueueRow[]; meta: PenaltyMeta }> {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  });
  return unwrap(await fetchWithAuth(`/admin/driver-penalties/queue?${qs.toString()}`));
}

export async function previewPenalty(bookingId: string): Promise<PenaltyPreview> {
  return unwrap(
    await fetchWithAuth(
      `/admin/driver-penalties/preview?bookingId=${encodeURIComponent(bookingId)}`,
    ),
  );
}

export async function createPenalty(body: {
  bookingId: string;
  reasonCode: PenaltyReasonCode;
  note?: string;
  source: PenaltySource;
}): Promise<DriverPenaltyEntity> {
  return unwrap(
    await fetchWithAuth('/admin/driver-penalties', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  );
}

export async function listPenalties(params: {
  from: string;
  to: string;
  status?: PenaltyStatus;
  reasonCode?: PenaltyReasonCode;
  q?: string;
  page?: number;
  limit?: number;
}): Promise<{
  data: DriverPenaltyRow[];
  // `totals` nằm TRONG meta: backend buộc phải để đó vì TransformInterceptor vứt mọi
  // key ngoài `data`/`meta` khi dựng lại response phân trang.
  meta: PenaltyMeta & { totals: { count: number; amount: number } };
}> {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  });
  return unwrap(await fetchWithAuth(`/admin/driver-penalties?${qs.toString()}`));
}

/** Bản ghi "Không phạt" backend trả về (không có field JOIN nào). */
export type PenaltyDismissalEntity = {
  id: string;
  bookingId: string;
  note: string | null;
  status: 'ACTIVE' | 'RESTORED';
  dismissedByUserId: string;
  createdAt: string;
  restoredByUserId: string | null;
  restoredAt: string | null;
};

/** Đánh dấu "Không phạt" — chuyến rời hàng đợi việc, KHÔNG có đồng nào chuyển dịch. */
export async function dismissPenaltyBooking(
  bookingId: string,
  note?: string,
): Promise<PenaltyDismissalEntity> {
  return unwrap(
    await fetchWithAuth('/admin/driver-penalties/dismiss', {
      method: 'POST',
      body: JSON.stringify({ bookingId, ...(note && { note }) }),
    }),
  );
}

/** Khôi phục: đưa chuyến đã bỏ qua trở lại hàng đợi "Cần xử lý". */
export async function restorePenaltyDismissal(
  bookingId: string,
): Promise<PenaltyDismissalEntity> {
  return unwrap(
    await fetchWithAuth(
      `/admin/driver-penalties/dismiss/${encodeURIComponent(bookingId)}/restore`,
      { method: 'POST' },
    ),
  );
}

export async function reversePenalty(id: string, note?: string): Promise<DriverPenaltyEntity> {
  return unwrap(
    await fetchWithAuth(`/admin/driver-penalties/${id}/reverse`, {
      method: 'POST',
      body: JSON.stringify({ ...(note && { note }) }),
    }),
  );
}

// ─────────────────────────────────────────────────────────────────────
// CRM GĐ2 — Hồ sơ khách 360 (Nguồn khách · tag/ghi chú · timeline · vết đọc)
//
// Toàn bộ gate bằng function `users` ở BE — CÙNG function với chính trang
// /users/detail, nên không tồn tại ca "vào được trang mà khối bị 403".
//
// Khối đặt ở CUỐI file có chủ đích: GĐ1 sửa `getBookings` ở giữa file, để đây
// thì merge giữa hai đợt không đụng nhau.
// ─────────────────────────────────────────────────────────────────────

export type CrmTag = {
  id: string;
  tag: string;
  createdAt: string;
  byAdminUserId: string;
  byAdminName: string | null;
};

export type CrmNote = {
  id: string;
  note: string;
  createdAt: string;
  byAdminUserId: string;
  byAdminName: string | null;
};

export type CrmCustomerSource = {
  referrer: {
    id: string;
    fullName: string | null;
    /** ĐÃ CHE ở backend (vd `0912****78`). Muốn số đủ phải qua `revealCrmCustomerPhone`. */
    phone: string | null;
    /** BE quyết qua `kol_profile`. FE TUYỆT ĐỐI không tự suy từ mã giới thiệu. */
    kind: 'KOL' | 'AFFILIATE';
  };
  codeUsed: string | null;
  referredAt: string | null;
};

export type CrmTimelineKind =
  | 'CALL'
  | 'TRIP_CREATED'
  | 'TRIP_COMPLETED'
  | 'RATING'
  | 'NOTE'
  | 'NOTIFICATION';

export type CrmTimelineItem = {
  /** id của DÒNG NGUỒN — một booking sinh 2 mốc nên id TRÙNG nhau, khác `kind`. */
  id: string;
  kind: CrmTimelineKind;
  /**
   * ISO-8601 CÓ offset (…Z). BE ép mọi nhánh UNION về `timestamptz` — nếu một ngày nào đó
   * chuỗi này mất offset thì `new Date()` sẽ hiểu theo giờ MÁY ADMIN và timeline lệch tới
   * 7 tiếng mà không lỗi gì.
   */
  occurredAt: string;
  /**
   * Với `kind === 'CALL'` đây là MÃ trạng thái thô, KHÔNG phải nhãn hiển thị — map qua
   * `BOOKING_CALL_STATUS_LABEL` (nguồn nhãn duy nhất). Các kind khác là tiếng Việt sẵn.
   */
  title: string | null;
  detail: string | null;
  meta: Record<string, unknown> | null;
  byAdminUserId: string | null;
  byAdminName: string | null;
};

/** Bề mặt phát sinh việc đọc — BE whitelist, gõ sai là 400. */
export type CrmAccessSurface = 'users-list' | 'users-detail';

export async function getCrmTagCatalog(): Promise<string[]> {
  // KHÔNG đi qua `GET system-config`: key CRM_CUSTOMER_TAGS rơi vào nhóm `settings.misc`
  // mà không starter role nào có → người chỉ có `users` sẽ nhận 403 trắng khối tag.
  const response = await fetchWithAuth('/admin/crm/tag-catalog');
  return unwrap<string[]>(response);
}

export async function getCrmCustomerTags(userId: string): Promise<CrmTag[]> {
  const response = await fetchWithAuth(`/admin/crm/customers/${userId}/tags`);
  return unwrap<CrmTag[]>(response);
}

export async function addCrmCustomerTag(userId: string, tag: string): Promise<CrmTag> {
  const response = await fetchWithAuth(`/admin/crm/customers/${userId}/tags`, {
    method: 'POST',
    body: JSON.stringify({ tag }),
  });
  return unwrap<CrmTag>(response);
}

export async function removeCrmCustomerTag(userId: string, tagId: string): Promise<void> {
  await fetchWithAuth(`/admin/crm/customers/${userId}/tags/${tagId}`, { method: 'DELETE' });
}

export async function getCrmCustomerNotes(
  userId: string,
  page = 1,
  limit = 20,
): Promise<{ data: CrmNote[]; meta: { page: number; limit: number; total: number } }> {
  const query = new URLSearchParams({ page: String(page), limit: String(limit) });
  const response = await fetchWithAuth(`/admin/crm/customers/${userId}/notes?${query.toString()}`);
  return unwrap<{ data: CrmNote[]; meta: { page: number; limit: number; total: number } }>(response);
}

export async function addCrmCustomerNote(userId: string, note: string): Promise<CrmNote> {
  const response = await fetchWithAuth(`/admin/crm/customers/${userId}/notes`, {
    method: 'POST',
    body: JSON.stringify({ note }),
  });
  return unwrap<CrmNote>(response);
}

export async function removeCrmCustomerNote(userId: string, noteId: string): Promise<void> {
  await fetchWithAuth(`/admin/crm/customers/${userId}/notes/${noteId}`, { method: 'DELETE' });
}

/** Ai giới thiệu khách NÀY (chiều inbound). `null` = không qua giới thiệu. */
export async function getCrmCustomerSource(userId: string): Promise<CrmCustomerSource | null> {
  const response = await fetchWithAuth(`/admin/crm/customers/${userId}/source`);
  return unwrap<CrmCustomerSource | null>(response);
}

export async function getCrmCustomerTimeline(
  userId: string,
  p: { days?: number; limit?: number; cursor?: string; sources?: string } = {},
): Promise<{ data: CrmTimelineItem[]; nextCursor: string | null }> {
  // Chỉ gửi khoá khi CÓ giá trị: gửi chuỗi rỗng làm BE rơi vào nhánh parse khác thay vì
  // dùng mặc định (90 ngày / 30 dòng).
  const query = new URLSearchParams({
    ...(p.days !== undefined && { days: String(p.days) }),
    ...(p.limit !== undefined && { limit: String(p.limit) }),
    // Cursor đi NGUYÊN VĂN chuỗi BE trả. Mọi phép "làm sạch" ở FE đều thành 400.
    ...(p.cursor && { cursor: p.cursor }),
    ...(p.sources && { sources: p.sources }),
  });
  const qs = query.toString();
  const response = await fetchWithAuth(
    `/admin/crm/customers/${userId}/timeline${qs ? `?${qs}` : ''}`,
  );
  return unwrap<{ data: CrmTimelineItem[]; nextCursor: string | null }>(response);
}

/**
 * Ghi vết ĐỌC hồ sơ khách. POST vì có tác dụng phụ — GET dễ bị prefetch/retry làm nhiễu
 * log, mà log nhiễu thì mất giá trị truy vết. BE tự gộp các lần gọi trong 10 phút.
 */
export async function logCrmProfileView(
  userId: string,
  surface: CrmAccessSurface,
): Promise<void> {
  await fetchWithAuth(`/admin/crm/customers/${userId}/view`, {
    method: 'POST',
    body: JSON.stringify({ surface }),
  });
}

/** Mở SĐT đầy đủ + ghi vết `REVEAL_PHONE`. Chốt TRUY VẾT ĐƯỢC, không phải chặn được. */
export async function revealCrmCustomerPhone(
  userId: string,
  surface: CrmAccessSurface,
): Promise<{ phone: string | null }> {
  const response = await fetchWithAuth(`/admin/crm/customers/${userId}/reveal-phone`, {
    method: 'POST',
    body: JSON.stringify({ surface }),
  });
  return unwrap<{ phone: string | null }>(response);
}

// ─────────────────────────────────────────────────────────────────────
// CRM GĐ3 — Ticket khiếu nại khách + đền bù
//
// Hai nhóm quyền TÁCH BẠCH ở backend: đọc/xử lý ticket = `crm-tickets`;
// DUYỆT đền bù = `crm-compensate` (controller riêng). FE phản ánh ranh giới
// đó bằng `can('crm-compensate')`, nhưng BE mới là chốt cuối.
// ─────────────────────────────────────────────────────────────────────

export type CrmTicketStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED' | 'REJECTED';
export type CrmTicketSeverity = 'LOW' | 'NORMAL' | 'HIGH';

export type CrmTicketCategoryDef = {
  code: string;
  label: string;
  respondHours: number;
  resolveHours: number;
};

export type CrmTicket = {
  id: string;
  code: string;
  customerUserId: string;
  bookingId: string | null;
  driverId: string | null;
  category: string;
  severity: CrmTicketSeverity;
  status: CrmTicketStatus;
  title: string;
  description: string | null;
  assigneeAdminId: string | null;
  source: string;
  reportedAt: string | null;
  /** ISO có offset. Đếm ngược là HIỆU hai mốc nên không dính múi giờ; MỐC hiển thị thì có. */
  slaRespondDueAt: string;
  slaResolveDueAt: string;
  firstRespondedAt: string | null;
  resolvedAt: string | null;
  resolution: string | null;
  /** `numeric` của Postgres về JSON là CHUỖI — luôn Number() trước khi tính. */
  compensationAmount: string;
  createdByAdminId: string;
  createdAt: string;
  updatedAt: string;
};

export type CrmTicketEventType =
  | 'CREATED'
  | 'STATUS_CHANGE'
  | 'ASSIGN'
  | 'NOTE'
  | 'COMPENSATION_PROPOSED'
  | 'COMPENSATION_APPROVED'
  | 'COMPENSATION_REJECTED';

export type CrmTicketEvent = {
  id: string;
  ticketId: string;
  type: CrmTicketEventType;
  fromStatus: CrmTicketStatus | null;
  toStatus: CrmTicketStatus | null;
  note: string | null;
  amount: string | null;
  byAdminUserId: string;
  createdAt: string;
};

export async function getCrmTicketCategories(): Promise<CrmTicketCategoryDef[]> {
  const response = await fetchWithAuth('/admin/crm/tickets/categories');
  return unwrap<CrmTicketCategoryDef[]>(response);
}

export async function getCrmTickets(p: {
  page?: number;
  limit?: number;
  status?: string;
  category?: string;
  assigneeAdminId?: string;
  customerUserId?: string;
  overdue?: boolean;
} = {}): Promise<{
  data: CrmTicket[];
  meta: { page: number; limit: number; total: number; totalPages: number };
}> {
  const query = new URLSearchParams({
    ...(p.page !== undefined && { page: String(p.page) }),
    ...(p.limit !== undefined && { limit: String(p.limit) }),
    ...(p.status && { status: p.status }),
    ...(p.category && { category: p.category }),
    ...(p.assigneeAdminId && { assigneeAdminId: p.assigneeAdminId }),
    ...(p.customerUserId && { customerUserId: p.customerUserId }),
    // Chỉ gửi khi BẬT: gửi 'false' vẫn là một giá trị và BE phải đoán ý.
    ...(p.overdue && { overdue: 'true' }),
  });
  const qs = query.toString();
  const response = await fetchWithAuth(`/admin/crm/tickets${qs ? `?${qs}` : ''}`);
  return unwrap<{
    data: CrmTicket[];
    meta: { page: number; limit: number; total: number; totalPages: number };
  }>(response);
}

export async function getCrmTicket(
  id: string,
): Promise<{ ticket: CrmTicket; events: CrmTicketEvent[] }> {
  const response = await fetchWithAuth(`/admin/crm/tickets/${id}`);
  return unwrap<{ ticket: CrmTicket; events: CrmTicketEvent[] }>(response);
}

export async function createCrmTicket(body: {
  customerUserId: string;
  category: string;
  title: string;
  description?: string;
  bookingId?: string;
  driverId?: string;
  severity?: CrmTicketSeverity;
  source?: string;
  reportedAt?: string;
}): Promise<CrmTicket> {
  const response = await fetchWithAuth('/admin/crm/tickets', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return unwrap<CrmTicket>(response);
}

export async function changeCrmTicketStatus(
  id: string,
  status: CrmTicketStatus,
  note?: string,
): Promise<{ ticket: CrmTicket; events: CrmTicketEvent[] }> {
  const response = await fetchWithAuth(`/admin/crm/tickets/${id}/status`, {
    method: 'POST',
    body: JSON.stringify({ status, ...(note && { note }) }),
  });
  return unwrap<{ ticket: CrmTicket; events: CrmTicketEvent[] }>(response);
}

export async function addCrmTicketNote(
  id: string,
  note: string,
): Promise<{ ticket: CrmTicket; events: CrmTicketEvent[] }> {
  const response = await fetchWithAuth(`/admin/crm/tickets/${id}/note`, {
    method: 'POST',
    body: JSON.stringify({ note }),
  });
  return unwrap<{ ticket: CrmTicket; events: CrmTicketEvent[] }>(response);
}

/** Trần đền bù hiện hành — để HIỆN cho người duyệt biết trước. BE mới là chốt chặn. */
export async function getCrmCompensationLimits(): Promise<{
  maxPerCase: number;
  maxPerDay: number;
}> {
  const response = await fetchWithAuth('/admin/crm/tickets/compensation/limits');
  return unwrap<{ maxPerCase: number; maxPerDay: number }>(response);
}

/** CSKH ĐỀ XUẤT mức — KHÔNG đụng ví. Gate any-of nên người có `crm-tickets` gọi được. */
export async function proposeCrmCompensation(
  id: string,
  amount: number,
  note?: string,
): Promise<{ ok: true; proposed: number }> {
  const response = await fetchWithAuth(`/admin/crm/tickets/${id}/compensation/propose`, {
    method: 'POST',
    body: JSON.stringify({ amount, ...(note && { note }) }),
  });
  return unwrap<{ ok: true; proposed: number }>(response);
}

/** DUYỆT + cấp tiền thật. Chỉ người có `crm-compensate` gọi được (BE chặn). */
export async function approveCrmCompensation(
  id: string,
  amount: number,
  note?: string,
): Promise<{ ok: true; amount: number; customerBalance: number }> {
  const response = await fetchWithAuth(`/admin/crm/tickets/${id}/compensation/approve`, {
    method: 'POST',
    body: JSON.stringify({ amount, ...(note && { note }) }),
  });
  return unwrap<{ ok: true; amount: number; customerBalance: number }>(response);
}

// ─────────────────────────────────────────────────────────────────────
// CRM GĐ4 — Chỉ số khách (RFM) + Phân khúc
//
// Gate `crm-segments` — quyền RIÊNG cho marketing: dựng TỆP từ dữ liệu tổng
// hợp, không cần xem hồ sơ/SĐT từng khách.
// ─────────────────────────────────────────────────────────────────────

export type CrmSegmentCode =
  | 'MOI_CHUA_QUAY_LAI'
  | 'DANG_HOAT_DONG'
  | 'VIP'
  | 'NGUY_CO_ROI_BO'
  | 'DA_ROI_BO'
  | 'MOT_LAN_ROI_THOI'
  | 'CHUA_DI_CHUYEN';

export type CrmChurnRisk = 'LOW' | 'MEDIUM' | 'HIGH';

export type CrmCustomerMetrics = {
  userId: string;
  firstTripAt: string | null;
  lastTripAt: string | null;
  tripsCompleted: number;
  tripsCancelled: number;
  /** `numeric` về JSON là CHUỖI. */
  gmv: string;
  avgStarsGiven: string | null;
  rScore: number;
  fScore: number;
  mScore: number;
  segment: CrmSegmentCode;
  churnRisk: CrmChurnRisk;
  /** Cron chạy lúc nào ra dòng này — hiện ra để không ai tưởng số là realtime. */
  computedAt: string;
};

export type CrmSegmentCondition = {
  field: string;
  op: 'eq' | 'ne' | 'gt' | 'gte' | 'lt' | 'lte';
  value: string | number;
};
export type CrmSegmentRule = { all?: CrmSegmentCondition[]; any?: CrmSegmentCondition[] };

export type CrmSegmentDef = {
  id: string;
  name: string;
  description: string | null;
  ruleJson: CrmSegmentRule;
  isBuiltin: boolean;
  createdAt: string;
};

export async function getCrmSegments(): Promise<CrmSegmentDef[]> {
  const response = await fetchWithAuth('/admin/crm/segments');
  return unwrap<CrmSegmentDef[]>(response);
}

/**
 * Số khách của MỘT tệp ĐÃ LƯU.
 *
 * Dùng ở trang chiến dịch thay cho `previewCrmSegment`: endpoint này mở cho cả
 * `crm-campaigns`, còn `preview` (chạy rule tuỳ ý) chỉ dành cho `crm-segments`. Người chỉ
 * được bấm gửi vẫn phải biết tin sẽ đi tới bao nhiêu người.
 */
export async function getCrmSegmentSize(id: string): Promise<{ total: number }> {
  const response = await fetchWithAuth(`/admin/crm/segments/${id}/size`);
  return unwrap<{ total: number }>(response);
}

/** Xem trước TRƯỚC khi lưu — cổng chặn "gửi nhầm tệp" của GĐ5. */
export async function previewCrmSegment(ruleJson: CrmSegmentRule): Promise<{
  total: number;
  sample: Array<{ userId: string; fullName: string | null; segment: string; lastTripAt: string | null }>;
}> {
  const response = await fetchWithAuth('/admin/crm/segments/preview', {
    method: 'POST',
    body: JSON.stringify({ ruleJson }),
  });
  return unwrap<{
    total: number;
    sample: Array<{ userId: string; fullName: string | null; segment: string; lastTripAt: string | null }>;
  }>(response);
}

export async function createCrmSegment(body: {
  name: string;
  description?: string;
  ruleJson: CrmSegmentRule;
}): Promise<CrmSegmentDef> {
  const response = await fetchWithAuth('/admin/crm/segments', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return unwrap<CrmSegmentDef>(response);
}

export async function deleteCrmSegment(id: string): Promise<void> {
  await fetchWithAuth(`/admin/crm/segments/${id}`, { method: 'DELETE' });
}

/** Chạy lại cron tính chỉ số NGAY — cần cho ngày đầu bật, khi bảng metrics còn rỗng. */
export async function recomputeCrmMetrics(): Promise<{ processed: number }> {
  const response = await fetchWithAuth('/admin/crm/segments/recompute', { method: 'POST' });
  return unwrap<{ processed: number }>(response);
}

/** Chỉ số của MỘT khách (hồ sơ 360). `null` = cron chưa chạy tới khách này. */
export async function getCrmCustomerMetrics(userId: string): Promise<CrmCustomerMetrics | null> {
  const response = await fetchWithAuth(`/admin/crm/customers/${userId}/metrics`);
  return unwrap<CrmCustomerMetrics | null>(response);
}

// ─────────────────────────────────────────────────────────────────────
// CRM GĐ5 — Chiến dịch chăm sóc (GỬI RA NGOÀI cho khách thật)
//
// Quyền `crm-campaigns`, TÁCH khỏi `crm-segments`: dựng tệp sai thì sửa được,
// bấm gửi sai thì tin đã ra ngoài.
// ─────────────────────────────────────────────────────────────────────

export type CrmCampaignChannel = 'ZNS' | 'PUSH';
export type CrmCampaignStatus = 'DRAFT' | 'SENDING' | 'SENT' | 'CANCELLED';

export type CrmCampaign = {
  id: string;
  name: string;
  segmentId: string;
  channel: CrmCampaignChannel;
  znsTemplateId: string | null;
  pushTitle: string | null;
  pushBody: string | null;
  status: CrmCampaignStatus;
  attributionDays: number;
  scheduledAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
};

export type CrmCampaignStats = {
  campaign: CrmCampaign;
  /** Gộp theo (deliveryStatus, skipReason) — lý do bỏ qua hiện ra, không im lặng. */
  breakdown: Array<{ deliveryStatus: string; skipReason: string | null; n: number }>;
  attributedCustomers: number;
  attributedRevenue: number;
};

export async function getCrmCampaigns(): Promise<CrmCampaign[]> {
  const response = await fetchWithAuth('/admin/crm/campaigns');
  return unwrap<CrmCampaign[]>(response);
}

export async function createCrmCampaign(body: {
  name: string;
  segmentId: string;
  channel: CrmCampaignChannel;
  znsTemplateId?: string;
  pushTitle?: string;
  pushBody?: string;
  attributionDays?: number;
}): Promise<CrmCampaign> {
  const response = await fetchWithAuth('/admin/crm/campaigns', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return unwrap<CrmCampaign>(response);
}

/** BẤM GỬI — không hoàn tác được. BE tự áp hai chốt chặn §6.6 cho từng người nhận. */
/**
 * BẤM GỬI — backend chỉ NHẬN VIỆC rồi trả ngay; worker gửi sau.
 *
 * 🚨 KHÔNG còn trả `sent/failed/skipped` (đổi 2026-08-18): một tệp vài nghìn người gửi
 * hàng phút, quá hạn cắt kết nối của ALB. Kết quả phải đọc từ `getCrmCampaignStats`.
 */
export async function sendCrmCampaign(id: string): Promise<{ queued: true; total: number }> {
  const response = await fetchWithAuth(`/admin/crm/campaigns/${id}/send`, { method: 'POST' });
  return unwrap<{ queued: true; total: number }>(response);
}

export async function getCrmCampaignStats(id: string): Promise<CrmCampaignStats> {
  const response = await fetchWithAuth(`/admin/crm/campaigns/${id}/stats`);
  return unwrap<CrmCampaignStats>(response);
}

/** Danh sách chặn — khách yêu cầu ngừng nhận tin chăm sóc (§6.6). */
/** Trạng thái chặn của một khách — nuôi công tắc trên hồ sơ 360. */
export async function getCrmOptoutStatus(userId: string): Promise<{
  optedOut: boolean;
  reason: string | null;
  since: string | null;
}> {
  const response = await fetchWithAuth(`/admin/crm/campaigns/optout/${userId}`);
  return unwrap<{ optedOut: boolean; reason: string | null; since: string | null }>(response);
}

export async function setCrmOptout(userId: string, reason?: string): Promise<{ ok: true }> {
  const response = await fetchWithAuth(`/admin/crm/campaigns/optout/${userId}`, {
    method: 'POST',
    body: JSON.stringify({ ...(reason && { reason }) }),
  });
  return unwrap<{ ok: true }>(response);
}

export async function removeCrmOptout(userId: string): Promise<{ ok: true }> {
  const response = await fetchWithAuth(`/admin/crm/campaigns/optout/${userId}`, {
    method: 'DELETE',
  });
  return unwrap<{ ok: true }>(response);
}

// ─────────────────────────────────────────────────────────────────────
// CRM GĐ6 — Khách doanh nghiệp (pipeline B2B) · GĐ7 — Insights
//
// GĐ6 gate `crm-accounts` (điều khoản giá là dữ liệu nhạy cảm, §7).
// GĐ7 gate `crm-insights` — function RIÊNG. KHÔNG dùng chung `crm-segments`: repo có bất
// biến "function key của mục menu = href bỏ dấu /" (§2.1) và test đồng bộ FE khoá nó.
// (Sửa 2026-08-18: dòng này từng ghi `crm-segments`, sót lại từ trước khi tách function.
//  Ai đọc phải câu cũ sẽ đi cấp nhầm quyền — hoặc tệ hơn, nới `crm-segments` cho cả nhóm.)
// ─────────────────────────────────────────────────────────────────────

export type CrmAccountStage = 'LEAD' | 'NEGOTIATING' | 'SIGNED' | 'ACTIVE' | 'CHURNED';

export type CrmAccount = {
  id: string;
  name: string;
  taxCode: string | null;
  stage: CrmAccountStage;
  ownerAdminId: string | null;
  contactName: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  /** `numeric` về JSON là CHUỖI. */
  discountPercent: string | null;
  paymentTermDays: number | null;
  contractNote: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CrmAccountMemberRow = {
  id: string;
  userId: string;
  note: string | null;
  fullName: string | null;
  /** ĐÃ CHE ở backend. Muốn số đầy đủ thì đi qua `reveal-phone` và để lại dấu vết (GĐ2). */
  phone: string | null;
  /** Có giá trị = đã gỡ khỏi công ty. Dòng vẫn hiện để báo cáo kỳ cũ giải thích được. */
  removedAt: string | null;
};

export type CrmAccountEventRow = {
  id: string;
  type: string;
  fromStage: string | null;
  toStage: string | null;
  note: string | null;
  createdAt: string;
};

/**
 * Danh sách công ty. `total` là TỔNG thật, `rows` bị chặn ở 200 — FE phải nói ra khi bị
 * cắt, nếu không màn hình trông y hệt như thể 200 dòng đó là tất cả.
 */
export async function getCrmAccounts(
  stage?: string,
): Promise<{ rows: CrmAccount[]; total: number }> {
  const qs = stage ? `?stage=${encodeURIComponent(stage)}` : '';
  const response = await fetchWithAuth(`/admin/crm/accounts${qs}`);
  return unwrap<{ rows: CrmAccount[]; total: number }>(response);
}

export async function createCrmAccount(body: {
  name: string;
  taxCode?: string;
  contactName?: string;
  contactPhone?: string;
  contactEmail?: string;
}): Promise<CrmAccount> {
  const response = await fetchWithAuth('/admin/crm/accounts', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return unwrap<CrmAccount>(response);
}

export async function getCrmAccount(id: string): Promise<{
  account: CrmAccount;
  members: CrmAccountMemberRow[];
  events: CrmAccountEventRow[];
}> {
  const response = await fetchWithAuth(`/admin/crm/accounts/${id}`);
  return unwrap<{
    account: CrmAccount;
    members: CrmAccountMemberRow[];
    events: CrmAccountEventRow[];
  }>(response);
}

export async function changeCrmAccountStage(
  id: string,
  stage: CrmAccountStage,
  note?: string,
): Promise<unknown> {
  const response = await fetchWithAuth(`/admin/crm/accounts/${id}/stage`, {
    method: 'POST',
    body: JSON.stringify({ stage, ...(note && { note }) }),
  });
  return unwrap<unknown>(response);
}

export async function updateCrmAccountTerms(
  id: string,
  body: { discountPercent?: number; paymentTermDays?: number; contractNote?: string },
): Promise<unknown> {
  const response = await fetchWithAuth(`/admin/crm/accounts/${id}/terms`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
  return unwrap<unknown>(response);
}

export async function addCrmAccountMember(
  id: string,
  userId: string,
  note?: string,
): Promise<unknown> {
  const response = await fetchWithAuth(`/admin/crm/accounts/${id}/members`, {
    method: 'POST',
    body: JSON.stringify({ userId, ...(note && { note }) }),
  });
  return unwrap<unknown>(response);
}

export async function removeCrmAccountMember(id: string, memberId: string): Promise<unknown> {
  const response = await fetchWithAuth(`/admin/crm/accounts/${id}/members/${memberId}`, {
    method: 'DELETE',
  });
  return unwrap<unknown>(response);
}

/** Chuyến + doanh thu theo kỳ. `from`/`to` là VN-local YYYY-MM-DD. */
export async function getCrmAccountUsage(
  id: string,
  from: string,
  to: string,
): Promise<{ trips: number; revenue: number; from: string; to: string }> {
  const response = await fetchWithAuth(
    `/admin/crm/accounts/${id}/usage?from=${from}&to=${to}`,
  );
  return unwrap<{ trips: number; revenue: number; from: string; to: string }>(response);
}

// ── GĐ7 — Insights ───────────────────────────────────────────────────

export type CrmRetentionRow = {
  cohortMonth: string;
  customers: number;
  returned: number;
  returned3Plus: number;
};

export async function getCrmRetention(from: string, to: string): Promise<CrmRetentionRow[]> {
  const response = await fetchWithAuth(`/admin/crm/insights/retention?from=${from}&to=${to}`);
  return unwrap<CrmRetentionRow[]>(response);
}

export async function getCrmCallReasons(
  from: string,
  to: string,
): Promise<Array<{ reason: string; outcome: string; n: number }>> {
  const response = await fetchWithAuth(`/admin/crm/insights/call-reasons?from=${from}&to=${to}`);
  return unwrap<Array<{ reason: string; outcome: string; n: number }>>(response);
}

export async function getCrmCsat(
  from: string,
  to: string,
): Promise<{ rows: Array<{ stars: number; n: number }>; total: number; average: number | null }> {
  const response = await fetchWithAuth(`/admin/crm/insights/csat?from=${from}&to=${to}`);
  return unwrap<{ rows: Array<{ stars: number; n: number }>; total: number; average: number | null }>(
    response,
  );
}

export async function getCrmTripFrequency(): Promise<Array<{ bucket: string; customers: number }>> {
  const response = await fetchWithAuth('/admin/crm/insights/trip-frequency');
  return unwrap<Array<{ bucket: string; customers: number }>>(response);
}

// ─── Gợi ý gom chuyến (chỉ QUAN SÁT) ─────────────────────────────────────────
// Backend chạy bộ ghép theo yêu cầu và trả về nhóm ghép được + LÝ DO LOẠI.
// Không tạo chuyến, không gán tài xế — màn này chỉ để nhìn thuật toán nghĩ gì.

export type PoolRejectReason =
  | 'CUNG_KHACH'
  | 'DAT_LAI'
  | 'LECH_GIO'
  | 'QUA_GHE'
  // Khác cặp (tỉnh đón, tỉnh trả) CÓ THỨ TỰ với chuyến chủ, hoặc một bên chưa có mã tỉnh.
  | 'KHAC_CAP_TINH'
  | 'DON_LECH_HANH_LANG'
  | 'TRA_LECH_HANH_LANG'
  | 'NGUOC_CHIEU';

export interface PoolStop {
  bookingId: string;
  kind: 'DON' | 'TRA';
  lat: number;
  lng: number;
  crossMeters: number;
}

export interface PoolPassenger {
  bookingId: string;
  isAnchor: boolean;
  customerName: string | null;
  /**
   * Cặp tỉnh ĐÓN → TRẢ của chuyến ("Hà Nội → Hải Phòng"), BE dựng từ mã tỉnh gis — KHÔNG phải tên
   * một tuyến (giữ tên khoá `routeName` cho tương thích). null khi thiếu mã/tên tỉnh ở một đầu.
   * Cả nhóm cùng một cặp (cổng KHAC_CAP_TINH).
   */
  routeName: string | null;
  customerPhone: string | null;
  pickupAddress: string | null;
  dropoffAddress: string | null;
  seats: number;
  /** Mốc đón KHÁCH ĐẶT, ISO UTC — màn hình tự đổi sang giờ VN. */
  pickupAt: string;
  /** Giờ DỰ TRÙ xe tới đón theo lộ trình gom (ISO UTC). */
  etaPickupAt: string | null;
  /** Đón trễ hơn giờ khách đặt bao nhiêu phút (âm = xe tới sớm, phải chờ). */
  pickupDelayMin: number | null;
  /** Tiền KHÁCH NÀY trả — giá chốt lúc đặt; gom chuyến không đổi giá. */
  price: number | null;
  pickupCrossMeters: number;
  dropoffCrossMeters: number;
}

export interface PoolGroupView {
  anchorBookingId: string;
  bookingIds: string[];
  passengers: PoolPassenger[];
  /** Tổng tiền nhóm = cộng giá từng khách CÓ giá. */
  totalPrice: number;
  /** Bao nhiêu chuyến chưa có giá — >0 nghĩa là tổng chưa đủ vế. */
  missingPriceCount: number;
  totalSeats: number;
  stops: PoolStop[] | null;
  pooledDistanceKm: number | null;
  pooledDurationMin: number | null;
  separateDistanceKm: number | null;
  savedKm: number | null;
  rejected: Record<PoolRejectReason, number>;
}

export interface PoolSuggestions {
  dateVn: string;
  scanned: number;
  groups: PoolGroupView[];
  totalSavedKm: number;
  rules: {
    corridorMeters: number;
    windowMs: number;
    maxSeats: number;
  };
}

export async function getPoolingSuggestions(params: {
  /** Ngày VN, YYYY-MM-DD. */
  date: string;
  corridorKm?: number;
  windowHours?: number;
}): Promise<PoolSuggestions> {
  const query = new URLSearchParams({ date: params.date });
  if (params.corridorKm) query.set('corridorKm', String(params.corridorKm));
  if (params.windowHours) query.set('windowHours', String(params.windowHours));

  const response = await fetchWithAuth(`/admin/pooling/suggestions?${query}`);
  const result = await response.json();
  return result.data ?? result;
}

/** Tóm tắt lượt quét gom chuyến gần nhất của một ngày. */
export type PoolLastScan = {
  runId: string;
  /** Mốc quét, ISO UTC. */
  runAt: string;
  /** `AUTO_JOB` = hệ thống tự quét · `ADMIN_SCAN` = có người bấm Quét. */
  source: string;
  routeId: number | null;
  scanned: number;
  groups: number;
  /** Số chuyến không ghép được với ai. */
  lone: number;
  savedKm: number | null;
  /** Các nhóm của lượt quét đó, dựng lại từ nhật ký — không tính lại. */
  groupsDetail: PoolGroupView[];
};

/**
 * Đọc lượt quét gần nhất — KHÔNG tính lại, nên gọi được ngay lúc mở trang.
 * `null` nghĩa là ngày đó chưa từng được quét lần nào.
 */
export async function getPoolingLastScan(date: string): Promise<PoolLastScan | null> {
  const response = await fetchWithAuth(`/admin/pooling/last-scan?date=${date}`);
  const result = await response.json();
  // KHÔNG dùng thành ngữ `result.data ?? result` như các hàm khác trong file này.
  // Chúng an toàn vì endpoint của chúng không bao giờ trả `data: null` hợp lệ.
  // Đây là endpoint ĐẦU TIÊN coi `null` là câu trả lời có nghĩa ("ngày này chưa
  // quét lần nào"), nên `?? result` sẽ rơi về chính cái VỎ `{success,data:null}`
  // — một object truthy — và màn hình in ra "undefined chuyến".
  return (result && typeof result === 'object' && 'data' in result ? result.data : result) ?? null;
}

// --- Báo cáo động (/admin/reports) ---

export async function getReportMeta(): Promise<ReportMeta> {
  const response = await fetchWithAuth('/admin/reports/meta');
  const result = await response.json();
  return result.data;
}

export async function getReportQuery(spec: ReportSpec): Promise<ReportResult> {
  const response = await fetchWithAuth(`/admin/reports/query?${buildReportParams(spec).toString()}`);
  const result = await response.json();
  return result.data;
}

export async function getReportSeries(spec: ReportSpec): Promise<ReportSeries> {
  const response = await fetchWithAuth(`/admin/reports/series?${buildReportParams(spec).toString()}`);
  const result = await response.json();
  return result.data;
}

export async function getReportRows(
  spec: ReportSpec,
  page: number,
  pageSize: number,
): Promise<ReportRowsResult> {
  const qs = buildReportParams(spec);
  qs.set('page', String(page));
  qs.set('pageSize', String(pageSize));
  const response = await fetchWithAuth(`/admin/reports/rows?${qs.toString()}`);
  const result = await response.json();
  return result.data;
}

// ─────────────────────────────────────────────────────────────────────
// Vcoin & hạng — hồ sơ chi tiết khách (spec 2026-09-21 §3.5).
// Đọc: quyền `users` (chung với hồ sơ khách). Cộng/trừ tay: quyền RIÊNG
// `loyalty-adjust` — Vcoin đổi được voucher = tiền thật.
// ─────────────────────────────────────────────────────────────────────

export type AdminLoyaltyTier = 'MEMBER' | 'SILVER' | 'GOLD' | 'DIAMOND' | string;
export type LoyaltyHistoryType = 'EARN' | 'REDEEM' | 'ADJUST' | 'EXPIRE' | string;
export type LoyaltyPointKind = 'REWARD' | 'TIER' | string;
export type VoucherInstanceState = 'GIFT' | 'FREE' | 'HELD' | 'USED' | 'BURNED' | 'EXPIRED' | string;

export type AdminLoyaltyHistoryItem = {
  id: string;
  /** Âm = trừ. */
  points: number;
  type: LoyaltyHistoryType;
  pointKind: LoyaltyPointKind;
  reason: string;
  transactionId: string;
  expiresAt: string | null;
  remaining: number | null;
  createdAt: string;
  createdById: string | null;
  createdByName: string | null;
};

export type AdminLoyaltyVoucherUsage = { bookingId: string; createdAt: string };

export type AdminLoyaltyVoucher = {
  id: string;
  promotionId: string;
  code: string;
  pointCost: number;
  endDate: string;
  redeemedAt: string;
  bookingId: string | null;
  bookingStatus: string | null;
  consumedAt: string | null;
  usages: AdminLoyaltyVoucherUsage[];
  state: VoucherInstanceState;
};

export type AdminLoyalty = {
  tier: AdminLoyaltyTier;
  tierPoints: number;
  rewardPoints: number;
  expiringSoon: { points: number; nextExpiresAt: string | null };
  history: { items: AdminLoyaltyHistoryItem[]; total: number; page: number; limit: number };
  vouchers: AdminLoyaltyVoucher[];
};

export async function getAdminLoyalty(userId: string, page = 1): Promise<AdminLoyalty> {
  const response = await fetchWithAuth(`/users/admin/${userId}/loyalty?page=${page}`);
  return unwrap<AdminLoyalty>(response);
}

export async function adminAdjustVcoin(
  userId: string,
  body: { operation: 'credit' | 'debit'; amount: number; reason: string; idempotencyKey: string },
): Promise<{ rewardPoints: number; duplicate: boolean }> {
  const response = await fetchWithAuth(`/users/admin/${userId}/vcoin/adjust`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return unwrap<{ rewardPoints: number; duplicate: boolean }>(response);
}

// ───────── PRICING MACRO RULES APIS (2 CẤP TỈNH -> XÃ) ─────────

export async function getPricingMacroRules(): Promise<PricingMacroRule[]> {
  const response = await fetchWithAuth('/pricing/macro-rules');
  return unwrap<PricingMacroRule[]>(response);
}

export type MacroSortField =
  | 'priority'
  | 'adjustmentValue'
  | 'origin'
  | 'dest'
  | 'id'
  | 'createdAt'
  | 'updatedAt'
  | 'isActive'
  | 'serviceType';

export type MacroSortOrder = 'ASC' | 'DESC';

export async function getPricingMacroRulesPage(params: {
  page: number;
  limit: number;
  search?: string;
  originSearch?: string;
  destSearch?: string;
  noteSearch?: string;
  sortBy?: MacroSortField;
  sortOrder?: MacroSortOrder;
}): Promise<PricingMacroRulePage> {
  const qs = new URLSearchParams({ page: String(params.page), limit: String(params.limit) });
  if (params.search?.trim()) qs.set('search', params.search.trim());
  if (params.originSearch?.trim()) qs.set('originSearch', params.originSearch.trim());
  if (params.destSearch?.trim()) qs.set('destSearch', params.destSearch.trim());
  if (params.noteSearch?.trim()) qs.set('noteSearch', params.noteSearch.trim());
  if (params.sortBy?.trim()) qs.set('sortBy', params.sortBy.trim());
  if (params.sortOrder?.trim()) qs.set('sortOrder', params.sortOrder.trim());
  const response = await fetchWithAuth(`/pricing/macro-rules?${qs.toString()}`);
  const data = await unwrap<PricingMacroRulePage | PricingMacroRulePage['items']>(response);
  // Backend cũ (chưa có phân trang) trả mảng đầy đủ ⇒ tự cắt trang phía client để không hiện danh sách rỗng.
  if (Array.isArray(data)) {
    const start = (params.page - 1) * params.limit;
    return { items: data.slice(start, start + params.limit), total: data.length, page: params.page, limit: params.limit };
  }
  return data;
}

// ───────── Tìm quy tắc macro theo MÃ + «quy tắc đang áp» (thay ô «Hỏi AI») — cần backend có 2 route mới ─────────

/**
 * Tham số `GET /pricing/macro-rules/search` — mọi trường tuỳ chọn. Mỗi đầu (đón / đến) lọc theo MỘT cách: MÃ
 * (`…ProvinceCode` + `…WardCode`, nhận `ZONE:<mã>` cho điểm đặc biệt) HOẶC CHỮ (`originSearch` / `destSearch`, máy chủ
 * hiểu cả tên huyện/tỉnh CŨ) — gửi cả hai cho cùng một đầu thì máy chủ trả 400. `serviceType` / `vehicleType` nghĩa là
 * «áp dụng cho» (gồm cả luật ALL). `cover`: gồm cả luật rộng hơn (cấp tỉnh, mọi nơi) phủ điểm đã chọn theo mã.
 * `q`: ghi chú, hoặc `#123` / `123` = mã quy tắc.
 */
export type MacroSearchParams = {
  originProvinceCode?: string;
  originWardCode?: string;
  destProvinceCode?: string;
  destWardCode?: string;
  originSearch?: string;
  destSearch?: string;
  originLegacyDistrictCode?: string;
  destLegacyDistrictCode?: string;
  originLegacyProvinceCode?: string;
  destLegacyProvinceCode?: string;
  includeBoundaryOverlap?: boolean;
  serviceType?: 'CARPOOL' | 'RIDE';
  vehicleType?: 'CAR_4' | 'CAR_7';
  isActive?: boolean;
  adjustmentType?: PricingMacroRule['adjustmentType'];
  q?: string;
  cover?: boolean;
  editedOnly?: boolean;
  page?: number;
  limit?: number;
  sortBy?: MacroSortField;
  sortOrder?: MacroSortOrder;
};

/** Tham số `GET /pricing/macro-rules/match`: tỉnh hai đầu BẮT BUỘC; xã (hoặc `ZONE:<mã>`) tuỳ chọn. */
export type MacroMatchParams = {
  originProvinceCode: string;
  originWardCode?: string;
  destProvinceCode: string;
  destWardCode?: string;
};

/**
 * Vì sao một luật thắng/thua trong bảng xếp hạng — CÙNG thứ tự máy tính giá: xã > tỉnh > đúng dịch vụ > đúng loại xe,
 * rồi độ ưu tiên, rồi mã lớn hơn. `IGNORED_TYPE` = loại cũ (sàn/trần) máy giá không còn áp.
 */
export type MacroMatchVerdict = 'WINNER' | 'LOSES_SPECIFICITY' | 'LOSES_PRIORITY' | 'LOSES_ID' | 'IGNORED_TYPE';

export type MacroMatchRankingRow = {
  ruleId: number;
  verdict: MacroMatchVerdict;
  /** REVERSE = luật hai chiều khớp theo hướng ngược (trả → đón). */
  orientation: 'FORWARD' | 'REVERSE';
  specificity: { wardEnds: number; provinceEnds: number; serviceExact: number; vehicleExact: number };
  score: number;
};

/**
 * Đồng giá điểm đặc biệt (sân bay…) của một tổ hợp — hàng của bảng «Sân bay & đồng giá»: FLAT_WARD = hàng đúng
 * phường đầu kia, FLAT_DEFAULT = hàng cả tỉnh của vùng. `price` = giá trên hàng; `unit` SEAT = một ghế, TRIP = cả xe.
 */
export type MacroFlatPrice = {
  source: 'FLAT_WARD' | 'FLAT_DEFAULT';
  rowId: number;
  price: number;
  unit: 'SEAT' | 'TRIP';
};

/**
 * Một tổ hợp dịch vụ × loại xe. Máy chủ luôn trả 5 tổ hợp theo thứ tự ghép/4, ghép KHÔNG chọn xe, ghép/7, bao xe/4,
 * bao xe/7.
 */
export type MacroMatchCombo = {
  serviceType: 'CARPOOL' | 'RIDE';
  /**
   * null = chuyến KHÔNG chọn loại xe (ghép cho phép bỏ trống): máy giá khi đó bỏ mọi luật chỉ định loại xe, chỉ luật
   * «Mọi loại xe» còn áp.
   */
  vehicleType: 'CAR_4' | 'CAR_7' | null;
  /** Luật máy giá MACRO chọn; null = không luật nào (giữ giá gốc). Có `flatPrice` thì luật này cũng bị bỏ qua. */
  winnerRuleId: number | null;
  orientation: 'FORWARD' | 'REVERSE' | null;
  score: number | null;
  ranking: MacroMatchRankingRow[];
  /** Bảng xếp hạng bị cắt (máy chủ chỉ trả các dòng đầu). */
  truncated: boolean;
  /**
   * Khác null = cặp điểm trúng bảng ĐỒNG GIÁ ở tổ hợp này: giá thật lấy theo đồng giá, MỌI luật macro bị bỏ qua
   * (`winnerRuleId`/`ranking` chỉ còn là thứ máy giá macro SẼ chọn nếu không có đồng giá). null = không có, hoặc tra lỗi
   * (khi đó `warnings` có FLAT_PRICE_LOOKUP_FAILED). Thiếu trường (máy chủ đời trước) coi như null.
   */
  flatPrice?: MacroFlatPrice | null;
};

/** Một đầu như máy chủ đã hiểu: `zoneCode` khi đầu là điểm đặc biệt (`ZONE:<mã>`). */
export type MacroMatchPlace = { provinceCode: string; wardCode: string | null; zoneCode: string | null };

/**
 * `GET /pricing/macro-rules/match`. Chỉ xét luật ĐANG BẬT. Chuyến trúng bảng đồng giá thì máy giá bỏ MỌI luật — mỗi
 * tổ hợp báo điều đó ở `flatPrice`.
 */
export type MacroMatchResponse = {
  origin: MacroMatchPlace;
  dest: MacroMatchPlace;
  combos: MacroMatchCombo[];
  /** Hợp mọi luật có trong các bảng xếp hạng (kèm tên xã hai đầu). */
  rules: PricingMacroRule[];
  /**
   * 'RANKING_MISMATCH': xếp hạng lệch máy tính giá — phải báo kỹ thuật. 'FLAT_PRICE_LOOKUP_FAILED': tra bảng đồng giá
   * lỗi ở ít nhất một tổ hợp (`flatPrice` của tổ hợp đó là null = CHƯA BIẾT). Giá trị lạ (máy chủ mới hơn) hiện nguyên.
   */
  warnings: string[];
};

/**
 * Chuỗi truy vấn chỉ gồm giá trị CÓ NGHĨA, theo đúng thứ tự `entries`: bỏ undefined/null, chuỗi rỗng (sau khi cắt
 * khoảng trắng), số không hữu hạn; boolean thành 'true'/'false'. Trả '' khi không còn gì (không để dấu "?" thừa).
 */
function macroQueryString(entries: [string, string | number | boolean | null | undefined][]): string {
  const qs = new URLSearchParams();
  for (const [key, value] of entries) {
    if (value === undefined || value === null) continue;
    if (typeof value === 'boolean') qs.set(key, value ? 'true' : 'false');
    else if (typeof value === 'number') {
      if (Number.isFinite(value)) qs.set(key, String(value));
    } else {
      const text = value.trim();
      if (text) qs.set(key, text);
    }
  }
  const s = qs.toString();
  return s ? `?${s}` : '';
}

/** Danh sách luật đã lọc, CÙNG dạng trang với `getPricingMacroRulesPage` (`originWardName`/`destWardName` có sẵn). */
export async function searchPricingMacroRules(params: MacroSearchParams): Promise<PricingMacroRulePage> {
  const qs = macroQueryString([
    ['originProvinceCode', params.originProvinceCode],
    ['originWardCode', params.originWardCode],
    ['destProvinceCode', params.destProvinceCode],
    ['destWardCode', params.destWardCode],
    ['originSearch', params.originSearch],
    ['destSearch', params.destSearch],
    ['originLegacyDistrictCode', params.originLegacyDistrictCode],
    ['destLegacyDistrictCode', params.destLegacyDistrictCode],
    ['originLegacyProvinceCode', params.originLegacyProvinceCode],
    ['destLegacyProvinceCode', params.destLegacyProvinceCode],
    // Chỉ gửi khi BẬT: mặc định backend dùng Cách A (chỉ phường/xã lõi).
    ['includeBoundaryOverlap', params.includeBoundaryOverlap === true ? true : undefined],
    ['serviceType', params.serviceType],
    ['vehicleType', params.vehicleType],
    ['isActive', params.isActive],
    ['adjustmentType', params.adjustmentType],
    ['q', params.q],
    // Chỉ gửi khi BẬT: máy chủ coi có mặt tham số là bật.
    ['cover', params.cover === true ? true : undefined],
    ['editedOnly', params.editedOnly === true ? true : undefined],
    ['page', params.page],
    ['limit', params.limit],
    ['sortBy', params.sortBy],
    ['sortOrder', params.sortOrder],
  ]);
  const response = await fetchWithAuth(`/pricing/macro-rules/search${qs}`);
  return unwrap<PricingMacroRulePage>(response);
}

/** «Quy tắc đang áp» cho một chuyến đón → đến: 5 tổ hợp, mỗi tổ hợp luật thắng + bảng xếp hạng kèm lý do thua. */
export async function matchPricingMacroRules(params: MacroMatchParams): Promise<MacroMatchResponse> {
  const qs = macroQueryString([
    ['originProvinceCode', params.originProvinceCode],
    ['originWardCode', params.originWardCode],
    ['destProvinceCode', params.destProvinceCode],
    ['destWardCode', params.destWardCode],
  ]);
  const response = await fetchWithAuth(`/pricing/macro-rules/match${qs}`);
  return unwrap<MacroMatchResponse>(response);
}

/**
 * Máy chủ CHƯA có hai route mới (admin mới chạy trước backend mới)? Khi đó `GET …/search` và `GET …/match` rơi vào route
 * `GET macro-rules/:id` ⇒ 400 «Validation failed (numeric string is expected)» (đã đo trên backend cũ), hoặc 404. Nơi gọi
 * phải báo «máy chủ chưa cập nhật» thay vì lặng lẽ hiện danh sách KHÔNG lọc. Câu tiếng Anh thường đã bị thay bằng câu
 * chuẩn tiếng Việt ở `message` (câu gốc còn ở `rawMessage`); riêng mã VAL_001 giữ câu gốc ở `message` ⇒ xét cả hai.
 */
export function isMacroSearchUnsupported(err: unknown): boolean {
  if (!(err instanceof ApiError)) return false;
  if (err.httpStatus === 404) return true;
  if (err.httpStatus !== 400) return false;
  return /numeric string/i.test(`${err.rawMessage ?? ''}\n${err.message ?? ''}`);
}

// Hai API dưới trả danh sách sắp theo mã ký tự (`ORDER BY …name`, DB `C.UTF-8`) nên Đ/Ô/Ơ/Ư dồn xuống cuối —
// "Đại Từ" nằm cuối danh sách xã Thái Nguyên. Sắp lại theo tiếng Việt cho mọi màn chọn tỉnh/xã.
export async function getPricingMacroProvinces(): Promise<ProvinceOption[]> {
  const response = await fetchWithAuth('/pricing/macro-rules/provinces');
  return sortByNameVi(await unwrap<ProvinceOption[]>(response));
}

export async function getPricingMacroWards(provinceCode?: string): Promise<WardOption[]> {
  const qs = provinceCode ? `?provinceCode=${encodeURIComponent(provinceCode)}` : '';
  const response = await fetchWithAuth(`/pricing/macro-rules/wards${qs}`);
  return sortByNameVi(await unwrap<WardOption[]>(response));
}

export async function getPricingMacroRule(id: number): Promise<PricingMacroRule> {
  const response = await fetchWithAuth(`/pricing/macro-rules/${id}`);
  return unwrap<PricingMacroRule>(response);
}

/** Lịch sử tạo / chỉnh sửa / tắt / xoá của một quy tắc điều chỉnh khu vực (mới nhất trước). */
export async function getPricingMacroRuleHistory(
  id: number,
  limit?: number,
): Promise<PricingMacroRuleHistoryResponse> {
  const qs = macroQueryString([['limit', limit]]);
  const response = await fetchWithAuth(`/pricing/macro-rules/${id}/history${qs}`);
  return unwrap<PricingMacroRuleHistoryResponse>(response);
}

/** Backend mới trả kèm `warnings` (cảnh báo không chặn); backend cũ không có field này. */
export async function createPricingMacroRule(data: Partial<PricingMacroRule>): Promise<SavedPricingMacroRule> {
  const response = await fetchWithAuth('/pricing/macro-rules', {
    method: 'POST',
    body: JSON.stringify(data),
  });
  return unwrap<SavedPricingMacroRule>(response);
}

export async function updatePricingMacroRule(id: number, data: Partial<PricingMacroRule>): Promise<SavedPricingMacroRule> {
  const response = await fetchWithAuth(`/pricing/macro-rules/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
  return unwrap<SavedPricingMacroRule>(response);
}

export async function deletePricingMacroRule(id: number): Promise<{ success: boolean }> {
  const response = await fetchWithAuth(`/pricing/macro-rules/${id}`, {
    method: 'DELETE',
  });
  return unwrap<{ success: boolean }>(response);
}

/**
 * Tạo hàng loạt luật macro: tích origins × dests (≤500 tổ hợp), một transaction ở backend.
 * Tổ hợp đã có luật cùng khoá bị BỎ QUA (không ghi đè) và trả về trong `skipped`.
 * Cần backend có `POST /pricing/macro-rules/bulk` (backend lên PROD TRƯỚC admin).
 */
export async function bulkCreatePricingMacroRules(
  data: BulkCreatePricingMacroRulesRequest,
): Promise<BulkCreatePricingMacroRulesResult> {
  const response = await fetchWithAuth('/pricing/macro-rules/bulk', {
    method: 'POST',
    body: JSON.stringify(data),
  });
  return unwrap<BulkCreatePricingMacroRulesResult>(response);
}

/** Xoá hàng loạt luật macro theo id (≤500 mỗi lần). Trả id đã xoá và id không tồn tại. */
export async function bulkDeletePricingMacroRules(ids: number[]): Promise<BulkDeletePricingMacroRulesResult> {
  const response = await fetchWithAuth('/pricing/macro-rules/bulk-delete', {
    method: 'POST',
    body: JSON.stringify({ ids }),
  });
  return unwrap<BulkDeletePricingMacroRulesResult>(response);
}

/** Tắt hàng loạt luật macro theo id (≤500 mỗi lần). Trả id vừa tắt, id đã tắt sẵn và id không tồn tại. */
export async function bulkDisablePricingMacroRules(ids: number[]): Promise<BulkDisablePricingMacroRulesResult> {
  const response = await fetchWithAuth('/pricing/macro-rules/bulk-disable', {
    method: 'POST',
    body: JSON.stringify({ ids }),
  });
  return unwrap<BulkDisablePricingMacroRulesResult>(response);
}

/**
 * Luật % đang bật lọt ngoài băng chặn kết quả (`PRICING_MACRO_RESULT_*`): báo giá khớp các luật đó có thể bị
 * PRC_002 (không bán). Cần quyền `master-data`; backend cũ không có route này (lỗi ⇒ nơi gọi bỏ qua).
 */
export async function getPricingMacroBandWarnings(): Promise<MacroBandWarnings> {
  const response = await fetchWithAuth('/pricing/macro-rules/band-warnings');
  return unwrap<MacroBandWarnings>(response);
}

// ───────── ĐIỂM ĐẶC BIỆT (SÂN BAY) & ĐỒNG GIÁ — cần quyền `master-data` ─────────

export async function getSpecialZones(): Promise<SpecialZone[]> {
  const response = await fetchWithAuth('/pricing/special-zones');
  return unwrap<SpecialZone[]>(response);
}

export async function getSpecialZoneFlatPrices(zoneCode: string): Promise<SpecialZoneFlatPrice[]> {
  const response = await fetchWithAuth(`/pricing/special-zones/${encodeURIComponent(zoneCode)}/flat-prices`);
  return unwrap<SpecialZoneFlatPrice[]>(response);
}

/** Upsert theo (vùng, phường) hoặc (vùng, cả tỉnh khi `wardCode` null). Ghi đè CẢ hàng. */
export async function upsertSpecialZoneFlatPrice(
  zoneCode: string,
  data: UpsertSpecialZoneFlatPriceRequest,
): Promise<SpecialZoneFlatPrice> {
  const response = await fetchWithAuth(`/pricing/special-zones/${encodeURIComponent(zoneCode)}/flat-prices`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
  return unwrap<SpecialZoneFlatPrice>(response);
}

/** `wardCode` null = xoá hàng mặc định cả tỉnh (đường dẫn `default`). */
export async function deleteSpecialZoneFlatPrice(
  zoneCode: string,
  wardCode: string | null,
): Promise<{ success: boolean }> {
  const key = wardCode === null ? 'default' : encodeURIComponent(wardCode);
  const response = await fetchWithAuth(`/pricing/special-zones/${encodeURIComponent(zoneCode)}/flat-prices/${key}`, {
    method: 'DELETE',
  });
  return unwrap<{ success: boolean }>(response);
}

export async function simulatePricingMacro(data: SimulatePricingMacroDto): Promise<SimulatePricingMacroResult> {
  const response = await fetchWithAuth('/pricing/macro-rules/simulate', {
    method: 'POST',
    body: JSON.stringify(data),
  });
  return unwrap<SimulatePricingMacroResult>(response);
}


// ───────────────────────── Nhóm xã & vùng cũ (cần backend có pricing/ward-groups, pricing/ward-legacy) ─────────────────────────

export async function listWardGroups(): Promise<WardGroup[]> {
  const response = await fetchWithAuth('/pricing/ward-groups');
  return unwrap<WardGroup[]>(response);
}

export async function createWardGroup(data: UpsertWardGroupRequest): Promise<WardGroup> {
  const response = await fetchWithAuth('/pricing/ward-groups', { method: 'POST', body: JSON.stringify(data) });
  return unwrap<WardGroup>(response);
}

export async function updateWardGroup(id: number, data: UpsertWardGroupRequest): Promise<WardGroup> {
  const response = await fetchWithAuth(`/pricing/ward-groups/${id}`, { method: 'PUT', body: JSON.stringify(data) });
  return unwrap<WardGroup>(response);
}

export async function deleteWardGroup(id: number): Promise<void> {
  const response = await fetchWithAuth(`/pricing/ward-groups/${id}`, { method: 'DELETE' });
  await unwrap<unknown>(response);
}

export async function getWardLegacyOrigins(): Promise<WardLegacyProvince[]> {
  const response = await fetchWithAuth('/pricing/ward-legacy/origins');
  return unwrap<WardLegacyProvince[]>(response);
}

/** Đúng MỘT trong hai tham số. */
export async function getWardLegacyWards(filter: {
  legacyProvinceCode?: string;
  legacyDistrictCode?: string;
}): Promise<WardLegacyWard[]> {
  const qs = filter.legacyDistrictCode
    ? `legacyDistrictCode=${encodeURIComponent(filter.legacyDistrictCode)}`
    : `legacyProvinceCode=${encodeURIComponent(filter.legacyProvinceCode ?? '')}`;
  const response = await fetchWithAuth(`/pricing/ward-legacy/wards?${qs}`);
  return unwrap<WardLegacyWard[]>(response);
}
