'use client';

/**
 * Dialog chi tiết chuyến + bảng giá, tách khỏi `bookings-table.tsx` (module ~1900 dòng).
 *
 * Hai màn dùng chung file này: trang Chuyến đi và hàng đợi CSKH `/crm-queue`. Import
 * thẳng từ `bookings-table.tsx` sẽ kéo cả `getAvailableDrivers`, `reassignBooking`,
 * `CreateBookingDialog`… vào bundle của hàng đợi.
 *
 * CẤM import bất cứ thứ gì từ `./bookings-table` — sẽ tạo vòng import và vô hiệu hoá
 * chính lý do tách file.
 */
import * as React from 'react';
// KHÔNG dùng date-fns `format` cho mốc người dùng thấy: nó theo múi giờ TRÌNH DUYỆT.
// Bảng /crm-queue hiển thị giờ VN, nên admin ở TZ khác sẽ thấy cùng một chuyến lệch
// 7 tiếng giữa dòng và dialog mở từ chính dòng đó. CLAUDE.md: mọi mốc là giờ VN.
import { formatVnDateTime, formatVnDateTimeFull } from '../../leakage-review/leakage-labels';
import { Button } from '@/components/ui/button';
import { Loader2, Car, User, Clock, Zap, CopyPlus, Store, Copy, Check, Send, Receipt, RotateCcw, ExternalLink, Download } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
// [DISABLED 2026-07-09] adminAcceptBooking bỏ khỏi import — "admin ôm chuyến về operator" đã tắt (vỡ dòng tiền).
import { getBookingDetails, getAdminInvoices, /* adminAcceptBooking, */ recordBookingCustomerCall, getBookingCustomerCallHistory, getCustomerCallReasons, setBookingTestFlag, setBookingDuplicateFlag, sendBookingPassToZalo } from '@/lib/api';
import { AdminCreatedBadge, canAdminReopenBooking, CANCELLED_BY_ROLE_LABEL, CurrentAccountLine, DriverAlertBadges, DriverReopenedBadge, DuplicateTripBadge, getStatusBadge, isBookingAdminCreated, ProvincePairLine, RoundTripBadge, RoundTripStageBadge, statusLabelMap, TestTripBadge } from './booking-shared';
import { ReopenBookingDialog } from './reopen-booking-dialog';
import { useProvinceOptions } from '@/hooks/use-province-options';
import { provincePairLabel } from '@/lib/province-labels';
import { buildDiscountRows, extractRoundTripBreakdown, grossTransportPrice, subtractableDiscountTotal } from './price-breakdown-utils';
import { buildTripPassText } from './booking-pass-utils';
import type {} from '@/lib/types';
import { formatScheduleWindow } from './schedule-window';
import type { Booking, BookingEInvoice, CustomerCallStatus, BookingCustomerCallEvent } from '@/lib/types';
import {
  describeEInvoiceStatus,
  formatInvoiceTripDate,
  resolveMisaPdfDownloadUrl,
  resolveMisaViewUrl,
  type EInvoiceStatusView,
} from '../../invoices/invoice-utils';
import { useToast } from '@/hooks/use-toast';
import { Card } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
// Dùng CHUNG hàm suy pha với hàng đợi CSKH — hai màn lệch nhau là bỏ qua bước nhận việc.
import { rowIsBeforePhase } from '../../crm-queue/queue-tabs';
import { Label } from '@/components/ui/label';
import { MacroRuleBadge, MacroRuleQuickEditDialog } from './macro-rule-quick-edit-dialog';
import { DriverHtxCell } from '../../drivers/components/driver-htx-cell';


const paymentMethodMap: Record<string, string> = {
  CASH: '💵 Tiền mặt',
  WALLET: '💳 Ví điện tử',
};

const vehicleTypeMap: Record<string, string> = {
  CAR_4: 'Xe 4 chỗ',
  CAR_7: 'Xe 7 chỗ',
};

const EINVOICE_TONE_BADGE_CLASS: Record<EInvoiceStatusView['tone'], string> = {
  none: 'border-slate-200 bg-slate-50 text-slate-600',
  pending: 'border-blue-200 bg-blue-50 text-blue-700',
  submitting: 'border-indigo-200 bg-indigo-50 text-indigo-700',
  submitted: 'border-sky-200 bg-sky-50 text-sky-700',
  issued: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  retryable: 'border-amber-200 bg-amber-50 text-amber-800',
  permanent: 'border-red-200 bg-red-50 text-red-700',
  skipped: 'border-zinc-200 bg-zinc-100 text-zinc-700',
};

