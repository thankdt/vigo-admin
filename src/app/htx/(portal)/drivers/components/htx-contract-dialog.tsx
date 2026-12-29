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
import {
  Loader2,
  FileText,
  CheckCircle2,
  XCircle,
  ExternalLink,
  AlertTriangle,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import {
  htxGetDriverDetail,
  type HtxDriverDetail,
  type HtxDriverRow,
} from '@/lib/api';
import type { TransportCompany } from '@/lib/types';
import { getImageUrl } from '@/lib/utils';
import {
  HtxContractNumberBox,
  HtxUsbSignatureVerifiedCard,
  HtxUsbTokenSignPanel,
} from './htx-usb-token-sign-panel';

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
  open,
  onOpenChange,
  onSuccess,
}: HtxContractDialogProps) {
  const { toast } = useToast();
  const [detail, setDetail] = React.useState<HtxDriverDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = React.useState(false);
  const [usbSigningBusy, setUsbSigningBusy] = React.useState(false);

  const driverId = driver?.id ?? null;

  React.useEffect(() => {
    if (!open || !driverId) {
      setDetail(null);
      setUsbSigningBusy(false);
      return;
    }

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
  }, [open, driverId]);

  if (!driver) return null;

  const effective = detail ?? driver;
  const isCurrentElectronic = effective.isCurrentHtxElectronicContract !== false;
  const status = isCurrentElectronic ? effective.htxApprovalStatus || 'NONE' : 'NONE';
  const effectiveContractNumber =
    effective.contractNumber !== undefined
      ? effective.contractNumber
      : effective.htxSignatureInfo?.contractNumber ?? null;
  const isPending = status === 'PENDING_HTX';
  const isApproved = status === 'HTX_APPROVED';
  const isRejected = status === 'HTX_REJECTED';
  const isBanned = Boolean(effective.isBanned);
  const canActOnPending = isPending && !isBanned;

  const pdfUrl = isCurrentElectronic
    ? effective.contractPdfSignedUrl ||
      (effective.contractPdfUrl && effective.contractPdfUrl.startsWith('http')
        ? effective.contractPdfUrl
        : effective.contractPdfUrl?.startsWith('uploads/')
          ? getImageUrl(effective.contractPdfUrl)
          : null)
    : null;

  const sigUrl = isCurrentElectronic
    ? effective.contractSignatureSignedUrl ||
      (effective.contractSignatureUrl && effective.contractSignatureUrl.startsWith('http')
        ? effective.contractSignatureUrl
        : effective.contractSignatureUrl?.startsWith('uploads/')
          ? getImageUrl(effective.contractSignatureUrl)
          : null)
    : null;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!usbSigningBusy) onOpenChange(next);
      }}
    >
      <DialogContent className="max-w-2xl max-h-[90dvh] overflow-y-auto" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-xl font-bold">
            <FileText className="h-5 w-5 text-primary" />
            Hợp Đồng HTX &amp; Ký Số USB Token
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
                    Chờ HTX ký số USB
                  </Badge>
                )}
                {isApproved && (
                  <Badge className="bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-400 flex items-center gap-1">
                    <CheckCircle2 className="h-3 w-3" />{' '}
                    {effective.htxSignatureInfo?.method === 'USB_TOKEN_PADES'
                      ? 'Đã ký số USB Token'
                      : 'HTX đã ký ĐT'}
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
              Đang tải bản xem trước hợp đồng &amp; chữ ký…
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
                    Định dạng PDF chuẩn hoá tích hợp chữ ký số PAdES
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

          {/* Ô nhập / cập nhật Số hợp đồng do HTX cấp */}
          <HtxContractNumberBox
            driverId={driver.id}
            contractNumber={effectiveContractNumber}
            locked={isApproved}
            isBanned={isBanned}
            idPrefix="htx-contract-dialog-no"
            onSaved={(updated) => {
              setDetail(updated);
              onSuccess();
            }}
          />

          {/* Khu vực ký số đại diện HTX bằng USB Token */}
          {canActOnPending && (
            <HtxUsbTokenSignPanel
              driverId={driver.id}
              driverDisplayName={effective.fullName ?? effective.phone ?? 'Tài xế'}
              company={company}
              contractNumber={effectiveContractNumber}
              showApproveOption={false}
              canReject={!effective.isApproved}
              idPrefix="htx-contract-usb"
              onBusyChange={setUsbSigningBusy}
              onSigned={(res) => {
                setDetail(res);
                toast({
                  title: 'Ký số USB Token thành công',
                  description: `Đã hoàn tất ký số hợp đồng cho tài xế ${effective.fullName ?? effective.phone}.`,
                });
                onSuccess();
                onOpenChange(false);
              }}
              onRejected={() => {
                onSuccess();
                onOpenChange(false);
              }}
            />
          )}

          {/* Trạng thái đã ký */}
          {isApproved && (
            <HtxUsbSignatureVerifiedCard
              htxApprovedAt={effective.htxApprovedAt}
              htxSignatureInfo={effective.htxSignatureInfo}
            />
          )}
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={usbSigningBusy}
          >
            Đóng
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
