import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PriceBreakdownCard, BookingDetail } from './booking-detail';
import { getBookingDetails } from '@/lib/api';
import type { Booking, PriceBreakdown } from '@/lib/types';

// Mock phải khai MỌI export mà component import, kể cả thứ không dùng trong
// test này — vitest ném "No X export is defined on the mock" ngay lúc nạp
// module, trước cả khi render. `getCustomerCallReasons` đến từ tính năng giám
// sát CSKH; thiếu nó làm đỏ cả 2 test badge vốn không liên quan gì.
vi.mock('@/lib/api', () => ({
  getBookingDetails: vi.fn(),
  getCustomerCallReasons: vi.fn(async () => []),
  getPricingMacroRule: vi.fn(async () => null),
  getPricingMacroRulesPage: vi.fn(async () => ({ items: [], total: 0, page: 1, limit: 10 })),
  getPricingMacroProvinces: vi.fn(async () => []),
  getPricingMacroWards: vi.fn(async () => []),
  updatePricingMacroRule: vi.fn(),
}));

const breakdown: PriceBreakdown = {
  transportPrice: 100000, sizeSurcharge: 0, weightSurcharge: 0,
  weekendSurcharge: 0, holidaySurcharge: 0, serviceFee: 0, vatAmount: 0,
  loyaltyDiscount: 0, promotionDiscount: 0,
};

const baseBooking: Booking = {
  id: 'b1', customerId: 'c1', pickupAddress: 'A', dropoffAddress: 'B',
  price: 100000, status: 'COMPLETED', createdAt: new Date().toISOString(),
  customer: null,
} as Booking;

describe('PriceBreakdownCard — giảm giá theo ghế (CARPOOL)', () => {
  it('không hiện dòng giảm giá theo ghế khi seatDiscountAmount = 0/thiếu', () => {
    render(<PriceBreakdownCard booking={{ ...baseBooking, priceBreakdown: breakdown }} />);
    expect(screen.queryByText(/Giảm giá theo số ghế/)).not.toBeInTheDocument();
  });

  it('hiện dòng giảm giá theo ghế kèm % khi có seatDiscountAmount > 0', () => {
    render(
      <PriceBreakdownCard
        booking={{ ...baseBooking, priceBreakdown: { ...breakdown, seatDiscountAmount: 15000, seatDiscountPercent: 10 } }}
      />,
    );
    expect(screen.getByText('Giảm giá theo số ghế (đi chung, -10%)')).toBeInTheDocument();
  });

  it('vẫn hiện 2 dòng giảm giá cũ khi có (regression)', () => {
    render(
      <PriceBreakdownCard
        booking={{ ...baseBooking, priceBreakdown: { ...breakdown, loyaltyDiscount: 5000, promotionDiscount: 20000 } }}
      />,
    );
    expect(screen.getByText('Khách thân thiết')).toBeInTheDocument();
    expect(screen.getByText('Mã khuyến mãi')).toBeInTheDocument();
  });
});

describe('PriceBreakdownCard — CỘT GIÁ PHẢI CỘNG RA ĐƯỢC (chuyến thật abd6f444)', () => {
  // Số lấy nguyên từ prod: CARPOOL 2 ghế, HN → Tuyên Quang, 123.3km.
  // Ghế đã được backend trừ sẵn vào transportPrice (600.000 → 540.000).
  const real: PriceBreakdown = {
    ...breakdown,
    transportPrice: 540000,
    vatAmount: 39200,
    promotionDiscount: 50000,
    priceBeforeDiscount: 583200,
    seatDiscountPercent: 10,
    seatDiscountAmount: 60000,
  };
  const realBooking = {
    ...baseBooking,
    price: 540000,
    finalPrice: 529200,
    priceBreakdown: real,
  } as Booking;

  // Vì sao phải RENDER thay vì gọi hàm thuần: price-breakdown-utils.test.ts đã
  // khoá `grossTransportPrice` / `subtractableDiscountTotal` rồi, nhưng hàm đúng
  // mà component KHÔNG GỌI thì suite vẫn xanh. Bug trừ-hai-lần nằm ở đúng chỗ
  // nối đó, nên phải assert con số hiện trên màn hình.
  //
  // Dùng regex thay vì so chuỗi đủ: Intl.NumberFormat('vi-VN') chèn NBSP (U+00A0)
  // trước ₫. testing-library có normalize khoảng trắng nên chuỗi thường vẫn khớp,
  // nhưng regex thì không phụ thuộc vào chi tiết đó.
  it('dòng đầu là giá GỘP trước giảm ghế (600.000), không phải transportPrice (540.000)', () => {
    render(<PriceBreakdownCard booking={realBooking} />);
    expect(screen.getByText(/^600\.000/)).toBeInTheDocument();
  });

  it('"Giá thực tế" = 490.000 — KHÔNG trừ giảm ghế lần hai (bug cũ ra 430.000)', () => {
    render(<PriceBreakdownCard booking={realBooking} />);
    expect(screen.getByText(/^490\.000/)).toBeInTheDocument();
    expect(screen.queryByText(/^430\.000/)).not.toBeInTheDocument();
  });

  it('cả cột khớp: gộp − ghế − KM + VAT = khách trả', () => {
    render(<PriceBreakdownCard booking={realBooking} />);
    // 600.000 − 60.000 − 50.000 = 490.000; + 39.200 = 529.200
    // Dòng giảm giá render kèm '-', dòng VAT kèm '+' (xem bookings-table.tsx),
    // nên neo '^' phải tính cả dấu.
    for (const n of [
      /^600\.000/,      // Giá vận chuyển (gộp)
      /^-60\.000/,      // Giảm theo số ghế
      /^-50\.000/,      // Mã khuyến mãi
      /^490\.000/,      // Giá thực tế
      /^\+39\.200/,     // VAT
      /^529\.200/,      // Khách trả
    ]) {
      expect(screen.getByText(n)).toBeInTheDocument();
    }
  });
});

