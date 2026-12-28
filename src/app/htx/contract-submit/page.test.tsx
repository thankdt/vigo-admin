import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import HtxPublicContractSubmitPage from './page';

const mockGetSearchParam = vi.fn();

vi.mock('next/navigation', () => ({
  useSearchParams: () => ({
    get: mockGetSearchParam,
  }),
}));

const mockPublicGetTemplate = vi.fn();
const mockPublicLookup = vi.fn();
const mockPublicSubmit = vi.fn();
const mockPublicPreviewESign = vi.fn();
const mockPublicSignESign = vi.fn();

vi.mock('@/lib/api', () => ({
  API_BASE_URL: 'https://api.test',
  publicGetHtxContractTemplate: (...args: any[]) => mockPublicGetTemplate(...args),
  publicLookupLinkedContractDriver: (...args: any[]) => mockPublicLookup(...args),
  publicSubmitLinkedContract: (...args: any[]) => mockPublicSubmit(...args),
  publicPreviewLinkedESign: (...args: any[]) => mockPublicPreviewESign(...args),
  publicSignLinkedContract: (...args: any[]) => mockPublicSignESign(...args),
}));

function installCanvasMocks() {
  const ctx = {
    save: vi.fn(),
    restore: vi.fn(),
    setTransform: vi.fn(),
    scale: vi.fn(),
    fillRect: vi.fn(),
    drawImage: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as any);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb) => {
    cb(new Blob(['png-signature'], { type: 'image/png' }));
  });
}

const baseHtx = {
  id: '12b879ad-96cd-48d3-9b9a-c137c87d91fd',
  name: 'HTX Vận Tải Anh Minh',
  htxHotline: '0984535885',
  contractTemplateUrl: 'uploads/htx-templates/mau-hd-anh-minh.pdf',
  contractTemplateName: 'Mau-HD-Anh-Minh.pdf',
  contractTemplateUpdatedAt: '2026-12-10T03:00:00.000Z',
};

const baseLookup = {
  maskedName: 'Nguyễn *** Nam',
  maskedPlate: '35H-*****',
  requiresPlateVerify: true,
  hasContractNumber: true,
  isApproved: false,
  isBanned: false,
  hasSubmittedContract: false,
  submittedFileCount: 0,
  linkedContractUploadedAt: null,
  htxApprovalStatus: 'NONE',
  isCurrentHtxElectronicContract: false,
  hasElectronicContract: false,
  contractSignedAt: null,
  htxApprovedAt: null,
  contractRejectionReason: null,
  canElectronicSign: true,
  htx: baseHtx,
};

const basePreview = {
  contractNumber: '05/2026/HĐHT-AM',
  hasContractNumber: true,
  signDate: 'Ngày 25 tháng 12 năm 2026',
  linkedHtx: {
    id: baseHtx.id,
    name: baseHtx.name,
    address: 'Hà Nội',
    taxCode: '0109998888',
    representative: 'Ông Trần Văn Hùng',
    phone: '0984535885',
    province: 'Hà Nội',
  },
  driverInfo: {
    fullName: 'Nguyễn Văn Nam',
    phone: '0912345678',
    licenseNumber: '790123456789',
    plateNumber: '35H-12577',
    brand: 'VinFast',
    model: 'VF e34',
    color: 'Trắng',
    year: '2024',
    seats: 5,
    operatingProvince: 'Ninh Bình',
    originalHtxName: 'HTX Gốc Ninh Bình',
  },
  platform: {
    name: 'CÔNG TY CỔ PHẦN CÔNG NGHỆ VIGO',
    address: 'Tầng 6, Số 14 Pháo Đài Láng, Hà Nội',
    taxCode: '0110398492',
  },
  terms: [
    '1. Điều khoản phạm vi hợp tác.',
    '2. Điều khoản nghĩa vụ tài xế.',
  ],
  htxApprovalStatus: 'NONE',
  isCurrentHtxElectronicContract: false,
  isApproved: false,
  isBanned: false,
  canSign: true,
  contractSignedAt: null,
  htxApprovedAt: null,
  contractRejectionReason: null,
  contractPdfSignedUrl: null,
  htxSignerName: null,
};

describe('HtxPublicContractSubmitPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    installCanvasMocks();
    mockGetSearchParam.mockImplementation((key: string) =>
      key === 'tc' ? baseHtx.id : null,
    );
    mockPublicGetTemplate.mockResolvedValue(baseHtx);
    if (!URL.createObjectURL) {
      Object.defineProperty(URL, 'createObjectURL', {
        writable: true,
        value: vi.fn(() => 'blob:preview'),
      });
    }
    if (!URL.revokeObjectURL) {
      Object.defineProperty(URL, 'revokeObjectURL', {
        writable: true,
        value: vi.fn(),
      });
    }
  });

  it('luồng ký điện tử mặc định: tra SĐT -> xác minh 4 số cuối biển số -> xem HĐ -> vẽ chữ ký -> gửi thành công', async () => {
    const user = userEvent.setup();
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    mockPublicLookup.mockResolvedValue(baseLookup);
    mockPublicPreviewESign.mockResolvedValue(basePreview);
    mockPublicSignESign.mockResolvedValue({
      contractNumber: '05/2026/HĐHT-AM',
      contractSignedAt: '2026-12-25T09:00:00.000Z',
      htxApprovalStatus: 'PENDING_HTX',
      contractPdfUrl: 'contracts/htx-driver/drv-1/tc-1-170000.pdf',
      contractPdfSignedUrl: 'https://r2.example/signed-driver.pdf',
      htxName: 'HTX Vận Tải Anh Minh',
    });

    render(<HtxPublicContractSubmitPage />);
    expect(await screen.findByText('HTX Vận Tải Anh Minh')).toBeInTheDocument();

    // Bước 1: tra cứu SĐT
    await user.type(screen.getByPlaceholderText(/0912345678/i), '0912345678');
    await user.click(screen.getByRole('button', { name: /Tra cứu hồ sơ/i }));

    expect(await screen.findByText('Nguyễn *** Nam')).toBeInTheDocument();
    expect(screen.getByText('35H-*****')).toBeInTheDocument();

    // Tab Ký điện tử trực tiếp mở sẵn: nhập 4 số cuối biển số và xem hợp đồng
    await user.type(screen.getByLabelText(/4 số cuối biển số/i), '2577');
    await user.click(screen.getByRole('button', { name: /Xem nội dung hợp đồng/i }));

    await waitFor(() =>
      expect(mockPublicPreviewESign).toHaveBeenCalledWith('0912345678', '2577'),
    );
    expect(await screen.findByText(/05\/2026\/HĐHT-AM/)).toBeInTheDocument();
    expect(screen.getByText('HTX Gốc Ninh Bình')).toBeInTheDocument();
    expect(screen.getByText('1. Điều khoản phạm vi hợp tác.')).toBeInTheDocument();

    const submitBtn = screen.getByRole('button', { name: /Ký điện tử & Gửi hợp đồng/i });
    expect(submitBtn).toBeDisabled();

    // Đồng ý điều khoản + ký tay lên canvas
    await user.click(screen.getByLabelText(/Tôi đã đọc kỹ/i));
    const canvas = screen.getByLabelText(/Khung chữ ký tay của tài xế/i);
    fireEvent.pointerDown(canvas, { clientX: 10, clientY: 15, button: 0, pointerId: 1 });
    fireEvent.pointerMove(canvas, { clientX: 60, clientY: 35, pointerId: 1 });
    fireEvent.pointerUp(canvas, { pointerId: 1 });

    expect(submitBtn).toBeEnabled();
    await user.click(submitBtn);

    await waitFor(() =>
      expect(mockPublicSignESign).toHaveBeenCalledWith(
        '0912345678',
        '2577',
        expect.any(Blob),
      ),
    );
    expect(await screen.findByText(/Ký điện tử hợp đồng thành công/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Xem \/ Tải PDF đã ký/i }));
    expect(openSpy).toHaveBeenCalledWith(
      'https://r2.example/signed-driver.pdf',
      '_blank',
    );

    // P1-7: Bấm "Ký lại chữ ký khác" phải mở lại khung ký mà không cần F5
    await user.click(screen.getByRole('button', { name: /Ký lại chữ ký khác/i }));
    expect(screen.getByRole('button', { name: /Ký điện tử & Gửi hợp đồng/i })).toBeDisabled();
    openSpy.mockRestore();
  });

  it('hiển thị lý do từ chối khi hợp đồng điện tử bị HTX từ chối và cho phép tải PDF khi đã duyệt', async () => {
    const user = userEvent.setup();
    mockPublicLookup.mockResolvedValueOnce({
      ...baseLookup,
      htxApprovalStatus: 'HTX_REJECTED',
      isCurrentHtxElectronicContract: true,
      contractRejectionReason: 'Chữ ký quá mờ, vui lòng ký rõ hơn',
    });

    render(<HtxPublicContractSubmitPage />);
    await user.type(screen.getByPlaceholderText(/0912345678/i), '0912345678');
    await user.click(screen.getByRole('button', { name: /Tra cứu hồ sơ/i }));

    expect(await screen.findByText(/HTX yêu cầu ký lại hợp đồng điện tử/i)).toBeInTheDocument();
    expect(screen.getByText(/Chữ ký quá mờ, vui lòng ký rõ hơn/i)).toBeInTheDocument();

    // Hồ sơ đã duyệt + HTX_APPROVED vẫn cho nhập 4 số cuối biển số để mở PDF
    mockPublicLookup.mockResolvedValueOnce({
      ...baseLookup,
      isApproved: true,
      htxApprovalStatus: 'HTX_APPROVED',
      isCurrentHtxElectronicContract: true,
      hasElectronicContract: true,
      htxApprovedAt: '2026-12-25T10:00:00.000Z',
    });
    mockPublicPreviewESign.mockResolvedValueOnce({
      ...basePreview,
      isApproved: true,
      htxApprovalStatus: 'HTX_APPROVED',
      isCurrentHtxElectronicContract: true,
      canSign: false,
      contractPdfSignedUrl: 'https://r2.example/final-2party.pdf',
    });

    await user.click(screen.getByRole('button', { name: /Tra cứu hồ sơ/i }));
    expect(await screen.findByText(/Tài khoản của bạn đã được duyệt kích hoạt/i)).toBeInTheDocument();

    await user.type(screen.getByLabelText(/4 số cuối biển số/i), '2577');
    await user.click(screen.getByRole('button', { name: /Mở hợp đồng/i }));

    expect(await screen.findByRole('button', { name: /Xem \/ Tải PDF hợp đồng/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Ký điện tử & Gửi hợp đồng/i })).not.toBeInTheDocument();
  });

  it('hiển thị hướng dẫn khi hồ sơ chưa đủ 4 số biển số để ký điện tử', async () => {
    const user = userEvent.setup();
    mockPublicLookup.mockResolvedValue({
      ...baseLookup,
      maskedPlate: null,
      requiresPlateVerify: false,
      canElectronicSign: false,
    });

    render(<HtxPublicContractSubmitPage />);
    await user.type(screen.getByPlaceholderText(/0912345678/i), '0912345678');
    await user.click(screen.getByRole('button', { name: /Tra cứu hồ sơ/i }));

    expect(
      await screen.findByText(/chưa có đủ biển số xe hợp lệ trên app ViGo/i),
    ).toBeInTheDocument();
  });

  it('hiển thị thông báo Chờ HTX cấp số hợp đồng và ẩn form ký khi HTX chưa cấp số HĐ', async () => {
    const user = userEvent.setup();
    mockPublicLookup.mockResolvedValue({
      ...baseLookup,
      hasContractNumber: false,
      canElectronicSign: false,
    });

    render(<HtxPublicContractSubmitPage />);
    await user.type(screen.getByPlaceholderText(/0912345678/i), '0912345678');
    await user.click(screen.getByRole('button', { name: /Tra cứu hồ sơ/i }));

    expect(
      await screen.findByText(/chưa cấp số hợp đồng cho hồ sơ của bạn/i),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/Chờ HTX cấp số hợp đồng/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByLabelText(/4 số cuối biển số/i)).not.toBeInTheDocument();
  });

  it('chuyển sang tab Tải ảnh/PDF bản giấy: giữ nguyên luồng nộp tệp và bắt buộc 4 số cuối biển số', async () => {
    const user = userEvent.setup();
    mockPublicLookup.mockResolvedValue(baseLookup);
    mockPublicSubmit.mockResolvedValue({
      fileCount: 1,
      linkedContractUploadedAt: '2026-12-10T04:00:00.000Z',
      htxName: 'HTX Vận Tải Anh Minh',
    });

    const { container } = render(<HtxPublicContractSubmitPage />);
    expect(await screen.findByText('Mau-HD-Anh-Minh.pdf')).toBeInTheDocument();

    await user.type(screen.getByPlaceholderText(/0912345678/i), '0912345678');
    await user.click(screen.getByRole('button', { name: /Tra cứu hồ sơ/i }));
    await screen.findByText('Nguyễn *** Nam');

    // Chuyển sang tab bản giấy
    await user.click(screen.getByRole('tab', { name: /Tải ảnh\/PDF bản giấy/i }));

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const pdfFile = new File(['%PDF-1.4 sample'], 'hop-dong-ky.pdf', {
      type: 'application/pdf',
    });
    fireEvent.change(fileInput, { target: { files: [pdfFile] } });

    // Chưa nhập 4 số cuối -> báo lỗi
    await user.click(screen.getByRole('button', { name: /Gửi hợp đồng đã ký/i }));
    expect(
      await screen.findByText(/Vui lòng nhập 4 số cuối biển số xe/i),
    ).toBeInTheDocument();
    expect(mockPublicSubmit).not.toHaveBeenCalled();

    // Nhập 4 số cuối -> nộp thành công
    await user.type(screen.getByLabelText(/4 số cuối biển số xe để xác minh/i), '2577');
    await user.click(screen.getByRole('button', { name: /Gửi hợp đồng đã ký/i }));

    await waitFor(() => {
      expect(mockPublicSubmit).toHaveBeenCalledWith(
        '0912345678',
        [pdfFile],
        '2577',
        'replace',
      );
    });
    expect(await screen.findByText(/Nộp hợp đồng thành công/i)).toBeInTheDocument();
  });

  it('hiển thị cảnh báo và ẩn form ký/nộp khi HTX liên kết tạm ngưng hoạt động', async () => {
    const user = userEvent.setup();
    mockPublicLookup.mockResolvedValue({
      ...baseLookup,
      htx: { ...baseHtx, isActive: false },
    });

    render(<HtxPublicContractSubmitPage />);
    await user.type(screen.getByPlaceholderText(/0912345678/i), '0912345678');
    await user.click(screen.getByRole('button', { name: /Tra cứu hồ sơ/i }));

    expect(await screen.findByText(/hiện đang tạm ngưng hoạt động/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/4 số cuối biển số/i)).not.toBeInTheDocument();

    // Chuyển sang tab bản giấy cũng hiển thị cảnh báo và không cho nộp
    await user.click(screen.getByRole('tab', { name: /Tải ảnh\/PDF bản giấy/i }));
    expect(await screen.findByText(/hiện đang tạm ngưng hoạt động/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Gửi hợp đồng đã ký/i })).not.toBeInTheDocument();
  });

  it('ẩn form xác minh biển số thừa khi tài xế đã được duyệt bằng bản giấy (không có HĐ điện tử)', async () => {
    const user = userEvent.setup();
    mockPublicLookup.mockResolvedValue({
      ...baseLookup,
      isApproved: true,
      hasSubmittedContract: true,
      submittedFileCount: 2,
      htxApprovalStatus: 'NONE',
      isCurrentHtxElectronicContract: false,
      hasElectronicContract: false,
    });

    render(<HtxPublicContractSubmitPage />);
    await user.type(screen.getByPlaceholderText(/0912345678/i), '0912345678');
    await user.click(screen.getByRole('button', { name: /Tra cứu hồ sơ/i }));

    expect(await screen.findByText(/Tài khoản của bạn đã được duyệt kích hoạt/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/4 số cuối biển số/i)).not.toBeInTheDocument();
  });

  it('hỗ trợ tài xế thuộc HTX trực tiếp (isLinkedDriver=false): hiển thị nhãn HTX trực tiếp và ẩn dòng HTX gốc', async () => {
    const user = userEvent.setup();
    mockPublicLookup.mockResolvedValue({
      ...baseLookup,
      isLinkedDriver: false,
    });
    mockPublicPreviewESign.mockResolvedValue({
      ...basePreview,
      isLinkedDriver: false,
      contractNumber: '28/2026/HĐHT-AM',
    });

    render(<HtxPublicContractSubmitPage />);
    await user.type(screen.getByPlaceholderText(/0912345678/i), '0877105285');
    await user.click(screen.getByRole('button', { name: /Tra cứu hồ sơ/i }));

    expect(await screen.findByText('HTX tiếp nhận hồ sơ')).toBeInTheDocument();
    expect(screen.getByText('Bước 2: Hoàn tất hợp đồng HTX')).toBeInTheDocument();

    await user.type(screen.getByLabelText(/4 số cuối biển số/i), '7528');
    await user.click(screen.getByRole('button', { name: /Xem nội dung hợp đồng/i }));

    expect(
      await screen.findByText('HỢP ĐỒNG HỢP TÁC KINH DOANH VẬN TẢI'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/HTX gốc \(trên phù hiệu\)/i)).not.toBeInTheDocument();
  });
});
