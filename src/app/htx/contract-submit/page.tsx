'use client';

import React from 'react';
import { useSearchParams } from 'next/navigation';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { SignaturePad, type SignaturePadHandle } from '@/components/ui/signature-pad';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Download,
  ExternalLink,
  FileSignature,
  FileText,
  Loader2,
  PenLine,
  Phone,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  publicGetHtxContractTemplate,
  publicLookupLinkedContractDriver,
  publicPreviewLinkedESign,
  publicSignLinkedContract,
  publicSubmitLinkedContract,
  type PublicHtxContractTemplate,
  type PublicLinkedContractLookupResult,
  type PublicLinkedESignPreview,
  type PublicLinkedESignSubmitResult,
} from '@/lib/api';
import { getImageUrl } from '@/lib/utils';

const MAX_FILES = 10;
const MAX_FILE_MB = 15;

function openExternalPdf(url: string) {
  // Không truyền 'noopener' vào features vì theo chuẩn HTML nó luôn trả null kể cả khi tab mới đã mở.
  // Gán win.opener = null để chặn reverse-tabnabbing, chỉ fallback location.assign khi WebView (Zalo) thực sự chặn popup.
  const win = window.open(url, '_blank');
  if (win) {
    try {
      win.opener = null;
    } catch {
      /* ignore cross-origin restriction */
    }
    return;
  }
  if (typeof navigator !== 'undefined' && !/jsdom/i.test(navigator.userAgent)) {
    window.location.assign(url);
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

function ContractSubmitContent() {
  const searchParams = useSearchParams();
  const tcParam = searchParams.get('tc')?.trim() || '';

  const [companyInfo, setCompanyInfo] = React.useState<PublicHtxContractTemplate | null>(null);
  const [phone, setPhone] = React.useState('');
  const [lookedUpPhone, setLookedUpPhone] = React.useState('');
  const [plateLast4, setPlateLast4] = React.useState('');
  const [lookupLoading, setLookupLoading] = React.useState(false);
  const [lookupError, setLookupError] = React.useState<string | null>(null);
  const [lookup, setLookup] = React.useState<PublicLinkedContractLookupResult | null>(null);
  const [activeTab, setActiveTab] = React.useState<'esign' | 'paper'>('esign');

  // Electronic signing state
  const [esignPreviewLoading, setEsignPreviewLoading] = React.useState(false);
  const [esignPreviewError, setEsignPreviewError] = React.useState<string | null>(null);
  const [esignPreview, setEsignPreview] = React.useState<PublicLinkedESignPreview | null>(null);
  const [esignAgreed, setEsignAgreed] = React.useState(false);
  const [esignHasSignature, setEsignHasSignature] = React.useState(false);
  const [esignSubmitting, setEsignSubmitting] = React.useState(false);
  const [esignError, setEsignError] = React.useState<string | null>(null);
  const [esignResult, setEsignResult] = React.useState<PublicLinkedESignSubmitResult | null>(null);
  const signaturePadRef = React.useRef<SignaturePadHandle | null>(null);

  // Paper scan upload state (preserved in parallel)
  const [selectedFiles, setSelectedFiles] = React.useState<File[]>([]);
  const [previews, setPreviews] = React.useState<Array<{ file: File; url: string | null }>>([]);
  const [submitting, setSubmitting] = React.useState(false);
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [submitResult, setSubmitResult] = React.useState<{
    fileCount: number;
    linkedContractUploadedAt: string;
    htxName: string;
  } | null>(null);

  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    if (!tcParam) return;
    let cancelled = false;
    publicGetHtxContractTemplate(tcParam)
      .then((info) => {
        if (!cancelled) setCompanyInfo(info);
      })
      .catch(() => {
        /* ignore invalid tc param */
      });
    return () => {
      cancelled = true;
    };
  }, [tcParam]);

  React.useEffect(() => {
    const next = selectedFiles.map((file) => ({
      file,
      url: file.type.startsWith('image/') ? URL.createObjectURL(file) : null,
    }));
    setPreviews(next);
    return () => {
      next.forEach((p) => {
        if (p.url) URL.revokeObjectURL(p.url);
      });
    };
  }, [selectedFiles]);

  const activeHtx = lookup?.htx ?? companyInfo;

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = phone.trim();
    if (!cleaned) {
      setLookupError('Vui lòng nhập số điện thoại đã đăng ký app ViGo.');
      return;
    }
    setLookupLoading(true);
    setLookupError(null);
    setSubmitError(null);
    setSubmitResult(null);
    setEsignPreviewError(null);
    setEsignPreview(null);
    setEsignAgreed(false);
    setEsignHasSignature(false);
    setEsignError(null);
    setEsignResult(null);
    setPlateLast4('');
    setSelectedFiles([]);
    setActiveTab('esign');
    try {
      const res = await publicLookupLinkedContractDriver(cleaned);
      setLookup(res);
      setLookedUpPhone(cleaned);
    } catch (err: any) {
      setLookup(null);
      setLookedUpPhone('');
      setLookupError(err?.message || 'Không tìm thấy hồ sơ tài xế thuộc HTX.');
    } finally {
      setLookupLoading(false);
    }
  };

  const handleLoadESignPreview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lookup) return;
    if (!plateLast4.trim()) {
      setEsignPreviewError('Vui lòng nhập 4 số cuối biển số xe để xác minh.');
      return;
    }
    setEsignPreviewLoading(true);
    setEsignPreviewError(null);
    setEsignError(null);
    setEsignResult(null);
    setEsignAgreed(false);
    setEsignHasSignature(false);
    try {
      const res = await publicPreviewLinkedESign(lookedUpPhone || phone.trim(), plateLast4.trim());
      setEsignPreview(res);
    } catch (err: any) {
      setEsignPreview(null);
      setEsignPreviewError(err?.message || 'Không thể tải nội dung hợp đồng, vui lòng kiểm tra lại biển số.');
    } finally {
      setEsignPreviewLoading(false);
    }
  };

  const handleSubmitESign = async () => {
    if (!lookup || !esignPreview) return;
    if (!esignAgreed) {
      setEsignError('Vui lòng tích đồng ý toàn bộ điều khoản hợp đồng trước khi ký.');
      return;
    }
    if (!signaturePadRef.current || signaturePadRef.current.isEmpty()) {
      setEsignError('Vui lòng ký tay rõ nét vào khung chữ ký bên trên.');
      return;
    }

    setEsignSubmitting(true);
    setEsignError(null);
    try {
      const sigBlob = await signaturePadRef.current.toPngBlob();
      const res = await publicSignLinkedContract(lookedUpPhone || phone.trim(), plateLast4.trim(), sigBlob);
      setEsignResult(res);
      setEsignPreview((prev) =>
        prev
          ? {
              ...prev,
              htxApprovalStatus: res.htxApprovalStatus,
              isCurrentHtxElectronicContract: true,
              contractSignedAt: res.contractSignedAt,
              contractRejectionReason: null,
              contractPdfSignedUrl: res.contractPdfSignedUrl ?? prev.contractPdfSignedUrl,
            }
          : prev,
      );
      setLookup((prev) =>
        prev
          ? {
              ...prev,
              hasSubmittedContract: true,
              htxApprovalStatus: res.htxApprovalStatus,
              isCurrentHtxElectronicContract: true,
              contractSignedAt: res.contractSignedAt,
              contractRejectionReason: null,
            }
          : prev,
      );
    } catch (err: any) {
      setEsignError(err?.message || 'Không thể hoàn tất ký điện tử, vui lòng thử lại.');
    } finally {
      setEsignSubmitting(false);
    }
  };

  const handleFilesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const incoming = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (incoming.length === 0) return;

    setSubmitError(null);
    const oversized = incoming.find((f) => f.size > MAX_FILE_MB * 1024 * 1024);
    if (oversized) {
      setSubmitError(`Tệp "${oversized.name}" vượt quá dung lượng tối đa ${MAX_FILE_MB}MB.`);
      return;
    }

    setSelectedFiles((prev) => {
      const combined = [...prev, ...incoming];
      if (combined.length > MAX_FILES) {
        setSubmitError(`Chỉ được chọn tối đa ${MAX_FILES} tệp (ảnh hoặc PDF).`);
        return combined.slice(0, MAX_FILES);
      }
      return combined;
    });
  };

  const handleRemoveFile = (index: number) => {
    setSelectedFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSubmitContract = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lookup) return;
    if (lookup.requiresPlateVerify && !plateLast4.trim()) {
      setSubmitError('Vui lòng nhập 4 số cuối biển số xe để xác minh.');
      return;
    }
    if (selectedFiles.length === 0) {
      setSubmitError('Vui lòng chọn ít nhất 1 ảnh chụp hoặc tệp PDF hợp đồng đã ký.');
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await publicSubmitLinkedContract(
        lookedUpPhone || phone.trim(),
        selectedFiles,
        plateLast4.trim() || undefined,
        'replace',
      );
      setSubmitResult(res);
      setLookup((prev) =>
        prev
          ? {
              ...prev,
              hasSubmittedContract: true,
              submittedFileCount: res.fileCount,
              linkedContractUploadedAt: res.linkedContractUploadedAt,
            }
          : prev,
      );
      setSelectedFiles([]);
    } catch (err: any) {
      setSubmitError(err?.message || 'Không thể gửi hợp đồng, vui lòng thử lại.');
    } finally {
      setSubmitting(false);
    }
  };

  const isElectronicApproved = Boolean(
    lookup?.isCurrentHtxElectronicContract && lookup.htxApprovalStatus === 'HTX_APPROVED',
  );
  const isElectronicPending = Boolean(
    lookup?.isCurrentHtxElectronicContract && lookup.htxApprovalStatus === 'PENDING_HTX',
  );
  const isElectronicRejected = Boolean(
    lookup?.isCurrentHtxElectronicContract && lookup.htxApprovalStatus === 'HTX_REJECTED',
  );
  const isHtxInactive = lookup?.htx?.isActive === false;
  const waitingContractNumber = Boolean(
    lookup &&
      lookup.hasContractNumber === false &&
      !lookup.isApproved &&
      !isElectronicApproved &&
      !isHtxInactive,
  );
  const shouldShowPlateVerifyForm = Boolean(
    lookup &&
      lookup.requiresPlateVerify &&
      !isHtxInactive &&
      !waitingContractNumber &&
      (!lookup.isApproved || lookup.isCurrentHtxElectronicContract),
  );

  const renderStatusBadge = () => {
    if (!lookup) return null;
    if (lookup.isApproved) {
      return <Badge className="bg-green-100 text-green-800">Đã duyệt kích hoạt</Badge>;
    }
    if (isElectronicApproved) {
      return <Badge className="bg-green-100 text-green-800">Hợp đồng điện tử đã hoàn tất</Badge>;
    }
    if (isElectronicPending) {
      return <Badge className="bg-blue-100 text-blue-800">Đã ký điện tử · Chờ HTX ký</Badge>;
    }
    if (isElectronicRejected) {
      return <Badge variant="destructive">Hợp đồng cần ký lại</Badge>;
    }
    if (lookup.hasSubmittedContract) {
      return (
        <Badge className="bg-blue-100 text-blue-800">
          Đã nộp {lookup.submittedFileCount} tệp · Chờ HTX duyệt
        </Badge>
      );
    }
    if (waitingContractNumber) {
      return <Badge className="bg-amber-100 text-amber-800">Chờ HTX cấp số hợp đồng</Badge>;
    }
    return <Badge className="bg-amber-100 text-amber-800">Chưa nộp hợp đồng</Badge>;
  };

  const busy = lookupLoading || submitting || esignSubmitting || esignPreviewLoading;

  return (
    <div className="min-h-dvh bg-slate-50 dark:bg-zinc-950 py-6 px-3 sm:px-4">
      <div className="mx-auto max-w-xl space-y-5">
        {/* Header thương hiệu */}
        <div className="flex flex-col items-center text-center space-y-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/vigo-wordmark.png" alt="ViiGO" className="h-8 w-auto" />
          <h1 className="text-xl sm:text-2xl font-bold text-foreground">
            Ký & Nộp Hợp Đồng HTX
          </h1>
          <p className="text-sm text-muted-foreground max-w-md">
            Bạn có thể <strong>ký điện tử trực tiếp</strong> ngay trên điện thoại hoặc tải ảnh chụp / tệp PDF bản giấy để HTX kiểm tra và duyệt kích hoạt tài khoản ViGo.
          </p>
        </div>

        {/* Thẻ HTX tiếp nhận hồ sơ & mẫu bản giấy (nếu có) */}
        {activeHtx && (
          <Card className="border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/40 dark:bg-indigo-950/20">
            <CardContent className="p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                    <Building2 className="h-3.5 w-3.5" />
                    {lookup?.isLinkedDriver === false
                      ? 'HTX tiếp nhận hồ sơ'
                      : 'HTX liên kết tiếp nhận hồ sơ'}
                  </div>
                  <div className="font-bold text-base">{activeHtx.name}</div>
                  {activeHtx.htxHotline && (
                    <div className="flex items-center gap-1 text-xs text-muted-foreground">
                      <Phone className="h-3 w-3" />
                      Hotline HTX: <span className="font-medium text-foreground">{activeHtx.htxHotline}</span>
                    </div>
                  )}
                </div>
              </div>

              {activeHtx.contractTemplateUrl ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-background p-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText className="h-5 w-5 text-indigo-600 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-sm font-medium truncate">
                        {activeHtx.contractTemplateName || 'Mẫu hợp đồng hợp tác HTX'}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        Mẫu bản giấy của HTX (nếu chọn ký giấy và tải ảnh/PDF lên)
                      </div>
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="gap-1.5 shrink-0"
                    onClick={() => openExternalPdf(getImageUrl(activeHtx.contractTemplateUrl!))}
                  >
                    <Download className="h-4 w-4" />
                    Tải mẫu HĐ
                  </Button>
                </div>
              ) : (
                <div className="rounded-md border border-dashed bg-background/70 p-3 text-xs text-muted-foreground">
                  Hệ thống hỗ trợ ký hợp đồng điện tử trực tiếp bên dưới. Nếu bạn đã ký bản giấy với HTX, có thể chuyển sang mục Tải ảnh/PDF bản giấy.
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* Bước 1: Tra cứu hồ sơ theo SĐT */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Bước 1: Nhập số điện thoại đăng ký app ViGo</CardTitle>
            <CardDescription>
              Dùng đúng số điện thoại bạn đã đăng ký tài khoản trên ứng dụng ViGo Tài Xế.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleLookup} className="flex flex-col sm:flex-row gap-2">
              <Input
                type="tel"
                inputMode="numeric"
                placeholder="VD: 0912345678"
                value={phone}
                onChange={(e) => {
                  const nextPhone = e.target.value;
                  setPhone(nextPhone);
                  if (lookup && nextPhone.trim() !== lookedUpPhone) {
                    setLookup(null);
                    setLookedUpPhone('');
                    setEsignPreview(null);
                    setEsignPreviewError(null);
                    setEsignResult(null);
                    setEsignError(null);
                    setEsignAgreed(false);
                    setEsignHasSignature(false);
                    setSubmitResult(null);
                    setSubmitError(null);
                    setPlateLast4('');
                    setSelectedFiles([]);
                  }
                }}
                disabled={busy}
                className="flex-1 text-base"
              />
              <Button type="submit" disabled={busy} className="gap-1.5">
                {lookupLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                Tra cứu hồ sơ
              </Button>
            </form>
            {lookupError && (
              <div className="mt-3 rounded-md border border-red-300 bg-red-50 dark:border-red-900/60 dark:bg-red-950/30 p-3 flex items-start gap-2 text-sm text-red-700 dark:text-red-300">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{lookupError}</span>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Bước 2: Ký điện tử trực tiếp HOẶC tải ảnh/PDF bản giấy */}
        {lookup && (
          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-base">
                  {lookup.isLinkedDriver === false
                    ? 'Bước 2: Hoàn tất hợp đồng HTX'
                    : 'Bước 2: Hoàn tất hợp đồng liên kết'}
                </CardTitle>
                {renderStatusBadge()}
              </div>
              <CardDescription>
                Hồ sơ: <span className="font-semibold text-foreground">{lookup.maskedName}</span>
                {lookup.maskedPlate ? (
                  <>
                    {' '}
                    · Biển số: <span className="font-semibold text-foreground">{lookup.maskedPlate}</span>
                  </>
                ) : null}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {lookup.isBanned ? (
                <div className="rounded-lg border border-red-200 bg-red-50/70 p-4 flex items-start gap-2.5 text-sm text-red-900">
                  <AlertTriangle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
                  <div>Tài khoản hiện đang bị khoá. Vui lòng liên hệ bộ phận hỗ trợ ViGo.</div>
                </div>
              ) : (
                <Tabs
                  value={activeTab}
                  onValueChange={(v) => {
                    setEsignHasSignature(false);
                    setActiveTab(v as 'esign' | 'paper');
                  }}
                  className="space-y-4"
                >
                  <TabsList className="grid w-full grid-cols-2">
                    <TabsTrigger value="esign" className="gap-1.5 text-xs sm:text-sm">
                      <FileSignature className="h-4 w-4 shrink-0" />
                      Ký điện tử trực tiếp
                    </TabsTrigger>
                    <TabsTrigger value="paper" className="gap-1.5 text-xs sm:text-sm">
                      <Upload className="h-4 w-4 shrink-0" />
                      Tải ảnh/PDF bản giấy
                    </TabsTrigger>
                  </TabsList>

                  {/* TAB 1: Ký điện tử trực tiếp */}
                  <TabsContent value="esign" className="space-y-4 mt-0">
                    {esignResult && (
                      <div className="rounded-lg border border-green-300 bg-green-50 dark:border-green-900 dark:bg-green-950/30 p-4 space-y-2.5 text-sm text-green-900 dark:text-green-200">
                        <div className="flex items-center gap-2 font-semibold text-green-800 dark:text-green-300">
                          <CheckCircle2 className="h-5 w-5 text-green-600 shrink-0" />
                          Ký điện tử hợp đồng thành công!
                        </div>
                        <p>
                          Mã hợp đồng <strong>{esignResult.contractNumber}</strong> đã được ghi nhận lúc{' '}
                          <strong>{formatVnDateTime(esignResult.contractSignedAt)}</strong> và gửi tới{' '}
                          <strong>{esignResult.htxName}</strong> để ký xác nhận & duyệt kích hoạt tài khoản.
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {esignResult.contractPdfSignedUrl && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="gap-1.5 bg-white dark:bg-zinc-900"
                              onClick={() => openExternalPdf(esignResult.contractPdfSignedUrl!)}
                            >
                              <ExternalLink className="h-4 w-4" />
                              Xem / Tải PDF đã ký
                            </Button>
                          )}
                          {esignResult.htxApprovalStatus === 'PENDING_HTX' && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="gap-1.5 text-xs"
                              onClick={() => {
                                setEsignResult(null);
                                setEsignAgreed(false);
                                setEsignHasSignature(false);
                                setEsignError(null);
                              }}
                            >
                              <PenLine className="h-3.5 w-3.5" />
                              Ký lại chữ ký khác
                            </Button>
                          )}
                        </div>
                      </div>
                    )}

                    {lookup.isApproved && (
                      <div className="rounded-lg border border-green-200 bg-green-50/70 dark:border-green-900 dark:bg-green-950/30 p-4 flex items-start gap-2.5 text-sm text-green-900 dark:text-green-200">
                        <ShieldCheck className="h-5 w-5 text-green-600 shrink-0 mt-0.5" />
                        <div>
                          Tài khoản của bạn đã được duyệt kích hoạt trên ViGo. Bạn có thể mở app ViGo Tài Xế để nhận chuyến ngay!
                          {isElectronicApproved && lookup.requiresPlateVerify
                            ? ' Nếu cần xem hoặc tải lại bản PDF hợp đồng điện tử đã ký, vui lòng nhập 4 số cuối biển số bên dưới.'
                            : ''}
                        </div>
                      </div>
                    )}

                    {!lookup.isApproved && isElectronicApproved && (
                      <div className="rounded-lg border border-green-200 bg-green-50/70 dark:border-green-900 dark:bg-green-950/30 p-4 flex items-start gap-2.5 text-sm text-green-900 dark:text-green-200">
                        <CheckCircle2 className="h-5 w-5 text-green-600 shrink-0 mt-0.5" />
                        <div>
                          Hợp đồng điện tử với <strong>{lookup.htx.name}</strong> đã được hai bên ký hoàn tất
                          {lookup.htxApprovedAt ? ` lúc ${formatVnDateTime(lookup.htxApprovedAt)}` : ''}. Nhập 4 số cuối biển số bên dưới để xem hoặc tải bản PDF hợp đồng.
                        </div>
                      </div>
                    )}

                    {!lookup.isApproved && isElectronicRejected && (
                      <div className="rounded-lg border border-red-300 bg-red-50 dark:border-red-900/60 dark:bg-red-950/30 p-3.5 space-y-1 text-sm text-red-900 dark:text-red-200">
                        <div className="flex items-center gap-2 font-semibold text-red-700 dark:text-red-300">
                          <AlertTriangle className="h-4 w-4 shrink-0" />
                          HTX yêu cầu ký lại hợp đồng điện tử
                        </div>
                        {lookup.contractRejectionReason && (
                          <p className="text-xs whitespace-pre-line">
                            Lý do: <strong>{lookup.contractRejectionReason}</strong>
                          </p>
                        )}
                      </div>
                    )}

                    {!lookup.isApproved && isElectronicPending && !esignResult && (
                      <div className="rounded-md border border-blue-200 bg-blue-50/70 dark:border-blue-900 dark:bg-blue-950/30 p-3 text-xs text-blue-900 dark:text-blue-200">
                        Bạn đã ký điện tử hợp đồng
                        {lookup.contractSignedAt ? ` lúc ${formatVnDateTime(lookup.contractSignedAt)}` : ''}, đang chờ{' '}
                        <strong>{lookup.htx.name}</strong> ký xác nhận. Nhập 4 số cuối biển số bên dưới để xem bản PDF hoặc ký lại nếu cần chỉnh sửa chữ ký.
                      </div>
                    )}

                    {isHtxInactive && (
                      <div className="rounded-lg border border-red-300 bg-red-50 dark:border-red-900/60 dark:bg-red-950/30 p-4 flex items-start gap-2.5 text-sm text-red-900 dark:text-red-200">
                        <AlertTriangle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
                        <div>
                          {lookup.isLinkedDriver === false ? 'HTX' : 'HTX liên kết'}{' '}
                          <strong>{lookup.htx.name}</strong> hiện đang tạm ngưng hoạt động — không thể ký mới hoặc nộp hợp đồng lúc này. Vui lòng liên hệ bộ phận hỗ trợ ViGo.
                        </div>
                      </div>
                    )}

                    {waitingContractNumber ? (
                      <div className="rounded-lg border border-amber-300 bg-amber-50 dark:border-amber-900/60 dark:bg-amber-950/30 p-4 space-y-1.5 text-sm text-amber-900 dark:text-amber-200">
                        <div className="flex items-center gap-2 font-semibold text-amber-800 dark:text-amber-300">
                          <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                          Chờ HTX cấp số hợp đồng
                        </div>
                        <p className="text-xs leading-relaxed">
                          Hợp tác xã <strong>{lookup.htx.name}</strong> chưa cấp số hợp đồng cho hồ sơ của bạn. Vui lòng liên hệ HTX
                          {lookup.htx.htxHotline ? (
                            <>
                              {' '}
                              (SĐT/Hotline: <strong>{lookup.htx.htxHotline}</strong>)
                            </>
                          ) : null}{' '}
                          cung cấp thông tin để được cấp số hợp đồng, sau đó quay lại tải lại trang này để ký điện tử.
                        </p>
                      </div>
                    ) : !isHtxInactive && !lookup.requiresPlateVerify ? (
                      <div className="rounded-lg border border-amber-300 bg-amber-50 dark:border-amber-900/60 dark:bg-amber-950/30 p-4 space-y-2 text-sm text-amber-900 dark:text-amber-200">
                        <div className="flex items-start gap-2">
                          <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                          <div>
                            Hồ sơ của bạn hiện chưa có đủ biển số xe hợp lệ trên app ViGo để xác minh ký điện tử trực tiếp. Vui lòng cập nhật biển số trên app ViGo Tài Xế hoặc chuyển sang tab{' '}
                            <button
                              type="button"
                              className="underline font-semibold"
                              onClick={() => setActiveTab('paper')}
                            >
                              Tải ảnh/PDF bản giấy
                            </button>{' '}
                            để nộp bản ký giấy.
                          </div>
                        </div>
                      </div>
                    ) : shouldShowPlateVerifyForm ? (
                      <>
                        {/* Form xác minh 4 số cuối biển số để mở hợp đồng */}
                        <form onSubmit={handleLoadESignPreview} className="space-y-2.5">
                          <Label htmlFor="esign-plate-last4">
                            Nhập 4 số cuối biển số xe để{' '}
                            {lookup.isApproved || isElectronicApproved
                              ? 'xem / tải lại PDF hợp đồng'
                              : 'xem nội dung & ký hợp đồng'}{' '}
                            <span className="text-red-500">*</span>
                          </Label>
                          <div className="flex flex-col sm:flex-row gap-2">
                            <Input
                              id="esign-plate-last4"
                              inputMode="text"
                              placeholder="VD: 2577 (hoặc nhập đầy đủ biển số)"
                              value={plateLast4}
                              onChange={(e) => {
                                setPlateLast4(e.target.value);
                                if (esignPreview) {
                                  setEsignPreview(null);
                                  setEsignAgreed(false);
                                  setEsignHasSignature(false);
                                }
                              }}
                              disabled={esignPreviewLoading || esignSubmitting}
                              className="flex-1 text-base"
                            />
                            <Button
                              type="submit"
                              variant={esignPreview ? 'outline' : 'default'}
                              disabled={esignPreviewLoading || esignSubmitting}
                              className="gap-1.5 shrink-0"
                            >
                              {esignPreviewLoading ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <FileText className="h-4 w-4" />
                              )}
                              {lookup.isApproved || isElectronicApproved
                                ? 'Mở hợp đồng'
                                : 'Xem nội dung hợp đồng'}
                            </Button>
                          </div>
                          {esignPreviewError && (
                            <div className="rounded-md border border-red-300 bg-red-50 dark:border-red-900/60 dark:bg-red-950/30 p-3 flex items-start gap-2 text-sm text-red-700 dark:text-red-300">
                              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                              <span>{esignPreviewError}</span>
                            </div>
                          )}
                        </form>

                        {/* Khung nội dung hợp đồng chuẩn hoá (React JSX thuần, không dùng dangerouslySetInnerHTML) */}
                        {esignPreview && (
                          <div className="space-y-4">
                            <div className="rounded-lg border bg-white dark:bg-zinc-900 p-4 space-y-3 text-xs sm:text-sm shadow-sm">
                              <div className="text-center space-y-0.5 border-b pb-3">
                                <div className="font-bold uppercase text-[11px] sm:text-xs">
                                  CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM
                                </div>
                                <div className="text-[11px] text-muted-foreground">
                                  Độc lập – Tự do – Hạnh phúc
                                </div>
                                <div className="pt-2 font-bold text-sm sm:text-base text-foreground">
                                  {esignPreview.isLinkedDriver === false
                                    ? 'HỢP ĐỒNG HỢP TÁC KINH DOANH VẬN TẢI'
                                    : 'HỢP ĐỒNG HỢP TÁC LIÊN KẾT VẬN TẢI'}
                                </div>
                                <div className="text-xs text-muted-foreground">
                                  Số:{' '}
                                  <span className="font-medium text-foreground">
                                    {esignPreview.contractNumber || '(Chờ HTX cấp số hợp đồng)'}
                                  </span>
                                  {' · '}
                                  {esignPreview.signDate}
                                </div>
                              </div>

                              <div className="space-y-1.5">
                                <div className="font-semibold text-foreground">
                                  {esignPreview.isLinkedDriver === false
                                    ? 'I. BÊN A — HỢP TÁC XÃ (ĐƠN VỊ VẬN TẢI)'
                                    : 'I. BÊN A — HỢP TÁC XÃ LIÊN KẾT (ĐƠN VỊ TIẾP NHẬN HỒ SƠ)'}
                                </div>
                                <div className="grid grid-cols-1 gap-1 pl-2 text-xs text-muted-foreground">
                                  <div>
                                    Tên đơn vị:{' '}
                                    <span className="font-medium text-foreground">{esignPreview.linkedHtx.name}</span>
                                  </div>
                                  <div>
                                    Mã số thuế:{' '}
                                    <span className="font-medium text-foreground">{esignPreview.linkedHtx.taxCode}</span>
                                  </div>
                                  <div>
                                    Địa chỉ:{' '}
                                    <span className="font-medium text-foreground">{esignPreview.linkedHtx.address}</span>
                                  </div>
                                  <div>
                                    Đại diện:{' '}
                                    <span className="font-medium text-foreground">
                                      {esignPreview.linkedHtx.representative}
                                    </span>{' '}
                                    · SĐT:{' '}
                                    <span className="font-medium text-foreground">{esignPreview.linkedHtx.phone}</span>
                                  </div>
                                </div>
                              </div>

                              <div className="space-y-1.5">
                                <div className="font-semibold text-foreground">
                                  {esignPreview.isLinkedDriver === false
                                    ? 'II. BÊN B — LÁI XE & PHƯƠNG TIỆN'
                                    : 'II. BÊN B — LÁI XE & PHƯƠNG TIỆN LIÊN KẾT'}
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 pl-2 text-xs text-muted-foreground">
                                  <div>
                                    Họ tên:{' '}
                                    <span className="font-medium text-foreground">{esignPreview.driverInfo.fullName}</span>
                                  </div>
                                  <div>
                                    SĐT:{' '}
                                    <span className="font-medium text-foreground">{esignPreview.driverInfo.phone}</span>
                                  </div>
                                  <div>
                                    Số GPLX:{' '}
                                    <span className="font-medium text-foreground">
                                      {esignPreview.driverInfo.licenseNumber}
                                    </span>
                                  </div>
                                  <div>
                                    Biển số xe:{' '}
                                    <span className="font-medium text-foreground">
                                      {esignPreview.driverInfo.plateNumber}
                                    </span>
                                  </div>
                                  <div>
                                    Phương tiện:{' '}
                                    <span className="font-medium text-foreground">
                                      {[
                                        esignPreview.driverInfo.brand,
                                        esignPreview.driverInfo.model,
                                        esignPreview.driverInfo.color,
                                      ]
                                        .filter(Boolean)
                                        .join(' ') || 'Theo cà vẹt xe'}{' '}
                                      ({esignPreview.driverInfo.seats} chỗ)
                                    </span>
                                  </div>
                                  <div>
                                    Địa bàn hoạt động:{' '}
                                    <span className="font-medium text-foreground">
                                      {esignPreview.driverInfo.operatingProvince}
                                    </span>
                                  </div>
                                  {esignPreview.isLinkedDriver !== false && (
                                    <div className="sm:col-span-2">
                                      HTX gốc (trên phù hiệu):{' '}
                                      <span className="font-medium text-foreground">
                                        {esignPreview.driverInfo.originalHtxName}
                                      </span>
                                    </div>
                                  )}
                                </div>
                              </div>

                              <div className="space-y-1">
                                <div className="font-semibold text-foreground">
                                  III. NỀN TẢNG CÔNG NGHỆ KẾT NỐI
                                </div>
                                <div className="pl-2 text-xs text-muted-foreground">
                                  {esignPreview.platform.name} (MST: {esignPreview.platform.taxCode}) —{' '}
                                  {esignPreview.platform.address}
                                </div>
                              </div>

                              <div className="space-y-1.5 border-t pt-3">
                                <div className="font-semibold text-foreground">IV. ĐIỀU KHOẢN THỎA THUẬN</div>
                                <ol className="list-decimal pl-4 space-y-1.5 text-xs text-muted-foreground leading-relaxed">
                                  {esignPreview.terms.map((term, idx) => (
                                    <li key={idx}>{term}</li>
                                  ))}
                                </ol>
                              </div>

                              {esignPreview.contractPdfSignedUrl ? (
                                <div className="border-t pt-3 flex flex-wrap items-center justify-between gap-2">
                                  <div className="text-xs text-muted-foreground">
                                    {esignPreview.htxApprovalStatus === 'HTX_APPROVED'
                                      ? 'Bản PDF hợp đồng đã có đủ chữ ký của Tài xế và HTX.'
                                      : 'Bản PDF hợp đồng hiện tại có chữ ký điện tử của bạn.'}
                                  </div>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    className="gap-1.5"
                                    onClick={() => openExternalPdf(esignPreview.contractPdfSignedUrl!)}
                                  >
                                    <ExternalLink className="h-4 w-4" />
                                    Xem / Tải PDF hợp đồng
                                  </Button>
                                </div>
                              ) : !esignPreview.canSign ? (
                                <div className="border-t pt-3 text-xs text-muted-foreground">
                                  {esignPreview.linkedHtx?.isActive === false
                                    ? `${esignPreview.isLinkedDriver === false ? 'HTX' : 'HTX liên kết'} hiện đang tạm ngưng hoạt động.`
                                    : 'Hồ sơ này chưa có bản PDF hợp đồng điện tử trên hệ thống (có thể đã được duyệt qua bản giấy).'}
                                </div>
                              ) : null}
                            </div>

                            {esignPreview.canSign && !esignResult && (
                              <div className="space-y-4 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/40 dark:bg-emerald-950/20 p-4">
                                <div className="flex items-center gap-2 text-sm font-semibold text-emerald-800 dark:text-emerald-300">
                                  <PenLine className="h-4 w-4" />
                                  Chữ ký điện tử của tài xế
                                </div>

                                <div className="flex items-start space-x-2.5">
                                  <Checkbox
                                    id="esign-agree"
                                    checked={esignAgreed}
                                    disabled={esignSubmitting}
                                    onCheckedChange={(checked) => setEsignAgreed(checked === true)}
                                  />
                                  <Label
                                    htmlFor="esign-agree"
                                    className="text-xs sm:text-sm leading-relaxed font-normal cursor-pointer"
                                  >
                                    Tôi đã đọc kỹ, kiểm tra đúng thông tin cá nhân/phương tiện và đồng ý toàn bộ điều khoản của Hợp đồng hợp tác kinh doanh điện tử này.
                                  </Label>
                                </div>

                                <SignaturePad
                                  ref={signaturePadRef}
                                  disabled={esignSubmitting}
                                  onChange={setEsignHasSignature}
                                  ariaLabel="Khung chữ ký tay của tài xế"
                                  hint="Ký tay rõ nét bằng ngón tay hoặc chuột vào khung trắng"
                                />

                                {esignError && (
                                  <div className="rounded-md border border-red-300 bg-red-50 dark:border-red-900/60 dark:bg-red-950/30 p-3 flex items-start gap-2 text-sm text-red-700 dark:text-red-300">
                                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                                    <span>{esignError}</span>
                                  </div>
                                )}

                                <Button
                                  type="button"
                                  className="w-full h-11 text-base bg-emerald-600 hover:bg-emerald-700 text-white"
                                  disabled={esignSubmitting || !esignAgreed || !esignHasSignature}
                                  onClick={() => void handleSubmitESign()}
                                >
                                  {esignSubmitting ? (
                                    <>
                                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                      Đang ký & tạo file PDF hợp đồng...
                                    </>
                                  ) : (
                                    <>
                                      <FileSignature className="mr-2 h-4 w-4" />
                                      Ký điện tử & Gửi hợp đồng
                                    </>
                                  )}
                                </Button>
                              </div>
                            )}
                          </div>
                        )}
                      </>
                    ) : null}
                  </TabsContent>

                  {/* TAB 2: Tải ảnh/PDF bản giấy (giữ song song nguyên vẹn) */}
                  <TabsContent value="paper" className="space-y-4 mt-0">
                    {submitResult && (
                      <div className="rounded-lg border border-green-300 bg-green-50 dark:border-green-900 dark:bg-green-950/30 p-4 space-y-1.5 text-sm text-green-900 dark:text-green-200">
                        <div className="flex items-center gap-2 font-semibold text-green-800 dark:text-green-300">
                          <CheckCircle2 className="h-5 w-5 text-green-600" />
                          Nộp hợp đồng thành công!
                        </div>
                        <p>
                          Hệ thống đã ghi nhận <strong>{submitResult.fileCount} tệp</strong> hợp đồng của bạn và chuyển tới{' '}
                          <strong>{submitResult.htxName}</strong> để kiểm tra và duyệt tài khoản.
                        </p>
                        <p className="text-xs text-green-700 dark:text-green-400">
                          Khi tài khoản được duyệt, ứng dụng ViGo Tài Xế sẽ gửi thông báo để bạn bật Sẵn sàng nhận chuyến.
                        </p>
                      </div>
                    )}

                    {lookup.isApproved ? (
                      <div className="rounded-lg border border-green-200 bg-green-50/70 p-4 flex items-start gap-2.5 text-sm text-green-900">
                        <ShieldCheck className="h-5 w-5 text-green-600 shrink-0 mt-0.5" />
                        <div>
                          Tài khoản của bạn đã được duyệt kích hoạt trên ViGo. Bạn có thể mở app ViGo Tài Xế để nhận chuyến ngay!
                        </div>
                      </div>
                    ) : isHtxInactive ? (
                      <div className="rounded-lg border border-red-300 bg-red-50 dark:border-red-900/60 dark:bg-red-950/30 p-4 flex items-start gap-2.5 text-sm text-red-900 dark:text-red-200">
                        <AlertTriangle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
                        <div>
                          {lookup.isLinkedDriver === false ? 'HTX' : 'HTX liên kết'}{' '}
                          <strong>{lookup.htx.name}</strong> hiện đang tạm ngưng hoạt động — không thể nộp hợp đồng lúc này.
                        </div>
                      </div>
                    ) : (
                      <form onSubmit={handleSubmitContract} className="space-y-4">
                        {lookup.submittedFileCount > 0 && !submitResult && (
                          <div className="rounded-md border border-blue-200 bg-blue-50/70 dark:border-blue-900 dark:bg-blue-950/30 p-3 text-xs text-blue-900 dark:text-blue-200">
                            Bạn đã nộp {lookup.submittedFileCount} tệp hợp đồng bản giấy
                            {lookup.linkedContractUploadedAt
                              ? ` lúc ${formatVnDateTime(lookup.linkedContractUploadedAt)}`
                              : ''}
                            . Nếu ảnh bị mờ hoặc cần bổ sung, bạn có thể tải lại bộ tệp mới bên dưới (sẽ thay thế bộ cũ).
                          </div>
                        )}

                        {lookup.requiresPlateVerify && (
                          <div className="space-y-1.5">
                            <Label htmlFor="plate-last4">
                              Nhập 4 số cuối biển số xe để xác minh <span className="text-red-500">*</span>
                            </Label>
                            <Input
                              id="plate-last4"
                              inputMode="text"
                              placeholder="VD: 2577 (hoặc nhập đầy đủ biển số)"
                              value={plateLast4}
                              onChange={(e) => {
                                setPlateLast4(e.target.value);
                                if (esignPreview) {
                                  setEsignPreview(null);
                                  setEsignAgreed(false);
                                  setEsignHasSignature(false);
                                }
                              }}
                              disabled={submitting}
                              className="text-base"
                            />
                          </div>
                        )}

                        <div className="space-y-2">
                          <Label>
                            Ảnh chụp các trang hợp đồng đã ký hoặc tệp PDF <span className="text-red-500">*</span>
                          </Label>
                          <input
                            ref={fileInputRef}
                            type="file"
                            accept="image/jpeg,image/png,image/webp,application/pdf,.pdf,.jpg,.jpeg,.png,.webp"
                            multiple
                            className="hidden"
                            onChange={handleFilesSelected}
                          />
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => fileInputRef.current?.click()}
                            className="w-full rounded-lg border-2 border-dashed border-muted-foreground/30 hover:border-primary/60 bg-muted/20 p-6 text-center transition-colors flex flex-col items-center gap-2"
                          >
                            <Upload className="h-7 w-7 text-primary" />
                            <div className="text-sm font-medium">
                              Bấm để chọn ảnh chụp hợp đồng hoặc tệp PDF
                            </div>
                            <div className="text-xs text-muted-foreground">
                              Hỗ trợ JPG, PNG, WEBP, PDF · Tối đa {MAX_FILES} tệp (mỗi tệp ≤ {MAX_FILE_MB}MB)
                            </div>
                          </button>

                          {previews.length > 0 && (
                            <div className="space-y-2 pt-2">
                              <div className="text-xs font-medium text-muted-foreground">
                                Đã chọn {previews.length} tệp:
                              </div>
                              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                                {previews.map((item, idx) => (
                                  <div
                                    key={`${item.file.name}-${idx}`}
                                    className="relative rounded-md border bg-background overflow-hidden"
                                  >
                                    {item.url ? (
                                      /* eslint-disable-next-line @next/next/no-img-element */
                                      <img
                                        src={item.url}
                                        alt={item.file.name}
                                        className="h-28 w-full object-cover"
                                      />
                                    ) : (
                                      <div className="h-28 flex flex-col items-center justify-center p-2 text-center bg-muted/40">
                                        <FileText className="h-7 w-7 text-primary mb-1" />
                                        <span className="text-[11px] font-medium line-clamp-2 break-all">
                                          {item.file.name}
                                        </span>
                                      </div>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveFile(idx)}
                                      className="absolute top-1 right-1 rounded-full bg-black/65 p-1 text-white hover:bg-red-600"
                                      aria-label={`Xoá ${item.file.name}`}
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>

                        {submitError && (
                          <div className="rounded-md border border-red-300 bg-red-50 dark:border-red-900/60 dark:bg-red-950/30 p-3 flex items-start gap-2 text-sm text-red-700 dark:text-red-300">
                            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                            <span>{submitError}</span>
                          </div>
                        )}

                        <Button
                          type="submit"
                          className="w-full h-11 text-base bg-green-600 hover:bg-green-700 text-white"
                          disabled={submitting || selectedFiles.length === 0}
                        >
                          {submitting ? (
                            <>
                              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                              Đang tải hợp đồng lên...
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="mr-2 h-4 w-4" />
                              Gửi hợp đồng đã ký ({selectedFiles.length} tệp)
                            </>
                          )}
                        </Button>
                      </form>
                    )}
                  </TabsContent>
                </Tabs>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}

export default function HtxPublicContractSubmitPage() {
  return (
    <React.Suspense
      fallback={
        <div className="min-h-dvh flex items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      }
    >
      <ContractSubmitContent />
    </React.Suspense>
  );
}
