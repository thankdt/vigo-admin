import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { BookingsTable } from './bookings-table';
import { getBookings, getProvinceOptions, getRoutes } from '@/lib/api';
import { resetProvinceOptionsCache } from '@/hooks/use-province-options';
import type { Booking } from '@/lib/types';

vi.mock('@/lib/api', () => ({
  getBookings: vi.fn(async () => ({ data: [], total: 0, page: 1, limit: 20, totalPages: 1 })),
  getRoutes: vi.fn(async () => []),
  getProvinceOptions: vi.fn(async () => []),
  updateBookingStatus: vi.fn(),
  getAvailableDrivers: vi.fn(async () => []),
  reassignBooking: vi.fn(),
  claimProcessingBooking: vi.fn(),
  getBookingDetails: vi.fn(),
  getCustomerCallReasons: vi.fn(async () => []),
  getBookingCustomerCallHistory: vi.fn(async () => []),
  recordBookingCustomerCall: vi.fn(),
  setBookingTestFlag: vi.fn(),
  setBookingDuplicateFlag: vi.fn(),
  voidCompletedBooking: vi.fn(),
  createAdminBooking: vi.fn(),
  createAgentBooking: vi.fn(),
  lookupCustomerByPhone: vi.fn(),
  estimateTripPrice: vi.fn(),
  getVouchers: vi.fn(async () => []),
  searchAddress: vi.fn(async () => []),
  getPlaceDetail: vi.fn(),
}));

vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));

const baseBooking = {
  id: 'b-sched-1',
  customerId: 'c1',
  pickupAddress: 'Số 1 Ngõ 29 Dương Khuê, Hà Nội',
  dropoffAddress: 'Trung Giáp, Phù Ninh, Phú Thọ',
  price: 250000,
  status: 'SCHEDULED',
  createdAt: '2026-12-14T08:36:00.000Z',
  customer: null,
} as unknown as Booking;

const listOf = (...rows: Booking[]) => ({
  data: rows,
  total: rows.length,
  page: 1,
  limit: 20,
  totalPages: 1,
});

const firstDataRow = async () =>
  await waitFor(
    () => {
      const row = screen.getAllByRole('row')[1];
      expect(row.querySelectorAll('td').length).toBeGreaterThan(1);
      return row;
    },
    { timeout: 3000 },
  );

beforeEach(() => {
  vi.clearAllMocks();
  resetProvinceOptionsCache();
  vi.mocked(getBookings).mockResolvedValue(listOf() as any);
  vi.mocked(getProvinceOptions).mockResolvedValue([] as any);
  vi.mocked(getRoutes).mockResolvedValue([] as any);
});

describe('BookingsTable — dòng Giờ đi dưới Điểm đón / Điểm trả', () => {
  it('chuyến hẹn giờ ở tương lai: hiện khung giờ đi (UTC+7) ngay trong ô Hành trình, không gắn Quá giờ', async () => {
    vi.mocked(getBookings).mockResolvedValue(
      listOf({
        ...baseBooking,
        status: 'SCHEDULED',
        scheduledTime: '2030-12-20T01:00:00.000Z',
        scheduledFromTime: '2030-12-20T01:00:00.000Z',
        scheduledToTime: '2030-12-20T02:30:00.000Z',
      } as Booking) as any,
    );

    render(<BookingsTable />);
    const row = await firstDataRow();
    const routeCell = row.querySelector('td[data-card="route"]') as HTMLElement;
    expect(routeCell).toBeTruthy();

    const line = within(routeCell).getByTestId('booking-schedule-line');
    expect(line).toHaveTextContent('Giờ đi: 08:00 → 09:30 — 20/12/2030');
    expect(within(routeCell).queryByTestId('booking-schedule-overdue')).not.toBeInTheDocument();
  });

  it('chuyến hẹn giờ đã quá giờ đi mà vẫn ACCEPTED (tài chưa ấn hoàn thành): hiện Giờ đi + nhãn Quá giờ', async () => {
    vi.mocked(getBookings).mockResolvedValue(
      listOf({
        ...baseBooking,
        id: 'b-overdue',
        status: 'ACCEPTED',
        scheduledTime: '2020-05-10T01:00:00.000Z',
        scheduledFromTime: null,
        scheduledToTime: null,
      } as Booking) as any,
    );

    render(<BookingsTable />);
    const row = await firstDataRow();
    const routeCell = row.querySelector('td[data-card="route"]') as HTMLElement;

    const line = within(routeCell).getByTestId('booking-schedule-line');
    expect(line).toHaveTextContent('Giờ đi: 08:00 — 10/05/2020');
    expect(within(routeCell).getByTestId('booking-schedule-overdue')).toHaveTextContent('Quá giờ');
  });

  it('chuyến hẹn giờ đã COMPLETED dù mốc đi ở quá khứ: vẫn hiện Giờ đi nhưng KHÔNG gắn Quá giờ', async () => {
    vi.mocked(getBookings).mockResolvedValue(
      listOf({
        ...baseBooking,
        id: 'b-done',
        status: 'COMPLETED',
        scheduledTime: '2020-05-10T01:00:00.000Z',
      } as Booking) as any,
    );

    render(<BookingsTable />);
    const row = await firstDataRow();
    const routeCell = row.querySelector('td[data-card="route"]') as HTMLElement;

    expect(within(routeCell).getByTestId('booking-schedule-line')).toHaveTextContent(
      'Giờ đi: 08:00 — 10/05/2020',
    );
    expect(within(routeCell).queryByTestId('booking-schedule-overdue')).not.toBeInTheDocument();
  });

  it('chuyến đi ngay (không có scheduledTime): không hiện dòng Giờ đi', async () => {
    vi.mocked(getBookings).mockResolvedValue(
      listOf({
        ...baseBooking,
        id: 'b-now',
        status: 'ACCEPTED',
        scheduledTime: null,
        scheduledFromTime: null,
        scheduledToTime: null,
      } as Booking) as any,
    );

    render(<BookingsTable />);
    const row = await firstDataRow();
    const routeCell = row.querySelector('td[data-card="route"]') as HTMLElement;

    expect(within(routeCell).queryByTestId('booking-schedule-line')).not.toBeInTheDocument();
  });
});
