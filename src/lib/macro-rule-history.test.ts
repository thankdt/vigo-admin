import { describe, it, expect } from 'vitest';
import {
  formatHistoryChangeRow,
  formatRuleLastChangePreview,
  formatSnapshotSummary,
  historyActionMeta,
} from './macro-rule-history';
import type { PricingMacroRule, PricingMacroRuleHistoryItem, ProvinceOption } from './types';

const PROVINCES: ProvinceOption[] = [
  { code: '01', name: 'Hà Nội' },
  { code: '33', name: 'Hưng Yên' },
];

describe('macro-rule-history helpers', () => {
  it('định dạng đúng diff khi đổi kiểu điều chỉnh từ cộng tiền sang phần trăm', () => {
    const item: Pick<PricingMacroRuleHistoryItem, 'beforeSnapshot' | 'afterSnapshot'> = {
      beforeSnapshot: {
        name: '',
        isActive: true,
        priority: 0,
        serviceType: 'CARPOOL',
        vehicleType: 'ALL',
        originProvinceCode: '01',
        originWardCode: '00160',
        destProvinceCode: '33',
        destWardCode: null,
        adjustmentType: 'DELTA_AMOUNT',
        adjustmentValue: 30000,
        applyPerSeat: true,
        isBidirectional: true,
        note: null,
      },
      afterSnapshot: {
        name: '',
        isActive: true,
        priority: 0,
        serviceType: 'CARPOOL',
        vehicleType: 'ALL',
        originProvinceCode: '01',
        originWardCode: '00160',
        destProvinceCode: '33',
        destWardCode: null,
        adjustmentType: 'PERCENTAGE',
        adjustmentValue: 15,
        applyPerSeat: true,
        isBidirectional: true,
        note: null,
      },
    };

    const row = formatHistoryChangeRow(
      { field: 'adjustmentValue', from: 30000, to: 15 },
      item,
      { provinces: PROVINCES },
    );

    expect(row.label).toBe('Mức điều chỉnh');
    expect(row.fromText).toBe('+30.000 đ/ghế');
    expect(row.toText).toBe('+15%');
  });

  it('phân giải tên tỉnh, tên xã, điểm đặc biệt và các cờ bật/tắt, 2 chiều', () => {
    const item: Pick<PricingMacroRuleHistoryItem, 'beforeSnapshot' | 'afterSnapshot'> = {
      beforeSnapshot: null,
      afterSnapshot: null,
    };
    const ctx = {
      provinces: PROVINCES,
      wardNames: { '00160': 'Phường Hoàng Mai', 'ZONE:NOIBAI': 'Sân bay Nội Bài' },
    };

    expect(
      formatHistoryChangeRow({ field: 'originProvinceCode', from: null, to: '01' }, item, ctx),
    ).toMatchObject({ fromText: 'Toàn quốc', toText: 'Hà Nội' });

    expect(
      formatHistoryChangeRow(
        { field: 'originWardCode', from: '00160', to: 'ZONE:NOIBAI' },
        item,
        ctx,
      ),
    ).toMatchObject({ fromText: 'Phường Hoàng Mai', toText: 'Sân bay Nội Bài' });

    expect(
      formatHistoryChangeRow({ field: 'isActive', from: true, to: false }, item, ctx),
    ).toMatchObject({ fromText: 'Đang bật', toText: 'Đang tắt' });

    expect(
      formatHistoryChangeRow({ field: 'isBidirectional', from: false, to: true }, item, ctx),
    ).toMatchObject({ fromText: '1 chiều', toText: '2 chiều (đi & về)' });
  });

  it('formatRuleLastChangePreview ưu tiên hiện mức giá cũ → mới cho badge trong bảng', () => {
    const rule: Pick<PricingMacroRule, 'adjustmentType' | 'applyPerSeat' | 'serviceType' | 'lastChanges'> = {
      adjustmentType: 'DELTA_AMOUNT',
      applyPerSeat: true,
      serviceType: 'CARPOOL',
      lastChanges: [
        { field: 'adjustmentValue', from: 20000, to: 45000 },
        { field: 'note', from: null, to: 'Tăng cuối tuần' },
      ],
    };

    expect(formatRuleLastChangePreview(rule, PROVINCES)).toBe('+20.000 đ/ghế → +45.000 đ/ghế');
  });

  it('formatSnapshotSummary & historyActionMeta trả nhãn tiếng Việt rõ ràng', () => {
    expect(historyActionMeta('UPDATE')).toEqual({ label: 'Chỉnh sửa', tone: 'indigo' });
    expect(historyActionMeta('BULK_DISABLE')).toEqual({ label: 'Tắt hàng loạt', tone: 'amber' });
    expect(
      formatSnapshotSummary({
        name: '',
        isActive: true,
        priority: 5,
        serviceType: 'RIDE',
        vehicleType: 'CAR_4',
        originProvinceCode: '01',
        originWardCode: null,
        destProvinceCode: '33',
        destWardCode: null,
        adjustmentType: 'FIXED_PRICE',
        adjustmentValue: 250000,
        applyPerSeat: true,
        isBidirectional: true,
        note: null,
      }),
    ).toBe('Ghi đè: 250.000 đ · Đang bật · 2 chiều · Bao xe / Xe 4 chỗ · Ưu tiên 5');
  });
});
