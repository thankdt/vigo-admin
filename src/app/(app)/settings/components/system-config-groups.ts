import { DollarSign, Navigation, Car, Smartphone, Gift, Plug, ShieldAlert, PhoneOff, Megaphone, Briefcase, UserSearch, type LucideIcon } from 'lucide-react';

// Mọi config của luồng "khách chọn tài xế" — mirror BE `rbac.constants.ts PICK_DRIVER_KEYS`.
// Trước 18/08 chúng nằm rải: công tắc + hạn mức cặp ở dispatch, hạn mức tra SĐT ở
// driver. Chỉnh một luồng phải mở hai ba nhóm và đọc lướt hàng chục key không liên quan.
const PICK_DRIVER_KEYS = [
  'DIRECT_ASSIGN_ENABLED',
  'VINOW_CODE_ENABLED',
  'VINOW_CODE_TTL_MINUTES',
  'DISPATCH_CUSTOMER_FALLBACK_ENABLED',
  'DIRECT_ASSIGN_PAIR_MAX',
  'DIRECT_ASSIGN_PAIR_WINDOW_SEC',
  'DRIVER_LOOKUP_MAX',
  'DRIVER_LOOKUP_WINDOW_SEC',
];

// Group the flat system_config list by key prefix so the page stays scannable.
// Order matters: keys are tested top-to-bottom and land in the FIRST match — so
// `*_APP_*` is caught before the generic DRIVER_ rule, and the last group is a
// catch-all. Each group maps cleanly to a future RBAC permission (hide a group).
export type ConfigGroup = { id: string; label: string; icon: LucideIcon; danger?: boolean; match: (key: string) => boolean };

export const CONFIG_GROUPS: ConfigGroup[] = [
  // Regroup 2026-07-23: dọn nhóm misc — HOTLINE về app, KOL_*/BOOKING_AGENT_* tách
  // nhóm riêng, seat-discount về pricing, SCHEDULE(D)_*/VINOW TTL về dispatch.
  // MỌI thay đổi match/id ở đây PHẢI đổi cùng mirror BE `rbac.constants.ts
  // settingsGroupForKey` (thứ tự + rule giống hệt) — lệch là sai quyền ghi config.
  {
    id: 'app', label: 'App & Liên hệ', icon: Smartphone,
    match: (k) => k.includes('_APP_') || k === 'HOTLINE' || k === 'HOTLINE_DRIVER',
  },
  // Trước pricing: phòng key tương lai BOOKING_AGENT_*_COMMISSION_RATE lọt nhầm nhóm giá.
  { id: 'kol', label: 'KOL & Affiliate', icon: Megaphone, match: (k) => k.startsWith('KOL_') },
  { id: 'agent', label: 'Đặt hộ & Đại lý', icon: Briefcase, match: (k) => k.startsWith('BOOKING_AGENT_') },
  {
    id: 'pricing', label: 'Giá & Hoa hồng', icon: DollarSign,
    match: (k) => k.startsWith('PRICING_') || k.endsWith('COMMISSION_RATE') || k.startsWith('CARPOOL_SEAT_DISCOUNT'),
  },
  // ĐẶT TRƯỚC dispatch/driver: DRIVER_LOOKUP_* bắt đầu bằng DRIVER_ và
  // DISPATCH_CUSTOMER_FALLBACK_ENABLED bắt đầu bằng DISPATCH_ — để sau là chúng rơi
  // về nhóm cũ và nhóm này rỗng.
  {
    id: 'pick-driver', label: 'Khách chọn tài xế', icon: UserSearch, danger: true,
    match: (k) => PICK_DRIVER_KEYS.includes(k),
  },
  {
    // WAKE_*: cờ của KÊNH ĐÁNH THỨC (bắn "Có cuốc mới" cho tài đang OFFLINE) — một
    // nhánh của vòng bắn chuyến nên xếp cùng nhóm này. Dùng nhóm ĐANG CÓ, không mở
    // nhóm mới: nhóm mới cần migration grant ở BE mới có người sửa được.
    id: 'dispatch', label: 'Điều phối & Tuyến', icon: Navigation, danger: true,
    match: (k) =>
      k.startsWith('DISPATCH_') || k.startsWith('ROUTE_') || k.startsWith('CHAIN_') ||
      k.startsWith('SCHEDULED_') || k.startsWith('SCHEDULE_') || k.startsWith('WAKE_') ||
      ['RIDE_ALLOW_OFF_ROUTE', 'STRICT_ROUTE_MATCH', 'ROUTE_MATCH_SHADOW', 'DEFAULT_SEARCH_RADIUS', 'ARRIVED_GEOFENCE_RADIUS_M', 'SEARCHING_STALE_THRESHOLD_MS', 'STATUS_EVENT_LOGGING_ENABLED'].includes(k),
  },
  { id: 'driver', label: 'Tài xế', icon: Car, match: (k) => k.startsWith('DRIVER_') },
  {
    id: 'growth', label: 'Giới thiệu & Hạng thành viên', icon: Gift,
    // Loyalty redesign: tier points (TIER_*) + reward points / Vcoin (REWARD_*)
    // join the existing REFERRAL_/LOYALTY_ keys in this group.
    match: (k) =>
      k.startsWith('REFERRAL_') || k.startsWith('LOYALTY_') ||
      k.startsWith('TIER_') || k.startsWith('REWARD_') || k === 'SIGNUP_LOYALTY_REWARD',
  },
  {
    // Gộp CẢ 2 function chống gian lận sau-huỷ: khoá tài theo tỉ lệ/timing huỷ
    // (CANCEL_*) + giám sát GPS tài đi qua điểm đón/trả (LEAKAGE_*). Giữ id
    // 'cancel' nguyên — RBAC gate theo `settings.cancel`, đổi id là mất quyền đã cấp.
    id: 'cancel', label: 'Chống gian lận huỷ chuyến (khoá tài + giám sát GPS)', icon: ShieldAlert, danger: true,
    match: (k) => k.startsWith('CANCEL_') || k.startsWith('LEAKAGE_'),
  },
  {
    id: 'phone-reveal', label: 'Ẩn số điện thoại khách', icon: PhoneOff,
    match: (k) => k.startsWith('PHONE_REVEAL_'),
  },
  { id: 'misc', label: 'Tích hợp & Khác', icon: Plug, match: () => true }, // catch-all — must stay last
];