export function PriceBreakdownCard({ booking }: { booking: Booking }) {
  const [editingRuleId, setEditingRuleId] = React.useState<number | null>(null);
  const fmtVnd = (v: number | string | null | undefined) =>
    new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(Number(v ?? 0));
  // Định dạng % biểu phí gọn theo chuẩn VN: 0.05 → "5%", 0.015 → "1,5%", 0.0425 → "4,25%".
  const fmtPct = (rate: number | string | null | undefined): string | null => {
    if (rate === null || rate === undefined || rate === '') return null;
    const n = Number(rate);
    if (!Number.isFinite(n)) return null;
    return `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 }).format(n * 100)}%`;
  };

  const breakdown = booking.priceBreakdown;
  const earnings = booking.driverEarnings;

  const roundTripBreakdown = extractRoundTripBreakdown(breakdown);

  // Surcharges EXCLUDES VAT — VAT lives on its own line below "Giá thực tế"
  // so the flow reads: base + surcharges → discounts → giá thực tế → VAT →
  // khách trả.
  const surcharges: Array<{ label: string; value: number }> = breakdown ? [
    ...(Number(breakdown.waitingFee ?? 0) > 0
      ? [{
          label:
            Number(breakdown.billableWaitMinutes ?? 0) > 0
              ? `Phí chờ vượt miễn phí (${Math.round((Number(breakdown.billableWaitMinutes) / 60) * 10) / 10} giờ)`
              : 'Phí chờ vượt miễn phí',
          value: Number(breakdown.waitingFee ?? 0),
        }]
      : []),
    { label: 'Phụ phí kích thước', value: Number(breakdown.sizeSurcharge ?? 0) },
    { label: 'Phụ phí trọng lượng', value: Number(breakdown.weightSurcharge ?? 0) },
    { label: 'Phụ phí cuối tuần', value: Number(breakdown.weekendSurcharge ?? 0) },
    { label: 'Phụ phí ngày lễ', value: Number(breakdown.holidaySurcharge ?? 0) },
    { label: 'Phí dịch vụ', value: Number(breakdown.serviceFee ?? 0) },
  ].filter(r => r.value > 0) : [];

  const discounts = buildDiscountRows(breakdown);

  const vatAmount = Number(breakdown?.vatAmount ?? 0);
  // CHỈ trừ loyalty + promotion. `seatDiscountAmount` backend đã trừ sẵn vào
  // `transportPrice` (và `booking.price` = transportPrice + phụ phí), nên cộng nó
  // vào đây là trừ hai lần — xem ghi chú ở price-breakdown-utils.ts.
  const totalDiscount = subtractableDiscountTotal(breakdown);
  // Chặn sàn 0 cho khớp backend: `pricing.service.ts` chốt
  // `priceAfterDiscount = Math.max(0, currentPrice - discount)` rồi mới cộng VAT.
  // Không clamp thì ca loyalty + mã KM > giá chuyến sẽ hiện "Giá thực tế" ÂM trong
  // khi "Khách trả" là 0 — cột tự mâu thuẫn.
  const priceAfterDiscountUi = Math.max(0, Number(booking.price ?? 0) - totalDiscount);
  const finalPrice = Number(booking.finalPrice ?? booking.price ?? 0);
  const tipAmount = Math.max(0, Number(booking.tipAmount ?? 0));

  // Driver / HTX / Vigo allocation rebuild. Restored after f93e369 cut the
  // entire section as a "duplicate" — the pricing-chain repeat was the
  // duplicate, but the split itself is what support / accounting actually
  // needed for receipt review. We keep the chain consolidated above and only
  // show the allocation below.
  let allocation: React.ReactNode = null;
  if (earnings) {
    const earnPriceAfterDiscount = Number(
      earnings.priceAfterDiscount ?? priceAfterDiscountUi,
    );
    const pit = Number(earnings.personalIncomeTaxAmount ?? 0);
    const htxCommission = Number(earnings.htxCommission ?? 0);
    const vigoCommission = Number(earnings.vigoCommission ?? 0);
    const htxVatRemit = Number(earnings.htxVatRemit ?? 0);
    const vigoVatRemit = Number(earnings.vigoVatRemit ?? 0);
    const htxTotalReceived = Number(earnings.htxTotalReceived ?? 0);
    const vigoTotalReceived = Number(earnings.vigoTotalReceived ?? 0);
    const driverRateNum =
      earnings.commissionRate != null && Number.isFinite(Number(earnings.commissionRate))
        ? Number(earnings.commissionRate)
        : null;
    const standardRateNum =
      (earnings.standardCommissionRate ?? earnings.bookingCommissionRate) != null &&
      Number.isFinite(Number(earnings.standardCommissionRate ?? earnings.bookingCommissionRate))
        ? Number(earnings.standardCommissionRate ?? earnings.bookingCommissionRate)
        : null;
    const htxRateNum =
      earnings.htxCommissionRate != null && Number.isFinite(Number(earnings.htxCommissionRate))
        ? Number(earnings.htxCommissionRate)
        : null;
    const pitRateNum =
      (earnings.pitRate ?? earnings.personalIncomeTaxRate) != null &&
      Number.isFinite(Number(earnings.pitRate ?? earnings.personalIncomeTaxRate))
        ? Number(earnings.pitRate ?? earnings.personalIncomeTaxRate)
        : null;
    const driverRatePct = fmtPct(driverRateNum);
    const standardRatePct = fmtPct(standardRateNum);
    const htxRatePct = fmtPct(htxRateNum);
    const pitRatePct = fmtPct(pitRateNum);
    const hasCustomDriverRate =
      driverRateNum != null &&
      standardRateNum != null &&
      Math.abs(driverRateNum - standardRateNum) > 1e-6;
    const htxVatSharePct =
      driverRateNum != null ? fmtPct(Math.max(0, Math.min(1, 1 - driverRateNum))) : null;
    const vigoVatSharePct =
      driverRateNum != null ? fmtPct(Math.max(0, Math.min(1, driverRateNum))) : null;
    const isCommissionOffset = earnings.voucherSettlementMode === 'COMMISSION_OFFSET';
    // Phí nền tảng THỰC TRỪ ví tài xế: ưu tiên `commissionAmount` thay vì
    // `htxCommission + vigoCommission` (trước đây khi có KM, tổng htx+vigo đã bị
    // trừ KM xuống 0 hoặc âm trong khi ví tài vẫn bị trừ commissionAmount, làm phép
    // tính hiển thị "Chi phí − Phí nền tảng − TNCN = Tiền mặt" bị lệch mắt).
    const driverCommissionFee = Number(
      earnings.commissionAmount ?? htxCommission + vigoCommission,
    );
    const voucherOffset = Number(earnings.voucherCommissionOffset ?? 0);
    const depositReimbursement = Number(earnings.driverDepositReimbursement ?? 0);
    const legacyBonus = isCommissionOffset ? 0 : Number(earnings.driverDiscountBonus ?? 0);
    const cashKept = Number(
      earnings.tripCashKept ?? earnPriceAfterDiscount - driverCommissionFee - pit,
    );
    const totalReceived = Number(
      earnings.driverTotalReceived ??
        cashKept + (isCommissionOffset ? depositReimbursement : legacyBonus),
    );
    // Kiểm SỰ TỒN TẠI của trường, không kiểm dấu: tài 0% không thuộc HTX có
    // htxCommission = vigoCommission = 0, và giờ vigoCommission còn có thể ÂM
    // (Vigo bù cho HTX hoặc gánh voucher) — kiểm `> 0` sẽ rơi nhầm
    // vào nhánh legacy (dành cho chuyến trước migration
    // 1782000000000-AddBookingEarningsBreakdown) và mất ô "Tổng kiểm tra".
    const hasNewSplit =
      earnings.htxCommission !== undefined && earnings.vigoCommission !== undefined;

    if (hasNewSplit) {
      // Tổng kiểm tra: TX + HTX + Vigo must reconcile to Khách trả within
      // 1đ (rounding noise). Anything bigger means the booking's persisted
      // earnings breakdown drifted — admin sees ⚠ and can investigate.
      const sumCheck = totalReceived + htxTotalReceived + vigoTotalReceived;
      const reconciles = Math.abs(sumCheck - finalPrice) < 1;

      allocation = (
        <div className="space-y-3 border-t pt-3">
          <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            Phân bổ doanh thu
          </div>

          {/* Tài xế */}
          <div className="border-l-2 border-blue-500 pl-3 space-y-1.5 text-sm">
            <div className="text-xs font-semibold text-blue-700 uppercase tracking-wide">Tài xế</div>
            <div className="flex justify-between">
              <span>Chi phí</span>
              <span>{fmtVnd(earnPriceAfterDiscount)}</span>
            </div>
            <div className="flex justify-between gap-2 text-red-600">
              <span>
                − Phí nền tảng
                {driverRatePct && (
                  <span className="text-xs font-normal text-muted-foreground">
                    {' '}
                    ({hasCustomDriverRate && standardRatePct
                      ? `${driverRatePct}, chuẩn ${standardRatePct}`
                      : driverRatePct})
                  </span>
                )}
                {isCommissionOffset && voucherOffset > 0 && (
                  <span className="text-xs font-normal text-muted-foreground">
                    {' '}
                    (đã trừ {fmtVnd(voucherOffset)} KM)
                  </span>
                )}
              </span>
              <span className="shrink-0">
                {driverCommissionFee <= 0
                  ? fmtVnd(driverCommissionFee)
                  : `-${fmtVnd(driverCommissionFee)}`}
              </span>
            </div>
            {pit > 0 && (
              <div className="flex justify-between text-red-600">
                <span>
                  − Thuế TNCN
                  {pitRatePct && (
                    <span className="text-xs font-normal text-muted-foreground"> ({pitRatePct})</span>
                  )}
                </span>
                <span>-{fmtVnd(pit)}</span>
              </div>
            )}
            <div className="flex justify-between border-t pt-1 font-medium">
              <span>= Tiền mặt</span>
              <span>{fmtVnd(cashKept)}</span>
            </div>
            {depositReimbursement > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>+ Bù chênh KM vào ví ký quỹ</span>
                <span>+{fmtVnd(depositReimbursement)}</span>
              </div>
            )}
            {legacyBonus > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>+ Cộng vào ví thưởng KM</span>
                <span>+{fmtVnd(legacyBonus)}</span>
              </div>
            )}
            {tipAmount > 0 && (
              <div className="flex justify-between text-amber-700">
                <span>+ Tiền típ thêm (0% phí)</span>
                <span>+{fmtVnd(tipAmount)}</span>
              </div>
            )}
            <div className="flex justify-between border-t pt-1 font-semibold">
              <span>
                {tipAmount > 0
                  ? '= Tổng tài xế thực nhận (gồm típ)'
                  : '= Tổng tài xế thực nhận'}
              </span>
              <span className="text-blue-700">
                {fmtVnd(totalReceived + tipAmount)}
              </span>
            </div>
          </div>

          {/* HTX */}
          {(() => {
            const receivingHtxName =
              earnings.htxTransportCompanyName ??
              booking.transportCompany?.name ??
              booking.driver?.linkedTransportCompany?.name ??
              booking.driver?.transportCompany?.name ??
              null;
            const isLinkedHtxReceiving =
              earnings.htxAttributionSource === 'LINKED' ||
              Boolean(booking.transportCompany?.isLinked) ||
              (earnings.htxAttributionSource === undefined &&
                Boolean(
                  booking.driver?.linkedTransportCompanyId ||
                    booking.driver?.linkedTransportCompany,
                ));
            return (
              <div className="border-l-2 border-purple-500 pl-3 space-y-1.5 text-sm">
                <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-purple-700 uppercase tracking-wide">
                  <span>HTX</span>
                  {receivingHtxName && (
                    <span className="normal-case font-medium text-foreground">
                      · {receivingHtxName}
                    </span>
                  )}
                  {isLinkedHtxReceiving && (
                    <Badge
                      variant="outline"
                      className="normal-case h-4 px-1.5 text-[10px] font-medium border-purple-300 bg-purple-50 text-purple-700"
                    >
                      HTX liên kết
                    </Badge>
                  )}
                  {htxRatePct && (
                    <Badge
                      variant="outline"
                      className="normal-case h-4 px-1.5 text-[10px] font-medium border-purple-200 bg-white text-purple-700"
                    >
                      {receivingHtxName || booking.driverId
                        ? `Biểu phí ${htxRatePct}`
                        : `Biểu phí mặc định ${htxRatePct}`}
                    </Badge>
                  )}
                </div>
                <div className="flex justify-between">
                  <span>
                    Doanh thu HTX{' '}
                    <span className="text-xs text-muted-foreground">
                      ({htxRatePct ? `hoa hồng ${htxRatePct}` : 'hoa hồng'})
                    </span>
                  </span>
                  <span>{fmtVnd(htxCommission)}</span>
                </div>
                {htxVatRemit > 0 && (
                  <div className="flex justify-between">
                    <span>
                      VAT HTX phải nộp
                      {htxVatSharePct && (
                        <span className="text-xs text-muted-foreground"> ({htxVatSharePct})</span>
                      )}
                    </span>
                    <span>{fmtVnd(htxVatRemit)}</span>
                  </div>
                )}
                {pit > 0 && (
                  <div className="flex justify-between">
                    <span>
                      Thuế TNCN nộp hộ tài xế
                      {pitRatePct && (
                        <span className="text-xs text-muted-foreground"> ({pitRatePct})</span>
                      )}
                    </span>
                    <span>{fmtVnd(pit)}</span>
                  </div>
                )}
                <div className="flex justify-between border-t pt-1 font-semibold">
                  <span>= Tổng HTX</span>
                  <span className="text-purple-700">{fmtVnd(htxTotalReceived)}</span>
                </div>
              </div>
            );
          })()}

          {/* Vigo */}
          <div className="border-l-2 border-red-500 pl-3 space-y-1.5 text-sm">
            <div className="text-xs font-semibold text-red-700 uppercase tracking-wide">Vigo</div>
            <div className="flex justify-between">
              <span>Doanh thu Vigo (hoa hồng)</span>
              <span>{fmtVnd(vigoCommission)}</span>
            </div>
            {vigoVatRemit > 0 && (
              <div className="flex justify-between">
                <span>
                  VAT Vigo phải nộp
                  {vigoVatSharePct && (
                    <span className="text-xs text-muted-foreground"> ({vigoVatSharePct})</span>
                  )}
                </span>
                <span>{fmtVnd(vigoVatRemit)}</span>
              </div>
            )}
            <div className="flex justify-between border-t pt-1 font-semibold">
              <span>= Tổng Vigo</span>
              <span className="text-red-700">{fmtVnd(vigoTotalReceived)}</span>
            </div>
          </div>

          <div className={`flex justify-between border-t pt-2 text-xs ${reconciles ? 'text-muted-foreground' : 'text-amber-600 font-medium'}`}>
            <span>
              {tipAmount > 0
                ? 'Tổng kiểm tra cước (TX chưa típ + HTX + Vigo)'
                : 'Tổng kiểm tra (TX + HTX + Vigo)'}
            </span>
            <span>
              {fmtVnd(sumCheck)} {reconciles ? '✓' : '⚠'}
            </span>
          </div>
        </div>
      );
    } else {
      // Legacy fallback for bookings completed before
      // 1782000000000-AddBookingEarningsBreakdown. Pre-migration rows have no
      // HTX/Vigo split persisted; show driver math with a single platform
      // commission line so old history rows still render meaningfully.
      const commission = Number(earnings.commissionAmount ?? 0);
      const legacyTotalReceived = Number(
        earnings.netEarnings ?? earnPriceAfterDiscount - commission - pit,
      );
      allocation = (
        <div className="space-y-3 border-t pt-3">
          <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            Phân bổ doanh thu
          </div>
          <div className="border-l-2 border-blue-500 pl-3 space-y-1.5 text-sm">
            <div className="text-xs font-semibold text-blue-700 uppercase tracking-wide">Tài xế</div>
            <div className="flex justify-between">
              <span>Chi phí</span>
              <span>{fmtVnd(earnPriceAfterDiscount)}</span>
            </div>
            <div className="flex justify-between text-red-600">
              <span>− Hoa hồng nền tảng</span>
              <span>
                {commission <= 0 ? fmtVnd(commission) : `-${fmtVnd(commission)}`}
              </span>
            </div>
            {pit > 0 && (
              <div className="flex justify-between text-red-600">
                <span>− Thuế TNCN</span>
                <span>-{fmtVnd(pit)}</span>
              </div>
            )}
            {tipAmount > 0 && (
              <div className="flex justify-between text-amber-700">
                <span>+ Tiền típ thêm (0% phí)</span>
                <span>+{fmtVnd(tipAmount)}</span>
              </div>
            )}
            <div className="flex justify-between border-t pt-1 font-semibold">
              <span>
                {tipAmount > 0
                  ? '= Tài xế thực nhận (gồm típ)'
                  : '= Tài xế thực nhận'}
              </span>
              <span className="text-blue-700">
                {fmtVnd(legacyTotalReceived + tipAmount)}
              </span>
            </div>
          </div>
          <div className="text-xs text-muted-foreground italic">
            Chuyến cũ trước khi tách HTX / Vigo — chỉ hiển thị hoa hồng gộp.
          </div>
        </div>
      );
    }
  }

  return (
    <Card className="p-3 space-y-3">
      <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Tài chính</div>

      {booking.distanceKm != null && (
        <div className="text-sm text-muted-foreground">
          Khoảng cách:{' '}
          <span className="font-medium text-foreground">
            {booking.isRoundTrip
              ? `${Number(booking.distanceKm).toFixed(1)} km / chiều (~${(Number(booking.distanceKm) * 2).toFixed(1)} km 2 chiều)`
              : `${Number(booking.distanceKm).toFixed(1)} km`}
          </span>
        </div>
      )}

      {/* Quy tắc giá áp dụng (Rule #ID / Đồng giá vùng đặc biệt / Tính theo KM) */}
      {(breakdown?.macroRuleId != null || breakdown?.priceSource) && (
        <div className="rounded-md border border-indigo-200/80 bg-indigo-50/60 p-2.5 space-y-1.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-indigo-900">Quy tắc giá áp dụng</span>
            {breakdown?.macroRuleId != null && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-6 px-2 text-[11px] border-indigo-300 bg-white text-indigo-700 hover:bg-indigo-100"
                onClick={() => setEditingRuleId(Number(breakdown.macroRuleId))}
              >
                Xem & Sửa Rule #{breakdown.macroRuleId}
              </Button>
            )}
          </div>
          {breakdown?.macroRuleId != null ? (
            <div className="space-y-1">
              <div className="flex items-center flex-wrap gap-1.5">
                <MacroRuleBadge
                  ruleId={Number(breakdown.macroRuleId)}
                  ruleName={breakdown.macroRuleName}
                  adjustmentType={breakdown.macroAdjustmentType}
                  onClick={(id) => setEditingRuleId(id)}
                />
              </div>
              {breakdown.macroAdjustmentType && (
                <div className="text-[11px] text-indigo-800/90">
                  Kiểu:{' '}
                  <span className="font-medium">
                    {breakdown.macroAdjustmentType === 'FIXED_PRICE'
                      ? 'Ghi đè giá cố định'
                      : breakdown.macroAdjustmentType === 'PERCENTAGE'
                        ? 'Tăng/giảm theo %'
                        : 'Cộng/trừ tiền cố định'}
                  </span>
                  {breakdown.macroDeltaAmount != null && Number(breakdown.macroDeltaAmount) !== 0 && (
                    <span>
                      {' '}
                      (Chênh lệch so với KM gốc:{' '}
                      <span className="font-medium">
                        {Number(breakdown.macroDeltaAmount) > 0 ? '+' : ''}
                        {fmtVnd(breakdown.macroDeltaAmount)}
                      </span>
                      )
                    </span>
                  )}
                </div>
              )}
              {(booking.pickupWardCode || booking.dropoffWardCode) && (
                <div className="text-[11px] text-muted-foreground">
                  Mã xã khớp: Đón <span className="font-mono">{booking.pickupWardCode || '—'}</span> → Trả{' '}
                  <span className="font-mono">{booking.dropoffWardCode || '—'}</span>
                </div>
              )}
            </div>
          ) : breakdown?.priceSource?.startsWith('FLAT_') ? (
            <div className="text-indigo-800">
              ✈️ Đồng giá vùng đặc biệt
              {breakdown.flatPriceId != null ? ` (Mã bảng giá #${breakdown.flatPriceId})` : ''}
            </div>
          ) : (
            <div className="text-muted-foreground">
              📏 Tính theo bảng giá KM mặc định (không áp quy tắc vùng)
            </div>
          )}
        </div>
      )}

      {breakdown ? (
        <div className="space-y-1.5 text-sm">
          <div className="text-xs font-medium text-muted-foreground">Giá cước</div>
          {roundTripBreakdown ? (
            <>
              <div className="flex justify-between">
                <span>Cước chiều đi</span>
                <span>{fmtVnd(roundTripBreakdown.outboundPrice)}</span>
              </div>
              <div className="flex justify-between">
                <span>
                  Cước chiều về
                  {roundTripBreakdown.returnDiscountPercent > 0 && (
                    <span className="text-teal-700 dark:text-teal-400">
                      {' '}(giảm {roundTripBreakdown.returnDiscountPercent}%)
                    </span>
                  )}
                </span>
                <span>{fmtVnd(roundTripBreakdown.returnLegPrice)}</span>
              </div>
            </>
          ) : (
            <div className="flex justify-between">
              {/* Nhãn nói rõ đây là số GỘP khi có giảm ghế: chuyến 2 ghế tuyến
                  300k hiện 600.000 chứ không phải 300.000, không có chú thích thì
                  kế toán/CSKH dễ tưởng sai giá tuyến. */}
              <span>
                Giá vận chuyển
                {Number(breakdown.seatDiscountAmount ?? 0) > 0 && (
                  <span className="text-muted-foreground"> (trước giảm ghế)</span>
                )}
              </span>
              {/* GỘP (trước giảm ghế) để dòng "giảm theo số ghế" bên dưới có cái mà
                  trừ. Chuyến không phải CARPOOL thì seatDiscountAmount = 0 nên số này
                  bằng đúng transportPrice như cũ. */}
              <span>{fmtVnd(grossTransportPrice(breakdown))}</span>
            </div>
          )}
          {surcharges.map(s => (
            <div key={s.label} className="flex justify-between">
              <span>{s.label}</span>
              <span>+{fmtVnd(s.value)}</span>
            </div>
          ))}

          {discounts.length > 0 && (
            <>
              <div className="text-xs font-medium text-muted-foreground pt-1">Giảm giá</div>
              {discounts.map(d => (
                <div key={d.label} className="flex justify-between text-orange-600">
                  <span>{d.label}</span>
                  <span>-{fmtVnd(d.value)}</span>
                </div>
              ))}
            </>
          )}

          <div className="flex justify-between border-t pt-1.5 font-medium">
            <span>Giá thực tế</span>
            <span>{fmtVnd(priceAfterDiscountUi)}</span>
          </div>
          {vatAmount > 0 && (
            <div className="flex justify-between">
              <span>
                Thuế VAT
                {fmtPct(earnings?.vatRate) && (
                  <span className="text-xs text-muted-foreground"> ({fmtPct(earnings?.vatRate)})</span>
                )}
              </span>
              <span>+{fmtVnd(vatAmount)}</span>
            </div>
          )}
        </div>
      ) : (
        <div className="flex justify-between text-sm">
          <span className="text-muted-foreground">Giá gốc</span>
          <span className="font-medium">{fmtVnd(booking.price)}</span>
        </div>
      )}

      <div className="flex justify-between border-t pt-2 text-sm">
        <span className="font-semibold">Khách trả</span>
        <span className="font-semibold text-green-600">{fmtVnd(finalPrice)}</span>
      </div>
      {tipAmount > 0 && (
        <div className="space-y-1 rounded-md border border-amber-200 bg-amber-50/70 px-2.5 py-2 text-sm">
          <div className="flex justify-between gap-2 text-amber-800">
            <span>Tiền típ thêm (tài xế thu)</span>
            <span className="shrink-0 font-semibold">+{fmtVnd(tipAmount)}</span>
          </div>
          {booking.paymentMethod !== 'WALLET' ? (
            <div className="flex justify-between gap-2 border-t border-amber-200/80 pt-1 font-semibold text-amber-950">
              <span>Tổng tài xế thu</span>
              <span className="shrink-0">{fmtVnd(finalPrice + tipAmount)}</span>
            </div>
          ) : (
            <div className="flex justify-between gap-2 border-t border-amber-200/80 pt-1 font-semibold text-amber-950">
              <span>Tài xế thu tiền mặt (tiền típ)</span>
              <span className="shrink-0">+{fmtVnd(tipAmount)}</span>
            </div>
          )}
        </div>
      )}
      {booking.paymentMethod && (
        <div className="text-xs text-muted-foreground -mt-1">
          Phương thức: {paymentMethodMap[booking.paymentMethod] ?? booking.paymentMethod}
        </div>
      )}

      {allocation}
      <MacroRuleQuickEditDialog
        ruleId={editingRuleId}
        onClose={() => setEditingRuleId(null)}
      />
    </Card>
  );
}

