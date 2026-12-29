import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('@/lib/api', () => ({
  API_BASE_URL: 'https://api.test',
  htxGetMe: vi.fn(),
  htxUploadContractTemplate: vi.fn(),
  htxDeleteContractTemplate: vi.fn(),
  htxListDrivers: vi.fn(),
  htxToggleDriverActive: vi.fn(),
  htxGetDriverDetail: vi.fn(),
  htxApproveDriver: vi.fn(),
  htxRejectDriver: vi.fn(),
  htxBanDriver: vi.fn(),
  htxUnbanDriver: vi.fn(),
  htxUploadDriverLinkedContract: vi.fn(),
  htxDeleteDriverLinkedContract: vi.fn(),
  htxRejectDriverESign: vi.fn(),
  htxSetDriverContractNumber: vi.fn(),
  htxDownloadUnsignedContractPdf: vi.fn(),
  htxPrepareUsbTokenSign: vi.fn(),
  htxCompleteUsbTokenSign: vi.fn(),
  htxUploadUsbSignedPdf: vi.fn(),
}));

vi.mock('@/lib/vigo-signer-client', async () => {
  const actual = await vi.importActual<typeof import('@/lib/vigo-signer-client')>(
    '@/lib/vigo-signer-client',
  );
  return {
    ...actual,
    checkVigoSignerHealth: vi.fn(),
    listVigoSignerCertificates: vi.fn(),
    signCmsWithVigoSigner: vi.fn(),
  };
});

const mockToast = vi.fn();
vi.mock('@/hooks/use-toast', () => ({
  useToast: () => ({ toast: mockToast }),
}));

import HtxLinkedDriversPage from './page';
import {
  htxApproveDriver,
  htxCompleteUsbTokenSign,
  htxDownloadUnsignedContractPdf,
  htxGetDriverDetail,
  htxGetMe,
  htxListDrivers,
  htxPrepareUsbTokenSign,
  htxRejectDriverESign,
  htxSetDriverContractNumber,
  htxUploadUsbSignedPdf,
  type HtxDriverDetail,
  type HtxDriverRow,
} from '@/lib/api';
import {
  checkVigoSignerHealth,
  listVigoSignerCertificates,
  signCmsWithVigoSigner,
} from '@/lib/vigo-signer-client';

const linkedRowBase: HtxDriverRow = {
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
  linkedContractFiles: ['uploads/linked-contracts/signed.pdf'],
  hasLinkedContract: true,
};

const linkedDetailBase: HtxDriverDetail = {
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
  linkedContractFiles: ['uploads/linked-contracts/signed.pdf'],
  hasLinkedContract: true,
  createdAt: '2026-12-08T00:00:00Z',
};

const mockCert = {
  thumbprint: 'THUMB-01',
  subject: 'CN=HỢP TÁC XÃ VẬN TẢI ANH MINH, UID=MST:0109998888, C=VN',
  cn: 'HỢP TÁC XÃ VẬN TẢI ANH MINH',
  issuer: 'VNPT Certification Authority',
  serialNumber: '540100AABBCCDD01',
  taxCode: '0109998888',
  validFrom: '2026-01-01T00:00:00.000Z',
  validTo: '2028-01-01T00:00:00.000Z',
  isExpired: false,
  isNotYetValid: false,
  certBase64: 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8A',
};

