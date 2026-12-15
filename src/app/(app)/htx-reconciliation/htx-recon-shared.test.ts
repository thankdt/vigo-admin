import { describe, it, expect } from 'vitest';
import { expandHtxRow, HTX_LEAF_COLS, buildHtxExportHeader, type HtxFinancials } from './htx-recon-shared';

// The worked example from the spec sheet (cột 8…26):
//   giá cước trước VAT của khách = 240.000, VAT 8% = 19.200 → khách trả 259.200.
//   phí nền tảng GỘP = 48.000 (gồm khuyến mại 20.000) → thực thu = 28.000
//   = htxCommission 7.000 + vigoCommission 21.000.
// → cước vận tải HTX (8) = 240.000 − 48.000 = 192.000, VAT 8% (9) = 15.360;
//   phí APP trước VAT (10) = 48.000, VAT 8% (11) = 3.840.
const SAMPLE: HtxFinancials = {
  grossRevenue: 259200, // priceBeforeVat + totalVat
  totalVat: 19200, // 8% × 240.000
  htxCommission: 7000, // 20 — tỉ lệ riêng mỗi HTX (KHÔNG hardcode)
  htxVatRemit: 15360, // dùng để suy ra Thuế TNCN
  htxTotalReceived: 25540, // 7000 + 15360 + 3180
  vigoCommission: 21000, // 24
  vigoVatRemit: 3840,
  platformFeeGross: 48000, // 14 (gồm khuyến mại)
  km: 20000, // 15
};

describe('expandHtxRow', () => {
  it('derives every reconciliation column from the API fields (matches the spec sample)', () => {
    const r = expandHtxRow(SAMPLE);
    // Khối cột đầu — tách giá cước trước VAT thành cước vận tải HTX + phí APP, mỗi phần VAT 8%.
    expect(r.htxFareBeforeVat).toBe(192000); // 8 = priceBeforeVat − phí nền tảng gộp
    expect(r.htxFareVat).toBe(15360); // 9 = 8% × 8
    expect(r.appFeeBeforeVat).toBe(48000); // 10 = phí nền tảng gộp
    expect(r.appFeeVat).toBe(3840); // 11 = 8% × 10
    expect(r.customerTotal).toBe(259200); // 12 = 8+9+10+11
    // Nhóm Tài xế
    expect(r.driverIncome).toBe(212000); // 13 = 8 + 15
    expect(r.platformFeeGross).toBe(48000); // 14
    expect(r.km).toBe(20000); // 15
    expect(r.platformFee).toBe(28000); // 16 = 14 − 15
    expect(r.driverPit).toBe(3180); // 17 = 13 × 1,5%
    expect(r.driverDeductTotal).toBe(31180); // 18 = 16 + 17
    expect(r.driverNet).toBe(208820); // 19 = (8+10) − 18
    // Nhóm HTX, ĐVCCX
    expect(r.htxFee).toBe(7000); // 20
    expect(r.htxVat).toBe(15360); // 21 = 9
    expect(r.htxPit).toBe(3180); // 22 = 17
    expect(r.htxTotal).toBe(25540); // 23 = 20+21+22
    // Nhóm VIGO
    expect(r.vigoFee).toBe(21000); // 24
    expect(r.vigoVat).toBe(3840); // 25 = 11
    expect(r.vigoTotal).toBe(24840); // 26 = 24+25
  });

  it('balances: 4 cột đầu cộng lại = tổng khách trả', () => {
    const r = expandHtxRow(SAMPLE);
    expect(r.htxFareBeforeVat + r.htxFareVat + r.appFeeBeforeVat + r.appFeeVat).toBe(r.customerTotal);
  });

  it('balances: customer total = driver net + HTX total + VIGO total', () => {
    const r = expandHtxRow(SAMPLE);
    expect(r.driverNet + r.htxTotal + r.vigoTotal).toBe(r.customerTotal);
  });

  it('balances for an arbitrary (aggregated) row too', () => {
    // Two sample trips summed — the linear identities must still tie out.
    const agg: HtxFinancials = {
      grossRevenue: 259200 * 2,
      totalVat: 19200 * 2,
      htxCommission: 7000 * 2,
      htxVatRemit: 15360 * 2,
      htxTotalReceived: 25540 * 2,
      vigoCommission: 21000 * 2,
      vigoVatRemit: 3840 * 2,
      platformFeeGross: 48000 * 2,
      km: 20000 * 2,
    };
    const r = expandHtxRow(agg);
    expect(r.driverNet + r.htxTotal + r.vigoTotal).toBe(r.customerTotal);
    expect(r.htxFareBeforeVat).toBe(384000);
    expect(r.customerTotal).toBe(518400);
  });
});

