'use client';

import * as React from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Loader2, RotateCcw } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { adminReopenBooking, type AdminReopenBookingResult } from '@/lib/api';
import type { Booking } from '@/lib/types';
import { statusLabelMap } from './booking-shared';

const PRESET_REASONS = [
  'Tài xế báo bận / không đi được',
  'Xe tài xế gặp sự cố',
  'Không liên lạc được với tài xế',
  'Tài xế đi muộn / khách yêu cầu đổi xe',
];

export function ReopenBookingDialog({
  booking,
  open,
  onOpenChange,
  onSuccess,
}: {
  booking: Booking | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: (result: AdminReopenBookingResult) => void;
}) {
  const { toast } = useToast();
  const [reason, setReason] = React.useState('');
  const [refundCommission, setRefundCommission] = React.useState(true);
  const [submitting, setSubmitting] = React.useState(false);

  React.useEffect(() => {
    if (!open) {
      setReason('');
      setRefundCommission(true);
    }
  }, [open]);

  const driverAny = booking?.driver as any;
  const driverName =
    booking?.driver?.user?.fullName ||
    booking?.driver?.fullName ||
    booking?.driver?.name ||
    'Tài xế hiện tại';
  const driverPhone = booking?.driver?.user?.phone || booking?.driver?.phone || null;
  const driverPlate: string | null =
    driverAny?.vehicle?.plateNumber ||
    driverAny?.vehicleRegistration?.plateNumber ||
    null;

  const trimmedReason = reason.trim();
  const canSubmit = !!booking && trimmedReason.length >= 2 && !submitting;

  const handleSubmit = async () => {
    if (!booking || trimmedReason.length < 2) return;
    setSubmitting(true);
    try {
      const result = await adminReopenBooking(booking.id, {
        reason: trimmedReason,
        refundCommission,
      });
      const nextLabel =
        statusLabelMap[result.reopenedToStatus ?? result.status] ??
        result.reopenedToStatus ??
        result.status;
      const refundText =
        typeof result.refundedAmount === 'number' && result.refundedAmount > 0
          ? ` · Đã hoàn ${new Intl.NumberFormat('vi-VN').format(result.refundedAmount)} ₫ phí sàn`
          : '';
      toast({
        title: 'Đã gỡ tài xế & mở lại chuyến',
        description: `Chuyến chuyển sang "${nextLabel}" và đang tự động tìm tài xế mới${refundText}.`,
      });
      onOpenChange(false);
      onSuccess?.(result);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Gỡ tài xế thất bại',
        description: err?.message || 'Không thể mở lại chuyến lúc này.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!submitting) onOpenChange(nextOpen);
      }}
    >
      <DialogContent
        className="sm:max-w-lg"
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          document.body.style.pointerEvents = '';
        }}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-amber-700 dark:text-amber-400">
            <RotateCcw className="h-5 w-5" />
            Gỡ tài xế & Tìm tài mới
            {booking?.id ? (
              <span className="font-mono text-sm font-normal text-muted-foreground">
                #{booking.id.slice(0, 8)}
              </span>
            ) : null}
          </DialogTitle>
          <DialogDescription>
            Dùng khi tài xế báo huỷ/sự cố qua tổng đài. Chuyến của khách KHÔNG bị huỷ mà sẽ tự động phát lại để tìm tài xế khác.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {booking && (
            <div className="rounded-md border bg-muted/40 p-3 text-sm space-y-1">
              <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Tài xế sẽ bị gỡ khỏi chuyến
              </div>
              <div className="font-medium text-foreground">
                {driverName}
                {driverPhone ? ` · ${driverPhone}` : ''}
                {driverPlate ? ` · ${driverPlate}` : ''}
              </div>
            </div>
          )}

          <div className="rounded-md border border-amber-300/70 bg-amber-50/60 dark:border-amber-800 dark:bg-amber-950/20 p-3 text-xs text-amber-950 dark:text-amber-200 space-y-1">
            <div className="font-semibold">Hệ thống sẽ tự động thực hiện:</div>
            <ul className="list-disc pl-4 space-y-0.5">
              <li>Gỡ tài xế này và loại trừ vĩnh viễn khỏi chính chuyến này (không thấy / không nhận lại được).</li>
              <li>Hoàn ghế &amp; phát lại chuyến ngay cho các tài xế khác (chuyến hẹn giờ &gt; 10 phút về &ldquo;Chờ đến giờ&rdquo;, còn lại về &ldquo;Đang tìm&rdquo;).</li>
              <li>Gửi thông báo giữ nguyên chuyến cho khách hàng và câu thông báo trung tính cho tài cũ (không lộ lý do nội bộ).</li>
            </ul>
          </div>

          <div className="space-y-2">
            <Label htmlFor="reopen-reason">
              Lý do gỡ tài xế <span className="text-destructive">*</span>
            </Label>
            <div className="flex flex-wrap gap-1.5">
              {PRESET_REASONS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  disabled={submitting}
                  onClick={() => setReason(preset)}
                  className="rounded-full border border-input bg-background px-2.5 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-accent-foreground transition-colors"
                >
                  {preset}
                </button>
              ))}
            </div>
            <Textarea
              id="reopen-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Nhập lý do cụ thể (VD: Tài xế gọi báo xe hỏng không kịp đón khách)..."
              rows={3}
              maxLength={500}
              disabled={submitting}
            />
            <p className="text-[11px] text-muted-foreground">
              Lý do chỉ lưu trong lịch sử nội bộ &amp; ghi chú vận hành, không gửi sang app tài xế hay khách hàng.
            </p>
          </div>

          <div className="flex items-start justify-between gap-3 rounded-md border p-3">
            <div className="space-y-0.5">
              <Label htmlFor="reopen-refund-commission" className="cursor-pointer text-sm font-medium">
                Hoàn phí hoa hồng cho tài xế cũ
              </Label>
              <p className="text-xs text-muted-foreground">
                Mặc định bật: hoàn đúng số tiền đã trừ về đúng ví gốc (Chính / Cọc) của tài xế.
              </p>
            </div>
            <Switch
              id="reopen-refund-commission"
              checked={refundCommission}
              onCheckedChange={setRefundCommission}
              disabled={submitting}
            />
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={submitting}
          >
            Đóng
          </Button>
          <Button
            type="button"
            onClick={handleSubmit}
            disabled={!canSubmit}
            className="bg-amber-600 text-white hover:bg-amber-700"
          >
            {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Xác nhận gỡ tài &amp; phát lại
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
