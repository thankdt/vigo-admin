'use client';

import React from 'react';
import Link from 'next/link';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import { listAgentBookings, cancelAgentBooking, downloadBookingContractPdf, AgentBooking } from '@/lib/api';
import { agentCommissionDisplay } from '@/lib/agent-commission-display';
import { TipBadge } from '@/app/(app)/bookings/components/booking-shared';
import {
  describeEInvoiceStatus,
  resolveMisaPdfDownloadUrl,
  resolveMisaViewUrl,
} from '@/app/(app)/invoices/invoice-utils';
import { RefreshCw, Loader2, MapPin, XCircle, FileText, Receipt, ExternalLink, Download } from 'lucide-react';

// Đủ 14 trạng thái BookingStatus backend có thể trả (raw), nhìn từ góc ĐẠI LÝ — nhãn rõ ràng, không
// để lộ enum thô. `className` tô màu theo pha: chờ (xám), tài xế đang lo (xanh dương), xong (xanh lá),
// huỷ/hỏng (đỏ). Unknown → hiện raw + outline.
const STATUS_META: Record<
  string,
  { label: string; variant: 'default' | 'secondary' | 'destructive' | 'outline'; className?: string }
> = {
  CREATED: { label: 'Đang tạo', variant: 'secondary' },
  SEARCHING: { label: 'Đang tìm tài xế', variant: 'secondary' },
  PENDING_MATCHING: { label: 'Đang ghép chuyến', variant: 'secondary' },
  PENDING_CONFIRMATION: { label: 'Chờ tài xế xác nhận', variant: 'secondary' },
  AWAITING_CLAIM: { label: 'Chờ tiếp nhận', variant: 'secondary' },
  PROCESSING: { label: 'Đang xử lý', variant: 'secondary' },
  SCHEDULED: { label: 'Đã hẹn giờ', variant: 'secondary' },
  DELAYED_WAITING: { label: 'Tạm chờ tài xế', variant: 'secondary' },
  ACCEPTED: { label: 'Tài xế đã nhận', variant: 'default', className: 'bg-blue-100 text-blue-800 hover:bg-blue-100 dark:bg-blue-900/40 dark:text-blue-300' },
  ARRIVED: { label: 'Tài xế đã đến', variant: 'default', className: 'bg-blue-100 text-blue-800 hover:bg-blue-100 dark:bg-blue-900/40 dark:text-blue-300' },
  PICKED_UP: { label: 'Đã đón khách', variant: 'default', className: 'bg-blue-100 text-blue-800 hover:bg-blue-100 dark:bg-blue-900/40 dark:text-blue-300' },
  COMPLETED: { label: 'Hoàn thành', variant: 'default', className: 'bg-green-100 text-green-800 hover:bg-green-100 dark:bg-green-900/40 dark:text-green-300' },
  CANCELLED: { label: 'Đã huỷ', variant: 'destructive' },
  DELIVERY_FAILED: { label: 'Giao thất bại', variant: 'destructive' },
};
const statusMeta = (
  s: string,
): { label: string; variant: 'default' | 'secondary' | 'destructive' | 'outline'; className?: string } =>
  STATUS_META[s] ?? { label: s, variant: 'outline' };

// Cho phép bấm "Huỷ" khi đơn chưa đón khách / chưa kết thúc. Backend là nguồn quyết định cuối (phí huỷ,
// chính sách) — set này chỉ ẩn nút ở các trạng thái chắc chắn không huỷ được (đã đón/xong/huỷ/hỏng).
const CANCELLABLE = new Set([
  'CREATED', 'SEARCHING', 'PENDING_MATCHING', 'PENDING_CONFIRMATION',
  'AWAITING_CLAIM', 'PROCESSING', 'SCHEDULED', 'DELAYED_WAITING', 'ACCEPTED', 'ARRIVED',
]);

// Khi chuyến đã có tài xế nhận hoặc đã hoàn thành thì đã có hợp đồng vận chuyển PDF.
const HAS_CONTRACT = new Set([
  'ACCEPTED', 'ARRIVED', 'PICKED_UP', 'COMPLETED',
]);

const fmtVnd = (n: number | null | undefined) => (n == null ? '—' : `${n.toLocaleString('vi-VN')}₫`);
const addr = (a: { address?: string } | null | undefined) => a?.address ?? '—';

