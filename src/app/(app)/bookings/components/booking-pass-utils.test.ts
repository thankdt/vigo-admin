import { describe, it, expect } from 'vitest';
import { buildTripPassText } from './booking-pass-utils';
import type { Booking } from '@/lib/types';

describe('buildTripPassText', () => {
  it('tạo đầy đủ thông tin chuyến có hẹn giờ, tuyến đường, khoảng cách, xe, giá và bảo mật thông tin khách', () => {
    const booking: Booking = {
      id: 'BK123456',
      customerId: 'cust1',
      status: 'SEARCHING',
      pickupAddress: '2 Khu Đấu Giá Ngô Thì Nhậm, Yên Nghĩa, Hà Đông, Hà Nội',
      dropoffAddress: 'Đường Thân Cảnh Phúc, Việt Yên, Bắc Ninh',
      distanceKm: 56.2,
      price: 200000,
      finalPrice: 200000,
      requestedSeats: 2,
      requestedVehicleType: 'CAR_4',
      serviceType: 'RIDE',
      scheduledFromTime: '2026-08-26T04:00:00.000Z', // 11:00 UTC+7
      scheduledToTime: '2026-08-26T07:00:00.000Z',   // 14:00 UTC+7
      route: { id: 1, name: 'Hà Nội - Bắc Giang' },
      customer: {
        id: 'cust1',
        fullName: 'Ngô thị Bích Ngọc',
        phone: '0344509422',
      },
      companionPhone: '0988776655',
      note: 'Có 1 vali to',
      createdAt: '2026-08-26T01:00:00.000Z',
    };

    const text = buildTripPassText(booking);

    expect(text).toContain('🚕 CHƯA CÓ TÀI XẾ');
    expect(text.trimEnd().endsWith('@all')).toBe(true);
    expect(text).not.toContain('Mã: #BK123456');
    expect(text).toContain('⏰ Thời gian: 11:00 → 14:00 — 26/08/2026');
    expect(text).toContain('📍 Điểm đón: 2 Khu Đấu Giá Ngô Thì Nhậm, Yên Nghĩa, Hà Đông, Hà Nội');
    expect(text).toContain('📍 Điểm trả: Đường Thân Cảnh Phúc, Việt Yên, Bắc Ninh');
    expect(text).toContain('🛣 Tuyến đường: Hà Nội - Bắc Giang (56.2 km)');
    expect(text).toContain('🚗 Loại xe: Xe 4 chỗ (Bao xe)');
    expect(text).toContain('👥 Số khách: 2 người');
    expect(text).toContain('💰 Cước phí: 200.000');
    expect(text).not.toContain('📝 Ghi chú');
    expect(text).not.toContain('Có 1 vali to');

    // Không để lộ SĐT và tên khách hàng hoặc SĐT người đi cùng
    expect(text).not.toContain('0344509422');
    expect(text).not.toContain('0988776655');
    expect(text).not.toContain('Ngô thị Bích Ngọc');
    expect(text).not.toContain('Khách hàng:');
    expect(text).not.toContain('Người đi cùng:');
  });

  it('xử lý chuyến đi ngay (không hẹn giờ)', () => {
    const booking: Booking = {
      id: 'BK999',
      customerId: 'cust2',
      status: 'PROCESSING',
      pickupAddress: { address: 'Bến xe Mỹ Đình', lat: 21.0, lng: 105.0 },
      dropoffAddress: { address: 'Sân bay Nội Bài', lat: 21.2, lng: 105.8 },
      distanceKm: 25,
      price: 150000,
      requestedVehicleType: 'CAR_7',
      customer: {
        id: 'cust2',
        fullName: 'Trần Văn A',
        phone: '0912345678',
      },
      createdAt: '2026-08-26T01:00:00.000Z',
    };

    const text = buildTripPassText(booking);

    expect(text).toContain('⏰ Thời gian: Đi ngay');
    expect(text).toContain('📍 Điểm đón: Bến xe Mỹ Đình');
    expect(text).toContain('📍 Điểm trả: Sân bay Nội Bài');
    expect(text).toContain('📏 Khoảng cách: 25.0 km');
    expect(text).toContain('🚗 Loại xe: Xe 7 chỗ');
    expect(text).toContain('👥 Số khách: 1 người');
    expect(text).toContain('💰 Cước phí: 150.000');
    expect(text).not.toContain('0912345678');
    expect(text).not.toContain('Trần Văn A');
  });

  describe('hành trình theo cặp tỉnh (bỏ tuyến 10/2026)', () => {
    const base = {
      id: 'BK1',
      customerId: 'c',
      status: 'SEARCHING',
      pickupAddress: 'A',
      dropoffAddress: 'B',
      price: 100000,
      createdAt: '2026-10-01T01:00:00.000Z',
    } as unknown as Booking;
    const names = { '31': 'Hải Phòng' };

    it('cặp tỉnh thay tên tuyến, kèm km', () => {
      const text = buildTripPassText(
        { ...base, pickupProvinceCode: '01', dropoffProvinceCode: '31', distanceKm: 120 } as Booking,
        names,
      );
      expect(text).toContain('🛣 Hành trình: Nội đô Hà Nội → Hải Phòng (120.0 km)');
      expect(text).not.toContain('Tuyến đường');
    });

    it('cặp tỉnh THẮNG tên tuyến cũ khi cả hai cùng có', () => {
      const text = buildTripPassText(
        { ...base, pickupProvinceCode: '31', dropoffProvinceCode: '01', route: { id: 1, name: 'Tuyến cũ X' } } as Booking,
        names,
      );
      expect(text).toContain('🛣 Hành trình: Hải Phòng → Nội đô Hà Nội');
      expect(text).not.toContain('Tuyến cũ X');
    });

    it('chưa có tỉnh, chỉ có km: dòng khoảng cách như cũ', () => {
      const text = buildTripPassText({ ...base, distanceKm: 10 } as Booking);
      expect(text).toContain('📏 Khoảng cách: 10.0 km');
      expect(text).not.toContain('Hành trình');
    });
  });

  describe('Bao xe 2 chiều (Khứ hồi)', () => {
    it('hiển thị Bao xe 2 chiều (Khứ hồi), Giờ đón chiều về (1 mốc & khung giờ) và khoảng cách 2 chiều', () => {
      const rtBooking: Booking = {
        id: 'BK-RT-1',
        customerId: 'cust-rt',
        status: 'SCHEDULED',
        pickupAddress: 'Cầu Giấy, Hà Nội',
        dropoffAddress: 'TP Hải Phòng',
        pickupProvinceCode: '01',
        dropoffProvinceCode: '31',
        distanceKm: 110.5,
        price: 1500000,
        finalPrice: 1500000,
        requestedSeats: 4,
        requestedVehicleType: 'CAR_4',
        serviceType: 'RIDE',
        scheduledTime: '2026-12-05T01:00:00.000Z', // 08:00 VN
        isRoundTrip: true,
        returnScheduledTime: '2026-12-05T08:00:00.000Z', // 15:00 VN
        customer: {
          id: 'cust-rt',
          fullName: 'Khách 2 Chiều',
          phone: '0909888777',
        },
        createdAt: '2026-12-04T01:00:00.000Z',
      };

      const text = buildTripPassText(rtBooking, { '31': 'Hải Phòng' });
      expect(text).toContain('🚗 Loại xe: Xe 4 chỗ · Bao xe 2 chiều (Khứ hồi)');
      expect(text).toContain('🔄 Giờ đón chiều về: 15:00 — 05/12/2026');
      expect(text).toContain(
        '🛣 Hành trình: Nội đô Hà Nội ⇄ Hải Phòng (110.5 km/chiều (~221.0 km 2 chiều))',
      );

      // Khung giờ chiều về
      const textWin = buildTripPassText(
        { ...rtBooking, returnScheduledToTime: '2026-12-05T09:30:00.000Z' },
        { '31': 'Hải Phòng' },
      );
      expect(textWin).toContain('🔄 Giờ đón chiều về: 15:00 → 16:30 — 05/12/2026');
    });
  });
});