// Gọi check khách — nhãn + toast + badge dùng chung cho khối chi tiết lẫn cột danh sách.
const CUSTOMER_CALL_LABEL: Record<CustomerCallStatus, string> = {
  CLAIMED: 'Đã nhận gọi',
  CALLED: 'Đã gọi',
  UNREACHED: 'Không gọi được',
};
const CUSTOMER_CALL_TOAST: Record<CustomerCallStatus, string> = {
  CLAIMED: 'Đã nhận gọi check khách.',
  CALLED: 'Đã gọi được khách.',
  UNREACHED: 'Đã ghi nhận không liên lạc được.',
};
// Badge 4 trạng thái: null = Chưa gọi (đỏ), CLAIMED = xanh dương, CALLED = xanh lá,
// UNREACHED = hổ phách. Style thống nhất 2 nơi render.
export function CustomerCallBadge({ status }: { status?: CustomerCallStatus | null }) {
  if (status === 'CALLED') return <Badge className="whitespace-nowrap bg-green-600 text-white hover:bg-green-600 text-[10px] px-1.5 py-0">Đã gọi</Badge>;
  if (status === 'UNREACHED') return <Badge className="whitespace-nowrap bg-amber-500 text-white hover:bg-amber-500 text-[10px] px-1.5 py-0">Không gọi được</Badge>;
  if (status === 'CLAIMED') return <Badge className="whitespace-nowrap bg-blue-600 text-white hover:bg-blue-600 text-[10px] px-1.5 py-0">Đã nhận gọi</Badge>;
  return <Badge variant="destructive" className="whitespace-nowrap text-[10px] px-1.5 py-0">Chưa gọi</Badge>;
}

