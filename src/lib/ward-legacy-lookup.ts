import legacyRaw from './ward-legacy-data.json';

type RawLegacyData = {
  /** provinceCode -> tên tỉnh/thành rút gọn (NFC, vd "01" -> "Hà Nội"). */
  p: Record<string, string>;
  /** 29 tỉnh cũ đã sáp nhập vào tỉnh mới khác tên: [legacyProvinceCode, oldProvinceName, newProvinceCode, wardCodes[]] */
  lp: [string, string, string, string[]][];
  /**
   * 696 quận/huyện cũ + 2 bí danh tĩnh Quận 2 (HCM_Q2) & Quận 9 (HCM_Q9):
   * [legacyDistrictCode, name, newProvinceCode, legacyProvinceCode, oldProvinceName, coreWardCodes[], sliverWardCodes[]]
   */
  d: [string, string, string, string, string, string[], string[]][];
  /** wardCode -> [mã tỉnh mới, [chỉ số huyện lõi trong d...], [chỉ số huyện giáp ranh trong d...], [tên phường/xã cũ...]] */
  w: Record<string, [string, number[], number[], string[]]>;
};

const RAW = legacyRaw as unknown as RawLegacyData;

export type LegacyProvinceInfo = {
  code: string;
  name: string;
  newProvinceCode: string;
  newProvinceName: string;
  wardCodes: string[];
};

export type LegacyDistrictInfo = {
  index: number;
  /** Mã quận/huyện cũ (`legacy_district_code`, vd '009' Quận Thanh Xuân, hoặc 'HCM_Q2'/'HCM_Q9'). */
  code: string;
  name: string;
  newProvinceCode: string;
  newProvinceName: string;
  legacyProvinceCode: string;
  /** Rỗng nếu tên tỉnh cũ trùng tên tỉnh mới (so không phụ thuộc vị trí dấu thanh); ngược lại là tên tỉnh cũ (vd "Long An"). */
  oldProvinceName: string;
  /** Có >= 2 quận/huyện cũ trùng y hệt tên (vd Huyện Châu Thành, Huyện Chợ Mới). */
  isDuplicateName: boolean;
  /** Phường/xã LÕI thuộc quận/huyện cũ này theo Cách A (gồm cả 51 xã hoà). */
  coreWardCodes: string[];
  /** Phường/xã GIÁP RANH chỉ nhận một phần nhỏ từ quận/huyện cũ này. */
  sliverWardCodes: string[];
  /** Toàn bộ phường/xã (lõi + giáp ranh) có liên quan đến quận/huyện cũ này. */
  wardCodes: string[];
};

const nameCounts = new Map<string, number>();
for (const [, name] of RAW.d) {
  nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
}

export const LEGACY_PROVINCE_NAMES: Record<string, string> = RAW.p;

export const LEGACY_PROVINCES: LegacyProvinceInfo[] = (RAW.lp ?? []).map(
  ([code, name, newProvinceCode, wardCodes]) => ({
    code,
    name,
    newProvinceCode,
    newProvinceName: RAW.p[newProvinceCode] ?? newProvinceCode,
    wardCodes,
  }),
);

export const LEGACY_DISTRICTS: LegacyDistrictInfo[] = RAW.d.map(
  ([code, name, newProvinceCode, legacyProvinceCode, oldProvinceName, coreWardCodes, sliverWardCodes], index) => ({
    index,
    code,
    name,
    newProvinceCode,
    newProvinceName: RAW.p[newProvinceCode] ?? newProvinceCode,
    legacyProvinceCode,
    oldProvinceName,
    isDuplicateName: (nameCounts.get(name) ?? 0) > 1,
    coreWardCodes,
    sliverWardCodes,
    wardCodes: [...coreWardCodes, ...sliverWardCodes],
  }),
);

const legacyDistrictByCode = new Map<string, LegacyDistrictInfo>(
  LEGACY_DISTRICTS.map((d) => [d.code.toUpperCase(), d]),
);
const legacyProvinceByCode = new Map<string, LegacyProvinceInfo>(
  LEGACY_PROVINCES.map((lp) => [lp.code.toUpperCase(), lp]),
);

export function getLegacyDistrictByCode(code: string | undefined): LegacyDistrictInfo | undefined {
  if (!code) return undefined;
  return legacyDistrictByCode.get(code.trim().toUpperCase());
}

export function getLegacyProvinceByCode(code: string | undefined): LegacyProvinceInfo | undefined {
  if (!code) return undefined;
  return legacyProvinceByCode.get(code.trim().toUpperCase());
}

