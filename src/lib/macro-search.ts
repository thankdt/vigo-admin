import type { MacroFlatPrice, MacroMatchCombo, MacroMatchParams, MacroMatchVerdict, MacroSearchParams } from './api';
import {
  MACRO_ZONE_PREFIX,
  formServiceValue,
  formatMacroAdjustment,
  isZoneWardCode,
  serviceLabel,
  vehicleLabel,
  type MacroEndpoint,
} from './macro-bulk';
import type { PricingMacroRule } from './types';

/**
 * Hàm thuần cho thanh «Tìm quy tắc» của màn "Điều chỉnh khu vực" (thay ô «Hỏi AI»): bộ lọc → tham số
 * `GET /pricing/macro-rules/search`, điều kiện tra «quy tắc đang áp» (`GET /pricing/macro-rules/match`), và nhãn.
 *
 * Mỗi đầu (đón / đến) lọc theo MỘT trong 4 cách, không bao giờ gửi đồng thời (máy chủ trả 400):
 *  - `place`: điểm cụ thể chọn từ gợi ý — so khớp theo MÃ mới (tỉnh, xã hoặc `ZONE:<mã>`);
 *  - `legacy_district`: quận/huyện cũ có cấu trúc (`originLegacyDistrictCode`/`destLegacyDistrictCode`, Cách A lõi mặc định + tuỳ chọn giáp ranh);
 *  - `legacy_province`: tỉnh cũ đã sáp nhập (`originLegacyProvinceCode`/`destLegacyProvinceCode`);
 *  - `text`: chữ tự do, máy chủ phân giải (hiểu cả tên huyện/tỉnh CŨ).
 */

/** Trần độ dài chữ tìm theo tên của máy chủ (`SEARCH_TEXT_MAX`); dài hơn ⇒ 400. */
export const MACRO_TEXT_SEARCH_MAX = 100;

/** Trần độ dài ô «Ghi chú hoặc mã quy tắc» (`q`) của `GET …/search`; dài hơn ⇒ 400. */
export const MACRO_NOTE_SEARCH_MAX = 200;

export type MacroLegacyDistrictFilter = {
  kind: 'legacy_district';
  code: string;
  label: string;
  newProvinceCode: string;
  newProvinceName: string;
  oldProvinceName?: string;
  coreWardCodes: string[];
  sliverWards: { code: string; name: string }[];
};

export type MacroLegacyProvinceFilter = {
  kind: 'legacy_province';
  code: string;
  label: string;
  newProvinceCode: string;
  newProvinceName: string;
  wardCount: number;
};

export type MacroPlaceFilter =
  | { kind: 'place'; endpoint: MacroEndpoint }
  | MacroLegacyDistrictFilter
  | MacroLegacyProvinceFilter
  | { kind: 'text'; text: string };

export type MacroSearchFilters = {
  origin: MacroPlaceFilter | null;
  dest: MacroPlaceFilter | null;
  /** '' = mọi dịch vụ. Có giá trị = luật ÁP cho dịch vụ đó (gồm luật «Mọi dịch vụ»). */
  serviceType: '' | 'CARPOOL' | 'RIDE';
  /** '' = mọi loại xe. Có giá trị = luật ÁP cho loại xe đó (gồm luật «Mọi loại xe»). */
  vehicleType: '' | 'CAR_4' | 'CAR_7';
  isActive: '' | 'true' | 'false';
  /** Ghi chú, hoặc `#123` / `123` = mã quy tắc. Giữ nguyên chữ đang gõ; cắt khoảng trắng khi gửi. */
  q: string;
  /** Gồm cả luật rộng hơn (cấp tỉnh, mọi nơi) phủ điểm đã chọn — áp dụng cho đầu theo MÃ mới hoặc địa danh cũ có cấu trúc. */
  cover: boolean;
  /** Khi lọc theo quận/huyện cũ có phường/xã giáp ranh: bật để gồm thêm các xã giáp ranh ngoài xã lõi (Cách A). */
  includeBoundaryOverlap: boolean;
  /** Chỉ hiện các quy tắc đã từng được chỉnh sửa (UPDATE / BULK_DISABLE). */
  editedOnly: boolean;
};