describe('expandHtxRow — vigoCommission âm (tài team hưởng mức riêng thấp)', () => {
  // Ca gốc từ spec §4.5: chuyến 1.000.000đ (trước VAT), VAT 80.000đ, tài
  // thuộc HTX 5%, hưởng mức riêng 0% (không khuyến mãi):
  //   trừ ví tài xế = 0, HTX nhận (hoa hồng) = 50.000, VIGO (hoa hồng) = −50.000,
  //   VAT VIGO nộp = 0, VAT HTX nộp = 80.000, thuế TNCN nộp hộ = 15.000,
  //   tài xế cầm về = 985.000.
  // (docs/superpowers/specs/2026-08-14-driver-team-commission-design.md §4.5)
  //
  // CỐ Ý không dùng ca test kiểu `customerTotal === grossRevenue`: đó là đồng
  // nhất thức theo cấu tạo (htxFareBeforeVat + appFeeBeforeVat luôn cộng lại
  // = priceBeforeVat), luôn xanh bất kể mức hoa hồng — không bảo vệ được gì.
  // Test dưới đây gắn với SỐ CỤ THỂ từ ví dụ đã chốt trong spec.
  const ZERO_PERCENT_NO_PROMO: HtxFinancials = {
    grossRevenue: 1_080_000, // 1.000.000 + VAT 80.000
    totalVat: 80_000,
    htxCommission: 50_000, // y hệt mức chung — không phụ thuộc mức riêng của tài
    htxVatRemit: 80_000, // r = 0 ⇒ VIGO kê 0đ, HTX kê hộ toàn bộ VAT
    htxTotalReceived: 145_000, // 50.000 + 80.000 + 15.000 (thuế TNCN)
    vigoCommission: -50_000, // ÂM: platformFee (=0, tài 0% không khuyến mãi) − htxCommission
    vigoVatRemit: 0,
    platformFeeGross: 0, // tài 0% ⇒ trừ ví tài xế = 0
    km: 0, // không khuyến mãi
  };

  it('driverNet khớp đúng "tài xế cầm về" trong spec; driverNet/driverIncome vẫn đọc được và KHÔNG vượt cước (không khuyến mãi)', () => {
    const r = expandHtxRow(ZERO_PERCENT_NO_PROMO);
    expect(r.platformFee).toBe(0); // 16 = htxCommission + vigoCommission = 50.000 − 50.000
    expect(Number.isFinite(r.driverIncome)).toBe(true);
    expect(Number.isFinite(r.driverNet)).toBe(true);
    expect(r.driverIncome).toBe(1_000_000); // 13 = priceBeforeVat − platformFee(0)
    expect(r.driverNet).toBe(985_000); // == "tài xế cầm về" trong spec §4.5
    // "không vượt cước": khi platformFee chỉ chạm biên 0 (chưa thực sự âm),
    // driverIncome/driverNet vẫn nằm trong cước trước VAT, không vượt.
    expect(r.driverIncome).toBeLessThanOrEqual(r.priceBeforeVat);
    expect(r.driverNet).toBeLessThanOrEqual(r.priceBeforeVat);
    // Vẫn cân đối 3 bên (không phải test duy nhất — chỉ là một ràng buộc phụ).
    expect(r.driverNet + r.htxTotal + r.vigoTotal).toBe(r.customerTotal);
  });

  it('platformFee thực sự ÂM khi tài 0% CỘNG khuyến mãi ⇒ driverIncome được phép lớn hơn cước, driverNet vẫn đọc được và cân đối', () => {
    // Cùng chuyến trên nhưng có thêm khuyến mãi nền tảng tài trợ 10.000đ —
    // theo spec §4.6: platformFee = htxCommission + vigoCommission ÂM khi tài
    // 0% VÀ có bất kỳ khuyến mãi nào (không còn dừng ở biên 0 như ca trên).
    const withPromo: HtxFinancials = {
      ...ZERO_PERCENT_NO_PROMO,
      vigoCommission: -60_000, // âm SÂU hơn để platformFeeGross(0) − km(10.000) = htxCommission + vigoCommission
      km: 10_000,
    };
    const r = expandHtxRow(withPromo);
    expect(r.platformFee).toBe(-10_000); // âm thật, không chỉ chạm biên 0
    expect(Number.isFinite(r.driverIncome)).toBe(true);
    expect(Number.isFinite(r.driverNet)).toBe(true);
    // §4.6: "driverIncome có thể lớn hơn cước" — đây là ca đó, KHÔNG phải bug.
    expect(r.driverIncome).toBe(1_010_000);
    expect(r.driverIncome).toBeGreaterThan(r.priceBeforeVat);
    // driverNet vẫn đọc được và vẫn bị chặn bởi tổng tiền của chuyến (không
    // "nổ" ra một số vô nghĩa lớn hơn cả những gì khách + VIGO bỏ vào).
    expect(r.driverNet).toBe(995_000);
    expect(r.driverNet).toBeLessThanOrEqual(r.customerTotal);
    expect(r.driverNet + r.htxTotal + r.vigoTotal).toBe(r.customerTotal);
  });
});

