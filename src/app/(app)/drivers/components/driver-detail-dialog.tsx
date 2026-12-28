'use client';

import * as React from 'react';
import { format } from 'date-fns';
import { AlertTriangle, CheckCircle2, Send, Undo2, XCircle, Ban, LockOpen, Clock, PlayCircle, PhoneCall, PhoneOff, PhoneForwarded, Bell, StickyNote, Loader2, EyeOff, Eye, Handshake } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ImageThumbList } from '@/components/ui/image-thumb-list';
import { useToast } from '@/hooks/use-toast';
import { getImageUrl } from '@/lib/utils';
import type { Driver } from '@/lib/types';
import { driverLacksProvince } from './driver-provinces';
import { NoProvinceWarning } from './driver-province-warning';
import { DRIVER_CALL_TYPE_LABEL, DRIVER_CALL_TYPE_ORDER } from '@/lib/cskh-call-labels';
import {
  adminGetDriverContractUrl,
  getDriverApprovalHistory,
  getDriverCallHistory,
  recordDriverCall,
  type DriverApprovalAction,
  type DriverApprovalEvent,
  type DriverCallEvent,
  type DriverCallEventType,
} from '@/lib/api';

// Same parser as drivers-table — handles legacy strings, PG arrays, JSON, csv.
function safeImageArray(images: any): string[] {
  if (!images) return [];
  if (Array.isArray(images)) return images.filter(Boolean);
  if (typeof images === 'string') {
    const trimmed = images.trim();
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      return trimmed.slice(1, -1).split(',').map((s) => s.replace(/^"|"$/g, '').trim()).filter(Boolean);
    }
    if (trimmed.startsWith('[')) {
      try { return JSON.parse(trimmed); } catch { /* fall through */ }
    }
    if (trimmed.includes(',')) {
      return trimmed.split(',').map((s) => s.trim()).filter(Boolean);
    }
    return trimmed ? [trimmed] : [];
  }
  return [];
}

const SERVICE_LABEL: Record<string, string> = {
  RIDE: 'Chở khách (Taxi)',
  CARPOOL: 'Đi chung',
  DELIVERY: 'Giao hàng',
};

function approvalBadge(status: Driver['isApproved']) {
  if (status === 'true') return <Badge className="bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-400">Đã duyệt</Badge>;
  if (status === 'false') return <Badge variant="destructive">Từ chối</Badge>;
  return <Badge variant="secondary">Chờ duyệt</Badge>;
}

const APPROVAL_ACTION_META: Record<
  DriverApprovalAction,
  { label: string; icon: React.ComponentType<{ className?: string }>; tone: string }
> = {
  APPROVED: { label: 'Duyệt', icon: CheckCircle2, tone: 'text-emerald-600' },
  REJECTED: { label: 'Từ chối', icon: XCircle, tone: 'text-red-600' },
  SUBMITTED: { label: 'Nộp hồ sơ', icon: Send, tone: 'text-blue-600' },
  MOVED_BACK_TO_PENDING: {
    label: 'Đưa về chờ duyệt',
    icon: Undo2,
    tone: 'text-amber-600',
  },
  BANNED: { label: 'Khoá tài khoản (vĩnh viễn)', icon: Ban, tone: 'text-red-600' },
  UNBANNED: { label: 'Mở khoá', icon: LockOpen, tone: 'text-emerald-600' },
  SUSPENDED: { label: 'Tạm khoá nhận chuyến', icon: Clock, tone: 'text-amber-600' },
  UNSUSPENDED: { label: 'Gỡ khoá nhận chuyến', icon: PlayCircle, tone: 'text-emerald-600' },
  HIDDEN_TRIP_LOCKED: { label: 'Khoá ẩn nhận chuyến', icon: EyeOff, tone: 'text-rose-600' },
  HIDDEN_TRIP_UNLOCKED: { label: 'Mở khoá ẩn nhận chuyến', icon: Eye, tone: 'text-emerald-600' },
};

// Format một mốc ISO theo GIỜ VN (+7), độc lập TZ trình duyệt (CLAUDE.md).
export function formatVnDateTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '';
  const d = new Date(t + 7 * 3600_000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getUTCHours())}:${p(d.getUTCMinutes())} ${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
}