describe('PriceBreakdownCard — hiển thị quy tắc giá áp dụng (macroRuleId)', () => {
  it('hiển thị Rule #14 và tên quy tắc khi priceBreakdown có macroRuleId', () => {
    render(
      <PriceBreakdownCard
        booking={{
          ...baseBooking,
          pickupWardCode: '00070',
          dropoffWardCode: '05002',
          priceBreakdown: {
            ...breakdown,
            transportPrice: 300000,
            macroRuleId: 14,
            macroRuleName: 'Hà Nội ↔ Minh Xuân (Huyện Yên Sơn)',
            macroAdjustmentType: 'FIXED_PRICE',
            macroDeltaAmount: -97000,
          },
        }}
      />,
    );
    expect(screen.getByText('Rule #14')).toBeInTheDocument();
    expect(screen.getByText(/Hà Nội ↔ Minh Xuân/)).toBeInTheDocument();
    expect(screen.getByText('Xem & Sửa Rule #14')).toBeInTheDocument();
  });
});

describe('BookingDetail — badge "Đã tự chuyển sang Bao xe" (switchedToWholeCar)', () => {
  it('hiện badge khi switchedToWholeCar = true', async () => {
    vi.mocked(getBookingDetails).mockResolvedValue({ ...baseBooking, switchedToWholeCar: true });
    render(<BookingDetail bookingId="b1" onClose={() => {}} />);
    expect(await screen.findByText(/Đã tự chuyển sang Bao xe/)).toBeInTheDocument();
  });

  it('không hiện badge khi switchedToWholeCar false/thiếu (regression)', async () => {
    vi.mocked(getBookingDetails).mockResolvedValue({ ...baseBooking });
    render(<BookingDetail bookingId="b1" onClose={() => {}} />);
    // "Khách hàng" card chỉ render sau khi `booking` state có giá trị (fetch
    // đã resolve) — chờ nó trước khi assert absence, tránh false-negative do
    // assert lúc còn đang loading (booking === null → cả 2 badge cùng không
    // hiện, không chứng minh được gì).
    await screen.findByText('Khách hàng');
    expect(screen.queryByText(/Đã tự chuyển sang Bao xe/)).not.toBeInTheDocument();
  });
});

