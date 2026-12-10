import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('@/lib/api', () => ({
  API_BASE_URL: 'https://api.test',
  htxListDrivers: vi.fn(),
  htxToggleDriverActive: vi.fn(),
  htxGetDriverDetail: vi.fn(),
  htxApproveDriver: vi.fn(),
  htxRejectDriver: vi.fn(),
  htxBanDriver: vi.fn(),
  htxUnbanDriver: vi.fn(),
  getHtxContractPreview: vi.fn(),
  htxSignContract: vi.fn(),
  htxRejectContract: vi.fn(),
}));

vi.mock('@/hooks/use-toast', () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

import HtxLinkedDriversPage from './page';
import {
  htxApproveDriver,
  htxGetDriverDetail,
  htxListDrivers,
  type HtxDriverDetail,
  type HtxDriverRow,
} from '@/lib/api';

const linkedRow: HtxDriverRow = {
  id: 'drv-linked-1',
  userId: 'u-linked-1',
  fullName: 'Vũ Anh Chiến',
  phone: '0336262162',
  avatar: null,
  status: 'OFFLINE',
  isActive: true,
  isApproved: false,
  isSubmittedForApproval: true,
  rejectionReason: null,
  isBanned: false,
  bannedAt: null,
  canUnban: false,
  createdAt: '2026-12-08T00:00:00Z',
  vehicleRegistration: { plateNumber: '35H-12577', seats: 5 },
  tripCount: 0,
  lifetimeIncome: 0,
  lifetimeTax: 0,
  htxApprovalStatus: 'NONE',
  linkedTransportCompanyId: 'tc-anh-minh',
  isLinkedDriver: true,
  originalTransportCompanyName: 'HTX Vận Tải Hà Thành',
};

const linkedDetail: HtxDriverDetail = {
  id: 'drv-linked-1',
  userId: 'u-linked-1',
  fullName: 'Vũ Anh Chiến',
  phone: '0336262162',
  avatar: null,
  status: 'OFFLINE',
  isActive: true,
  isApproved: false,
  isSubmittedForApproval: true,
  rejectionReason: null,
  isBanned: false,
  bannedAt: null,
  canUnban: false,
  enabledServices: ['RIDE'],
  licenseImages: ['lic.jpg'],
  cccdImages: ['cccd.jpg'],
  vehicleRegistration: { plateNumber: '35H-12577', brand: 'VinFast', model: 'Limo Green', seats: 7 },
  htxConfirmationImage: null,
  linkedTransportCompanyId: 'tc-anh-minh',
  isLinkedDriver: true,
  originalTransportCompanyName: 'HTX Vận Tải Hà Thành',
  createdAt: '2026-12-08T00:00:00Z',
};

describe('HtxLinkedDriversPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(htxListDrivers).mockResolvedValue({
      data: [linkedRow],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    vi.mocked(htxGetDriverDetail).mockResolvedValue(linkedDetail);
    vi.mocked(htxApproveDriver).mockResolvedValue({ ...linkedDetail, isApproved: true });
  });

  it('gọi htxListDrivers với scope=linked và hiển thị cột HTX gốc', async () => {
    render(<HtxLinkedDriversPage />);

    expect(screen.getByRole('heading', { name: 'Tài xế liên kết' })).toBeInTheDocument();

    await waitFor(() =>
      expect(htxListDrivers).toHaveBeenCalledWith(
        expect.objectContaining({ scope: 'linked' }),
      ),
    );

    expect(await screen.findByText('Vũ Anh Chiến')).toBeInTheDocument();
    expect(screen.getByText('HTX gốc')).toBeInTheDocument();
    expect(screen.getByText('HTX Vận Tải Hà Thành')).toBeInTheDocument();
  });

  it('mở chi tiết tài xế liên kết hiển thị HTX gốc và cho phép duyệt hồ sơ', async () => {
    const user = userEvent.setup();
    render(<HtxLinkedDriversPage />);

    await screen.findByText('Vũ Anh Chiến');
    await user.click(screen.getByRole('button', { name: /Xem hồ sơ/i }));

    await waitFor(() => expect(htxGetDriverDetail).toHaveBeenCalledWith('drv-linked-1'));
    expect(await screen.findByText(/HTX gốc \(trên phù hiệu\)/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Duyệt tài xế/i }));
    await user.click(screen.getByRole('button', { name: /Xác nhận duyệt/i }));

    await waitFor(() => expect(htxApproveDriver).toHaveBeenCalledWith('drv-linked-1', ['RIDE'], ''));
  });
});