// Đang tạm khoá nhận chuyến nếu suspendedUntil còn ở tương lai (hết hạn = tự mở).
export function isSuspendedNow(driver: { suspendedUntil?: string | null } | null | undefined): boolean {
  return !!driver?.suspendedUntil && new Date(driver.suspendedUntil).getTime() > Date.now();
}

// showAdminNote: render the admin-internal note. ONLY the admin Quản lý tài xế
// dialog passes true. The HTX (transport-companies) dialog leaves it false so
// cooperative owners see the approval/rejection history but NOT internal notes.
export function ApprovalTimeline({ driverId, showAdminNote = false }: { driverId: string; showAdminNote?: boolean }) {
  // Driver approval history. Lazily fetched when the dialog mounts so we don't
  // pay the round-trip on every driver row hover. Soft-fail to empty list —
  // the dialog is still useful even if history doesn't load.
  const [events, setEvents] = React.useState<DriverApprovalEvent[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    getDriverApprovalHistory(driverId)
      .then((data) => {
        if (!cancelled) setEvents(data ?? []);
      })
      .catch((e: any) => {
        if (!cancelled) setError(e?.message ?? 'Không tải được lịch sử.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [driverId]);

  if (loading) {
    return (
      <p className="text-sm text-muted-foreground italic">Đang tải lịch sử…</p>
    );
  }
  if (error) {
    return <p className="text-sm text-red-600">{error}</p>;
  }
  if (events.length === 0) {
    return (
      <p className="text-sm text-muted-foreground italic">
        Chưa có sự kiện duyệt / từ chối nào được ghi nhận.
      </p>
    );
  }

  return (
    <ol className="relative space-y-3 border-l-2 border-muted pl-4">
      {events.map((e) => {
        const meta = APPROVAL_ACTION_META[e.action] ?? {
          label: e.action,
          icon: AlertTriangle,
          tone: 'text-muted-foreground',
        };
        const Icon = meta.icon;
        const who =
          e.byAdmin?.fullName || e.byAdmin?.phone || (e.byAdminUserId ? 'admin' : 'tài xế');
        return (
          <li key={e.id} className="space-y-1 -ml-[22px] pl-[22px] relative">
            <span className={`absolute -left-[10px] top-0 inline-flex h-5 w-5 items-center justify-center rounded-full bg-background ring-2 ring-background ${meta.tone}`}>
              <Icon className="h-3.5 w-3.5" />
            </span>
            <div className="flex flex-wrap items-baseline gap-2">
              <span className={`text-sm font-semibold ${meta.tone}`}>{meta.label}</span>
              <span className="text-xs text-muted-foreground">
                {format(new Date(e.createdAt), 'dd/MM/yyyy HH:mm')} · bởi {who}
              </span>
            </div>
            {e.reason && (
              <p className="text-sm text-foreground/90 italic">&ldquo;{e.reason}&rdquo;</p>
            )}
            {showAdminNote && e.note && (
              <p className="rounded bg-muted/60 px-2 py-1 text-xs text-muted-foreground">
                <span className="font-medium">Ghi chú admin:</span> {e.note}
              </p>
            )}
          </li>
        );
      })}
    </ol>
  );
}

// Icon + tông màu ở lại đây (thuần trình bày); NHÃN chữ lấy từ nguồn chung
// src/lib/cskh-call-labels.ts để không lệch với bộ lọc danh sách và trang giám sát CSKH.
const CALL_TYPE_VISUAL: Record<
  DriverCallEventType,
  { icon: React.ComponentType<{ className?: string }>; tone: string }
> = {
  CALLED: { icon: PhoneCall, tone: 'text-emerald-600' },
  UNREACHED: { icon: PhoneOff, tone: 'text-red-600' },
  CALLBACK: { icon: PhoneForwarded, tone: 'text-amber-600' },
  HANDLED: { icon: CheckCircle2, tone: 'text-emerald-600' },
  REMINDER: { icon: Bell, tone: 'text-blue-600' },
  NOTE: { icon: StickyNote, tone: 'text-muted-foreground' },
};

export const CALL_TYPE_META: Record<
  DriverCallEventType,
  { label: string; icon: React.ComponentType<{ className?: string }>; tone: string }
> = Object.fromEntries(
  DRIVER_CALL_TYPE_ORDER.map((t) => [t, { label: DRIVER_CALL_TYPE_LABEL[t], ...CALL_TYPE_VISUAL[t] }]),
) as Record<DriverCallEventType, { label: string; icon: React.ComponentType<{ className?: string }>; tone: string }>;

const CALL_TYPE_ORDER = DRIVER_CALL_TYPE_ORDER;

/**
 * Lịch sử làm việc CSKH với tài xế: ô ghi mốc mới (loại việc + ghi chú) + timeline mới→cũ.
 * Loại liên hệ (Gọi được / Không nghe máy / Hẹn gọi lại) khi ghi sẽ tự tick "đã gọi" ở backend
 * (cột "đã gọi" trong bảng cập nhật ở lần tải danh sách kế tiếp).
 */
export function DriverCallTimeline({ driverId }: { driverId: string }) {
  const { toast } = useToast();
  const [events, setEvents] = React.useState<DriverCallEvent[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [reloadKey, setReloadKey] = React.useState(0);
  const [type, setType] = React.useState<DriverCallEventType>('CALLED');
  const [note, setNote] = React.useState('');
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    getDriverCallHistory(driverId)
      .then((d) => { if (!cancelled) setEvents(d ?? []); })
      .catch((e: any) => { if (!cancelled) setError(e?.message ?? 'Không tải được lịch sử.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [driverId, reloadKey]);

  const submit = async () => {
    setSaving(true);
    try {
      await recordDriverCall(driverId, { type, note: note.trim() || undefined });
      setNote('');
      setReloadKey((k) => k + 1);
      toast({ title: 'Đã ghi nhận' });
    } catch (e: any) {
      toast({ variant: 'destructive', title: 'Không ghi được', description: e?.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* Ghi mốc mới */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
        <Select value={type} onValueChange={(v) => setType(v as DriverCallEventType)}>
          <SelectTrigger className="sm:w-44 shrink-0"><SelectValue /></SelectTrigger>
          <SelectContent>
            {CALL_TYPE_ORDER.map((t) => (
              <SelectItem key={t} value={t}>{CALL_TYPE_META[t].label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Textarea
          placeholder="Ghi chú (không bắt buộc)"
          rows={1}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="flex-1 min-h-[38px]"
        />
        <Button onClick={submit} disabled={saving} className="shrink-0">
          {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Ghi nhận
        </Button>
      </div>

      {/* Timeline mới→cũ */}
      {loading ? (
        <p className="text-sm text-muted-foreground italic">Đang tải lịch sử…</p>
      ) : error ? (
        <p className="text-sm text-red-600">{error}</p>
      ) : events.length === 0 ? (
        <p className="text-sm text-muted-foreground italic">Chưa có mốc làm việc nào.</p>
      ) : (
        <ol className="relative space-y-3 border-l-2 border-muted pl-4">
          {events.map((e) => {
            const meta = CALL_TYPE_META[e.type] ?? { label: e.type, icon: AlertTriangle, tone: 'text-muted-foreground' };
            const Icon = meta.icon;
            const who = e.byAdmin?.fullName || e.byAdmin?.phone || 'CSKH';
            return (
              <li key={e.id} className="space-y-1 -ml-[22px] pl-[22px] relative">
                <span className={`absolute -left-[10px] top-0 inline-flex h-5 w-5 items-center justify-center rounded-full bg-background ring-2 ring-background ${meta.tone}`}>
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <div className="flex flex-wrap items-baseline gap-2">
                  <span className={`text-sm font-semibold ${meta.tone}`}>{meta.label}</span>
                  <span className="text-xs text-muted-foreground">{formatVnDateTime(e.createdAt)} · bởi {who}</span>
                </div>
                {e.note && (
                  <p className="rounded bg-muted/60 px-2 py-1 text-sm text-foreground/90">{e.note}</p>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

/**
 * CHI TIẾT TÀI XẾ — bản B (read-only) dùng ở trang "Đơn vị vận tải" (transport-companies).
 *
 * ⚠️ CÓ BẢN SONG SONG: dialog chi tiết tài xế còn được render INLINE trong
 * drivers-table.tsx (trang Quản lý tài xế) — bản A, đầy quyền (sửa xe/tuyến/dịch vụ,
 * duyệt/khoá/tạm khoá, nạp ví, ghi CSKH). Hai bản TRÙNG các section chỉ-đọc
 * (Đăng ký xe, ảnh CCCD/bằng lái, dịch vụ, timeline). Sửa field hiển thị ở một bên
 * thì NHỚ sửa cả bên kia — đã quên 2 lần (5ffe97d: timeline CSKH; và ô "Số ghế").
 * Bản B KHÔNG có: ví, sửa thông tin, duyệt/khoá, tuyến, và KHÔNG có khối CSKH (nội bộ team VIGO).
 */
export function DriverDetailDialog({ driver, onClose }: { driver: Driver | null; onClose: () => void }) {
  const { toast } = useToast();
  const [openingPdf, setOpeningPdf] = React.useState(false);

  const handleOpenContractPdf = async () => {
    if (!driver || openingPdf) return;
    setOpeningPdf(true);
    // Mở tab trống đồng bộ trong sự kiện click để không bị Safari/popup blocker chặn sau await.
    const tab = window.open('about:blank', '_blank');
    if (tab) tab.opener = null;
    try {
      const res = await adminGetDriverContractUrl(driver.id);
      const raw = driver.contractPdfUrl || '';
      const url =
        res.contractPdfSignedUrl ||
        (raw.startsWith('http') ? raw : raw.startsWith('uploads/') ? getImageUrl(raw) : null);
      if (url) {
        if (tab) tab.location.href = url;
        else window.location.assign(url);
        return;
      }
      tab?.close();
      toast({
        variant: 'destructive',
        title: 'Không mở được PDF hợp đồng',
        description: 'Không lấy được đường dẫn tải tệp hợp đồng.',
      });
    } catch (err: any) {
      tab?.close();
      toast({
        variant: 'destructive',
        title: 'Không mở được PDF hợp đồng',
        description: err?.message || 'Vui lòng thử lại.',
      });
    } finally {
      setOpeningPdf(false);
    }
  };

  return (
    <Dialog open={!!driver} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="w-[95vw] max-w-2xl max-h-[90dvh] overflow-y-auto p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle>Chi tiết tài xế</DialogTitle>
        </DialogHeader>
        {driver && (
          <div className="space-y-6">
            <div className="flex items-center space-x-4">
              <Avatar className="h-16 w-16">
                <AvatarImage src={getImageUrl(driver.user?.avatarUrl || driver.user?.avatar)} alt={driver.name || driver.user?.fullName} />
                <AvatarFallback>{(driver.name || driver.user?.fullName || 'D').charAt(0)}</AvatarFallback>
              </Avatar>
              <div>
                <h3 className="text-xl font-bold">{driver.name || driver.user?.fullName || 'Tài xế'}</h3>
                <p className="text-sm text-muted-foreground">{driver.phone || driver.user?.phone || 'Chưa có SĐT'}</p>
                <p className="text-sm font-medium mt-1">Trạng thái: {approvalBadge(driver.isApproved)}</p>
              </div>
            </div>

            {driver.isBanned && (
              <div className="rounded-md border border-red-400 bg-red-100 dark:border-red-800 dark:bg-red-950/50 p-3 flex items-start gap-2">
                <Ban className="h-4 w-4 text-red-600 mt-0.5 shrink-0" />
                <div className="flex-1 text-sm">
                  <div className="font-semibold text-red-700 dark:text-red-400">
                    Tài khoản đã bị khoá
                    {driver.bannedAt ? ` · ${format(new Date(driver.bannedAt), 'dd/MM/yyyy HH:mm')}` : ''}
                  </div>
                  {driver.bannedReason && (
                    <p className="mt-0.5 text-red-900 dark:text-red-200">Lý do: {driver.bannedReason}</p>
                  )}
                </div>
              </div>
            )}

            {isSuspendedNow(driver) && (
              <div className="rounded-md border border-amber-400 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/40 p-3 flex items-start gap-2">
                <Clock className="h-4 w-4 text-amber-600 mt-0.5 shrink-0" />
                <div className="flex-1 text-sm">
                  <div className="font-semibold text-amber-700 dark:text-amber-400">
                    Đang tạm khoá nhận chuyến · đến {formatVnDateTime(driver.suspendedUntil)}
                  </div>
                  {driver.suspendedReason && (
                    <p className="mt-0.5 text-amber-900 dark:text-amber-200">Lý do: {driver.suspendedReason}</p>
                  )}
                </div>
              </div>
            )}

            {driver.rejectionReason && (
              <div className="rounded-md border border-red-300 bg-red-50 dark:border-red-900/60 dark:bg-red-950/30 p-3 flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 text-red-600 mt-0.5 shrink-0" />
                <div className="flex-1 text-sm">
                  <div className="font-semibold text-red-700 dark:text-red-400">
                    Lý do từ chối hiện tại
                  </div>
                  <p className="mt-0.5 text-red-900 dark:text-red-200">{driver.rejectionReason}</p>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">ID</Label>
                <p className="font-medium text-sm break-all">{driver.id}</p>
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">Số dư ví</Label>
                <p className="font-medium text-sm">{driver.walletBalance !== undefined ? `${driver.walletBalance} VNĐ` : 'N/A'}</p>
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">Số bằng lái</Label>
                <p className="font-medium text-sm">{driver.licenseNumber || 'N/A'}</p>
              </div>
            </div>

            {driver.vehicleRegistration && (
              <div className="space-y-2 border-t pt-4">
                <h4 className="font-semibold">Đăng ký xe</h4>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Biển số</Label>
                    <p className="font-medium text-sm">{driver.vehicleRegistration.plateNumber}</p>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Hãng xe</Label>
                    <p className="font-medium text-sm">{driver.vehicleRegistration.brand}</p>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Dòng xe</Label>
                    <p className="font-medium text-sm">{driver.vehicleRegistration.model}</p>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Màu sắc</Label>
                    <p className="font-medium text-sm">{driver.vehicleRegistration.color}</p>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Số ghế (kể cả ghế lái)</Label>
                    <p className="font-medium text-sm">
                      {driver.vehicleRegistration.seats
                        ? `${driver.vehicleRegistration.seats} chỗ`
                        : '—'}
                    </p>
                  </div>
                </div>
                {safeImageArray(driver.vehicleRegistration.registrationImages).length > 0 && (
                  <div className="space-y-2 pt-3">
                    <Label className="text-xs text-muted-foreground">Ảnh đăng ký xe (Cà vẹt)</Label>
                    <ImageThumbList
                      urls={safeImageArray(driver.vehicleRegistration.registrationImages).map((img) => getImageUrl(img))}
                      altPrefix="Registration"
                    />
                  </div>
                )}
                {safeImageArray(driver.vehicleRegistration.inspectionImages).length > 0 && (
                  <div className="space-y-2 pt-3">
                    <Label className="text-xs text-muted-foreground">Ảnh đăng kiểm xe</Label>
                    <ImageThumbList
                      urls={safeImageArray(driver.vehicleRegistration.inspectionImages).map((img) => getImageUrl(img))}
                      altPrefix="Inspection"
                    />
                  </div>
                )}
                {safeImageArray(driver.vehicleRegistration.insuranceImages).length > 0 && (
                  <div className="space-y-2 pt-3">
                    <Label className="text-xs text-muted-foreground">Ảnh bảo hiểm xe</Label>
                    <ImageThumbList
                      urls={safeImageArray(driver.vehicleRegistration.insuranceImages).map((img) => getImageUrl(img))}
                      altPrefix="Insurance"
                    />
                  </div>
                )}
                {safeImageArray(driver.vehicleRegistration.images).length > 0 && (
                  <div className="space-y-2 pt-3">
                    <Label className="text-xs text-muted-foreground">Ảnh xe</Label>
                    <ImageThumbList
                      urls={safeImageArray(driver.vehicleRegistration.images).map((img) => getImageUrl(img))}
                      altPrefix="Vehicle"
                    />
                  </div>
                )}
              </div>
            )}

            {safeImageArray(driver.cccdImages).length > 0 && (
              <div className="space-y-2 border-t pt-4">
                <h4 className="font-semibold">Ảnh CCCD</h4>
                <ImageThumbList
                  urls={safeImageArray(driver.cccdImages).map((img) => getImageUrl(img))}
                  altPrefix="CCCD"
                />
              </div>
            )}

            {safeImageArray(driver.licenseImages).length > 0 && (
              <div className="space-y-2 border-t pt-4">
                <h4 className="font-semibold">Ảnh bằng lái</h4>
                <ImageThumbList
                  urls={safeImageArray(driver.licenseImages).map((img) => getImageUrl(img))}
                  altPrefix="License"
                />
              </div>
            )}

            <div className="space-y-2 border-t pt-4">
              <h4 className="font-semibold">Dịch vụ được phép</h4>
              <div className="flex flex-wrap gap-2">
                {(driver.enabledServices ?? []).length === 0 ? (
                  <p className="text-sm text-muted-foreground italic">Chưa bật dịch vụ nào.</p>
                ) : (
                  driver.enabledServices!.map((s) => (
                    <Badge key={s} variant="outline">{SERVICE_LABEL[s] ?? s}</Badge>
                  ))
                )}
              </div>
            </div>

            <div className="space-y-2 border-t pt-4">
              <h4 className="font-semibold">Khu vực hoạt động</h4>
              {driver.provinces && driver.provinces.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {driver.provinces.map((p) => (
                    <Badge
                      key={p.id}
                      variant="secondary"
                      className="bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800"
                    >
                      {p.name}
                    </Badge>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground italic">Chưa chọn tỉnh nào.</p>
              )}
              {driverLacksProvince(driver) && <NoProvinceWarning variant="alert" />}
            </div>

            <div className="space-y-3 border-t pt-4">
              <h4 className="font-semibold">Lịch sử duyệt / từ chối</h4>
              {/* Đơn vị vận tải là trang ADMIN → hiện ghi chú nội bộ. Cổng HTX
                  chủ đơn vị không dùng dialog này nên note không lộ ra ngoài. */}
              <ApprovalTimeline driverId={driver.id} showAdminNote />
            </div>

            {/* KHÔNG có khối "CSKH — Lịch sử làm việc" ở đây: ghi & xem CSKH là việc
                nội bộ team VIGO (trang Quản lý tài xế), màn Đơn vị vận tải không cần. */}

            <div className="space-y-2 border-t pt-4">
              <h4 className="font-semibold">Đơn vị vận tải</h4>
              {driver.transportCompany ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Tên đơn vị</Label>
                    <p className="font-medium text-sm">{driver.transportCompany.name}</p>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Chủ đơn vị</Label>
                    <p className="font-medium text-sm">{driver.transportCompany.ownerName || 'N/A'}</p>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">SĐT chủ</Label>
                    <p className="font-medium text-sm">{driver.transportCompany.ownerPhone || 'N/A'}</p>
                  </div>
                </div>
              ) : driver.customTransportCompanyName ? (
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <p className="text-sm">{driver.customTransportCompanyName}</p>
                    {!driver.linkedTransportCompany && !driver.linkedTransportCompanyId && (
                      <Badge variant="outline" className="text-amber-600 border-amber-300">Chưa xác nhận</Badge>
                    )}
                  </div>
                  {driver.customTransportCompanyPhone && (
                    <div className="flex items-center gap-1.5">
                      <Label className="text-xs text-muted-foreground">SĐT liên hệ:</Label>
                      <p className="text-sm">{driver.customTransportCompanyPhone}</p>
                    </div>
                  )}
                </div>
              ) : driver.isIndependentDriver ? (
                <Badge variant="secondary">Tài xế độc lập</Badge>
              ) : (
                <p className="text-sm text-muted-foreground">Chưa cung cấp</p>
              )}
              {driver.linkedTransportCompany ? (
                <div className="rounded-md border border-indigo-200 bg-indigo-50/70 dark:border-indigo-900/60 dark:bg-indigo-950/30 p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                      <Handshake className="h-3.5 w-3.5" />
                      HTX liên kết (đang tiếp nhận hồ sơ & quản lý)
                    </div>
                    {(driver.linkedContractFiles?.length ?? 0) > 0 ? (
                      <Badge className="bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-400 text-[11px]">
                        Đã nộp HĐ ({driver.linkedContractFiles!.length} tệp)
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="border-amber-400 text-amber-700 text-[11px]">
                        Chưa nộp HĐ
                      </Badge>
                    )}
                  </div>
                  <p className="text-sm font-medium">{driver.linkedTransportCompany.name}</p>
                  {(driver.linkedTransportCompany.ownerName || driver.linkedTransportCompany.ownerPhone) && (
                    <p className="text-xs text-muted-foreground">
                      Chủ HTX: {driver.linkedTransportCompany.ownerName || 'N/A'}
                      {driver.linkedTransportCompany.ownerPhone ? ` · ${driver.linkedTransportCompany.ownerPhone}` : ''}
                    </p>
                  )}
                </div>
              ) : driver.linkedTransportCompanyId ? (
                <div className="flex items-center gap-1.5 rounded-md border border-indigo-200 bg-indigo-50/70 dark:border-indigo-900/60 dark:bg-indigo-950/30 px-3 py-2 text-xs font-medium text-indigo-700 dark:text-indigo-300">
                  <Handshake className="h-3.5 w-3.5 shrink-0" />
                  <span>HTX liên kết: Đã liên kết</span>
                </div>
              ) : (
                <div className="flex items-center gap-1.5 rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">
                  <Handshake className="h-3.5 w-3.5 shrink-0" />
                  <span>HTX liên kết: Chưa có HTX liên kết</span>
                </div>
              )}
            </div>

            <div className="space-y-2 border-t pt-4">
              <div className="flex items-center justify-between">
                <h4 className="font-semibold">Hợp đồng HTX &amp; Ký số USB Token</h4>
                {driver.htxApprovalStatus === 'HTX_APPROVED' ? (
                  <Badge className="bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-400 flex items-center gap-1">
                    <CheckCircle2 className="h-3 w-3" />{' '}
                    {driver.htxSignatureInfo?.method === 'USB_TOKEN_PADES'
                      ? 'HTX đã ký số USB Token'
                      : 'HTX đã ký ĐT'}
                  </Badge>
                ) : driver.htxApprovalStatus === 'PENDING_HTX' ? (
                  <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-400">
                    Chờ HTX ký số USB
                  </Badge>
                ) : driver.htxApprovalStatus === 'HTX_REJECTED' ? (
                  <Badge variant="destructive">HTX từ chối</Badge>
                ) : (
                  <Badge variant="secondary">Chưa nộp hợp đồng</Badge>
                )}
              </div>

              {driver.htxSignatureInfo?.contractNumber && (
                <p className="text-xs text-muted-foreground">
                  Số hợp đồng:{' '}
                  <span className="font-medium text-foreground font-mono">
                    {driver.htxSignatureInfo.contractNumber}
                  </span>
                </p>
              )}

              {driver.htxApprovedAt && (
                <p className="text-xs text-muted-foreground">
                  HTX đã ký duyệt: {formatVnDateTime(driver.htxApprovedAt)}
                  {driver.htxSignatureInfo?.signerName && ` · Người ký: ${driver.htxSignatureInfo.signerName}`}
                  {driver.htxSignatureInfo?.usbToken?.taxCode &&
                    ` · MST: ${driver.htxSignatureInfo.usbToken.taxCode}`}
                  {driver.htxSignatureInfo?.usbToken?.issuerCn &&
                    ` · CA: ${driver.htxSignatureInfo.usbToken.issuerCn}`}
                </p>
              )}

              {driver.contractPdfUrl && (
                <div className="flex items-center justify-between rounded-lg border p-3 bg-muted/30">
                  <div className="text-xs text-muted-foreground">
                    File Hợp đồng PDF (kèm chữ ký Lái xe & HTX):
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs gap-1"
                    disabled={openingPdf}
                    onClick={() => void handleOpenContractPdf()}
                  >
                    {openingPdf && <Loader2 className="h-3 w-3 animate-spin" />}
                    Xem PDF
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
