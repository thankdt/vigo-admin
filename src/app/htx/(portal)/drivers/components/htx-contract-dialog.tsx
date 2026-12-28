'use client';

import React from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { SignaturePad, type SignaturePadHandle } from '@/components/ui/signature-pad';
import {
  Loader2,
  FileText,
  CheckCircle2,
  XCircle,
  ExternalLink,
  ShieldCheck,
  PenLine,
  AlertTriangle,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import {
  htxESignDriverContract,
  htxGetDriverDetail,
  htxRejectDriverESign,
  type HtxDriverDetail,
  type HtxDriverRow,
} from '@/lib/api';
import type { TransportCompany } from '@/lib/types';
import { getImageUrl } from '@/lib/utils';

interface HtxContractDialogProps {
  driver: HtxDriverRow | null;
  company?: TransportCompany | null;
  onCompanyUpdated?: (partial: Partial<TransportCompany>) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
}

export function HtxContractDialog({
  driver,
  company,
  onCompanyUpdated,
  open,
  onOpenChange,
  onSuccess,
}: HtxContractDialogProps) {
  const { toast } = useToast();
  const [detail, setDetail] = React.useState<HtxDriverDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = React.useState(false);

  const hasSavedSig = Boolean(company?.htxSignatureSignedUrl || company?.htxSignatureUrl);
  const hasSavedStamp = Boolean(company?.htxStampSignedUrl || company?.htxStampUrl);

  const [signerName, setSignerName] = React.useState('');
  const [signerTouched, setSignerTouched] = React.useState(false);
  const [signMode, setSignMode] = React.useState<'saved' | 'draw'>(hasSavedSig ? 'saved' : 'draw');
  const [modeTouched, setModeTouched] = React.useState(false);
  const [saveAsDefault, setSaveAsDefault] = React.useState(false);
  const [useSavedStamp, setUseSavedStamp] = React.useState(hasSavedStamp);
  const [stampTouched, setStampTouched] = React.useState(false);
  const [hasDrawn, setHasDrawn] = React.useState(false);
  const [isConfirmed, setIsConfirmed] = React.useState(false);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [rejectMode, setRejectMode] = React.useState(false);
  const [rejectReason, setRejectReason] = React.useState('');
  const padRef = React.useRef<SignaturePadHandle | null>(null);

  const driverId = driver?.id ?? null;

  React.useEffect(() => {
    if (!open || !driverId) {
      setDetail(null);
      setSignerTouched(false);
      setModeTouched(false);
      setStampTouched(false);
      return;
    }
    setSignerName(company?.ownerName ?? '');
    setSignerTouched(false);
    setSignMode(hasSavedSig ? 'saved' : 'draw');
    setModeTouched(false);
    setSaveAsDefault(false);
    setUseSavedStamp(hasSavedStamp);
    setStampTouched(false);
    setHasDrawn(false);
    setIsConfirmed(false);
    setRejectMode(false);
    setRejectReason('');

    if (typeof htxGetDriverDetail !== 'function') return;
    let cancelled = false;
    setLoadingDetail(true);
    htxGetDriverDetail(driverId)
      .then((res) => {
        if (!cancelled) setDetail(res);
      })
      .catch(() => {
        /* fallback to row data */
      })
      .finally(() => {
        if (!cancelled) setLoadingDetail(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, driverId]);

  React.useEffect(() => {
    if (!open) return;
    if (!signerTouched && company?.ownerName) {
      setSignerName(company.ownerName);
    }
    if (!modeTouched) {
      setSignMode(hasSavedSig ? 'saved' : 'draw');
    }
    if (!stampTouched) {
      setUseSavedStamp(hasSavedStamp);
    }
  }, [open, company?.ownerName, hasSavedSig, hasSavedStamp, signerTouched, modeTouched, stampTouched]);

  if (!driver) return null;

  const effective = detail ?? driver;
  const status = effective.htxApprovalStatus || 'NONE';
  const isPending = status === 'PENDING_HTX';
  const isApproved = status === 'HTX_APPROVED';
  const isRejected = status === 'HTX_REJECTED';
  const isBanned = Boolean(effective.isBanned);
  const canActOnPending = isPending && !isBanned;

  const handleSign = async () => {
    if (!isConfirmed) {
      toast({
        variant: 'destructive',
        title: 'Chưa xác nhận',
        description: 'Vui lòng tích chọn xác nhận kiểm tra hồ sơ và đồng ý ký kết.',
      });
      return;
    }
    if (signMode === 'saved' && !hasSavedSig) {
      toast({
        variant: 'destructive',
        title: 'Chưa có chữ ký đã lưu',
        description: 'Vui lòng chuyển sang "Vẽ chữ ký trực tiếp" hoặc tải chữ ký HTX lên trước.',
      });
      return;
    }
    if (signMode === 'draw' && (!padRef.current || padRef.current.isEmpty())) {
      toast({
        variant: 'destructive',
        title: 'Chưa có chữ ký',
        description: 'Vui lòng vẽ chữ ký đại diện HTX rõ nét vào khung trước khi ký.',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const signatureBlob =
        signMode === 'draw' && padRef.current ? await padRef.current.toPngBlob() : null;
      const res = await htxESignDriverContract(driver.id, {
        signerName: signerName.trim() || undefined,
        signatureBlob,
        saveAsDefaultSignature: signMode === 'draw' && Boolean(signatureBlob) && saveAsDefault,
        useSavedSignature: signMode === 'saved',
        useSavedStamp: useSavedStamp && hasSavedStamp,
        approveAfterSign: false,
      });
      if (res.htxSignatureUrl && (saveAsDefault || !company?.htxSignatureUrl)) {
        onCompanyUpdated?.({
          htxSignatureUrl: res.htxSignatureUrl,
          htxSignatureSignedUrl: res.htxSignatureSignedUrl,
        });
      }
      toast({
        title: 'Ký điện tử thành công',
        description: `Đã ký duyệt hợp đồng cho tài xế ${driver.fullName ?? driver.phone}.`,
      });
      onSuccess();
      onOpenChange(false);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Ký điện tử thất bại',
        description: err?.message || 'Vui lòng thử lại.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReject = async () => {
    if (!rejectReason.trim()) {
      toast({
        variant: 'destructive',
        title: 'Thiếu lý do từ chối',
        description: 'Vui lòng nhập lý do từ chối hợp đồng.',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      await htxRejectDriverESign(driver.id, rejectReason.trim());
      toast({
        title: 'Đã từ chối hợp đồng',
        description: `Đã từ chối hợp đồng của tài xế ${driver.fullName ?? driver.phone}.`,
      });
      onSuccess();
      onOpenChange(false);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Từ chối thất bại',
        description: err?.message || 'Vui lòng thử lại.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const pdfUrl =
    effective.contractPdfSignedUrl ||
    (effective.contractPdfUrl && effective.contractPdfUrl.startsWith('http')
      ? effective.contractPdfUrl
      : effective.contractPdfUrl?.startsWith('uploads/')
        ? getImageUrl(effective.contractPdfUrl)
        : null);

  const sigUrl =
    effective.contractSignatureSignedUrl ||
    (effective.contractSignatureUrl && effective.contractSignatureUrl.startsWith('http')
      ? effective.contractSignatureUrl
      : effective.contractSignatureUrl?.startsWith('uploads/')
        ? getImageUrl(effective.contractSignatureUrl)
        : null);

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!isSubmitting) onOpenChange(next); }}>
      <DialogContent className="max-w-2xl max-h-[90dvh] overflow-y-auto" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-xl font-bold">
            <FileText className="h-5 w-5 text-primary" />
            Hợp Đồng HTX & Ký Điện Tử
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* Header Thông tin tài xế & xe */}
          <div className="rounded-lg border p-4 bg-muted/40 space-y-2">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-semibold text-base">{effective.fullName ?? 'Tài xế'}</h3>
                <p className="text-sm text-muted-foreground">SĐT: {effective.phone ?? '—'}</p>
              </div>
              <div>
                {isPending && (
                  <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-400">
                    Chờ HTX ký ĐT
                  </Badge>
                )}
                {isApproved && (
                  <Badge className="bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-400 flex items-center gap-1">
                    <CheckCircle2 className="h-3 w-3" /> HTX đã ký ĐT
                  </Badge>
                )}
                {isRejected && (
                  <Badge className="bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-400 flex items-center gap-1">
                    <XCircle className="h-3 w-3" /> Đã từ chối
                  </Badge>
                )}
                {!isPending && !isApproved && !isRejected && (
                  <Badge variant="secondary">Chưa nộp hợp đồng</Badge>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground pt-2 border-t">
              <div>
                Biển số xe:{' '}
                <span className="font-medium text-foreground">
                  {effective.vehicleRegistration?.plateNumber ?? 'Chưa đăng ký'}
                </span>
              </div>
              <div>
                Hãng / Mẫu:{' '}
                <span className="font-medium text-foreground">
                  {effective.vehicleRegistration?.brand ?? ''} {effective.vehicleRegistration?.model ?? ''}
                </span>
              </div>
              <div>
                Số ghế:{' '}
                <span className="font-medium text-foreground">
                  {effective.vehicleRegistration?.seats ?? '—'} chỗ
                </span>
              </div>
              <div>
                Ngày gửi:{' '}
                <span className="font-medium text-foreground">
                  {effective.contractSignedAt
                    ? new Date(effective.contractSignedAt).toLocaleDateString('vi-VN', {
                        timeZone: 'Asia/Ho_Chi_Minh',
                      })
                    : '—'}
                </span>
              </div>
            </div>
          </div>

          {loadingDetail && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Đang tải bản xem trước hợp đồng & chữ ký…
            </div>
          )}

          {/* Chữ ký của tài xế */}
          {sigUrl && (
            <div className="rounded-lg border p-3 space-y-1">
              <span className="text-xs font-semibold text-muted-foreground uppercase">
                Chữ ký tay của Lái xe:
              </span>
              <div className="h-20 bg-white rounded border flex items-center justify-center p-1">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={sigUrl}
                  alt="Chữ ký tài xế"
                  className="max-h-full max-w-full object-contain"
                />
              </div>
            </div>
          )}

          {/* File PDF Hợp đồng */}
          {pdfUrl && (
            <div className="rounded-lg border p-4 bg-blue-50/50 dark:bg-blue-950/20 border-blue-200 dark:border-blue-900 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <FileText className="h-8 w-8 text-blue-600 shrink-0" />
                <div>
                  <div className="text-sm font-semibold">Văn bản Hợp đồng Hợp tác Kinh doanh</div>
                  <div className="text-xs text-muted-foreground">
                    Định dạng PDF chuẩn hoá đã tích hợp chữ ký điện tử
                  </div>
                </div>
              </div>
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 shrink-0"
                onClick={() => window.open(pdfUrl, '_blank', 'noopener,noreferrer')}
              >
                <ExternalLink className="h-4 w-4" />
                Xem PDF
              </Button>
            </div>
          )}

          {/* Cảnh báo tài xế bị khóa */}
          {isBanned && (
            <div className="rounded-lg border border-red-300 bg-red-50/70 dark:border-red-900/60 dark:bg-red-950/30 p-3 flex items-start gap-2 text-xs text-red-800 dark:text-red-300">
              <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
              <span>Tài xế đang bị khóa tài khoản nên không thể ký duyệt hoặc từ chối hợp đồng.</span>
            </div>
          )}

          {/* Khu vực ký điện tử đại diện HTX */}
          {canActOnPending && !rejectMode && (
            <div className="rounded-lg border p-4 bg-emerald-50/40 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900 space-y-3">
              <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-400 font-semibold text-sm">
                <ShieldCheck className="h-5 w-5" />
                Ký Điện Tử Đại Diện HTX
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="signer-name" className="text-xs">
                  Họ tên người đại diện HTX ký duyệt:
                </Label>
                <Input
                  id="signer-name"
                  placeholder="Nhập họ tên Chủ nhiệm / Người đại diện HTX"
                  value={signerName}
                  onChange={(e) => {
                    setSignerTouched(true);
                    setSignerName(e.target.value);
                  }}
                  className="bg-white dark:bg-zinc-900"
                />
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={signMode === 'saved' ? 'default' : 'outline'}
                    className="h-8 text-xs gap-1.5"
                    disabled={!hasSavedSig || isSubmitting}
                    onClick={() => {
                      setModeTouched(true);
                      setHasDrawn(false);
                      setSignMode('saved');
                    }}
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Dùng chữ ký đã lưu
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={signMode === 'draw' ? 'default' : 'outline'}
                    className="h-8 text-xs gap-1.5"
                    disabled={isSubmitting}
                    onClick={() => {
                      setModeTouched(true);
                      setHasDrawn(false);
                      setSignMode('draw');
                    }}
                  >
                    <PenLine className="h-3.5 w-3.5" />
                    Vẽ chữ ký trực tiếp
                  </Button>
                </div>

                {signMode === 'saved' && hasSavedSig ? (
                  <div className="h-20 bg-white rounded border flex items-center justify-center p-1">
                    {company?.htxSignatureSignedUrl ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={company.htxSignatureSignedUrl}
                        alt="Chữ ký HTX đã lưu"
                        className="max-h-full max-w-full object-contain"
                      />
                    ) : (
                      <span className="text-xs text-slate-500">Chữ ký HTX đã lưu</span>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2">
                    <SignaturePad
                      ref={padRef}
                      disabled={isSubmitting}
                      onChange={setHasDrawn}
                      height={140}
                      ariaLabel="Khung vẽ chữ ký đại diện HTX"
                    />
                    <div className="flex items-center space-x-2">
                      <Checkbox
                        id="contract-dialog-save-sig"
                        checked={saveAsDefault}
                        onCheckedChange={(c) => setSaveAsDefault(c === true)}
                      />
                      <Label htmlFor="contract-dialog-save-sig" className="text-xs font-normal cursor-pointer">
                        Lưu làm chữ ký mặc định của HTX
                      </Label>
                    </div>
                  </div>
                )}

                {hasSavedStamp && (
                  <div className="flex items-center space-x-2">
                    <Checkbox
                      id="contract-dialog-stamp"
                      checked={useSavedStamp}
                      onCheckedChange={(c) => {
                        setStampTouched(true);
                        setUseSavedStamp(c === true);
                      }}
                    />
                    <Label htmlFor="contract-dialog-stamp" className="text-xs font-normal cursor-pointer">
                      Đính kèm con dấu đỏ đã lưu của HTX
                    </Label>
                  </div>
                )}
              </div>

              <div className="flex items-start space-x-2 pt-2">
                <Checkbox
                  id="confirm-ica"
                  checked={isConfirmed}
                  onCheckedChange={(c) => setIsConfirmed(c === true)}
                />
                <Label htmlFor="confirm-ica" className="text-xs leading-normal cursor-pointer font-normal">
                  Tôi đại diện Hợp tác xã xác nhận đã kiểm tra đầy đủ hồ sơ, phương tiện của lái xe và đồng ý thực hiện ký điện tử phê duyệt hợp đồng hợp tác vận tải này.
                </Label>
              </div>
            </div>
          )}

          {/* Form từ chối */}
          {canActOnPending && rejectMode && (
            <div className="rounded-lg border p-4 bg-rose-50/40 dark:bg-rose-950/20 border-rose-200 dark:border-rose-900 space-y-2">
              <Label htmlFor="reject-reason" className="text-xs font-semibold text-rose-800 dark:text-rose-400">
                Lý do từ chối hợp đồng:
              </Label>
              <Input
                id="reject-reason"
                placeholder="Nhập lý do từ chối (ví dụ: Xe không đạt tiêu chuẩn, thiếu phù hiệu...)"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                className="bg-white dark:bg-zinc-900"
              />
            </div>
          )}

          {/* Trạng thái đã duyệt */}
          {isApproved && effective.htxApprovedAt && (
            <div className="rounded-lg border p-3 bg-green-50/50 dark:bg-green-950/20 border-green-200 dark:border-green-900 text-xs text-green-800 dark:text-green-300">
              ✓ Đã ký điện tử vào lúc:{' '}
              {new Date(effective.htxApprovedAt).toLocaleString('vi-VN', {
                timeZone: 'Asia/Ho_Chi_Minh',
              })}
              {effective.htxSignatureInfo?.signerName && (
                <span>
                  {' '}
                  bởi <strong>{effective.htxSignatureInfo.signerName}</strong>
                </span>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          {canActOnPending && !rejectMode && (
            <div className="flex w-full justify-between items-center">
              <Button
                variant="ghost"
                className="text-rose-600 hover:text-rose-700 hover:bg-rose-50"
                onClick={() => setRejectMode(true)}
                disabled={isSubmitting}
              >
                Từ chối
              </Button>
              <div className="flex gap-2">
                <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
                  Đóng
                </Button>
                <Button
                  className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
                  onClick={handleSign}
                  disabled={
                    isSubmitting ||
                    !isConfirmed ||
                    (signMode === 'draw' && !hasDrawn) ||
                    (signMode === 'saved' && !hasSavedSig)
                  }
                >
                  {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
                  Ký điện tử
                </Button>
              </div>
            </div>
          )}

          {canActOnPending && rejectMode && (
            <div className="flex w-full justify-between items-center">
              <Button variant="ghost" onClick={() => setRejectMode(false)} disabled={isSubmitting}>
                Quay lại
              </Button>
              <Button
                variant="destructive"
                onClick={handleReject}
                disabled={isSubmitting || !rejectReason.trim()}
              >
                {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Xác nhận từ chối
              </Button>
            </div>
          )}

          {!canActOnPending && (
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Đóng
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
