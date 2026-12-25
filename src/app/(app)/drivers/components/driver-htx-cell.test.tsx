import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { DriverHtxCell, resolveDriverHtxDisplay } from './driver-htx-cell';

describe('resolveDriverHtxDisplay', () => {
  it('phân loại tài xế thuộc HTX chính thức và chưa có HTX liên kết', () => {
    expect(
      resolveDriverHtxDisplay({
        transportCompanyId: 'tc-1',
        transportCompany: { id: 'tc-1', name: 'HTX Vận Tải Thành Đô', isActive: true },
        linkedTransportCompanyId: null,
        linkedTransportCompany: null,
      }),
    ).toEqual({
      primaryKind: 'company',
      primaryName: 'HTX Vận Tải Thành Đô',
      customPhone: null,
      hasLinkedHtx: false,
      linkedName: null,
      showUnconfirmedBadge: false,
    });
  });

  it('phân loại tài xế tự khai HTX và đã có HTX liên kết (ẩn badge Chưa xác nhận)', () => {
    expect(
      resolveDriverHtxDisplay({
        customTransportCompanyName: 'HTX Vận Tải Hải Dương',
        customTransportCompanyPhone: '0912345678',
        linkedTransportCompanyId: 'tc-anh-minh',
        linkedTransportCompany: { id: 'tc-anh-minh', name: 'HTX Vận Tải Anh Minh', isActive: true },
      }),
    ).toEqual({
      primaryKind: 'custom',
      primaryName: 'HTX Vận Tải Hải Dương',
      customPhone: '0912345678',
      hasLinkedHtx: true,
      linkedName: 'HTX Vận Tải Anh Minh',
      showUnconfirmedBadge: false,
    });
  });

  it('giữ primaryKind=none khi chỉ có HTX liên kết mà chưa khai HTX gốc', () => {
    expect(
      resolveDriverHtxDisplay({
        linkedTransportCompanyId: 'tc-xuan-hung',
        linkedTransportCompany: { id: 'tc-xuan-hung', name: 'HTX Xuân Hưng', isActive: true },
      }),
    ).toEqual({
      primaryKind: 'none',
      primaryName: null,
      customPhone: null,
      hasLinkedHtx: true,
      linkedName: 'HTX Xuân Hưng',
      showUnconfirmedBadge: false,
    });
  });

  it('fallback an toàn khi chỉ có transportCompanyId hoặc linkedTransportCompanyId mà thiếu object relation', () => {
    expect(
      resolveDriverHtxDisplay({
        transportCompanyId: 'tc-1',
        linkedTransportCompanyId: 'tc-linked',
      }),
    ).toEqual({
      primaryKind: 'company_id_only',
      primaryName: null,
      customPhone: null,
      hasLinkedHtx: true,
      linkedName: null,
      showUnconfirmedBadge: false,
    });
  });
});