describe('PriceBreakdownCard — Phương án 1 (COMMISSION_OFFSET) & sửa hiển thị phí nền tảng tài xế', () => {
  it('hiển thị bù chênh KM vào ví ký quỹ (không phải ví thưởng KM) và chú thích đã trừ KM ở phí nền tảng', () => {
    render(
      <PriceBreakdownCard
        booking={{
          ...baseBooking,
          price: 200000,
          finalPrice: 183600,
          priceBreakdown: {
            ...breakdown,
            transportPrice: 200000,
            promotionDiscount: 30000,
            vatAmount: 13600,
          },
          driverEarnings: {
            voucherSettlementMode: 'COMMISSION_OFFSET',
            grossPrice: 200000,
            commissionRate: 0.05,
            commissionAmount: 0,
            grossCommissionAmount: 10000,
            voucherCommissionOffset: 10000,
            driverDepositReimbursement: 20000,
            driverDiscountBonus: 20000,
            grossEarnings: 190000,
            personalIncomeTaxRate: 0.015,
            personalIncomeTaxAmount: 2850,
            netEarnings: 187150,
            priceAfterDiscount: 170000,
            vatAmount: 13600,
            finalPrice: 183600,
            tripCashKept: 167150,
            driverTotalReceived: 187150,
            htxCommission: 10000,
            htxVatRemit: 12920,
            htxTotalReceived: 25770,
            vigoCommission: -30000,
            vigoVatRemit: 680,
            vigoTotalReceived: -29320,
          },
        }}
      />,
    );

    expect(screen.getByText(/đã trừ 10\.000.*KM/)).toBeInTheDocument();
    expect(screen.queryByText(/-0\s*₫/)).not.toBeInTheDocument();
    expect(screen.getByText(/^0\s*₫$/)).toBeInTheDocument();
    expect(screen.getByText('+ Bù chênh KM vào ví ký quỹ')).toBeInTheDocument();
    expect(screen.queryByText('+ Cộng vào ví thưởng KM')).not.toBeInTheDocument();
    expect(screen.getByText(/183\.600.*✓/)).toBeInTheDocument();
  });

  it('chuyến cũ LEGACY_BONUS: mục Tài xế hiển thị đúng commissionAmount (-9.500 ₫) thay vì tổng htx+vigo (0 ₫)', () => {
    render(
      <PriceBreakdownCard
        booking={{
          ...baseBooking,
          price: 200000,
          finalPrice: 205200,
          priceBreakdown: {
            ...breakdown,
            transportPrice: 200000,
            promotionDiscount: 10000,
            vatAmount: 15200,
          },
          driverEarnings: {
            grossPrice: 200000,
            commissionRate: 0.05,
            commissionAmount: 9500,
            grossEarnings: 190000,
            personalIncomeTaxRate: 0.015,
            personalIncomeTaxAmount: 2850,
            netEarnings: 187650,
            priceAfterDiscount: 190000,
            vatAmount: 15200,
            finalPrice: 205200,
            tripCashKept: 177650,
            driverDiscountBonus: 10000,
            driverTotalReceived: 187650,
            htxCommission: 0,
            htxVatRemit: 14440,
            htxTotalReceived: 17290,
            vigoCommission: 0,
            vigoVatRemit: 760,
            vigoTotalReceived: 760,
          },
        }}
      />,
    );

    expect(screen.getByText(/-9\.500/)).toBeInTheDocument();
    expect(screen.getByText('+ Cộng vào ví thưởng KM')).toBeInTheDocument();
  });

  it('khi có tiền típ thêm: cộng vào Tổng tài xế thực nhận (gồm típ) đồng bộ app tài xế, vẫn đối soát cước không gồm típ', () => {
    render(
      <PriceBreakdownCard
        booking={{
          ...baseBooking,
          price: 200000,
          finalPrice: 205200,
          tipAmount: 50000,
          priceBreakdown: {
            ...breakdown,
            transportPrice: 200000,
            promotionDiscount: 10000,
            vatAmount: 15200,
          },
          driverEarnings: {
            grossPrice: 200000,
            commissionRate: 0.05,
            commissionAmount: 9500,
            grossEarnings: 190000,
            personalIncomeTaxRate: 0.015,
            personalIncomeTaxAmount: 2850,
            netEarnings: 187650,
            priceAfterDiscount: 190000,
            vatAmount: 15200,
            finalPrice: 205200,
            tripCashKept: 177650,
            driverDiscountBonus: 10000,
            driverTotalReceived: 187650,
            htxCommission: 9500,
            htxVatRemit: 14440,
            htxTotalReceived: 26790,
            vigoCommission: -10000,
            vigoVatRemit: 760,
            vigoTotalReceived: -9240,
          },
        }}
      />,
    );

    expect(screen.getByText(/-9\.500/)).toBeInTheDocument();
    expect(screen.getByText('+ Tiền típ thêm (0% phí)')).toBeInTheDocument();
    expect(screen.getByText('= Tổng tài xế thực nhận (gồm típ)')).toBeInTheDocument();
    expect(screen.getByText(/237\.650/)).toBeInTheDocument();
    expect(
      screen.getByText('Tổng kiểm tra cước (TX chưa típ + HTX + Vigo)'),
    ).toBeInTheDocument();
    expect(screen.getByText(/205\.200.*✓/)).toBeInTheDocument();
  });

  it('nhánh legacy fallback (chưa tách HTX/Vigo) khi commissionAmount = 0 hiển thị 0 ₫ (không in -0 ₫)', () => {
    render(
      <PriceBreakdownCard
        booking={{
          ...baseBooking,
          price: 200000,
          finalPrice: 216000,
          driverEarnings: {
            grossPrice: 200000,
            commissionRate: 0,
            commissionAmount: 0,
            grossEarnings: 200000,
            personalIncomeTaxRate: 0.015,
            personalIncomeTaxAmount: 3000,
            netEarnings: 197000,
          },
        }}
      />,
    );

    expect(screen.queryByText(/-0\s*₫/)).not.toBeInTheDocument();
    expect(screen.getByText(/^0\s*₫$/)).toBeInTheDocument();
  });

  it('hiển thị tên HTX liên kết và badge "HTX liên kết" trong mục phân bổ HTX khi tài xế thuộc HTX liên kết', () => {
    render(
      <PriceBreakdownCard
        booking={{
          ...baseBooking,
          price: 200000,
          finalPrice: 216000,
          priceBreakdown: {
            ...breakdown,
            transportPrice: 200000,
            vatAmount: 16000,
          },
          driverEarnings: {
            voucherSettlementMode: 'COMMISSION_OFFSET',
            grossPrice: 200000,
            commissionRate: 0.05,
            commissionAmount: 10000,
            grossCommissionAmount: 10000,
            grossEarnings: 190000,
            personalIncomeTaxRate: 0.015,
            personalIncomeTaxAmount: 2850,
            netEarnings: 187150,
            priceAfterDiscount: 200000,
            vatAmount: 16000,
            finalPrice: 216000,
            tripCashKept: 187150,
            driverTotalReceived: 187150,
            htxCommission: 10000,
            htxCommissionRate: 0.05,
            vatRate: 0.08,
            pitRate: 0.015,
            htxTransportCompanyId: 'tc-anh-minh',
            htxTransportCompanyName: 'HTX Vận Tải Anh Minh',
            htxAttributionSource: 'LINKED',
            htxVatRemit: 15200,
            htxTotalReceived: 28050,
            vigoCommission: 0,
            vigoVatRemit: 800,
            vigoTotalReceived: 800,
          },
        }}
      />,
    );

    expect(screen.getByText(/HTX Vận Tải Anh Minh/)).toBeInTheDocument();
    expect(screen.getByText('HTX liên kết')).toBeInTheDocument();
    expect(screen.getByText('Biểu phí 5%')).toBeInTheDocument();
    expect(screen.getByText('(hoa hồng 5%)')).toBeInTheDocument();
    expect(screen.getByText('(95%)')).toBeInTheDocument();
    expect(screen.getByText('(8%)')).toBeInTheDocument();
    expect(screen.getAllByText('(1,5%)')).toHaveLength(2);
  });

  it('hiển thị "Biểu phí mặc định" khi chuyến chưa có tài xế nhận và hiện mức riêng/chuẩn của tài team', () => {
    render(
      <PriceBreakdownCard
        booking={{
          ...baseBooking,
          driverId: null,
          price: 200000,
          finalPrice: 216000,
          priceBreakdown: {
            ...breakdown,
            transportPrice: 200000,
            vatAmount: 16000,
          },
          driverEarnings: {
            voucherSettlementMode: 'COMMISSION_OFFSET',
            grossPrice: 200000,
            commissionRate: 0,
            standardCommissionRate: 0.05,
            commissionAmount: 0,
            grossCommissionAmount: 0,
            grossEarnings: 200000,
            personalIncomeTaxRate: 0.015,
            personalIncomeTaxAmount: 3000,
            netEarnings: 197000,
            priceAfterDiscount: 200000,
            vatAmount: 16000,
            finalPrice: 216000,
            tripCashKept: 197000,
            driverTotalReceived: 197000,
            htxCommission: 8000,
            htxCommissionRate: 0.04,
            htxAttributionSource: 'NONE',
            htxVatRemit: 16000,
            htxTotalReceived: 27000,
            vigoCommission: -8000,
            vigoVatRemit: 0,
            vigoTotalReceived: -8000,
          },
        }}
      />,
    );

    expect(screen.getByText('Biểu phí mặc định 4%')).toBeInTheDocument();
    expect(screen.getByText('(hoa hồng 4%)')).toBeInTheDocument();
    expect(screen.getByText('(0%, chuẩn 5%)')).toBeInTheDocument();
    expect(screen.getByText('(100%)')).toBeInTheDocument();
  });
});