export type WardLegacyInfo = {
  coreDistrictIndices: number[];
  sliverDistrictIndices: number[];
  /** Lõi đứng trước giáp ranh. */
  districtIndices: number[];
  coreDistrictNames: string[];
  sliverDistrictNames: string[];
  districtNames: string[];
  oldWardNames: string[];
  /** Tên tỉnh cũ thật của chính xã này (nếu sáp nhập sang tỉnh mới khác tên). */
  oldProvinceNames: string[];
};

const wardCache = new Map<string, WardLegacyInfo>();

/**
 * Tra cứu quận/huyện cũ & phường/xã cũ của một xã/phường mới.
 *
 * RÀO CHỐNG ĐỤNG MÃ TEST: chỉ trả kết quả khi CẢ `provinceCode` lẫn `wardCode`
 * khớp đúng tỉnh thật trong `ward-legacy-data.json` (vd fixture test tổng hợp
 * dùng `{ provinceCode: '15', code: '15001' }` sẽ KHÔNG đụng `'38'|'15001'` thật).
 */
export function getWardLegacyInfo(provinceCode: string | undefined, wardCode: string | undefined): WardLegacyInfo | null {
  if (!provinceCode || !wardCode) return null;
  const raw = RAW.w[wardCode];
  if (!raw || raw[0] !== provinceCode) return null;

  const cacheKey = `${provinceCode}|${wardCode}`;
  const cached = wardCache.get(cacheKey);
  if (cached) return cached;

  const coreDistrictIndices = raw[1];
  const sliverDistrictIndices = raw[2];
  const districtIndices = [...coreDistrictIndices, ...sliverDistrictIndices];
  const coreDistrictNames: string[] = [];
  const sliverDistrictNames: string[] = [];
  const districtNames: string[] = [];
  const oldProvinceNames: string[] = [];

  for (const idx of coreDistrictIndices) {
    const dist = LEGACY_DISTRICTS[idx];
    if (!dist) continue;
    if (!coreDistrictNames.includes(dist.name)) coreDistrictNames.push(dist.name);
    if (!districtNames.includes(dist.name)) districtNames.push(dist.name);
    if (dist.oldProvinceName && !oldProvinceNames.includes(dist.oldProvinceName)) {
      oldProvinceNames.push(dist.oldProvinceName);
    }
  }
  for (const idx of sliverDistrictIndices) {
    const dist = LEGACY_DISTRICTS[idx];
    if (!dist) continue;
    if (!sliverDistrictNames.includes(dist.name)) sliverDistrictNames.push(dist.name);
    if (!districtNames.includes(dist.name)) districtNames.push(dist.name);
    if (dist.oldProvinceName && !oldProvinceNames.includes(dist.oldProvinceName)) {
      oldProvinceNames.push(dist.oldProvinceName);
    }
  }

  const info: WardLegacyInfo = {
    coreDistrictIndices,
    sliverDistrictIndices,
    districtIndices,
    coreDistrictNames,
    sliverDistrictNames,
    districtNames,
    oldWardNames: raw[3],
    oldProvinceNames,
  };
  wardCache.set(cacheKey, info);
  return info;
}

/** Từ khoá bổ sung để Combobox / MultiSelectComboBox gõ được tên huyện cũ, xã cũ, Q1..Q12. */
export function wardComboboxKeywords(
  provinceCode: string | undefined,
  wardCode: string | undefined,
): string[] | undefined {
  const info = getWardLegacyInfo(provinceCode, wardCode);
  if (!info) return undefined;
  const out: string[] = [...info.districtNames, ...info.oldWardNames, ...info.oldProvinceNames];
  for (const distName of info.districtNames) {
    const numMatch = /^Quận\s+(\d+)$/i.exec(distName.trim());
    if (numMatch) {
      out.push(`q${numMatch[1]}`, `q.${numMatch[1]}`);
    }
  }
  return out;
}

/** Gợi ý ngắn hiện bên cạnh tên xã trong Combobox (ưu tiên quận/huyện lõi trước giáp ranh). */
export function wardComboboxHint(
  provinceCode: string | undefined,
  wardCode: string | undefined,
): string | undefined {
  const info = getWardLegacyInfo(provinceCode, wardCode);
  if (!info || info.districtNames.length === 0) return undefined;
  const primary = info.coreDistrictNames.length > 0 ? info.coreDistrictNames : info.districtNames;
  if (primary.length <= 2) {
    return `thuộc ${primary.join(', ')} cũ`;
  }
  return `thuộc ${primary[0]}, +${primary.length - 1} huyện cũ`;
}
