'use client';

import React from 'react';
import { useSearchParams } from 'next/navigation';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Download,
  FileText,
  Loader2,
  Phone,
  Search,
  Trash2,
  Upload,
  ShieldCheck,
} from 'lucide-react';
import {
  publicGetHtxContractTemplate,
  publicLookupLinkedContractDriver,
  publicSubmitLinkedContract,
  type PublicHtxContractTemplate,
  type PublicLinkedContractLookupResult,
} from '@/lib/api';
import { getImageUrl } from '@/lib/utils';

const MAX_FILES = 10;
const MAX_FILE_MB = 15;

function ContractSubmitContent() {
  const searchParams = useSearchParams();
  const tcParam = searchParams.get('tc')?.trim() || '';

  const [companyInfo, setCompanyInfo] = React.useState<PublicHtxContractTemplate | null>(null);
  const [phone, setPhone] = React.useState('');
  const [plateLast4, setPlateLast4] = React.useState('');
  const [lookupLoading, setLookupLoading] = React.useState(false);
  const [lookupError, setLookupError] = React.useState<string | null>(null);
  const [lookup, setLookup] = React.useState<PublicLinkedContractLookupResult | null>(null);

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
    setPlateLast4('');
    setSelectedFiles([]);
    try {
      const res = await publicLookupLinkedContractDriver(cleaned);
      setLookup(res);
    } catch (err: any) {
      setLookup(null);
      setLookupError(err?.message || 'Không tìm thấy hồ sơ tài xế liên kết.');
    } finally {
      setLookupLoading(false);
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
        phone.trim(),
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

  return (
    <div className="min-h-dvh bg-slate-50 dark:bg-zinc-950 py-6 px-3 sm:px-4">
      <div className="mx-auto max-w-xl space-y-5">
        {/* Header thương hiệu */}
        <div className="flex flex-col items-center text-center space-y-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/vigo-wordmark.png" alt="ViiGO" className="h-8 w-auto" />
          <h1 className="text-xl sm:text-2xl font-bold text-foreground">
            Nộp Hợp Đồng HTX Liên Kết
          </h1>
          <p className="text-sm text-muted-foreground max-w-md">
            Tải mẫu hợp đồng, ký tên và gửi ảnh chụp hoặc tệp PDF hợp đồng đã ký để HTX kiểm tra và duyệt kích hoạt tài khoản ViGo.
          </p>
        </div>

        {/* Thẻ mẫu hợp đồng (hiển thị ngay nếu mở link có ?tc=... hoặc sau khi tra SĐT) */}
        {activeHtx && (
          <Card className="border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/40 dark:bg-indigo-950/20">
            <CardContent className="p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                    <Building2 className="h-3.5 w-3.5" />
                    HTX liên kết tiếp nhận hồ sơ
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
                        Tải về, in/ký tên rồi chụp ảnh rõ nét hoặc lưu PDF để tải lên bên dưới
                      </div>
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    className="gap-1.5 shrink-0"
                    onClick={() => window.open(getImageUrl(activeHtx.contractTemplateUrl!), '_blank')}
                  >
                    <Download className="h-4 w-4" />
                    Tải mẫu HĐ
                  </Button>
                </div>
              ) : (
                <div className="rounded-md border border-dashed bg-background/70 p-3 text-xs text-muted-foreground">
                  Nếu bạn đã nhận bản mẫu hợp đồng từ nhóm Zalo của HTX, hãy ký tên và tải ảnh chụp / PDF ở bước dưới đây.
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
                onChange={(e) => setPhone(e.target.value)}
                disabled={lookupLoading || submitting}
                className="flex-1 text-base"
              />
              <Button type="submit" disabled={lookupLoading || submitting} className="gap-1.5">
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

        {/* Bước 2: Xác minh & Tải lên hợp đồng đã ký */}
        {lookup && (
          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-base">Bước 2: Tải lên hợp đồng đã ký</CardTitle>
                {lookup.isApproved ? (
                  <Badge className="bg-green-100 text-green-800">Đã duyệt kích hoạt</Badge>
                ) : lookup.hasSubmittedContract ? (
                  <Badge className="bg-blue-100 text-blue-800">
                    Đã nộp {lookup.submittedFileCount} tệp · Chờ HTX duyệt
                  </Badge>
                ) : (
                  <Badge className="bg-amber-100 text-amber-800">Chưa nộp hợp đồng</Badge>
                )}
              </div>
              <CardDescription>
                Hồ sơ: <span className="font-semibold text-foreground">{lookup.maskedName}</span>
                {lookup.maskedPlate ? (
                  <> · Biển số: <span className="font-semibold text-foreground">{lookup.maskedPlate}</span></>
                ) : null}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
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
              ) : lookup.isBanned ? (
                <div className="rounded-lg border border-red-200 bg-red-50/70 p-4 flex items-start gap-2.5 text-sm text-red-900">
                  <AlertTriangle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
                  <div>Tài khoản hiện đang bị khoá. Vui lòng liên hệ bộ phận hỗ trợ ViGo.</div>
                </div>
              ) : (
                <form onSubmit={handleSubmitContract} className="space-y-4">
                  {lookup.hasSubmittedContract && !submitResult && (
                    <div className="rounded-md border border-blue-200 bg-blue-50/70 dark:border-blue-900 dark:bg-blue-950/30 p-3 text-xs text-blue-900 dark:text-blue-200">
                      Bạn đã nộp {lookup.submittedFileCount} tệp hợp đồng
                      {lookup.linkedContractUploadedAt
                        ? ` lúc ${new Date(lookup.linkedContractUploadedAt).toLocaleString('vi-VN')}`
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
                        inputMode="numeric"
                        placeholder="VD: 2577 (hoặc nhập đầy đủ biển số)"
                        value={plateLast4}
                        onChange={(e) => setPlateLast4(e.target.value)}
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