export const EMPTY_FILTERS: MacroSearchFilters = Object.freeze({
  origin: null,
  dest: null,
  serviceType: '',
  vehicleType: '',
  isActive: '',
  q: '',
  cover: false,
  includeBoundaryOverlap: false,
  editedOnly: false,
});

const isExactPlace = (p: MacroPlaceFilter | null): p is { kind: 'place'; endpoint: MacroEndpoint } => p?.kind === 'place';

/** Đầu có hỗ trợ `cover`: điểm mới (`place`), quận/huyện cũ (`legacy_district`), hoặc tỉnh cũ (`legacy_province`). */
export function supportsCover(p: MacroPlaceFilter | null): boolean {
  return p?.kind === 'place' || p?.kind === 'legacy_district' || p?.kind === 'legacy_province';
}

/** Danh sách các phường/xã giáp ranh (không trùng) của các đầu quận/huyện cũ đang chọn. */
export function legacyDistrictOverlapSummary(
  f: Pick<MacroSearchFilters, 'origin' | 'dest'>,
): { count: number; wards: { code: string; name: string }[] } {
  const seen = new Set<string>();
  const wards: { code: string; name: string }[] = [];
  for (const side of [f.origin, f.dest]) {
    if (side?.kind !== 'legacy_district') continue;
    for (const w of side.sliverWards) {
      if (seen.has(w.code)) continue;
      seen.add(w.code);
      wards.push(w);
    }
  }
  return { count: wards.length, wards };
}

/** Một đầu có thực sự lọc gì không (chữ chỉ có khoảng trắng = không). */
function isActiveSide(p: MacroPlaceFilter | null): boolean {
  if (!p) return false;
  if (p.kind === 'place') return true;
  if (p.kind === 'legacy_district' || p.kind === 'legacy_province') return p.code.trim() !== '';
  return p.text.trim() !== '';
}

/**
 * Có ô nào đang lọc không. `cover` và `includeBoundaryOverlap` một mình KHÔNG tính: không có điểm cụ thể thì chúng
 * chẳng đổi kết quả. Trang dùng hàm này để chọn giữa danh sách thường (`getPricingMacroRulesPage`) và tìm kiếm mới.
 */
export function hasActiveFilters(f: MacroSearchFilters): boolean {
  return Boolean(
    isActiveSide(f.origin) ||
      isActiveSide(f.dest) ||
      f.serviceType ||
      f.vehicleType ||
      f.isActive ||
      f.q.trim() ||
      f.editedOnly,
  );
}

function putSide(
  out: MacroSearchParams,
  side: MacroPlaceFilter | null,
  keys: {
    province: 'originProvinceCode' | 'destProvinceCode';
    ward: 'originWardCode' | 'destWardCode';
    text: 'originSearch' | 'destSearch';
    legacyDistrict: 'originLegacyDistrictCode' | 'destLegacyDistrictCode';
    legacyProvince: 'originLegacyProvinceCode' | 'destLegacyProvinceCode';
  },
): void {
  if (!side) return;
  if (side.kind === 'place') {
    const province = side.endpoint.provinceCode?.trim();
    const ward = side.endpoint.wardCode?.trim();
    if (province) out[keys.province] = province;
    if (ward) out[keys.ward] = ward;
    return;
  }
  if (side.kind === 'legacy_district') {
    const code = side.code.trim();
    if (code) out[keys.legacyDistrict] = code;
    return;
  }
  if (side.kind === 'legacy_province') {
    const code = side.code.trim();
    if (code) out[keys.legacyProvince] = code;
    return;
  }
  const text = side.text.trim();
  if (text) out[keys.text] = text;
}

/**
 * Bộ lọc CHỈ có ô ghi chú/mã (không điểm, dịch vụ, xe, bật/tắt) ⇒ chữ đã cắt; còn lại ⇒ null. Trang dùng route danh
 * sách CŨ (`getPricingMacroRulesPage({ noteSearch })`, cùng nghĩa `#mã`) cho trường hợp này: liên kết sâu `?ruleId=`
 * từ trang đơn vẫn chạy trên backend chưa có `GET …/search`.
 */
export function noteOnlyQuery(f: MacroSearchFilters): string | null {
  const q = f.q.trim();
  if (!q) return null;
  if (isActiveSide(f.origin) || isActiveSide(f.dest) || f.serviceType || f.vehicleType || f.isActive || f.editedOnly) {
    return null;
  }
  return q;
}

