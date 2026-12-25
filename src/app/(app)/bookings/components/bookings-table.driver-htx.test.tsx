import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { Dialog } from '@/components/ui/dialog';
import { BookingsTable } from './bookings-table';
import { BookingDetail } from './booking-detail';
import { getBookings, getBookingDetails } from '@/lib/api';
import type { Booking } from '@/lib/types';

vi.mock('@/lib/api', () => ({
  getBookings: vi.fn(async () => ({ data: [], total: 0, page: 1, limit: 20, totalPages: 1 })),
  getRoutes: vi.fn(async () => []),
  updateBookingStatus: vi.fn(),
  getAvailableDrivers: vi.fn(async () => []),
  reassignBooking: vi.fn(),
  claimProcessingBooking: vi.fn(),
  getBookingDetails: vi.fn(),
  getAdminInvoices: vi.fn(async () => ({ data: [] })),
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
  sendBookingPassToZalo: vi.fn(),
  getPricingMacroRule: vi.fn(async () => null),
  getPricingMacroRulesPage: vi.fn(async () => ({ items: [], total: 0, page: 1, limit: 10 })),
  getPricingMacroProvinces: vi.fn(async () => []),
  getPricingMacroWards: vi.fn(async () => []),
  updatePricingMacroRule: vi.fn(),
}));

vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));

const baseBooking = {
  id: 'b-htx-1',
  customerId: 'c1',
  pickupAddress: 'Hà Nội',
  dropoffAddress: 'Hải Phòng',
  price: 500000,
  status: 'ACCEPTED',
  createdAt: '2026-12-25T03:00:00.000Z',
  customer: { id: 'c1', fullName: 'Khách A', phone: '0900000001' },
} as unknown as Booking;

const listOf = (...data: Booking[]) => ({
  data,
  total: data.length,
  page: 1,
  limit: 20,
  totalPages: 1,
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe('BookingsTable — hiển thị HTX gốc & trạng thái HTX liên kết của tài xế', () => {
  it('hiển thị cả HTX gốc và HTX liên kết khi tài xế đã có HTX liên kết', async () => {
    vi.mocked(getBookings).mockResolvedValue(
      listOf({
        ...baseBooking,
        driver: {
          id: 'd1',
          user: { fullName: 'Nguyễn Văn Tài', phone: '0912345678' },
          transportCompanyId: 'tc-goc',
          transportCompany: { id: 'tc-goc', name: 'HTX Vận tải Hà Thành' },
          linkedTransportCompanyId: 'tc-lk',
          linkedTransportCompany: { id: 'tc-lk', name: 'HTX Liên Kết Anh Minh' },
        },
      } as Booking) as any,
    );

    render(<BookingsTable />);

    expect(await screen.findByText('Nguyễn Văn Tài')).toBeInTheDocument();
    expect(screen.getByText('Thuộc HTX:')).toBeInTheDocument();
    expect(screen.getByText('HTX Vận tải Hà Thành')).toBeInTheDocument();
    expect(screen.getByText('HTX liên kết: HTX Liên Kết Anh Minh')).toBeInTheDocument();
    expect(screen.queryByText('Chưa có HTX liên kết')).not.toBeInTheDocument();
  });

  it('hiển thị HTX gốc và badge "Chưa có HTX liên kết" khi tài xế chưa có HTX liên kết', async () => {
    vi.mocked(getBookings).mockResolvedValue(
      listOf({
        ...baseBooking,
        driver: {
          id: 'd2',
          user: { fullName: 'Trần Văn Bình', phone: '0987654321' },
          transportCompanyId: 'tc-goc',
          transportCompany: { id: 'tc-goc', name: 'HTX Hoàng Long' },
          linkedTransportCompanyId: null,
          linkedTransportCompany: null,
        },
      } as Booking) as any,
    );

    render(<BookingsTable />);

    expect(await screen.findByText('Trần Văn Bình')).toBeInTheDocument();
    expect(screen.getByText('HTX Hoàng Long')).toBeInTheDocument();
    expect(screen.getByText('Chưa có HTX liên kết')).toBeInTheDocument();
  });

  it('hiển thị HTX tự khai (Chưa xác nhận) và Tài xế độc lập / Chưa cung cấp rõ ràng', async () => {
    vi.mocked(getBookings).mockResolvedValue(
      listOf(
        {
          ...baseBooking,
          id: 'b-custom',
          driver: {
            id: 'd3',
            user: { fullName: 'Lê Tự Khai', phone: '0911111111' },
            customTransportCompanyName: 'HTX Tự Khai 247',
          },
        } as Booking,
        {
          ...baseBooking,
          id: 'b-ind',
          driver: {
            id: 'd4',
            user: { fullName: 'Phạm Độc Lập', phone: '0922222222' },
            isIndependentDriver: true,
          },
        } as Booking,
        {
          ...baseBooking,
          id: 'b-none',
          driver: null,
        } as Booking,
      ) as any,
    );

    render(<BookingsTable />);

    expect(await screen.findByText('Lê Tự Khai')).toBeInTheDocument();
    expect(screen.getByText('HTX Tự Khai 247')).toBeInTheDocument();
    expect(screen.getByText('Chưa xác nhận')).toBeInTheDocument();
    expect(screen.getByText('Tài xế độc lập')).toBeInTheDocument();
    // 2 chuyến có tài xế (chưa có HTX liên kết); chuyến không có tài xế KHÔNG hiển thị nhãn HTX.
    expect(screen.getAllByText('Chưa có HTX liên kết')).toHaveLength(2);
    expect(screen.getAllByText('Thuộc HTX:')).toHaveLength(2);
  });

  it('BookingDetail hiển thị thông tin HTX gốc & HTX liên kết trong thẻ Tài xế', async () => {
    vi.mocked(getBookingDetails).mockResolvedValue({
      ...baseBooking,
      driver: {
        id: 'd1',
        user: { fullName: 'Nguyễn Văn Tài', phone: '0912345678' },
        transportCompanyId: 'tc-goc',
        transportCompany: { id: 'tc-goc', name: 'HTX Vận tải Hà Thành' },
        linkedTransportCompanyId: 'tc-lk',
        linkedTransportCompany: { id: 'tc-lk', name: 'HTX Liên Kết Anh Minh' },
      },
    } as any);

    render(
      <Dialog open>
        <BookingDetail bookingId="b-htx-1" onClose={() => {}} />
      </Dialog>,
    );

    const driverHeading = await screen.findByText('Nguyễn Văn Tài');
    const driverCard = driverHeading.closest('div')?.parentElement?.parentElement;
    expect(driverCard).toBeTruthy();
    expect(within(driverCard!).getByText('Thuộc HTX:')).toBeInTheDocument();
    expect(within(driverCard!).getByText('HTX Vận tải Hà Thành')).toBeInTheDocument();
    expect(within(driverCard!).getByText('HTX liên kết: HTX Liên Kết Anh Minh')).toBeInTheDocument();
  });
});
