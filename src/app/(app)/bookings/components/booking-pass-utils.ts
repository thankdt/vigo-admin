import type { Booking } from '@/lib/types';
import { formatScheduleWindow } from './schedule-window';
import { formatVnDateTime } from '../../leakage-review/leakage-labels';
import { provincePairLabel, type ProvinceNameMap } from '@/lib/province-labels';

export const PASS_VEHICLE_TYPE_MAP: Record<string, string> = {
  CAR_4: 'Xe 4 chỗ',
  CAR_7: 'Xe 7 chỗ',
};

export const PASS_SERVICE_TYPE_MAP: Record<string, string> = {
  RIDE: 'Bao xe',
  DELIVERY: 'Giao hàng',
  CARPOOL: 'Đi chung',
};

const fmtVnd = (v: number | string | null | undefined) =>
  new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(Number(v ?? 0));

export const getAddressText = (addr: string | { address: string; lat?: number; lng?: number; long?: number } | null | undefined): string => {
  if (!addr) return '—';
  if (typeof addr === 'string') return addr;
  return addr.address || '—';
};

/**
 * Tạo nội dung văn bản tổng hợp thông tin chuyến đi để CSKH copy pass vào nhóm Zalo/Telegram.
 * Bao gồm: từ đâu đến đâu, bao xa, sdt khách, bao nhiêu tiền, đi bao người, xe mấy chỗ, hẹn giờ đi.
 */
export function buildTripPassText(booking: Booking, provinceNames: ProvinceNameMap = {}): string {
  const pickup = getAddressText(booking.pickupAddress);
  const dropoff = getAddressText(booking.dropoffAddress);

  const isRoundTrip = Boolean(booking.isRoundTrip);

  // Hẹn giờ đi là giờ nào ngày nào
  const scheduleWindow = formatScheduleWindow(
    booking.scheduledFromTime ?? booking.scheduledTime,
    booking.scheduledToTime,
  );
  let timeText = 'Đi ngay';
  if (scheduleWindow) {
    timeText = scheduleWindow;
  } else if (booking.scheduledTime) {
    timeText = formatVnDateTime(booking.scheduledTime);
  }

  // Giờ đón chiều về (chuyến Bao xe 2 chiều)
  const returnWindow = isRoundTrip
    ? formatScheduleWindow(booking.returnScheduledTime, booking.returnScheduledToTime)
    : null;
  const returnTimeLine = returnWindow
    ? `🔄 Giờ đón chiều về: ${returnWindow}`
    : isRoundTrip && booking.returnScheduledTime
      ? `🔄 Giờ đón chiều về: ${formatVnDateTime(booking.returnScheduledTime)}`
      : null;

  // Khoảng cách & hành trình. Cặp tỉnh là trục chính (bỏ tuyến 10/2026); tên tuyến chỉ còn cho
  // chuyến LỊCH SỬ chưa có mã tỉnh.
  const distanceKm =
    booking.distanceKm != null
      ? isRoundTrip
        ? `${Number(booking.distanceKm).toFixed(1)} km/chiều (~${(Number(booking.distanceKm) * 2).toFixed(1)} km 2 chiều)`
        : `${Number(booking.distanceKm).toFixed(1)} km`
      : null;
  const provincePair = provincePairLabel(booking.pickupProvinceCode, booking.dropoffProvinceCode, provinceNames);
  const formattedPair =
    provincePair && isRoundTrip ? provincePair.replace('→', '⇄') : provincePair;
  const journey = formattedPair
    ? `🛣 Hành trình: ${formattedPair}`
    : booking.route?.name
      ? `🛣 Tuyến đường: ${booking.route.name}`
      : null;
  let routeLine: string | null = null;
  if (journey && distanceKm) {
    routeLine = `${journey} (${distanceKm})`;
  } else if (journey) {
    routeLine = journey;
  } else if (distanceKm) {
    routeLine = `📏 Khoảng cách: ${distanceKm}`;
  }

  // Xe mấy chỗ & Loại dịch vụ
  const vType = booking.requestedVehicleType ? (PASS_VEHICLE_TYPE_MAP[booking.requestedVehicleType] ?? booking.requestedVehicleType) : null;
  const sType = isRoundTrip
    ? 'Bao xe 2 chiều (Khứ hồi)'
    : booking.serviceType
      ? (PASS_SERVICE_TYPE_MAP[booking.serviceType] ?? booking.serviceType)
      : null;
  let vehicleInfo = 'Xe 4/7 chỗ';
  if (vType && sType) {
    vehicleInfo = isRoundTrip ? `${vType} · ${sType}` : `${vType} (${sType})`;
  } else if (vType) {
    vehicleInfo = vType;
  } else if (sType) {
    vehicleInfo = sType;
  }

  // Đi bao người
  const seatsText = booking.requestedSeats != null ? `${booking.requestedSeats} người` : '1 người';

  // Bao nhiêu tiền cuốc này
  const finalPrice = booking.finalPrice ?? booking.price ?? 0;
  const priceText = fmtVnd(finalPrice);

  const lines = [
    `💰 Cước phí: ${priceText}`,
    `👥 Số khách: ${seatsText}`,
    `⏰ Thời gian: ${timeText}`,
    returnTimeLine,
    `📍 Điểm đón: ${pickup}`,
    `📍 Điểm trả: ${dropoff}`,
    routeLine,
    `🚗 Loại xe: ${vehicleInfo}`,
    `🚕 CHƯA CÓ TÀI XẾ`,
    `@all`,
  ].filter(Boolean);

  return lines.join('\n');
}

