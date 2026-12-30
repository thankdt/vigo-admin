import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  expandDateRange,
  formatDateRangesSummary,
  getUpcomingLibraryHolidayPresets,
  groupLibraryHolidaysIntoPresets,
  resolveHolidayAndWeekendSurcharge,
  upsertHolidayRuleCleanly,
  type HolidayPricingConfig,
  type HolidayPricingResponse,
} from '@/lib/holiday-pricing';
import { HolidayPricingManager } from './holiday-pricing-manager';

const mockGetHolidayPricing = vi.fn();
const mockSaveHolidayPricing = vi.fn();
const mockUpdateSystemConfig = vi.fn();
const mockToast = vi.fn();

vi.mock('@/lib/api', () => ({
  getHolidayPricing: (...args: any[]) => mockGetHolidayPricing(...args),
  saveHolidayPricing: (...args: any[]) => mockSaveHolidayPricing(...args),
  updateSystemConfig: (...args: any[]) => mockUpdateSystemConfig(...args),
}));

vi.mock('@/hooks/use-toast', () => ({
  useToast: () => ({ toast: mockToast }),
}));

describe('holiday-pricing helpers', () => {
  it('expandDateRange mở rộng đủ khoảng ngày (tự đảo nếu ngược) và formatDateRangesSummary gom khoảng liền nhau', () => {
    const range = expandDateRange('2027-02-08', '2027-02-05');
    expect(range).toEqual(['2027-02-05', '2027-02-06', '2027-02-07', '2027-02-08']);
    expect(formatDateRangesSummary([...range, '2027-02-14'])).toBe('05/02 – 08/02/2027, 14/02/2027');
  });

  it('upsertHolidayRuleCleanly tự chuyển ngày trùng sang đợt mới và bỏ đợt cũ nếu trống', () => {
    const initial = [
      {
        id: 'tet-base',
        name: 'Tết chung',
        dates: ['2027-02-05', '2027-02-06', '2027-02-07'],
        surchargeType: 'PERCENT' as const,
        surchargeValue: 20,
        enabled: true,
      },
    ];
    const res = upsertHolidayRuleCleanly(initial, {
      id: 'tet-peak',
      name: 'Mùng 1 cao điểm',
      dates: ['2027-02-06'],
      surchargeType: 'PERCENT',
      surchargeValue: 35,
      enabled: true,
    });
    expect(res.movedDateCount).toBe(1);
    expect(res.rules.find((r) => r.id === 'tet-base')?.dates).toEqual(['2027-02-05', '2027-02-07']);
    expect(res.rules.find((r) => r.id === 'tet-peak')?.dates).toEqual(['2027-02-06']);
  });

  it('groupLibraryHolidaysIntoPresets gom 5 ngày Tết thành 1 nút preset', () => {
    const presets = groupLibraryHolidaysIntoPresets(
      [
        { date: '2027-01-01', name: 'Tết Dương lịch' },
        { date: '2027-02-05', name: 'Giao thừa Tết Nguyên Đán' },
        { date: '2027-02-06', name: 'Tết Nguyên Đán' },
        { date: '2027-02-07', name: 'Nghỉ Tết Nguyên Đán' },
        { date: '2027-04-30', name: 'Ngày Giải phóng miền Nam' },
        { date: '2027-05-01', name: 'Quốc tế Lao động' },
      ],
      2027,
    );
    expect(presets).toHaveLength(3);
    expect(presets[1].label).toBe('Tết Nguyên Đán (05/02–07/02)');
    expect(presets[1].dates).toEqual(['2027-02-05', '2027-02-06', '2027-02-07']);
    expect(presets[2].label).toBe('Lễ 30/4 – 1/5 (30/04–01/05)');
  });

  it('getUpcomingLibraryHolidayPresets bỏ qua ngày lễ quá khứ và hiện các dịp lễ sắp tới kèm năm (vd cuối 12/2026 hiện lễ 2027)', () => {
    const upcoming = getUpcomingLibraryHolidayPresets(
      [
        { date: '2026-01-01', name: 'Tết Dương lịch' },
        { date: '2026-02-16', name: 'Giao thừa Tết Nguyên Đán' },
        { date: '2026-02-17', name: 'Tết Nguyên Đán' },
        { date: '2026-09-02', name: 'Quốc khánh' },
        { date: '2027-01-01', name: 'Tết Dương lịch' },
        { date: '2027-02-05', name: 'Giao thừa Tết Nguyên Đán' },
        { date: '2027-02-06', name: 'Tết Nguyên Đán' },
        { date: '2027-02-07', name: 'Nghỉ Tết Nguyên Đán' },
        { date: '2027-04-30', name: 'Ngày Giải phóng miền Nam' },
        { date: '2027-05-01', name: 'Quốc tế Lao động' },
        { date: '2027-09-02', name: 'Quốc khánh' },
      ],
      '2026-12-30',
      5,
    );
    expect(upcoming.map((p) => p.label)).toEqual([
      'Tết Dương lịch (01/01/2027)',
      'Tết Nguyên Đán (05/02–07/02/2027)',
      'Lễ 30/4 – 1/5 (30/04–01/05/2027)',
      'Quốc khánh (02/09/2027)',
    ]);
    expect(upcoming.every((p) => p.firstDate >= '2026-12-30')).toBe(true);
  });

  it('resolveHolidayAndWeekendSurcharge tính chính xác AMOUNT, PERCENT, OFF và không cộng dồn cuối tuần', () => {
    const cfg: HolidayPricingConfig = {
      version: 1,
      defaultStackWithWeekend: false,
      rules: [
        {
          id: 'r1',
          name: 'Lễ +30%',
          dates: ['2027-02-06'],
          surchargeType: 'PERCENT',
          surchargeValue: 30,
          enabled: true,
        },
        {
          id: 'r2',
          name: 'Tắt 2/9',
          dates: ['2027-09-02'],
          surchargeType: 'OFF',
          surchargeValue: 0,
          enabled: true,
        },
      ],
    };
    const rSat = resolveHolidayAndWeekendSurcharge({
      vnDate: '2027-02-06',
      isWeekend: true,
      isLibraryHoliday: true,
      isLegacyExtraHoliday: false,
      holidayConfig: cfg,
      defaultHolidaySurcharge: 20000,
      defaultWeekendSurcharge: 10000,
      transportPrice: 250000,
      seatMultiplier: 1,
      roundPercentToThousand: true,
    });
    expect(rSat.holidaySurcharge).toBe(75000);
    expect(rSat.weekendSurcharge).toBe(0);
    expect(rSat.weekendSuppressed).toBe(true);

    const rOff = resolveHolidayAndWeekendSurcharge({
      vnDate: '2027-09-02',
      isWeekend: false,
      isLibraryHoliday: true,
      isLegacyExtraHoliday: false,
      holidayConfig: cfg,
      defaultHolidaySurcharge: 20000,
      defaultWeekendSurcharge: 10000,
      transportPrice: 250000,
      seatMultiplier: 1,
      roundPercentToThousand: true,
    });
    expect(rOff.holidaySurcharge).toBe(0);
    expect(rOff.source).toBe('RULE_OFF');
  });
});

