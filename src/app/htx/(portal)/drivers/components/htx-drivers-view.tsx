'use client';

import React from 'react';
import { Card } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { Switch } from '@/components/ui/switch';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { HtxBanConfirmDialog, HtxUnbanConfirmDialog } from './htx-ban-dialogs';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { SignaturePad, type SignaturePadHandle } from '@/components/ui/signature-pad';
import {
  Loader2,
  Car,
  User,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  FileText,
  FileSignature,
  CheckCircle2,
  XCircle,
  Eye,
  Ban,
  LockOpen,
  AlertTriangle,
  Building2,
  Upload,
  Copy,
  ExternalLink,
  Trash2,
  MessageSquare,
  PenLine,
  Stamp,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import {
  htxBanDriver,
  htxDeleteContractTemplate,
  htxDeleteMySignatureAsset,
  htxGetMe,
  htxListDrivers,
  htxToggleDriverActive,
  htxUnbanDriver,
  htxUploadContractTemplate,
  htxUploadMySignatureAsset,
  type HtxDriverRow,
} from '@/lib/api';
import type { TransportCompany } from '@/lib/types';
import { getImageUrl } from '@/lib/utils';
import { HtxContractDialog } from './htx-contract-dialog';
import { HtxApprovalBadge, HtxDriverDetailDialog } from './htx-driver-detail-dialog';
import {
  DRIVER_ONLINE_HINT,
  driverOnlineState,
  type DriverOnlineState,
} from '@/lib/driver-presence';

type ApprovalTab = 'all' | 'unsubmitted' | 'pending' | 'true' | 'false';
type OnlineStateFilter = '' | DriverOnlineState;
type ActiveFilter = '' | 'true' | 'false';
type BanFilter = '' | 'true' | 'false';
type ContractFilter = '' | 'true' | 'false';

const formatCurrency = (n: number) =>
  new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 }).format(n);

// `status` chỉ là trạng thái KHAI BÁO — tài bỏ app vẫn ONLINE mãi. Ưu tiên kiểm tra
// khoá cứng / tạm dừng trước, rồi mới kết hợp tín hiệu Redis (`presence`) qua `driverOnlineState`.
const statusBadge = (driver: Pick<HtxDriverRow, 'status' | 'presence' | 'isActive' | 'isBanned'>) => {
  if (driver.isBanned) {
    return (
      <Badge variant="destructive" className="gap-1 whitespace-nowrap">
        <Ban className="h-3 w-3 shrink-0" />
        Đã khoá
      </Badge>
    );
  }
  if (!driver.isActive) {
    return <Badge variant="secondary" className="whitespace-nowrap">Tạm dừng</Badge>;
  }
  const state = driverOnlineState(driver.status, driver.presence);
  switch (state) {
    case 'online':
      return <Badge className="whitespace-nowrap bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-400">Sẵn sàng</Badge>;
    case 'busy':
      return <Badge className="whitespace-nowrap bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-400">Đang chở khách</Badge>;
    case 'idle':
      return (
        <Badge
          title={DRIVER_ONLINE_HINT.idle}
          className="whitespace-nowrap bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-400"
        >
          Chờ tín hiệu
        </Badge>
      );
    case 'stale':
      return (
        <Badge
          title={DRIVER_ONLINE_HINT.stale}
          className="whitespace-nowrap bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-400"
        >
          Mất kết nối
        </Badge>
      );
    case 'unknown':
      return (
        <Badge title={DRIVER_ONLINE_HINT.unknown} variant="outline" className="whitespace-nowrap">
          Không rõ
        </Badge>
      );
    default:
      return <Badge variant="secondary" className="whitespace-nowrap">Ngoại tuyến</Badge>;
  }
};

export interface HtxDriversViewProps {
  scope?: 'direct' | 'linked';
}

