'use client';

import React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/hooks/use-toast';
import {
  htxCompleteUsbTokenSign,
  htxDownloadUnsignedContractPdf,
  htxPrepareUsbTokenSign,
  htxRejectDriverESign,
  htxSetDriverContractNumber,
  htxUploadUsbSignedPdf,
  type HtxDriverDetail,
  type HtxSignatureInfo,
  type HtxUsbSignDriverResponse,
  type HtxUsbTokenInfo,
} from '@/lib/api';
import {
  checkVigoSignerHealth,
  isTaxCodeMismatchClient,
  listVigoSignerCertificates,
  signCmsWithVigoSigner,
  VIGO_SIGNER_WINDOWS_DOWNLOAD_URL,
  type VigoSignerCertificate,
  type VigoSignerHealth,
} from '@/lib/vigo-signer-client';
import type { TransportCompany } from '@/lib/types';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileCheck2,
  Hash,
  KeyRound,
  Loader2,
  RefreshCw,
  Save,
  ShieldCheck,
  Upload,
  Usb,
} from 'lucide-react';

const SERVICE_OPTIONS = [
  { value: 'RIDE', label: 'Chở khách (Taxi)' },
  { value: 'CARPOOL', label: 'Đi chung' },
  { value: 'DELIVERY', label: 'Giao hàng' },
] as const;

function formatVnDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function formatVnDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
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

