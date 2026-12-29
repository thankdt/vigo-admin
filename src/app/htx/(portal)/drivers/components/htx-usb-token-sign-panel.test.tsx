import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('@/lib/api', () => ({
  htxSetDriverContractNumber: vi.fn(),
  htxDownloadUnsignedContractPdf: vi.fn(),
  htxPrepareUsbTokenSign: vi.fn(),
  htxCompleteUsbTokenSign: vi.fn(),
  htxUploadUsbSignedPdf: vi.fn(),
  htxRejectDriverESign: vi.fn(),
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

vi.mock('@/hooks/use-toast', () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

import {
  HtxUsbSignatureVerifiedCard,
  HtxUsbTokenSignPanel,
} from './htx-usb-token-sign-panel';
import {
  checkVigoSignerHealth,
  listVigoSignerCertificates,
} from '@/lib/vigo-signer-client';

describe('HtxUsbTokenSignPanel & HtxUsbSignatureVerifiedCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(checkVigoSignerHealth).mockResolvedValue({
      ok: true,
      app: 'vigo-signer',
      version: '1.0.0',
      platform: 'windows',
    });
  });

  it('chặn ký và cảnh báo đỏ ngay khi USB Token đang cắm có MST khác MST của HTX', async () => {
    const user = userEvent.setup();
    vi.mocked(listVigoSignerCertificates).mockResolvedValue([
      {
        thumbprint: 'WRONG-MST',
        subject: 'CN=CÔNG TY KHÁC, UID=MST:0309991111',
        cn: 'CÔNG TY KHÁC',
        issuer: 'Viettel-CA',
        serialNumber: 'AABB',
        taxCode: '0309991111',
        validFrom: '2026-01-01T00:00:00Z',
        validTo: '2028-01-01T00:00:00Z',
        isExpired: false,
        certBase64: 'AAA',
      },
    ]);

    render(
      <HtxUsbTokenSignPanel
        driverId="drv-1"
        driverDisplayName="Lái xe A"
        company={{ id: 'tc-1', name: 'HTX A', taxCode: '0109998888' } as any}
        contractNumber="05/2026/HĐHT-AM"
        showApproveOption={true}
        onSigned={vi.fn()}
      />,
    );

    expect(
      await screen.findByText(/không khớp với MST của HTX \(0109998888\)/i),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText(/Chở khách \(Taxi\)|Bao xe|Đi chung|Giao hàng/i)).not.toBeInTheDocument();

    await user.click(screen.getByLabelText(/Tôi đại diện HTX xác nhận/i));
    expect(
      screen.getByRole('button', { name: /Ký số USB Token & Duyệt tài xế/i }),
    ).toBeDisabled();
  });

  it('chặn ký khi chứng thư số USB Token đã hết hạn', async () => {
    const user = userEvent.setup();
    vi.mocked(listVigoSignerCertificates).mockResolvedValue([
      {
        thumbprint: 'EXPIRED-CERT',
        subject: 'CN=HTX A, UID=MST:0109998888',
        cn: 'HTX A',
        issuer: 'VNPT-CA',
        serialNumber: 'CCDD',
        taxCode: '0109998888',
        validFrom: '2023-01-01T00:00:00Z',
        validTo: '2024-01-01T00:00:00Z',
        isExpired: true,
        certBase64: 'BBB',
      },
    ]);

    render(
      <HtxUsbTokenSignPanel
        driverId="drv-1"
        driverDisplayName="Lái xe A"
        company={{ id: 'tc-1', name: 'HTX A', taxCode: '0109998888' } as any}
        contractNumber="05/2026/HĐHT-AM"
        showApproveOption={false}
        onSigned={vi.fn()}
      />,
    );

    expect(await screen.findByText(/Đã hết hạn/i)).toBeInTheDocument();
    await user.click(screen.getByLabelText(/Tôi đại diện HTX xác nhận/i));
    expect(
      screen.getByRole('button', { name: /Ký số bằng USB Token/i }),
    ).toBeDisabled();
  });

  it('HtxUsbSignatureVerifiedCard hiển thị đầy đủ chủ thể, MST, CA, serial và badge Khớp MST HTX', () => {
    render(
      <HtxUsbSignatureVerifiedCard
        htxApprovedAt="2026-12-28T09:00:00.000Z"
        htxSignatureInfo={{
          method: 'USB_TOKEN_PADES',
          signerName: 'HỢP TÁC XÃ ANH MINH',
          usbToken: {
            mode: 'USB_LOCAL_AGENT',
            subjectCn: 'HỢP TÁC XÃ ANH MINH',
            issuerCn: 'VNPT Certification Authority',
            serialNumber: '540100AABBCCDD01',
            taxCode: '0109998888',
            taxCodeMatch: 'MATCHED',
            validFrom: '2026-01-01T00:00:00.000Z',
            validTo: '2028-01-01T00:00:00.000Z',
            signingTime: '2026-12-28T09:00:00.000Z',
            digestAlgorithm: 'SHA-256',
            verified: true,
          },
        }}
      />,
    );

    expect(screen.getByText(/Chữ ký số USB Token đã xác thực mật mã/i)).toBeInTheDocument();
    expect(screen.getByText('Khớp MST HTX')).toBeInTheDocument();
    expect(screen.getByText('HỢP TÁC XÃ ANH MINH')).toBeInTheDocument();
    expect(screen.getByText('0109998888')).toBeInTheDocument();
    expect(screen.getByText('VNPT Certification Authority')).toBeInTheDocument();
    expect(screen.getByText('540100AABBCCDD01')).toBeInTheDocument();
  });

  it('chặn ký số USB Token và hiện cảnh báo khi HTX chưa cấp số hợp đồng', async () => {
    const user = userEvent.setup();
    vi.mocked(listVigoSignerCertificates).mockResolvedValue([
      {
        thumbprint: 'OK-CERT',
        subject: 'CN=HTX A, UID=MST:0109998888',
        cn: 'HTX A',
        issuer: 'VNPT-CA',
        serialNumber: '1122',
        taxCode: '0109998888',
        validFrom: '2026-01-01T00:00:00Z',
        validTo: '2028-01-01T00:00:00Z',
        isExpired: false,
        certBase64: 'CCC',
      },
    ]);

    render(
      <HtxUsbTokenSignPanel
        driverId="drv-1"
        driverDisplayName="Lái xe A"
        company={{ id: 'tc-1', name: 'HTX A', taxCode: '0109998888' } as any}
        contractNumber={null}
        showApproveOption={false}
        onSigned={vi.fn()}
      />,
    );

    expect(
      await screen.findByText(/Vui lòng nhập và bấm/i),
    ).toBeInTheDocument();
    await user.click(screen.getByLabelText(/Tôi đại diện HTX xác nhận/i));
    expect(
      screen.getByRole('button', { name: /Ký số bằng USB Token/i }),
    ).toBeDisabled();
  });
});
