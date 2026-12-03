import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { describe, it, expect } from 'vitest';
import legacyRaw from './ward-legacy-data.json';
import {
  LEGACY_DISTRICTS,
  LEGACY_PROVINCES,
  getLegacyDistrictByCode,
  getLegacyProvinceByCode,
  getWardLegacyInfo,
} from './ward-legacy-lookup';
import { buildSearchIndex, searchTargets } from './ward-search';
import type { ProvinceOption, WardOption } from './types';

const BACKEND_GIS_WARDS = path.resolve(
  __dirname,
  '../../../vigo-backend/src/database/seeds/data/gis_wards.tsv.gz',
);

const VN_TONE_RE = /[\u0300\u0301\u0303\u0309\u0323]/;
function toneKey(raw: string): string {
  return raw
    .normalize('NFC')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((w) => {
      let tone = '';
      let base = '';
      for (const ch of w.normalize('NFD')) {
        if (VN_TONE_RE.test(ch)) tone = ch;
        else base += ch;
      }
      return `${base.normalize('NFC')}${tone}`;
    })
    .join(' ');
}

function loadFullVietnamDataset(): { provinces: ProvinceOption[]; wards: WardOption[] } | null {
  if (!fs.existsSync(BACKEND_GIS_WARDS)) return null;
  const tsv = zlib.gunzipSync(fs.readFileSync(BACKEND_GIS_WARDS)).toString('utf8');
  const provMap = new Map<string, string>();
  const wards: WardOption[] = [];
  for (const line of tsv.split('\n')) {
    if (!line.trim()) continue;
    const [code, name, provinceCode, provinceName] = line.split('\t', 4);
    if (!/^\d{5}$/.test(code ?? '')) continue;
    provMap.set(provinceCode, provinceName);
    wards.push({ code, name, provinceCode });
  }
  const provinces: ProvinceOption[] = [...provMap.entries()].map(([code, name]) => ({ code, name }));
  return { provinces, wards };
}

describe('ward-legacy-data.json — bất biến dữ liệu sạch trên toàn bộ 3.321 xã / 696 huyện cũ', () => {
  it('chuẩn NFC 100% (0 chuỗi NFD), đủ 34 tỉnh mới, 29 tỉnh cũ đã sáp nhập, 696 + 2 quận/huyện cũ, 3.321 xã', () => {
    const serialized = JSON.stringify(legacyRaw);
    expect(serialized).toBe(serialized.normalize('NFC'));
    expect(Object.keys(legacyRaw.p)).toHaveLength(34);
    expect(LEGACY_PROVINCES).toHaveLength(29);
    expect(LEGACY_DISTRICTS).toHaveLength(698);
    expect(Object.keys(legacyRaw.w)).toHaveLength(3321);
  });

  it('0/698 quận/huyện rỗng xã lõi; 0 nhãn tỉnh cũ giả (Thanh Hoá / Khánh Hoà); Quận Thanh Xuân, Vĩnh Tuy, Quận 2 & 9 chính xác', () => {
    const emptyCore = LEGACY_DISTRICTS.filter((d) => d.coreWardCodes.length === 0);
    expect(emptyCore).toEqual([]);

    const fakeOldLabels = LEGACY_DISTRICTS.filter(
      (d) => d.oldProvinceName !== '' && toneKey(d.oldProvinceName) === toneKey(d.newProvinceName),
    );
    expect(fakeOldLabels).toEqual([]);

    const tx = getLegacyDistrictByCode('009')!;
    expect(tx.name).toBe('Quận Thanh Xuân');
    expect(tx.coreWardCodes).toEqual(['00352', '00364', '00367']);
    expect(tx.sliverWardCodes).toEqual(['00175', '00322', '00637', '00643']);

    // Xã hoà Vĩnh Tuy (00283) là xã lõi của CẢ Hai Bà Trưng (007) lẫn Hoàng Mai (008).
    expect(getLegacyDistrictByCode('007')!.coreWardCodes).toContain('00283');
    expect(getLegacyDistrictByCode('008')!.coreWardCodes).toContain('00283');
    const vtInfo = getWardLegacyInfo('01', '00283')!;
    expect(vtInfo.coreDistrictNames.sort()).toEqual(['Quận Hai Bà Trưng', 'Quận Hoàng Mai']);
    expect(vtInfo.sliverDistrictNames).toEqual([]);

    // Quận 2 & Quận 9 (TP.HCM)
    expect(getLegacyDistrictByCode('HCM_Q2')?.coreWardCodes).toEqual(['27094', '27097', '27112']);
    expect(getLegacyDistrictByCode('HCM_Q9')?.coreWardCodes).toEqual(['26833', '26842', '26848', '26857', '26860']);

    // Tỉnh cũ Hải Dương (30) thuộc Hải Phòng mới (31), đủ 64 xã.
    const hd = getLegacyProvinceByCode('30')!;
    expect(hd.name).toBe('Hải Dương');
    expect(hd.newProvinceCode).toBe('31');
    expect(hd.wardCodes).toHaveLength(64);
  });
});

