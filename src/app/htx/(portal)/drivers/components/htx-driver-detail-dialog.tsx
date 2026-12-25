'use client';

import React from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { SignaturePad, type SignaturePadHandle } from '@/components/ui/signature-pad';
import { HtxBanConfirmDialog, HtxUnbanConfirmDialog } from './htx-ban-dialogs';
import { ImageThumbList } from '@/components/ui/image-thumb-list';
import { RejectReasonPicker } from '@/components/reject-reason-picker';
import { combineRejectReason } from '@/lib/reject-reasons';
import { useToast } from '@/hooks/use-toast';
import {
  htxApproveDriver,
  htxBanDriver,
  htxDeleteDriverLinkedContract,
  htxESignDriverContract,
  htxGetDriverDetail,
  htxRejectDriver,
  htxRejectDriverESign,
  htxUnbanDriver,
  htxUploadDriverLinkedContract,
  type HtxDriverDetail,
  type HtxDriverRow,
} from '@/lib/api';
import type { TransportCompany } from '@/lib/types';
import { getImageUrl } from '@/lib/utils';
import {
  AlertTriangle,
  Ban,
  Building2,
  CheckCircle2,
  ExternalLink,
  FileSignature,
  FileText,
  Handshake,
  Loader2,
  LockOpen,
  PenLine,
  ShieldCheck,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';

const SERVICE_OPTIONS = [
  { value: 'RIDE', label: 'Chở khách (Taxi)' },
  { value: 'CARPOOL', label: 'Đi chung' },
  { value: 'DELIVERY', label: 'Giao hàng' },
] as const;

const SERVICE_LABEL: Record<string, string> = {
  RIDE: 'Chở khách (Taxi)',
  CARPOOL: 'Đi chung',
  DELIVERY: 'Giao hàng',
};

function safeImageArray(images: unknown): string[] {
  if (!images) return [];
  if (Array.isArray(images)) {
    return images
      .filter((x): x is string => typeof x === 'string')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  if (typeof images === 'string') {
    const trimmed = images.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      return trimmed
        .slice(1, -1)
        .split(',')
        .map((s) => s.replace(/^"|"$/g, '').trim())
        .filter(Boolean);
    }
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        return Array.isArray(parsed)
          ? parsed.filter((x): x is string => typeof x === 'string').map((s) => s.trim()).filter(Boolean)
          : [];
      } catch {
        /* rơi xuống tách dấu phẩy */
      }
    }
    if (trimmed.includes(',')) {
      return trimmed.split(',').map((s) => s.trim()).filter(Boolean);
    }
    return [trimmed];
  }
  return [];
}

export type HtxApprovalBadgeState = 'approved' | 'rejected' | 'pending' | 'unsubmitted';

export function resolveHtxDriverApprovalState(driver: {
  isApproved?: unknown;
  isSubmittedForApproval?: boolean;
  rejectionReason?: string | null;
}): HtxApprovalBadgeState {
  if (driver.isApproved === true || driver.isApproved === 'true') return 'approved';
  if (typeof driver.rejectionReason === 'string' && driver.rejectionReason.trim().length > 0) {
    return 'rejected';
  }
  if (driver.isSubmittedForApproval === false) return 'unsubmitted';
  return 'pending';
}

export function HtxApprovalBadge({
  driver,
}: {
  driver: { isApproved?: unknown; isSubmittedForApproval?: boolean; rejectionReason?: string | null };
}) {
  const state = resolveHtxDriverApprovalState(driver);
  switch (state) {
    case 'approved':
      return (
        <Badge className="whitespace-nowrap bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-400">
          Đã duyệt
        </Badge>
      );
    case 'rejected':
      return <Badge variant="destructive" className="whitespace-nowrap">Từ chối</Badge>;
    case 'unsubmitted':
      return <Badge variant="outline" className="whitespace-nowrap">Chưa nộp hồ sơ</Badge>;
    default:
      return (
        <Badge className="whitespace-nowrap bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-400">
          Chờ duyệt
        </Badge>
      );
  }
}

