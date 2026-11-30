import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BookingsTable } from './bookings-table';
import { getBookings } from '@/lib/api';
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
  id: 'b1',
  customerId: 'c1',
  pickupAddress: 'A',
  dropoffAddress: 'B',
  price: 100000,
  status: 'ACCEPTED',
  createdAt: '2026-11-25T03:00:00.000Z',
  customer: { id: 'c1', fullName: 'Nguyễn Văn A', phone: '0912345678' },
} as unknown as Booking;

const listOf = (...rows: Booking[]) => ({
  data: rows,
  total: rows.length,
  page: 1,
  limit: 20,
  totalPages: 1,
});

const comboByText = (text: string) =>
  screen.getAllByRole('combobox').find((el) => el.textContent === text)!;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getBookings).mockResolvedValue(listOf() as any);
  window.HTMLElement.prototype.scrollIntoView = vi.fn();
  (window.HTMLElement.prototype as any).hasPointerCapture = vi.fn();
  (window.HTMLElement.prototype as any).releasePointerCapture = vi.fn();
});

describe('BookingsTable — badge đỏ & bộ lọc chuyến Admin đặt', () => {
  it('hiện badge (Admin đặt) màu đỏ nổi bật ở cột Khách hàng khi isAdminCreated = true', async () => {
    vi.mocked(getBookings).mockResolvedValue(
      listOf({ ...baseBooking, isAdminCreated: true } as Booking) as any,
    );
    render(<BookingsTable />);
    const row = await waitFor(
      () => {
        const r = screen.getAllByRole('row')[1];
        expect(r.querySelectorAll('td').length).toBeGreaterThan(1);
        return r;
      },
      { timeout: 3000 },
    );
    const badge = within(row).getByText('(Admin đặt)');
    expect(badge).toBeInTheDocument();
    expect(badge.className).toContain('bg-red-600');
    expect(badge.className).toContain('text-white');
  });

  it('mặc định KHÔNG gửi param adminCreatedFilter (tương thích ngược BE cũ)', async () => {
    render(<BookingsTable />);
    await waitFor(() => expect(getBookings).toHaveBeenCalled(), { timeout: 3000 });
    expect(vi.mocked(getBookings).mock.calls[0][0]).not.toHaveProperty('adminCreatedFilter');
  });

  it('chọn "Chỉ Admin đặt" → gửi adminCreatedFilter=only, về trang 1 và cộng đếm bộ lọc mobile', async () => {
    render(<BookingsTable />);
    await waitFor(() => screen.getByText('Không tìm thấy chuyến nào.'), { timeout: 3000 });

    await userEvent.click(comboByText('Admin đặt: tất cả'));
    await userEvent.click(await screen.findByRole('option', { name: 'Chỉ Admin đặt' }));

    await waitFor(
      () => {
        const last = vi.mocked(getBookings).mock.calls.at(-1)![0]!;
        expect(last.adminCreatedFilter).toBe('only');
        expect(last.page).toBe(1);
      },
      { timeout: 3000 },
    );
    const filterBtn = screen.getByRole('button', { name: /^Bộ lọc/i });
    expect(filterBtn).toHaveTextContent('1');
  });

  it('chọn "Ẩn Admin đặt" → gửi adminCreatedFilter=exclude; chọn lại "Admin đặt: tất cả" → bỏ param', async () => {
    render(<BookingsTable />);
    await waitFor(() => screen.getByText('Không tìm thấy chuyến nào.'), { timeout: 3000 });

    await userEvent.click(comboByText('Admin đặt: tất cả'));
    await userEvent.click(await screen.findByRole('option', { name: 'Ẩn Admin đặt' }));

    await waitFor(
      () => {
        const last = vi.mocked(getBookings).mock.calls.at(-1)![0]!;
        expect(last.adminCreatedFilter).toBe('exclude');
      },
      { timeout: 3000 },
    );

    await userEvent.click(comboByText('Ẩn Admin đặt'));
    await userEvent.click(await screen.findByRole('option', { name: 'Admin đặt: tất cả' }));

    await waitFor(
      () => {
        const last = vi.mocked(getBookings).mock.calls.at(-1)![0]!;
        expect(last).not.toHaveProperty('adminCreatedFilter');
      },
      { timeout: 3000 },
    );
  });

  it('ẩn dropdown "Admin đặt" khi dùng trên trang Đại lý đặt hộ (agentOnly=true)', async () => {
    render(<BookingsTable agentOnly />);
    await waitFor(() => expect(getBookings).toHaveBeenCalled(), { timeout: 3000 });
    expect(comboByText('Admin đặt: tất cả')).toBeUndefined();
  });

  it('không còn hiển thị 2 tab filter "Cần xử lý" và "Admin đang xử lý"', async () => {
    render(<BookingsTable />);
    await waitFor(() => expect(getBookings).toHaveBeenCalled(), { timeout: 3000 });
    expect(screen.queryByRole('tab', { name: 'Cần xử lý' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Admin đang xử lý' })).not.toBeInTheDocument();
  });
});
