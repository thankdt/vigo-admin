import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEventLib from '@testing-library/user-event';
import { BookingDetail } from './booking-detail';
import { BookingsTable } from './bookings-table';
import AgentOrdersPage from '@/app/agent-portal/(portal)/orders/page';
import type { Booking } from '@/lib/types';

const userEvent = userEventLib.setup({ pointerEventsCheck: 0 });

const getBookings = vi.fn();
const getBookingDetails = vi.fn();
const getAdminInvoices = vi.fn();
const getRoutes = vi.fn();
const getCustomerCallReasons = vi.fn();
const getBookingCustomerCallHistory = vi.fn();
const listAgentBookings = vi.fn();

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return {
    ...actual,
    getBookings: (...a: any[]) => getBookings(...a),
    getBookingDetails: (...a: any[]) => getBookingDetails(...a),
    getAdminInvoices: (...a: any[]) => getAdminInvoices(...a),
    getRoutes: (...a: any[]) => getRoutes(...a),
    getCustomerCallReasons: (...a: any[]) => getCustomerCallReasons(...a),
    getBookingCustomerCallHistory: (...a: any[]) => getBookingCustomerCallHistory(...a),
    listAgentBookings: (...a: any[]) => listAgentBookings(...a),
  };
});

vi.mock('@/hooks/use-province-options', () => ({
  useProvinceOptions: () => ({ options: [], names: new Map() }),
}));

const { toast } = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }), toast }));

beforeAll(() => {
  window.HTMLElement.prototype.hasPointerCapture = vi.fn().mockReturnValue(false);
  window.HTMLElement.prototype.releasePointerCapture = vi.fn();
  window.HTMLElement.prototype.scrollIntoView = vi.fn();
  if (!window.PointerEvent) (window as any).PointerEvent = MouseEvent;
});

const mkCompletedBooking = (over: Partial<Booking> = {}): Booking => ({
  id: 'bk-completed-1',
  customerId: 'cust-1',
  pickupAddress: 'Số 1 Tràng Tiền',
  dropoffAddress: 'Sân bay Nội Bài',
  price: 200000,
  finalPrice: 200000,
  status: 'COMPLETED',
  createdAt: '2026-12-12T01:00:00.000Z',
  completedAt: '2026-12-12T02:30:00.000Z',
  customer: { id: 'cust-1', fullName: 'Nguyễn Văn A', phone: '0901234567' },
  driver: { id: 'drv-1', fullName: 'Tài Xế B', phone: '0987654321' },
  invoice: {
    id: 'inv-999',
    status: 'ISSUED',
    skipReason: null,
    invNo: '00000999',
    invSeries: '1C26MYY',
    lookupCode: 'MISA-CODE-999',
    lookupUrl: null,
    issuedAt: '2026-12-12T02:35:00.000Z',
    invDate: '2026-12-12',
    attempts: 1,
    lastErrorCode: null,
    lastError: null,
    nextAttemptAt: null,
  },
  ...over,
});

beforeEach(() => {
  getBookings.mockReset();
  getBookingDetails.mockReset();
  getAdminInvoices.mockReset();
  getRoutes.mockReset();
  getCustomerCallReasons.mockReset();
  getBookingCustomerCallHistory.mockReset();
  listAgentBookings.mockReset();
  toast.mockReset();

  getRoutes.mockResolvedValue([]);
  getCustomerCallReasons.mockResolvedValue([]);
  getBookingCustomerCallHistory.mockResolvedValue([]);
});