describe('DriverHtxCell', () => {
  it('hiển thị rõ Thuộc HTX và trạng thái Chưa có HTX liên kết khi tài xế thuộc HTX gốc chưa liên kết', () => {
    render(
      <DriverHtxCell
        driver={{
          transportCompanyId: 'tc-1',
          transportCompany: { id: 'tc-1', name: 'HTX Vận Tải Ninh Bình', isActive: true },
          linkedTransportCompanyId: null,
          linkedTransportCompany: null,
        }}
      />,
    );

    expect(screen.getByText('Thuộc HTX:')).toBeInTheDocument();
    expect(screen.getByText('HTX Vận Tải Ninh Bình')).toBeInTheDocument();
    expect(screen.getByText('Chưa có HTX liên kết')).toBeInTheDocument();
  });

  it('hiển thị cả Thuộc HTX gốc và tên HTX liên kết khi tài xế có cả 2', () => {
    render(
      <DriverHtxCell
        driver={{
          transportCompanyId: 'tc-1',
          transportCompany: { id: 'tc-1', name: 'HTX Vận Tải Bạch Mã', isActive: true },
          linkedTransportCompanyId: 'tc-2',
          linkedTransportCompany: { id: 'tc-2', name: 'HTX Vận Tải Anh Minh', isActive: true },
        }}
      />,
    );

    expect(screen.getByText('Thuộc HTX:')).toBeInTheDocument();
    expect(screen.getByText('HTX Vận Tải Bạch Mã')).toBeInTheDocument();
    expect(screen.getByText('HTX liên kết: HTX Vận Tải Anh Minh')).toBeInTheDocument();
    expect(screen.queryByText('Chưa có HTX liên kết')).not.toBeInTheDocument();
  });

  it('vẫn hiển thị Thuộc HTX: Chưa cung cấp ngay cả khi đã gán HTX liên kết', () => {
    render(
      <DriverHtxCell
        driver={{
          linkedTransportCompanyId: 'tc-2',
          linkedTransportCompany: { id: 'tc-2', name: 'HTX Xuân Hưng', isActive: true },
        }}
      />,
    );

    expect(screen.getByText('Thuộc HTX:')).toBeInTheDocument();
    expect(screen.getByText('Chưa cung cấp')).toBeInTheDocument();
    expect(screen.getByText('HTX liên kết: HTX Xuân Hưng')).toBeInTheDocument();
  });

  it('hiển thị tên HTX tự khai, SĐT, badge Chưa xác nhận và Chưa có HTX liên kết khi chưa gán HTX liên kết', () => {
    render(
      <DriverHtxCell
        driver={{
          customTransportCompanyName: 'HTX Tự Khai',
          customTransportCompanyPhone: '0988777666',
        }}
      />,
    );

    expect(screen.getByText('Thuộc HTX:')).toBeInTheDocument();
    expect(screen.getByText('HTX Tự Khai')).toBeInTheDocument();
    expect(screen.getByText('0988777666')).toBeInTheDocument();
    expect(screen.getByText('Chưa xác nhận')).toBeInTheDocument();
    expect(screen.getByText('Chưa có HTX liên kết')).toBeInTheDocument();
  });

  it('hiển thị Tài xế độc lập kèm trạng thái Chưa có HTX liên kết', () => {
    render(<DriverHtxCell driver={{ isIndependentDriver: true }} />);

    expect(screen.getByText('Thuộc HTX:')).toBeInTheDocument();
    expect(screen.getByText('Tài xế độc lập')).toBeInTheDocument();
    expect(screen.getByText('Chưa có HTX liên kết')).toBeInTheDocument();
  });

  it('hiển thị Chưa cung cấp kèm Chưa có HTX liên kết khi hồ sơ chưa khai HTX', () => {
    render(<DriverHtxCell driver={{}} />);

    expect(screen.getByText('Thuộc HTX:')).toBeInTheDocument();
    expect(screen.getByText('Chưa cung cấp')).toBeInTheDocument();
    expect(screen.getByText('Chưa có HTX liên kết')).toBeInTheDocument();
  });

  it('chế độ compact hiển thị đủ HTX gốc + HTX liên kết nhưng ẩn SĐT tự khai để gọn trong bảng chuyến', () => {
    render(
      <DriverHtxCell
        compact
        driver={{
          customTransportCompanyName: 'HTX Tự Khai Gọn',
          customTransportCompanyPhone: '0988777666',
          linkedTransportCompany: { id: 'tc-lk', name: 'HTX Anh Minh' },
        }}
      />,
    );

    expect(screen.getByText('Thuộc HTX:')).toBeInTheDocument();
    expect(screen.getByText('HTX Tự Khai Gọn')).toBeInTheDocument();
    expect(screen.queryByText('0988777666')).not.toBeInTheDocument();
    expect(screen.getByText('HTX liên kết: HTX Anh Minh')).toBeInTheDocument();
  });
});
