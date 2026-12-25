import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Driver } from '@/lib/types';

const getDrivers = vi.fn();
const getSurvivingProvinces = vi.fn();
const getTransportCompanyList = vi.fn();

vi.mock('@/lib/api', () => ({
  getDrivers: (...a: unknown[]) => getDrivers(...a),
  approveDriver: vi.fn(),
  rejectDriver: vi.fn(),
  assignTransportCompany: vi.fn(),
  assignLinkedTransportCompany: vi.fn(),
  adminUploadDriverLinkedContract: vi.fn(),
  adminDeleteDriverLinkedContract: vi.fn(),
  getTransportCompanyList: (...a: unknown[]) => getTransportCompanyList(...a),
  updateDriverServices: vi.fn(),
  updateDriverProfile: vi.fn(),
  moveDriverBackToPending: vi.fn(),
  getSurvivingProvinces: (...a: unknown[]) => getSurvivingProvinces(...a),
  updateDriverProvinces: vi.fn(),
  getPresignedUrl: vi.fn(),
  uploadToS3: vi.fn(),
  banDriver: vi.fn(),
  unbanDriver: vi.fn(),
  suspendDriver: vi.fn(),
  unsuspendDriver: vi.fn(),
  setDriverHiddenTripLock: vi.fn(),
  updateDriverCsStatus: vi.fn(),
  adminAdjustDriverWallet: vi.fn(),
  getDriverApprovalHistory: vi.fn(async () => []),
  getDriverCallHistory: vi.fn(async () => []),
  recordDriverCall: vi.fn(),
  getDriverReputation: vi.fn(async () => null),
  getDriverRatings: vi.fn(async () => ({ items: [], total: 0 })),
  getDriverNotePresets: vi.fn(async () => []),
  createDriverNotePreset: vi.fn(),
}));

vi.mock('@/hooks/use-toast', () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock('@/hooks/use-mobile', () => ({
  useIsMobile: () => false,
}));

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({
    user: { id: 'admin-1', fullName: 'Admin', role: 'ADMIN', functions: ['drivers'] },
    can: () => true,
    hasFunction: () => true,
  }),
}));

import { DriversTable } from './drivers-table';

const makePendingDriver = (overrides: Partial<Driver>): Driver =>
  ({
    id: 'drv-default',
    name: 'Tài xế mẫu',
    phone: '0900000000',
    isApproved: false,
    isSubmittedForApproval: true,
    rejectionReason: null,
    user: { id: 'usr-default', fullName: 'Tài xế mẫu', phone: '0900000000' },
    provinces: [{ id: 1, name: 'Hà Nội', gisCode: '01' }],
    wallets: { deposit: 0, main: 0 },
    ...overrides,
  }) as Driver;

beforeEach(() => {
  getDrivers.mockReset();
  getSurvivingProvinces.mockReset();
  getTransportCompanyList.mockReset();

  getSurvivingProvinces.mockResolvedValue([]);
  getTransportCompanyList.mockResolvedValue([]);
});

describe('DriversTable — hiển thị HTX gốc và trạng thái HTX liên kết trên danh sách duyệt tài xế', () => {
  it('hiển thị rõ Thuộc HTX và đã/chưa có HTX liên kết cho từng dòng ở tab Chờ duyệt mặc định', async () => {
    const drivers: Driver[] = [
      makePendingDriver({
        id: 'drv-direct-only',
        name: 'Nguyễn Văn A',
        transportCompanyId: 'tc-1',
        transportCompany: { id: 'tc-1', name: 'HTX Vận Tải Thành Đô', isActive: true },
        linkedTransportCompanyId: null,
        linkedTransportCompany: null,
      }),
      makePendingDriver({
        id: 'drv-linked-with-origin',
        name: 'Trần Văn B',
        customTransportCompanyName: 'HTX Vận Tải Hải Dương',
        linkedTransportCompanyId: 'tc-anh-minh',
        linkedTransportCompany: { id: 'tc-anh-minh', name: 'HTX Vận Tải Anh Minh', isActive: true },
      }),
      makePendingDriver({
        id: 'drv-linked-no-origin',
        name: 'Lê Văn C',
        linkedTransportCompanyId: 'tc-xuan-hung',
        linkedTransportCompany: { id: 'tc-xuan-hung', name: 'HTX Xuân Hưng', isActive: true },
      }),
    ];

    getDrivers.mockResolvedValue({ data: drivers, meta: { total: drivers.length, limit: 20 } });

    render(<DriversTable />);

    const rowA = (await screen.findByText('Nguyễn Văn A', {}, { timeout: 3000 })).closest('tr')!;
    expect(within(rowA).getByText('Thuộc HTX:')).toBeInTheDocument();
    expect(within(rowA).getByText('HTX Vận Tải Thành Đô')).toBeInTheDocument();
    expect(within(rowA).getByText('Chưa có HTX liên kết')).toBeInTheDocument();

    const rowB = screen.getByText('Trần Văn B').closest('tr')!;
    expect(within(rowB).getByText('Thuộc HTX:')).toBeInTheDocument();
    expect(within(rowB).getByText('HTX Vận Tải Hải Dương')).toBeInTheDocument();
    expect(within(rowB).getByText('HTX liên kết: HTX Vận Tải Anh Minh')).toBeInTheDocument();
    expect(within(rowB).queryByText('Chưa xác nhận')).not.toBeInTheDocument();

    const rowC = screen.getByText('Lê Văn C').closest('tr')!;
    expect(within(rowC).getByText('Thuộc HTX:')).toBeInTheDocument();
    expect(within(rowC).getByText('Chưa cung cấp')).toBeInTheDocument();
    expect(within(rowC).getByText('HTX liên kết: HTX Xuân Hưng')).toBeInTheDocument();
  });

  it('hiển thị trạng thái Chưa có HTX liên kết trong hộp thoại chi tiết tài xế khi chưa gán HTX liên kết', async () => {
    const user = userEvent.setup();
    const driver = makePendingDriver({
      id: 'drv-detail-unlinked',
      name: 'Phạm Văn D',
      transportCompanyId: 'tc-1',
      transportCompany: { id: 'tc-1', name: 'HTX Phù Đổng', isActive: true },
      linkedTransportCompanyId: null,
      linkedTransportCompany: null,
    });
    getDrivers.mockResolvedValue({ data: [driver], meta: { total: 1, limit: 20 } });

    render(<DriversTable />);

    await user.click(await screen.findByText('Phạm Văn D', {}, { timeout: 3000 }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('HTX Phù Đổng')).toBeInTheDocument();
    expect(within(dialog).getByText('HTX liên kết: Chưa có HTX liên kết')).toBeInTheDocument();
  });
});