describe('Link hoá đơn VAT MISA trên từng đơn đã hoàn thành & Portal đại lý', () => {
  it('BookingDetail: hiển thị trạng thái, số HĐ, link Xem HĐ MISA & Tải PDF cho đơn đã hoàn thành (kể cả khách lẻ và lookupUrl=null)', async () => {
    getBookingDetails.mockResolvedValue(mkCompletedBooking());

    render(<BookingDetail bookingId="bk-completed-1" onClose={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByTestId('booking-detail-vat-invoice-card')).toBeInTheDocument();
    });

    expect(screen.getByTestId('booking-detail-einvoice-status')).toHaveTextContent('Đã phát hành');
    expect(screen.getByTestId('booking-detail-einvoice-invno')).toHaveTextContent('#00000999');
    expect(screen.getByTestId('booking-detail-einvoice-view')).toHaveAttribute(
      'href',
      'https://www.meinvoice.vn/tra-cuu/?sc=MISA-CODE-999',
    );
    expect(screen.getByTestId('booking-detail-einvoice-pdf')).toHaveAttribute(
      'href',
      'https://www.meinvoice.vn/tra-cuu/downloadhandler.ashx?type=pdf&code=MISA-CODE-999',
    );
    expect(getAdminInvoices).not.toHaveBeenCalled();
  });

  it('BookingDetail: fallback gọi getAdminInvoices khi backend cũ chưa gắn trường invoice vào chi tiết chuyến', async () => {
    const legacyBooking = mkCompletedBooking({ invoice: undefined });
    getBookingDetails.mockResolvedValue(legacyBooking);
    getAdminInvoices.mockResolvedValue({
      data: [
        {
          id: 'bk-completed-1',
          invoice: {
            id: 'inv-legacy',
            status: 'ISSUED',
            skipReason: null,
            invNo: '00000111',
            invSeries: '1C26TYY',
            lookupCode: 'LEGACY-CODE-111',
            lookupUrl: 'https://test.meinvoice.vn/tra-cuu/?sc=LEGACY-CODE-111',
            issuedAt: '2026-12-12T03:00:00.000Z',
            invDate: '2026-12-12',
            attempts: 1,
            lastErrorCode: null,
            lastError: null,
            nextAttemptAt: null,
          },
        },
      ],
      meta: { page: 1, limit: 5, total: 1, totalPages: 1 },
    });

    render(<BookingDetail bookingId="bk-completed-1" onClose={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByTestId('booking-detail-einvoice-view')).toHaveAttribute(
        'href',
        'https://test.meinvoice.vn/tra-cuu/?sc=LEGACY-CODE-111',
      );
    });
    expect(screen.getByTestId('booking-detail-einvoice-pdf')).toHaveAttribute(
      'href',
      'https://test.meinvoice.vn/tra-cuu/downloadhandler.ashx?type=pdf&code=LEGACY-CODE-111',
    );
  });

  it('BookingsTable: hiện pill HĐ VAT ở tab Tất cả và cột Hoá đơn VAT (Xem HĐ + PDF) ở tab Hoàn thành', async () => {
    getBookings.mockResolvedValue({
      data: [mkCompletedBooking()],
      meta: { page: 1, limit: 10, total: 1, totalPages: 1 },
    });

    render(<BookingsTable />);

    // Tab Tất cả: hiện pill bấm mở thẳng HĐ VAT
    const allTabLink = await screen.findByTestId('booking-alltab-vat-link-bk-completed-1');
    expect(allTabLink).toHaveTextContent('HĐ #00000999');
    expect(allTabLink).toHaveAttribute(
      'href',
      'https://www.meinvoice.vn/tra-cuu/?sc=MISA-CODE-999',
    );

    // Chuyển sang tab Hoàn thành: hiện cột Hoá đơn VAT riêng với nút Xem HĐ và PDF
    await userEvent.click(screen.getByRole('tab', { name: 'Hoàn thành' }));

    const viewBtn = await screen.findByTestId('booking-vat-view-bk-completed-1');
    const pdfBtn = screen.getByTestId('booking-vat-pdf-bk-completed-1');
    expect(viewBtn).toHaveAttribute(
      'href',
      'https://www.meinvoice.vn/tra-cuu/?sc=MISA-CODE-999',
    );
    expect(pdfBtn).toHaveAttribute(
      'href',
      'https://www.meinvoice.vn/tra-cuu/downloadhandler.ashx?type=pdf&code=MISA-CODE-999',
    );
  });

  it('AgentOrdersPage (/agent-portal/orders): hiển thị thông tin HĐĐT MISA và nút Xem HĐ VAT + PDF HĐ cho đơn đại lý đã hoàn thành', async () => {
    listAgentBookings.mockResolvedValue({
      data: [
        {
          id: 'ag-bk-1',
          status: 'COMPLETED',
          serviceType: 'RIDE',
          pickupAddress: { address: 'Hà Nội' },
          dropoffAddress: { address: 'Hải Phòng' },
          finalPrice: 550000,
          tipAmount: 0,
          agentCommissionAmount: 45000,
          agentCommissionPercent: 10,
          customerName: 'Khách Đặt Hộ',
          routeName: null,
          customerPhone: '0912345678',
          passengerNames: ['Khách Đặt Hộ'],
          vatInfo: { companyName: 'Công ty ABC', taxCode: '0101234567' },
          invoice: {
            status: 'ISSUED',
            invNo: '00000777',
            invSeries: '1C26MYY',
            lookupCode: 'AG-TX-777',
            lookupUrl: 'https://www.meinvoice.vn/tra-cuu/?sc=AG-TX-777',
            issuedAt: '2026-12-12T04:00:00.000Z',
            invDate: '2026-12-12',
          },
          createdAt: '2026-12-12T02:00:00.000Z',
        },
      ],
      meta: { page: 1, limit: 50, total: 1, totalPages: 1 },
    });

    render(<AgentOrdersPage />);

    const viewLink = await screen.findByTestId('agent-order-einvoice-view-ag-bk-1');
    const pdfLink = screen.getByTestId('agent-order-einvoice-pdf-ag-bk-1');

    expect(screen.getByTestId('agent-order-einvoice-ag-bk-1')).toHaveTextContent('#00000777');
    expect(viewLink).toHaveAttribute(
      'href',
      'https://www.meinvoice.vn/tra-cuu/?sc=AG-TX-777',
    );
    expect(pdfLink).toHaveAttribute(
      'href',
      'https://www.meinvoice.vn/tra-cuu/downloadhandler.ashx?type=pdf&code=AG-TX-777',
    );
  });
});
