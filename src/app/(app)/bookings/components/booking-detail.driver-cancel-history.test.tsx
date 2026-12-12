import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { BookingDetail } from './booking-detail';
import { adminReopenBooking, getBookingDetails } from '@/lib/api';
import type { Booking } from '@/lib/types';

vi.mock('@/lib/api', () => ({
  getBookingDetails: vi.fn(),
  getCustomerCallReasons: vi.fn(async () => []),
  getBookingCustomerCallHistory: vi.fn(async () => []),
  recordBookingCustomerCall: vi.fn(),
  setBookingTestFlag: vi.fn(),
  setBookingDuplicateFlag: vi.fn(),
  sendBookingPassToZalo: vi.fn(),
  adminReopenBooking: vi.fn(),
}));

const baseBooking: Booking = {
  id: 'bk-hist-1',
  customerId: 'cust-1',
  pickupAddress: 'Hà Nội',
  dropoffAddress: 'Hải Phòng',
  price: 300000,
  status: 'SEARCHING',
  createdAt: '2026-12-11T03:00:00.000Z',
  customer: null,
} as Booking;

beforeEach(() => {
  vi.clearAllMocks();
});

describe('BookingDetail — lịch sử gỡ tài xế & nút Gỡ tài & Tìm tài mới', () => {
  it('hiển thị badge TX huỷ, người thao tác và thẻ Lịch sử gỡ tài xế / tài xế huỷ chuyến khi có lịch sử', async () => {
    vi.mocked(getBookingDetails).mockResolvedValue({
      ...baseBooking,
      driverCancelCount: 2,
      driverCancelHistory: [
        {
          id: 'ev-2',
          driverId: 'd-2',
          driverUserId: 'u-2',
          driverName: 'Trần Văn B',
          driverPhone: '0988888888',
          driverPlate: '30F-99999',
          byAdminUserId: 'adm-1',
          byAdminName: 'Admin CSKH',
          reason: 'Bận đột xuất',
          previousStatus: 'ACCEPTED',
          reopenedToStatus: 'SEARCHING',
          refundedAmount: 45000,
          cancelledAt: '2026-12-11T03:20:00.000Z',
        },
        {
          id: 'ev-1',
          driverId: 'd-1',
          driverUserId: 'u-1',
          driverName: 'Nguyễn Văn A',
          driverPhone: '0911111111',
          driverPlate: '29A-12345',
          reason: 'Xe gặp sự cố',
          previousStatus: 'ACCEPTED',
          reopenedToStatus: 'SEARCHING',
          refundedAmount: 45000,
          cancelledAt: '2026-12-11T03:10:00.000Z',
        },
      ],
    });

    render(<BookingDetail bookingId="bk-hist-1" onClose={() => {}} />);

    expect(await screen.findByText(/TX huỷ ×2/)).toBeInTheDocument();
    expect(screen.getByText(/Lịch sử gỡ tài xế \/ tài xế huỷ chuyến \(2\)/)).toBeInTheDocument();
    expect(screen.getByText(/Trần Văn B · 0988888888 · 30F-99999/)).toBeInTheDocument();
    expect(screen.getByText('Admin CSKH')).toBeInTheDocument();
    expect(screen.getByText('Bận đột xuất')).toBeInTheDocument();
    expect(screen.getByText(/Nguyễn Văn A · 0911111111 · 29A-12345/)).toBeInTheDocument();
    expect(screen.getByText('Xe gặp sự cố')).toBeInTheDocument();
  });

  it('ẩn thẻ lịch sử và nút Gỡ tài khi chuyến đang SEARCHING chưa có tài xế', async () => {
    vi.mocked(getBookingDetails).mockResolvedValue({
      ...baseBooking,
      driverId: null,
      driverCancelCount: 0,
      driverCancelHistory: [],
    });

    render(<BookingDetail bookingId="bk-hist-1" onClose={() => {}} />);

    await screen.findByText('Khách hàng');
    expect(screen.queryByText(/Lịch sử gỡ tài xế/)).not.toBeInTheDocument();
    expect(screen.queryByText(/TX huỷ/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Gỡ tài & Tìm tài mới/ })).not.toBeInTheDocument();
  });

  it('ẩn nút Gỡ tài & Tìm tài mới khi chuyến đã PICKED_UP', async () => {
    vi.mocked(getBookingDetails).mockResolvedValue({
      ...baseBooking,
      status: 'PICKED_UP',
      driverId: 'drv-1',
      driver: {
        id: 'drv-1',
        user: { fullName: 'Tài Xế Đang Chạy', phone: '0911222333' },
      } as any,
    });

    render(<BookingDetail bookingId="bk-hist-1" onClose={() => {}} />);

    await screen.findByText('Tài Xế Đang Chạy');
    expect(screen.queryByRole('button', { name: /Gỡ tài & Tìm tài mới/ })).not.toBeInTheDocument();
  });

  it('cho phép Admin mở dialog Gỡ tài & Tìm tài mới từ chuyến ACCEPTED, gửi API và reload', async () => {
    const onReopened = vi.fn();
    vi.mocked(getBookingDetails)
      .mockResolvedValueOnce({
        ...baseBooking,
        status: 'ACCEPTED',
        driverId: 'drv-1',
        driver: {
          id: 'drv-1',
          user: { fullName: 'Nguyễn Tài Xế', phone: '0911111111' },
          vehicleRegistration: { plateNumber: '30A-12345' },
        } as any,
      })
      .mockResolvedValueOnce({
        ...baseBooking,
        status: 'SEARCHING',
        driverId: null,
        driver: null,
        driverCancelCount: 1,
        driverCancelHistory: [
          {
            id: 'ev-new',
            driverId: 'drv-1',
            driverUserId: 'u-1',
            driverName: 'Nguyễn Tài Xế',
            driverPhone: '0911111111',
            driverPlate: '30A-12345',
            byAdminName: 'Admin CSKH',
            reason: 'Xe tài xế gặp sự cố',
            previousStatus: 'ACCEPTED',
            reopenedToStatus: 'SEARCHING',
            refundedAmount: 45000,
            cancelledAt: '2026-12-11T04:00:00.000Z',
          },
        ],
      });

    vi.mocked(adminReopenBooking).mockResolvedValue({
      ...baseBooking,
      status: 'SEARCHING',
      driverId: null,
      reopened: true,
      previousStatus: 'ACCEPTED',
      reopenedToStatus: 'SEARCHING',
      refundedAmount: 45000,
    });

    render(<BookingDetail bookingId="bk-hist-1" onClose={() => {}} onReopened={onReopened} />);

    const reopenBtn = await screen.findByRole('button', { name: /Gỡ tài & Tìm tài mới/ });
    fireEvent.click(reopenBtn);

    // Chọn lý do nhanh trong dialog
    const presetBtn = await screen.findByRole('button', { name: 'Xe tài xế gặp sự cố' });
    fireEvent.click(presetBtn);

    const submitBtn = screen.getByRole('button', { name: /Xác nhận gỡ tài & phát lại/ });
    expect(submitBtn).not.toBeDisabled();
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(adminReopenBooking).toHaveBeenCalledWith('bk-hist-1', {
        reason: 'Xe tài xế gặp sự cố',
        refundCommission: true,
      });
    });

    await waitFor(() => {
      expect(onReopened).toHaveBeenCalledTimes(1);
    });
    expect(await screen.findByText(/Lịch sử gỡ tài xế \/ tài xế huỷ chuyến \(1\)/)).toBeInTheDocument();
  });
});
