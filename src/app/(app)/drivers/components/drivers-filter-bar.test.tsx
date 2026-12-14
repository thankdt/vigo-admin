import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const getSurvivingProvinces = vi.fn();
const getTransportCompanyList = vi.fn();
const getRoutes = vi.fn();
vi.mock('@/lib/api', () => ({
  getSurvivingProvinces: (...a: unknown[]) => getSurvivingProvinces(...a),
  getTransportCompanyList: (...a: unknown[]) => getTransportCompanyList(...a),
  getRoutes: (...a: unknown[]) => getRoutes(...a),
}));

import { DriversFilterBar, EMPTY_FILTERS, hasAnyFilter } from './drivers-filter-bar';

beforeEach(() => {
  getSurvivingProvinces.mockReset();
  getTransportCompanyList.mockReset();
  getRoutes.mockReset();
  getSurvivingProvinces.mockResolvedValue([
    { id: 1, name: 'Hải Phòng', level: 'PROVINCE', gisCode: '31' },
  ]);
  getTransportCompanyList.mockResolvedValue([
    { id: 'tc-1', name: 'HTX Anh Minh', isLinkedPartner: true, isActive: true },
    { id: 'tc-2', name: 'HTX Bắc Ninh', isLinkedPartner: false, isActive: true },
  ]);
});

describe('DriversFilterBar — lọc theo tỉnh thay cho tuyến', () => {
  it('nạp danh mục tỉnh, KHÔNG gọi danh sách tuyến, nhãn là "Tất cả tỉnh"', async () => {
    render(<DriversFilterBar value={EMPTY_FILTERS} onChange={() => {}} />);
    await waitFor(() => expect(getSurvivingProvinces).toHaveBeenCalledTimes(1));
    expect(getRoutes).not.toHaveBeenCalled();
    expect(screen.getByText('Tất cả tỉnh')).toBeInTheDocument();
    expect(screen.queryByText('Tất cả tuyến')).not.toBeInTheDocument();
  });

  it('danh mục lỗi thì ô lọc vẫn render (các bộ lọc khác dùng được)', async () => {
    getSurvivingProvinces.mockRejectedValue(new Error('boom'));
    render(<DriversFilterBar value={EMPTY_FILTERS} onChange={() => {}} />);
    await waitFor(() => expect(getSurvivingProvinces).toHaveBeenCalled());
    expect(screen.getByPlaceholderText('Tên tài xế...')).toBeInTheDocument();
  });

  it('chọn một tỉnh gọi onChange với provinceCode là MÃ GIS (không phải id tỉnh cũ)', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<DriversFilterBar value={EMPTY_FILTERS} onChange={onChange} />);

    await user.click(screen.getAllByRole('combobox').find((el) => el.textContent === 'Tất cả tỉnh')!);
    await user.click(await screen.findByRole('option', { name: 'Hải Phòng' }));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({ ...EMPTY_FILTERS, provinceCode: '31' });
  });

  it('hasAnyFilter tính provinceCode và onlineState', () => {
    expect(hasAnyFilter(EMPTY_FILTERS)).toBe(false);
    expect(hasAnyFilter({ ...EMPTY_FILTERS, provinceCode: '31' })).toBe(true);
    expect(hasAnyFilter({ ...EMPTY_FILTERS, onlineState: 'stale' })).toBe(true);
  });

  it('hiện thanh lọc nhanh Online / Offline / Mất kết nối / Chờ tín hiệu khi showOnlineState=true', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<DriversFilterBar value={EMPTY_FILTERS} onChange={onChange} showOnlineState />);

    for (const label of ['Online', 'Offline', 'Mất kết nối', 'Chờ tín hiệu']) {
      expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
    }

    await user.click(screen.getByRole('button', { name: 'Mất kết nối' }));
    expect(onChange).toHaveBeenCalledWith({ ...EMPTY_FILTERS, onlineState: 'stale' });

    await user.click(screen.getByRole('button', { name: 'Chờ tín hiệu' }));
    expect(onChange).toHaveBeenCalledWith({ ...EMPTY_FILTERS, onlineState: 'idle' });
  });

  it('ẩn thanh lọc kết nối khi showOnlineState=false', () => {
    render(<DriversFilterBar value={EMPTY_FILTERS} onChange={() => {}} showOnlineState={false} />);
    expect(screen.queryByRole('group', { name: 'Lọc trạng thái kết nối tài xế' })).not.toBeInTheDocument();
  });
});