/**
 * Bộ lọc → tham số tìm kiếm. Mỗi đầu: điểm mới ⇒ mã tỉnh/xã; quận cũ ⇒ `…LegacyDistrictCode`; tỉnh cũ ⇒ `…LegacyProvinceCode`;
 * chữ ⇒ `originSearch`/`destSearch`. Ô trống không gửi. `cover` gửi khi bật và có đầu có cấu trúc;
 * `includeBoundaryOverlap` gửi khi bật và có đầu quận cũ chứa xã giáp ranh.
 */
export function toSearchParams(f: MacroSearchFilters, paging: { page: number; limit: number }): MacroSearchParams {
  const out: MacroSearchParams = { page: paging.page, limit: paging.limit };
  putSide(out, f.origin, {
    province: 'originProvinceCode',
    ward: 'originWardCode',
    text: 'originSearch',
    legacyDistrict: 'originLegacyDistrictCode',
    legacyProvince: 'originLegacyProvinceCode',
  });
  putSide(out, f.dest, {
    province: 'destProvinceCode',
    ward: 'destWardCode',
    text: 'destSearch',
    legacyDistrict: 'destLegacyDistrictCode',
    legacyProvince: 'destLegacyProvinceCode',
  });
  if (f.serviceType) out.serviceType = f.serviceType;
  if (f.vehicleType) out.vehicleType = f.vehicleType;
  if (f.isActive) out.isActive = f.isActive === 'true';
  const q = f.q.trim();
  if (q) out.q = q;
  if (f.cover && (supportsCover(f.origin) || supportsCover(f.dest))) out.cover = true;
  if (f.includeBoundaryOverlap && legacyDistrictOverlapSummary(f).count > 0) out.includeBoundaryOverlap = true;
  if (f.editedOnly) out.editedOnly = true;
  return out;
}

type SideMatchKind = 'none' | 'cover' | 'overlap' | 'core';
const SIDE_MATCH_SCORE: Record<SideMatchKind, number> = { none: -1, cover: 1, overlap: 2, core: 3 };

function matchSideForOverlap(
  side: MacroPlaceFilter | null,
  wardCode: string | null | undefined,
  provinceCode: string | null | undefined,
  cover: boolean,
): SideMatchKind {
  if (!side) return 'core';
  const w = wardCode?.trim() ?? '';
  const hasProvProp = provinceCode !== undefined;
  const p = provinceCode?.trim() ?? '';
  if (side.kind === 'legacy_district') {
    if (w) {
      if (side.coreWardCodes.includes(w)) return 'core';
      if (side.sliverWards.some((sw) => sw.code === w)) return 'overlap';
      return 'none';
    }
    if (!cover) return 'none';
    if (!hasProvProp || !p || p === side.newProvinceCode) return 'cover';
    return 'none';
  }
  if (side.kind === 'legacy_province') {
    if (w) return !hasProvProp || !p || p === side.newProvinceCode ? 'core' : 'none';
    if (!cover) return 'none';
    return !hasProvProp || !p || p === side.newProvinceCode ? 'cover' : 'none';
  }
  if (side.kind === 'place') {
    const fProv = side.endpoint.provinceCode?.trim() ?? '';
    const fWard = side.endpoint.wardCode?.trim() ?? '';
    if (fWard) {
      if (w === fWard) return 'core';
      if (cover && !w && (!hasProvProp || !p || p === fProv)) return 'cover';
      return 'none';
    }
    if (fProv) {
      if (!hasProvProp || p === fProv) return 'core';
      if (cover && !w && !p) return 'cover';
      return 'none';
    }
    return 'core';
  }
  return 'core';
}

/**
 * Xác định đầu đón/đến của một dòng quy tắc có rơi vào xã giáp ranh (không phải xã lõi) của quận/huyện cũ đang chọn
 * khi người dùng bật `includeBoundaryOverlap` hay không — để gắn nhãn nhẹ «Giáp ranh» trong bảng.
 * So đúng hướng khớp (thuận vs đảo của luật 2 chiều, ưu tiên hướng cụ thể hơn như backend `GREATEST`) để KHÔNG gắn
 * nhầm «Giáp ranh» lên luật 2 chiều đã khớp lõi↔lõi / lõi↔đúng xã theo chiều thuận.
 */