// Exported (only the keyword — no behavior/signature change) so it can be
// unit-tested standalone, same pattern as PriceBreakdownCard above: lets a
// test mock getBookingDetails() and assert on badges (e.g.
// switchedToWholeCar) without mounting the whole BookingsTable.
export function BookingDetail({ bookingId, onClose, onDuplicate, onCallRecorded, onTestFlagChanged, onDuplicateFlagChanged, onReopened }: {
  bookingId: string,
  onClose: () => void,
  // Bỏ trống (vd trong unit test) → không hiện nút "Nhân bản chuyến".
  onDuplicate?: (booking: Booking) => void,
  // CSKH gọi check khách xong → báo danh sách refetch cột "Gọi check".
  onCallRecorded?: () => void,
  // Gạt công tắc "chuyến test" xong → báo danh sách refetch để badge TEST ngoài
  // bảng cập nhật. Dialog có state RIÊNG, không có callback này thì hàng ngoài
  // đứng im tới khi F5. Optional vì test render component này trần.
  onTestFlagChanged?: () => void,
  // Gạt công tắc "chuyến trùng" xong → báo danh sách refetch (badge TRÙNG + bộ lọc ngoài
  // bảng). Cùng lý do với onTestFlagChanged: dialog có state RIÊNG.
  onDuplicateFlagChanged?: () => void,
  // Admin gỡ tài xế & mở lại tìm tài mới xong → báo danh sách ngoài refetch.
  onReopened?: () => void,
}) {
  const [booking, setBooking] = React.useState<Booking | null>(null);
  const { names: provinceNames } = useProvinceOptions();
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const { toast } = useToast();

  // CSKH gọi check khách: note nội bộ + lịch sử (tách khỏi Ghi chú của khách).
  const [callNote, setCallNote] = React.useState('');
  const [callSaving, setCallSaving] = React.useState<CustomerCallStatus | null>(null);
  const [callHistory, setCallHistory] = React.useState<BookingCustomerCallEvent[]>([]);
  // Lý do chuẩn hoá — danh mục lấy từ backend (system_config) nên ops sửa được, không hardcode.
  const [callReason, setCallReason] = React.useState<string>('');
  const [reasonOptions, setReasonOptions] = React.useState<string[]>([]);

  // Công tắc "chuyến test". `testSaving` khoá Switch trong lúc gọi API — bấm nhanh
  // 2 lần sẽ sinh 2 request đua nhau và kết quả cuối cùng là ngẫu nhiên.
  const [testSaving, setTestSaving] = React.useState(false);
  // Giá trị đang chờ xác nhận (chỉ dùng cho chuyến ĐÃ hoàn thành). null = không hỏi gì.
  const [pendingTestFlag, setPendingTestFlag] = React.useState<boolean | null>(null);

  // Công tắc "chuyến trùng". State RIÊNG chứ không dùng chung `testSaving`: dùng chung thì
  // gạt một cờ sẽ khoá luôn cờ kia, và nếu một request treo thì cả hai công tắc chết.
  //
  // KHÔNG có `pendingDuplicateFlag`: cờ này không đụng tiền lẫn báo cáo nên chuyến đã
  // COMPLETED cũng không cần hỏi xác nhận — gạt sai chỉ sai một cái nhãn, gạt lại là xong.
  const [duplicateSaving, setDuplicateSaving] = React.useState(false);
  const [reopenOpen, setReopenOpen] = React.useState(false);
  const [fallbackInvoice, setFallbackInvoice] = React.useState<BookingEInvoice | null>(null);
  const [copiedInvoiceLink, setCopiedInvoiceLink] = React.useState(false);

  React.useEffect(() => {
    // Phần phụ: lỗi thì dropdown rỗng, không chặn thao tác ghi nhận cuộc gọi.
    getCustomerCallReasons().then(setReasonOptions).catch(() => setReasonOptions([]));
  }, []);

  const loadCallHistory = React.useCallback(async () => {
    if (!bookingId) return;
    // Phần phụ — lỗi thì để trống, không chặn phần chi tiết chính.
    try {
      setCallHistory(await getBookingCustomerCallHistory(bookingId));
    } catch {
      setCallHistory([]);
    }
  }, [bookingId]);

  React.useEffect(() => {
    let cancelled = false;
    const fetchDetails = async () => {
      if (!bookingId) return;
      setIsLoading(true);
      setError(null);
      setFallbackInvoice(null);
      try {
        const details = await getBookingDetails(bookingId);
        if (cancelled) return;
        setBooking(details);
        // Dự phòng tương thích ngược: nếu BE cũ chưa trả `details.invoice` cho chuyến COMPLETED,
        // thử hỏi `/bookings/admin/invoices?search=<id>` (bỏ qua im lặng nếu user không có quyền `invoices`).
        if (
          details?.status === 'COMPLETED' &&
          details.invoice === undefined &&
          typeof getAdminInvoices === 'function'
        ) {
          try {
            const invRes = await getAdminInvoices({ search: details.id, limit: 5 });
            if (!cancelled) {
              const matched = invRes?.data?.find((r) => r.id === details.id);
              if (matched?.invoice) {
                setFallbackInvoice(matched.invoice as BookingEInvoice);
              }
            }
          } catch {
            // Không chặn hiển thị chi tiết chuyến khi user không có quyền `invoices`.
          }
        }
      } catch (err: any) {
        if (cancelled) return;
        setError(err.message);
        toast({ variant: 'destructive', title: 'Không thể tải chi tiết', description: err.message });
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    fetchDetails();
    loadCallHistory();
    setCallNote('');
    return () => {
      cancelled = true;
    };
  }, [bookingId, toast, loadCallHistory]);

  const handleRecordCall = async (status: CustomerCallStatus) => {
    if (!booking) return;
    setCallSaving(status);
    try {
      await recordBookingCustomerCall(booking.id, {
        status,
        note: callNote.trim() || undefined,
        reason: callReason || undefined,
      });
      toast({ title: 'Đã lưu', description: CUSTOMER_CALL_TOAST[status] });
      setCallNote('');
      setCallReason('');
      // Cập nhật trạng thái tại chỗ + reload lịch sử; báo danh sách ngoài refetch cột.
      // Vá CẢ cột theo pha (cùng `rowIsBeforePhase` như nút bên dưới): chỉ vá
      // customerCallStatus thì badge đổi mà nút vẫn là "Nhận gọi" → bấm lại bị backend
      // chặn vì việc đã có người giữ (chính mình) → ghi chú không lưu được.
      setBooking((prev) =>
        prev
          ? {
              ...prev,
              customerCallStatus: status,
              ...(rowIsBeforePhase(prev) ? { callBeforeStatus: status } : { callAfterStatus: status }),
            }
          : prev,
      );
      await loadCallHistory();
      onCallRecorded?.();
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Không lưu được', description: err.message });
      // Nhận bị từ chối = dữ liệu trên màn đã cũ (người khác/chính mình đã nhận) → tải lại
      // để nút chuyển sang ghi kết quả. Giữ nguyên ghi chú đang gõ để khỏi phải gõ lại.
      if (status === 'CLAIMED') {
        try {
          setBooking(await getBookingDetails(booking.id));
          await loadCallHistory();
        } catch {
          // Phần phụ — tải lại hỏng thì giữ màn cũ, toast lỗi ở trên đã đủ.
        }
      }
    } finally {
      setCallSaving(null);
    }
  };

  /**
   * Gạt công tắc "chuyến test".
   *
   * Cập nhật lạc quan rồi revert về GIÁ TRỊ CŨ ĐÃ CHỤP nếu lỗi — không revert bằng
   * `!next` như mẫu ở promotions-table: ở đó `isActive` là boolean bắt buộc, còn
   * `isTestTrip` optional nên `!undefined === true` sẽ bịa ra một chuyến test.
   */
  const applyTestFlag = async (next: boolean) => {
    if (!booking) return;
    const previous = booking.isTestTrip;
    setTestSaving(true);
    setBooking((prev) => (prev ? { ...prev, isTestTrip: next } : prev));
    try {
      await setBookingTestFlag(booking.id, next);
      toast({
        title: next ? 'Đã đánh dấu chuyến test' : 'Đã bỏ đánh dấu chuyến test',
        description: next
          ? 'Chuyến này không còn được tính vào dashboard, tài chính, hoá đơn và đối soát HTX.'
          : 'Chuyến này được tính lại vào các báo cáo như bình thường.',
      });
      onTestFlagChanged?.();
    } catch (err: any) {
      // Vá lại đúng object đang có, KHÔNG nuốt response của API: response chỉ có
      // { id, isTestTrip }, gán cả object vào state sẽ làm trắng dialog.
      setBooking((prev) => (prev ? { ...prev, isTestTrip: previous } : prev));
      toast({ variant: 'destructive', title: 'Không lưu được', description: err.message });
    } finally {
      setTestSaving(false);
    }
  };

  /**
   * Gạt công tắc "chuyến trùng". Cùng khuôn lạc quan + revert với `applyTestFlag`, kể cả
   * chi tiết dễ sai: revert về GIÁ TRỊ CŨ ĐÃ CHỤP chứ không `!next` (field optional, nên
   * `!undefined === true` sẽ bịa ra một chuyến trùng).
   *
   * Không hỏi xác nhận ở bất kỳ trạng thái nào — xem ghi chú ở `duplicateSaving`.
   */
  const handleDuplicateToggle = async (next: boolean) => {
    if (!booking) return;
    const previous = booking.isDuplicateTrip;
    setDuplicateSaving(true);
    setBooking((prev) => (prev ? { ...prev, isDuplicateTrip: next } : prev));
    try {
      await setBookingDuplicateFlag(booking.id, next);
      toast({
        title: next ? 'Đã đánh dấu chuyến trùng' : 'Đã bỏ đánh dấu chuyến trùng',
        description: next
          ? 'CSKH không cần gọi lại chuyến này. Doanh thu và báo cáo KHÔNG đổi.'
          : 'Chuyến trở lại bình thường.',
      });
      onDuplicateFlagChanged?.();
    } catch (err: any) {
      // Vá lại đúng object đang có, KHÔNG nuốt response của API: response chỉ có
      // { id, isDuplicateTrip }, gán cả object vào state sẽ làm trắng dialog.
      setBooking((prev) => (prev ? { ...prev, isDuplicateTrip: previous } : prev));
      toast({ variant: 'destructive', title: 'Không lưu được', description: err.message });
    } finally {
      setDuplicateSaving(false);
    }
  };

  // Chuyến ĐÃ hoàn thành: tiền (ví tài xế, hoa hồng) đã chuyển rồi, cờ chỉ giấu chuyến
  // khỏi báo cáo. Hỏi xác nhận trước để admin biết mình đang làm gì.
  const handleTestToggle = (next: boolean) => {
    if (!booking) return;
    if (booking.status === 'COMPLETED') {
      setPendingTestFlag(next);
      return;
    }
    void applyTestFlag(next);
  };

  const serviceTypeMap: Record<string, string> = {
    RIDE: '🚗 Bao xe',
    DELIVERY: '📦 Giao hàng',
    CARPOOL: '🚌 Đi chung',
  };

  const getAddress = (addr: string | { address: string; lat?: number; lng?: number; long?: number } | null | undefined): string => {
    if (!addr) return 'N/A';
    if (typeof addr === 'string') return addr;
    return addr.address || 'N/A';
  };

  const getCoords = (addr: string | { address: string; lat?: number; lng?: number; long?: number } | null | undefined): string | null => {
    if (!addr || typeof addr === 'string') return null;
    const lat = addr.lat;
    const lng = addr.lng ?? (addr as any).long;
    if (lat != null && lng != null) return `${lat}, ${lng}`;
    return null;
  };

  const driverName = booking?.driver
    ? booking.driver.user?.fullName || (booking.driver as any).fullName || booking.driver.name || 'N/A'
    : null;

  // null = chuyến đi ngay (không có mốc hẹn nào). Xem chú thích ở card "Hẹn giờ".
  const scheduleWindow = formatScheduleWindow(
    booking?.scheduledFromTime ?? booking?.scheduledTime,
    booking?.scheduledToTime,
  );

  const [copiedPass, setCopiedPass] = React.useState(false);
  const [sendingZalo, setSendingZalo] = React.useState(false);
  const [sentZalo, setSentZalo] = React.useState(false);

  const handleCopyPass = async () => {
    if (!booking) return;
    const text = buildTripPassText(booking, provinceNames);
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedPass(true);
      setTimeout(() => setCopiedPass(false), 2000);
      toast({
        title: 'Đã sao chép thông tin chuyến',
        description: 'Đã copy đầy đủ thông tin để pass vào nhóm Zalo/Telegram.',
      });
    } catch {
      toast({
        variant: 'destructive',
        title: 'Không thể sao chép',
        description: 'Vui lòng thử lại hoặc cấp quyền clipboard cho trình duyệt.',
      });
    }
  };

  const handleSendZaloPass = async () => {
    if (!booking || sendingZalo) return;
    const text = buildTripPassText(booking, provinceNames);
    setSendingZalo(true);
    try {
      if (navigator?.clipboard?.writeText) {
        navigator.clipboard.writeText(text).catch(() => {});
      }
      const res = await sendBookingPassToZalo(booking.id, { message: text });
      setSentZalo(true);
      setTimeout(() => setSentZalo(false), 3000);
      toast({
        title: 'Đã pass chuyến vào nhóm Zalo',
        description: `Đã gửi vào nhóm "${res.groupName}"${
          res.matchedProvinceLabel ? ` (Tỉnh: ${res.matchedProvinceLabel})` : ' (Nhóm mặc định)'
        }.`,
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Gửi vào nhóm Zalo thất bại',
        description: err.message || 'Vui lòng kiểm tra cấu hình Vizio MCP.',
      });
    } finally {
      setSendingZalo(false);
    }
  };

  return (
    <>
    <Dialog open onOpenChange={(open) => { if (!open && !reopenOpen) onClose(); }}>
      <DialogContent className="sm:max-w-lg max-h-[90dvh] overflow-y-auto" onCloseAutoFocus={(e) => { e.preventDefault(); document.body.style.pointerEvents = ''; }}>
        <DialogHeader>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <DialogTitle>Chi tiết chuyến đi</DialogTitle>
              <DialogDescription className="break-all">
                Mã chuyến: {bookingId}
              </DialogDescription>
            </div>
            {booking && (
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleSendZaloPass}
                  disabled={sendingZalo}
                  className="h-8 gap-1.5 text-xs font-medium bg-blue-50 hover:bg-blue-100 text-blue-900 border-blue-300 dark:bg-blue-950/40 dark:border-blue-800 dark:text-blue-200"
                >
                  {sendingZalo ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
                  ) : sentZalo ? (
                    <Check className="h-3.5 w-3.5 text-green-600" />
                  ) : (
                    <Send className="h-3.5 w-3.5 text-blue-600" />
                  )}
                  {sendingZalo ? 'Đang gửi...' : sentZalo ? 'Đã gửi Zalo' : 'Pass nhóm Zalo'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleCopyPass}
                  className="h-8 gap-1.5 text-xs font-medium bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-200"
                >
                  {copiedPass ? <Check className="h-3.5 w-3.5 text-green-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedPass ? 'Đã copy' : 'Copy'}
                </Button>
              </div>
            )}
          </div>
        </DialogHeader>
        <div className="space-y-4 py-2">
          {isLoading && <div className="flex justify-center py-8"><Loader2 className="h-8 w-8 animate-spin" /></div>}
          {error && <p className="text-destructive text-center py-4">{error}</p>}
          {booking && (
            <>
              {/* Status & Service. All meta lives in one left-aligned badge
                  row now — status, service, trip shape, payment — so admin
                  scans a single line for the booking's at-a-glance summary. */}
              <div className="flex items-center gap-2 flex-wrap">
                {isBookingAdminCreated(booking) && <AdminCreatedBadge />}
                {getStatusBadge(booking)}
                {booking.isTestTrip && <TestTripBadge />}
                {booking.isDuplicateTrip && <DuplicateTripBadge />}
                {((booking.driverCancelCount ?? booking.driverCancelHistory?.length ?? 0) > 0) && (
                  <DriverReopenedBadge
                    count={booking.driverCancelCount ?? booking.driverCancelHistory?.length ?? 0}
                  />
                )}
                {booking.serviceType && (
                  <Badge variant="outline" className="text-xs">
                    {serviceTypeMap[booking.serviceType] ?? booking.serviceType}
                  </Badge>
                )}
                {booking.isRoundTrip && <RoundTripBadge />}
                {booking.isRoundTrip && booking.roundTripStage && (
                  <RoundTripStageBadge stage={booking.roundTripStage} />
                )}
                {booking.switchedToWholeCar && (
                  <Badge className="text-xs bg-amber-600 text-white hover:bg-amber-600">
                    🔁 Đã tự chuyển sang Bao xe
                  </Badge>
                )}
                {booking.isPooled && <Badge variant="secondary" className="text-xs">Đi chung</Badge>}
                {booking.requestedSeats != null && (
                  <Badge variant="outline" className="text-xs">
                    {booking.requestedSeats} người
                  </Badge>
                )}
                {booking.requestedVehicleType && (
                  <Badge variant="outline" className="text-xs">
                    {vehicleTypeMap[booking.requestedVehicleType] ?? booking.requestedVehicleType}
                  </Badge>
                )}
                {booking.paymentMethod && (
                  <Badge variant="outline" className="text-xs">
                    {paymentMethodMap[booking.paymentMethod] ?? booking.paymentMethod}
                  </Badge>
                )}
              </div>

              {/* Công tắc "chuyến test" — đặt ngay dưới hàng badge vì nó quyết định
                  liệu MỌI con số của chuyến này có được tính hay không. */}
              <div className="flex items-start justify-between gap-3 rounded-md border p-3">
                <div className="space-y-0.5">
                  <Label htmlFor="test-trip-toggle" className="text-sm font-medium">
                    Chuyến test
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Bật để loại chuyến khỏi dashboard, tài chính, hoá đơn và đối soát HTX.
                    {booking.status !== 'COMPLETED' &&
                      ' Bật trước khi chuyến hoàn thành thì chuyến cũng không chuyển tiền thật.'}
                  </p>
                </div>
                <Switch
                  id="test-trip-toggle"
                  // `=== true` chứ không phải giá trị trần: field optional, `checked={undefined}`
                  // biến Radix Switch thành uncontrolled và công tắc kẹt cứng.
                  checked={booking.isTestTrip === true}
                  disabled={testSaving}
                  onCheckedChange={handleTestToggle}
                  aria-label="Đánh dấu chuyến test"
                />
              </div>

              {/* Xác nhận cho chuyến ĐÃ HOÀN THÀNH — nói thẳng cái cờ này KHÔNG làm được,
                  để admin không tưởng nó hoàn tiền.
                  CỐ Ý là khối inline chứ không phải AlertDialog: lồng modal Radix trong
                  Dialog này tạo hai focus scope tranh nhau, ở jsdom nó lặp focus vô hạn tới
                  mức treo test. Khối cảnh báo tại chỗ vừa tránh hẳn vấn đề, vừa đỡ phải bắt
                  người dùng đọc modal-trên-modal. */}
              {pendingTestFlag !== null && (
                <div className="rounded-md border border-destructive/50 bg-destructive/5 p-3 space-y-2">
                  <p className="text-sm font-medium">
                    {pendingTestFlag
                      ? 'Đánh dấu chuyến ĐÃ HOÀN THÀNH là chuyến test?'
                      : 'Bỏ đánh dấu chuyến test?'}
                  </p>
                  {pendingTestFlag ? (
                    <div className="text-xs text-muted-foreground space-y-1">
                      <p>
                        Chuyến sẽ biến khỏi <b>hoá đơn VAT</b> và <b>đối soát HTX</b> — kể cả khi
                        hoá đơn/hợp đồng đã xuất cho khách.
                      </p>
                      <p>
                        Tiền <b>KHÔNG được hoàn</b>: ví tài xế và hoa hồng đã cộng vẫn giữ nguyên.
                        Muốn đảo ngược tiền thật, dùng &ldquo;Huỷ chuyến (đã hoàn thành)&rdquo;
                        thay vì công tắc này.
                      </p>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Chuyến sẽ được tính lại vào mọi báo cáo, gồm cả hoá đơn và đối soát HTX.
                    </p>
                  )}
                  <div className="flex justify-end gap-2">
                    <Button variant="outline" size="sm" onClick={() => setPendingTestFlag(null)}>
                      Huỷ
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => {
                        const next = pendingTestFlag;
                        setPendingTestFlag(null);
                        if (next !== null) void applyTestFlag(next);
                      }}
                    >
                      Xác nhận
                    </Button>
                  </div>
                </div>
              )}

              {/* Công tắc "chuyến trùng" — nhãn VẬN HÀNH, khác hẳn công tắc "chuyến test".
                  Thao tác giống nhau nên phần mô tả phải nói RÕ cái này KHÔNG làm gì: admin
                  đọc lướt rất dễ tưởng nó cũng loại chuyến khỏi báo cáo.

                  CỐ Ý nằm DƯỚI khối xác nhận `pendingTestFlag` chứ không kẹp vào giữa: khối
                  đó là cảnh báo TIỀN của công tắc test, phải dính liền công tắc vừa bấm. Chen
                  card này vào giữa thì cảnh báo "tiền KHÔNG được hoàn" trôi xuống dưới một
                  card khác và đọc như thể là cảnh báo của "chuyến trùng" — cờ chẳng đụng tiền. */}
              <div className="flex items-start justify-between gap-3 rounded-md border p-3">
                <div className="space-y-0.5">
                  <Label htmlFor="duplicate-trip-toggle" className="text-sm font-medium">
                    Chuyến trùng
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Bật khi khách đặt lặp cùng một chuyến — CSKH khỏi gọi lại. Doanh thu, báo
                    cáo và hoá đơn KHÔNG đổi; chuyến vẫn nằm trong hàng đợi gọi.
                  </p>
                </div>
                <Switch
                  id="duplicate-trip-toggle"
                  // `=== true`: field optional, `checked={undefined}` biến Radix Switch thành
                  // uncontrolled và công tắc kẹt cứng.
                  checked={booking.isDuplicateTrip === true}
                  disabled={duplicateSaving}
                  onCheckedChange={(next) => void handleDuplicateToggle(next)}
                  aria-label="Đánh dấu chuyến trùng"
                />
              </div>

              {/* Vi-now — customer used the 6-digit code flow instead of
                  going through dispatch. The journey differs enough that
                  admin needs a banner-sized callout, not just a small badge
                  in the crowded status row. */}
              {booking.isVinow && (
                <Card className="p-3 flex items-center gap-3 border-orange-300 bg-orange-50 dark:border-orange-900/60 dark:bg-orange-950/30">
                  <div className="h-9 w-9 rounded-full bg-orange-100 dark:bg-orange-900/50 flex items-center justify-center">
                    <Zap className="h-4 w-4 text-orange-700 dark:text-orange-300" />
                  </div>
                  <div className="flex-1 text-sm">
                    <div className="text-xs font-semibold uppercase tracking-wider text-orange-700 dark:text-orange-300">Vi-now</div>
                    <div className="font-semibold">Khách đặt qua Vinow</div>
                  </div>
                </Card>
              )}

              {/* Customer */}
              <Card className="p-3 space-y-1">
                <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Khách hàng</div>
                <div className="flex items-center gap-3">
                  <div className="h-9 w-9 rounded-full bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center">
                    <User className="h-4 w-4 text-blue-600" />
                  </div>
                  <div className="flex-1 text-sm">
                    <div className="font-semibold">{booking.senderInfo?.name || booking.customer?.fullName || 'N/A'}</div>
                    <div className="text-muted-foreground">{booking.senderInfo?.phone || booking.customer?.phone || 'N/A'}</div>
                    <CurrentAccountLine booking={booking} className="block text-xs text-muted-foreground" />
                    {/* SĐT người đi cùng — chỉ hiện khi chuyến có (backend strip khỏi
                        feed/offer nên tài chưa nhận chuyến không thấy). */}
                    {booking.companionPhone && (
                      <div className="text-muted-foreground">Người đi cùng: {booking.companionPhone}</div>
                    )}
                    <div className="text-xs text-muted-foreground mt-1 pt-1 border-t border-border/60">
                      <span className="font-medium text-foreground/80">Thời gian đặt:</span>{' '}
                      <span className="font-mono font-medium text-foreground">{formatVnDateTimeFull(booking.createdAt)}</span>
                    </div>
                  </div>
                </div>
              </Card>

              {/* Đặt hộ: đại lý đã đặt chuyến hộ khách — chỉ hiện với chuyến đặt hộ (backend trả agentPhone). */}
              {(booking.agentName || booking.agentPhone) && (
                <Card className="p-3 space-y-1 border-purple-200 bg-purple-50/50 dark:border-purple-900/50 dark:bg-purple-950/20">
                  <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Người đặt hộ (đại lý)</div>
                  <div className="flex items-center gap-3">
                    <div className="h-9 w-9 rounded-full bg-purple-100 dark:bg-purple-900/30 flex items-center justify-center">
                      <Store className="h-4 w-4 text-purple-600" />
                    </div>
                    <div className="flex-1 text-sm">
                      <div className="font-semibold">{booking.agentName || '—'}</div>
                      <div className="text-muted-foreground">{booking.agentPhone || '—'}</div>
                    </div>
                  </div>
                </Card>
              )}

              {/* Thông tin & link hoá đơn VAT (MISA) — hiện cho mọi chuyến đã hoàn thành hoặc có cấu hình xuất HĐ công ty/MST */}
              {(() => {
                const effectiveInvoice = booking.invoice ?? fallbackInvoice ?? null;
                const hasVatProfile = Boolean(booking.vatInfo?.companyName || booking.vatInfo?.taxCode);
                const isCompletedTrip = booking.status === 'COMPLETED';
                if (!isCompletedTrip && !hasVatProfile && !effectiveInvoice) return null;

                const statusView = describeEInvoiceStatus(effectiveInvoice);
                const viewHref = resolveMisaViewUrl(effectiveInvoice);
                const pdfHref = resolveMisaPdfDownloadUrl(effectiveInvoice);

                const handleCopyInvoiceLink = async () => {
                  if (!viewHref) return;
                  try {
                    if (navigator?.clipboard?.writeText) {
                      await navigator.clipboard.writeText(viewHref);
                    } else {
                      const ta = document.createElement('textarea');
                      ta.value = viewHref;
                      ta.style.position = 'fixed';
                      ta.style.opacity = '0';
                      document.body.appendChild(ta);
                      ta.select();
                      document.execCommand('copy');
                      document.body.removeChild(ta);
                    }
                    setCopiedInvoiceLink(true);
                    setTimeout(() => setCopiedInvoiceLink(false), 2000);
                    toast({
                      title: 'Đã sao chép link hoá đơn VAT',
                      description: 'Có thể gửi trực tiếp link tra cứu MISA này cho khách hàng.',
                    });
                  } catch {
                    toast({
                      variant: 'destructive',
                      title: 'Không thể sao chép link',
                      description: 'Vui lòng mở link và sao chép thủ công.',
                    });
                  }
                };

                return (
                  <Card
                    className="p-3 space-y-2 border-blue-200 bg-blue-50/40 dark:border-blue-900/50 dark:bg-blue-950/20"
                    data-testid="booking-detail-vat-invoice-card"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                        {isCompletedTrip ? 'Hoá đơn VAT (MISA)' : 'Thông tin xuất hoá đơn VAT'}
                      </div>
                      {(isCompletedTrip || effectiveInvoice) && !(booking.isTestTrip === true && !effectiveInvoice) && (
                        <Badge
                          variant="outline"
                          className={`text-xs font-medium ${EINVOICE_TONE_BADGE_CLASS[statusView.tone]}`}
                          data-testid="booking-detail-einvoice-status"
                        >
                          {statusView.label}
                        </Badge>
                      )}
                    </div>

                    <div className="flex items-start gap-3">
                      <div className="h-9 w-9 rounded-full bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center shrink-0 mt-0.5">
                        <Receipt className="h-4 w-4 text-blue-600" />
                      </div>
                      <div className="flex-1 min-w-0 text-sm space-y-1.5">
                        {hasVatProfile ? (
                          <div className="space-y-0.5">
                            <div className="font-semibold">{booking.vatInfo?.companyName || '—'}</div>
                            {booking.vatInfo?.taxCode && (
                              <div className="text-muted-foreground">
                                MST: <span className="font-mono text-foreground">{booking.vatInfo.taxCode}</span>
                              </div>
                            )}
                            {booking.vatInfo?.companyAddress && (
                              <div className="text-xs text-muted-foreground">{booking.vatInfo.companyAddress}</div>
                            )}
                            {booking.vatInfo?.invoiceEmail && (
                              <div className="text-xs text-muted-foreground">Email HĐ: {booking.vatInfo.invoiceEmail}</div>
                            )}
                          </div>
                        ) : (
                          <div className="text-xs text-muted-foreground">
                            Người mua: <span className="font-medium text-foreground">Khách lẻ (Người tiêu dùng)</span>
                          </div>
                        )}

                        {(isCompletedTrip || effectiveInvoice) && (
                          booking.isTestTrip === true && !effectiveInvoice ? (
                            <div className="text-xs text-muted-foreground italic">
                              Chuyến test — không phát hành hoá đơn VAT tự động.
                            </div>
                          ) : (
                            <div className="space-y-1 border-t border-blue-200/70 dark:border-blue-800/60 pt-1.5 text-xs">
                              {(effectiveInvoice?.invSeries || effectiveInvoice?.invNo) && (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-muted-foreground">Số hoá đơn:</span>
                                  {effectiveInvoice.invSeries && (
                                    <span className="font-mono text-muted-foreground">{effectiveInvoice.invSeries}</span>
                                  )}
                                  {effectiveInvoice.invNo && (
                                    <span className="font-mono font-semibold text-foreground" data-testid="booking-detail-einvoice-invno">
                                      #{effectiveInvoice.invNo}
                                    </span>
                                  )}
                                </div>
                              )}

                              {effectiveInvoice?.lookupCode && (
                                <div className="flex flex-wrap items-center gap-1 text-muted-foreground">
                                  <span>Mã tra cứu:</span>
                                  {viewHref ? (
                                    <a
                                      href={viewHref}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-0.5 font-mono text-primary underline-offset-2 hover:underline"
                                    >
                                      {effectiveInvoice.lookupCode}
                                      <ExternalLink className="h-3 w-3" />
                                    </a>
                                  ) : (
                                    <span className="font-mono text-foreground">{effectiveInvoice.lookupCode}</span>
                                  )}
                                </div>
                              )}

                              {effectiveInvoice?.issuedAt && (
                                <div className="text-muted-foreground">
                                  Phát hành: <span className="font-mono text-foreground">{formatInvoiceTripDate(effectiveInvoice.issuedAt)}</span>
                                </div>
                              )}

                              {!effectiveInvoice?.issuedAt && statusView.detail && (
                                <div className={effectiveInvoice?.status === 'FAILED_PERMANENT' || effectiveInvoice?.status === 'FAILED_RETRYABLE' ? 'text-red-700' : 'text-muted-foreground'}>
                                  {effectiveInvoice?.lastErrorCode ? `[${effectiveInvoice.lastErrorCode}] ` : ''}
                                  {statusView.detail}
                                </div>
                              )}

                              {(viewHref || pdfHref) && (
                                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                  {viewHref && (
                                    <a
                                      href={viewHref}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      data-testid="booking-detail-einvoice-view"
                                      className="inline-flex h-7 items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-2.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
                                    >
                                      <ExternalLink className="h-3.5 w-3.5" />
                                      Xem HĐ MISA
                                    </a>
                                  )}
                                  {pdfHref && (
                                    <a
                                      href={pdfHref}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      data-testid="booking-detail-einvoice-pdf"
                                      className="inline-flex h-7 items-center gap-1 rounded-md border border-blue-300 bg-blue-50 px-2.5 text-xs font-medium text-blue-800 hover:bg-blue-100"
                                    >
                                      <Download className="h-3.5 w-3.5" />
                                      Tải PDF
                                    </a>
                                  )}
                                  {viewHref && (
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      onClick={handleCopyInvoiceLink}
                                      data-testid="booking-detail-einvoice-copy"
                                      className="h-7 gap-1 px-2.5 text-xs bg-white hover:bg-slate-50"
                                    >
                                      {copiedInvoiceLink ? (
                                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                                      ) : (
                                        <Copy className="h-3.5 w-3.5" />
                                      )}
                                      {copiedInvoiceLink ? 'Đã copy link' : 'Copy link'}
                                    </Button>
                                  )}
                                </div>
                              )}
                            </div>
                          )
                        )}
                      </div>
                    </div>
                  </Card>
                );
              })()}

              {/* Driver */}
              <Card className="p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Tài xế</div>
                  {canAdminReopenBooking(booking) && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setReopenOpen(true)}
                      className="h-7 gap-1.5 px-2.5 text-xs font-medium border-amber-400 bg-amber-50 text-amber-800 hover:bg-amber-100 hover:text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300 dark:hover:bg-amber-950/70"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Gỡ tài &amp; Tìm tài mới
                    </Button>
                  )}
                </div>
                {driverName ? (
                  <div className="flex items-center gap-3">
                    <div className="h-9 w-9 rounded-full bg-green-100 dark:bg-green-900/30 flex items-center justify-center">
                      <Car className="h-4 w-4 text-green-600" />
                    </div>
                    <div className="flex-1 text-sm">
                      <div className="font-semibold">{driverName}</div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-muted-foreground">{booking.driver?.user?.phone ?? booking.driver?.phone ?? 'N/A'}</span>
                        <DriverAlertBadges driver={booking.driver} />
                      </div>
                      {booking.driver && <DriverHtxCell driver={booking.driver} compact />}
                      <div className="text-xs text-muted-foreground mt-1 pt-1 border-t border-border/60">
                        <span className="font-medium text-foreground/80">Thời gian nhận:</span>{' '}
                        <span className="font-mono font-medium text-foreground">
                          {booking.acceptedAt ? formatVnDateTimeFull(booking.acceptedAt) : 'Chưa ghi nhận'}
                        </span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <p className="text-sm text-muted-foreground italic">Chưa có tài xế</p>
                    {booking.acceptedAt && (
                      <div className="text-xs text-muted-foreground">
                        <span className="font-medium text-foreground/80">Thời gian nhận:</span>{' '}
                        <span className="font-mono font-medium text-foreground">{formatVnDateTimeFull(booking.acceptedAt)}</span>
                      </div>
                    )}
                  </div>
                )}
              </Card>

              {/* Scheduled pickup time — only when the customer booked ahead.
                  Chuyến đời mới có khung [from, to]; `scheduledTime` chỉ mirror
                  mốc đầu (client cũ) nên phải đọc from/to mới thấy đủ 2 mốc.

                  🚨 Khối này PORT TAY từ `bc37223`/`8d75fa6` của main (2026-08-24). Nhánh
                  CRM đã tách `BookingDetail` ra file này, còn main sửa ở vị trí CŨ trong
                  `bookings-table.tsx` — git KHÔNG báo xung đột giữa hai chỗ đó, nên lấy
                  nguyên bên mình là làm mất thay đổi của main trong im lặng (đúng bẫy
                  §15.2 của spec CRM). */}
              {booking.isRoundTrip && (
                <Card className="p-3 space-y-1.5 border-teal-300 bg-teal-50/70 dark:border-teal-900/60 dark:bg-teal-950/30">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-semibold uppercase tracking-wider text-teal-800 dark:text-teal-300">
                      Hành trình Bao xe 2 chiều (Khứ hồi)
                    </div>
                    {booking.roundTripStage && (
                      <RoundTripStageBadge stage={booking.roundTripStage} />
                    )}
                  </div>
                  <div className="text-sm space-y-1">
                    {booking.returnScheduledTime && (
                      <div>
                        <span className="text-muted-foreground">Giờ đón chiều về:</span>{' '}
                        <span className="font-mono font-semibold text-foreground">
                          {formatVnDateTimeFull(booking.returnScheduledTime)}
                          {booking.returnScheduledToTime
                            ? ` – ${formatVnDateTime(booking.returnScheduledToTime)}`
                            : ''}
                        </span>
                      </div>
                    )}
                    {booking.outboundCompletedAt && (
                      <div className="text-xs text-muted-foreground">
                        Đến điểm đến (bắt đầu chờ):{' '}
                        <span className="font-mono text-foreground">{formatVnDateTimeFull(booking.outboundCompletedAt)}</span>
                      </div>
                    )}
                    {booking.returnPickedUpAt && (
                      <div className="text-xs text-muted-foreground">
                        Đón khách chiều về:{' '}
                        <span className="font-mono text-foreground">{formatVnDateTimeFull(booking.returnPickedUpAt)}</span>
                      </div>
                    )}
                  </div>
                </Card>
              )}

              {scheduleWindow && (
                <Card className="p-3 flex items-center gap-3 border-amber-300 bg-amber-50 dark:border-amber-900/60 dark:bg-amber-950/30">
                  <div className="h-9 w-9 rounded-full bg-amber-100 dark:bg-amber-900/50 flex items-center justify-center">
                    <Clock className="h-4 w-4 text-amber-700 dark:text-amber-300" />
                  </div>
                  <div className="flex-1 text-sm">
                    <div className="text-xs font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-300">Hẹn giờ</div>
                    <div className="font-semibold">{scheduleWindow}</div>
                  </div>
                </Card>
              )}

              {/* Addresses */}
              <Card className="p-3 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Hành trình</div>
                  {provincePairLabel(booking.pickupProvinceCode, booking.dropoffProvinceCode, provinceNames) ? (
                    <Badge variant="outline" className="text-xs font-medium">
                      <ProvincePairLine booking={booking} names={provinceNames} />
                    </Badge>
                  ) : (
                    <span className="text-[11px] text-muted-foreground">Chưa có mã tỉnh</span>
                  )}
                  {/* Tuyến cũ: chỉ có ở chuyến tạo TRƯỚC khi bỏ tuyến — dữ liệu lịch sử, không dùng để điều phối. */}
                  {booking.route?.name && (
                    <span className="text-[11px] text-muted-foreground">Tuyến cũ: {booking.route.name}</span>
                  )}
                </div>
                <div className="space-y-2">
                  <div className="flex gap-3">
                    <div className="flex flex-col items-center">
                      <div className="h-3 w-3 rounded-full bg-green-500 mt-1" />
                      <div className="w-0.5 flex-1 bg-border my-1" />
                    </div>
                    <div className="flex-1 text-sm">
                      <div className="font-medium">Điểm đón</div>
                      <div className="text-muted-foreground">{getAddress(booking.pickupAddress)}</div>
                      {getCoords(booking.pickupAddress) && (
                        <div className="text-xs text-muted-foreground/60 mt-0.5">📍 {getCoords(booking.pickupAddress)}</div>
                      )}
                    </div>
                  </div>
                  <div className="flex gap-3">
                    <div className="flex flex-col items-center">
                      <div className="h-3 w-3 rounded-full bg-red-500 mt-1" />
                    </div>
                    <div className="flex-1 text-sm">
                      <div className="font-medium">Điểm trả</div>
                      <div className="text-muted-foreground">{getAddress(booking.dropoffAddress)}</div>
                      {getCoords(booking.dropoffAddress) && (
                        <div className="text-xs text-muted-foreground/60 mt-0.5">📍 {getCoords(booking.dropoffAddress)}</div>
                      )}
                    </div>
                  </div>
                </div>
                {/* Số người / Loại xe used to live here as a footer row, but
                    they're now badges in the top status row alongside Đã hủy /
                    Đi chung so admin doesn't have to scroll past addresses to
                    read trip shape. */}
              </Card>

              {/* Pricing */}
              <PriceBreakdownCard booking={booking} />

              {/* Ghi chú của KHÁCH — tài xế ĐỌC ĐƯỢC ô này trên app. */}
              {booking.note && (
                <Card className="p-3 space-y-1">
                  <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Ghi chú của khách</div>
                  <p className="text-sm whitespace-pre-wrap">{booking.note}</p>
                </Card>
              )}

              {/* Ghi chú vận hành NỘI BỘ (admin đổi trạng thái kèm ghi chú).
                  Trước đây phần này bị nối vào "Ghi chú của khách" nên mọi tài xế
                  được chào chuyến đọc được. Nay tách cột riêng, chỉ hiện ở đây. */}
              {booking.adminNote && (
                <Card className="p-3 space-y-1 border-amber-300/60 bg-amber-50/50 dark:border-amber-900/50 dark:bg-amber-950/20">
                  <div className="text-xs font-semibold text-amber-700 dark:text-amber-400 uppercase tracking-wider">
                    Ghi chú nội bộ · không lộ cho tài/khách
                  </div>
                  <p className="text-sm whitespace-pre-wrap">{booking.adminNote}</p>
                </Card>
              )}

              {/* Gọi check khách — KHỐI RIÊNG, nội bộ admin. Note ở đây TÁCH khỏi
                  "Ghi chú" của khách phía trên (không lộ cho tài/khách). Chỉ hiện ở
                  chi tiết chuyến ĐÃ TẠO — form Tạo chuyến không có khối này. */}
              <Card className="p-3 space-y-2 border-blue-300/60 bg-blue-50/50 dark:border-blue-900/50 dark:bg-blue-950/20">
                {(() => {
                  const isBefore = rowIsBeforePhase(booking);
                  const phaseStatus = isBefore
                    ? (booking.callBeforeStatus || booking.customerCallStatus)
                    : (booking.callAfterStatus || null);
                  return (
                    <>
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="text-xs font-semibold uppercase tracking-wider text-blue-700 dark:text-blue-300">
                          Gọi check khách <span className="normal-case font-normal text-muted-foreground">(nội bộ)</span>
                        </div>
                        <CustomerCallBadge status={phaseStatus} />
                        {booking.customerCallCheckedBy && (
                          <span className="text-[11px] text-muted-foreground">
                            {booking.customerCallCheckedBy.fullName || booking.customerCallCheckedBy.phone || 'Admin'}
                            {booking.customerCallCheckedAt ? ` · ${formatVnDateTime(booking.customerCallCheckedAt)}` : ''}
                          </span>
                        )}
                      </div>
                      {/* Lý do chuẩn hoá — danh mục lấy từ backend (system_config CSKH_CALL_REASONS)
                          nên ops sửa được, không hardcode ở FE. Không bắt buộc chọn. */}
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="shrink-0 text-xs text-muted-foreground">Lý do:</span>
                        <Select value={callReason} onValueChange={setCallReason} disabled={!!callSaving}>
                          <SelectTrigger className="h-8 min-w-0 flex-1 sm:w-[240px] sm:flex-none text-sm">
                            <SelectValue placeholder="Chọn lý do (không bắt buộc)" />
                          </SelectTrigger>
                          <SelectContent>
                            {reasonOptions.map((r) => (
                              <SelectItem key={r} value={r}>{r}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {callReason && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 px-2 text-xs"
                            onClick={() => setCallReason('')}
                          >
                            Bỏ chọn
                          </Button>
                        )}
                      </div>
                      <Textarea
                        value={callNote}
                        onChange={(e) => setCallNote(e.target.value)}
                        placeholder="Ghi chú cuộc gọi cho admin khác (vd: khách xác nhận đúng địa chỉ)..."
                        rows={2}
                        disabled={!!callSaving}
                      />
                      <div className="flex flex-wrap gap-2">
                        {!phaseStatus ? (
                          <Button size="sm" disabled={!!callSaving} onClick={() => handleRecordCall('CLAIMED')}>
                            {callSaving === 'CLAIMED' && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                            Nhận gọi
                          </Button>
                        ) : (
                          <>
                            <Button size="sm" disabled={!!callSaving} onClick={() => handleRecordCall('CALLED')}>
                              {callSaving === 'CALLED' && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                              Đã gọi được
                            </Button>
                            <Button size="sm" variant="outline" className="border border-input" disabled={!!callSaving} onClick={() => handleRecordCall('UNREACHED')}>
                              {callSaving === 'UNREACHED' && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                              Không liên lạc được
                            </Button>
                            {(callNote.trim() || callReason) && (
                              <Button
                                size="sm"
                                variant="secondary"
                                disabled={!!callSaving}
                                onClick={() => handleRecordCall(phaseStatus)}
                              >
                                {callSaving === phaseStatus && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                                Lưu ghi chú
                              </Button>
                            )}
                          </>
                        )}
                      </div>
                    </>
                  );
                })()}
                {callHistory.length > 0 && (
                  <ul className="space-y-1.5 pt-1">
                    {callHistory.slice(0, 5).map((e) => (
                      <li key={e.id} className="rounded-md border bg-background p-2 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <span className="font-medium">
                            {CUSTOMER_CALL_LABEL[e.status] ?? e.status} · {e.byAdminName || '—'}
                          </span>
                          <span className="text-muted-foreground">{formatVnDateTime(e.createdAt)}</span>
                        </div>
                        {e.reason && (
                          <div className="mt-1">
                            <Badge variant="secondary" className="text-[10px] font-normal">{e.reason}</Badge>
                          </div>
                        )}
                        {e.note && <div className="text-muted-foreground whitespace-pre-wrap">{e.note}</div>}
                      </li>
                    ))}
                  </ul>
                )}
              </Card>

              {/* Lịch sử gỡ tài xế / tài xế báo huỷ (hệ thống đã tự động mở lại tìm tài mới) */}
              {Array.isArray(booking.driverCancelHistory) && booking.driverCancelHistory.length > 0 && (
                <Card className="p-3 space-y-2 border-amber-300 bg-amber-50/50 dark:border-amber-800 dark:bg-amber-950/20">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-amber-800 dark:text-amber-300 uppercase tracking-wider">
                      Lịch sử gỡ tài xế / tài xế huỷ chuyến ({booking.driverCancelHistory.length})
                    </div>
                  </div>
                  <ul className="space-y-2">
                    {booking.driverCancelHistory.map((ev) => (
                      <li
                        key={ev.id}
                        className="rounded-md border border-amber-200/80 dark:border-amber-900/60 bg-background/80 p-2.5 text-xs space-y-1"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="font-medium text-foreground">
                            {ev.driverName || 'Tài xế'}
                            {ev.driverPhone ? ` · ${ev.driverPhone}` : ''}
                            {ev.driverPlate ? ` · ${ev.driverPlate}` : ''}
                          </div>
                          <span className="font-mono text-[11px] text-muted-foreground">
                            {formatVnDateTime(ev.cancelledAt)}
                          </span>
                        </div>
                        {ev.reason && (
                          <div className="text-foreground">
                            <span className="text-muted-foreground">Lý do: </span>
                            {ev.reason}
                          </div>
                        )}
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                          {ev.byAdminName && (
                            <span>
                              Thao tác:{' '}
                              <span className="font-medium text-foreground">{ev.byAdminName}</span>
                            </span>
                          )}
                          {ev.reopenedToStatus && (
                            <span>
                              {ev.byAdminName ? '· ' : ''}Tự mở lại:{' '}
                              <span className="font-medium text-foreground">
                                {statusLabelMap[ev.reopenedToStatus] ?? ev.reopenedToStatus}
                              </span>
                            </span>
                          )}
                          {typeof ev.refundedAmount === 'number' && ev.refundedAmount > 0 && (
                            <span>
                              · Hoàn phí sàn:{' '}
                              <span className="font-medium text-foreground">
                                {new Intl.NumberFormat('vi-VN').format(ev.refundedAmount)} ₫
                              </span>
                            </span>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                </Card>
              )}

              {/* Cancellation card — covers reason, who, and when. Shown
                  whenever any cancel metadata is present (the card title
                  switches to "Thông tin huỷ" if there's no free-text reason
                  but we do have role/time info). */}
              {(booking.cancelReason || booking.cancelledByRole || booking.cancelledAt) && (
                <Card className="p-3 space-y-2 border-destructive/30 bg-destructive/5">
                  <div className="text-xs font-semibold text-destructive uppercase tracking-wider">
                    {booking.cancelReason ? 'Lý do hủy' : 'Thông tin huỷ'}
                  </div>
                  {booking.cancelReason && (
                    <p className="text-sm">{booking.cancelReason}</p>
                  )}
                  {booking.cancelledAt && (
                    <div className="text-xs text-muted-foreground">
                      <span className="font-medium">Thời gian huỷ:</span>{' '}
                      {formatVnDateTime(booking.cancelledAt)}
                    </div>
                  )}
                  {booking.cancelledByRole && (
                    <div className="text-xs text-muted-foreground">
                      <span className="font-medium">Người huỷ:</span>{' '}
                      {CANCELLED_BY_ROLE_LABEL[booking.cancelledByRole] ?? booking.cancelledByRole}
                      {booking.cancelledByUser && (
                        <>
                          {' — '}
                          {booking.cancelledByUser.fullName || 'Không tên'}
                          {booking.cancelledByUser.phone ? ` (${booking.cancelledByUser.phone})` : ''}
                        </>
                      )}
                    </div>
                  )}
                </Card>
              )}

              {/* Timestamps */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-muted-foreground border-t pt-3">
                <div>
                  <span className="font-medium">Thời gian khách đặt:</span>{' '}
                  <span className="font-mono text-foreground">{formatVnDateTimeFull(booking.createdAt)}</span>
                </div>
                <div>
                  <span className="font-medium">Thời gian tài xế nhận:</span>{' '}
                  <span className="font-mono text-foreground">
                    {booking.acceptedAt ? formatVnDateTimeFull(booking.acceptedAt) : 'Chưa nhận'}
                  </span>
                </div>
                {booking.updatedAt && (
                  <div>
                    <span className="font-medium">Cập nhật:</span>{' '}
                    <span className="font-mono">{formatVnDateTimeFull(booking.updatedAt)}</span>
                  </div>
                )}
              </div>

              {/* Share Link */}
              {booking.shareLink && (
                <div className="text-xs border-t pt-3">
                  <span className="font-medium text-muted-foreground">Link chia sẻ:</span>{' '}
                  <a href={booking.shareLink} target="_blank" rel="noopener noreferrer" className="text-primary underline break-all">
                    {booking.shareLink}
                  </a>
                </div>
              )}
            </>
          )}
        </div>
        {booking && (
          <DialogFooter className="flex-row flex-wrap justify-between sm:justify-between items-center gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <Button
                type="button"
                variant="outline"
                onClick={handleSendZaloPass}
                disabled={sendingZalo}
                className="bg-blue-50 hover:bg-blue-100 text-blue-900 border-blue-300 dark:bg-blue-950/40 dark:border-blue-800 dark:text-blue-200"
              >
                {sendingZalo ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin text-blue-600" />
                ) : sentZalo ? (
                  <Check className="mr-2 h-4 w-4 text-green-600" />
                ) : (
                  <Send className="mr-2 h-4 w-4 text-blue-600" />
                )}
                {sendingZalo ? 'Đang gửi Zalo...' : sentZalo ? 'Đã gửi nhóm Zalo' : 'Pass nhóm Zalo'}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={handleCopyPass}
                className="bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-200"
              >
                {copiedPass ? <Check className="mr-2 h-4 w-4 text-green-600" /> : <Copy className="mr-2 h-4 w-4" />}
                {copiedPass ? 'Đã copy' : 'Copy pass chuyến'}
              </Button>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {onDuplicate && (
                <Button variant="outline" onClick={() => onDuplicate(booking)}>
                  <CopyPlus className="mr-2 h-4 w-4" />
                  Nhân bản chuyến
                </Button>
              )}
              <Button type="button" variant="outline" onClick={onClose}>
                Đóng
              </Button>
            </div>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
    <ReopenBookingDialog
      booking={booking}
      open={reopenOpen}
      onOpenChange={setReopenOpen}
      onSuccess={async () => {
        if (booking?.id) {
          try {
            setBooking(await getBookingDetails(booking.id));
          } catch {
            // soft-fail: outer reload still updates list
          }
        }
        onReopened?.();
      }}
    />
    </>
  );
}