const fullDataset = loadFullVietnamDataset();
const describeFull = fullDataset ? describe : describe.skip;

describeFull('ward-search — hồi quy TOÀN BỘ 3.321 xã / 696 huyện cũ / 29 tỉnh cũ thật', () => {
  const index = fullDataset
    ? buildSearchIndex({ provinces: fullDataset.provinces, wards: fullDataset.wards, zones: [] })
    : [];

  it('xếp hạng xã lõi LUÔN đứng trên xã giáp ranh ở 100% (696/696) quận/huyện cũ', () => {
    const violations: string[] = [];
    for (const d of LEGACY_DISTRICTS) {
      if (d.sliverWardCodes.length === 0) continue;
      const coreSet = new Set(d.coreWardCodes);
      const sliverSet = new Set(d.sliverWardCodes);
      const query = d.isDuplicateName ? `${d.name} ${d.oldProvinceName || d.newProvinceName}` : d.name;
      const res = searchTargets(index, query, { max: 50, includeLegacyDistricts: false });
      const wardResults = res.results.filter(
        (t) =>
          t.kind === 'ward' &&
          t.endpoint.provinceCode === d.newProvinceCode &&
          (coreSet.has(t.endpoint.wardCode ?? '') || sliverSet.has(t.endpoint.wardCode ?? '')),
      );
      let seenSliver = false;
      for (const w of wardResults) {
        const code = w.endpoint.wardCode ?? '';
        const isSliver = sliverSet.has(code) && !coreSet.has(code);
        // Xã có tên CHÍNH trùng với tên quận (vd «Phường Thanh Xuân») luôn đứng đầu theo !subset, các xã còn lại
        // khớp qua tên quận cũ phải xếp lõi trước giáp ranh.
        if (isSliver) {
          seenSliver = true;
        } else if (seenSliver) {
          violations.push(`${d.code} ${d.name}: core ${code} (${w.title}) appeared after sliver`);
          break;
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('sortName không gộp y→i: «Yên Hoà» xếp sau «Thanh Xuân», «Ý Yên» xếp đúng chữ Y', () => {
    const tx = index.find((t) => t.key === 'ward|01|00367')!;
    const yh = index.find((t) => t.key === 'ward|01|00175')!;
    expect(tx.sortName).toBe('thanh xuan');
    expect(yh.sortName).toBe('yen hoa');
    expect(tx.sortName < yh.sortName).toBe(true);
  });

  it('khoanh vùng provinceAliases theo đúng tỉnh cũ của từng xã: chặn false positive «Hồng Bàng Hải Dương», «Vĩnh Yên Hoà Bình», «Sóc Trăng Hậu Giang»', () => {
    for (const bad of ['Hồng Bàng Hải Dương', 'Vĩnh Yên Hoà Bình', 'Sóc Trăng Hậu Giang', 'Phủ Lý Nam Định']) {
      const quick = searchTargets(index, bad);
      const picker = searchTargets(index, bad, { includeLegacyDistricts: true });
      expect({ bad, quickConfident: quick.confident, quickTop: quick.results[0]?.title }).toMatchObject({
        bad,
        quickConfident: false,
      });
      expect({ bad, pickerConfident: picker.confident }).toEqual({ bad, pickerConfident: false });
      expect(quick.results.map((r) => r.endpoint.wardCode)).not.toContain('11305'); // Hồng Bàng
      expect(quick.results.map((r) => r.endpoint.wardCode)).not.toContain('08710'); // Vĩnh Yên
      expect(quick.results.map((r) => r.endpoint.wardCode)).not.toContain('13285'); // Phủ Lý
    }

    // Các cặp ĐÚNG tỉnh cũ vẫn khớp chính xác và tự chọn được!
    const tk = searchTargets(index, 'Tứ Kỳ Hải Dương');
    expect(tk.results[0]?.endpoint.wardCode).toBe('11074');
    expect(tk.confident).toBe(true);

    const pl = searchTargets(index, 'Phủ Lý Hà Nam');
    expect(pl.results[0]?.endpoint.wardCode).toBe('13285');
    expect(pl.confident).toBe(true);
  });

  it('29 tỉnh cũ đã sáp nhập & Quận 2 / Quận 9 TP.HCM hiện rõ trong MacroPlacePicker', () => {
    for (const lp of LEGACY_PROVINCES) {
      const res = searchTargets(index, `Tỉnh ${lp.name}`, { includeLegacyDistricts: true });
      expect(res.results[0]?.kind, lp.name).toBe('legacy_province');
      expect(res.results[0]?.legacyProvince?.code, lp.name).toBe(lp.code);
      expect(res.results[0]?.legacyProvince?.wardCount, lp.name).toBe(lp.wardCodes.length);
    }

    for (const [q, code, wards] of [
      ['Quận 2', 'HCM_Q2', ['27094', '27097', '27112']],
      ['q2', 'HCM_Q2', ['27094', '27097', '27112']],
      ['Quận 9', 'HCM_Q9', ['26833', '26842', '26848', '26857', '26860']],
      ['q9', 'HCM_Q9', ['26833', '26842', '26848', '26857', '26860']],
    ] as const) {
      const picker = searchTargets(index, q, { includeLegacyDistricts: true });
      expect(picker.results[0]?.kind, q).toBe('legacy_district');
      expect(picker.results[0]?.legacyDistrict?.code, q).toBe(code);
      expect(picker.confident, q).toBe(true);

      const quick = searchTargets(index, q);
      expect(quick.results.map((r) => r.endpoint.wardCode).sort(), q).toEqual([...wards].sort());
    }
  });

  it('WardQuickAdd (includeLegacyDistricts=false): «TP Vinh» & «TP Thanh Hóa» không bị ghi đè thành «Cả tỉnh»; «Hải Dương» không confident=true cho 1 phường', () => {
    const vinh = searchTargets(index, 'TP Vinh');
    expect(vinh.results.length).toBeGreaterThanOrEqual(6);
    expect(vinh.results.slice(0, 6).every((r) => r.kind === 'ward' && r.endpoint.provinceCode === '40')).toBe(true);
    expect(vinh.results.some((r) => r.kind === 'province')).toBe(false);
    expect(vinh.confident).toBe(false);

    const th = searchTargets(index, 'TP Thanh Hóa');
    expect(th.results.length).toBeGreaterThanOrEqual(5);
    expect(th.results.every((r) => r.kind === 'ward' && r.endpoint.provinceCode === '38')).toBe(true);
    expect(th.results.some((r) => r.kind === 'province')).toBe(false);
    expect(th.confident).toBe(false);

    const hd = searchTargets(index, 'Hải Dương');
    expect(hd.confident).toBe(false);
    const phd = searchTargets(index, 'Phường Hải Dương');
    expect(phd.results[0]?.endpoint.wardCode).toBe('10525');
    expect(phd.results[0]?.title).toBe('Hải Dương');
    expect(phd.confident).toBe(true);
  });

  it('tiền tố + tách tỉnh: «Huyện Thạnh Hóa» không kéo 22 huyện Thanh Hoá; «Phường Cầu Giấy» chỉ 1 phường; «Phường Hà Nội» rỗng; «Đặc khu Cô Tô» chỉ Quảng Ninh', () => {
    const th = searchTargets(index, 'Huyện Thạnh Hóa', { includeLegacyDistricts: true });
    expect(th.results[0]?.kind).toBe('legacy_district');
    expect(th.results[0]?.title).toBe('Huyện Thạnh Hóa');
    expect(th.results.some((r) => r.endpoint.provinceCode === '38')).toBe(false);

    const pcg = searchTargets(index, 'Phường Cầu Giấy', { includeLegacyDistricts: true });
    expect(pcg.results.map((r) => r.endpoint.wardCode)).toEqual(['00166']);
    expect(pcg.confident).toBe(true);

    expect(searchTargets(index, 'Phường Hà Nội', { includeLegacyDistricts: true }).results).toEqual([]);
    expect(searchTargets(index, 'Phường Hà Nội').results).toEqual([]);

    const coto = searchTargets(index, 'Đặc khu Cô Tô', { includeLegacyDistricts: true });
    expect(coto.results.map((r) => r.endpoint.wardCode)).toEqual(['07192']);
    expect(coto.confident).toBe(true);
  });

  it('viết tắt TP/TX/Q./H. giữ nguyên dấu thanh cho 100% quận/huyện có dấu (TP Vĩnh Long/Hải Dương/Vũng Tàu/Cao Bằng, TX Hoàng Mai, Q. Ba Đình), số 0 đầu, Đặc khu, tên Tây Nguyên & «phuong dong»/«tinh hoa»', () => {
    // 1. Các TP/TX/Q./H. có thanh điệu trên chữ kết thúc bằng phụ âm không bị mất dấu thanh ở WardQuickAdd hay MacroPlacePicker.
    for (const [q, expectedProv] of [
      ['TP Vĩnh Long', '86'],
      ['TP Hải Dương', '31'],
      ['TP Vũng Tàu', '79'],
      ['TP Cao Bằng', '04'],
      ['TX Hoàng Mai', '40'],
      ['Q. Ba Đình', '01'],
      ['Q. Hoàng Mai', '01'],
      ['H. Đồng Văn', '08'],
    ] as const) {
      const picker = searchTargets(index, q, { includeLegacyDistricts: true });
      expect(picker.results[0]?.kind, q).toBe('legacy_district');
      expect(picker.confident, q).toBe(true);
      const quick = searchTargets(index, q);
      expect(quick.results.length, q).toBeGreaterThanOrEqual(3);
      expect(quick.results.some((r) => r.kind === 'province'), q).toBe(false);
      expect(quick.results.every((r) => r.kind === 'ward' && r.endpoint.provinceCode === expectedProv), q).toBe(true);
    }

    // 2. Số 0 đứng đầu ở quận số / phường số.
    for (const q of ['Quận 01', 'Q01', 'Q.01']) {
      const res = searchTargets(index, q, { includeLegacyDistricts: true });
      expect(res.results[0]?.legacyDistrict?.code, q).toBe('760');
      expect(res.confident, q).toBe(true);
    }
    expect(searchTargets(index, 'Quận 02', { includeLegacyDistricts: true }).results[0]?.legacyDistrict?.code).toBe('HCM_Q2');
    expect(searchTargets(index, 'Quận 09', { includeLegacyDistricts: true }).results[0]?.legacyDistrict?.code).toBe('HCM_Q9');
    expect(searchTargets(index, 'Phường 01').total).toBe(searchTargets(index, 'Phường 1').total);
    expect(searchTargets(index, 'P01').total).toBe(searchTargets(index, 'P1').total);

    // 3. Gõ đúng «Đặc khu» trả đủ 13 Đặc khu.
    const dk = searchTargets(index, 'Đặc khu', { includeLegacyDistricts: true });
    expect(dk.total).toBe(13);
    expect(dk.confident).toBe(false);

    // 4. Không dấu trùng tên xã cũ bắt đầu bằng "phuong"/"tinh" không bị cướp bởi PREFIX_RULES.
    expect(searchTargets(index, 'phuong dong').results[0]?.endpoint.wardCode).toBe('06832');
    expect(searchTargets(index, 'tinh hoa').results[0]?.endpoint.wardCode).toBe('21109');

    // 5. Tên Tây Nguyên gõ bỏ dấu nháy đơn.
    expect(searchTargets(index, 'Đắk RLấp', { includeLegacyDistricts: true }).results[0]?.legacyDistrict?.code).toBe('666');
    expect(searchTargets(index, 'Cư Mgar', { includeLegacyDistricts: true }).results.some((r) => r.legacyDistrict?.code === '648')).toBe(true);
    expect(searchTargets(index, 'Ea Hleo', { includeLegacyDistricts: true }).results.some((r) => r.legacyDistrict?.code === '645')).toBe(true);
    expect(searchTargets(index, 'MĐrắk', { includeLegacyDistricts: true }).results.some((r) => r.legacyDistrict?.code === '652')).toBe(true);
  });
});