function formatVnDateTime(value?: string | null): string {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour12: false,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

interface HtxDriverDetailDialogProps {
  driver: HtxDriverRow | null;
  company?: TransportCompany | null;
  onCompanyUpdated?: (partial: Partial<TransportCompany>) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
}

export function HtxDriverDetailDialog({
  driver,
  company,
  onCompanyUpdated,
  open,
  onOpenChange,
  onSuccess,
}: HtxDriverDetailDialogProps) {
  const { toast } = useToast();
  const [detail, setDetail] = React.useState<HtxDriverDetail | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [reloadTick, setReloadTick] = React.useState(0);

  const [action, setAction] = React.useState<'approve' | 'reject' | null>(null);
  const [services, setServices] = React.useState<string[]>(['RIDE', 'CARPOOL', 'DELIVERY']);
  const [reasonValues, setReasonValues] = React.useState<string[]>([]);
  const [reasonNote, setReasonNote] = React.useState('');
  const [internalNote, setInternalNote] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);

  const [banConfirmOpen, setBanConfirmOpen] = React.useState(false);
  const [banReason, setBanReason] = React.useState('');
  const [banNote, setBanNote] = React.useState('');
  const [unbanConfirmOpen, setUnbanConfirmOpen] = React.useState(false);
  const [unbanNote, setUnbanNote] = React.useState('');
  const [banSubmitting, setBanSubmitting] = React.useState(false);
  const [uploadingContract, setUploadingContract] = React.useState(false);
  const [deletingContractKey, setDeletingContractKey] = React.useState<string | null>(null);
  const contractFileInputRef = React.useRef<HTMLInputElement | null>(null);

  // State cho ký điện tử HTX (1 bước Ký & Duyệt hoặc Chỉ ký)
  const hasSavedHtxSig = Boolean(company?.htxSignatureSignedUrl || company?.htxSignatureUrl);
  const hasSavedHtxStamp = Boolean(company?.htxStampSignedUrl || company?.htxStampUrl);
  const [esignSignerName, setEsignSignerName] = React.useState('');
  const [esignSignerTouched, setEsignSignerTouched] = React.useState(false);
  const [esignMode, setEsignMode] = React.useState<'saved' | 'draw'>(hasSavedHtxSig ? 'saved' : 'draw');
  const [esignModeTouched, setEsignModeTouched] = React.useState(false);
  const [esignSaveAsDefault, setEsignSaveAsDefault] = React.useState(false);
  const [esignUseSavedStamp, setEsignUseSavedStamp] = React.useState(hasSavedHtxStamp);
  const [esignStampTouched, setEsignStampTouched] = React.useState(false);
  const [esignAgreed, setEsignAgreed] = React.useState(false);
  const [esignHasDrawn, setEsignHasDrawn] = React.useState(false);
  const [esignSubmitting, setEsignSubmitting] = React.useState(false);
  const [esignRejectOpen, setEsignRejectOpen] = React.useState(false);
  const [esignRejectReason, setEsignRejectReason] = React.useState('');
  const esignPadRef = React.useRef<SignaturePadHandle | null>(null);

  React.useEffect(() => {
    if (!open) return;
    if (!esignSignerTouched && company?.ownerName) {
      setEsignSignerName(company.ownerName);
    }
    if (!esignModeTouched) {
      setEsignMode(hasSavedHtxSig ? 'saved' : 'draw');
    }
    if (!esignStampTouched) {
      setEsignUseSavedStamp(hasSavedHtxStamp);
    }
  }, [
    open,
    company?.ownerName,
    hasSavedHtxSig,
    hasSavedHtxStamp,
    esignSignerTouched,
    esignModeTouched,
    esignStampTouched,
  ]);

  const resetActionState = React.useCallback((enabledServices?: string[] | null) => {
    setAction(null);
    setServices(
      Array.isArray(enabledServices) && enabledServices.length > 0
        ? enabledServices
        : ['RIDE', 'CARPOOL', 'DELIVERY'],
    );
    setReasonValues([]);
    setReasonNote('');
    setInternalNote('');
  }, []);

  const driverId = driver?.id ?? null;

  React.useEffect(() => {
    if (!open || !driverId) {
      setDetail(null);
      setError(null);
      setAction(null);
      setBanConfirmOpen(false);
      setBanReason('');
      setBanNote('');
      setUnbanConfirmOpen(false);
      setUnbanNote('');
      setEsignSignerName('');
      setEsignSignerTouched(false);
      setEsignModeTouched(false);
      setEsignSaveAsDefault(false);
      setEsignStampTouched(false);
      setEsignAgreed(false);
      setEsignHasDrawn(false);
      setEsignRejectOpen(false);
      setEsignRejectReason('');
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    setDetail(null);
    resetActionState(null);
    setEsignSignerName(company?.ownerName ?? '');
    setEsignSignerTouched(false);
    setEsignMode(hasSavedHtxSig ? 'saved' : 'draw');
    setEsignModeTouched(false);
    setEsignSaveAsDefault(false);
    setEsignUseSavedStamp(hasSavedHtxStamp);
    setEsignStampTouched(false);
    setEsignAgreed(false);
    setEsignHasDrawn(false);
    setEsignRejectOpen(false);
    setEsignRejectReason('');

    htxGetDriverDetail(driverId)
      .then((res) => {
        if (cancelled) return;
        setDetail(res);
        resetActionState(res.enabledServices);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Không tải được hồ sơ tài xế');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, driverId, reloadTick, resetActionState]);

  if (!driver) return null;

  const displayName = (detail?.fullName || driver.fullName || '').trim() || 'Tài xế';
  const displayPhone = (detail?.phone || driver.phone || '').trim() || 'Chưa có SĐT';
  const displayAvatar = detail?.avatar ?? driver.avatar;
  const vr = detail ? detail.vehicleRegistration : driver.vehicleRegistration;
  const regImages = safeImageArray((detail?.vehicleRegistration as any)?.registrationImages);
  const inspImages = safeImageArray((detail?.vehicleRegistration as any)?.inspectionImages);
  const insImages = safeImageArray((detail?.vehicleRegistration as any)?.insuranceImages);
  const vehImages = safeImageArray((detail?.vehicleRegistration as any)?.images);
  const cccdImages = safeImageArray(detail?.cccdImages);
  const licenseImages = safeImageArray(detail?.licenseImages);
  const htxConfirmImages = safeImageArray(detail?.htxConfirmationImage);

  const approvalState = resolveHtxDriverApprovalState(detail ?? driver);
  const effective = detail ?? driver;
  const isBanned = Boolean(effective.isBanned);
  const canUnban = Boolean(effective.canUnban);
  const linkedContractFiles = Array.isArray(detail?.linkedContractFiles)
    ? detail.linkedContractFiles
    : Array.isArray(driver.linkedContractFiles)
      ? driver.linkedContractFiles
      : [];
  const linkedImageFiles = linkedContractFiles.filter((k) => !/\.pdf(\?|$)/i.test(k));
  const linkedPdfFiles = linkedContractFiles.filter((k) => /\.pdf(\?|$)/i.test(k));
  const isCurrentElectronic = Boolean(detail?.isCurrentHtxElectronicContract);
  const esignStatus = isCurrentElectronic ? detail?.htxApprovalStatus || 'NONE' : 'NONE';
  const isElectronicPending = isCurrentElectronic && esignStatus === 'PENDING_HTX';
  const isElectronicApproved = isCurrentElectronic && esignStatus === 'HTX_APPROVED';
  const isElectronicRejected = isCurrentElectronic && esignStatus === 'HTX_REJECTED';
  const canHtxESign = Boolean(detail && isElectronicPending && !isBanned);

  const hasLinkedContract = Boolean(
    detail?.hasLinkedContract ??
      (linkedContractFiles.length > 0 || isElectronicApproved || driver.hasLinkedContract),
  );
  const approveBlockedByContract = Boolean(detail?.isLinkedDriver && !hasLinkedContract);

  const handleHtxESign = async (approveAfterSign: boolean) => {
    if (!detail) return;
    if (!esignAgreed) {
      toast({
        variant: 'destructive',
        title: 'Chưa xác nhận',
        description: 'Vui lòng tích chọn xác nhận kiểm tra hồ sơ và đồng ý ký hợp đồng.',
      });
      return;
    }
    if (esignMode === 'saved' && !hasSavedHtxSig) {
      toast({
        variant: 'destructive',
        title: 'Chưa có chữ ký đã lưu',
        description: 'Vui lòng chuyển sang "Vẽ chữ ký trực tiếp" hoặc tải chữ ký HTX ở thanh trên.',
      });
      return;
    }
    if (esignMode === 'draw' && (!esignPadRef.current || esignPadRef.current.isEmpty())) {
      toast({
        variant: 'destructive',
        title: 'Chưa có chữ ký',
        description: 'Vui lòng vẽ chữ ký tay rõ nét vào khung trước khi ký.',
      });
      return;
    }
    if (approveAfterSign && services.length === 0) {
      toast({
        variant: 'destructive',
        title: 'Yêu cầu dịch vụ',
        description: 'Vui lòng chọn ít nhất một dịch vụ được phép khi duyệt tài xế.',
      });
      return;
    }

    setEsignSubmitting(true);
    try {
      const signatureBlob =
        esignMode === 'draw' && esignPadRef.current ? await esignPadRef.current.toPngBlob() : null;
      const res = await htxESignDriverContract(driver.id, {
        signerName: esignSignerName.trim() || undefined,
        signatureBlob,
        saveAsDefaultSignature: esignMode === 'draw' && esignSaveAsDefault,
        useSavedSignature: esignMode === 'saved',
        useSavedStamp: esignUseSavedStamp && hasSavedHtxStamp,
        approveAfterSign,
        enabledServices: approveAfterSign ? services : undefined,
        note: approveAfterSign ? internalNote : undefined,
      });

      setDetail(res);
      if (res.htxSignatureUrl && (esignSaveAsDefault || !company?.htxSignatureUrl)) {
        onCompanyUpdated?.({
          htxSignatureUrl: res.htxSignatureUrl,
          htxSignatureSignedUrl: res.htxSignatureSignedUrl,
        });
      }
      onSuccess();

      if (res.approvalError) {
        toast({
          variant: 'destructive',
          title: 'Đã ký hợp đồng, nhưng chưa duyệt được tài xế',
          description: res.approvalError.message,
        });
        return;
      }

      if (approveAfterSign && res.approved) {
        const warnings = Array.isArray(res.warnings) ? res.warnings.filter(Boolean) : [];
        toast({
          title: 'Đã ký điện tử & duyệt tài xế',
          description:
            warnings.length > 0
              ? `${displayName} đã hoàn tất hợp đồng và được duyệt. Lưu ý: ${warnings.join(' ')}`
              : `${displayName} đã hoàn tất hợp đồng điện tử và được kích hoạt nhận chuyến.`,
        });
        onOpenChange(false);
        return;
      }

      toast({
        title: 'Đã ký điện tử hợp đồng',
        description: `Hợp đồng điện tử của ${displayName} đã hoàn tất đủ chữ ký 2 bên.`,
      });
    } catch (err: unknown) {
      toast({
        variant: 'destructive',
        title: 'Không thể ký điện tử hợp đồng',
        description: err instanceof Error ? err.message : 'Vui lòng thử lại.',
      });
    } finally {
      setEsignSubmitting(false);
    }
  };

  const handleRejectElectronicContract = async () => {
    if (!esignRejectReason.trim()) {
      toast({
        variant: 'destructive',
        title: 'Thiếu lý do',
        description: 'Vui lòng nhập lý do từ chối hợp đồng để tài xế biết và ký lại.',
      });
      return;
    }
    setEsignSubmitting(true);
    try {
      const updated = await htxRejectDriverESign(driver.id, esignRejectReason.trim());
      setDetail(updated);
      setEsignRejectOpen(false);
      setEsignRejectReason('');
      toast({
        title: 'Đã từ chối hợp đồng điện tử',
        description: `Đã yêu cầu ${displayName} ký lại hợp đồng (hồ sơ CCCD/GPLX vẫn được giữ nguyên).`,
      });
      onSuccess();
    } catch (err: unknown) {
      toast({
        variant: 'destructive',
        title: 'Không thể từ chối hợp đồng',
        description: err instanceof Error ? err.message : 'Vui lòng thử lại.',
      });
    } finally {
      setEsignSubmitting(false);
    }
  };

  const handleUploadLinkedContractFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (selected.length === 0) return;
    setUploadingContract(true);
    try {
      const updated = await htxUploadDriverLinkedContract(driver.id, selected, 'append');
      setDetail(updated);
      toast({
        title: 'Đã tải lên hợp đồng',
        description: `Đã lưu ${selected.length} tệp hợp đồng cho ${displayName}.`,
      });
      onSuccess();
    } catch (err: unknown) {
      toast({
        variant: 'destructive',
        title: 'Không thể tải lên hợp đồng',
        description: err instanceof Error ? err.message : 'Vui lòng thử lại.',
      });
    } finally {
      setUploadingContract(false);
    }
  };

  const handleDeleteLinkedContractFile = async (fileKey: string) => {
    setDeletingContractKey(fileKey);
    try {
      const updated = await htxDeleteDriverLinkedContract(driver.id, fileKey);
      setDetail(updated);
      toast({ title: 'Đã xoá tệp hợp đồng' });
      onSuccess();
    } catch (err: unknown) {
      toast({
        variant: 'destructive',
        title: 'Không thể xoá tệp hợp đồng',
        description: err instanceof Error ? err.message : 'Vui lòng thử lại.',
      });
    } finally {
      setDeletingContractKey(null);
    }
  };

  const handleConfirmBan = async () => {
    if (!banReason.trim()) return;
    setBanSubmitting(true);
    try {
      await htxBanDriver(driver.id, banReason, banNote);
      toast({
        title: 'Đã khoá tài khoản tài xế',
        description: `${displayName} đã bị đăng xuất và ngừng nhận chuyến.`,
      });
      setBanConfirmOpen(false);
      setBanReason('');
      setBanNote('');
      onSuccess();
      onOpenChange(false);
    } catch (err: unknown) {
      toast({
        variant: 'destructive',
        title: 'Không thể khoá tài khoản',
        description: err instanceof Error ? err.message : 'Vui lòng thử lại.',
      });
    } finally {
      setBanSubmitting(false);
    }
  };

  const handleConfirmUnban = async () => {
    setBanSubmitting(true);
    try {
      await htxUnbanDriver(driver.id, unbanNote);
      toast({
        title: 'Đã mở khoá tài khoản',
        description: `${displayName} đã có thể đăng nhập lại.`,
      });
      setUnbanConfirmOpen(false);
      setUnbanNote('');
      onSuccess();
      onOpenChange(false);
    } catch (err: unknown) {
      toast({
        variant: 'destructive',
        title: 'Không thể mở khoá tài khoản',
        description: err instanceof Error ? err.message : 'Vui lòng thử lại.',
      });
    } finally {
      setBanSubmitting(false);
    }
  };

  const handleSubmitAction = async () => {
    if (!action) return;

    if (action === 'approve' && services.length === 0) {
      toast({
        variant: 'destructive',
        title: 'Yêu cầu dịch vụ',
        description: 'Vui lòng chọn ít nhất một dịch vụ được phép.',
      });
      return;
    }
    if (action === 'reject' && reasonValues.length === 0 && !reasonNote.trim()) {
      toast({
        variant: 'destructive',
        title: 'Yêu cầu lý do',
        description: 'Vui lòng chọn hoặc nhập ít nhất một lý do từ chối.',
      });
      return;
    }

    setSubmitting(true);
    try {
      if (action === 'approve') {
        const res = await htxApproveDriver(driver.id, services, internalNote);
        const warnings = Array.isArray(res.warnings) ? res.warnings.filter(Boolean) : [];
        toast({
          title: 'Đã duyệt tài xế',
          description:
            warnings.length > 0
              ? `${displayName} đã được duyệt. Lưu ý: ${warnings.join(' ')}`
              : `${displayName} đã được duyệt và có thể bắt đầu nhận chuyến.`,
        });
      } else {
        const reason = combineRejectReason(reasonValues, reasonNote);
        await htxRejectDriver(driver.id, reason, internalNote);
        toast({
          title: 'Đã từ chối hồ sơ tài xế',
          description: `${displayName} đã được chuyển sang trạng thái Từ chối để chỉnh sửa lại hồ sơ.`,
        });
      }
      onSuccess();
      onOpenChange(false);
    } catch (err: unknown) {
      toast({
        variant: 'destructive',
        title: `Không thể ${action === 'approve' ? 'duyệt' : 'từ chối'} tài xế`,
        description: err instanceof Error ? err.message : 'Vui lòng thử lại.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!submitting && !banSubmitting && !esignSubmitting) onOpenChange(next);
      }}
    >
      <DialogContent
        className="w-[95vw] max-w-2xl max-h-[90dvh] overflow-y-auto p-4 sm:p-6"
        aria-describedby={undefined}
      >
        <DialogHeader>
          <DialogTitle>Hồ sơ tài xế</DialogTitle>
        </DialogHeader>

        <div className="space-y-5">
          {/* Header cơ bản */}
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <Avatar className="h-14 w-14 shrink-0">
                {displayAvatar ? <AvatarImage src={getImageUrl(displayAvatar)} alt={displayName} /> : null}
                <AvatarFallback>{displayName.slice(0, 1).toUpperCase()}</AvatarFallback>
              </Avatar>
              <div className="min-w-0">
                <h3 className="text-lg font-bold truncate">{displayName}</h3>
                <p className="text-sm text-muted-foreground">{displayPhone}</p>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <HtxApprovalBadge driver={effective} />
                  {Boolean(effective.isLinkedDriver) && (
                    <Badge className="gap-1 bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-300">
                      <Handshake className="h-3 w-3" />
                      Tài xế liên kết
                    </Badge>
                  )}
                  {isBanned && (
                    <Badge variant="destructive" className="gap-1">
                      <Ban className="h-3 w-3" />
                      Đã khoá
                    </Badge>
                  )}
                  {!isBanned && !effective.isActive && (
                    <Badge variant="outline">Tạm dừng</Badge>
                  )}
                </div>
              </div>
            </div>
          </div>

          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-6 w-6 animate-spin text-primary" />
              <span>Đang tải hồ sơ & hình ảnh…</span>
            </div>
          ) : error ? (
            <div className="rounded-md border border-red-300 bg-red-50 dark:border-red-900/60 dark:bg-red-950/30 p-4 space-y-3">
              <div className="text-sm text-red-700 dark:text-red-400 font-medium">{error}</div>
              <Button variant="outline" size="sm" onClick={() => setReloadTick((n) => n + 1)}>
                Thử tải lại
              </Button>
            </div>
          ) : detail ? (
            <>
              {detail.isLinkedDriver && (
                <div className="rounded-md border border-indigo-200 bg-indigo-50 dark:border-indigo-900/60 dark:bg-indigo-950/30 p-3 flex items-start gap-2 text-sm text-indigo-900 dark:text-indigo-200">
                  <Building2 className="h-4 w-4 text-indigo-600 mt-0.5 shrink-0" />
                  <div>
                    <span className="font-semibold">HTX gốc (trên phù hiệu): </span>
                    <span>{detail.originalTransportCompanyName || 'Chưa khai báo'}</span>
                  </div>
                </div>
              )}

              {isBanned && (
                <div className="rounded-md border border-red-300 bg-red-50 dark:border-red-900/60 dark:bg-red-950/30 p-3 flex items-start gap-2 text-sm text-red-900 dark:text-red-200">
                  <Ban className="h-4 w-4 text-red-600 mt-0.5 shrink-0" />
                  <span>
                    {canUnban
                      ? 'Tài khoản này đang bị khoá bởi HTX (đã đăng xuất và ngừng nhận chuyến).'
                      : 'Tài khoản này đang bị quản trị viên hoặc hệ thống khoá — chỉ quản trị viên mới mở khoá được.'}
                  </span>
                </div>
              )}

              {approvalState === 'unsubmitted' && (
                <div className="rounded-md border border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/30 p-3 flex items-start gap-2 text-sm text-amber-900 dark:text-amber-200">
                  <AlertTriangle className="h-4 w-4 text-amber-600 mt-0.5 shrink-0" />
                  <span>Tài xế chưa nhấn nộp hồ sơ trên app. Bạn vẫn có thể kiểm tra trước thông tin đã tải lên.</span>
                </div>
              )}

              {approvalState !== 'approved' && detail.rejectionReason?.trim() && (
                <div className="rounded-md border border-red-300 bg-red-50 dark:border-red-900/60 dark:bg-red-950/30 p-3 flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 text-red-600 mt-0.5 shrink-0" />
                  <div className="flex-1 text-sm">
                    <div className="font-semibold text-red-700 dark:text-red-400">Lý do từ chối hiện tại</div>
                    <p className="mt-0.5 whitespace-pre-line text-red-900 dark:text-red-200">
                      {detail.rejectionReason}
                    </p>
                  </div>
                </div>
              )}

              {/* Thông tin xe & giấy tờ xe */}
              <div className="space-y-3 border-t pt-4">
                <h4 className="font-semibold text-sm">Phương tiện & Đăng ký xe</h4>
                {vr ? (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-0.5">
                      <Label className="text-xs text-muted-foreground">Biển số</Label>
                      <p className="text-sm font-medium">{vr.plateNumber || '—'}</p>
                    </div>
                    <div className="space-y-0.5">
                      <Label className="text-xs text-muted-foreground">Hãng / Dòng xe</Label>
                      <p className="text-sm font-medium">
                        {[vr.brand, vr.model].filter(Boolean).join(' ') || '—'}
                      </p>
                    </div>
                    <div className="space-y-0.5">
                      <Label className="text-xs text-muted-foreground">Màu sắc</Label>
                      <p className="text-sm font-medium">{(vr as any).color || '—'}</p>
                    </div>
                    <div className="space-y-0.5">
                      <Label className="text-xs text-muted-foreground">Số ghế (kể cả ghế lái)</Label>
                      <p className="text-sm font-medium">{vr.seats ? `${vr.seats} chỗ` : '—'}</p>
                    </div>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground italic">Chưa có thông tin đăng ký xe.</p>
                )}

                {regImages.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <Label className="text-xs text-muted-foreground">Ảnh đăng ký xe (Cà vẹt)</Label>
                    <ImageThumbList urls={regImages.map((img) => getImageUrl(img))} altPrefix="Đăng ký xe" />
                  </div>
                )}
                {inspImages.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <Label className="text-xs text-muted-foreground">Ảnh đăng kiểm xe</Label>
                    <ImageThumbList urls={inspImages.map((img) => getImageUrl(img))} altPrefix="Đăng kiểm" />
                  </div>
                )}
                {insImages.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <Label className="text-xs text-muted-foreground">Ảnh bảo hiểm xe</Label>
                    <ImageThumbList urls={insImages.map((img) => getImageUrl(img))} altPrefix="Bảo hiểm" />
                  </div>
                )}
                {vehImages.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <Label className="text-xs text-muted-foreground">Ảnh xe</Label>
                    <ImageThumbList urls={vehImages.map((img) => getImageUrl(img))} altPrefix="Ảnh xe" />
                  </div>
                )}
              </div>

              {/* Ảnh CCCD */}
              <div className="space-y-2 border-t pt-4">
                <h4 className="font-semibold text-sm">Ảnh CCCD</h4>
                {cccdImages.length > 0 ? (
                  <ImageThumbList urls={cccdImages.map((img) => getImageUrl(img))} altPrefix="CCCD" />
                ) : (
                  <p className="text-sm text-muted-foreground italic">Chưa có ảnh CCCD.</p>
                )}
              </div>

              {/* Ảnh Bằng lái */}
              <div className="space-y-2 border-t pt-4">
                <h4 className="font-semibold text-sm">Ảnh bằng lái</h4>
                {licenseImages.length > 0 ? (
                  <ImageThumbList urls={licenseImages.map((img) => getImageUrl(img))} altPrefix="Bằng lái" />
                ) : (
                  <p className="text-sm text-muted-foreground italic">Chưa có ảnh bằng lái.</p>
                )}
              </div>

              {/* Giấy xác nhận HTX (nếu tài đã tải lên) */}
              {htxConfirmImages.length > 0 && (
                <div className="space-y-2 border-t pt-4">
                  <h4 className="font-semibold text-sm">Ảnh xác nhận HTX</h4>
                  <ImageThumbList
                    urls={htxConfirmImages.map((img) => getImageUrl(img))}
                    altPrefix="Xác nhận HTX"
                  />
                </div>
              )}

              {/* Hợp đồng điện tử (2 bên: Tài xế & HTX) */}
              {(detail.isLinkedDriver || isCurrentElectronic) && (
                <div className="space-y-3 border-t pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <FileSignature className="h-4 w-4 text-emerald-600 shrink-0" />
                      <h4 className="font-semibold text-sm">Hợp đồng điện tử</h4>
                      {isElectronicApproved ? (
                        <Badge className="bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-400">
                          Hai bên đã ký ĐT
                        </Badge>
                      ) : isElectronicPending ? (
                        <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-400">
                          Chờ HTX ký ĐT
                        </Badge>
                      ) : isElectronicRejected ? (
                        <Badge variant="destructive">HĐ ĐT bị từ chối</Badge>
                      ) : (
                        <Badge variant="outline">Chưa ký điện tử</Badge>
                      )}
                    </div>
                    {isCurrentElectronic && detail.contractPdfSignedUrl && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 text-xs gap-1.5"
                        onClick={() =>
                          window.open(detail.contractPdfSignedUrl!, '_blank', 'noopener,noreferrer')
                        }
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Xem PDF hợp đồng
                      </Button>
                    )}
                  </div>

                  {isCurrentElectronic ? (
                    <div className="space-y-3">
                      <div className="text-xs text-muted-foreground space-y-0.5">
                        {detail.contractSignedAt && (
                          <div>
                            Tài xế đã ký điện tử lúc{' '}
                            <span className="font-medium text-foreground">
                              {formatVnDateTime(detail.contractSignedAt)}
                            </span>
                          </div>
                        )}
                        {isElectronicApproved && detail.htxApprovedAt && (
                          <div className="text-green-700 dark:text-green-400">
                            ✓ HTX đã ký hoàn tất lúc{' '}
                            <span className="font-medium">{formatVnDateTime(detail.htxApprovedAt)}</span>
                            {detail.htxSignatureInfo?.signerName
                              ? ` · Người ký: ${detail.htxSignatureInfo.signerName}`
                              : ''}
                          </div>
                        )}
                      </div>

                      {isElectronicRejected && detail.contractRejectionReason && (
                        <div className="rounded-md border border-red-300 bg-red-50 dark:border-red-900/60 dark:bg-red-950/30 p-3 text-xs text-red-900 dark:text-red-200">
                          <span className="font-semibold">Lý do từ chối hợp đồng: </span>
                          {detail.contractRejectionReason}
                        </div>
                      )}

                      {detail.contractSignatureSignedUrl && (
                        <div className="rounded-md border p-2.5 space-y-1 bg-muted/20">
                          <div className="text-[11px] font-medium text-muted-foreground">
                            Chữ ký tay của tài xế:
                          </div>
                          <div className="h-20 bg-white rounded border flex items-center justify-center p-1">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={detail.contractSignatureSignedUrl}
                              alt="Chữ ký tài xế"
                              className="max-h-full max-w-full object-contain"
                            />
                          </div>
                        </div>
                      )}

                      {/* Khu vực HTX ký điện tử & duyệt 1 bước */}
                      {canHtxESign && (
                        <div className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/40 dark:bg-emerald-950/20 p-3.5 space-y-3">
                          <div className="flex items-center gap-2 text-sm font-semibold text-emerald-800 dark:text-emerald-300">
                            <ShieldCheck className="h-4 w-4 shrink-0" />
                            Ký điện tử đại diện HTX
                          </div>

                          <div className="space-y-1.5">
                            <Label htmlFor="htx-esign-signer-name" className="text-xs">
                              Họ tên người đại diện HTX ký:
                            </Label>
                            <Input
                              id="htx-esign-signer-name"
                              value={esignSignerName}
                              onChange={(e) => {
                                setEsignSignerTouched(true);
                                setEsignSignerName(e.target.value);
                              }}
                              placeholder="VD: Nguyễn Văn A (Chủ nhiệm HTX)"
                              disabled={esignSubmitting}
                              className="bg-white dark:bg-zinc-900 h-9 text-sm"
                            />
                          </div>

                          <div className="space-y-2">
                            <Label className="text-xs">Chọn chữ ký của HTX:</Label>
                            <div className="flex flex-wrap gap-2">
                              <Button
                                type="button"
                                size="sm"
                                variant={esignMode === 'saved' ? 'default' : 'outline'}
                                className="h-8 text-xs gap-1.5"
                                disabled={!hasSavedHtxSig || esignSubmitting}
                                onClick={() => {
                                  setEsignModeTouched(true);
                                  setEsignHasDrawn(false);
                                  setEsignMode('saved');
                                }}
                              >
                                <ShieldCheck className="h-3.5 w-3.5" />
                                Dùng chữ ký đã lưu
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant={esignMode === 'draw' ? 'default' : 'outline'}
                                className="h-8 text-xs gap-1.5"
                                disabled={esignSubmitting}
                                onClick={() => {
                                  setEsignModeTouched(true);
                                  setEsignHasDrawn(false);
                                  setEsignMode('draw');
                                }}
                              >
                                <PenLine className="h-3.5 w-3.5" />
                                Vẽ chữ ký trực tiếp
                              </Button>
                            </div>

                            {esignMode === 'saved' && hasSavedHtxSig ? (
                              <div className="h-20 bg-white rounded border flex items-center justify-center p-1.5">
                                {company?.htxSignatureSignedUrl ? (
                                  /* eslint-disable-next-line @next/next/no-img-element */
                                  <img
                                    src={company.htxSignatureSignedUrl}
                                    alt="Chữ ký HTX đã lưu"
                                    className="max-h-full max-w-full object-contain"
                                  />
                                ) : (
                                  <span className="text-xs text-slate-500">
                                    Sử dụng chữ ký HTX đã lưu trên hệ thống
                                  </span>
                                )}
                              </div>
                            ) : (
                              <div className="space-y-2">
                                <SignaturePad
                                  ref={esignPadRef}
                                  disabled={esignSubmitting}
                                  onChange={setEsignHasDrawn}
                                  height={140}
                                  ariaLabel="Khung vẽ chữ ký đại diện HTX"
                                  hint="Vẽ chữ ký đại diện HTX tại đây"
                                />
                                <div className="flex items-center space-x-2">
                                  <Checkbox
                                    id="htx-esign-save-default"
                                    checked={esignSaveAsDefault}
                                    disabled={esignSubmitting}
                                    onCheckedChange={(c) => setEsignSaveAsDefault(c === true)}
                                  />
                                  <Label
                                    htmlFor="htx-esign-save-default"
                                    className="text-xs font-normal cursor-pointer"
                                  >
                                    Lưu chữ ký này làm chữ ký mặc định của HTX cho các lần sau
                                  </Label>
                                </div>
                              </div>
                            )}
                          </div>

                          {hasSavedHtxStamp && (
                            <div className="flex items-center justify-between gap-2 rounded-md border bg-white/80 dark:bg-zinc-900/60 p-2">
                              <div className="flex items-center space-x-2">
                                <Checkbox
                                  id="htx-esign-use-stamp"
                                  checked={esignUseSavedStamp}
                                  disabled={esignSubmitting}
                                  onCheckedChange={(c) => {
                                    setEsignStampTouched(true);
                                    setEsignUseSavedStamp(c === true);
                                  }}
                                />
                                <Label
                                  htmlFor="htx-esign-use-stamp"
                                  className="text-xs font-normal cursor-pointer"
                                >
                                  Đính kèm con dấu đỏ đã lưu của HTX vào PDF
                                </Label>
                              </div>
                              {company?.htxStampSignedUrl && (
                                /* eslint-disable-next-line @next/next/no-img-element */
                                <img
                                  src={company.htxStampSignedUrl}
                                  alt="Con dấu đỏ HTX"
                                  className="h-9 w-9 object-contain bg-white rounded border p-0.5 shrink-0"
                                />
                              )}
                            </div>
                          )}

                          {approvalState !== 'approved' && (
                            <div className="space-y-2 border-t border-emerald-200/70 dark:border-emerald-900/60 pt-2.5">
                              <Label className="text-xs">Dịch vụ kích hoạt khi bấm "Ký điện tử & Duyệt tài xế":</Label>
                              <div className="flex flex-wrap gap-3">
                                {SERVICE_OPTIONS.map((service) => (
                                  <div key={service.value} className="flex items-center space-x-1.5">
                                    <Checkbox
                                      id={`htx-esign-svc-${service.value}`}
                                      checked={services.includes(service.value)}
                                      disabled={esignSubmitting}
                                      onCheckedChange={(checked) => {
                                        if (checked) {
                                          setServices((prev) =>
                                            prev.includes(service.value) ? prev : [...prev, service.value],
                                          );
                                        } else {
                                          setServices((prev) => prev.filter((s) => s !== service.value));
                                        }
                                      }}
                                    />
                                    <Label
                                      htmlFor={`htx-esign-svc-${service.value}`}
                                      className="text-xs font-normal cursor-pointer"
                                    >
                                      {service.label}
                                    </Label>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          <div className="flex items-start space-x-2">
                            <Checkbox
                              id="htx-esign-agree"
                              checked={esignAgreed}
                              disabled={esignSubmitting}
                              onCheckedChange={(c) => setEsignAgreed(c === true)}
                            />
                            <Label
                              htmlFor="htx-esign-agree"
                              className="text-xs leading-relaxed font-normal cursor-pointer"
                            >
                              Tôi đại diện HTX xác nhận đã kiểm tra hồ sơ tài xế và đồng ý ký điện tử hoàn tất hợp đồng hợp tác này.
                            </Label>
                          </div>

                          {!esignRejectOpen ? (
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                              {approvalState !== 'approved' ? (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  className="text-destructive hover:text-destructive hover:bg-destructive/10 h-8 text-xs"
                                  disabled={esignSubmitting}
                                  onClick={() => setEsignRejectOpen(true)}
                                >
                                  Từ chối hợp đồng
                                </Button>
                              ) : (
                                <span />
                              )}
                              <div className="flex flex-wrap items-center gap-2">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="h-8 text-xs border-emerald-600 text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300"
                                  disabled={
                                    esignSubmitting ||
                                    !esignAgreed ||
                                    (esignMode === 'draw' && !esignHasDrawn) ||
                                    (esignMode === 'saved' && !hasSavedHtxSig)
                                  }
                                  onClick={() => void handleHtxESign(false)}
                                >
                                  {esignSubmitting && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                                  Chỉ ký điện tử
                                </Button>
                                {approvalState !== 'approved' && (
                                  <Button
                                    type="button"
                                    size="sm"
                                    className="h-8 text-xs bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
                                    disabled={
                                      esignSubmitting ||
                                      !esignAgreed ||
                                      services.length === 0 ||
                                      (esignMode === 'draw' && !esignHasDrawn) ||
                                      (esignMode === 'saved' && !hasSavedHtxSig)
                                    }
                                    onClick={() => void handleHtxESign(true)}
                                  >
                                    {esignSubmitting ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                      <CheckCircle2 className="h-3.5 w-3.5" />
                                    )}
                                    Ký điện tử & Duyệt tài xế
                                  </Button>
                                )}
                              </div>
                            </div>
                          ) : (
                            <div className="rounded-md border border-rose-300 bg-rose-50/70 dark:border-rose-900 dark:bg-rose-950/30 p-3 space-y-2">
                              <Label htmlFor="htx-esign-reject-reason" className="text-xs font-semibold text-rose-800 dark:text-rose-300">
                                Lý do yêu cầu tài xế ký lại hợp đồng (không từ chối hồ sơ CCCD/GPLX):
                              </Label>
                              <Textarea
                                id="htx-esign-reject-reason"
                                value={esignRejectReason}
                                onChange={(e) => setEsignRejectReason(e.target.value)}
                                placeholder="VD: Chữ ký mờ / thiếu nét, vui lòng ký lại rõ hơn..."
                                rows={2}
                                disabled={esignSubmitting}
                                className="bg-white dark:bg-zinc-900 text-xs"
                              />
                              <div className="flex justify-end gap-2">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  className="h-7 text-xs"
                                  disabled={esignSubmitting}
                                  onClick={() => {
                                    setEsignRejectOpen(false);
                                    setEsignRejectReason('');
                                  }}
                                >
                                  Huỷ
                                </Button>
                                <Button
                                  type="button"
                                  variant="destructive"
                                  size="sm"
                                  className="h-7 text-xs"
                                  disabled={esignSubmitting || !esignRejectReason.trim()}
                                  onClick={() => void handleRejectElectronicContract()}
                                >
                                  {esignSubmitting && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                                  Xác nhận từ chối HĐ
                                </Button>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Tài xế chưa ký điện tử trên link web. Bạn có thể gửi link nộp/ký hợp đồng cho tài xế hoặc tải ảnh/PDF bản giấy bên dưới.
                    </p>
                  )}
                </div>
              )}

              {/* Hợp đồng liên kết bản giấy / ảnh scan (giữ song song) */}
              {detail.isLinkedDriver && (
                <div className="space-y-3 border-t pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <h4 className="font-semibold text-sm">Hợp đồng bản giấy / ảnh scan</h4>
                      {linkedContractFiles.length > 0 ? (
                        <Badge className="bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-400">
                          Đã nộp ({linkedContractFiles.length} tệp)
                        </Badge>
                      ) : isElectronicApproved ? (
                        <Badge variant="outline">Đã dùng HĐ điện tử</Badge>
                      ) : (
                        <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-400">
                          Chưa nộp bản scan
                        </Badge>
                      )}
                    </div>
                    <input
                      ref={contractFileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,application/pdf,.pdf,.jpg,.jpeg,.png,.webp"
                      multiple
                      className="hidden"
                      onChange={handleUploadLinkedContractFiles}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 text-xs gap-1.5"
                      disabled={uploadingContract}
                      onClick={() => contractFileInputRef.current?.click()}
                    >
                      {uploadingContract ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" />
                      )}
                      {linkedContractFiles.length > 0 ? 'Tải thêm ảnh / PDF' : 'Tải hợp đồng lên'}
                    </Button>
                  </div>

                  {!hasLinkedContract && !isElectronicPending && approvalState !== 'approved' && (
                    <div className="rounded-md border border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/30 p-3 flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200">
                      <AlertTriangle className="h-4 w-4 text-amber-600 mt-0.5 shrink-0" />
                      <span>
                        Tài xế liên kết cần ký điện tử hoàn tất hoặc tải hợp đồng bản giấy lên trước khi duyệt tài khoản. Bạn có thể gửi link cho tài xế hoặc tải hộ ảnh/PDF ngay tại đây.
                      </span>
                    </div>
                  )}

                  {detail.linkedContractUploadedAt && (
                    <p className="text-xs text-muted-foreground">
                      Tải lên lúc{' '}
                      {new Date(detail.linkedContractUploadedAt).toLocaleString('vi-VN')}
                      {detail.linkedContractUploadedBy
                        ? ` · Nguồn: ${
                            detail.linkedContractUploadedBy === 'DRIVER'
                              ? 'Tài xế tự nộp'
                              : detail.linkedContractUploadedBy === 'HTX'
                                ? 'Chủ HTX tải lên'
                                : 'Admin tải lên'
                          }`
                        : ''}
                    </p>
                  )}

                  {linkedImageFiles.length > 0 && (
                    <div className="space-y-1.5">
                      <ImageThumbList
                        urls={linkedImageFiles.map((k) => getImageUrl(k))}
                        altPrefix="Hợp đồng đã ký"
                      />
                    </div>
                  )}

                  {linkedPdfFiles.length > 0 && (
                    <div className="space-y-2">
                      {linkedPdfFiles.map((key, idx) => (
                        <div
                          key={key}
                          className="flex items-center justify-between gap-2 rounded-md border bg-muted/30 px-3 py-2 text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <FileText className="h-4 w-4 text-primary shrink-0" />
                            <span className="truncate font-medium">
                              Hợp đồng PDF #{idx + 1}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 px-2 text-xs gap-1"
                              onClick={() => window.open(getImageUrl(key), '_blank')}
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                              Xem PDF
                            </Button>
                            {approvalState !== 'approved' && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7 text-destructive hover:text-destructive"
                                disabled={deletingContractKey === key}
                                onClick={() => void handleDeleteLinkedContractFile(key)}
                                title="Xoá tệp này"
                              >
                                {deletingContractKey === key ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Trash2 className="h-3.5 w-3.5" />
                                )}
                              </Button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {linkedImageFiles.length > 0 && approvalState !== 'approved' && (
                    <div className="flex flex-wrap gap-1.5">
                      {linkedImageFiles.map((key, idx) => (
                        <Button
                          key={key}
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-6 px-2 text-[11px] text-destructive hover:text-destructive gap-1"
                          disabled={deletingContractKey === key}
                          onClick={() => void handleDeleteLinkedContractFile(key)}
                        >
                          <Trash2 className="h-3 w-3" />
                          Xoá ảnh #{idx + 1}
                        </Button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Dịch vụ */}
              <div className="space-y-2 border-t pt-4">
                <h4 className="font-semibold text-sm">Dịch vụ được phép</h4>
                <div className="flex flex-wrap gap-2">
                  {(detail.enabledServices ?? []).length === 0 ? (
                    <p className="text-sm text-muted-foreground italic">Chưa bật dịch vụ nào.</p>
                  ) : (
                    detail.enabledServices!.map((s) => (
                      <Badge key={s} variant="outline">
                        {SERVICE_LABEL[s] ?? s}
                      </Badge>
                    ))
                  )}
                </div>
              </div>

              {/* Hành động duyệt / từ chối / khoá tài khoản */}
              <div className="border-t pt-4">
                {action === null && (
                  <div className="flex flex-wrap justify-between gap-2">
                    <div className="flex flex-wrap gap-2">
                      {!isBanned ? (
                        <Button
                          variant="outline"
                          className="border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
                          onClick={() => setBanConfirmOpen(true)}
                        >
                          <Ban className="mr-2 h-4 w-4" />
                          Khoá tài khoản
                        </Button>
                      ) : canUnban ? (
                        <Button
                          variant="outline"
                          onClick={() => setUnbanConfirmOpen(true)}
                        >
                          <LockOpen className="mr-2 h-4 w-4" />
                          Mở khoá
                        </Button>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap justify-end gap-2">
                      {approvalState !== 'rejected' && !isBanned && (
                        <Button
                          variant="outline"
                          className="text-destructive hover:text-destructive"
                          onClick={() => setAction('reject')}
                        >
                          <XCircle className="mr-2 h-4 w-4" />
                          Từ chối
                        </Button>
                      )}
                      {approvalState !== 'approved' && !isBanned && (
                        <Button
                          className="bg-green-600 hover:bg-green-700 text-white"
                          disabled={approveBlockedByContract}
                          title={
                            approveBlockedByContract
                              ? 'Cần có hợp đồng đã ký được tải lên trước khi duyệt tài xế liên kết'
                              : undefined
                          }
                          onClick={() => setAction('approve')}
                        >
                          <CheckCircle2 className="mr-2 h-4 w-4" />
                          {approveBlockedByContract ? 'Chưa có HĐ — không thể duyệt' : 'Duyệt tài xế'}
                        </Button>
                      )}
                    </div>
                  </div>
                )}

                {action === 'approve' && (
                  <div className="space-y-3">
                    <Label>Loại dịch vụ được phép</Label>
                    <div className="flex flex-col gap-2">
                      {SERVICE_OPTIONS.map((service) => (
                        <div key={service.value} className="flex items-center space-x-2">
                          <Checkbox
                            id={`htx-approve-${service.value}`}
                            checked={services.includes(service.value)}
                            disabled={submitting}
                            onCheckedChange={(checked) => {
                              if (checked) {
                                setServices((prev) =>
                                  prev.includes(service.value) ? prev : [...prev, service.value],
                                );
                              } else {
                                setServices((prev) => prev.filter((s) => s !== service.value));
                              }
                            }}
                          />
                          <Label
                            htmlFor={`htx-approve-${service.value}`}
                            className="text-sm font-normal cursor-pointer"
                          >
                            {service.label}
                          </Label>
                        </div>
                      ))}
                    </div>
                    <div className="space-y-1.5">
                      <label
                        htmlFor="htx-approve-note"
                        className="text-xs font-medium text-muted-foreground"
                      >
                        Ghi chú nội bộ (tuỳ chọn — không hiện cho tài xế)
                      </label>
                      <Textarea
                        id="htx-approve-note"
                        value={internalNote}
                        onChange={(e) => setInternalNote(e.target.value)}
                        placeholder="Ghi chú kiểm duyệt HTX…"
                        rows={2}
                        disabled={submitting}
                      />
                    </div>
                    <div className="flex justify-end gap-2 pt-1">
                      <Button
                        variant="ghost"
                        disabled={submitting}
                        onClick={() => resetActionState(detail.enabledServices)}
                      >
                        Huỷ
                      </Button>
                      <Button
                        className="bg-green-600 hover:bg-green-700 text-white"
                        disabled={submitting || services.length === 0}
                        onClick={handleSubmitAction}
                      >
                        {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                        Xác nhận duyệt
                      </Button>
                    </div>
                  </div>
                )}

                {action === 'reject' && (
                  <div className="space-y-3">
                    <RejectReasonPicker
                      selectedValues={reasonValues}
                      onSelectedValuesChange={setReasonValues}
                      note={reasonNote}
                      onNoteChange={setReasonNote}
                      disabled={submitting}
                    />
                    <div className="space-y-1.5">
                      <label
                        htmlFor="htx-reject-note"
                        className="text-xs font-medium text-muted-foreground"
                      >
                        Ghi chú nội bộ (tuỳ chọn — không hiện cho tài xế)
                      </label>
                      <Textarea
                        id="htx-reject-note"
                        value={internalNote}
                        onChange={(e) => setInternalNote(e.target.value)}
                        placeholder="Ghi chú nội bộ…"
                        rows={2}
                        disabled={submitting}
                      />
                    </div>
                    <div className="flex justify-end gap-2 pt-1">
                      <Button
                        variant="ghost"
                        disabled={submitting}
                        onClick={() => resetActionState(detail.enabledServices)}
                      >
                        Huỷ
                      </Button>
                      <Button
                        variant="destructive"
                        disabled={submitting || (reasonValues.length === 0 && !reasonNote.trim())}
                        onClick={handleSubmitAction}
                      >
                        {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                        Xác nhận từ chối
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>

    <HtxBanConfirmDialog
      open={banConfirmOpen}
      driverName={displayName}
      reason={banReason}
      onReasonChange={setBanReason}
      note={banNote}
      onNoteChange={setBanNote}
      submitting={banSubmitting}
      idPrefix="htx-detail"
      onCancel={() => {
        setBanConfirmOpen(false);
        setBanReason('');
        setBanNote('');
      }}
      onConfirm={() => void handleConfirmBan()}
    />

    <HtxUnbanConfirmDialog
      open={unbanConfirmOpen}
      driverName={displayName}
      note={unbanNote}
      onNoteChange={setUnbanNote}
      submitting={banSubmitting}
      idPrefix="htx-detail"
      onCancel={() => {
        setUnbanConfirmOpen(false);
        setUnbanNote('');
      }}
      onConfirm={() => void handleConfirmUnban()}
    />
    </>
  );
}