// Key KHÔNG hiện ở Cài đặt:
//  - Không còn code nào đọc (BE đã bỏ giá theo tuyến / công tắc PRICING_MODE, đã grep 2026-10-24).
//    `PRICING_MODE` vẫn nằm trong DB với giá trị 'km' — image BE cũ khi rollback còn đọc — nên chỉ ẩn UI.
//  - `PRICING_KM_TABLES`: JSON lớn, có màn riêng ở Vùng & Giá khu vực → "Bảng giá theo km".
//  - `PRICING_HOLIDAY_RULES`: JSON lịch giá ngày lễ, có màn riêng ở Vùng & Giá khu vực → "Giá ngày lễ".
// Lọc ở ĐÂY chứ không sửa `match` của nhóm: key không khớp nhóm nào sẽ rơi vào 'misc' (gate `settings.misc`)
// trong khi BE vẫn tính nó thuộc `settings.pricing` — lệch quyền.
export const HIDDEN_CONFIG_KEYS: ReadonlySet<string> = new Set([
  'PRICING_BASE_FARE',
  'PRICING_MODE',
  'PRICING_PIT_PERCENT',
  'PRICING_REQUIRE_CROSS_SIDE',
  'PRICING_KM_TABLES',
  'PRICING_HOLIDAY_RULES',
]);

export const groupIdFor = (key: string) =>
  (CONFIG_GROUPS.find((g) => g.match(key)) ?? CONFIG_GROUPS[CONFIG_GROUPS.length - 1]).id;

// Chia config vào nhóm, áp filter tìm kiếm + gate quyền (RBAC). `canGroup(groupId)` do
// caller cung cấp (super -> luôn true). Chỉ trả nhóm user có quyền VÀ có ít nhất 1 item
// khớp query. Tách thuần để test không cần render cả manager (jsdom/Radix).
export function buildConfigGroups<T extends { key: string; description?: string | null }>(
  configs: T[],
  query: string,
  canGroup: (groupId: string) => boolean,
): { group: ConfigGroup; items: T[] }[] {
  const q = query.trim().toLowerCase();
  const shown = configs.filter((c) => !HIDDEN_CONFIG_KEYS.has(c.key));
  const visible = q
    ? shown.filter((c) => c.key.toLowerCase().includes(q) || (c.description ?? '').toLowerCase().includes(q))
    : shown;
  return CONFIG_GROUPS
    .filter((g) => canGroup(g.id))
    .map((g) => ({ group: g, items: visible.filter((c) => groupIdFor(c.key) === g.id) }))
    .filter((entry) => entry.items.length > 0);
}
