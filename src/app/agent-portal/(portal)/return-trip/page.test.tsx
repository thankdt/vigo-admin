import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

vi.mock('@/hooks/use-toast', () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock('@/lib/api', () => ({
  getAgentMe: vi.fn(async () => ({ id: 'u1', fullName: 'Tài xế A', phone: '0901234567' })),
  estimateTripPrice: vi.fn(async () => ({ distanceKm: 10 })),
  createDriverReturnTrip: vi.fn(),
  downloadBookingContractPdf: vi.fn(),
}));

vi.mock('@/app/(app)/bookings/components/address-autocomplete', () => ({
  AddressAutocomplete: ({ placeholder }: { placeholder?: string }) => (
    <input placeholder={placeholder || 'Địa chỉ'} />
  ),
}));

vi.mock('../../components/trip-agreement-dialog', () => ({
  TripAgreementDialog: () => null,
}));

import ReturnTripPage from './page';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('ReturnTripPage — chỉnh & xoá giá cước chuyến đi', () => {
  it('chế độ Khách lẻ: cho phép xoá trắng ô giá cước mà không tự nhảy lại giá sàn 150.000', async () => {
    const user = userEvent.setup();
    render(<ReturnTripPage />);

    const input = (await screen.findByLabelText(/^Giá cước chuyến đi/i)) as HTMLInputElement;
    // Khởi tạo prefill giá sàn 150.000
    expect(input.value).toBe('150.000');

    // Xoá sạch giá trị → PHẢI giữ rỗng, không bị useEffect tự điền lại 150.000
    await user.clear(input);
    expect(input.value).toBe('');

    // Nhập lại giá mới 250.000
    await user.type(input, '250000');
    expect(input.value).toBe('250.000');
  });

  it('bấm nút Xoá giá cước sẽ làm trống ô giá ngay lập tức', async () => {
    const user = userEvent.setup();
    render(<ReturnTripPage />);

    const input = (await screen.findByLabelText(/^Giá cước chuyến đi/i)) as HTMLInputElement;
    expect(input.value).toBe('150.000');

    await user.click(screen.getByRole('button', { name: 'Xoá giá cước chuyến đi' }));
    expect(input.value).toBe('');
  });

  it('bấm Backspace ngay sau dấu chấm phân cách nghìn (150.|000) sẽ xoá chữ số trước dấu chấm thay vì bị kẹt', async () => {
    render(<ReturnTripPage />);

    const input = (await screen.findByLabelText(/^Giá cước chuyến đi/i)) as HTMLInputElement;
    expect(input.value).toBe('150.000');

    // Đặt con trỏ ngay sau dấu '.' ("150.|000" → index 4)
    input.focus();
    input.setSelectionRange(4, 4);
    fireEvent.keyDown(input, { key: 'Backspace' });

    expect(input.value).toBe('15.000');
  });

  it('nếu tài xế chưa sửa giá, thêm khách lẻ vẫn tự cập nhật giá sàn; nếu đã sửa rồi thì giữ nguyên giá tài xế nhập', async () => {
    const user = userEvent.setup();
    render(<ReturnTripPage />);

    const input = (await screen.findByLabelText(/^Giá cước chuyến đi/i)) as HTMLInputElement;
    expect(input.value).toBe('150.000');

    // Thêm khách thứ 2 khi chưa sửa giá → tự nâng sàn lên 200.000
    await user.click(screen.getByRole('button', { name: /Thêm khách lẻ/i }));
    expect(input.value).toBe('200.000');

    // Tài xế tự nhập 350.000 → thêm khách thứ 3 không được ghi đè mất 350.000
    await user.clear(input);
    await user.type(input, '350000');
    expect(input.value).toBe('350.000');

    await user.click(screen.getByRole('button', { name: /Thêm khách lẻ/i }));
    expect(input.value).toBe('350.000');
  });
});
