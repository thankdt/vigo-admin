import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { WeekdayCommissionEditor } from './weekday-commission-editor';
import {
  BOOKING_WEEKDAY_COMMISSION_RATE_KEY,
  normalizeConfigValue,
  validateConfigValue,
} from './config-value-validate';
import { groupIdFor } from './system-config-groups';

describe('BOOKING_WEEKDAY_COMMISSION_RATE config helpers & editor', () => {
  it('tự động xếp vào nhóm Giá & Hoa hồng (pricing)', () => {
    expect(groupIdFor(BOOKING_WEEKDAY_COMMISSION_RATE_KEY)).toBe('pricing');
  });

  it('validate & normalize khớp backend', () => {
    expect(validateConfigValue(BOOKING_WEEKDAY_COMMISSION_RATE_KEY, '')).toBeNull();
    expect(normalizeConfigValue(BOOKING_WEEKDAY_COMMISSION_RATE_KEY, '')).toBe('{}');
    expect(
      normalizeConfigValue(BOOKING_WEEKDAY_COMMISSION_RATE_KEY, '{"1":0.15,"0":0.18}'),
    ).toBe('{"0":0.18,"1":0.15}');
    expect(validateConfigValue(BOOKING_WEEKDAY_COMMISSION_RATE_KEY, '{"1":1.2}')).not.toBeNull();
    expect(validateConfigValue(BOOKING_WEEKDAY_COMMISSION_RATE_KEY, '{"7":0.1}')).not.toBeNull();
    expect(validateConfigValue(BOOKING_WEEKDAY_COMMISSION_RATE_KEY, 'not-json')).not.toBeNull();
  });

  it('hiển thị đủ 7 ngày Thứ 2 → Chủ nhật với placeholder theo mức chuẩn và phát JSON thập phân', () => {
    const onChange = vi.fn();
    render(
      <WeekdayCommissionEditor value="{}" defaultRate={0.2} onChange={onChange} />,
    );

    const monInput = screen.getByLabelText('Phí nền tảng Thứ 2 (%)') as HTMLInputElement;
    const sunInput = screen.getByLabelText('Phí nền tảng Chủ nhật (%)') as HTMLInputElement;
    expect(monInput.placeholder).toBe('20');
    expect(sunInput.placeholder).toBe('20');

    fireEvent.change(monInput, { target: { value: '15' } });
    expect(onChange).toHaveBeenLastCalledWith('{"1":0.15}');

    fireEvent.change(sunInput, { target: { value: '12,5' } });
    expect(onChange).toHaveBeenLastCalledWith('{"0":0.125,"1":0.15}');
  });

  it('nhập 0% hợp lệ và hiện cảnh báo dưới 5% HTX; bấm Xoá mức theo thứ trả về "{}"', () => {
    const onChange = vi.fn();
    render(
      <WeekdayCommissionEditor value='{"1":0.15}' defaultRate={0.2} onChange={onChange} />,
    );

    const tueInput = screen.getByLabelText('Phí nền tảng Thứ 3 (%)');
    fireEvent.change(tueInput, { target: { value: '0' } });
    expect(onChange).toHaveBeenLastCalledWith('{"1":0.15,"2":0}');
    expect(screen.getByText(/ngày có mức dưới 5%/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /xoá mức theo thứ/i }));
    expect(onChange).toHaveBeenLastCalledWith('{}');
  });

  it('nhập số > 100 đánh dấu invalid và phát JSON lỗi để chặn lưu', () => {
    const onChange = vi.fn();
    render(
      <WeekdayCommissionEditor value="{}" defaultRate={0.2} onChange={onChange} />,
    );

    const wedInput = screen.getByLabelText('Phí nền tảng Thứ 4 (%)');
    fireEvent.change(wedInput, { target: { value: '120' } });
    const emitted = onChange.mock.calls.at(-1)?.[0] as string;
    expect(wedInput.getAttribute('aria-invalid')).toBe('true');
    expect(validateConfigValue(BOOKING_WEEKDAY_COMMISSION_RATE_KEY, emitted)).toMatch(/Thứ 4/);
  });

  it('đồng bộ lại ô nhập khi value thay đổi từ bên ngoài (Hoàn tác)', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <WeekdayCommissionEditor value='{"1":0.15}' defaultRate={0.2} onChange={onChange} />,
    );
    const monInput = screen.getByLabelText('Phí nền tảng Thứ 2 (%)') as HTMLInputElement;
    expect(monInput.value).toBe('15');

    rerender(
      <WeekdayCommissionEditor value="{}" defaultRate={0.2} onChange={onChange} />,
    );
    expect(monInput.value).toBe('');
  });
});