describe('HolidayPricingManager — luồng chọn ngày trên lịch & lưu', () => {
  const sampleResponse: HolidayPricingResponse = {
    version: 2,
    source: 'db',
    config: {
      version: 2,
      defaultStackWithWeekend: false,
      rules: [],
    },
    defaultHolidaySurcharge: 20000,
    defaultWeekendSurcharge: 10000,
    legacyExtraHolidayDates: [],
    libraryHolidays: [
      { date: '2026-12-31', name: 'Giao thừa Dương lịch' },
      { date: '2027-01-01', name: 'Tết Dương lịch' },
      { date: '2027-02-05', name: 'Giao thừa Tết Nguyên Đán' },
      { date: '2027-02-06', name: 'Tết Nguyên Đán' },
      { date: '2027-02-07', name: 'Nghỉ Tết Nguyên Đán' },
    ],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetHolidayPricing.mockResolvedValue(sampleResponse);
    mockSaveHolidayPricing.mockResolvedValue(undefined);
    mockUpdateSystemConfig.mockResolvedValue({});
  });

  it('chọn khoảng ngày bằng ô Từ ngày – Đến ngày, đặt tăng +30% rồi xác nhận lưu gửi đúng version và payload', async () => {
    const user = userEvent.setup();
    render(<HolidayPricingManager />);

    expect(await screen.findByText('Lịch giá ngày lễ thông minh')).toBeInTheDocument();

    // Chọn khoảng 3 ngày Tết 2027-02-05 -> 2027-02-07
    const fromInput = screen.getByLabelText('Từ ngày');
    const toInput = screen.getByLabelText('Đến ngày');
    await user.clear(fromInput);
    await user.type(fromInput, '2027-02-05');
    await user.clear(toInput);
    await user.type(toInput, '2027-02-07');
    await user.click(screen.getByRole('button', { name: 'Chọn khoảng' }));

    expect(await screen.findByText('Thiết lập cho 3 ngày đã chọn')).toBeInTheDocument();

    // Chuyển sang tăng theo % và bấm preset +30%
    await user.click(screen.getByRole('button', { name: '+ Phần trăm (%)' }));
    await user.click(screen.getByRole('button', { name: '+30%' }));
    await user.click(screen.getByRole('button', { name: /Áp dụng cho 3 ngày/i }));

    // Đợt mới hiện trên cả 3 ô lịch lẫn badge trong danh sách đợt, và nút Lưu được bật
    expect((await screen.findAllByText('+30%')).length).toBeGreaterThanOrEqual(4);
    const saveBtn = screen.getByRole('button', { name: /Lưu lịch ngày lễ/i });
    expect(saveBtn).toBeEnabled();
    await user.click(saveBtn);

    // Xác nhận trên AlertDialog
    await user.click(await screen.findByRole('button', { name: 'Lưu áp dụng ngay' }));

    await waitFor(() => {
      expect(mockSaveHolidayPricing).toHaveBeenCalledTimes(1);
    });
    const [ver, cfg] = mockSaveHolidayPricing.mock.calls[0];
    expect(ver).toBe(2);
    expect(cfg.defaultStackWithWeekend).toBe(false);
    expect(cfg.rules).toHaveLength(1);
    expect(cfg.rules[0]).toMatchObject({
      dates: ['2027-02-05', '2027-02-06', '2027-02-07'],
      surchargeType: 'PERCENT',
      surchargeValue: 30,
      enabled: true,
    });
  });

  it('cho phép tắt phụ phí (0đ) trên ngày lễ VN mặc định', async () => {
    const user = userEvent.setup();
    render(<HolidayPricingManager />);
    expect(await screen.findByText('Lịch giá ngày lễ thông minh')).toBeInTheDocument();

    // Chọn 1 ngày lễ VN mặc định (2027-01-01) bằng khoảng 1 ngày
    await user.type(screen.getByLabelText('Từ ngày'), '2027-01-01');
    await user.type(screen.getByLabelText('Đến ngày'), '2027-01-01');
    await user.click(screen.getByRole('button', { name: 'Chọn khoảng' }));

    expect(await screen.findByText(/là ngày lễ VN mặc định/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Tắt (0đ)' }));
    await user.click(screen.getByRole('button', { name: /Áp dụng cho 1 ngày/i }));

    expect(await screen.findByText('Tắt phụ phí (0đ)')).toBeInTheDocument();
  });

  it('không hiện dịp lễ quá khứ ở thanh chọn nhanh mà hiện dịp lễ sắp tới kèm năm và nhảy đúng sang năm đó khi bấm', async () => {
    const user = userEvent.setup();
    mockGetHolidayPricing.mockResolvedValueOnce({
      ...sampleResponse,
      libraryHolidays: [
        { date: '2025-01-01', name: 'Tết Dương lịch' },
        { date: '2026-01-01', name: 'Tết Dương lịch' },
        { date: '2026-02-16', name: 'Tết Nguyên Đán' },
        { date: '2026-09-02', name: 'Quốc khánh' },
        { date: '2099-01-01', name: 'Tết Dương lịch' },
        { date: '2099-02-05', name: 'Giao thừa Tết Nguyên Đán' },
        { date: '2099-02-06', name: 'Tết Nguyên Đán' },
      ],
    });

    render(<HolidayPricingManager />);
    expect(await screen.findByText('Chọn nhanh dịp lễ VN sắp tới:')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /01\/01\/2026/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /16\/02/ })).not.toBeInTheDocument();

    const upcomingTet = screen.getByRole('button', { name: 'Tết Nguyên Đán (05/02–06/02/2099)' });
    await user.click(upcomingTet);

    expect(await screen.findByText('Tháng 2 / 2099')).toBeInTheDocument();
    expect(screen.getByText('Chọn nhanh dịp lễ VN năm 2099:')).toBeInTheDocument();
    expect(screen.getByText('Thiết lập cho 2 ngày đã chọn')).toBeInTheDocument();
  });
});