export function overlapSidesForRule(
  rule: Pick<PricingMacroRule, 'originWardCode' | 'destWardCode' | 'isBidirectional'> &
    Partial<Pick<PricingMacroRule, 'originProvinceCode' | 'destProvinceCode'>>,
  filters: Pick<MacroSearchFilters, 'origin' | 'dest' | 'includeBoundaryOverlap'> &
    Partial<Pick<MacroSearchFilters, 'cover'>>,
): { originOverlap: boolean; destOverlap: boolean } {
  if (!filters.includeBoundaryOverlap) return { originOverlap: false, destOverlap: false };
  const hasLegacySliverSide =
    (filters.origin?.kind === 'legacy_district' && filters.origin.sliverWards.length > 0) ||
    (filters.dest?.kind === 'legacy_district' && filters.dest.sliverWards.length > 0);
  if (!hasLegacySliverSide) return { originOverlap: false, destOverlap: false };

  const cover = filters.cover === true;
  const fwdO = matchSideForOverlap(filters.origin, rule.originWardCode, rule.originProvinceCode, cover);
  const fwdD = matchSideForOverlap(filters.dest, rule.destWardCode, rule.destProvinceCode, cover);
  const fwdOk = fwdO !== 'none' && fwdD !== 'none';
  const fwdScore = SIDE_MATCH_SCORE[fwdO] + SIDE_MATCH_SCORE[fwdD];
  const fwdFlags = { originOverlap: fwdO === 'overlap', destOverlap: fwdD === 'overlap' };

  if (!rule.isBidirectional) {
    return fwdOk ? fwdFlags : { originOverlap: false, destOverlap: false };
  }

  const revO = matchSideForOverlap(filters.origin, rule.destWardCode, rule.destProvinceCode, cover);
  const revD = matchSideForOverlap(filters.dest, rule.originWardCode, rule.originProvinceCode, cover);
  const revOk = revO !== 'none' && revD !== 'none';
  const revScore = SIDE_MATCH_SCORE[revO] + SIDE_MATCH_SCORE[revD];
  const revFlags = { originOverlap: revD === 'overlap', destOverlap: revO === 'overlap' };

  if (fwdOk && revOk) {
    return fwdScore >= revScore ? fwdFlags : revFlags;
  }
  if (fwdOk) return fwdFlags;
  if (revOk) return revFlags;
  return { originOverlap: false, destOverlap: false };
}

/**
 * Tham số tra «quy tắc đang áp» — chỉ khi CẢ HAI đầu là điểm cụ thể có mã tỉnh (máy chủ bắt buộc tỉnh). Dịch vụ / xe /
 * bật-tắt / ghi chú không dùng: máy chủ luôn trả đủ 5 tổ hợp và chỉ xét luật đang bật.
 */
export function toMatchParams(f: MacroSearchFilters): MacroMatchParams | null {
  if (!isExactPlace(f.origin) || !isExactPlace(f.dest)) return null;
  const o = f.origin.endpoint;
  const d = f.dest.endpoint;
  const oProvince = o.provinceCode?.trim();
  const dProvince = d.provinceCode?.trim();
  if (!oProvince || !dProvince) return null;
  const oWard = o.wardCode?.trim();
  const dWard = d.wardCode?.trim();
  return {
    originProvinceCode: oProvince,
    ...(oWard ? { originWardCode: oWard } : {}),
    destProvinceCode: dProvince,
    ...(dWard ? { destWardCode: dWard } : {}),
  };
}

export type MacroMatchAvailability = 'READY' | 'NEED_BOTH' | 'TEXT_SIDE' | 'LEGACY_AREA' | 'PROVINCE_ONLY';

/**
 * Tra được «quy tắc đang áp» tới đâu:
 *  - NEED_BOTH: thiếu một đầu;
 *  - TEXT_SIDE: một đầu theo chữ ⇒ không biết chính xác xã nào;
 *  - LEGACY_AREA: một đầu là quận/huyện cũ hoặc tỉnh cũ (gồm nhiều xã mới) ⇒ chọn 1 xã/phường cụ thể để tra quy tắc đang áp;
 *  - PROVINCE_ONLY: một đầu là «Cả tỉnh» ⇒ có câu trả lời nhưng chỉ luật cấp tỉnh/mọi nơi khớp được (luật cấp xã bị bỏ);
 *  - READY: hai đầu đều là xã / điểm đặc biệt.
 * Chỉ READY và PROVINCE_ONLY gọi máy chủ (khi đó `toMatchParams` khác null).
 */