export default function AgentOrdersPage() {
  const { toast } = useToast();
  const [bookings, setBookings] = React.useState<AgentBooking[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [downloadingContractId, setDownloadingContractId] = React.useState<string | null>(null);
  // Two-step inline confirm — window.confirm() is a no-op inside the in-app webview.
  const [confirmId, setConfirmId] = React.useState<string | null>(null);

  const load = React.useCallback(() => {
    setLoading(true);
    listAgentBookings(1, 50)
      .then((r) => setBookings(r.data ?? []))
      .catch((e) => toast({ variant: 'destructive', title: 'Lỗi tải đơn', description: e?.message }))
      .finally(() => setLoading(false));
  }, [toast]);

  React.useEffect(() => { load(); }, [load]);

  const doCancel = async (id: string) => {
    setBusyId(id);
    try {
      await cancelAgentBooking(id);
      toast({ title: 'Đã huỷ đơn' });
      setConfirmId(null);
      load();
    } catch (e: any) {
      toast({ variant: 'destructive', title: 'Không huỷ được', description: e?.message });
    } finally {
      setBusyId(null);
    }
  };

  const doDownloadContract = async (id: string) => {
    setDownloadingContractId(id);
    try {
      await downloadBookingContractPdf(id);
      toast({ title: 'Đã tải hợp đồng vận chuyển (PDF)' });
    } catch (e: any) {
      toast({ variant: 'destructive', title: 'Không tải được hợp đồng', description: e?.message });
    } finally {
      setDownloadingContractId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Đơn của tôi</h1>
        <Button variant="outline" size="sm" onClick={load} disabled={loading}>
          <RefreshCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Tải lại
        </Button>
      </div>

      {loading && bookings.length === 0 ? (
        <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : bookings.length === 0 ? (
        <Card className="p-8 text-center text-muted-foreground">
          Chưa có đơn đặt hộ nào. Về{' '}
          <Link href="/agent-portal/dashboard" className="text-primary underline">Tổng quan</Link>{' '}
          để đặt hộ chuyến đầu tiên.
        </Card>
      ) : (
        <div className="space-y-3">
          {bookings.map((b) => {
            const meta = statusMeta(b.status);
            const c = agentCommissionDisplay(b);
            return (
              <Card key={b.id} className="p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <Badge variant={meta.variant} className={meta.className}>{meta.label}</Badge>
                      <span className="text-xs text-muted-foreground">
                        {new Date(b.createdAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}
                      </span>
                    </div>
                    <div className="text-sm flex items-start gap-1.5">
                      <MapPin className="h-4 w-4 mt-0.5 shrink-0 text-muted-foreground" />
                      <span className="break-words">{addr(b.pickupAddress)} → {addr(b.dropoffAddress)}</span>
                    </div>
                    {(b.passengerNames?.[0]?.trim() || b.customerName || b.customerPhone) && (
                      <div className="text-xs text-muted-foreground">
                        Khách đi: <span className="font-medium text-foreground">{b.passengerNames?.[0]?.trim() || b.customerName || '—'}</span>
                        {b.customerPhone ? ` · ${b.customerPhone}` : ''}
                      </div>
                    )}
                    {(b.vatInfo?.companyName || b.vatInfo?.taxCode) && (
                      <div className="text-xs text-muted-foreground flex items-center gap-1 flex-wrap">
                        <Receipt className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                        <span>Hoá đơn VAT:</span>
                        <span className="font-medium text-foreground">{b.vatInfo.companyName || '—'}</span>
                        {b.vatInfo.taxCode && <span>· MST: {b.vatInfo.taxCode}</span>}
                      </div>
                    )}
                    {b.status === 'COMPLETED' && (
                      (() => {
                        const inv = b.invoice ?? null;
                        const viewHref = resolveMisaViewUrl(inv);
                        const statusView = describeEInvoiceStatus(inv as any);
                        return (
                          <div
                            className="text-xs text-muted-foreground flex items-center gap-1.5 flex-wrap"
                            data-testid={`agent-order-einvoice-${b.id}`}
                          >
                            <Receipt className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                            <span>HĐĐT MISA:</span>
                            <Badge
                              variant="outline"
                              className={
                                inv?.status === 'ISSUED'
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700 text-[10px] px-1.5 py-0'
                                  : 'border-slate-200 bg-slate-50 text-slate-600 text-[10px] px-1.5 py-0'
                              }
                            >
                              {inv?.invNo ? `#${inv.invNo}` : statusView.label}
                            </Badge>
                            {inv?.invSeries && (
                              <span className="font-mono text-[11px]">{inv.invSeries}</span>
                            )}
                            {inv?.lookupCode && (
                              <span className="text-[11px]">
                                Mã tra cứu:{' '}
                                {viewHref ? (
                                  <a
                                    href={viewHref}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="font-mono text-primary hover:underline"
                                  >
                                    {inv.lookupCode}
                                  </a>
                                ) : (
                                  <span className="font-mono text-foreground">{inv.lookupCode}</span>
                                )}
                              </span>
                            )}
                          </div>
                        );
                      })()
                    )}
                  </div>
                  <div className="text-right shrink-0 space-y-1">
                    <div className="text-sm font-semibold">{fmtVnd(b.finalPrice)}</div>
                    <TipBadge tipAmount={b.tipAmount} />
                    {/* Hoa hồng LUÔN hiện: hoàn thành → số THẬT (xanh); đang chạy khách thật → "dự kiến ~";
                        không phát sinh (tự đặt/huỷ/dưới mức) → "0₫" kèm lý do — không để trống. */}
                    {c.tone === 'earned' ? (
                      <div className="text-xs font-semibold text-green-600 dark:text-green-400">
                        Hoa hồng: {fmtVnd(c.amount)}
                      </div>
                    ) : c.tone === 'estimate' ? (
                      <div className="text-xs font-medium text-muted-foreground">
                        Hoa hồng dự kiến ~{fmtVnd(c.amount)}
                      </div>
                    ) : (
                      <div className="text-xs font-medium text-muted-foreground">
                        {c.label}: 0₫
                        {c.reason && <span className="block text-[10px] text-muted-foreground/80">{c.reason}</span>}
                      </div>
                    )}
                    <div className="flex flex-wrap items-center justify-end gap-1 pt-0.5">
                      {b.status === 'COMPLETED' && resolveMisaViewUrl(b.invoice) && (
                        <Button
                          asChild
                          variant="outline"
                          size="sm"
                          className="h-7 px-2 text-xs border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                        >
                          <a
                            href={resolveMisaViewUrl(b.invoice)!}
                            target="_blank"
                            rel="noopener noreferrer"
                            data-testid={`agent-order-einvoice-view-${b.id}`}
                          >
                            <ExternalLink className="mr-1 h-3.5 w-3.5" />
                            Xem HĐ VAT
                          </a>
                        </Button>
                      )}
                      {b.status === 'COMPLETED' && resolveMisaPdfDownloadUrl(b.invoice) && (
                        <Button
                          asChild
                          variant="outline"
                          size="sm"
                          className="h-7 px-2 text-xs border-blue-300 bg-blue-50 text-blue-800 hover:bg-blue-100"
                        >
                          <a
                            href={resolveMisaPdfDownloadUrl(b.invoice)!}
                            target="_blank"
                            rel="noopener noreferrer"
                            data-testid={`agent-order-einvoice-pdf-${b.id}`}
                          >
                            <Download className="mr-1 h-3.5 w-3.5" />
                            PDF HĐ
                          </a>
                        </Button>
                      )}
                      {HAS_CONTRACT.has(b.status) && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 px-2 text-xs"
                          onClick={() => doDownloadContract(b.id)}
                          disabled={downloadingContractId === b.id}
                        >
                          {downloadingContractId === b.id ? (
                            <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <FileText className="mr-1 h-3.5 w-3.5 text-primary" />
                          )}
                          Hợp đồng
                        </Button>
                      )}
                      {CANCELLABLE.has(b.status) && (
                        confirmId === b.id ? (
                          <div className="flex justify-end gap-1">
                            <Button
                              variant="destructive"
                              size="sm"
                              className="h-7 px-2"
                              onClick={() => doCancel(b.id)}
                              disabled={busyId === b.id}
                            >
                              {busyId === b.id && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}
                              Xác nhận huỷ
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 px-2"
                              onClick={() => setConfirmId(null)}
                              disabled={busyId === b.id}
                            >
                              Không
                            </Button>
                          </div>
                        ) : (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-destructive h-7 px-2"
                            onClick={() => setConfirmId(b.id)}
                          >
                            <XCircle className="mr-1 h-3.5 w-3.5" /> Huỷ
                          </Button>
                        )
                      )}
                    </div>
                  </div>
                </div>
              </Card>
            );
          })}
          {bookings.some((b) => b.agentCommissionAmount == null && (b.agentCommissionEstimate ?? 0) > 0) && (
            <p className="pt-1 text-center text-[11px] text-muted-foreground">
              * Hoa hồng dự kiến là mức tối đa — số thật chốt khi đơn hoàn thành (có thể giảm theo giới hạn tháng).
            </p>
          )}
        </div>
      )}
    </div>
  );
}