describe('DriversFilterBar — lọc tài xế partner HTX và HTX cụ thể', () => {
  it('chọn phân loại Đã partner HTX gọi onChange với htxPartnerType=partner và bỏ unconfirmedTransportCompany', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <DriversFilterBar
        value={{ ...EMPTY_FILTERS, unconfirmedTransportCompany: true }}
        onChange={onChange}
      />,
    );

    const partnerCombo = screen
      .getAllByRole('combobox')
      .find((el) => el.textContent?.includes('HTX đối tác: tất cả'))!;
    await user.click(partnerCombo);
    await user.click(await screen.findByRole('option', { name: 'Đã partner HTX (trực tiếp / liên kết)' }));

    expect(onChange).toHaveBeenCalledWith({
      ...EMPTY_FILTERS,
      htxPartnerType: 'partner',
      unconfirmedTransportCompany: false,
    });
  });

  it('chọn Chưa có HTX đối tác sẽ xoá HTX cụ thể và khoá dropdown chọn HTX', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { rerender } = render(
      <DriversFilterBar
        value={{ ...EMPTY_FILTERS, htxPartnerCompanyId: 'tc-1' }}
        onChange={onChange}
      />,
    );
    await waitFor(() => expect(getTransportCompanyList).toHaveBeenCalledTimes(1));

    const partnerCombo = screen
      .getAllByRole('combobox')
      .find((el) => el.textContent?.includes('HTX đối tác: tất cả'))!;
    await user.click(partnerCombo);
    await user.click(await screen.findByRole('option', { name: 'Chưa có HTX đối tác' }));

    expect(onChange).toHaveBeenCalledWith({
      ...EMPTY_FILTERS,
      htxPartnerType: 'none',
      htxPartnerCompanyId: '',
    });

    rerender(
      <DriversFilterBar
        value={{ ...EMPTY_FILTERS, htxPartnerType: 'none', htxPartnerCompanyId: '' }}
        onChange={onChange}
      />,
    );
    const companyCombo = screen
      .getAllByRole('combobox')
      .find((el) => el.textContent?.includes('Tất cả HTX'))!;
    expect(companyCombo).toBeDisabled();
  });

  it('chọn một HTX cụ thể gọi onChange với htxPartnerCompanyId', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<DriversFilterBar value={EMPTY_FILTERS} onChange={onChange} />);
    await waitFor(() => expect(getTransportCompanyList).toHaveBeenCalledTimes(1));

    const companyCombo = screen
      .getAllByRole('combobox')
      .find((el) => el.textContent?.includes('Tất cả HTX'))!;
    await user.click(companyCombo);
    await user.click(await screen.findByRole('option', { name: /HTX Anh Minh/ }));

    expect(onChange).toHaveBeenCalledWith({
      ...EMPTY_FILTERS,
      htxPartnerCompanyId: 'tc-1',
    });
  });

  it('tick HTX chưa xác nhận xoá htxPartnerType đối tác và htxPartnerCompanyId', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <DriversFilterBar
        value={{ ...EMPTY_FILTERS, htxPartnerType: 'partner', htxPartnerCompanyId: 'tc-1' }}
        onChange={onChange}
      />,
    );

    await user.click(screen.getByLabelText('HTX chưa xác nhận'));

    expect(onChange).toHaveBeenCalledWith({
      ...EMPTY_FILTERS,
      unconfirmedTransportCompany: true,
      htxPartnerType: '',
      htxPartnerCompanyId: '',
    });
  });

  it('hasAnyFilter nhận diện htxPartnerType và htxPartnerCompanyId', () => {
    expect(hasAnyFilter({ ...EMPTY_FILTERS, htxPartnerType: 'partner' })).toBe(true);
    expect(hasAnyFilter({ ...EMPTY_FILTERS, htxPartnerCompanyId: 'tc-1' })).toBe(true);
  });
});
