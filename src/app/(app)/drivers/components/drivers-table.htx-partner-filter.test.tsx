import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const getDrivers = vi.fn();
const getSurvivingProvinces = vi.fn();
const getTransportCompanyList = vi.fn();

vi.mock('@/lib/api', () => ({
  getDrivers: (...a: unknown[]) => getDrivers(...a),
  approveDriver: vi.fn(),
  rejectDriver: vi.fn(),
  assignTransportCompany: vi.fn(),
  assignLinkedTransportCompany: vi.fn(),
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

const toast = vi.fn();
vi.mock('@/hooks/use-toast', () => ({
  useToast: () => ({ toast }),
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

const TC_ID = '11111111-1111-4111-8111-111111111111';

beforeEach(() => {
  getDrivers.mockReset();
  getSurvivingProvinces.mockReset();
  getTransportCompanyList.mockReset();
  toast.mockReset();

  getDrivers.mockResolvedValue({ data: [], meta: { total: 0, limit: 20 } });
  getSurvivingProvinces.mockResolvedValue([]);
  getTransportCompanyList.mockResolvedValue([
    { id: TC_ID, name: 'HTX Anh Minh', isLinkedPartner: true, isActive: true },
  ]);
});

describe('DriversTable — truyền tham số lọc HTX đối tác & HTX cụ thể lên getDrivers', () => {
  it('truyền htxPartnerType=partner + anyTransportCompanyId khi chọn Đã partner HTX và 1 HTX cụ thể', async () => {
    const user = userEvent.setup();
    render(<DriversTable />);

    await waitFor(() => expect(getTransportCompanyList).toHaveBeenCalled());

    const partnerCombo = screen
      .getAllByRole('combobox')
      .find((el) => el.textContent?.includes('HTX đối tác: tất cả'))!;
    await user.click(partnerCombo);
    await user.click(await screen.findByRole('option', { name: 'Đã partner HTX (trực tiếp / liên kết)' }));

    const companyCombo = screen
      .getAllByRole('combobox')
      .find((el) => el.textContent?.includes('Tất cả HTX'))!;
    await user.click(companyCombo);
    await user.click(await screen.findByRole('option', { name: /HTX Anh Minh/ }));

    await waitFor(
      () =>
        expect(getDrivers).toHaveBeenCalledWith(
          expect.objectContaining({
            htxPartnerType: 'partner',
            anyTransportCompanyId: TC_ID,
          }),
        ),
      { timeout: 2000 },
    );
  });

  it('chuyển sang HTX liên kết + HTX cụ thể thì truyền linkedTransportCompanyId (không truyền anyTransportCompanyId)', async () => {
    const user = userEvent.setup();
    render(<DriversTable />);

    await waitFor(() => expect(getTransportCompanyList).toHaveBeenCalled());

    const partnerCombo = screen
      .getAllByRole('combobox')
      .find((el) => el.textContent?.includes('HTX đối tác: tất cả'))!;
    await user.click(partnerCombo);
    await user.click(await screen.findByRole('option', { name: 'HTX liên kết' }));

    const companyCombo = screen
      .getAllByRole('combobox')
      .find((el) => el.textContent?.includes('Tất cả HTX'))!;
    await user.click(companyCombo);
    await user.click(await screen.findByRole('option', { name: /HTX Anh Minh/ }));

    await waitFor(
      () => {
        const lastCall = getDrivers.mock.calls.at(-1)?.[0];
        expect(lastCall).toMatchObject({
          htxPartnerType: 'linked',
          linkedTransportCompanyId: TC_ID,
        });
        expect(lastCall?.anyTransportCompanyId).toBeUndefined();
      },
      { timeout: 2000 },
    );
  });

  it('chuyển sang HTX trực tiếp + HTX cụ thể thì truyền transportCompanyId', async () => {
    const user = userEvent.setup();
    render(<DriversTable />);

    await waitFor(() => expect(getTransportCompanyList).toHaveBeenCalled());

    const partnerCombo = screen
      .getAllByRole('combobox')
      .find((el) => el.textContent?.includes('HTX đối tác: tất cả'))!;
    await user.click(partnerCombo);
    await user.click(await screen.findByRole('option', { name: 'HTX trực tiếp' }));

    const companyCombo = screen
      .getAllByRole('combobox')
      .find((el) => el.textContent?.includes('Tất cả HTX'))!;
    await user.click(companyCombo);
    await user.click(await screen.findByRole('option', { name: /HTX Anh Minh/ }));

    await waitFor(
      () => {
        const lastCall = getDrivers.mock.calls.at(-1)?.[0];
        expect(lastCall).toMatchObject({
          htxPartnerType: 'direct',
          transportCompanyId: TC_ID,
        });
        expect(lastCall?.anyTransportCompanyId).toBeUndefined();
      },
      { timeout: 2000 },
    );
  });
});
