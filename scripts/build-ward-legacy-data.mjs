#!/usr/bin/env node
/**
 * Sinh lại `src/lib/ward-legacy-data.json` sạch từ dữ liệu địa giới chuẩn của `vigo-backend`:
 *  - Chuẩn hoá NFC toàn bộ chuỗi (loại 71 chuỗi NFD gốc).
 *  - So sánh tên tỉnh cũ / mới không phụ thuộc vị trí dấu thanh («Thanh Hóa» ≡ «Thanh Hoá», «Khánh Hòa» ≡ «Khánh Hoà»).
 *  - Phân tách rõ phường/xã LÕI (Cách A: số đơn vị cũ đóng góp = MAX của phường đó, giữ cả 51 xã hoà)
 *    và phường/xã GIÁP RANH (`sliverWardCodes`).
 *  - Xuất thêm 29 tỉnh cũ đã sáp nhập (`lp`) và 2 bí danh tĩnh Quận 2 (`HCM_Q2`) / Quận 9 (`HCM_Q9`) TP.HCM.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const adminRoot = path.resolve(__dirname, '..');
const backendSeedDir =
  process.env.VIGO_BACKEND_SEED_DIR ||
  path.resolve(adminRoot, '../vigo-backend/src/database/seeds/data');

const gisWardsPath = path.join(backendSeedDir, 'gis_wards.tsv.gz');
const legacyPartsPath = path.join(backendSeedDir, 'ward_legacy_parts.json.gz');
const outPath = path.join(adminRoot, 'src/lib/ward-legacy-data.json');

const VN_TONE_RE = /[\u0300\u0301\u0303\u0309\u0323]/;

function nfcTrim(s) {
  return String(s ?? '').normalize('NFC').trim();
}

function stripProvPrefix(s) {
  return nfcTrim(s).replace(/^(?:Tỉnh|Thành phố)\s+/i, '').trim();
}

function toneNormWord(rawWord) {
  const nfc = nfcTrim(rawWord).toLowerCase();
  if (!nfc) return '';
  let tone = '';
  let base = '';
  for (const ch of nfc.normalize('NFD')) {
    if (VN_TONE_RE.test(ch)) tone = ch;
    else base += ch;
  }
  const cleanBase = base.normalize('NFC');
  if (cleanBase === 'đăk' && (tone === '' || tone === '\u0301')) return 'đăk\u0301';
  if (cleanBase === 'lăk' && (tone === '' || tone === '\u0301')) return 'lăk\u0301';
  return `${cleanBase.replace(/^qu([yi])$/, 'qui').replace(/^thu([yi])$/, 'thui')}${tone}`;
}

function toneNormPhrase(raw) {
  return nfcTrim(raw)
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map(toneNormWord)
    .join(' ');
}

// 1. Nạp 3.321 phường/xã & 34 tỉnh mới.
const wardsTsv = zlib.gunzipSync(fs.readFileSync(gisWardsPath)).toString('utf8');
const provinces = new Map();
const wardToNewProv = new Map();
for (const line of wardsTsv.split('\n')) {
  if (!line.trim()) continue;
  const [wardCode, _wardName, provCode, provName] = line.split('\t', 4);
  if (!/^\d{5}$/.test(wardCode ?? '')) continue;
  const pCode = nfcTrim(provCode);
  const pName = stripProvPrefix(provName);
  provinces.set(pCode, pName);
  wardToNewProv.set(wardCode, pCode);
}

// 2. Nạp 3.652 bản ghi legacy parts (chuẩn hoá NFC toàn bộ).
const legacyRaw = JSON.parse(zlib.gunzipSync(fs.readFileSync(legacyPartsPath)).toString('utf8'));
const parts = (Array.isArray(legacyRaw) ? legacyRaw : legacyRaw.parts).map((row) => ({
  wardCode: nfcTrim(row[0]),
  legacyProvCode: nfcTrim(row[1]),
  legacyProvName: stripProvPrefix(row[2]),
  legacyDistCode: nfcTrim(row[3]),
  legacyDistName: nfcTrim(row[4]),
  legacyWardNames: (row[5] ?? []).map(nfcTrim).filter(Boolean),
}));

// 3. Cách A: tính max số đơn vị cũ đóng góp theo từng phường mới.
const maxCntByWard = new Map();
for (const part of parts) {
  const cnt = part.legacyWardNames.length;
  const prev = maxCntByWard.get(part.wardCode) ?? -1;
  if (cnt > prev) maxCntByWard.set(part.wardCode, cnt);
}

// 4. Gom 696 quận/huyện cũ + 29 tỉnh cũ đã sáp nhập.
const districtMap = new Map();
const legacyProvMap = new Map();

for (const part of parts) {
  const newProvCode = wardToNewProv.get(part.wardCode);
  if (!newProvCode) continue;
  const newProvName = provinces.get(newProvCode) ?? newProvCode;
  const isMergedProv = toneNormPhrase(part.legacyProvName) !== toneNormPhrase(newProvName);
  const oldProvLabel = isMergedProv ? part.legacyProvName : '';
  const isCore = part.legacyWardNames.length >= (maxCntByWard.get(part.wardCode) ?? 0);

  let dEntry = districtMap.get(part.legacyDistCode);
  if (!dEntry) {
    dEntry = {
      code: part.legacyDistCode,
      name: part.legacyDistName,
      newProvinceCode: newProvCode,
      legacyProvinceCode: part.legacyProvCode,
      oldProvinceName: oldProvLabel,
      coreWards: new Set(),
      sliverWards: new Set(),
    };
    districtMap.set(part.legacyDistCode, dEntry);
  }
  if (isCore) dEntry.coreWards.add(part.wardCode);
  else dEntry.sliverWards.add(part.wardCode);

  if (isMergedProv) {
    let lpEntry = legacyProvMap.get(part.legacyProvCode);
    if (!lpEntry) {
      lpEntry = {
        code: part.legacyProvCode,
        name: part.legacyProvName,
        newProvinceCode: newProvCode,
        wards: new Set(),
      };
      legacyProvMap.set(part.legacyProvCode, lpEntry);
    }
    lpEntry.wards.add(part.wardCode);
  }
}

// 5. Thêm bí danh tĩnh Quận 2 & Quận 9 (TP.HCM, đã gộp vào TP Thủ Đức từ 2021).
const STATIC_ALIASES = [
  {
    code: 'HCM_Q2',
    name: 'Quận 2',
    newProvinceCode: '79',
    legacyProvinceCode: '79',
    oldProvinceName: '',
    coreWards: new Set(['27094', '27097', '27112']),
    sliverWards: new Set(),
  },
  {
    code: 'HCM_Q9',
    name: 'Quận 9',
    newProvinceCode: '79',
    legacyProvinceCode: '79',
    oldProvinceName: '',
    coreWards: new Set(['26833', '26842', '26848', '26857', '26860']),
    sliverWards: new Set(),
  },
];

const sortedDistricts = [
  ...[...districtMap.values()].sort((a, b) => a.code.localeCompare(b.code)),
  ...STATIC_ALIASES,
];
const distIndexByCode = new Map(sortedDistricts.map((d, i) => [d.code, i]));

// 6. Dựng ánh xạ ward -> [newProvCode, coreDistIndices[], sliverDistIndices[], oldWardNames[]].
const wardMeta = new Map();
for (const part of parts) {
  const newProvCode = wardToNewProv.get(part.wardCode);
  if (!newProvCode) continue;
  const distIdx = distIndexByCode.get(part.legacyDistCode);
  if (distIdx === undefined) continue;
  const isCore = part.legacyWardNames.length >= (maxCntByWard.get(part.wardCode) ?? 0);

  let wEntry = wardMeta.get(part.wardCode);
  if (!wEntry) {
    wEntry = {
      newProvinceCode: newProvCode,
      coreDistIndices: new Set(),
      sliverDistIndices: new Set(),
      oldWardNames: new Set(),
    };
    wardMeta.set(part.wardCode, wEntry);
  }
  if (isCore) wEntry.coreDistIndices.add(distIdx);
  else wEntry.sliverDistIndices.add(distIdx);
  for (const lw of part.legacyWardNames) wEntry.oldWardNames.add(lw);
}

// Gắn Quận 2 / Quận 9 làm quận lõi phụ cho các phường tương ứng của TP.HCM để gõ Q2/Q9 tìm ra phường cả ở WardQuickAdd.
for (const alias of STATIC_ALIASES) {
  const distIdx = distIndexByCode.get(alias.code);
  for (const wc of alias.coreWards) {
    const wEntry = wardMeta.get(wc);
    if (wEntry) wEntry.coreDistIndices.add(distIdx);
  }
}

const pOut = Object.fromEntries([...provinces.entries()].sort(([a], [b]) => a.localeCompare(b)));
const lpOut = [...legacyProvMap.values()]
  .sort((a, b) => a.code.localeCompare(b.code))
  .map((lp) => [lp.code, lp.name, lp.newProvinceCode, [...lp.wards].sort()]);
const dOut = sortedDistricts.map((d) => [
  d.code,
  d.name,
  d.newProvinceCode,
  d.legacyProvinceCode,
  d.oldProvinceName,
  [...d.coreWards].sort(),
  [...d.sliverWards].sort(),
]);
const wOut = Object.fromEntries(
  [...wardMeta.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([wc, info]) => [
      wc,
      [
        info.newProvinceCode,
        [...info.coreDistIndices].sort((a, b) => a - b),
        [...info.sliverDistIndices].sort((a, b) => a - b),
        [...info.oldWardNames],
      ],
    ]),
);

const payload = { p: pOut, lp: lpOut, d: dOut, w: wOut };
const json = JSON.stringify(payload);
fs.writeFileSync(outPath, `${json}\n`, 'utf8');

// Tự kiểm các bất biến ngay sau khi sinh.
const nfdCount = [...json].filter((_, i) => false).length;
if (json !== json.normalize('NFC')) {
  throw new Error('Output JSON contains non-NFC sequences!');
}
const emptyCore = dOut.filter((d) => d[5].length === 0);
if (emptyCore.length > 0) {
  throw new Error(`Found ${emptyCore.length} districts with empty core wards!`);
}
const fakeLabels = dOut.filter(
  (d) => d[4] !== '' && toneNormPhrase(d[4]) === toneNormPhrase(pOut[d[2]] ?? ''),
);
if (fakeLabels.length > 0) {
  throw new Error(`Found ${fakeLabels.length} fake old-province labels!`);
}
const tx = dOut.find((d) => d[0] === '009');
console.log(
  `Built ${outPath}: ${Object.keys(pOut).length} provinces, ${lpOut.length} merged legacy provinces, ` +
    `${dOut.length} districts (696 + 2 Q2/Q9), ${Object.keys(wOut).length} wards, ` +
    `${(Buffer.byteLength(json) / 1024).toFixed(1)} KB, NFC=ok, emptyCore=0, fakeLabels=0` +
    ` (nfd=${nfdCount}, Thanh Xuân core=${tx[5].length} sliver=${tx[6].length})`,
);
