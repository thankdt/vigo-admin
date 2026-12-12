import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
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

vi.mock('@/lib/api', () => ({
  API_BASE_URL: 'https://api.test',
  publicGetHtxContractTemplate: (...args: any[]) => mockPublicGetTemplate(...args),
  publicLookupLinkedContractDriver: (...args: any[]) => mockPublicLookup(...args),
  publicSubmitLinkedContract: (...args: any[]) => mockPublicSubmit(...args),
}));

describe('HtxPublicContractSubmitPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetSearchParam.mockImplementation((key: string) =>
      key === 'tc' ? '12b879ad-96cd-48d3-9b9a-c137c87d91fd' : null,
    );
    mockPublicGetTemplate.mockResolvedValue({
      id: '12b879ad-96cd-48d3-9b9a-c137c87d91fd',
      name: 'HTX Vận Tải Anh Minh',
      htxHotline: '0984535885',
      contractTemplateUrl: 'uploads/htx-templates/mau-hd-anh-minh.pdf',
      contractTemplateName: 'Mau-HD-Anh-Minh.pdf',
      contractTemplateUpdatedAt: '2026-12-10T03:00:00.000Z',
    });
    // Stub createObjectURL / revokeObjectURL in jsdom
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

  it('hiển thị mẫu hợp đồng theo ?tc=, tra cứu SĐT, xác minh 4 số cuối biển số và nộp tệp thành công', async () => {
    mockPublicLookup.mockResolvedValue({
      maskedName: 'Nguyễn *** Nam',
      maskedPlate: '30F-***77',
      requiresPlateVerify: true,
      isApproved: false,
      isBanned: false,
      hasSubmittedContract: false,
      submittedFileCount: 0,
      linkedContractUploadedAt: null,
      htx: {
        id: '12b879ad-96cd-48d3-9b9a-c137c87d91fd',
        name: 'HTX Vận Tải Anh Minh',
        htxHotline: '0984535885',
        contractTemplateUrl: 'uploads/htx-templates/mau-hd-anh-minh.pdf',
        contractTemplateName: 'Mau-HD-Anh-Minh.pdf',
        contractTemplateUpdatedAt: '2026-12-10T03:00:00.000Z',
      },
    });
    mockPublicSubmit.mockResolvedValue({
      fileCount: 1,
      linkedContractUploadedAt: '2026-12-10T04:00:00.000Z',
      htxName: 'HTX Vận Tải Anh Minh',
    });

    const { container } = render(<HtxPublicContractSubmitPage />);

    expect(await screen.findByText('HTX Vận Tải Anh Minh')).toBeInTheDocument();
    expect(screen.getByText('Mau-HD-Anh-Minh.pdf')).toBeInTheDocument();

    // Bước 1: tra cứu SĐT
    fireEvent.change(screen.getByPlaceholderText(/0912345678/i), {
      target: { value: '0912345678' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Tra cứu hồ sơ/i }));

    expect(await screen.findByText('Nguyễn *** Nam')).toBeInTheDocument();
    expect(screen.getByText('30F-***77')).toBeInTheDocument();
    expect(mockPublicLookup).toHaveBeenCalledWith('0912345678');

    // Bước 2: chọn file PDF + nhập 4 số cuối biển số
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const pdfFile = new File(['%PDF-1.4 sample'], 'hop-dong-ky.pdf', {
      type: 'application/pdf',
    });
    fireEvent.change(fileInput, { target: { files: [pdfFile] } });

    fireEvent.change(screen.getByLabelText(/4 số cuối biển số/i), {
      target: { value: '2577' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Gửi hợp đồng đã ký/i }));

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

  it('báo lỗi khi chưa nhập 4 số cuối biển số xe mà bấm gửi', async () => {
    mockPublicLookup.mockResolvedValue({
      maskedName: 'Trần *** Bình',
      maskedPlate: '29A-***11',
      requiresPlateVerify: true,
      isApproved: false,
      isBanned: false,
      hasSubmittedContract: false,
      submittedFileCount: 0,
      linkedContractUploadedAt: null,
      htx: {
        id: '12b879ad-96cd-48d3-9b9a-c137c87d91fd',
        name: 'HTX Vận Tải Anh Minh',
        htxHotline: null,
        contractTemplateUrl: null,
        contractTemplateName: null,
        contractTemplateUpdatedAt: null,
      },
    });

    const { container } = render(<HtxPublicContractSubmitPage />);
    fireEvent.change(screen.getByPlaceholderText(/0912345678/i), {
      target: { value: '0987654321' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Tra cứu hồ sơ/i }));
    await screen.findByText('Trần *** Bình');

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const imgFile = new File(['img'], 'trang1.jpg', { type: 'image/jpeg' });
    fireEvent.change(fileInput, { target: { files: [imgFile] } });

    fireEvent.click(screen.getByRole('button', { name: /Gửi hợp đồng đã ký/i }));

    expect(
      await screen.findByText(/Vui lòng nhập 4 số cuối biển số xe/i),
    ).toBeInTheDocument();
    expect(mockPublicSubmit).not.toHaveBeenCalled();
  });
});