export function matchAvailability(f: MacroSearchFilters): MacroMatchAvailability {
  if (!isActiveSide(f.origin) || !isActiveSide(f.dest)) return 'NEED_BOTH';
  if (f.origin?.kind === 'text' || f.dest?.kind === 'text') return 'TEXT_SIDE';
  if (
    f.origin?.kind === 'legacy_district' ||
    f.origin?.kind === 'legacy_province' ||
    f.dest?.kind === 'legacy_district' ||
    f.dest?.kind === 'legacy_province'
  ) {
    return 'LEGACY_AREA';
  }
  if (!isExactPlace(f.origin) || !isExactPlace(f.dest)) return 'TEXT_SIDE';
  if (toMatchParams(f) === null) return 'NEED_BOTH';
  if (!f.origin.endpoint.wardCode?.trim() || !f.dest.endpoint.wardCode?.trim()) return 'PROVINCE_ONLY';
  return 'READY';
}

const VERDICT_LABEL: Record<MacroMatchVerdict, string> = {
  WINNER: 'Đang áp dụng',
  LOSES_SPECIFICITY: 'Thua: kém cụ thể hơn',
  LOSES_PRIORITY: 'Thua: ưu tiên thấp hơn',
  LOSES_ID: 'Thua: mã nhỏ hơn',
  IGNORED_TYPE: 'Không áp dụng (loại cũ)',
};

/** Nhãn kết luận của một dòng xếp hạng. Giá trị lạ (máy chủ mới hơn) hiện nguyên để thấy có gì bất thường. */
export function verdictLabel(verdict: MacroMatchVerdict): string {
  return VERDICT_LABEL[verdict] ?? String(verdict);
}

/**
 * «Ghép xe · Xe 4 chỗ» — dùng ĐÚNG nhãn dịch vụ / loại xe của bảng quy tắc. Tổ hợp không chọn loại xe (null):
 * «Ghép xe · không chọn loại xe» (KHÔNG phải «Mọi loại xe»: luật chỉ định xe bị bỏ ở tổ hợp này).
 */
export function comboLabel(combo: Pick<MacroMatchCombo, 'serviceType' | 'vehicleType'>): string {
  const vehicle = combo.vehicleType ? vehicleLabel(combo.vehicleType) : 'không chọn loại xe';
  return `${serviceLabel(combo.serviceType)} · ${vehicle}`;
}

const SHORT_SERVICE: Record<string, string> = { CARPOOL: 'Ghép', RIDE: 'Bao xe' };

/** Nhãn ngắn cho nhãn «ĐANG ÁP · …» trong bảng: «Ghép 4 chỗ», «Ghép, không chọn xe», «Bao xe 7 chỗ». */
export function comboShortLabel(combo: Pick<MacroMatchCombo, 'serviceType' | 'vehicleType'>): string {
  const service = SHORT_SERVICE[combo.serviceType] ?? serviceLabel(combo.serviceType);
  if (!combo.vehicleType) return `${service}, không chọn xe`;
  return `${service} ${vehicleLabel(combo.vehicleType).replace(/^Xe /, '')}`;
}

/**
 * Tổ hợp có khớp ô Dịch vụ / Loại xe của thanh tìm không. Ô trống = mọi giá trị; ô Loại xe trống gồm cả tổ hợp
 * «không chọn loại xe» (null), còn «Xe 4 chỗ» / «Xe 7 chỗ» chỉ khớp đúng loại đó.
 */
export function comboMatchesFilters(
  combo: Pick<MacroMatchCombo, 'serviceType' | 'vehicleType'>,
  filters: Pick<MacroSearchFilters, 'serviceType' | 'vehicleType'>,
): boolean {
  if (filters.serviceType && combo.serviceType !== filters.serviceType) return false;
  if (filters.vehicleType && combo.vehicleType !== filters.vehicleType) return false;
  return true;
}

/**
 * Tổ hợp chọn sẵn ở khung «đang áp» (và là tổ hợp bảng tô «ĐANG ÁP»): tổ hợp ĐẦU TIÊN khớp ô Dịch vụ / Loại xe VÀ có
 * luật thắng; không có ⇒ tổ hợp đầu tiên khớp bộ lọc; không tổ hợp nào khớp ⇒ 0.
 */