export function HtxContractNumberBox({
  driverId,
  contractNumber,
  locked = false,
  isBanned = false,
  idPrefix = 'htx-contract-no',
  onSaved,
}: {
  driverId: string;
  contractNumber?: string | null;
  locked?: boolean;
  isBanned?: boolean;
  idPrefix?: string;
  onSaved: (updated: HtxDriverDetail) => void;
}) {
  const { toast } = useToast();
  const savedVal = (contractNumber ?? '').trim();
  const [value, setValue] = React.useState(savedVal);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    setValue((contractNumber ?? '').trim());
  }, [driverId, contractNumber]);

  const trimmed = value.trim();
  const isDirty = trimmed !== savedVal;

  const handleSave = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!trimmed) {
      toast({
        variant: 'destructive',
        title: 'Thiếu số hợp đồng',
        description: 'Vui lòng nhập số hợp đồng trước khi lưu.',
      });
      return;
    }
    setSaving(true);
    try {
      const updated = await htxSetDriverContractNumber(driverId, trimmed);
      toast({
        title: 'Đã lưu số hợp đồng',
        description: `Số hợp đồng "${updated.contractNumber ?? trimmed}" đã được gắn cho tài xế.`,
      });
      onSaved(updated);
    } catch (err: unknown) {
      toast({
        variant: 'destructive',
        title: 'Không thể lưu số hợp đồng',
        description: err instanceof Error ? err.message : 'Vui lòng thử lại.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-md border border-slate-200 dark:border-zinc-800 bg-muted/30 p-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label
          htmlFor={`${idPrefix}-input`}
          className="text-xs font-semibold flex items-center gap-1.5"
        >
          <Hash className="h-3.5 w-3.5 text-primary shrink-0" />
          Số hợp đồng HTX cấp
        </Label>
        {savedVal ? (
          <Badge className="bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300 text-[11px] font-mono">
            {savedVal}
          </Badge>
        ) : (
          <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 text-[11px]">
            Chưa cấp số HĐ
          </Badge>
        )}
      </div>

      {locked ? (
        <div className="text-xs text-muted-foreground">
          Số hợp đồng:{' '}
          <span className="font-semibold text-foreground">{savedVal || '—'}</span> · Đã niêm phong trên bản PDF ký số (không thể chỉnh sửa).
        </div>
      ) : isBanned ? (
        <div className="text-xs text-muted-foreground">
          Số hợp đồng hiện tại:{' '}
          <span className="font-semibold text-foreground">{savedVal || 'Chưa cấp'}</span>.
        </div>
      ) : (
        <form onSubmit={(e) => void handleSave(e)} className="space-y-1.5">
          <div className="flex flex-col sm:flex-row gap-2">
            <Input
              id={`${idPrefix}-input`}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              maxLength={80}
              placeholder="VD: 01/2026/HĐHT-AM"
              disabled={saving}
              className="h-8 text-sm bg-white dark:bg-zinc-900 flex-1"
            />
            <Button
              type="submit"
              size="sm"
              variant={savedVal && !isDirty ? 'outline' : 'default'}
              className="h-8 text-xs gap-1.5 shrink-0"
              disabled={saving || !trimmed || (Boolean(savedVal) && !isDirty)}
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              {savedVal ? 'Cập nhật số HĐ' : 'Lưu số HĐ'}
            </Button>
          </div>
          <p className="text-[11px] text-muted-foreground leading-relaxed">
            Cấp số hợp đồng sau khi tài xế liên hệ cung cấp thông tin. Tài xế chỉ có thể ký điện tử trên link web sau khi HTX đã lưu số hợp đồng.
          </p>
        </form>
      )}
    </div>
  );
}

export function HtxUsbSignatureVerifiedCard({
  htxApprovedAt,
  htxSignatureInfo,
}: {
  htxApprovedAt?: string | null;
  htxSignatureInfo?: HtxSignatureInfo | null;
}) {
  const usb: HtxUsbTokenInfo | null | undefined = htxSignatureInfo?.usbToken;
  const contractNo = htxSignatureInfo?.contractNumber;
  if (!usb) {
    return (
      <div className="rounded-lg border p-3 bg-green-50/50 dark:bg-green-950/20 border-green-200 dark:border-green-900 text-xs text-green-800 dark:text-green-300 space-y-0.5">
        <div className="font-semibold flex items-center gap-1.5">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          HTX đã ký hoàn tất hợp đồng{contractNo ? ` · Số: ${contractNo}` : ''}
        </div>
        {htxApprovedAt && (
          <div>
            Thời gian: <span className="font-medium">{formatVnDateTime(htxApprovedAt)}</span>
            {htxSignatureInfo?.signerName ? ` · Người ký: ${htxSignatureInfo.signerName}` : ''}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 p-3 space-y-1.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-semibold text-emerald-800 dark:text-emerald-300">
          <ShieldCheck className="h-4 w-4 shrink-0" />
          Chữ ký số USB Token đã xác thực mật mã (PAdES)
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {contractNo && (
            <Badge variant="outline" className="text-[10px] h-5 bg-white/80 dark:bg-zinc-900 font-mono">
              Số HĐ: {contractNo}
            </Badge>
          )}
          {usb.taxCodeMatch === 'MATCHED' && (
            <Badge className="bg-emerald-600 text-white text-[10px] h-5">Khớp MST HTX</Badge>
          )}
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-emerald-950 dark:text-emerald-100">
        <div>
          <span className="text-muted-foreground">Chủ thể ký số: </span>
          <span className="font-medium">{usb.subjectCn || htxSignatureInfo?.signerName || '—'}</span>
        </div>
        <div>
          <span className="text-muted-foreground">Mã số thuế (MST): </span>
          <span className="font-medium tabular-nums">{usb.taxCode || 'Không ghi trên chứng thư'}</span>
        </div>
        <div>
          <span className="text-muted-foreground">Tổ chức chứng thực (CA): </span>
          <span className="font-medium">{usb.issuerCn || '—'}</span>
        </div>
        <div>
          <span className="text-muted-foreground">Thời gian ký: </span>
          <span className="font-medium tabular-nums">
            {formatVnDateTime(usb.signingTime || htxApprovedAt)}
          </span>
        </div>
        {usb.serialNumber && (
          <div className="sm:col-span-2 truncate">
            <span className="text-muted-foreground">Số serial chứng thư: </span>
            <span className="font-mono text-[11px]">{usb.serialNumber}</span>
          </div>
        )}
        {(usb.validTo || usb.digestAlgorithm) && (
          <div className="sm:col-span-2 text-[11px] text-muted-foreground">
            {usb.validTo ? `Hiệu lực chứng thư đến ${formatVnDate(usb.validTo)}` : ''}
            {usb.validTo && usb.digestAlgorithm ? ' · ' : ''}
            {usb.digestAlgorithm ? `Thuật toán: ${usb.digestAlgorithm}` : ''}
            {usb.mode === 'USB_PDF_UPLOAD'
              ? ' · Phương thức: Tải PDF đã ký USB Token'
              : ' · Phương thức: Ký trực tiếp Vigo Signer'}
          </div>
        )}
      </div>
    </div>
  );
}

export interface HtxUsbTokenSignPanelProps {
  driverId: string;
  driverDisplayName: string;
  company?: TransportCompany | null;
  contractNumber?: string | null;
  showApproveOption?: boolean;
  canReject?: boolean;
  services?: string[];
  onServicesChange?: (next: string[]) => void;
  internalNote?: string;
  idPrefix?: string;
  onBusyChange?: (busy: boolean) => void;
  onSigned: (result: HtxUsbSignDriverResponse, approveAfterSign: boolean) => void;
  onRejected?: (updated: HtxDriverDetail) => void;
}

export function HtxUsbTokenSignPanel({
  driverId,
  driverDisplayName,
  company,
  contractNumber,
  showApproveOption = false,
  canReject = true,
  services = ['RIDE', 'CARPOOL', 'DELIVERY'],
  onServicesChange,
  internalNote = '',
  idPrefix = 'htx-usb',
  onBusyChange,
  onSigned,
  onRejected,
}: HtxUsbTokenSignPanelProps) {
  const { toast } = useToast();

  const [mode, setMode] = React.useState<'agent' | 'upload'>('agent');
  const [agentChecking, setAgentChecking] = React.useState(true);
  const [agentHealth, setAgentHealth] = React.useState<VigoSignerHealth | null>(null);
  const [certificates, setCertificates] = React.useState<VigoSignerCertificate[]>([]);
  const [certLoadError, setCertLoadError] = React.useState<string | null>(null);
  const [selectedThumbprint, setSelectedThumbprint] = React.useState<string>('');

  const [signerName, setSignerName] = React.useState('');
  const [signerTouched, setSignerTouched] = React.useState(false);
  const [agreed, setAgreed] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [progressLabel, setProgressLabel] = React.useState<string | null>(null);

  // Luồng B: Tải PDF chưa ký → Upload PDF đã ký số bằng Foxit / Adobe / phần mềm CA
  const [downloadingUnsigned, setDownloadingUnsigned] = React.useState(false);
  const [signedPdfFile, setSignedPdfFile] = React.useState<File | null>(null);
  const signedPdfInputRef = React.useRef<HTMLInputElement | null>(null);

  // Từ chối hợp đồng điện tử
  const [rejectOpen, setRejectOpen] = React.useState(false);
  const [rejectReason, setRejectReason] = React.useState('');

  React.useEffect(() => {
    onBusyChange?.(submitting || downloadingUnsigned);
  }, [submitting, downloadingUnsigned, onBusyChange]);

  const pickBestCertificate = React.useCallback(
    (certs: VigoSignerCertificate[]) => {
      if (certs.length === 0) return '';
      const validMatched = certs.find(
        (c) =>
          !c.isExpired &&
          !c.isNotYetValid &&
          c.taxCode &&
          !isTaxCodeMismatchClient(c.taxCode, company?.taxCode),
      );
      if (validMatched) return validMatched.thumbprint;
      const firstValid = certs.find((c) => !c.isExpired && !c.isNotYetValid);
      return (firstValid ?? certs[0]).thumbprint;
    },
    [company?.taxCode],
  );

  const probeAgentAndCerts = React.useCallback(async () => {
    setAgentChecking(true);
    setCertLoadError(null);
    try {
      const health = await checkVigoSignerHealth();
      setAgentHealth(health);
      if (!health) {
        setCertificates([]);
        setSelectedThumbprint('');
        return;
      }
      const certs = await listVigoSignerCertificates();
      setCertificates(certs);
      setSelectedThumbprint((prev) =>
        prev && certs.some((c) => c.thumbprint === prev) ? prev : pickBestCertificate(certs),
      );
    } catch (err: unknown) {
      setCertLoadError(
        err instanceof Error ? err.message : 'Không đọc được chứng thư số từ USB Token.',
      );
    } finally {
      setAgentChecking(false);
    }
  }, [pickBestCertificate]);

  React.useEffect(() => {
    setSignerName(company?.ownerName ?? '');
    setSignerTouched(false);
    setAgreed(false);
    setSignedPdfFile(null);
    setRejectOpen(false);
    setRejectReason('');
    void probeAgentAndCerts();
  }, [driverId, company?.ownerName, probeAgentAndCerts]);

  const selectedCert = React.useMemo(
    () => certificates.find((c) => c.thumbprint === selectedThumbprint) ?? null,
    [certificates, selectedThumbprint],
  );

  const selectedCertMismatch = selectedCert
    ? isTaxCodeMismatchClient(selectedCert.taxCode, company?.taxCode)
    : false;
  const selectedCertInvalidDate = Boolean(
    selectedCert && (selectedCert.isExpired || selectedCert.isNotYetValid),
  );

  const effectiveContractNumber = (contractNumber ?? '').trim();
  const hasContractNumber = effectiveContractNumber.length > 0;

  const canSignViaAgent =
    mode === 'agent' &&
    hasContractNumber &&
    Boolean(agentHealth) &&
    Boolean(selectedCert) &&
    !selectedCertMismatch &&
    !selectedCertInvalidDate &&
    agreed &&
    !submitting;

  const canSignViaUpload =
    mode === 'upload' && hasContractNumber && Boolean(signedPdfFile) && agreed && !submitting;

  const handleDownloadUnsignedPdf = async () => {
    if (!hasContractNumber) {
      toast({
        variant: 'destructive',
        title: 'Chưa có số hợp đồng',
        description: 'Vui lòng nhập và lưu Số hợp đồng ở mục trên trước khi tải PDF.',
      });
      return;
    }
    setDownloadingUnsigned(true);
    try {
      const { blob, filename } = await htxDownloadUnsignedContractPdf(
        driverId,
        effectiveContractNumber,
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      toast({
        title: 'Đã tải tệp PDF hợp đồng chưa ký',
        description:
          'Mở tệp bằng Foxit / Adobe Acrobat hoặc phần mềm USB Token để ký số, sau đó tải tệp đã ký lên bước 2.',
      });
    } catch (err: unknown) {
      toast({
        variant: 'destructive',
        title: 'Không thể tải PDF hợp đồng',
        description: err instanceof Error ? err.message : 'Vui lòng thử lại.',
      });
    } finally {
      setDownloadingUnsigned(false);
    }
  };

  const handleUsbSign = async (approveAfterSign: boolean) => {
    if (!hasContractNumber) {
      toast({
        variant: 'destructive',
        title: 'Chưa có số hợp đồng',
        description: 'Vui lòng nhập và lưu Số hợp đồng ở mục trên trước khi ký số bằng USB Token.',
      });
      return;
    }
    if (!agreed) {
      toast({
        variant: 'destructive',
        title: 'Chưa xác nhận',
        description: 'Vui lòng tích chọn xác nhận kiểm tra hồ sơ trước khi ký số.',
      });
      return;
    }
    if (approveAfterSign && services.length === 0) {
      toast({
        variant: 'destructive',
        title: 'Yêu cầu dịch vụ',
        description: 'Vui lòng chọn ít nhất một dịch vụ được phép khi ký số kèm duyệt tài xế.',
      });
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'agent') {
        if (!selectedCert) {
          toast({
            variant: 'destructive',
            title: 'Chưa chọn chứng thư số',
            description: 'Vui lòng cắm USB Token và chọn chứng thư số của HTX.',
          });
          return;
        }
        if (selectedCertMismatch) {
          toast({
            variant: 'destructive',
            title: 'Sai Mã số thuế USB Token',
            description: `USB Token đang chọn có MST ${selectedCert.taxCode}, không khớp MST HTX (${company?.taxCode}).`,
          });
          return;
        }
        if (selectedCertInvalidDate) {
          toast({
            variant: 'destructive',
            title: 'Chứng thư số hết hạn',
            description: 'Chứng thư số trên USB Token đã hết hạn hoặc chưa tới ngày hiệu lực.',
          });
          return;
        }

        setProgressLabel('Bước 1/3: Đang chuẩn bị hợp đồng PDF chuẩn PAdES...');
        const prepared = await htxPrepareUsbTokenSign(driverId, {
          certBase64: selectedCert.certBase64,
          signerName: signerName.trim() || undefined,
          contractNumber: effectiveContractNumber,
        });

        setProgressLabel('Bước 2/3: Vui lòng nhập mã PIN trên hộp thoại USB Token vừa bật lên...');
        const signed = await signCmsWithVigoSigner(
          selectedCert.thumbprint,
          prepared.dataToSignBase64,
        );

        setProgressLabel('Bước 3/3: Đang xác thực mật mã PKCS#7 & lưu hợp đồng...');
        const result = await htxCompleteUsbTokenSign(driverId, {
          sessionId: prepared.sessionId,
          pkcs7Base64: signed.pkcs7Base64,
          approveAfterSign,
          enabledServices: approveAfterSign ? services : undefined,
          note: approveAfterSign ? internalNote : undefined,
        });
        onSigned(result, approveAfterSign);
      } else {
        if (!signedPdfFile) {
          toast({
            variant: 'destructive',
            title: 'Chưa chọn tệp PDF đã ký',
            description: 'Vui lòng chọn tệp PDF bạn đã ký số bằng USB Token.',
          });
          return;
        }
        setProgressLabel('Đang xác thực chữ ký số PAdES & đối chiếu MST trên tệp PDF...');
        const result = await htxUploadUsbSignedPdf(driverId, signedPdfFile, {
          signerName: signerName.trim() || undefined,
          contractNumber: effectiveContractNumber,
          approveAfterSign,
          enabledServices: approveAfterSign ? services : undefined,
          note: approveAfterSign ? internalNote : undefined,
        });
        onSigned(result, approveAfterSign);
      }
    } catch (err: unknown) {
      toast({
        variant: 'destructive',
        title: 'Ký số USB Token không thành công',
        description: err instanceof Error ? err.message : 'Vui lòng kiểm tra USB Token và thử lại.',
      });
    } finally {
      setProgressLabel(null);
      setSubmitting(false);
    }
  };

  const handleReject = async () => {
    if (!rejectReason.trim()) {
      toast({
        variant: 'destructive',
        title: 'Thiếu lý do',
        description: 'Vui lòng nhập lý do từ chối hợp đồng để tài xế biết và ký lại.',
      });
      return;
    }
    setSubmitting(true);
    try {
      const updated = await htxRejectDriverESign(driverId, rejectReason.trim());
      setRejectOpen(false);
      setRejectReason('');
      toast({
        title: 'Đã từ chối hợp đồng điện tử',
        description: `Đã yêu cầu ${driverDisplayName} ký lại hợp đồng (hồ sơ CCCD/GPLX vẫn được giữ nguyên).`,
      });
      onRejected?.(updated);
    } catch (err: unknown) {
      toast({
        variant: 'destructive',
        title: 'Không thể từ chối hợp đồng',
        description: err instanceof Error ? err.message : 'Vui lòng thử lại.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const canSubmitCurrentMode = mode === 'agent' ? canSignViaAgent : canSignViaUpload;

  return (
    <div className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/40 dark:bg-emerald-950/20 p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-emerald-800 dark:text-emerald-300">
          <Usb className="h-4 w-4 shrink-0" />
          Ký số đại diện HTX bằng USB Token
        </div>
        {company?.taxCode && (
          <Badge variant="outline" className="text-[11px] bg-white/80 dark:bg-zinc-900 tabular-nums">
            MST HTX: {company.taxCode}
          </Badge>
        )}
      </div>

      <p className="text-[11px] text-muted-foreground leading-relaxed">
        Chữ ký số bằng USB Token chuẩn PAdES/PKCS#7 bảo đảm giá trị pháp lý của tổ chức theo Luật Giao dịch điện tử 2023 và niêm phong toàn vẹn nội dung hợp đồng đã có chữ ký tài xế.
      </p>

      {!hasContractNumber && (
        <div className="rounded-md border border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/30 p-2.5 flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200">
          <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
          <span>
            Vui lòng nhập và bấm <strong>Lưu số HĐ</strong> ở ô <strong>Số hợp đồng HTX cấp</strong> phía trên trước khi ký số bằng USB Token.
          </span>
        </div>
      )}

      {/* Chọn phương thức ký USB Token */}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant={mode === 'agent' ? 'default' : 'outline'}
          className="h-8 text-xs gap-1.5"
          disabled={submitting}
          onClick={() => setMode('agent')}
        >
          <KeyRound className="h-3.5 w-3.5" />
          Ký trực tiếp USB Token (1 chạm)
        </Button>
        <Button
          type="button"
          size="sm"
          variant={mode === 'upload' ? 'default' : 'outline'}
          className="h-8 text-xs gap-1.5"
          disabled={submitting}
          onClick={() => setMode('upload')}
        >
          <FileCheck2 className="h-3.5 w-3.5" />
          Ký ngoài (Foxit / Adobe / phần mềm CA)
        </Button>
      </div>

      {/* LUỒNG A: VIGO SIGNER 1 CHẠM */}
      {mode === 'agent' && (
        <div className="rounded-md border bg-white/90 dark:bg-zinc-900/80 p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs">
              {agentChecking ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-600" />
                  <span className="text-muted-foreground">Đang tìm Vigo Signer trên máy tính…</span>
                </>
              ) : agentHealth ? (
                <>
                  <span className="h-2 w-2 rounded-full bg-emerald-500 inline-block" />
                  <span className="font-medium text-emerald-700 dark:text-emerald-400">
                    Đã kết nối Vigo Signer v{agentHealth.version}
                  </span>
                </>
              ) : (
                <>
                  <span className="h-2 w-2 rounded-full bg-amber-500 inline-block" />
                  <span className="font-medium text-amber-700 dark:text-amber-400">
                    Chưa phát hiện Vigo Signer đang chạy trên máy tính
                  </span>
                </>
              )}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs gap-1"
              disabled={agentChecking || submitting}
              onClick={() => void probeAgentAndCerts()}
            >
              <RefreshCw className={`h-3 w-3 ${agentChecking ? 'animate-spin' : ''}`} />
              Kiểm tra lại
            </Button>
          </div>

          {!agentChecking && !agentHealth && (
            <div className="space-y-2.5 pt-1 text-xs">
              <p className="text-muted-foreground leading-relaxed">
                Để ký số 1 chạm trực tiếp trên trình duyệt (hỗ trợ VNPT-CA, Viettel-CA, BkavCA, MISA, FPT-CA, EasyCA...), hãy tải và mở <strong>Vigo Signer</strong> (không cần cài đặt, chỉ chạy trên máy Windows của bạn):
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Button asChild size="sm" variant="outline" className="h-8 text-xs gap-1.5">
                  <a href={VIGO_SIGNER_WINDOWS_DOWNLOAD_URL} download>
                    <Download className="h-3.5 w-3.5" />
                    Tải Vigo Signer (Windows)
                  </a>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="h-8 text-xs gap-1.5"
                  onClick={() => setMode('upload')}
                >
                  <FileCheck2 className="h-3.5 w-3.5" />
                  Hoặc ký ngoài không cần tải tiện ích
                </Button>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Giải nén tệp ZIP → chạy <code>Chay-Vigo-Signer.bat</code> → bấm <strong>Kiểm tra lại</strong> ở góc trên.
              </p>
            </div>
          )}

          {!agentChecking && agentHealth && certLoadError && (
            <div className="rounded border border-red-300 bg-red-50 dark:border-red-900 dark:bg-red-950/30 p-2.5 text-xs text-red-800 dark:text-red-300">
              {certLoadError}
            </div>
          )}

          {!agentChecking && agentHealth && !certLoadError && certificates.length === 0 && (
            <div className="rounded border border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/30 p-2.5 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                Chưa thấy chứng thư số USB Token nào trên máy. Vui lòng cắm USB Token, mở phần mềm quản lý Token của nhà cung cấp CA rồi bấm <strong>Kiểm tra lại</strong>.
              </span>
            </div>
          )}

          {!agentChecking && agentHealth && certificates.length > 0 && (
            <div className="space-y-2">
              <Label className="text-xs font-medium">
                Chọn chứng thư số trên USB Token ({certificates.length}):
              </Label>
              <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                {certificates.map((cert) => {
                  const isSelected = cert.thumbprint === selectedThumbprint;
                  const mismatch = isTaxCodeMismatchClient(cert.taxCode, company?.taxCode);
                  const invalidDate = Boolean(cert.isExpired || cert.isNotYetValid);
                  return (
                    <label
                      key={cert.thumbprint}
                      className={`block cursor-pointer rounded-md border p-2.5 text-xs transition-colors ${
                        isSelected
                          ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/40'
                          : 'border-border hover:bg-muted/40'
                      }`}
                    >
                      <div className="flex items-start gap-2">
                        <input
                          type="radio"
                          name={`${idPrefix}-cert`}
                          checked={isSelected}
                          disabled={submitting}
                          onChange={() => setSelectedThumbprint(cert.thumbprint)}
                          className="mt-0.5 accent-emerald-600"
                        />
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="font-semibold text-foreground break-words">
                            {cert.cn}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
                            <span>CA: {cert.issuer}</span>
                            <span>·</span>
                            <span>Hạn đến: {formatVnDate(cert.validTo)}</span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            {cert.taxCode ? (
                              <Badge
                                variant={mismatch ? 'destructive' : 'outline'}
                                className="text-[10px] h-5 tabular-nums"
                              >
                                MST: {cert.taxCode}
                                {mismatch ? ' (Khác MST HTX)' : ''}
                              </Badge>
                            ) : (
                              <Badge variant="outline" className="text-[10px] h-5">
                                Không có MST trên chứng thư
                              </Badge>
                            )}
                            {invalidDate && (
                              <Badge variant="destructive" className="text-[10px] h-5">
                                {cert.isExpired ? 'Đã hết hạn' : 'Chưa có hiệu lực'}
                              </Badge>
                            )}
                          </div>
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>

              {selectedCertMismatch && selectedCert && (
                <div className="rounded border border-red-300 bg-red-50 dark:border-red-900 dark:bg-red-950/30 p-2 text-xs text-red-800 dark:text-red-300 flex items-start gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  <span>
                    Mã số thuế trên USB Token ({selectedCert.taxCode}) không khớp với MST của HTX ({company?.taxCode}). Vui lòng chọn đúng USB Token của HTX.
                  </span>
                </div>
              )}

              {selectedCertInvalidDate && (
                <div className="rounded border border-red-300 bg-red-50 dark:border-red-900 dark:bg-red-950/30 p-2 text-xs text-red-800 dark:text-red-300 flex items-start gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  <span>Chứng thư số đã chọn không còn hiệu lực. Vui lòng chọn chứng thư còn hạn.</span>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* LUỒNG B: TẢI PDF VỀ KÝ NGOÀI (FOXIT / ADOBE / PHẦN MỀM CA) → TẢI LÊN */}
      {mode === 'upload' && (
        <div className="rounded-md border bg-white/90 dark:bg-zinc-900/80 p-3 space-y-3 text-xs">
          <div className="space-y-1.5">
            <div className="font-semibold text-foreground">
              Bước 1: Tải bản PDF hợp đồng (đã có chữ ký tài xế)
            </div>
            <p className="text-muted-foreground">
              Mở tệp bằng Foxit PDF Reader, Adobe Acrobat Reader hoặc phần mềm ký số của hãng USB Token (VNPT / Viettel / Bkav / MISA...) để ký số và lưu lại.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 text-xs gap-1.5"
              disabled={!hasContractNumber || downloadingUnsigned || submitting}
              onClick={() => void handleDownloadUnsignedPdf()}
            >
              {downloadingUnsigned ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              Tải PDF hợp đồng chưa ký
            </Button>
          </div>

          <div className="space-y-1.5 border-t pt-2.5">
            <div className="font-semibold text-foreground">
              Bước 2: Tải lên tệp PDF đã ký số bằng USB Token
            </div>
            <input
              ref={signedPdfInputRef}
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0] ?? null;
                e.target.value = '';
                if (!file) return;
                if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
                  toast({
                    variant: 'destructive',
                    title: 'Sai định dạng tệp',
                    description: 'Chỉ chấp nhận tệp PDF đã ký số bằng USB Token (.pdf).',
                  });
                  return;
                }
                setSignedPdfFile(file);
              }}
            />
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 text-xs gap-1.5"
                disabled={submitting}
                onClick={() => signedPdfInputRef.current?.click()}
              >
                <Upload className="h-3.5 w-3.5" />
                {signedPdfFile ? 'Đổi tệp PDF đã ký' : 'Chọn tệp PDF đã ký số'}
              </Button>
              {signedPdfFile && (
                <span className="text-emerald-700 dark:text-emerald-400 font-medium truncate max-w-[260px]">
                  {signedPdfFile.name} ({Math.max(1, Math.round(signedPdfFile.size / 1024))} KB)
                </span>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground">
              Hệ thống sẽ kiểm tra mật mã PAdES/PKCS#7, đối chiếu Mã số thuế HTX và mã hợp đồng của tài xế trước khi lưu.
            </p>
          </div>
        </div>
      )}

      {/* Tên đại diện hiển thị bổ sung */}
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-signer-name`} className="text-xs">
          Họ tên người đại diện HTX ký (tuỳ chọn — mặc định lấy theo chứng thư số):
        </Label>
        <Input
          id={`${idPrefix}-signer-name`}
          value={signerName}
          onChange={(e) => {
            setSignerTouched(true);
            setSignerName(e.target.value);
          }}
          placeholder={
            !signerTouched && selectedCert?.cn
              ? selectedCert.cn
              : 'VD: Nguyễn Văn A (Chủ nhiệm HTX)'
          }
          disabled={submitting}
          className="bg-white dark:bg-zinc-900 h-9 text-sm"
        />
      </div>

      {/* Dịch vụ kích hoạt khi dùng nút Ký số & Duyệt tài xế */}
      {showApproveOption && onServicesChange && (
        <div className="space-y-2 border-t border-emerald-200/70 dark:border-emerald-900/60 pt-2.5">
          <Label className="text-xs">Dịch vụ kích hoạt khi bấm "Ký số USB Token & Duyệt tài xế":</Label>
          <div className="flex flex-wrap gap-3">
            {SERVICE_OPTIONS.map((service) => (
              <div key={service.value} className="flex items-center space-x-1.5">
                <Checkbox
                  id={`${idPrefix}-svc-${service.value}`}
                  checked={services.includes(service.value)}
                  disabled={submitting}
                  onCheckedChange={(checked) => {
                    if (checked) {
                      onServicesChange(
                        services.includes(service.value) ? services : [...services, service.value],
                      );
                    } else {
                      onServicesChange(services.filter((s) => s !== service.value));
                    }
                  }}
                />
                <Label
                  htmlFor={`${idPrefix}-svc-${service.value}`}
                  className="text-xs font-normal cursor-pointer"
                >
                  {service.label}
                </Label>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Checkbox xác nhận */}
      <div className="flex items-start space-x-2">
        <Checkbox
          id={`${idPrefix}-agree`}
          checked={agreed}
          disabled={submitting}
          onCheckedChange={(c) => setAgreed(c === true)}
        />
        <Label
          htmlFor={`${idPrefix}-agree`}
          className="text-xs leading-relaxed font-normal cursor-pointer"
        >
          Tôi đại diện HTX xác nhận đã kiểm tra hồ sơ tài xế và đồng ý ký số hoàn tất hợp đồng hợp tác bằng USB Token của HTX.
        </Label>
      </div>

      {progressLabel && (
        <div className="rounded-md border border-emerald-300 bg-emerald-100/70 dark:border-emerald-800 dark:bg-emerald-950/60 px-3 py-2 flex items-center gap-2 text-xs text-emerald-900 dark:text-emerald-200">
          <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
          <span>{progressLabel}</span>
        </div>
      )}

      {/* Nút hành động hoặc Form từ chối */}
      {!rejectOpen ? (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          {canReject ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-destructive hover:text-destructive hover:bg-destructive/10 h-8 text-xs"
              disabled={submitting}
              onClick={() => setRejectOpen(true)}
            >
              Từ chối hợp đồng
            </Button>
          ) : (
            <span />
          )}

          <div className="flex flex-wrap items-center gap-2">
            {showApproveOption ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 text-xs border-emerald-600 text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300"
                  disabled={!canSubmitCurrentMode}
                  onClick={() => void handleUsbSign(false)}
                >
                  {submitting && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                  {mode === 'agent' ? 'Chỉ ký số USB Token' : 'Chỉ xác thực & Lưu PDF'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  className="h-8 text-xs bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
                  disabled={!canSubmitCurrentMode || services.length === 0}
                  onClick={() => void handleUsbSign(true)}
                >
                  {submitting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  )}
                  {mode === 'agent'
                    ? 'Ký số USB Token & Duyệt tài xế'
                    : 'Xác thực PDF & Duyệt tài xế'}
                </Button>
              </>
            ) : (
              <Button
                type="button"
                size="sm"
                className="h-8 text-xs bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
                disabled={!canSubmitCurrentMode}
                onClick={() => void handleUsbSign(false)}
              >
                {submitting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="h-3.5 w-3.5" />
                )}
                {mode === 'agent' ? 'Ký số bằng USB Token' : 'Xác thực & Lưu PDF đã ký'}
              </Button>
            )}
          </div>
        </div>
      ) : (
        <div className="rounded-md border border-rose-300 bg-rose-50/70 dark:border-rose-900 dark:bg-rose-950/30 p-3 space-y-2">
          <Label
            htmlFor={`${idPrefix}-reject-reason`}
            className="text-xs font-semibold text-rose-800 dark:text-rose-300"
          >
            Lý do yêu cầu tài xế ký lại hợp đồng (không từ chối hồ sơ CCCD/GPLX):
          </Label>
          <Textarea
            id={`${idPrefix}-reject-reason`}
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="VD: Chữ ký mờ / thiếu nét, vui lòng ký lại rõ hơn..."
            rows={2}
            disabled={submitting}
            className="bg-white dark:bg-zinc-900 text-xs"
          />
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 text-xs"
              disabled={submitting}
              onClick={() => {
                setRejectOpen(false);
                setRejectReason('');
              }}
            >
              Huỷ
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              className="h-7 text-xs"
              disabled={submitting || !rejectReason.trim()}
              onClick={() => void handleReject()}
            >
              {submitting && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              Xác nhận từ chối HĐ
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