describe('HtxLinkedDriversPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(htxGetMe).mockResolvedValue({
      id: 'tc-anh-minh',
      name: 'HTX Vận Tải Anh Minh',
      ownerName: 'Trần Văn Hùng',
      taxCode: '0109998888',
      isActive: true,
      isLinkedPartner: true,
      contractTemplateUrl: 'uploads/htx-templates/mau.pdf',
      contractTemplateName: 'Mau_HD_Anh_Minh.pdf',
    });
    vi.mocked(htxListDrivers).mockResolvedValue({
      data: [linkedRowBase],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    vi.mocked(htxGetDriverDetail).mockResolvedValue(linkedDetailBase);
    vi.mocked(htxApproveDriver).mockResolvedValue({ ...linkedDetailBase, isApproved: true });
    vi.mocked(checkVigoSignerHealth).mockResolvedValue({
      ok: true,
      app: 'vigo-signer',
      version: '1.0.0',
      platform: 'windows',
    });
    vi.mocked(listVigoSignerCertificates).mockResolvedValue([mockCert]);
    vi.mocked(htxPrepareUsbTokenSign).mockResolvedValue({
      sessionId: 'sess-123',
      contractNumber: 'HDLK-2026/TCANHM-DRVLNK',
      digestSha256: 'abc',
      dataToSignBase64: 'UERGX0JZVEU=',
      expiresInSec: 600,
      certSummary: {
        subjectCn: mockCert.cn,
        subjectO: mockCert.cn,
        issuerCn: mockCert.issuer,
        issuerO: 'VNPT-CA',
        serialNumber: mockCert.serialNumber,
        taxCode: mockCert.taxCode,
        taxCodeMatch: 'MATCHED',
        validFrom: mockCert.validFrom,
        validTo: mockCert.validTo,
      },
    });
    vi.mocked(signCmsWithVigoSigner).mockResolvedValue({
      pkcs7Base64: 'UEtDUzdfU0lHTkFUVVJF',
    });
  });

  it('gọi htxListDrivers với scope=linked và hiển thị cột HTX gốc + khung mẫu hợp đồng + banner USB Token (không còn chữ ký ảnh PNG)', async () => {
    const { container } = render(<HtxLinkedDriversPage />);

    expect(screen.getByRole('heading', { name: 'Tài xế liên kết' })).toBeInTheDocument();

    await waitFor(() =>
      expect(htxListDrivers).toHaveBeenCalledWith(
        expect.objectContaining({ scope: 'linked' }),
      ),
    );

    expect(await screen.findByText('Vũ Anh Chiến')).toBeInTheDocument();
    expect(screen.getByText('HTX gốc')).toBeInTheDocument();
    expect(screen.getByText('HTX Vận Tải Hà Thành')).toBeInTheDocument();
    expect(await screen.findByText('Mau_HD_Anh_Minh.pdf')).toBeInTheDocument();
    expect(screen.getByText(/Ký số hợp đồng bằng USB Token/i)).toBeInTheDocument();
    expect(screen.queryByText(/Con dấu đỏ HTX/i)).not.toBeInTheDocument();

    // Responsive check: stackBelow="2xl" & action cell is NOT sticky-overlapping the Contract column
    expect(container.querySelector('table[data-stack="2xl"]')).not.toBeNull();
    const actionCell = container.querySelector('td[data-card="actions"]');
    expect(actionCell?.className ?? '').not.toContain('sticky');
  });

  it('khoá nút Duyệt khi tài xế liên kết chưa nộp hợp đồng đã ký', async () => {
    const user = userEvent.setup();
    vi.mocked(htxListDrivers).mockResolvedValueOnce({
      data: [{ ...linkedRowBase, linkedContractFiles: [], hasLinkedContract: false }],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    vi.mocked(htxGetDriverDetail).mockResolvedValueOnce({
      ...linkedDetailBase,
      linkedContractFiles: [],
      hasLinkedContract: false,
    });

    render(<HtxLinkedDriversPage />);
    await screen.findByText('Vũ Anh Chiến');
    await user.click(screen.getByRole('button', { name: /Xem hồ sơ/i }));

    await waitFor(() => expect(htxGetDriverDetail).toHaveBeenCalledWith('drv-linked-1'));
    const disabledBtn = await screen.findByRole('button', { name: /Chưa có HĐ — không thể duyệt/i });
    expect(disabledBtn).toBeDisabled();
  });

  it('mở chi tiết tài xế liên kết đã có hợp đồng giấy cho phép duyệt 1 bước', async () => {
    const user = userEvent.setup();
    render(<HtxLinkedDriversPage />);

    await screen.findByText('Vũ Anh Chiến');
    await user.click(screen.getByRole('button', { name: /Xem hồ sơ/i }));

    await waitFor(() => expect(htxGetDriverDetail).toHaveBeenCalledWith('drv-linked-1'));
    expect(await screen.findByText(/HTX gốc \(trên phù hiệu\)/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Duyệt tài xế/i }));
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Xác nhận duyệt/i }));

    await waitFor(() =>
      expect(htxApproveDriver).toHaveBeenCalledWith(
        'drv-linked-1',
        ['RIDE', 'CARPOOL', 'DELIVERY'],
        '',
      ),
    );
  });

  it('tài xế đã ký điện tử (PENDING_HTX): chủ HTX ký số 1 chạm bằng USB Token (Vigo Signer) & Duyệt tài xế', async () => {
    const user = userEvent.setup();
    const pendingESignRow: HtxDriverRow = {
      ...linkedRowBase,
      linkedContractFiles: [],
      hasLinkedContract: false,
      htxApprovalStatus: 'PENDING_HTX',
      isCurrentHtxElectronicContract: true,
      hasElectronicContract: false,
      contractSignedAt: '2026-12-25T08:00:00Z',
    };
    const pendingESignDetail: HtxDriverDetail = {
      ...linkedDetailBase,
      linkedContractFiles: [],
      hasLinkedContract: false,
      contractNumber: '05/2026/HĐHT-AM',
      htxApprovalStatus: 'PENDING_HTX',
      isCurrentHtxElectronicContract: true,
      hasElectronicContract: false,
      contractSignedAt: '2026-12-25T08:00:00Z',
      contractPdfUrl: 'contracts/htx-driver/drv-linked-1/tc-anh-minh-1700.pdf',
      contractPdfSignedUrl: 'https://r2.example/driver-only.pdf',
      contractSignatureSignedUrl: 'https://r2.example/driver-sig.png',
    };
    vi.mocked(htxListDrivers).mockResolvedValue({
      data: [pendingESignRow],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    vi.mocked(htxGetDriverDetail).mockResolvedValue(pendingESignDetail);
    vi.mocked(htxCompleteUsbTokenSign).mockResolvedValue({
      ...pendingESignDetail,
      isApproved: true,
      htxApprovalStatus: 'HTX_APPROVED',
      hasLinkedContract: true,
      hasElectronicContract: true,
      contractPdfSignedUrl: 'https://r2.example/final-usb-signed.pdf',
      htxSignatureInfo: {
        method: 'USB_TOKEN_PADES',
        signerName: 'Trần Văn Hùng',
        usbToken: {
          mode: 'USB_LOCAL_AGENT',
          subjectCn: mockCert.cn,
          issuerCn: mockCert.issuer,
          serialNumber: mockCert.serialNumber,
          taxCode: mockCert.taxCode,
          taxCodeMatch: 'MATCHED',
          validFrom: mockCert.validFrom,
          validTo: mockCert.validTo,
          signingTime: '2026-12-28T09:00:00.000Z',
          digestAlgorithm: 'SHA-256',
          verified: true,
        },
      },
      signed: true,
      approved: true,
      warnings: [],
      approvalError: null,
      usbToken: {
        mode: 'USB_LOCAL_AGENT',
        subjectCn: mockCert.cn,
        issuerCn: mockCert.issuer,
        serialNumber: mockCert.serialNumber,
        taxCode: mockCert.taxCode,
        taxCodeMatch: 'MATCHED',
        validFrom: mockCert.validFrom,
        validTo: mockCert.validTo,
        signingTime: '2026-12-28T09:00:00.000Z',
        digestAlgorithm: 'SHA-256',
        verified: true,
      },
    });

    render(<HtxLinkedDriversPage />);
    const pendingBtn = await screen.findByRole('button', { name: /Ký số USB \(chờ HTX\)/i });
    await user.click(pendingBtn);

    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByAltText('Chữ ký tài xế')).toBeInTheDocument();
    expect(await within(dialog).findByText(/Đã kết nối Vigo Signer/i)).toBeInTheDocument();
    expect(within(dialog).getByText(mockCert.cn)).toBeInTheDocument();
    // Không còn vẽ chữ ký tay PNG cho HTX và không hiện checkbox tắt/bật dịch vụ
    expect(within(dialog).queryByText(/Vẽ chữ ký trực tiếp/i)).not.toBeInTheDocument();
    expect(within(dialog).queryByLabelText(/Chở khách \(Taxi\)|Bao xe|Đi chung|Giao hàng/i)).not.toBeInTheDocument();

    const signApproveBtn = within(dialog).getByRole('button', {
      name: /Ký số USB Token & Duyệt tài xế/i,
    });
    expect(signApproveBtn).toBeDisabled();

    await user.click(within(dialog).getByLabelText(/Tôi đại diện HTX xác nhận/i));
    expect(signApproveBtn).toBeEnabled();
    await user.click(signApproveBtn);

    await waitFor(() =>
      expect(htxPrepareUsbTokenSign).toHaveBeenCalledWith('drv-linked-1', {
        certBase64: mockCert.certBase64,
        signerName: 'Trần Văn Hùng',
        contractNumber: '05/2026/HĐHT-AM',
      }),
    );
    expect(signCmsWithVigoSigner).toHaveBeenCalledWith('THUMB-01', 'UERGX0JZVEU=');
    await waitFor(() =>
      expect(htxCompleteUsbTokenSign).toHaveBeenCalledWith(
        'drv-linked-1',
        expect.objectContaining({
          sessionId: 'sess-123',
          pkcs7Base64: 'UEtDUzdfU0lHTkFUVVJF',
          approveAfterSign: true,
          enabledServices: ['RIDE', 'CARPOOL', 'DELIVERY'],
        }),
      ),
    );
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Đã ký số USB Token & duyệt tài xế' }),
    );
  });

  it('partial failure khi duyệt (DRV_007): vẫn giữ hợp đồng đã ký số USB Token & hiển thị thẻ chứng thư xác thực', async () => {
    const user = userEvent.setup();
    const pendingDetail: HtxDriverDetail = {
      ...linkedDetailBase,
      linkedContractFiles: [],
      hasLinkedContract: false,
      contractNumber: '05/2026/HĐHT-AM',
      htxApprovalStatus: 'PENDING_HTX',
      isCurrentHtxElectronicContract: true,
      contractPdfSignedUrl: 'https://r2.example/driver-only.pdf',
    };
    vi.mocked(htxListDrivers).mockResolvedValue({
      data: [{
        ...linkedRowBase,
        linkedContractFiles: [],
        hasLinkedContract: false,
        htxApprovalStatus: 'PENDING_HTX',
        isCurrentHtxElectronicContract: true,
      }],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    vi.mocked(htxGetDriverDetail).mockResolvedValue(pendingDetail);
    const usbTokenInfo = {
      mode: 'USB_LOCAL_AGENT',
      subjectCn: mockCert.cn,
      issuerCn: mockCert.issuer,
      serialNumber: mockCert.serialNumber,
      taxCode: mockCert.taxCode,
      taxCodeMatch: 'MATCHED',
      validFrom: mockCert.validFrom,
      validTo: mockCert.validTo,
      signingTime: '2026-12-28T09:10:00Z',
      digestAlgorithm: 'SHA-256',
      verified: true,
    };
    vi.mocked(htxCompleteUsbTokenSign).mockResolvedValue({
      ...pendingDetail,
      isApproved: false,
      htxApprovalStatus: 'HTX_APPROVED',
      hasLinkedContract: true,
      hasElectronicContract: true,
      htxApprovedAt: '2026-12-28T09:10:00Z',
      contractPdfSignedUrl: 'https://r2.example/final-2party.pdf',
      htxSignatureInfo: {
        method: 'USB_TOKEN_PADES',
        signerName: mockCert.cn,
        usbToken: usbTokenInfo,
      },
      signed: true,
      approved: false,
      warnings: [],
      approvalError: {
        code: 'DRV_007',
        message: 'Biển số xe đã được một tài xế khác sử dụng trên hệ thống.',
      },
      usbToken: usbTokenInfo,
    });

    render(<HtxLinkedDriversPage />);
    await user.click(await screen.findByRole('button', { name: /Ký số USB \(chờ HTX\)/i }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText(mockCert.cn);

    await user.click(within(dialog).getByLabelText(/Tôi đại diện HTX xác nhận/i));
    await user.click(
      within(dialog).getByRole('button', { name: /Ký số USB Token & Duyệt tài xế/i }),
    );

    await waitFor(() =>
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({
          variant: 'destructive',
          title: 'Đã ký số hợp đồng, nhưng chưa duyệt được tài xế',
          description: 'Biển số xe đã được một tài xế khác sử dụng trên hệ thống.',
        }),
      ),
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(within(dialog).getByText('Đã ký số USB Token')).toBeInTheDocument();
    expect(
      within(dialog).getByText(/Chữ ký số USB Token đã xác thực mật mã/i),
    ).toBeInTheDocument();
  });

  it('từ chối hợp đồng điện tử gọi htxRejectDriverESign mà không làm từ chối hồ sơ KYC', async () => {
    const user = userEvent.setup();
    const pendingDetail: HtxDriverDetail = {
      ...linkedDetailBase,
      linkedContractFiles: [],
      hasLinkedContract: false,
      contractNumber: '05/2026/HĐHT-AM',
      htxApprovalStatus: 'PENDING_HTX',
      isCurrentHtxElectronicContract: true,
    };
    vi.mocked(htxListDrivers).mockResolvedValue({
      data: [{
        ...linkedRowBase,
        linkedContractFiles: [],
        hasLinkedContract: false,
        htxApprovalStatus: 'PENDING_HTX',
        isCurrentHtxElectronicContract: true,
      }],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    vi.mocked(htxGetDriverDetail).mockResolvedValue(pendingDetail);
    vi.mocked(htxRejectDriverESign).mockResolvedValue({
      ...pendingDetail,
      htxApprovalStatus: 'HTX_REJECTED',
      contractRejectionReason: 'Chữ ký mờ quá',
    });

    render(<HtxLinkedDriversPage />);
    await user.click(await screen.findByRole('button', { name: /Ký số USB \(chờ HTX\)/i }));
    const dialog = await screen.findByRole('dialog');

    await user.click(within(dialog).getByRole('button', { name: /Từ chối hợp đồng/i }));
    await user.type(within(dialog).getByLabelText(/Lý do yêu cầu tài xế ký lại/i), 'Chữ ký mờ quá');
    await user.click(within(dialog).getByRole('button', { name: /Xác nhận từ chối HĐ/i }));

    await waitFor(() =>
      expect(htxRejectDriverESign).toHaveBeenCalledWith('drv-linked-1', 'Chữ ký mờ quá'),
    );
    expect(await within(dialog).findByText('HĐ ĐT bị từ chối')).toBeInTheDocument();
  });

  it('Luồng B (không cài Vigo Signer): chuyển sang ký ngoài, tải PDF chưa ký và tải lên PDF đã ký số', async () => {
    const user = userEvent.setup();
    vi.mocked(checkVigoSignerHealth).mockResolvedValue(null);
    const pendingDetail: HtxDriverDetail = {
      ...linkedDetailBase,
      linkedContractFiles: [],
      hasLinkedContract: false,
      contractNumber: '05/2026/HĐHT-AM',
      htxApprovalStatus: 'PENDING_HTX',
      isCurrentHtxElectronicContract: true,
    };
    vi.mocked(htxListDrivers).mockResolvedValue({
      data: [{
        ...linkedRowBase,
        linkedContractFiles: [],
        hasLinkedContract: false,
        htxApprovalStatus: 'PENDING_HTX',
        isCurrentHtxElectronicContract: true,
      }],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    vi.mocked(htxGetDriverDetail).mockResolvedValue(pendingDetail);
    vi.mocked(htxDownloadUnsignedContractPdf).mockResolvedValue({
      blob: new Blob(['%PDF-1.7'], { type: 'application/pdf' }),
      filename: 'Hop-dong-HDLK.pdf',
    });
    vi.mocked(htxUploadUsbSignedPdf).mockResolvedValue({
      ...pendingDetail,
      htxApprovalStatus: 'HTX_APPROVED',
      hasLinkedContract: true,
      hasElectronicContract: true,
      signed: true,
      approved: false,
      warnings: [],
      approvalError: null,
      usbToken: null,
    });

    const createObjectUrlSpy = vi
      .spyOn(URL, 'createObjectURL')
      .mockReturnValue('blob:http://localhost/test');
    const revokeObjectUrlSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    render(<HtxLinkedDriversPage />);
    await user.click(await screen.findByRole('button', { name: /Ký số USB \(chờ HTX\)/i }));
    const dialog = await screen.findByRole('dialog');

    expect(
      await within(dialog).findByText(/Chưa phát hiện Vigo Signer đang chạy/i),
    ).toBeInTheDocument();

    await user.click(
      within(dialog).getByRole('button', { name: /Hoặc ký ngoài không cần tải tiện ích/i }),
    );
    await user.click(
      within(dialog).getByRole('button', { name: /Tải PDF hợp đồng chưa ký/i }),
    );
    await waitFor(() =>
      expect(htxDownloadUnsignedContractPdf).toHaveBeenCalledWith(
        'drv-linked-1',
        '05/2026/HĐHT-AM',
      ),
    );

    const fileInput = dialog.querySelector('input[type="file"][accept*="pdf"]') as HTMLInputElement;
    expect(fileInput).not.toBeNull();
    const signedFile = new File(['%PDF-1.7-signed'], 'da-ky-usb.pdf', { type: 'application/pdf' });
    await user.upload(fileInput, signedFile);

    await user.click(within(dialog).getByLabelText(/Tôi đại diện HTX xác nhận/i));
    await user.click(
      within(dialog).getByRole('button', { name: /Chỉ xác thực & Lưu PDF/i }),
    );

    await waitFor(() =>
      expect(htxUploadUsbSignedPdf).toHaveBeenCalledWith(
        'drv-linked-1',
        signedFile,
        expect.objectContaining({
          contractNumber: '05/2026/HĐHT-AM',
          approveAfterSign: false,
        }),
      ),
    );

    createObjectUrlSpy.mockRestore();
    revokeObjectUrlSpy.mockRestore();
  });

  it('Chủ HTX nhập và lưu Số hợp đồng cho tài xế ngay trong hộp thoại hồ sơ trước khi tài xế ký', async () => {
    const user = userEvent.setup();
    vi.mocked(htxSetDriverContractNumber).mockResolvedValue({
      ...linkedDetailBase,
      contractNumber: '12/2026/HĐHT-AM',
      htxSignatureInfo: { contractNumber: '12/2026/HĐHT-AM' },
    });

    render(<HtxLinkedDriversPage />);
    await screen.findByText('Vũ Anh Chiến');
    await user.click(screen.getByRole('button', { name: /Xem hồ sơ/i }));

    const dialog = await screen.findByRole('dialog');
    const input = await within(dialog).findByLabelText(/Số hợp đồng HTX cấp/i);
    await user.type(input, '12/2026/HĐHT-AM');
    await user.click(within(dialog).getByRole('button', { name: /Lưu số HĐ/i }));

    await waitFor(() =>
      expect(htxSetDriverContractNumber).toHaveBeenCalledWith('drv-linked-1', '12/2026/HĐHT-AM'),
    );
    expect(await within(dialog).findByText('12/2026/HĐHT-AM')).toBeInTheDocument();
  });
});