export function HtxDriversView({ scope = 'direct' }: HtxDriversViewProps) {
  const isLinkedView = scope === 'linked';
  const { toast } = useToast();
  const [drivers, setDrivers] = React.useState<HtxDriverRow[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);
  const [pendingId, setPendingId] = React.useState<string | null>(null);
  const [presenceUnavailable, setPresenceUnavailable] = React.useState(false);

  const [tab, setTab] = React.useState<ApprovalTab>('all');
  const [search, setSearch] = React.useState('');
  const [onlineStateFilter, setOnlineStateFilter] = React.useState<OnlineStateFilter>('');
  const [activeFilter, setActiveFilter] = React.useState<ActiveFilter>('');
  const [banFilter, setBanFilter] = React.useState<BanFilter>('');
  const [contractFilter, setContractFilter] = React.useState<ContractFilter>('');

  const [company, setCompany] = React.useState<TransportCompany | null>(null);
  const [uploadingTemplate, setUploadingTemplate] = React.useState(false);
  const [deletingTemplate, setDeletingTemplate] = React.useState(false);
  const templateInputRef = React.useRef<HTMLInputElement | null>(null);

  const [uploadingSigKind, setUploadingSigKind] = React.useState<'signature' | 'stamp' | null>(null);
  const [deletingSigKind, setDeletingSigKind] = React.useState<'signature' | 'stamp' | null>(null);
  const [drawSigDialogOpen, setDrawSigDialogOpen] = React.useState(false);
  const [drawSigHasContent, setDrawSigHasContent] = React.useState(false);
  const drawSigPadRef = React.useRef<SignaturePadHandle | null>(null);
  const htxSignatureInputRef = React.useRef<HTMLInputElement | null>(null);
  const htxStampInputRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    if (typeof htxGetMe !== 'function') return;
    let cancelled = false;
    htxGetMe()
      .then((c) => {
        if (!cancelled) setCompany(c);
      })
      .catch(() => {
        /* best-effort */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleCompanyUpdated = React.useCallback((partial: Partial<TransportCompany>) => {
    setCompany((prev) => (prev ? { ...prev, ...partial } : prev));
  }, []);

  const [selectedContractDriver, setSelectedContractDriver] = React.useState<HtxDriverRow | null>(null);
  const [isContractOpen, setIsContractOpen] = React.useState(false);
  const [selectedDetailDriver, setSelectedDetailDriver] = React.useState<HtxDriverRow | null>(null);
  const [isDetailOpen, setIsDetailOpen] = React.useState(false);

  const [banTarget, setBanTarget] = React.useState<HtxDriverRow | null>(null);
  const [banReason, setBanReason] = React.useState('');
  const [banNote, setBanNote] = React.useState('');
  const [isBanning, setIsBanning] = React.useState(false);

  const [unbanTarget, setUnbanTarget] = React.useState<HtxDriverRow | null>(null);
  const [unbanNote, setUnbanNote] = React.useState('');
  const [isUnbanning, setIsUnbanning] = React.useState(false);

  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(20);
  const [total, setTotal] = React.useState(0);
  const [totalPages, setTotalPages] = React.useState(1);

  const load = React.useCallback(async () => {
    setIsLoading(true);
    try {
      const result = await htxListDrivers({
        page,
        limit: pageSize,
        search: search || undefined,
        isApproved: tab === 'all' ? undefined : tab,
        onlineState: onlineStateFilter || undefined,
        isActive: activeFilter || undefined,
        isBanned: banFilter || undefined,
        ...(isLinkedView ? { scope: 'linked', hasContract: contractFilter || undefined } : {}),
      });
      setDrivers(result.data);
      setTotal(result.meta.total);
      setTotalPages(Math.max(1, result.meta.totalPages));
      setPresenceUnavailable(Boolean(result.meta.presenceUnavailable));
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Không tải được danh sách tài xế', description: err.message });
    } finally {
      setIsLoading(false);
    }
  }, [page, pageSize, search, tab, onlineStateFilter, activeFilter, banFilter, contractFilter, isLinkedView, toast]);

  React.useEffect(() => {
    const timer = setTimeout(load, 400);
    return () => clearTimeout(timer);
  }, [load]);

  const handleToggle = async (driver: HtxDriverRow) => {
    setPendingId(driver.id);
    setDrivers((prev) => prev.map((d) => (d.id === driver.id ? { ...d, isActive: !d.isActive } : d)));
    try {
      const result = await htxToggleDriverActive(driver.id);
      setDrivers((prev) => prev.map((d) => (d.id === driver.id ? { ...d, isActive: result.isActive } : d)));
      toast({
        title: result.isActive ? 'Đã kích hoạt' : 'Đã tạm dừng',
        description: `${driver.fullName ?? driver.phone ?? 'Tài xế'} ${result.isActive ? 'sẽ tiếp tục nhận chuyến.' : 'sẽ không nhận thêm chuyến mới.'}`,
      });
    } catch (err: any) {
      setDrivers((prev) => prev.map((d) => (d.id === driver.id ? { ...d, isActive: driver.isActive } : d)));
      toast({ variant: 'destructive', title: 'Lỗi', description: err.message });
    } finally {
      setPendingId(null);
    }
  };

  const handleConfirmBan = async () => {
    if (!banTarget || !banReason.trim()) return;
    setIsBanning(true);
    try {
      await htxBanDriver(banTarget.id, banReason, banNote);
      toast({
        title: 'Đã khoá tài khoản tài xế',
        description: `${banTarget.fullName ?? banTarget.phone ?? 'Tài xế'} đã bị đăng xuất và ngừng nhận chuyến.`,
      });
      setBanTarget(null);
      setBanReason('');
      setBanNote('');
      await load();
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Không thể khoá tài khoản', description: err.message });
    } finally {
      setIsBanning(false);
    }
  };

  const handleConfirmUnban = async () => {
    if (!unbanTarget) return;
    setIsUnbanning(true);
    try {
      await htxUnbanDriver(unbanTarget.id, unbanNote);
      toast({
        title: 'Đã mở khoá tài khoản',
        description: `${unbanTarget.fullName ?? unbanTarget.phone ?? 'Tài xế'} đã có thể đăng nhập lại.`,
      });
      setUnbanTarget(null);
      setUnbanNote('');
      await load();
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Không thể mở khoá tài khoản', description: err.message });
    } finally {
      setIsUnbanning(false);
    }
  };

  const onTabChange = (v: string) => {
    setTab(v as ApprovalTab);
    setPage(1);
  };

  const onFilterChange = <T,>(setter: React.Dispatch<React.SetStateAction<T>>, value: T) => {
    setter(value);
    setPage(1);
  };

  const publicSubmitLink = React.useMemo(() => {
    const origin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'https://htx.vigogroup.vn';
    return company?.id
      ? `${origin}/htx/contract-submit?tc=${encodeURIComponent(company.id)}`
      : `${origin}/htx/contract-submit`;
  }, [company?.id]);

  const handleUploadTemplate = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingTemplate(true);
    try {
      const updated = await htxUploadContractTemplate(file);
      setCompany((prev) =>
        prev
          ? {
              ...prev,
              contractTemplateUrl: updated.contractTemplateUrl,
              contractTemplateName: updated.contractTemplateName,
              contractTemplateUpdatedAt: updated.contractTemplateUpdatedAt,
            }
          : prev,
      );
      toast({
        title: 'Đã tải lên mẫu hợp đồng',
        description: `Mẫu "${updated.contractTemplateName ?? file.name}" đã sẵn sàng cho tài xế tải về ký.`,
      });
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Không thể tải lên mẫu hợp đồng', description: err.message });
    } finally {
      setUploadingTemplate(false);
    }
  };

  const handleDeleteTemplate = async () => {
    setDeletingTemplate(true);
    try {
      await htxDeleteContractTemplate();
      setCompany((prev) =>
        prev
          ? {
              ...prev,
              contractTemplateUrl: null,
              contractTemplateName: null,
              contractTemplateUpdatedAt: null,
            }
          : prev,
      );
      toast({ title: 'Đã gỡ mẫu hợp đồng' });
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Không thể gỡ mẫu hợp đồng', description: err.message });
    } finally {
      setDeletingTemplate(false);
    }
  };

  const handleUploadHtxSignatureAsset = async (
    kind: 'signature' | 'stamp',
    fileOrBlob: File | Blob,
    filename?: string,
  ) => {
    setUploadingSigKind(kind);
    try {
      const updated = await htxUploadMySignatureAsset(kind, fileOrBlob, filename);
      setCompany((prev) =>
        prev
          ? {
              ...prev,
              htxSignatureUrl: updated.htxSignatureUrl,
              htxSignatureSignedUrl: updated.htxSignatureSignedUrl,
              htxStampUrl: updated.htxStampUrl,
              htxStampSignedUrl: updated.htxStampSignedUrl,
            }
          : prev,
      );
      toast({
        title: kind === 'stamp' ? 'Đã lưu con dấu HTX' : 'Đã lưu chữ ký đại diện HTX',
        description: 'Bạn có thể dùng chữ ký/con dấu này để ký điện tử 1 bước cho tài xế.',
      });
      if (kind === 'signature') {
        setDrawSigDialogOpen(false);
        setDrawSigHasContent(false);
      }
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: kind === 'stamp' ? 'Không thể tải con dấu' : 'Không thể lưu chữ ký',
        description: err?.message || 'Vui lòng thử lại.',
      });
    } finally {
      setUploadingSigKind(null);
    }
  };

  const handleDeleteHtxSignatureAsset = async (kind: 'signature' | 'stamp') => {
    setDeletingSigKind(kind);
    try {
      const updated = await htxDeleteMySignatureAsset(kind);
      setCompany((prev) =>
        prev
          ? {
              ...prev,
              htxSignatureUrl: updated.htxSignatureUrl,
              htxSignatureSignedUrl: updated.htxSignatureSignedUrl,
              htxStampUrl: updated.htxStampUrl,
              htxStampSignedUrl: updated.htxStampSignedUrl,
            }
          : prev,
      );
      toast({ title: kind === 'stamp' ? 'Đã gỡ con dấu HTX' : 'Đã gỡ chữ ký HTX' });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Không thể gỡ ảnh',
        description: err?.message || 'Vui lòng thử lại.',
      });
    } finally {
      setDeletingSigKind(null);
    }
  };

  const handleSaveDrawnHtxSignature = async () => {
    if (!drawSigPadRef.current || drawSigPadRef.current.isEmpty()) {
      toast({
        variant: 'destructive',
        title: 'Chưa có chữ ký',
        description: 'Vui lòng vẽ chữ ký rõ nét vào khung trước khi lưu.',
      });
      return;
    }
    try {
      const blob = await drawSigPadRef.current.toPngBlob();
      await handleUploadHtxSignatureAsset('signature', blob, 'htx-signature.png');
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Không thể lưu chữ ký',
        description: err?.message || 'Vui lòng thử lại.',
      });
    }
  };

  const handleCopyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast({ title: `Đã sao chép ${label}` });
    } catch {
      toast({ variant: 'destructive', title: 'Không thể sao chép', description: text });
    }
  };

  const columnCount = isLinkedView ? 7 : 6;

  const signatureStampBar = (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
      {/* Chữ ký đại diện */}
      <div className="flex items-center justify-between gap-3 rounded-md border bg-background/80 p-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="h-11 w-20 rounded border bg-white flex items-center justify-center overflow-hidden shrink-0">
            {company?.htxSignatureSignedUrl ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={company.htxSignatureSignedUrl}
                alt="Chữ ký đại diện HTX"
                className="max-h-full max-w-full object-contain p-0.5"
              />
            ) : (
              <PenLine className="h-4 w-4 text-slate-400" />
            )}
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold">Chữ ký đại diện HTX</div>
            <div className="text-[11px] text-muted-foreground">
              {company?.htxSignatureSignedUrl
                ? 'Đã lưu — dùng khi ký điện tử 1 bước'
                : 'Chưa lưu (có thể vẽ tay hoặc tải ảnh PNG/JPG)'}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <input
            ref={htxSignatureInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void handleUploadHtxSignatureAsset('signature', f);
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 px-2 text-xs gap-1"
            disabled={uploadingSigKind === 'signature'}
            onClick={() => {
              setDrawSigHasContent(false);
              setDrawSigDialogOpen(true);
            }}
          >
            <PenLine className="h-3 w-3" />
            Vẽ
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 px-2 text-xs gap-1"
            disabled={uploadingSigKind === 'signature'}
            onClick={() => htxSignatureInputRef.current?.click()}
          >
            {uploadingSigKind === 'signature' ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Upload className="h-3 w-3" />
            )}
            Tải ảnh
          </Button>
          {company?.htxSignatureUrl && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-destructive hover:text-destructive"
              disabled={deletingSigKind === 'signature'}
              onClick={() => void handleDeleteHtxSignatureAsset('signature')}
              title="Gỡ chữ ký HTX"
            >
              {deletingSigKind === 'signature' ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Trash2 className="h-3 w-3" />
              )}
            </Button>
          )}
        </div>
      </div>

      {/* Con dấu đỏ HTX */}
      <div className="flex items-center justify-between gap-3 rounded-md border bg-background/80 p-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="h-11 w-14 rounded border bg-white flex items-center justify-center overflow-hidden shrink-0">
            {company?.htxStampSignedUrl ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={company.htxStampSignedUrl}
                alt="Con dấu đỏ HTX"
                className="max-h-full max-w-full object-contain p-0.5"
              />
            ) : (
              <Stamp className="h-4 w-4 text-slate-400" />
            )}
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold">Con dấu đỏ HTX (tuỳ chọn)</div>
            <div className="text-[11px] text-muted-foreground">
              {company?.htxStampSignedUrl
                ? 'Đã lưu — tự động đóng dấu lên PDF hợp đồng'
                : 'Tải ảnh con dấu nền trong suốt (PNG) hoặc nền trắng'}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <input
            ref={htxStampInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void handleUploadHtxSignatureAsset('stamp', f);
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 px-2 text-xs gap-1"
            disabled={uploadingSigKind === 'stamp'}
            onClick={() => htxStampInputRef.current?.click()}
          >
            {uploadingSigKind === 'stamp' ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Upload className="h-3 w-3" />
            )}
            {company?.htxStampUrl ? 'Đổi dấu' : 'Tải dấu'}
          </Button>
          {company?.htxStampUrl && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-destructive hover:text-destructive"
              disabled={deletingSigKind === 'stamp'}
              onClick={() => void handleDeleteHtxSignatureAsset('stamp')}
              title="Gỡ con dấu HTX"
            >
              {deletingSigKind === 'stamp' ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Trash2 className="h-3 w-3" />
              )}
            </Button>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">
          {isLinkedView ? 'Tài xế liên kết' : 'Tài xế của HTX'}
        </h1>
        <p className="text-sm text-muted-foreground">
          {isLinkedView
            ? 'Quản lý hồ sơ tài xế chuyển về qua HTX liên kết — xem hồ sơ chi tiết, kiểm tra hợp đồng đã ký, duyệt / từ chối, tạm dừng hoặc khoá tài khoản.'
            : 'Xem hồ sơ chi tiết, duyệt / từ chối tài xế, ký hợp đồng, tạm dừng hoặc khoá tài khoản từng tài xế.'}
        </p>
      </div>

      {isLinkedView && (
        <Card className="p-4 border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/40 dark:bg-indigo-950/20">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <FileText className="h-4 w-4 text-indigo-600 shrink-0" />
                <h2 className="text-sm font-semibold">Mẫu hợp đồng & Link nộp hợp đồng cho tài xế</h2>
              </div>
              {company?.contractTemplateUrl ? (
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span>
                    Mẫu hiện tại:{' '}
                    <span className="font-medium text-foreground">
                      {company.contractTemplateName || 'Mẫu hợp đồng HTX'}
                    </span>
                  </span>
                  {company.contractTemplateUpdatedAt && (
                    <span>
                      · Cập nhật {new Date(company.contractTemplateUpdatedAt).toLocaleDateString('vi-VN')}
                    </span>
                  )}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Tải lên mẫu hợp đồng (PDF / Word / Ảnh) để tài xế mở link tải về ký và gửi lại ảnh/PDF hợp đồng đã ký trước khi duyệt.
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={templateInputRef}
                type="file"
                accept=".pdf,.doc,.docx,image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={handleUploadTemplate}
              />
              {company?.contractTemplateUrl && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs gap-1.5"
                    onClick={() => window.open(getImageUrl(company.contractTemplateUrl!), '_blank')}
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Xem mẫu
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-8 text-xs text-destructive hover:text-destructive gap-1"
                    disabled={deletingTemplate}
                    onClick={() => void handleDeleteTemplate()}
                  >
                    {deletingTemplate ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                    Gỡ mẫu
                  </Button>
                </>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 text-xs gap-1.5"
                disabled={uploadingTemplate}
                onClick={() => templateInputRef.current?.click()}
              >
                {uploadingTemplate ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                {company?.contractTemplateUrl ? 'Đổi mẫu HĐ' : 'Tải mẫu HĐ lên'}
              </Button>
              <Button
                type="button"
                size="sm"
                className="h-8 text-xs gap-1.5"
                onClick={() => void handleCopyText(publicSubmitLink, 'link nộp hợp đồng')}
              >
                <Copy className="h-3.5 w-3.5" />
                Copy link gửi tài xế
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="h-8 text-xs gap-1.5"
                onClick={() =>
                  void handleCopyText(
                    `Chào anh/chị tài xế, để ${company?.name || 'HTX liên kết'} duyệt kích hoạt tài khoản ViGo, anh/chị vui lòng bấm vào link dưới đây để ký điện tử trực tiếp hợp đồng liên kết (hoặc tải ảnh/PDF bản giấy nếu đã ký giấy):\n${publicSubmitLink}\n(Nhập SĐT đăng ký app ViGo và 4 số cuối biển số xe để xác nhận nhé ạ!)`,
                    'tin nhắn mẫu gửi nhóm Zalo',
                  )
                }
              >
                <MessageSquare className="h-3.5 w-3.5" />
                Copy tin nhắn Zalo
              </Button>
            </div>
          </div>

          {/* Chữ ký & con dấu điện tử mặc định của HTX */}
          <div className="mt-4 pt-4 border-t border-indigo-200/70 dark:border-indigo-900/50">
            {signatureStampBar}
          </div>
        </Card>
      )}

      {!isLinkedView && company && (
        <Card className="p-3.5 border-slate-200 dark:border-zinc-800 bg-muted/20">
          {signatureStampBar}
        </Card>
      )}

      <Tabs value={tab} onValueChange={onTabChange}>
        <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1 sm:w-auto">
          <TabsTrigger value="all">Tất cả</TabsTrigger>
          <TabsTrigger value="unsubmitted">Chưa nộp hồ sơ</TabsTrigger>
          <TabsTrigger value="pending">Chờ duyệt</TabsTrigger>
          <TabsTrigger value="true">Đã duyệt</TabsTrigger>
          <TabsTrigger value="false">Từ chối</TabsTrigger>
        </TabsList>
      </Tabs>

      <div
        className={cn(
          'grid grid-cols-1 gap-2.5 sm:grid-cols-2',
          isLinkedView ? 'xl:grid-cols-5' : 'xl:grid-cols-4',
        )}
      >
        <div className={cn('relative', isLinkedView && 'sm:col-span-2 xl:col-span-1')}>
          <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-9"
            placeholder="Tên, SĐT, biển số..."
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          />
        </div>
        {isLinkedView && (
          <Select
            value={contractFilter || 'ALL'}
            onValueChange={(v) => onFilterChange(setContractFilter, (v === 'ALL' ? '' : v) as ContractFilter)}
          >
            <SelectTrigger><SelectValue placeholder="Hợp đồng đã ký" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">Tất cả hợp đồng</SelectItem>
              <SelectItem value="true">Đã nộp hợp đồng</SelectItem>
              <SelectItem value="false">Chưa nộp hợp đồng</SelectItem>
            </SelectContent>
          </Select>
        )}
        <Select
          value={onlineStateFilter || 'ALL'}
          onValueChange={(v) => onFilterChange(setOnlineStateFilter, (v === 'ALL' ? '' : v) as OnlineStateFilter)}
        >
          <SelectTrigger><SelectValue placeholder="Trạng thái trực tuyến" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">Tất cả trạng thái</SelectItem>
            <SelectItem value="online">Sẵn sàng (đang kết nối)</SelectItem>
            <SelectItem value="busy">Đang chở khách</SelectItem>
            <SelectItem value="idle">Chờ tín hiệu</SelectItem>
            <SelectItem value="stale">Mất kết nối</SelectItem>
            <SelectItem value="offline">Ngoại tuyến</SelectItem>
          </SelectContent>
        </Select>
        <Select
          value={activeFilter || 'ALL'}
          onValueChange={(v) => onFilterChange(setActiveFilter, (v === 'ALL' ? '' : v) as ActiveFilter)}
        >
          <SelectTrigger><SelectValue placeholder="HTX kích hoạt" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">Tất cả</SelectItem>
            <SelectItem value="true">Đang hoạt động</SelectItem>
            <SelectItem value="false">Tạm dừng</SelectItem>
          </SelectContent>
        </Select>
        <Select
          value={banFilter || 'ALL'}
          onValueChange={(v) => onFilterChange(setBanFilter, (v === 'ALL' ? '' : v) as BanFilter)}
        >
          <SelectTrigger><SelectValue placeholder="Tài khoản" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">Mọi tài khoản</SelectItem>
            <SelectItem value="false">Chưa khoá</SelectItem>
            <SelectItem value="true">Đang bị khoá</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {presenceUnavailable && (
        <div className="rounded-md border border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/30 p-3 flex items-center gap-2 text-xs text-amber-900 dark:text-amber-200">
          <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
          <span>Không kiểm tra được tín hiệu kết nối thời gian thực (tạm hiển thị theo trạng thái tự khai của tài xế).</span>
        </div>
      )}

      <Card className="overflow-hidden">
        <Table stackBelow="2xl">
          <TableHeader>
            <TableRow>
              <TableHead>Tài xế</TableHead>
              {isLinkedView && <TableHead>HTX gốc</TableHead>}
              <TableHead>Hồ sơ duyệt</TableHead>
              <TableHead className="text-center">Hợp đồng</TableHead>
              <TableHead className="text-right">Chuyến · Thu nhập</TableHead>
              <TableHead>Trạng thái</TableHead>
              <TableHead className="text-right">Hoạt động</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow>
                <TableCell colSpan={columnCount} className="h-24 text-center">
                  <Loader2 className="mx-auto h-8 w-8 animate-spin text-primary" />
                </TableCell>
              </TableRow>
            ) : drivers.length === 0 ? (
              <TableRow>
                <TableCell colSpan={columnCount} className="h-24 text-center">
                  <div className="flex flex-col items-center gap-2">
                    <Car className="h-8 w-8 text-muted-foreground" />
                    <span className="text-muted-foreground">
                      {isLinkedView ? 'Chưa có tài xế liên kết nào.' : 'Không tìm thấy tài xế nào.'}
                    </span>
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              drivers.map((d) => {
                const openProfile = () => {
                  setSelectedDetailDriver(d);
                  setIsDetailOpen(true);
                };
                return (
                  <TableRow
                    key={d.id}
                    className="cursor-pointer hover:bg-muted/40"
                    onClick={openProfile}
                  >
                    <TableCell data-card="header" className="min-w-[200px]">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openProfile();
                        }}
                        className="flex items-center gap-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md max-w-full"
                      >
                        <Avatar className="h-9 w-9 shrink-0">
                          {d.avatar ? <AvatarImage src={getImageUrl(d.avatar)} /> : null}
                          <AvatarFallback>{(d.fullName ?? '?').slice(0, 1).toUpperCase()}</AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <div className="font-medium text-primary hover:underline xl:truncate xl:max-w-[210px]" title={d.fullName ?? undefined}>
                            {d.fullName ?? '—'}
                          </div>
                          <div className="text-xs text-muted-foreground tabular-nums">
                            {d.phone ?? '—'}
                          </div>
                          {d.vehicleRegistration?.plateNumber && (
                            <div className="text-xs text-muted-foreground whitespace-nowrap">
                              {d.vehicleRegistration.plateNumber}
                              {d.vehicleRegistration.seats ? ` · ${d.vehicleRegistration.seats} chỗ` : ''}
                            </div>
                          )}
                        </div>
                      </button>
                    </TableCell>
                    {isLinkedView && (
                      <TableCell data-label="HTX gốc">
                        {d.originalTransportCompanyName ? (
                          <div className="flex items-center gap-1.5 text-sm min-w-0">
                            <Building2 className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                            <span className="xl:max-w-[190px] xl:truncate" title={d.originalTransportCompanyName}>
                              {d.originalTransportCompanyName}
                            </span>
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">Chưa khai báo</span>
                        )}
                      </TableCell>
                    )}
                    <TableCell
                      data-label="Hồ sơ duyệt"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex flex-col items-start gap-1">
                        <HtxApprovalBadge driver={d} />
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-6 px-1.5 -ml-1.5 text-xs text-muted-foreground hover:text-foreground gap-1 whitespace-nowrap"
                          onClick={openProfile}
                        >
                          <Eye className="h-3.5 w-3.5 shrink-0" />
                          Xem hồ sơ
                        </Button>
                      </div>
                    </TableCell>
                    <TableCell
                      data-label="Hợp đồng"
                      className="text-center whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {isLinkedView ? (
                        d.isCurrentHtxElectronicContract && d.htxApprovalStatus === 'HTX_APPROVED' ? (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 text-xs border-green-600 text-green-700 dark:text-green-400 gap-1 hover:bg-green-50 whitespace-nowrap"
                            onClick={openProfile}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5 text-green-600 shrink-0" />
                            Đã ký ĐT
                          </Button>
                        ) : d.isCurrentHtxElectronicContract && d.htxApprovalStatus === 'PENDING_HTX' ? (
                          <Button
                            size="sm"
                            className="h-7 text-xs bg-amber-600 hover:bg-amber-700 text-white gap-1 shadow-sm whitespace-nowrap"
                            onClick={openProfile}
                          >
                            <FileSignature className="h-3.5 w-3.5 shrink-0" />
                            Ký ĐT (chờ HTX)
                          </Button>
                        ) : (d.linkedContractFiles?.length ?? 0) > 0 || d.hasLinkedContract ? (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 text-xs border-green-600 text-green-700 dark:text-green-400 gap-1 hover:bg-green-50 whitespace-nowrap"
                            onClick={openProfile}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5 text-green-600 shrink-0" />
                            Đã nộp ({d.linkedContractFiles?.length || 1} tệp)
                          </Button>
                        ) : d.isCurrentHtxElectronicContract && d.htxApprovalStatus === 'HTX_REJECTED' ? (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 text-xs border-red-400 text-red-600 gap-1 hover:bg-red-50 whitespace-nowrap"
                            onClick={openProfile}
                          >
                            <XCircle className="h-3.5 w-3.5 shrink-0" />
                            HĐ ĐT bị từ chối
                          </Button>
                        ) : (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 text-xs border-amber-400 text-amber-700 dark:text-amber-400 gap-1 hover:bg-amber-50 whitespace-nowrap"
                            onClick={openProfile}
                          >
                            <Upload className="h-3.5 w-3.5 shrink-0" />
                            Chưa nộp HĐ
                          </Button>
                        )
                      ) : d.htxApprovalStatus === 'PENDING_HTX' ? (
                        <Button
                          size="sm"
                          className="bg-amber-600 hover:bg-amber-700 text-white h-7 text-xs gap-1 shadow-sm whitespace-nowrap"
                          onClick={() => {
                            setSelectedContractDriver(d);
                            setIsContractOpen(true);
                          }}
                        >
                          <FileText className="h-3.5 w-3.5 shrink-0" />
                          Ký ICA
                        </Button>
                      ) : d.htxApprovalStatus === 'HTX_APPROVED' ? (
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 text-xs border-green-600 text-green-700 dark:text-green-400 gap-1 hover:bg-green-50 whitespace-nowrap"
                          onClick={() => {
                            setSelectedContractDriver(d);
                            setIsContractOpen(true);
                          }}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 text-green-600 shrink-0" />
                          Đã ký ICA
                        </Button>
                      ) : d.htxApprovalStatus === 'HTX_REJECTED' ? (
                        <Badge variant="outline" className="border-red-400 text-red-600 text-xs whitespace-nowrap">
                          Từ chối
                        </Badge>
                      ) : (
                        <span className="text-xs text-muted-foreground whitespace-nowrap">Chưa nộp</span>
                      )}
                    </TableCell>
                    <TableCell data-label="Chuyến · Thu nhập" className="text-right tabular-nums whitespace-nowrap">
                      <div className="font-medium">
                        {d.tripCount} chuyến · {formatCurrency(d.lifetimeIncome ?? 0)}
                      </div>
                      <div className="text-xs text-amber-700 dark:text-amber-400">
                        Thuế: {formatCurrency(d.lifetimeTax ?? 0)}
                      </div>
                    </TableCell>
                    <TableCell data-label="Trạng thái" className="whitespace-nowrap">
                      <div className="flex flex-col items-start gap-1">
                        {statusBadge(d)}
                        <span className="text-[11px] text-muted-foreground tabular-nums">
                          {new Date(d.createdAt).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' })}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell
                      data-card="actions"
                      className="text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-center justify-end gap-2">
                        {!d.isBanned ? (
                          <>
                            <span className={cn('text-xs inline xl:hidden 2xl:inline', d.isActive ? 'text-green-600' : 'text-muted-foreground')}>
                              {d.isActive ? 'Đang hoạt động' : 'Tạm dừng'}
                            </span>
                            <Switch
                              checked={d.isActive}
                              disabled={pendingId === d.id}
                              onCheckedChange={() => handleToggle(d)}
                              title={d.isActive ? 'Đang hoạt động — bấm để tạm dừng' : 'Tạm dừng — bấm để kích hoạt'}
                              aria-label={d.isActive ? `Tạm dừng ${d.fullName ?? 'tài xế'}` : `Kích hoạt ${d.fullName ?? 'tài xế'}`}
                            />
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 px-2 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive whitespace-nowrap"
                              onClick={() => setBanTarget(d)}
                              title="Khoá tài khoản"
                            >
                              <Ban className="mr-1 h-3.5 w-3.5 shrink-0" />
                              Khoá
                            </Button>
                          </>
                        ) : d.canUnban ? (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 px-2 text-xs whitespace-nowrap"
                            onClick={() => setUnbanTarget(d)}
                            title="Mở khoá tài khoản"
                          >
                            <LockOpen className="mr-1 h-3.5 w-3.5 shrink-0" />
                            Mở khoá
                          </Button>
                        ) : (
                          <span
                            className="text-xs text-muted-foreground whitespace-nowrap"
                            title="Tài khoản do quản trị viên hoặc hệ thống khoá"
                          >
                            Khoá bởi hệ thống
                          </span>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t px-3 py-3 sm:px-4 sm:py-4">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <span>Hiển thị</span>
            <Select value={String(pageSize)} onValueChange={(v) => { setPageSize(Number(v)); setPage(1); }}>
              <SelectTrigger className="h-8 w-[70px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="10">10</SelectItem>
                <SelectItem value="20">20</SelectItem>
                <SelectItem value="50">50</SelectItem>
                <SelectItem value="100">100</SelectItem>
              </SelectContent>
            </Select>
            <span>/ {total} kết quả</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">Trang {page} / {totalPages}</span>
            <div className="flex items-center gap-1">
              <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => setPage(1)} disabled={page <= 1 || isLoading}>
                <ChevronsLeft className="h-4 w-4" />
              </Button>
              <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1 || isLoading}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page >= totalPages || isLoading}>
                <ChevronRight className="h-4 w-4" />
              </Button>
              <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => setPage(totalPages)} disabled={page >= totalPages || isLoading}>
                <ChevronsRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>
      </Card>

      <HtxContractDialog
        driver={selectedContractDriver}
        company={company}
        onCompanyUpdated={handleCompanyUpdated}
        open={isContractOpen}
        onOpenChange={setIsContractOpen}
        onSuccess={load}
      />

      <HtxDriverDetailDialog
        driver={selectedDetailDriver}
        company={company}
        onCompanyUpdated={handleCompanyUpdated}
        open={isDetailOpen}
        onOpenChange={setIsDetailOpen}
        onSuccess={load}
      />

      {/* Hộp thoại vẽ chữ ký đại diện mặc định của HTX */}
      <Dialog
        open={drawSigDialogOpen}
        onOpenChange={(next) => {
          if (uploadingSigKind !== 'signature') setDrawSigDialogOpen(next);
        }}
      >
        <DialogContent className="max-w-md" aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>Vẽ chữ ký đại diện HTX</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-1">
            <p className="text-xs text-muted-foreground">
              Chữ ký này sẽ được lưu an toàn làm chữ ký mặc định để bạn ký điện tử 1 bước cho hợp đồng tài xế liên kết.
            </p>
            <SignaturePad
              ref={drawSigPadRef}
              disabled={uploadingSigKind === 'signature'}
              onChange={setDrawSigHasContent}
              height={160}
              ariaLabel="Khung vẽ chữ ký mặc định HTX"
            />
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              disabled={uploadingSigKind === 'signature'}
              onClick={() => setDrawSigDialogOpen(false)}
            >
              Huỷ
            </Button>
            <Button
              type="button"
              disabled={uploadingSigKind === 'signature' || !drawSigHasContent}
              onClick={() => void handleSaveDrawnHtxSignature()}
            >
              {uploadingSigKind === 'signature' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Lưu chữ ký mặc định
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <HtxBanConfirmDialog
        open={!!banTarget}
        driverName={banTarget?.fullName ?? banTarget?.phone ?? 'Tài xế'}
        reason={banReason}
        onReasonChange={setBanReason}
        note={banNote}
        onNoteChange={setBanNote}
        submitting={isBanning}
        idPrefix="htx-row"
        onCancel={() => {
          setBanTarget(null);
          setBanReason('');
          setBanNote('');
        }}
        onConfirm={() => void handleConfirmBan()}
      />

      <HtxUnbanConfirmDialog
        open={!!unbanTarget}
        driverName={unbanTarget?.fullName ?? unbanTarget?.phone ?? 'Tài xế'}
        note={unbanNote}
        onNoteChange={setUnbanNote}
        submitting={isUnbanning}
        idPrefix="htx-row"
        onCancel={() => {
          setUnbanTarget(null);
          setUnbanNote('');
        }}
        onConfirm={() => void handleConfirmUnban()}
      />
    </div>
  );
}