describe('expandHtxRow — P0 #2: COMMISSION_OFFSET & LEGACY_BONUS dùng VAT thực kê backend, không bao giờ âm 4 cột VAT', () => {
  it('chuyến 5% KM 30k (cước 200k, khách trả 183.600đ): dùng đúng VAT thực kê backend (12.920 / 680) và tách cước trước VAT khớp 100%', () => {
    const prod5Voucher30k: HtxFinancials = {
      grossRevenue: 183_600,
      totalVat: 13_600,
      htxCommission: 10_000,
      htxVatRemit: 12_920,
      htxTotalReceived: 25_770, // 10.000 + 12.920 + 2.850
      vigoCommission: -30_000,
      vigoVatRemit: 680,
      platformFeeGross: 10_000,
      km: 30_000,
    };
    const r = expandHtxRow(prod5Voucher30k);

    expect(r.htxFareBeforeVat).toBe(161_500); // 170.000 × 95%
    expect(r.htxFareVat).toBe(12_920);        // = htxVatRemit từ backend
    expect(r.appFeeBeforeVat).toBe(8_500);    // 170.000 × 5%
    expect(r.appFeeVat).toBe(680);            // = vigoVatRemit từ backend
    expect(r.htxFareBeforeVat + r.htxFareVat + r.appFeeBeforeVat + r.appFeeVat).toBe(183_600);
    expect(r.customerTotal).toBe(183_600);
    expect(r.platformFee).toBe(-20_000);
    expect(r.driverIncome).toBe(190_000);
    expect(r.driverPit).toBe(2_850);
    expect(r.driverNet).toBe(187_150);
    expect(r.htxTotal).toBe(25_770);          // khớp 100% htxTotalReceived từ backend
    expect(r.vigoTotal).toBe(-29_320);        // -30.000 + 680
    expect(r.driverNet + r.htxTotal + r.vigoTotal).toBe(183_600);
  });

  it('chuyến voucher 100% (cước 200k, KM 200k, grossRevenue = 0, totalVat = 0): 4 cột tách VAT đều = 0 (KHÔNG âm), cân đối 3 bên = 0', () => {
    const freeVoucher: HtxFinancials = {
      grossRevenue: 0,
      totalVat: 0,
      htxCommission: 10_000,
      htxVatRemit: 0,
      htxTotalReceived: 12_850, // 10.000 + 0 + 2.850
      vigoCommission: -200_000,
      vigoVatRemit: 0,
      platformFeeGross: 10_000,
      km: 200_000,
    };
    const r = expandHtxRow(freeVoucher);

    expect(r.htxFareBeforeVat).toBe(0);
    expect(r.htxFareVat).toBe(0);
    expect(r.appFeeBeforeVat).toBe(0);
    expect(r.appFeeVat).toBe(0);
    expect(r.customerTotal).toBe(0);
    expect(r.platformFee).toBe(-190_000);
    expect(r.driverIncome).toBe(190_000);
    expect(r.driverPit).toBe(2_850);
    expect(r.driverNet).toBe(187_150);
    expect(r.htxTotal).toBe(12_850);
    expect(r.vigoTotal).toBe(-200_000);
    expect(r.driverNet + r.htxTotal + r.vigoTotal).toBe(0);
  });

  it('chuyến LEGACY_BONUS có driverDiscountBonus = 0 (km = 0): platformFeeGross − km === platformFee, 4 cột VAT khớp backend', () => {
    const legacyZeroBonus: HtxFinancials = {
      grossRevenue: 183_600,
      totalVat: 13_600,
      htxCommission: 8_500,
      htxVatRemit: 10_880,
      htxTotalReceived: 21_420, // 8.500 + 10.880 + 2.040
      vigoCommission: 25_500,
      vigoVatRemit: 2_720,
      platformFeeGross: 34_000,
      km: 0,
    };
    const r = expandHtxRow(legacyZeroBonus);

    expect(r.htxFareBeforeVat).toBe(136_000);
    expect(r.htxFareVat).toBe(10_880);
    expect(r.appFeeBeforeVat).toBe(34_000);
    expect(r.appFeeVat).toBe(2_720);
    expect(r.platformFee).toBe(34_000);
    expect(r.platformFeeGross - r.km).toBe(r.platformFee);
    expect(r.htxTotal).toBe(21_420);
    expect(r.vigoTotal).toBe(28_220);
    expect(r.driverNet + r.htxTotal + r.vigoTotal).toBe(183_600);
  });

  it('gộp nhiều chuyến hỗn hợp trong cùng 1 HTX (5% KM 30k + voucher 100% + LEGACY_BONUS km=0 + tài 0% + tài 20%): 4 cột VAT không âm, tổng dòng TỔNG khớp 100% tổng các dòng lẻ cho cả 19 cột Excel', () => {
    const trips: HtxFinancials[] = [
      // 1) COMMISSION_OFFSET 5% KM 30k
      {
        grossRevenue: 183_600,
        totalVat: 13_600,
        htxCommission: 10_000,
        htxVatRemit: 12_920,
        htxTotalReceived: 25_770,
        vigoCommission: -30_000,
        vigoVatRemit: 680,
        platformFeeGross: 10_000,
        km: 30_000,
      },
      // 2) COMMISSION_OFFSET voucher 100% (KM 200k)
      {
        grossRevenue: 0,
        totalVat: 0,
        htxCommission: 10_000,
        htxVatRemit: 0,
        htxTotalReceived: 12_850,
        vigoCommission: -200_000,
        vigoVatRemit: 0,
        platformFeeGross: 10_000,
        km: 200_000,
      },
      // 3) LEGACY_BONUS driverDiscountBonus = 0
      {
        grossRevenue: 183_600,
        totalVat: 13_600,
        htxCommission: 8_500,
        htxVatRemit: 10_880,
        htxTotalReceived: 21_420,
        vigoCommission: 25_500,
        vigoVatRemit: 2_720,
        platformFeeGross: 34_000,
        km: 0,
      },
      // 4) Tài ưu đãi 0% (không KM)
      {
        grossRevenue: 1_080_000,
        totalVat: 80_000,
        htxCommission: 50_000,
        htxVatRemit: 80_000,
        htxTotalReceived: 145_000,
        vigoCommission: -50_000,
        vigoVatRemit: 0,
        platformFeeGross: 0,
        km: 0,
      },
    ];

    const totals: HtxFinancials = trips.reduce(
      (acc, t) => ({
        grossRevenue: acc.grossRevenue + t.grossRevenue,
        totalVat: acc.totalVat + t.totalVat,
        htxCommission: acc.htxCommission + t.htxCommission,
        htxVatRemit: acc.htxVatRemit + t.htxVatRemit,
        htxTotalReceived: acc.htxTotalReceived + t.htxTotalReceived,
        vigoCommission: acc.vigoCommission + t.vigoCommission,
        vigoVatRemit: acc.vigoVatRemit + t.vigoVatRemit,
        platformFeeGross: acc.platformFeeGross + t.platformFeeGross,
        km: acc.km + t.km,
      }),
      {
        grossRevenue: 0,
        totalVat: 0,
        htxCommission: 0,
        htxVatRemit: 0,
        htxTotalReceived: 0,
        vigoCommission: 0,
        vigoVatRemit: 0,
        platformFeeGross: 0,
        km: 0,
      },
    );

    const expandedTrips = trips.map(expandHtxRow);
    const expandedTotals = expandHtxRow(totals);

    // Không cột nào trong 4 cột tách VAT bị âm (cả từng chuyến lẫn dòng TỔNG)
    for (const row of [...expandedTrips, expandedTotals]) {
      expect(row.htxFareBeforeVat).toBeGreaterThanOrEqual(0);
      expect(row.htxFareVat).toBeGreaterThanOrEqual(0);
      expect(row.appFeeBeforeVat).toBeGreaterThanOrEqual(0);
      expect(row.appFeeVat).toBeGreaterThanOrEqual(0);
      expect(row.htxFareBeforeVat + row.htxFareVat + row.appFeeBeforeVat + row.appFeeVat).toBe(row.customerTotal);
      expect(row.driverNet + row.htxTotal + row.vigoTotal).toBe(row.customerTotal);
    }

    // Toàn bộ 19 cột Excel của dòng TỔNG khớp chính xác tổng từng cột các chuyến lẻ
    for (const col of HTX_LEAF_COLS) {
      const sumOfTrips = expandedTrips.reduce((s, r) => s + r[col.key], 0);
      expect(expandedTotals[col.key]).toBe(sumOfTrips);
    }
  });
});