export function defaultComboIndex(
  combos: readonly MacroMatchCombo[] | null | undefined,
  filters: Pick<MacroSearchFilters, 'serviceType' | 'vehicleType'>,
): number {
  const list = combos ?? [];
  const withWinner = list.findIndex(
    (c) => comboMatchesFilters(c, filters) && c.winnerRuleId !== null && c.winnerRuleId !== undefined,
  );
  if (withWinner >= 0) return withWinner;
  const matching = list.findIndex((c) => comboMatchesFilters(c, filters));
  return matching >= 0 ? matching : 0;
}

/** «Đồng giá 150.000đ/ghế (hàng #7)» — một hàng của bảng đồng giá điểm đặc biệt. */
export function flatPriceText(fp: MacroFlatPrice): string {
  const price = new Intl.NumberFormat('vi-VN').format(Number(fp.price));
  return `Đồng giá ${price}đ/${fp.unit === 'TRIP' ? 'chuyến' : 'ghế'} (hàng #${fp.rowId})`;
}

/** Nhãn một đầu đã chọn: điểm mới / quận cũ / tỉnh cũ ⇒ nhãn; chữ ⇒ «Chữ: … (gồm tên cũ)»; chưa chọn ⇒ ''. */
export function placeFilterLabel(p: MacroPlaceFilter | null): string {
  if (!p) return '';
  if (p.kind === 'place') return p.endpoint.label;
  if (p.kind === 'legacy_district' || p.kind === 'legacy_province') return p.label;
  return `Chữ: ${p.text.trim()} (gồm tên cũ)`;
}

/**
 * Một đầu của LUẬT (không phải của bộ lọc): «Toàn quốc» / «Cả tỉnh X» / «Xã (Tỉnh)». Máy chủ cũ không trả tên xã ⇒ hiện
 * mã; điểm đặc biệt thiếu tên ⇒ «Điểm đặc biệt <mã>».
 */
export function macroRuleEndText(
  provinceCode: string | null | undefined,
  wardCode: string | null | undefined,
  wardName: string | null | undefined,
  provinceName: (code: string) => string,
): string {
  if (!provinceCode && !wardCode) return 'Toàn quốc';
  const province = provinceCode ? provinceName(provinceCode) : '';
  if (!wardCode) return `Cả tỉnh ${province}`;
  const ward =
    wardName ||
    (isZoneWardCode(wardCode) ? `Điểm đặc biệt ${wardCode.trim().slice(MACRO_ZONE_PREFIX.length)}` : `Xã #${wardCode}`);
  return province ? `${ward} (${province})` : ward;
}

/** «Đón → Trả» (một chiều) hoặc «Đón ↔ Trả» (hai chiều) của một luật. */
export function macroRuleRouteText(rule: PricingMacroRule, provinceName: (code: string) => string): string {
  const origin = macroRuleEndText(rule.originProvinceCode, rule.originWardCode, rule.originWardName, provinceName);
  const dest = macroRuleEndText(rule.destProvinceCode, rule.destWardCode, rule.destWardName, provinceName);
  return `${origin} ${rule.isBidirectional ? '↔' : '→'} ${dest}`;
}

/**
 * Mức điều chỉnh của một luật. `adjustmentValue` có thể về dạng chuỗi (cột numeric) ⇒ đổi số trước khi định dạng.
 */
export function macroRuleAdjustmentText(
  rule: Pick<PricingMacroRule, 'adjustmentType' | 'adjustmentValue' | 'applyPerSeat' | 'serviceType'>,
  comboService?: MacroMatchCombo['serviceType'],
): string {
  const value = Number(rule.adjustmentValue);
  if (comboService) {
    const text = formatMacroAdjustment(rule.adjustmentType, value, comboService === 'CARPOOL');
    const isAmount = rule.adjustmentType === 'DELTA_AMOUNT' || rule.adjustmentType === 'FIXED_PRICE';
    return comboService === 'RIDE' && isAmount ? `${text}/chuyến` : text;
  }
  const perSeat = Boolean(rule.applyPerSeat) && formServiceValue(rule.serviceType) !== 'CONVENIENT';
  return formatMacroAdjustment(rule.adjustmentType, value, perSeat);
}