describe('HTX_LEAF_COLS', () => {
  it('lists the 19 leaf columns in spec order with the right groups', () => {
    expect(HTX_LEAF_COLS.map((c) => c.key)).toEqual([
      'htxFareBeforeVat', 'htxFareVat', 'appFeeBeforeVat', 'appFeeVat', 'customerTotal',
      'driverIncome', 'platformFeeGross', 'km', 'platformFee', 'driverPit', 'driverDeductTotal', 'driverNet',
      'htxFee', 'htxVat', 'htxPit', 'htxTotal',
      'vigoFee', 'vigoVat', 'vigoTotal',
    ]);
    // First five are ungrouped; the rest carry their section group.
    expect(HTX_LEAF_COLS.filter((c) => !c.group)).toHaveLength(5);
    expect(HTX_LEAF_COLS.filter((c) => c.group === 'Tài xế')).toHaveLength(7);
    expect(HTX_LEAF_COLS.filter((c) => c.group === 'HTX, ĐVCCX')).toHaveLength(4);
    expect(HTX_LEAF_COLS.filter((c) => c.group === 'VIGO')).toHaveLength(3);
  });
});

describe('buildHtxExportHeader', () => {
  // Summary: 3 entity cols + 5 base cols → grouped section starts at col 8, total 22.
  const { headerRows, merges } = buildHtxExportHeader(['STT', 'TÊN HTX/ĐVCCX', 'Hình thức TT']);

  it('produces a 4-row header of consistent width', () => {
    expect(headerRows).toHaveLength(4);
    for (const row of headerRows) expect(row).toHaveLength(22);
  });

  it('places the group labels at the right offsets (S=8)', () => {
    const [r0, r1, r2, r3] = headerRows;
    expect(r0[0]).toBe('STT');
    expect(r0[3]).toBe('Cước vận tải HTX trước VAT');
    expect(r0[4]).toBe('VAT cước vận tải HTX');
    expect(r0[5]).toBe('Phí APP trước VAT (phí nền tảng VIGO)');
    expect(r0[6]).toBe('VAT phí nền tảng VIGO');
    expect(r0[7]).toBe('Tổng khách trả cho tài xế');
    expect(r0[8]).toBe('Phân bổ doanh, VAT, Thuế TNCN và các khoản phí');
    expect(r1[8]).toBe('Tài xế');
    expect(r1[15]).toBe('HTX, ĐVCCX');
    expect(r1[19]).toBe('VIGO');
    expect(r2[8]).toBe('Thu nhập tài xế');
    expect(r2[9]).toBe('Phí nền tảng (gộp)');
    expect(r2[10]).toBe('Khuyến mãi (nền tảng tài trợ)');
    expect(r2[11]).toBe('Các khoản thu tài xế');
    expect(r2[14]).toBe('Tổng tiền tài xế thực nhận');
    expect(r3[11]).toBe('Phí nền tảng (thực thu)');
    expect(r3[12]).toBe('Thuế TNCN');
    expect(r3[13]).toBe('Tổng thu tài xế');
  });

  it('merges the parent group + sub-group bands', () => {
    const has = (s: [number, number], e: [number, number]) =>
      merges.some((m) => m.s.r === s[0] && m.s.c === s[1] && m.e.r === e[0] && m.e.c === e[1]);
    expect(has([0, 8], [0, 21])).toBe(true); // Phân bổ over 14 cols
    expect(has([1, 8], [1, 14])).toBe(true); // Tài xế (7)
    expect(has([1, 15], [1, 18])).toBe(true); // HTX (4)
    expect(has([1, 19], [1, 21])).toBe(true); // VIGO (3)
    expect(has([2, 9], [3, 9])).toBe(true); // Phí nền tảng (gộp) full height
    expect(has([2, 10], [3, 10])).toBe(true); // Khuyến mãi full height
    expect(has([2, 11], [2, 13])).toBe(true); // Các khoản thu tài xế (3)
    expect(has([0, 0], [3, 0])).toBe(true); // STT spans all 4 header rows
  });

  it('shifts the grouped section when there are more leading columns (detail = 8 entity)', () => {
    const { headerRows: hr } = buildHtxExportHeader(['STT', 'Mã chuyến', 'Ngày giờ', 'Tài xế', 'SĐT', 'Biển số xe', 'TÊN HTX/ĐVCCX', 'Hình thức TT']);
    expect(hr[0]).toHaveLength(27); // 8 entity + 5 base + 14 grouped
    expect(hr[0][13]).toBe('Phân bổ doanh, VAT, Thuế TNCN và các khoản phí'); // S = 13
    expect(hr[1][13]).toBe('Tài xế');
  });
});
