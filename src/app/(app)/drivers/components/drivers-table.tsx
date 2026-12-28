'use client';

import * as React from 'react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  STICKY_ACTION_HEAD_CLASS,
  STICKY_ACTION_CELL_CLASS,
} from '@/components/ui/table';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { DriverNoteSelect } from './driver-note-select';
import { subscribeDriverNotePresets } from './driver-note-presets-cache';
import { Button } from '@/components/ui/button';
import { MoreHorizontal, ArrowUpDown, Loader2, CheckCircle, CheckCircle2, XCircle, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Building2, Handshake, AlertTriangle, Pencil, Check as CheckIcon, X as XIcon, RotateCcw, Ban, LockOpen, Clock, PlayCircle, EyeOff, Eye, Upload, FileText, ExternalLink, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { ImageThumbList } from '@/components/ui/image-thumb-list';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Input } from '@/components/ui/input';
import { getDrivers, approveDriver, rejectDriver, assignTransportCompany, assignLinkedTransportCompany, adminUploadDriverLinkedContract, adminDeleteDriverLinkedContract, adminGetDriverContractUrl, getTransportCompanyList, updateDriverServices, updateDriverProfile, moveDriverBackToPending, getSurvivingProvinces, updateDriverProvinces, getPresignedUrl, uploadToS3, banDriver, unbanDriver, suspendDriver, unsuspendDriver, setDriverHiddenTripLock, updateDriverCsStatus } from '@/lib/api';
import { MultiSelectComboBox } from '@/components/ui/multi-select-combobox';
import { DriverIssueBadges } from './driver-issue-badges';
import { DriverHtxCell } from './driver-htx-cell';
import { DriversFilterBar, EMPTY_FILTERS, hasAnyFilter, type DriverFilters } from './drivers-filter-bar';
import { onlineFilterApplies, onlineFilterWarning, onlineStateParam, type OnlineFilterWarning } from './drivers-online-filter';
import {
  buildProvinceSelection,
  currentProvinceCodes,
  driverLacksProvince,
  provinceFilterUnsupported,
  provinceOptionLabel,
  provincesFromCodes,
  provinceSaveErrorMessage,
  selectableProvinces,
} from './driver-provinces';
import { NoProvinceWarning } from './driver-province-warning';
import type { Driver, TransportCompany, AdminUnit } from '@/lib/types';
import {
  DRIVER_ONLINE_HINT,
  DRIVER_ONLINE_LABEL,
  driverOnlineState,
} from '@/lib/driver-presence';
import { useToast } from '@/hooks/use-toast';
import { Card } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { getImageUrl, cn } from '@/lib/utils';
import { RejectReasonPicker } from '@/components/reject-reason-picker';
import { Textarea } from '@/components/ui/textarea';
import { ApprovalTimeline, DriverCallTimeline, CALL_TYPE_META, formatVnDateTime, isSuspendedNow } from './driver-detail-dialog';
import { DriverReputationSection } from './driver-reputation-section';
import { combineRejectReason } from '@/lib/reject-reasons';
import { WalletAdjustDialog } from './wallet-adjust-dialog';
import { Wallet as WalletIcon } from 'lucide-react';
import { getDriverApprovalStatus } from './driver-approval';

// Safely parse image arrays - handles string, comma-separated, PostgreSQL array format, etc.
function safeImageArray(images: any): string[] {
  if (!images) return [];
  if (Array.isArray(images)) return images.filter(Boolean);
  if (typeof images === 'string') {
    // Handle PostgreSQL array format: {"a.jpg","b.jpg"}
    const trimmed = images.trim();
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      return trimmed.slice(1, -1).split(',').map(s => s.replace(/^"|"$/g, '').trim()).filter(Boolean);
    }
    // Handle JSON string: ["a.jpg","b.jpg"]
    if (trimmed.startsWith('[')) {
      try { return JSON.parse(trimmed); } catch { /* fall through */ }
    }
    // Handle comma-separated string: "a.jpg,b.jpg"
    if (trimmed.includes(',')) {
      return trimmed.split(',').map(s => s.trim()).filter(Boolean);
    }
    // Single image path
    return trimmed ? [trimmed] : [];
  }
  return [];
}

// Only fields the backend can ORDER BY (whitelisted in
// drivers.service.findAllForAdmin). Adding a new key requires server-side
// support — there's no client-side fallback anymore.
// Driver approval status is normalized by getDriverApprovalStatus (./driver-approval),
// shared with the transport-companies dialog + xlsx export so the rule can't drift.

type SortKey = 'name' | 'isApproved' | 'createdAt' | 'csLastCallAt';
type TableTab = 'all' | 'unsubmitted' | 'pending' | 'true' | 'false' | 'needsReview';

export function DriversTable() {
  const [drivers, setDrivers] = React.useState<Driver[]>([]);
  // CSKH: theo dõi đã gọi điện + ghi chú (cập nhật optimistic từng dòng, khỏi refetch cả list).
  const [csBusyId, setCsBusyId] = React.useState<string | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const { toast } = useToast();

  const [sortConfig, setSortConfig] = React.useState<{ key: SortKey; direction: 'ascending' | 'descending' } | null>(null);
  const [filters, setFilters] = React.useState<DriverFilters>(EMPTY_FILTERS);
  const [activeTab, setActiveTab] = React.useState<TableTab>('pending');
  // Cảnh báo khi lọc online không đáng tin: BE chưa hỗ trợ (trả danh sách KHÔNG lọc) hoặc Redis lỗi.
  const [onlineWarning, setOnlineWarning] = React.useState<OnlineFilterWarning | null>(null);
  const [provinceFilterWarning, setProvinceFilterWarning] = React.useState(false);
  const [needsReviewCount, setNeedsReviewCount] = React.useState<number>(0);

  const [dialogState, setDialogState] = React.useState<{ open: boolean; driver: Driver | null, action: 'approve' | 'reject' }>({ open: false, driver: null, action: 'approve' });
  const [rejectionValues, setRejectionValues] = React.useState<string[]>([]);
  const [rejectionNote, setRejectionNote] = React.useState('');
  const [enabledServices, setEnabledServices] = React.useState<string[]>(['RIDE', 'CARPOOL', 'DELIVERY']);
  // Admin-internal note (optional) — saved on the approval event, NOT shown to the driver.
  const [adminNote, setAdminNote] = React.useState('');
  const [detailAdminNote, setDetailAdminNote] = React.useState('');
  const [moveBackNote, setMoveBackNote] = React.useState('');

  const [viewDriver, setViewDriver] = React.useState<Driver | null>(null);

  // Edit-services state (inline in viewDriver dialog). Null = not editing; array = staging picks.
  const [editingServices, setEditingServices] = React.useState<string[] | null>(null);
  const [isSavingServices, setIsSavingServices] = React.useState(false);

  // Inline approve/reject inside the detail dialog. Null = showing the two trigger buttons.
  const [detailAction, setDetailAction] = React.useState<'approve' | 'reject' | null>(null);
  const [detailServices, setDetailServices] = React.useState<string[]>(['RIDE', 'CARPOOL', 'DELIVERY']);
  const [detailReasonValues, setDetailReasonValues] = React.useState<string[]>([]);
  const [detailReasonNote, setDetailReasonNote] = React.useState('');
  const [isSubmittingDetail, setIsSubmittingDetail] = React.useState(false);

  // Wallet adjust state — used by both the row dropdown and the detail dialog.
  const [walletDriver, setWalletDriver] = React.useState<Driver | null>(null);

  // Move-back-to-pending state (admin reverses a rejection without re-approving).
  const [moveBackTarget, setMoveBackTarget] = React.useState<Driver | null>(null);
  const [isMovingBack, setIsMovingBack] = React.useState(false);

  // Ban / unban state (admin hard-lock a driver account).
  const [banTarget, setBanTarget] = React.useState<Driver | null>(null);
  const [banReason, setBanReason] = React.useState('');
  const [banNote, setBanNote] = React.useState('');
  const [isBanning, setIsBanning] = React.useState(false);
  const [unbanTarget, setUnbanTarget] = React.useState<Driver | null>(null);
  const [unbanNote, setUnbanNote] = React.useState('');
  const [isUnbanning, setIsUnbanning] = React.useState(false);

  const handleConfirmBan = async () => {
    if (!banTarget) return;
    const reason = banReason.trim();
    if (!reason) {
      toast({ variant: 'destructive', title: 'Thiếu lý do', description: 'Vui lòng nhập lý do khoá tài khoản.' });
      return;
    }
    setIsBanning(true);
    try {
      await banDriver(banTarget.id, reason, banNote);
      toast({ title: 'Đã khoá tài khoản', description: `${banTarget.name || banTarget.user?.fullName || 'Tài xế'} sẽ bị đăng xuất và không đăng nhập được.` });
      if (viewDriver?.id === banTarget.id) setViewDriver(null);
      setBanTarget(null);
      setBanReason('');
      setBanNote('');
      fetchDrivers(activeTab, filters, currentPage, pageSize, sortConfig);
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
      await unbanDriver(unbanTarget.id, unbanNote);
      toast({ title: 'Đã mở khoá', description: `${unbanTarget.name || unbanTarget.user?.fullName || 'Tài xế'} có thể đăng nhập lại.` });
      if (viewDriver?.id === unbanTarget.id) setViewDriver(null);
      setUnbanTarget(null);
      setUnbanNote('');
      fetchDrivers(activeTab, filters, currentPage, pageSize, sortConfig);
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Không thể mở khoá', description: err.message });
    } finally {
      setIsUnbanning(false);
    }
  };

  // Tạm khoá nhận chuyến (có hẹn giờ).
  const [suspendTarget, setSuspendTarget] = React.useState<Driver | null>(null);
  const [suspendReason, setSuspendReason] = React.useState('');
  const [suspendMode, setSuspendMode] = React.useState<'duration' | 'until'>('duration');
  const [suspendMinutes, setSuspendMinutes] = React.useState<number | null>(null);
  const [suspendUntilLocal, setSuspendUntilLocal] = React.useState('');
  const [isSuspending, setIsSuspending] = React.useState(false);
  const [unsuspendTarget, setUnsuspendTarget] = React.useState<Driver | null>(null);
  const [unsuspendNote, setUnsuspendNote] = React.useState('');
  const [isUnsuspending, setIsUnsuspending] = React.useState(false);
  const [openingContractPdf, setOpeningContractPdf] = React.useState(false);

  const handleOpenDriverContractPdf = async (driver: Driver) => {
    if (openingContractPdf) return;
    setOpeningContractPdf(true);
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
      setOpeningContractPdf(false);
    }
  };

  const SUSPEND_PRESETS: { label: string; minutes: number }[] = [
    { label: '1 giờ', minutes: 60 },
    { label: '3 giờ', minutes: 180 },
    { label: '6 giờ', minutes: 360 },
    { label: '12 giờ', minutes: 720 },
    { label: '1 ngày', minutes: 1440 },
    { label: '3 ngày', minutes: 4320 },
    { label: '7 ngày', minutes: 10080 },
  ];

  const openSuspendDialog = (driver: Driver) => {
    setSuspendReason('');
    setSuspendMode('duration');
    setSuspendMinutes(null);
    // Prefill datetime-local với mốc VN +1 giờ (browser-tz-independent).
    setSuspendUntilLocal(new Date(Date.now() + 7 * 3600_000 + 3600_000).toISOString().slice(0, 16));
    setSuspendTarget(driver);
  };

  const handleConfirmSuspend = async () => {
    if (!suspendTarget) return;
    const reason = suspendReason.trim();
    if (!reason) {
      toast({ variant: 'destructive', title: 'Thiếu lý do', description: 'Vui lòng nhập lý do khoá nhận chuyến.' });
      return;
    }
    let opts: { until?: string; durationMinutes?: number; reason: string };
    if (suspendMode === 'duration') {
      if (!suspendMinutes || suspendMinutes <= 0) {
        toast({ variant: 'destructive', title: 'Thiếu thời lượng', description: 'Chọn nhanh hoặc nhập số giờ/ngày.' });
        return;
      }
      opts = { durationMinutes: suspendMinutes, reason };
    } else {
      if (!suspendUntilLocal) {
        toast({ variant: 'destructive', title: 'Thiếu thời điểm', description: 'Chọn thời điểm kết thúc.' });
        return;
      }
      // datetime-local là giờ VN → nối offset +07:00 thành ISO tuyệt đối (KHÔNG toISOString trên string).
      const until = `${suspendUntilLocal}:00+07:00`;
      if (new Date(until).getTime() <= Date.now()) {
        toast({ variant: 'destructive', title: 'Thời điểm không hợp lệ', description: 'Thời điểm kết thúc phải ở tương lai.' });
        return;
      }
      opts = { until, reason };
    }
    setIsSuspending(true);
    try {
      await suspendDriver(suspendTarget.id, opts);
      toast({ title: 'Đã tạm khoá nhận chuyến', description: `${suspendTarget.name || suspendTarget.user?.fullName || 'Tài xế'} sẽ không nhận chuyến mới tới khi hết hạn.` });
      if (viewDriver?.id === suspendTarget.id) setViewDriver(null);
      setSuspendTarget(null);
      fetchDrivers(activeTab, filters, currentPage, pageSize, sortConfig);
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Không thể tạm khoá', description: err.message });
    } finally {
      setIsSuspending(false);
    }
  };

  const handleConfirmUnsuspend = async () => {
    if (!unsuspendTarget) return;
    setIsUnsuspending(true);
    try {
      await unsuspendDriver(unsuspendTarget.id, unsuspendNote);
      toast({ title: 'Đã gỡ khoá nhận chuyến', description: `${unsuspendTarget.name || unsuspendTarget.user?.fullName || 'Tài xế'} có thể nhận chuyến trở lại.` });
      if (viewDriver?.id === unsuspendTarget.id) setViewDriver(null);
      setUnsuspendTarget(null);
      setUnsuspendNote('');
      fetchDrivers(activeTab, filters, currentPage, pageSize, sortConfig);
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Không thể gỡ khoá', description: err.message });
    } finally {
      setIsUnsuspending(false);
    }
  };

  // Khoá ẩn nhận chuyến (admin-only, im lặng: không hiện / không báo cho tài xế).
  const [hiddenLockTarget, setHiddenLockTarget] = React.useState<{
    driver: Driver;
    nextHidden: boolean;
  } | null>(null);
  const [hiddenLockNote, setHiddenLockNote] = React.useState('');
  const [isUpdatingHiddenLock, setIsUpdatingHiddenLock] = React.useState(false);

  const openHiddenTripLockDialog = (driver: Driver) => {
    setHiddenLockNote('');
    setHiddenLockTarget({
      driver,
      nextHidden: !driver.tripReceiveHidden,
    });
  };

  const handleConfirmHiddenTripLock = async () => {
    if (!hiddenLockTarget) return;
    const { driver, nextHidden } = hiddenLockTarget;
    const driverName = driver.name || driver.user?.fullName || 'Tài xế';
    setIsUpdatingHiddenLock(true);
    try {
      await setDriverHiddenTripLock(driver.id, nextHidden, hiddenLockNote);
      toast({
        title: nextHidden ? 'Đã bật khoá ẩn nhận chuyến' : 'Đã tắt khoá ẩn nhận chuyến',
        description: nextHidden
          ? `${driverName} đã bị ẩn toàn bộ chuyến và chặn khỏi gán tay (tài xế không nhận thông báo).`
          : `${driverName} đã có thể nhận chuyến và hiện lại trong gán tay.`,
      });
      if (viewDriver?.id === driver.id) setViewDriver(null);
      setHiddenLockTarget(null);
      setHiddenLockNote('');
      fetchDrivers(activeTab, filters, currentPage, pageSize, sortConfig);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: nextHidden ? 'Không thể khoá ẩn nhận chuyến' : 'Không thể mở khoá ẩn nhận chuyến',
        description: err.message,
      });
    } finally {
      setIsUpdatingHiddenLock(false);
    }
  };

  // Assign transport company state
  const [assignDriver, setAssignDriver] = React.useState<Driver | null>(null);
  const [transportCompanies, setTransportCompanies] = React.useState<TransportCompany[]>([]);
  const [selectedCompanyId, setSelectedCompanyId] = React.useState<string>('');
  const [isAssigning, setIsAssigning] = React.useState(false);

  // Assign linked transport company (HTX liên kết) state
  const [assignLinkedDriver, setAssignLinkedDriver] = React.useState<Driver | null>(null);
  const [selectedLinkedCompanyId, setSelectedLinkedCompanyId] = React.useState<string>('');
  const [isAssigningLinked, setIsAssigningLinked] = React.useState(false);
  const [uploadingLinkedContract, setUploadingLinkedContract] = React.useState(false);
  const adminLinkedContractInputRef = React.useRef<HTMLInputElement | null>(null);

  // Inline edit name state (in view-driver detail dialog)
  const [editingName, setEditingName] = React.useState(false);
  const [nameDraft, setNameDraft] = React.useState('');
  const [savingName, setSavingName] = React.useState(false);

  // Inline edit vehicle state — admin can correct biển số / hãng / dòng / màu.
  const [editingVehicle, setEditingVehicle] = React.useState(false);
  const [vehicleDraft, setVehicleDraft] = React.useState<{
    plateNumber: string;
    brand: string;
    model: string;
    color: string;
    /** TỔNG ghế kể ghế lái. '' = chưa khai; chỉ nhận '5' | '7'. */
    seats: string;
  }>({ plateNumber: '', brand: '', model: '', color: '', seats: '' });
  const [savingVehicle, setSavingVehicle] = React.useState(false);

  // Upload giấy xác nhận HTX (admin upload hộ tài xế).
  const [uploadingHtx, setUploadingHtx] = React.useState(false);
  const htxFileInputRef = React.useRef<HTMLInputElement>(null);

  // Edit-provinces state (34 tỉnh sau sáp nhập). null = không sửa; string[] = mã gis đang chọn.
  const [editingProvinces, setEditingProvinces] = React.useState<string[] | null>(null);
  const [savingProvinces, setSavingProvinces] = React.useState(false);
  const [allProvinces, setAllProvinces] = React.useState<AdminUnit[]>([]);
  const [loadingProvinces, setLoadingProvinces] = React.useState(false);

  // Trạng thái sửa / chờ của hộp thoại chi tiết (tỉnh, dịch vụ, tên, xe, form duyệt-từ chối) chỉ có
  // nghĩa với ĐÚNG tài đang mở: ô sửa dở của tài A mà rơi vào hộp thoại của tài B rồi Lưu là ghi đè
  // im lặng B (PUT tỉnh thay CẢ tập). Mỗi lần ĐỔI tài hoặc đóng hộp thoại — kể cả đường KHÔNG qua
  // onOpenChange (khoá, tạm khoá, duyệt, ví, gán HTX gọi setViewDriver(null) thẳng) — bỏ hết các
  // trạng thái đó (đúng tập onOpenChange reset) và đổi token để lần nạp danh mục tỉnh còn dang dở
  // thấy token lệch mà bỏ kết quả. Khoá theo ID, KHÔNG theo object: lưu tại chỗ
  // (`setViewDriver({ ...viewDriver, ...updated })`) giữ id nên không đóng ô đang sửa.
  // `resetDetailAction` khai báo bên dưới: effect chạy sau render nên nó đã khởi tạo.
  const provinceEditTokenRef = React.useRef(0);
  const viewDriverId = viewDriver?.id ?? null;
  React.useEffect(() => {
    provinceEditTokenRef.current += 1;
    setEditingProvinces(null);
    setEditingServices(null);
    setEditingName(false);
    setEditingVehicle(false);
    resetDetailAction();
  }, [viewDriverId]);

  // Vào chế độ sửa SAU khi đã có danh mục: không có danh mục thì không dò được mã và lưu sẽ
  // gửi tập rỗng — tức xoá hết tỉnh của tài.
  const startEditProvinces = async () => {
    if (!viewDriver) return;
    const token = provinceEditTokenRef.current;
    let catalog = allProvinces;
    if (catalog.length === 0) {
      setLoadingProvinces(true);
      try {
        catalog = selectableProvinces(await getSurvivingProvinces());
        setAllProvinces(catalog);
      } catch (e: any) {
        toast({ variant: 'destructive', title: 'Không tải được danh sách tỉnh', description: e?.message });
        return;
      } finally {
        setLoadingProvinces(false);
      }
      if (catalog.length === 0) {
        toast({ variant: 'destructive', title: 'Không tải được danh sách tỉnh', description: 'Backend chưa trả mã tỉnh (gisCode).' });
        return;
      }
    }
    // Đã đóng hộp thoại / sang tài khác trong lúc nạp danh mục: bỏ kết quả. `viewDriver` ở trên là
    // bản chụp của tài LÚC BẤM — ghi nó bây giờ là gán mã tỉnh của tài cũ cho tài đang xem.
    if (token !== provinceEditTokenRef.current) return;
    setEditingProvinces(currentProvinceCodes(viewDriver.provinces, catalog));
  };

  const handleSaveProvinces = async () => {
    if (!viewDriver || editingProvinces === null) return;
    // Gỡ hết tỉnh = tài không bật được Sẵn sàng — hỏi lại trước khi ghi.
    if (editingProvinces.length === 0) {
      const ok = window.confirm(
        'Gỡ hết tỉnh sẽ khiến tài xế KHÔNG bật được Sẵn sàng và không nhận được chuyến mới cho tới khi chọn lại. Tiếp tục?',
      );
      if (!ok) return;
    }
    setSavingProvinces(true);
    try {
      await updateDriverProvinces(viewDriver.id, buildProvinceSelection(editingProvinces, allProvinces));
      setViewDriver({
        ...viewDriver,
        provinces: provincesFromCodes(editingProvinces, allProvinces),
      });
      setEditingProvinces(null);
      toast({ title: 'Đã cập nhật tỉnh hoạt động' });
      fetchDrivers(activeTab, filters, currentPage, pageSize, sortConfig);
      refreshNeedsReviewCount();
    } catch (e) {
      toast({ variant: 'destructive', title: 'Không cập nhật được tỉnh', description: provinceSaveErrorMessage(e) });
    } finally {
      setSavingProvinces(false);
    }
  };

  const handleSaveVehicle = async () => {
    if (!viewDriver) return;
    const current = viewDriver.vehicleRegistration;
    // Only send fields that actually changed; lets backend skip the write
    // entirely if the admin opened edit mode but didn't touch anything.
    const patch: {
      plateNumber?: string; brand?: string; model?: string; color?: string; seats?: number;
    } = {};
    if (vehicleDraft.plateNumber.trim() !== (current?.plateNumber ?? '')) {
      patch.plateNumber = vehicleDraft.plateNumber.trim();
    }
    if (vehicleDraft.brand.trim() !== (current?.brand ?? '')) {
      patch.brand = vehicleDraft.brand.trim();
    }
    if (vehicleDraft.model.trim() !== (current?.model ?? '')) {
      patch.model = vehicleDraft.model.trim();
    }
    if (vehicleDraft.color.trim() !== (current?.color ?? '')) {
      patch.color = vehicleDraft.color.trim();
    }
    // Số ghế: BE chỉ nhận 5 hoặc 7. Trước 09/08/2026 ô này read-only nên khi tài xế khai
    // sai (VinFast Limo Green 7 chỗ khai "6 chỗ") admin phải đợi dev chạy script mới gán
    // được chuyến. Nay sửa tại chỗ.
    if (vehicleDraft.seats && vehicleDraft.seats !== (current?.seats?.toString() ?? '')) {
      patch.seats = Number(vehicleDraft.seats);
    }
    if (Object.keys(patch).length === 0) {
      setEditingVehicle(false);
      return;
    }
    setSavingVehicle(true);
    try {
      const updated = await updateDriverProfile(viewDriver.id, { vehicleRegistration: patch });
      setViewDriver({ ...viewDriver, ...updated });
      toast({ title: 'Đã cập nhật thông tin xe' });
      setEditingVehicle(false);
      fetchDrivers(activeTab, filters, currentPage, pageSize, sortConfig);
    } catch (e: any) {
      toast({ title: 'Không cập nhật được thông tin xe', description: e?.message, variant: 'destructive' });
    } finally {
      setSavingVehicle(false);
    }
  };

  const handleSaveName = async () => {
    if (!viewDriver) return;
    const trimmed = nameDraft.trim();
    if (!trimmed || trimmed === (viewDriver.name || viewDriver.user?.fullName || '')) {
      setEditingName(false);
      return;
    }
    setSavingName(true);
    try {
      const updated = await updateDriverProfile(viewDriver.id, { fullName: trimmed });
      setViewDriver({ ...viewDriver, ...updated });
      toast({ title: 'Đã cập nhật tên tài xế' });
      setEditingName(false);
      fetchDrivers(activeTab, filters, currentPage, pageSize, sortConfig);
    } catch (e: any) {
      toast({ title: 'Không cập nhật được tên', description: e?.message, variant: 'destructive' });
    } finally {
      setSavingName(false);
    }
  };

  // Upload ảnh giấy xác nhận HTX: presign → PUT S3 → lưu key lên tài xế. "Thay
  // ảnh" dùng cùng luồng (backend ghi đè). Mirror handleSaveVehicle cho refresh.
  const handleUploadHtxImage = async (file: File) => {
    if (!viewDriver || !file) return;
    setUploadingHtx(true);
    try {
      const presigned = await getPresignedUrl(file.name, file.type || 'application/octet-stream');
      await uploadToS3(presigned.url, file);
      const updated = await updateDriverProfile(viewDriver.id, { htxConfirmationImage: presigned.key });
      setViewDriver({ ...viewDriver, ...updated });
      toast({ title: 'Đã cập nhật giấy xác nhận HTX' });
      fetchDrivers(activeTab, filters, currentPage, pageSize, sortConfig);
    } catch (e: any) {
      toast({ title: 'Tải ảnh thất bại', description: e?.message, variant: 'destructive' });
    } finally {
      setUploadingHtx(false);
    }
  };

  // Pagination state
  const [currentPage, setCurrentPage] = React.useState(1);
  const [totalPages, setTotalPages] = React.useState(1);
  const [totalItems, setTotalItems] = React.useState(0);
  const [pageSize, setPageSize] = React.useState(20);

  const fetchGenRef = React.useRef(0);

  const fetchDrivers = React.useCallback(async (
    tab: TableTab,
    f: DriverFilters,
    page: number,
    limit: number,
    sort: { key: SortKey; direction: 'ascending' | 'descending' } | null,
  ) => {
    const gen = ++fetchGenRef.current;
    setIsLoading(true);
    setError(null);
    try {
      const onlineState = onlineStateParam(tab, f.onlineState);
      const apiParams: Parameters<typeof getDrivers>[0] = {
        page,
        limit,
        name: f.name || undefined,
        phone: f.phone || undefined,
        plate: f.plate || undefined,
        provinceCode: f.provinceCode || undefined,
        transportCompanyName: f.transportCompanyName || undefined,
        htxPartnerType: f.htxPartnerType || undefined,
        ...(f.htxPartnerCompanyId
          ? f.htxPartnerType === 'direct'
            ? { transportCompanyId: f.htxPartnerCompanyId }
            : f.htxPartnerType === 'linked'
              ? { linkedTransportCompanyId: f.htxPartnerCompanyId }
              : { anyTransportCompanyId: f.htxPartnerCompanyId }
          : {}),
        unconfirmedTransportCompany: f.unconfirmedTransportCompany ? 'true' : undefined,
        csCalled: f.csCalled || undefined,
        csLastCallType: f.csLastCallType || undefined,
        csNeverWorked: f.csNeverWorked ? 'true' : undefined,
        csWorkedFrom: f.csWorkedFrom || undefined,
        csWorkedTo: f.csWorkedTo || undefined,
        tripReceiveHidden: f.tripReceiveHidden || undefined,
        onlineState,
      };
      if (sort) {
        apiParams.sort = sort.key;
        apiParams.order = sort.direction === 'ascending' ? 'asc' : 'desc';
      }
      if (tab === 'needsReview') {
        apiParams.needsReview = 'true';
      } else if (tab !== 'all') {
        apiParams.isApproved = tab as 'pending' | 'true' | 'false' | 'unsubmitted';
      }

      const response = await getDrivers(apiParams);
      if (gen !== fetchGenRef.current) return;
      setDrivers(response.data);
      setOnlineWarning(onlineFilterWarning(onlineState, response.meta));
      setProvinceFilterWarning(provinceFilterUnsupported(apiParams.provinceCode, response.meta));
      const total = response.meta?.total ?? 0;
      const apiLimit = response.meta?.limit ?? limit;
      setTotalItems(total);
      setTotalPages(Math.max(1, Math.ceil(total / apiLimit)));
    } catch (err: any) {
      if (gen !== fetchGenRef.current) return;
      setError(err.message);
      setOnlineWarning(null);
      setProvinceFilterWarning(false);
      toast({
        variant: 'destructive',
        title: 'Không thể tải danh sách tài xế',
        description: err.message,
      });
    } finally {
      if (gen === fetchGenRef.current) {
        setIsLoading(false);
      }
    }
  }, [toast]);

  const refreshNeedsReviewCount = React.useCallback(async () => {
    try {
      const response = await getDrivers({ needsReview: 'true', limit: 1, page: 1 });
      const total = response.meta?.total ?? 0;
      setNeedsReviewCount(total);
    } catch {
      // Non-fatal; leave previous count
    }
  }, []);

  React.useEffect(() => {
    const timer = setTimeout(() => {
      fetchDrivers(activeTab, filters, currentPage, pageSize, sortConfig);
    }, 400);

    return () => clearTimeout(timer);
  }, [fetchDrivers, activeTab, filters, currentPage, pageSize, sortConfig]);

  React.useEffect(() => {
    refreshNeedsReviewCount();
  }, [refreshNeedsReviewCount]);

  const handleTabChange = (value: string) => {
    setActiveTab(value as TableTab);
    setCurrentPage(1);
    // Tab không có ô lọc online → bỏ giá trị cũ, nếu không nó vẫn bật nút "Xóa lọc" dù không thấy.
    if (!onlineFilterApplies(value) && filters.onlineState) {
      setFilters({ ...filters, onlineState: '' });
    }
  };

  const handleFiltersChange = (next: DriverFilters) => {
    setFilters(next);
    setCurrentPage(1);
  };

  // Sort now happens on the server (drivers.service.findAllForAdmin), so this
  // is just an alias — `drivers` already contains the ordered current page.
  const sortedDrivers = drivers;

  const requestSort = (key: SortKey) => {
    let direction: 'ascending' | 'descending' = 'ascending';
    if (sortConfig && sortConfig.key === key && sortConfig.direction === 'ascending') {
      direction = 'descending';
    }
    setSortConfig({ key, direction });
    // Reset to page 1 so the user starts at the top of the new ordering and
    // doesn't end up on a page that no longer exists for the new sort.
    setCurrentPage(1);
  };

  const getStatusBadge = (driver: Pick<Driver, 'isApproved' | 'rejectionReason'> | null | undefined) => {
    // Use the same enum the action buttons rely on, so the badge can't drift
    // from what the action area shows (and survives isApproved coming back as
    // boolean instead of the legacy 'true' / 'false' strings).
    switch (getDriverApprovalStatus(driver)) {
      case 'approved':
        return <Badge className="bg-green-100 text-green-800 dark:bg-green-900/50 dark:text-green-400">Đã duyệt</Badge>;
      case 'rejected':
        return <Badge variant="destructive">Từ chối</Badge>;
      case 'pending':
      default:
        return <Badge variant="secondary">Chờ duyệt</Badge>;
    }
  };

  // Trạng thái vận hành. `driver.status` chỉ là KHAI BÁO — tài bỏ app vẫn ONLINE
  // mãi — nên quy đổi qua `driverOnlineState` (kết hợp tín hiệu Redis) để tách
  // "đang kết nối" khỏi "khai online rồi biến mất".
  const getOnlineBadge = (driver: Pick<Driver, 'status' | 'presence'> | null | undefined) => {
    const state = driverOnlineState(driver?.status, driver?.presence);
    const hint = DRIVER_ONLINE_HINT[state];
    switch (state) {
      case 'online':
        return <Badge className="bg-green-100 text-green-800 dark:bg-green-900/50 dark:text-green-400">Online</Badge>;
      case 'busy':
        return <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-400">Bận</Badge>;
      case 'idle':
        return (
          <Badge title={hint} className="bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-400">
            {DRIVER_ONLINE_LABEL.idle}
          </Badge>
        );
      case 'stale':
        return (
          <Badge title={hint} className="bg-orange-100 text-orange-800 dark:bg-orange-900/50 dark:text-orange-400">
            {DRIVER_ONLINE_LABEL.stale}
          </Badge>
        );
      case 'unknown':
        return (
          <Badge title={hint} variant="outline" className="text-muted-foreground">
            {DRIVER_ONLINE_LABEL.unknown}
          </Badge>
        );
      default:
        return <Badge variant="outline" className="text-muted-foreground">Offline</Badge>;
    }
  };

  // Extra column: approval status on the "Tất cả" tab (mixed states), live
  // online status on the "Đã duyệt" tab (all approved).
  const showStatusCol = activeTab === 'all' || activeTab === 'true';
  // +3 cột CSKH: Ngày làm việc + Đã gọi điện + Ghi chú (luôn hiện).
  const colCount = (showStatusCol ? 8 : 7) + 2;

  const openConfirmationDialog = (driver: Driver, action: 'approve' | 'reject') => {
    setDialogState({ open: true, driver, action });
  };

  const closeConfirmationDialog = () => {
    setDialogState({ open: false, driver: null, action: 'approve' });
    setRejectionValues([]);
    setRejectionNote('');
    setAdminNote('');
    setEnabledServices(['RIDE', 'CARPOOL', 'DELIVERY']);
  }

  const handleConfirmAction = async () => {
    if (!dialogState.driver) return;

    const driverName = dialogState.driver.name || dialogState.driver.user?.fullName || 'Driver';

    try {
      if (dialogState.action === 'approve') {
        if (enabledServices.length === 0) {
          toast({ title: "Yêu cầu dịch vụ", description: "Vui lòng chọn ít nhất một dịch vụ.", variant: "destructive" });
          return;
        }
        await approveDriver(dialogState.driver.id, enabledServices, adminNote);
        toast({ title: "Đã duyệt tài xế", description: `${driverName} đã được duyệt.` });
      } else {
        if (rejectionValues.length === 0) {
          toast({ title: "Yêu cầu lý do", description: "Vui lòng chọn ít nhất một lý do từ chối.", variant: "destructive" });
          return;
        }
        await rejectDriver(dialogState.driver.id, combineRejectReason(rejectionValues, rejectionNote), adminNote);
        toast({ title: "Đã từ chối tài xế", description: `${driverName} đã bị từ chối.` });
      }
      fetchDrivers(activeTab, filters, currentPage, pageSize, sortConfig);
      refreshNeedsReviewCount();
      closeConfirmationDialog();
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: `Không thể ${dialogState.action === 'approve' ? 'duyệt' : 'từ chối'} tài xế`,
        description: err.message,
      });
    }
  }

  const resetDetailAction = () => {
    setDetailAction(null);
    setDetailServices(['RIDE', 'CARPOOL', 'DELIVERY']);
    setDetailReasonValues([]);
    setDetailReasonNote('');
    setDetailAdminNote('');
  };

  const handleDetailAction = async () => {
    if (!viewDriver || !detailAction) return;
    const driverName = viewDriver.name || viewDriver.user?.fullName || 'Driver';

    if (detailAction === 'approve' && detailServices.length === 0) {
      toast({ title: 'Yêu cầu dịch vụ', description: 'Vui lòng chọn ít nhất một dịch vụ.', variant: 'destructive' });
      return;
    }
    if (detailAction === 'reject' && detailReasonValues.length === 0) {
      toast({ title: 'Yêu cầu lý do', description: 'Vui lòng chọn ít nhất một lý do từ chối.', variant: 'destructive' });
      return;
    }

    setIsSubmittingDetail(true);
    try {
      if (detailAction === 'approve') {
        await approveDriver(viewDriver.id, detailServices, detailAdminNote);
        toast({ title: 'Đã duyệt tài xế', description: `${driverName} đã được duyệt.` });
      } else {
        await rejectDriver(viewDriver.id, combineRejectReason(detailReasonValues, detailReasonNote), detailAdminNote);
        toast({ title: 'Đã từ chối tài xế', description: `${driverName} đã bị từ chối.` });
      }
      setViewDriver(null);
      resetDetailAction();
      fetchDrivers(activeTab, filters, currentPage, pageSize, sortConfig);
      refreshNeedsReviewCount();
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: `Không thể ${detailAction === 'approve' ? 'duyệt' : 'từ chối'} tài xế`,
        description: err.message,
      });
    } finally {
      setIsSubmittingDetail(false);
    }
  };

  const openAssignDialog = async (driver: Driver) => {
    setAssignDriver(driver);
    setSelectedCompanyId(driver.transportCompanyId || '');
    try {
      const list = await getTransportCompanyList();
      setTransportCompanies(list);
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Lỗi', description: 'Không thể tải danh sách đơn vị vận tải.' });
    }
  };

  const openAssignLinkedDialog = async (driver: Driver) => {
    setAssignLinkedDriver(driver);
    setSelectedLinkedCompanyId(driver.linkedTransportCompanyId || '');
    try {
      const list = await getTransportCompanyList();
      setTransportCompanies(list);
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Lỗi', description: 'Không thể tải danh sách HTX.' });
    }
  };

  // Vá 1 dòng tài xế tại chỗ (optimistic) — dùng cho tick "đã gọi" / lưu ghi chú CSKH.
  const patchDriverRow = (id: string, patch: Partial<Driver>) =>
    setDrivers((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));

  // Đổi tên ghi chú ở danh mục: BE đã cập nhật csNote của mọi tài xế đang dùng; vá nốt
  // các dòng đang hiển thị để không hiện "(tự nhập) <tên cũ>" cho tới khi tải lại.
  React.useEffect(
    () =>
      subscribeDriverNotePresets(({ rename }) => {
        if (!rename) return;
        const swap = <T extends { csNote?: string | null }>(d: T): T =>
          d.csNote === rename.from ? { ...d, csNote: rename.to } : d;
        setDrivers((prev) => prev.map(swap));
        setViewDriver((v) => (v ? swap(v) : v));
      }),
    [],
  );

  const toggleCsCalled = async (driver: Driver) => {
    // Giá trị ĐÍCH do client quyết, không phụ thuộc shape response. Trước đây hàm này
    // vá thẳng `updated.csCalled`; chỉ cần response thiếu/đổi tên field là thành
    // `undefined` → `!!undefined` = false → ô tick không đổi, phải F5 mới thấy.
    const next = !driver.csCalled;
    setCsBusyId(driver.id);
    try {
      const updated = await updateDriverCsStatus(driver.id, { csCalled: next });
      patchDriverRow(driver.id, {
        csCalled: updated?.csCalled ?? next,
        csCalledAt: updated?.csCalledAt ?? (next ? new Date().toISOString() : null),
        csCalledByName: updated?.csCalledByName ?? null,
      });
      // Response không mang đủ field (tên CSKH / mốc giờ) → nạp lại danh sách để hàng
      // hiển thị đúng, thay vì bắt người dùng tự F5.
      if (updated?.csCalled === undefined || (next && !updated?.csCalledByName)) {
        void fetchDrivers(activeTab, filters, currentPage, pageSize, sortConfig);
      }
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Không cập nhật được', description: err.message });
    } finally {
      setCsBusyId(null);
    }
  };

  const saveCsNote = async (driver: Driver, note: string | null) => {
    try {
      const updated = await updateDriverCsStatus(driver.id, { csNote: note ?? '' });
      // Giá trị ĐÍCH do client quyết (như toggleCsCalled) — không phụ thuộc shape response.
      patchDriverRow(driver.id, { csNote: updated?.csNote ?? note });
      return updated?.csNote ?? note;
    } catch (err: any) {
      // 403 khi chọn chuỗi ngoài danh mục (không quyền) cũng hiện message tiếng Việt từ BE.
      toast({ variant: 'destructive', title: 'Không lưu được ghi chú', description: err.message });
      return undefined;
    }
  };

  const handleAssign = async () => {
    if (!assignDriver || !selectedCompanyId) return;
    setIsAssigning(true);
    try {
      await assignTransportCompany(assignDriver.id, selectedCompanyId);
      toast({ title: 'Thành công', description: 'Đã gán đơn vị vận tải cho tài xế.' });
      setAssignDriver(null);
      setSelectedCompanyId('');
      fetchDrivers(activeTab, filters, currentPage, pageSize, sortConfig);
      refreshNeedsReviewCount();
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Lỗi', description: err.message });
    } finally {
      setIsAssigning(false);
    }
  };

  const handleAssignLinked = async (targetId: string | null) => {
    if (!assignLinkedDriver) return;
    setIsAssigningLinked(true);
    try {
      await assignLinkedTransportCompany(assignLinkedDriver.id, targetId);
      toast({
        title: 'Thành công',
        description: targetId ? 'Đã gán HTX liên kết cho tài xế.' : 'Đã gỡ HTX liên kết khỏi tài xế.',
      });
      setAssignLinkedDriver(null);
      setSelectedLinkedCompanyId('');
      fetchDrivers(activeTab, filters, currentPage, pageSize, sortConfig);
      refreshNeedsReviewCount();
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Lỗi', description: err.message });
    } finally {
      setIsAssigningLinked(false);
    }
  };

  return (
    <>
      <Tabs value={activeTab} onValueChange={handleTabChange}>
        <div className="pb-4">
          <TabsList>
            <TabsTrigger value="all">Tất cả</TabsTrigger>
            <TabsTrigger value="unsubmitted">Chưa nộp hồ sơ</TabsTrigger>
            <TabsTrigger value="pending">Chờ duyệt</TabsTrigger>
            <TabsTrigger value="true">Đã duyệt</TabsTrigger>
            <TabsTrigger value="false">Từ chối</TabsTrigger>
            <TabsTrigger value="needsReview" className="gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5" />
              Cần kiểm tra
              {needsReviewCount > 0 && (
                <span
                  aria-label={`${needsReviewCount} tài xế cần kiểm tra`}
                  className="inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-red-500 px-1.5 text-xs font-medium text-white"
                >
                  {needsReviewCount}
                </span>
              )}
            </TabsTrigger>
          </TabsList>
        </div>

        <DriversFilterBar
          value={filters}
          onChange={handleFiltersChange}
          showOnlineState={onlineFilterApplies(activeTab)}
        />

        {onlineWarning && (
          <div className="mb-4 flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {onlineWarning === 'unsupported'
              ? 'Backend chưa hỗ trợ lọc trạng thái online — danh sách bên dưới CHƯA được lọc.'
              : 'Không đọc được tín hiệu ứng dụng tài xế lúc này — kết quả lọc online không đáng tin.'}
          </div>
        )}

        {provinceFilterWarning && (
          <div className="mb-4 flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            Backend chưa hỗ trợ lọc theo tỉnh — danh sách bên dưới CHƯA được lọc.
          </div>
        )}

        {activeTab === 'needsReview' && (
          <div className="mb-4 flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
            <AlertTriangle className="h-4 w-4" />
            Đang hiển thị tài xế có thông tin chưa chuẩn. Tổng: {totalItems} tài xế.
          </div>
        )}
        <Card className="[container-type:inline-size]">
          <div data-stack-sortbar="xl" className="flex items-center justify-between gap-2 border-b bg-muted/20 px-3 py-2 text-xs">
            <span className="font-medium text-muted-foreground">
              {totalItems.toLocaleString('vi-VN')} tài xế
            </span>
            <label className="flex items-center gap-1.5 text-muted-foreground">
              <span>Sắp xếp:</span>
              <select
                aria-label="Sắp xếp tài xế"
                className="h-8 rounded-md border bg-background px-2 text-xs text-foreground [@media(pointer:coarse)]:text-base"
                value={sortConfig ? `${String(sortConfig.key)}:${sortConfig.direction}` : 'default'}
                onChange={(e) => {
                  if (e.target.value === 'default') {
                    setSortConfig(null);
                  } else {
                    const [key, direction] = e.target.value.split(':') as [SortKey, 'ascending' | 'descending'];
                    setSortConfig({ key, direction });
                  }
                  setCurrentPage(1);
                }}
              >
                <option value="default">Mặc định</option>
                <option value="name:ascending">Tên tài xế (A → Z)</option>
                <option value="name:descending">Tên tài xế (Z → A)</option>
                <option value="csLastCallAt:descending">Ngày làm việc (gần nhất)</option>
                <option value="csLastCallAt:ascending">Ngày làm việc (cũ nhất)</option>
              </select>
            </label>
          </div>
          <Table stackBelow="xl">
            <TableHeader>
              <TableRow>
                <TableHead>
                  <Button variant="ghost" onClick={() => requestSort('name')}>
                    Tài xế
                    <ArrowUpDown className="ml-2 h-4 w-4" />
                  </Button>
                </TableHead>
                <TableHead>Phương tiện</TableHead>
                <TableHead>Đơn vị vận tải (HTX)</TableHead>
                <TableHead className="text-right">Số dư ví</TableHead>
                <TableHead>Khu vực hoạt động</TableHead>
                {showStatusCol && (
                  <TableHead>{activeTab === 'all' ? 'Trạng thái' : 'Online'}</TableHead>
                )}
                <TableHead>
                  <Button variant="ghost" onClick={() => requestSort('csLastCallAt')}>
                    Ngày làm việc
                    <ArrowUpDown className="ml-2 h-4 w-4" />
                  </Button>
                </TableHead>
                <TableHead className="text-center">Đã gọi điện</TableHead>
                <TableHead>Ghi chú</TableHead>
                <TableHead className={STICKY_ACTION_HEAD_CLASS}>
                  <span className="sr-only">Thao tác</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={colCount} className="h-24 text-center">
                    <Loader2 className="mx-auto h-8 w-8 animate-spin text-primary" />
                  </TableCell>
                </TableRow>
              ) : error ? (
                <TableRow>
                  <TableCell colSpan={colCount} className="text-center text-destructive">
                    {error}
                  </TableCell>
                </TableRow>
              ) : sortedDrivers.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={colCount} className="h-24 text-center">
                    {activeTab === 'needsReview' && !hasAnyFilter(filters)
                      ? '✅ Tất cả tài xế đều có thông tin đầy đủ.'
                      : 'Không tìm thấy tài xế nào.'}
                  </TableCell>
                </TableRow>
              ) : (
                sortedDrivers.map((driver) => {
                  const driverName = driver.name || driver.user?.fullName || 'Tài xế';
                  const driverPhone = driver.phone || driver.user?.phone || 'Chưa có SĐT';
                  return (
                  <TableRow
                    key={driver.id}
                    className="group/row cursor-pointer hover:bg-muted/50"
                    onClick={() => setViewDriver(driver)}
                  >
                    <TableCell data-card="header" className="font-medium">
                      <div className="flex items-center gap-2 2xl:gap-3">
                        <Avatar className="xl:max-2xl:h-8 xl:max-2xl:w-8">
                          <AvatarImage src={getImageUrl(driver.user?.avatarUrl || driver.user?.avatar)} alt={driverName} data-ai-hint="person portrait" />
                          <AvatarFallback>{driverName.charAt(0)}</AvatarFallback>
                        </Avatar>
                        <div className="grid min-w-0">
                          <span className="font-semibold">{driverName}</span>
                          <span className="text-sm text-muted-foreground">{driverPhone}</span>
                          <DriverIssueBadges issues={driver.issues} />
                          {driver.isBanned ? (
                            <Badge variant="destructive" className="w-fit gap-1 mt-0.5">
                              <Ban className="h-3 w-3" /> Đã khoá
                            </Badge>
                          ) : isSuspendedNow(driver) && (
                            <Badge className="w-fit gap-1 mt-0.5 bg-amber-100 text-amber-800 border-amber-300 hover:bg-amber-100 dark:bg-amber-900/40 dark:text-amber-300 dark:border-amber-800">
                              <Clock className="h-3 w-3" /> Tạm khoá chuyến · {formatVnDateTime(driver.suspendedUntil)}
                            </Badge>
                          )}
                          {driver.tripReceiveHidden && (
                            <Badge className="w-fit gap-1 mt-0.5 bg-rose-100 text-rose-800 border-rose-300 hover:bg-rose-100 dark:bg-rose-900/40 dark:text-rose-300 dark:border-rose-800">
                              <EyeOff className="h-3 w-3" /> Đang khoá ẩn chuyến
                            </Badge>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className={
                              driver.tripReceiveHidden
                                ? 'mt-1 h-7 w-fit gap-1 px-2 text-xs text-emerald-700 border-emerald-300 hover:bg-emerald-50 dark:border-emerald-800 dark:text-emerald-300'
                                : 'mt-1 h-7 w-fit gap-1 px-2 text-xs text-rose-700 border-rose-300 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-300'
                            }
                            onClick={(e) => {
                              e.stopPropagation();
                              openHiddenTripLockDialog(driver);
                            }}
                          >
                            {driver.tripReceiveHidden ? (
                              <><Eye className="h-3 w-3" /> Mở khoá ẩn chuyến</>
                            ) : (
                              <><EyeOff className="h-3 w-3" /> Khoá ẩn nhận chuyến</>
                            )}
                          </Button>
                          {/* Trạng thái CSKH cuối cùng (loại mốc gần nhất) — để CSKH nắm nhanh khỏi mở chi tiết. */}
                          {(() => {
                            const meta = driver.csLastCallType
                              ? CALL_TYPE_META[driver.csLastCallType as keyof typeof CALL_TYPE_META]
                              : null;
                            if (!meta) return null;
                            const Icon = meta.icon;
                            return (
                              <Badge
                                variant="outline"
                                className={`w-fit gap-1 mt-0.5 ${meta.tone}`}
                                title={driver.csLastCallAt ? `CSKH · ${formatVnDateTime(driver.csLastCallAt)}` : 'CSKH'}
                              >
                                <Icon className="h-3 w-3" /> {meta.label}
                              </Badge>
                            );
                          })()}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell data-label="Phương tiện">
                      <div className="grid">
                        <span className="font-semibold">{driver.vehicle?.model || driver.vehicleRegistration?.model || 'N/A'}</span>
                        <span className="text-sm text-muted-foreground">{driver.vehicle?.plateNumber || driver.vehicleRegistration?.plateNumber || 'Chưa có'}</span>
                      </div>
                    </TableCell>
                    <TableCell data-label="Đơn vị vận tải (HTX)">
                      <DriverHtxCell driver={driver} />
                    </TableCell>
                    <TableCell data-label="Số dư ví" className="text-right tabular-nums whitespace-nowrap">
                      <div className="text-sm">
                        <div className="font-medium">{new Intl.NumberFormat('vi-VN').format(driver.wallets?.deposit ?? 0)}<span className="text-muted-foreground"> đ</span></div>
                        <div className="text-xs text-muted-foreground">KM: {new Intl.NumberFormat('vi-VN').format(driver.wallets?.main ?? 0)} đ</div>
                      </div>
                    </TableCell>
                    <TableCell data-label="Khu vực hoạt động" data-card="wide">
                      {/* Tỉnh hoạt động (34 tỉnh sáp nhập). Tuyến đã bỏ, không còn fallback. */}
                      {driver.provinces && driver.provinces.length > 0 ? (
                        <div
                          className="flex flex-wrap gap-1"
                          title={driver.provinces.map((p) => p.name).join(', ')}
                        >
                          {driver.provinces.slice(0, 3).map((p) => (
                            <span
                              key={p.id}
                              className="inline-flex items-center rounded-md bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 px-1.5 py-0.5 text-xs font-medium"
                            >
                              {p.name}
                            </span>
                          ))}
                          {driver.provinces.length > 3 && (
                            <span
                              className="inline-flex items-center rounded-md bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground"
                            >
                              +{driver.provinces.length - 3}
                            </span>
                          )}
                        </div>
                      ) : driverLacksProvince(driver) ? (
                        <NoProvinceWarning />
                      ) : (
                        <span className="text-sm text-muted-foreground">Chưa chọn tỉnh</span>
                      )}
                    </TableCell>
                    {showStatusCol && (
                      <TableCell data-label={activeTab === 'all' ? 'Trạng thái' : 'Online'}>
                        {activeTab === 'all' ? (
                          <div className="flex flex-wrap items-center gap-1">
                            {getStatusBadge(driver)}
                            {(getDriverApprovalStatus(driver) === 'approved' || Boolean(filters.onlineState)) &&
                              getOnlineBadge(driver)}
                          </div>
                        ) : (
                          getOnlineBadge(driver)
                        )}
                      </TableCell>
                    )}
                    {/* Ngày làm việc CSKH gần nhất (từ lịch sử làm việc) — CSKH quét nhanh ai lâu chưa xử lý. */}
                    <TableCell data-label="Ngày làm việc">
                      {driver.csLastCallAt ? (
                        <div className="text-xs 2xl:text-sm tabular-nums">
                          <div className="2xl:whitespace-nowrap">{formatVnDateTime(driver.csLastCallAt)}</div>
                          {(() => {
                            const meta = driver.csLastCallType
                              ? CALL_TYPE_META[driver.csLastCallType as keyof typeof CALL_TYPE_META]
                              : null;
                            return meta ? <div className="text-xs text-muted-foreground">{meta.label}</div> : null;
                          })()}
                        </div>
                      ) : (
                        <span className="text-sm text-muted-foreground">Chưa có</span>
                      )}
                    </TableCell>
                    {/* CSKH: đã gọi điện (tick nhanh, kèm ai/lúc nào) — stopPropagation để không mở dialog chi tiết. */}
                    <TableCell data-label="Đã gọi điện" onClick={(e) => e.stopPropagation()} className="text-center">
                      <div className="flex flex-col items-center max-xl:items-start gap-1">
                        {csBusyId === driver.id ? (
                          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                        ) : (
                          <Checkbox
                            checked={!!driver.csCalled}
                            onCheckedChange={() => toggleCsCalled(driver)}
                            aria-label={`Đã gọi điện ${driverName}`}
                          />
                        )}
                        {driver.csCalled && driver.csCalledByName && (
                          <span
                            className="text-[10px] leading-tight text-muted-foreground"
                            title={driver.csCalledAt ? formatVnDateTime(driver.csCalledAt) : undefined}
                          >
                            {driver.csCalledByName}
                            {driver.csCalledAt ? ` · ${formatVnDateTime(driver.csCalledAt)}` : ''}
                          </span>
                        )}
                      </div>
                    </TableCell>
                    {/* CSKH: ghi chú nội bộ — chọn từ danh mục (quyền driver-note-presets mới thêm/sửa/xoá mục). */}
                    <TableCell data-label="Ghi chú nội bộ" data-card="full" onClick={(e) => e.stopPropagation()} className="xl:min-w-[130px] 2xl:min-w-[210px] xl:max-w-[300px] align-top">
                      <DriverNoteSelect
                        value={driver.csNote ?? null}
                        onChange={async (note) => {
                          await saveCsNote(driver, note);
                        }}
                      />
                    </TableCell>
                    <TableCell
                      data-card="menu"
                      className={STICKY_ACTION_CELL_CLASS}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" className="h-8 w-8 p-0">
                            <span className="sr-only">Mở menu</span>
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuLabel>Thao tác</DropdownMenuLabel>
                          <DropdownMenuItem onSelect={() => setTimeout(() => setViewDriver(driver), 0)}>Xem chi tiết</DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => setTimeout(() => openAssignDialog(driver), 0)}>
                            <Building2 className="mr-2 h-4 w-4" /> Gán đơn vị vận tải
                          </DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => setTimeout(() => openAssignLinkedDialog(driver), 0)}>
                            <Handshake className="mr-2 h-4 w-4" /> Gán HTX liên kết
                          </DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => setTimeout(() => setWalletDriver(driver), 0)}>
                            <WalletIcon className="mr-2 h-4 w-4" /> Nạp / trừ tiền
                          </DropdownMenuItem>
                          {driver.isBanned ? (
                            <DropdownMenuItem onSelect={() => setTimeout(() => { setUnbanNote(''); setUnbanTarget(driver); }, 0)}>
                              <LockOpen className="mr-2 h-4 w-4" /> Mở khoá tài khoản
                            </DropdownMenuItem>
                          ) : (
                            <DropdownMenuItem
                              onSelect={() => setTimeout(() => { setBanReason(''); setBanNote(''); setBanTarget(driver); }, 0)}
                              className="text-destructive focus:text-destructive"
                            >
                              <Ban className="mr-2 h-4 w-4" /> Khoá tài khoản (vĩnh viễn)
                            </DropdownMenuItem>
                          )}
                          {!driver.isBanned && (
                            isSuspendedNow(driver) ? (
                              <DropdownMenuItem onSelect={() => setTimeout(() => { setUnsuspendNote(''); setUnsuspendTarget(driver); }, 0)}>
                                <PlayCircle className="mr-2 h-4 w-4" /> Gỡ khoá nhận chuyến
                              </DropdownMenuItem>
                            ) : (
                              <DropdownMenuItem onSelect={() => setTimeout(() => openSuspendDialog(driver), 0)}>
                                <Clock className="mr-2 h-4 w-4" /> Tạm khoá nhận chuyến
                              </DropdownMenuItem>
                            )
                          )}
                          <DropdownMenuItem onSelect={() => setTimeout(() => openHiddenTripLockDialog(driver), 0)}>
                            {driver.tripReceiveHidden ? (
                              <><Eye className="mr-2 h-4 w-4" /> Mở khoá ẩn chuyến</>
                            ) : (
                              <><EyeOff className="mr-2 h-4 w-4" /> Khoá ẩn nhận chuyến</>
                            )}
                          </DropdownMenuItem>
                          {(() => {
                            const ds = getDriverApprovalStatus(driver);
                            // Approved drivers also need a way back to pending
                            // or rejected (compliance / re-review). Show move-back
                            // + reject; approve stays hidden since they're already
                            // approved. Pending drivers see approve + reject.
                            // Rejected sees move-back + approve shortcut.
                            return (
                              <>
                                <DropdownMenuSeparator />
                                {ds !== 'pending' && (
                                  <DropdownMenuItem onSelect={() => setTimeout(() => setMoveBackTarget(driver), 0)}>
                                    <RotateCcw className="mr-2 h-4 w-4" /> Đưa lại Chờ duyệt
                                  </DropdownMenuItem>
                                )}
                                {ds !== 'rejected' && (
                                  <DropdownMenuItem onSelect={() => setTimeout(() => openConfirmationDialog(driver, 'reject'), 0)} className="text-destructive focus:text-destructive">
                                    <XCircle className="mr-2 h-4 w-4" /> Từ chối
                                  </DropdownMenuItem>
                                )}
                                {ds !== 'approved' && (
                                  <DropdownMenuItem onSelect={() => setTimeout(() => openConfirmationDialog(driver, 'approve'), 0)}>
                                    <CheckCircle className="mr-2 h-4 w-4" /> Duyệt
                                  </DropdownMenuItem>
                                )}
                              </>
                            );
                          })()}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
          {/* Pagination Controls */}
          <div className="flex flex-col gap-3 border-t px-3 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-4 sm:py-4">
            <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground sm:justify-start">
              <div className="flex items-center gap-2">
                <span>Hiển thị</span>
                <Select value={String(pageSize)} onValueChange={(val) => { setPageSize(Number(val)); setCurrentPage(1); }}>
                  <SelectTrigger className="h-8 w-[70px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="10">10</SelectItem>
                    <SelectItem value="20">20</SelectItem>
                    <SelectItem value="50">50</SelectItem>
                    <SelectItem value="100">100</SelectItem>
                  </SelectContent>
                </Select>
                <span>/ {totalItems} kết quả</span>
              </div>
            </div>
            <div className="flex items-center justify-between gap-2 sm:justify-end">
              <span className="text-sm text-muted-foreground">
                Trang {currentPage} / {totalPages}
              </span>
              <div className="flex items-center gap-1">
                <Button
                  variant="outline"
                  size="icon"
                  className="h-8 w-8"
                  onClick={() => setCurrentPage(1)}
                  disabled={currentPage <= 1 || isLoading}
                >
                  <ChevronsLeft className="h-4 w-4" />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  className="h-8 w-8"
                  onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
                  disabled={currentPage <= 1 || isLoading}
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  className="h-8 w-8"
                  onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
                  disabled={currentPage >= totalPages || isLoading}
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  className="h-8 w-8"
                  onClick={() => setCurrentPage(totalPages)}
                  disabled={currentPage >= totalPages || isLoading}
                >
                  <ChevronsRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </div>
        </Card>
      </Tabs>

      <AlertDialog open={dialogState.open} onOpenChange={closeConfirmationDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Xác nhận</AlertDialogTitle>
            <AlertDialogDescription>
              {dialogState.action === 'approve'
                ? `Bạn sắp duyệt tài xế ${dialogState.driver?.name || dialogState.driver?.user?.fullName || 'Driver'}. Họ sẽ được thông báo và bắt đầu nhận chuyến.`
                : `Bạn sắp từ chối tài xế ${dialogState.driver?.name || dialogState.driver?.user?.fullName || 'Driver'}.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {dialogState.action === 'approve' && (
            <div className="grid gap-2 pt-2 pb-4">
              <Label>Loại dịch vụ được phép</Label>
              <div className="flex flex-col gap-2 mt-2">
                {['RIDE', 'CARPOOL', 'DELIVERY'].map((service) => (
                  <div key={service} className="flex items-center space-x-2">
                    <Checkbox 
                      id={`service-${service}`} 
                      checked={enabledServices.includes(service)}
                      onCheckedChange={(checked) => {
                        if (checked) {
                          setEnabledServices([...enabledServices, service]);
                        } else {
                          setEnabledServices(enabledServices.filter(s => s !== service));
                        }
                      }}
                    />
                    <label
                      htmlFor={`service-${service}`}
                      className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
                    >
                      {service === 'RIDE' ? 'Chở khách (Taxi)' : service === 'CARPOOL' ? 'Đi chung' : 'Giao hàng'}
                    </label>
                  </div>
                ))}
              </div>
            </div>
          )}
          {dialogState.action === 'reject' && (
            <div className="pt-2">
              <RejectReasonPicker
                selectedValues={rejectionValues}
                onSelectedValuesChange={setRejectionValues}
                note={rejectionNote}
                onNoteChange={setRejectionNote}
              />
            </div>
          )}
          <div className="space-y-1.5 pt-2">
            <label className="text-xs font-medium text-muted-foreground">Ghi chú nội bộ (tuỳ chọn — không hiện cho tài xế)</label>
            <Textarea value={adminNote} onChange={(e) => setAdminNote(e.target.value)} placeholder="Ghi chú cho admin…" rows={2} />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={closeConfirmationDialog}>Hủy</AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmAction}>
              {dialogState.action === 'approve' ? 'Duyệt' : 'Xác nhận từ chối'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* CHI TIẾT TÀI XẾ — bản A (đầy quyền) render INLINE ở đây (trang Quản lý tài xế).
          ⚠️ CÓ BẢN SONG SONG: component DriverDetailDialog trong driver-detail-dialog.tsx
          (bản B, read-only) dùng ở trang "Đơn vị vận tải". Sửa field HIỂN THỊ ở bản này
          nhớ sửa cả bản B — đã quên 2 lần (5ffe97d: timeline CSKH; ô "Số ghế"). */}
      <Dialog open={!!viewDriver} onOpenChange={(open) => { if (!open) { setViewDriver(null); setEditingServices(null); resetDetailAction(); setEditingName(false); setEditingVehicle(false); setEditingProvinces(null); } }}>
        <DialogContent className="w-[95vw] max-w-2xl max-h-[90dvh] overflow-y-auto p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle>Chi tiết tài xế</DialogTitle>
          </DialogHeader>
          {viewDriver && (
            <div className="space-y-6">
              <div className="flex items-center space-x-4">
                <Avatar className="h-16 w-16">
                  <AvatarImage src={getImageUrl(viewDriver.user?.avatarUrl || viewDriver.user?.avatar)} alt={viewDriver.name || viewDriver.user?.fullName} />
                  <AvatarFallback>{(viewDriver.name || viewDriver.user?.fullName || 'Driver').charAt(0)}</AvatarFallback>
                </Avatar>
                <div className="flex-1 min-w-0">
                  {editingName ? (
                    <div className="flex items-center gap-2">
                      <Input
                        value={nameDraft}
                        onChange={(e) => setNameDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleSaveName();
                          if (e.key === 'Escape') setEditingName(false);
                        }}
                        disabled={savingName}
                        autoFocus
                        className="h-8 text-base font-bold"
                      />
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8 shrink-0"
                        onClick={handleSaveName}
                        disabled={savingName}
                        aria-label="Lưu"
                      >
                        {savingName ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckIcon className="h-4 w-4" />}
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8 shrink-0"
                        onClick={() => setEditingName(false)}
                        disabled={savingName}
                        aria-label="Huỷ"
                      >
                        <XIcon className="h-4 w-4" />
                      </Button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1 group">
                      <h3 className="text-xl font-bold truncate">{viewDriver.name || viewDriver.user?.fullName || 'Tài xế'}</h3>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7 shrink-0 opacity-60 hover:opacity-100"
                        onClick={() => {
                          setNameDraft(viewDriver.name || viewDriver.user?.fullName || '');
                          setEditingName(true);
                        }}
                        aria-label="Sửa tên"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  )}
                  <p className="text-sm text-muted-foreground truncate">{viewDriver.phone || viewDriver.user?.phone || 'Chưa có SĐT'}</p>
                  <p className="text-sm font-medium mt-1 flex items-center gap-1.5">
                    Trạng thái: {getStatusBadge(viewDriver)}
                    {viewDriver.isBanned && <Badge variant="destructive" className="gap-1"><Ban className="h-3 w-3" /> Đã khoá</Badge>}
                  </p>
                </div>
              </div>

              {viewDriver.isBanned && (
                <div className="rounded-md border border-red-400 bg-red-100 dark:border-red-800 dark:bg-red-950/50 p-3 flex items-start gap-2">
                  <Ban className="h-4 w-4 text-red-600 mt-0.5 shrink-0" />
                  <div className="flex-1 text-sm">
                    <div className="font-semibold text-red-700 dark:text-red-400">
                      Tài khoản đã bị khoá{viewDriver.bannedAt ? ` · ${new Date(viewDriver.bannedAt).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}` : ''}
                    </div>
                    {viewDriver.bannedReason && (
                      <p className="mt-0.5 text-red-900 dark:text-red-200">Lý do: {viewDriver.bannedReason}</p>
                    )}
                    <p className="mt-1 text-xs text-red-700/80 dark:text-red-300/80">Tài xế bị đăng xuất và không thể đăng nhập cho tới khi được mở khoá.</p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="shrink-0 border-red-300 text-red-700 hover:bg-red-50 dark:border-red-800 dark:text-red-300"
                    onClick={() => { const d = viewDriver; setViewDriver(null); setUnbanNote(''); setUnbanTarget(d); }}
                  >
                    <LockOpen className="mr-1.5 h-3.5 w-3.5" /> Mở khoá
                  </Button>
                </div>
              )}

              {!viewDriver.isBanned && isSuspendedNow(viewDriver) && (
                <div className="rounded-md border border-amber-400 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/40 p-3 flex items-start gap-2">
                  <Clock className="h-4 w-4 text-amber-600 mt-0.5 shrink-0" />
                  <div className="flex-1 text-sm">
                    <div className="font-semibold text-amber-700 dark:text-amber-400">
                      Đang tạm khoá nhận chuyến · đến {formatVnDateTime(viewDriver.suspendedUntil)}
                    </div>
                    {viewDriver.suspendedReason && (
                      <p className="mt-0.5 text-amber-900 dark:text-amber-200">Lý do: {viewDriver.suspendedReason}</p>
                    )}
                    <p className="mt-1 text-xs text-amber-700/80 dark:text-amber-300/80">Tài xế vẫn đăng nhập được nhưng không nhận chuyến mới tới khi hết hạn.</p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="shrink-0 border-amber-300 text-amber-700 hover:bg-amber-50 dark:border-amber-800 dark:text-amber-300"
                    onClick={() => { const d = viewDriver; setViewDriver(null); setUnsuspendNote(''); setUnsuspendTarget(d); }}
                  >
                    <PlayCircle className="mr-1.5 h-3.5 w-3.5" /> Gỡ khoá
                  </Button>
                </div>
              )}

              {viewDriver.tripReceiveHidden && (
                <div className="rounded-md border border-rose-300 bg-rose-50 dark:border-rose-800 dark:bg-rose-950/40 p-3 flex items-start gap-2">
                  <EyeOff className="h-4 w-4 text-rose-600 mt-0.5 shrink-0" />
                  <div className="flex-1 text-sm">
                    <div className="font-semibold text-rose-700 dark:text-rose-400">
                      Đang khoá ẩn nhận chuyến{viewDriver.tripReceiveHiddenAt ? ` · ${formatVnDateTime(viewDriver.tripReceiveHiddenAt)}` : ''}
                    </div>
                    <p className="mt-1 text-xs text-rose-700/80 dark:text-rose-300/80">Tài xế vẫn mở app bình thường nhưng bị ẩn toàn bộ chuyến và bị chặn khỏi danh sách gán tay (không nhận thông báo khoá).</p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="shrink-0 border-rose-300 text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:text-rose-300"
                    onClick={() => { const d = viewDriver; setViewDriver(null); openHiddenTripLockDialog(d); }}
                  >
                    <Eye className="mr-1.5 h-3.5 w-3.5" /> Mở khoá ẩn
                  </Button>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">ID</Label>
                  <p className="font-medium text-sm break-all">{viewDriver.id}</p>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">Số bằng lái</Label>
                  <p className="font-medium text-sm">{viewDriver.licenseNumber || 'N/A'}</p>
                </div>
              </div>

              <div className="border-t pt-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-semibold">Số dư ví</h4>
                  <Button size="sm" variant="outline" onClick={() => { const d = viewDriver; setViewDriver(null); setWalletDriver(d); }}>
                    <WalletIcon className="mr-2 h-4 w-4" /> Nạp / trừ tiền
                  </Button>
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-3">
                  <div className="rounded-md border bg-muted/40 p-3">
                    <div className="text-xs text-muted-foreground">Ví chính (cọc)</div>
                    <div className="font-semibold tabular-nums">{new Intl.NumberFormat('vi-VN').format(viewDriver.wallets?.deposit ?? 0)} đ</div>
                  </div>
                  <div className="rounded-md border bg-muted/40 p-3">
                    <div className="text-xs text-muted-foreground">Ví khuyến mại</div>
                    <div className="font-semibold tabular-nums">{new Intl.NumberFormat('vi-VN').format(viewDriver.wallets?.main ?? 0)} đ</div>
                  </div>
                </div>
              </div>

              {viewDriver.vehicleRegistration && (
                <div className="space-y-2 border-t pt-4">
                  <div className="flex items-center justify-between">
                    <h4 className="font-semibold">Đăng ký xe</h4>
                    {!editingVehicle ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 gap-1"
                        onClick={() => {
                          setVehicleDraft({
                            plateNumber: viewDriver.vehicleRegistration?.plateNumber ?? '',
                            brand: viewDriver.vehicleRegistration?.brand ?? '',
                            model: viewDriver.vehicleRegistration?.model ?? '',
                            color: viewDriver.vehicleRegistration?.color ?? '',
                            seats: viewDriver.vehicleRegistration?.seats?.toString() ?? '',
                          });
                          setEditingVehicle(true);
                        }}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Sửa
                      </Button>
                    ) : (
                      <div className="flex gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 gap-1"
                          onClick={handleSaveVehicle}
                          disabled={savingVehicle}
                        >
                          {savingVehicle ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckIcon className="h-3.5 w-3.5" />}
                          Lưu
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 gap-1"
                          onClick={() => setEditingVehicle(false)}
                          disabled={savingVehicle}
                        >
                          <XIcon className="h-3.5 w-3.5" />
                          Huỷ
                        </Button>
                      </div>
                    )}
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
                    <div className="space-y-1">
                      <Label className="text-xs text-muted-foreground">Biển số</Label>
                      {editingVehicle ? (
                        <Input
                          className="h-8"
                          value={vehicleDraft.plateNumber}
                          onChange={(e) => setVehicleDraft((d) => ({ ...d, plateNumber: e.target.value }))}
                          disabled={savingVehicle}
                        />
                      ) : (
                        <p className="font-medium text-sm">{viewDriver.vehicleRegistration.plateNumber}</p>
                      )}
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs text-muted-foreground">Hãng xe</Label>
                      {editingVehicle ? (
                        <Input
                          className="h-8"
                          value={vehicleDraft.brand}
                          onChange={(e) => setVehicleDraft((d) => ({ ...d, brand: e.target.value }))}
                          disabled={savingVehicle}
                        />
                      ) : (
                        <p className="font-medium text-sm">{viewDriver.vehicleRegistration.brand}</p>
                      )}
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs text-muted-foreground">Dòng xe</Label>
                      {editingVehicle ? (
                        <Input
                          className="h-8"
                          value={vehicleDraft.model}
                          onChange={(e) => setVehicleDraft((d) => ({ ...d, model: e.target.value }))}
                          disabled={savingVehicle}
                        />
                      ) : (
                        <p className="font-medium text-sm">{viewDriver.vehicleRegistration.model}</p>
                      )}
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs text-muted-foreground">Màu sắc</Label>
                      {editingVehicle ? (
                        <Input
                          className="h-8"
                          value={vehicleDraft.color}
                          onChange={(e) => setVehicleDraft((d) => ({ ...d, color: e.target.value }))}
                          disabled={savingVehicle}
                        />
                      ) : (
                        <p className="font-medium text-sm">{viewDriver.vehicleRegistration.color}</p>
                      )}
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs text-muted-foreground">
                        Số ghế (kể cả ghế lái)
                      </Label>
                      {/* Sửa được từ 09/08/2026. Đây là nguồn tính sức chứa điều phối, nên
                          giới hạn đúng 2 lựa chọn — nhập tự do chính là thứ đã đẻ ra "6 chỗ"
                          (tài khai số ghế KHÁCH) khiến admin không gán được chuyến 7 chỗ. */}
                      {editingVehicle ? (
                        <Select
                          value={vehicleDraft.seats}
                          onValueChange={(v) => setVehicleDraft((d) => ({ ...d, seats: v }))}
                        >
                          <SelectTrigger className="h-8"><SelectValue placeholder="Chọn số ghế" /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="5">5 chỗ (4 khách)</SelectItem>
                            <SelectItem value="7">7 chỗ (6 khách)</SelectItem>
                          </SelectContent>
                        </Select>
                      ) : (
                        <p className="font-medium text-sm">
                          {viewDriver.vehicleRegistration.seats
                            ? `${viewDriver.vehicleRegistration.seats} chỗ`
                            : '—'}
                        </p>
                      )}
                    </div>
                  </div>
                  {safeImageArray(viewDriver.vehicleRegistration.registrationImages).length > 0 && (
                    <div className="space-y-2 pt-3">
                      <Label className="text-xs text-muted-foreground">Ảnh đăng ký xe (Cà vẹt)</Label>
                      <ImageThumbList
                        urls={safeImageArray(viewDriver.vehicleRegistration.registrationImages).map((img) => getImageUrl(img))}
                        altPrefix="Registration"
                      />
                    </div>
                  )}
                  {safeImageArray(viewDriver.vehicleRegistration.inspectionImages).length > 0 && (
                    <div className="space-y-2 pt-3">
                      <Label className="text-xs text-muted-foreground">Ảnh đăng kiểm xe</Label>
                      <ImageThumbList
                        urls={safeImageArray(viewDriver.vehicleRegistration.inspectionImages).map((img) => getImageUrl(img))}
                        altPrefix="Inspection"
                      />
                    </div>
                  )}
                  {safeImageArray(viewDriver.vehicleRegistration.insuranceImages).length > 0 && (
                    <div className="space-y-2 pt-3">
                      <Label className="text-xs text-muted-foreground">Ảnh bảo hiểm xe</Label>
                      <ImageThumbList
                        urls={safeImageArray(viewDriver.vehicleRegistration.insuranceImages).map((img) => getImageUrl(img))}
                        altPrefix="Insurance"
                      />
                    </div>
                  )}
                  {safeImageArray(viewDriver.vehicleRegistration.images).length > 0 && (
                    <div className="space-y-2 pt-3">
                      <Label className="text-xs text-muted-foreground">Ảnh xe</Label>
                      <ImageThumbList
                        urls={safeImageArray(viewDriver.vehicleRegistration.images).map((img) => getImageUrl(img))}
                        altPrefix="Vehicle"
                      />
                    </div>
                  )}
                </div>
              )}

              {viewDriver.vehicle && !viewDriver.vehicleRegistration && (
                <div className="space-y-2 border-t pt-4">
                  <h4 className="font-semibold">Xe</h4>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
                    <div className="space-y-1">
                      <Label className="text-xs text-muted-foreground">Biển số</Label>
                      <p className="font-medium text-sm">{viewDriver.vehicle.plateNumber}</p>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs text-muted-foreground">Dòng xe</Label>
                      <p className="font-medium text-sm">{viewDriver.vehicle.model}</p>
                    </div>
                  </div>
                </div>
              )}

              {safeImageArray(viewDriver.cccdImages).length > 0 && (
                <div className="space-y-2 border-t pt-4">
                  <h4 className="font-semibold">Ảnh CCCD</h4>
                  <ImageThumbList
                    urls={safeImageArray(viewDriver.cccdImages).map((img) => getImageUrl(img))}
                    altPrefix="CCCD"
                  />
                </div>
              )}

              {safeImageArray(viewDriver.licenseImages).length > 0 && (
                <div className="space-y-2 border-t pt-4">
                  <h4 className="font-semibold">Ảnh bằng lái</h4>
                  <ImageThumbList
                    urls={safeImageArray(viewDriver.licenseImages).map((img) => getImageUrl(img))}
                    altPrefix="License"
                  />
                </div>
              )}

              {/* Giấy xác nhận HTX — admin upload hộ tài xế. Luôn hiển thị (kể cả
                  khi chưa có) để admin có nút Tải lên; có rồi thì nút Thay ảnh. */}
              <div className="space-y-2 border-t pt-4">
                <div className="flex items-center justify-between">
                  <h4 className="font-semibold">Giấy xác nhận HTX</h4>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={uploadingHtx}
                    onClick={() => htxFileInputRef.current?.click()}
                  >
                    {uploadingHtx && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    {viewDriver.htxConfirmationImage ? 'Thay ảnh' : 'Tải lên'}
                  </Button>
                </div>
                {viewDriver.htxConfirmationImage ? (
                  <ImageThumbList
                    urls={[getImageUrl(viewDriver.htxConfirmationImage)]}
                    altPrefix="HTX"
                  />
                ) : (
                  <p className="text-sm text-muted-foreground">Chưa có ảnh giấy xác nhận.</p>
                )}
                <input
                  ref={htxFileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleUploadHtxImage(f);
                    e.target.value = ''; // cho phép chọn lại cùng file
                  }}
                />
              </div>

              <div className="space-y-2 border-t pt-4">
                <div className="flex items-center justify-between">
                  <h4 className="font-semibold">Dịch vụ được phép</h4>
                  {editingServices === null ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setEditingServices([...(viewDriver.enabledServices ?? [])])}
                    >
                      Sửa
                    </Button>
                  ) : (
                    <div className="flex items-center gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={isSavingServices}
                        onClick={() => setEditingServices(null)}
                      >
                        Hủy
                      </Button>
                      <Button
                        size="sm"
                        disabled={isSavingServices || editingServices.length === 0}
                        onClick={async () => {
                          if (!viewDriver) return;
                          if (editingServices.length === 0) {
                            toast({ variant: 'destructive', title: 'Thiếu dịch vụ', description: 'Phải bật ít nhất một dịch vụ.' });
                            return;
                          }
                          setIsSavingServices(true);
                          try {
                            const updated = await updateDriverServices(viewDriver.id, editingServices);
                            setViewDriver({ ...viewDriver, enabledServices: updated.enabledServices ?? editingServices });
                            setEditingServices(null);
                            toast({ title: 'Đã cập nhật dịch vụ' });
                            fetchDrivers(activeTab, filters, currentPage, pageSize, sortConfig);
                            refreshNeedsReviewCount();
                          } catch (err: any) {
                            toast({ variant: 'destructive', title: 'Không thể cập nhật', description: err.message });
                          } finally {
                            setIsSavingServices(false);
                          }
                        }}
                      >
                        {isSavingServices && <Loader2 className="mr-2 h-3 w-3 animate-spin" />}
                        Lưu
                      </Button>
                    </div>
                  )}
                </div>
                {editingServices === null ? (
                  <div className="flex flex-wrap gap-2">
                    {(viewDriver.enabledServices ?? []).length === 0 ? (
                      <p className="text-sm text-muted-foreground italic">Chưa bật dịch vụ nào.</p>
                    ) : (
                      viewDriver.enabledServices!.map(service => (
                        <Badge key={service} variant="outline">
                          {service === 'RIDE' ? 'Chở khách (Taxi)' : service === 'CARPOOL' ? 'Đi chung' : service === 'DELIVERY' ? 'Giao hàng' : service}
                        </Badge>
                      ))
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                    {['RIDE', 'CARPOOL', 'DELIVERY'].map(service => (
                      <div key={service} className="flex items-center space-x-2">
                        <Checkbox
                          id={`edit-svc-${service}`}
                          checked={editingServices.includes(service)}
                          onCheckedChange={(checked) => {
                            if (checked) setEditingServices([...editingServices, service]);
                            else setEditingServices(editingServices.filter(s => s !== service));
                          }}
                        />
                        <Label htmlFor={`edit-svc-${service}`} className="text-sm font-normal cursor-pointer">
                          {service === 'RIDE' ? 'Chở khách (Taxi)' : service === 'CARPOOL' ? 'Đi chung' : 'Giao hàng'}
                        </Label>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Tỉnh hoạt động (34 tỉnh sau sáp nhập) trong hộp thoại chi tiết */}
          {viewDriver && (
            <div className="space-y-2 border-t pt-4">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="font-semibold">Khu vực hoạt động (Tỉnh)</h4>
                  <p className="text-xs text-muted-foreground">Tài xế nhận các chuyến đón hoặc trả tại các tỉnh này</p>
                </div>
                {editingProvinces === null ? (
                  <Button variant="ghost" size="sm" disabled={loadingProvinces} onClick={startEditProvinces}>
                    {loadingProvinces && <Loader2 className="mr-2 h-3 w-3 animate-spin" />}
                    Sửa
                  </Button>
                ) : (
                  <div className="flex items-center gap-2">
                    <Button variant="ghost" size="sm" disabled={savingProvinces} onClick={() => setEditingProvinces(null)}>Hủy</Button>
                    <Button size="sm" disabled={savingProvinces} onClick={handleSaveProvinces}>
                      {savingProvinces && <Loader2 className="mr-2 h-3 w-3 animate-spin" />}
                      Lưu
                    </Button>
                  </div>
                )}
              </div>
              {editingProvinces === null ? (
                <div className="space-y-2">
                  {viewDriver.provinces && viewDriver.provinces.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {viewDriver.provinces.map((p) => (
                        <Badge key={p.id} variant="secondary" className="bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800">
                          {p.name}
                        </Badge>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground italic">Chưa chọn tỉnh nào.</p>
                  )}
                  {driverLacksProvince(viewDriver) && <NoProvinceWarning variant="alert" />}
                </div>
              ) : (
                <div className="space-y-2 pt-1">
                  <MultiSelectComboBox
                    options={allProvinces.map((p) => ({ value: p.gisCode as string, label: provinceOptionLabel(p) }))}
                    selectedValues={editingProvinces}
                    onSelectedValuesChange={setEditingProvinces}
                    placeholder="Chọn tỉnh hoạt động…"
                    searchPlaceholder="Tìm tỉnh…"
                    noResultsText="Không tìm thấy tỉnh phù hợp"
                  />
                  {editingProvinces.length === 0 && (
                    <p className="text-sm text-destructive flex items-center gap-1">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Gỡ hết tỉnh: tài xế sẽ KHÔNG bật được Sẵn sàng và không nhận được chuyến mới cho tới khi chọn lại.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Transport company info in detail dialog */}
          {viewDriver && (
            <div className="space-y-2 border-t pt-4">
              <h4 className="font-semibold">Đơn vị vận tải</h4>
              {viewDriver.transportCompany ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Tên đơn vị</Label>
                    <p className="font-medium text-sm">{viewDriver.transportCompany.name}</p>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Chủ đơn vị</Label>
                    <p className="font-medium text-sm">{viewDriver.transportCompany.ownerName || 'N/A'}</p>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">SĐT chủ</Label>
                    <p className="font-medium text-sm">{viewDriver.transportCompany.ownerPhone || 'N/A'}</p>
                  </div>
                </div>
              ) : viewDriver.customTransportCompanyName ? (
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <p className="text-sm">{viewDriver.customTransportCompanyName}</p>
                    {!viewDriver.linkedTransportCompany && !viewDriver.linkedTransportCompanyId && (
                      <Badge variant="outline" className="text-amber-600 border-amber-300">Chưa xác nhận</Badge>
                    )}
                  </div>
                  {viewDriver.customTransportCompanyPhone && (
                    <div className="flex items-center gap-1.5">
                      <Label className="text-xs text-muted-foreground">SĐT liên hệ:</Label>
                      <p className="text-sm">{viewDriver.customTransportCompanyPhone}</p>
                    </div>
                  )}
                </div>
              ) : viewDriver.isIndependentDriver ? (
                <Badge variant="secondary">Tài xế độc lập</Badge>
              ) : (
                <p className="text-sm text-muted-foreground">Chưa cung cấp</p>
              )}
              {viewDriver.linkedTransportCompany ? (
                <div className="rounded-md border border-indigo-200 bg-indigo-50/70 dark:border-indigo-900/60 dark:bg-indigo-950/30 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                      <Handshake className="h-3.5 w-3.5" />
                      HTX liên kết (đang tiếp nhận hồ sơ & quản lý)
                    </div>
                    {(viewDriver.linkedContractFiles?.length ?? 0) > 0 ? (
                      <Badge className="bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-400 text-[11px]">
                        Đã nộp HĐ ({viewDriver.linkedContractFiles!.length} tệp)
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="border-amber-400 text-amber-700 text-[11px]">
                        Chưa nộp HĐ
                      </Badge>
                    )}
                  </div>
                  <p className="text-sm font-medium">{viewDriver.linkedTransportCompany.name}</p>
                  {(viewDriver.linkedTransportCompany.ownerName || viewDriver.linkedTransportCompany.ownerPhone) && (
                    <p className="text-xs text-muted-foreground">
                      Chủ HTX: {viewDriver.linkedTransportCompany.ownerName || 'N/A'}
                      {viewDriver.linkedTransportCompany.ownerPhone ? ` · ${viewDriver.linkedTransportCompany.ownerPhone}` : ''}
                    </p>
                  )}

                  {/* Hợp đồng liên kết đã ký (Admin xem & upload hộ) */}
                  <div className="pt-2 border-t border-indigo-200/70 dark:border-indigo-900/60 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium">Hợp đồng liên kết đã ký</span>
                      <input
                        ref={adminLinkedContractInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp,application/pdf,.pdf,.jpg,.jpeg,.png,.webp"
                        multiple
                        className="hidden"
                        onChange={async (e) => {
                          const files = Array.from(e.target.files ?? []);
                          e.target.value = '';
                          if (files.length === 0 || !viewDriver) return;
                          setUploadingLinkedContract(true);
                          try {
                            const updated = await adminUploadDriverLinkedContract(viewDriver.id, files, 'append');
                            patchDriverRow(viewDriver.id, {
                              linkedContractFiles: updated.linkedContractFiles,
                              linkedContractUploadedAt: updated.linkedContractUploadedAt,
                              linkedContractUploadedBy: updated.linkedContractUploadedBy,
                            });
                            setViewDriver((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    linkedContractFiles: updated.linkedContractFiles,
                                    linkedContractUploadedAt: updated.linkedContractUploadedAt,
                                    linkedContractUploadedBy: updated.linkedContractUploadedBy,
                                  }
                                : prev,
                            );
                            toast({ title: 'Đã tải lên hợp đồng liên kết' });
                          } catch (err: any) {
                            toast({ variant: 'destructive', title: 'Lỗi tải hợp đồng', description: err.message });
                          } finally {
                            setUploadingLinkedContract(false);
                          }
                        }}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs gap-1"
                        disabled={uploadingLinkedContract}
                        onClick={() => adminLinkedContractInputRef.current?.click()}
                      >
                        {uploadingLinkedContract ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                        Tải HĐ lên
                      </Button>
                    </div>
                    {(() => {
                      const files = Array.isArray(viewDriver.linkedContractFiles) ? viewDriver.linkedContractFiles : [];
                      const imgs = files.filter((k) => !/\.pdf(\?|$)/i.test(k));
                      const pdfs = files.filter((k) => /\.pdf(\?|$)/i.test(k));
                      if (files.length === 0) {
                        return <p className="text-xs text-muted-foreground">Chưa có tệp hợp đồng nào được tải lên.</p>;
                      }
                      return (
                        <div className="space-y-2">
                          {imgs.length > 0 && (
                            <ImageThumbList urls={imgs.map((k) => getImageUrl(k))} altPrefix="Hợp đồng liên kết" />
                          )}
                          {pdfs.map((key, idx) => (
                            <div key={key} className="flex items-center justify-between gap-2 rounded border bg-background px-2.5 py-1.5 text-xs">
                              <span className="flex items-center gap-1.5 truncate">
                                <FileText className="h-3.5 w-3.5 text-primary shrink-0" />
                                Hợp đồng PDF #{idx + 1}
                              </span>
                              <div className="flex items-center gap-1 shrink-0">
                                <Button type="button" variant="outline" size="sm" className="h-6 px-2 text-xs gap-1" onClick={() => window.open(getImageUrl(key), '_blank')}>
                                  <ExternalLink className="h-3 w-3" /> Xem
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="h-6 w-6 text-destructive hover:text-destructive"
                                  onClick={async () => {
                                    try {
                                      const updated = await adminDeleteDriverLinkedContract(viewDriver.id, key);
                                      patchDriverRow(viewDriver.id, {
                                        linkedContractFiles: updated.linkedContractFiles,
                                        linkedContractUploadedAt: updated.linkedContractUploadedAt,
                                        linkedContractUploadedBy: updated.linkedContractUploadedBy,
                                      });
                                      setViewDriver((prev) =>
                                        prev
                                          ? {
                                              ...prev,
                                              linkedContractFiles: updated.linkedContractFiles,
                                              linkedContractUploadedAt: updated.linkedContractUploadedAt,
                                              linkedContractUploadedBy: updated.linkedContractUploadedBy,
                                            }
                                          : prev,
                                      );
                                      toast({ title: 'Đã xoá tệp hợp đồng' });
                                    } catch (err: any) {
                                      toast({ variant: 'destructive', title: 'Lỗi', description: err.message });
                                    }
                                  }}
                                >
                                  <Trash2 className="h-3 w-3" />
                                </Button>
                              </div>
                            </div>
                          ))}
                        </div>
                      );
                    })()}
                  </div>
                </div>
              ) : viewDriver.linkedTransportCompanyId ? (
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
              <div className="flex flex-wrap gap-2 mt-1">
                {/* Đổi/gán đơn vị vận tải ngay trong dialog chi tiết — mở lại đúng dialog picker
                    "Gán đơn vị vận tải" sẵn có (đóng dialog chi tiết trước để tránh 2 dialog chồng). */}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => { const d = viewDriver; setViewDriver(null); openAssignDialog(d); }}
                >
                  <Building2 className="mr-1.5 h-3.5 w-3.5" />
                  {viewDriver.transportCompany ? 'Đổi đơn vị vận tải' : 'Gán đơn vị vận tải'}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => { const d = viewDriver; setViewDriver(null); openAssignLinkedDialog(d); }}
                >
                  <Handshake className="mr-1.5 h-3.5 w-3.5" />
                  {viewDriver.linkedTransportCompany || viewDriver.linkedTransportCompanyId ? 'Đổi / Gỡ HTX liên kết' : 'Gán HTX liên kết'}
                </Button>
              </div>
            </div>
          )}

          {/* HTX Contract & ICA Signature Info */}
          {viewDriver && (
            <div className="space-y-2 border-t pt-4">
              <div className="flex items-center justify-between">
                <h4 className="font-semibold">Hợp đồng HTX & Ký điện tử ICA</h4>
                {viewDriver.htxApprovalStatus === 'HTX_APPROVED' ? (
                  <Badge className="bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-400 flex items-center gap-1">
                    <CheckCircle2 className="h-3.5 w-3.5" />{' '}
                    {viewDriver.htxSignatureInfo?.method === 'USB_TOKEN_PADES'
                      ? 'HTX đã ký số USB Token'
                      : 'HTX đã ký ĐT'}
                  </Badge>
                ) : viewDriver.htxApprovalStatus === 'PENDING_HTX' ? (
                  <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-400">
                    Chờ HTX ký số USB
                  </Badge>
                ) : viewDriver.htxApprovalStatus === 'HTX_REJECTED' ? (
                  <Badge variant="destructive">HTX từ chối</Badge>
                ) : (
                  <Badge variant="secondary">Chưa nộp hợp đồng</Badge>
                )}
              </div>

              {viewDriver.htxSignatureInfo?.contractNumber && (
                <p className="text-xs text-muted-foreground">
                  Số hợp đồng:{' '}
                  <span className="font-medium text-foreground font-mono">
                    {viewDriver.htxSignatureInfo.contractNumber}
                  </span>
                </p>
              )}

              {viewDriver.htxApprovedAt && (
                <p className="text-xs text-muted-foreground">
                  HTX đã ký duyệt: {formatVnDateTime(viewDriver.htxApprovedAt)}
                  {viewDriver.htxSignatureInfo?.signerName && ` · Người ký: ${viewDriver.htxSignatureInfo.signerName}`}
                  {viewDriver.htxSignatureInfo?.usbToken?.taxCode &&
                    ` · MST: ${viewDriver.htxSignatureInfo.usbToken.taxCode}`}
                  {viewDriver.htxSignatureInfo?.usbToken?.issuerCn &&
                    ` · CA: ${viewDriver.htxSignatureInfo.usbToken.issuerCn}`}
                </p>
              )}

              {viewDriver.contractPdfUrl && (
                <div className="flex items-center justify-between rounded-lg border p-3 bg-muted/30">
                  <div className="text-xs text-muted-foreground">
                    File Hợp đồng PDF (kèm chữ ký Lái xe & HTX):
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs gap-1"
                    disabled={openingContractPdf}
                    onClick={() => void handleOpenDriverContractPdf(viewDriver)}
                  >
                    {openingContractPdf && <Loader2 className="h-3 w-3 animate-spin" />}
                    Xem PDF
                  </Button>
                </div>
              )}
            </div>
          )}

          {/* Tự bọc tiêu đề + đường kẻ, tự ẩn khi tài khoản không có function
              'driver-reputation' (khác function 'drivers' gác trang này). */}
          {viewDriver && <DriverReputationSection driverId={viewDriver.id} />}

          {viewDriver && (
            <div className="border-t pt-4 space-y-2">
              <h4 className="font-semibold">Lịch sử duyệt</h4>
              <ApprovalTimeline driverId={viewDriver.id} showAdminNote />
            </div>
          )}

          {viewDriver && (
            <div className="border-t pt-4 space-y-2">
              <h4 className="font-semibold">Ghi chú tài xế (hiện ở danh sách chuyến đi)</h4>
              <p className="text-xs text-muted-foreground">
                Chọn một ghi chú có sẵn. Không phải nhật ký "Ghi nhận" bên dưới. Chỉ admin thấy.
              </p>
              <DriverNoteSelect
                key={viewDriver.id}
                value={viewDriver.csNote ?? null}
                onChange={async (note) => {
                  const csNote = await saveCsNote(viewDriver, note);
                  if (csNote === undefined) return;
                  setViewDriver((v) => (v && v.id === viewDriver.id ? { ...v, csNote } : v));
                }}
              />
            </div>
          )}

          {viewDriver && (
            <div className="border-t pt-4 space-y-3">
              <div>
                <h4 className="font-semibold">CSKH — Lịch sử làm việc</h4>
                <p className="text-xs text-muted-foreground">
                  Ghi lại việc đã làm với tài xế (gọi điện, nhắc nhở, xử lý…). Chỉ admin thấy.
                </p>
              </div>
              <DriverCallTimeline driverId={viewDriver.id} />
            </div>
          )}

          {(() => {
            const status = getDriverApprovalStatus(viewDriver);
            // Always render the action footer so an approved driver can be
            // sent back to "rejected" (compliance / re-review). The buttons
            // inside reshape by status — see comments below.
            return (
            <div className="border-t pt-4">
              {detailAction === null && (
                <div className="flex flex-wrap justify-end gap-2">
                  {!viewDriver?.isBanned && (
                    <div className="flex flex-wrap gap-2 mr-auto">
                      <Button
                        variant="outline"
                        className="text-destructive hover:text-destructive border-red-300 dark:border-red-800"
                        onClick={() => {
                          if (!viewDriver) return;
                          const d = viewDriver;
                          setViewDriver(null);
                          setBanReason('');
                          setBanNote('');
                          setBanTarget(d);
                        }}
                      >
                        <Ban className="mr-2 h-4 w-4" /> Khoá tài khoản (vĩnh viễn)
                      </Button>
                      {!isSuspendedNow(viewDriver) && (
                        <Button
                          variant="outline"
                          className="text-amber-700 hover:text-amber-800 border-amber-300 dark:border-amber-800 dark:text-amber-300"
                          onClick={() => {
                            if (!viewDriver) return;
                            const d = viewDriver;
                            setViewDriver(null);
                            openSuspendDialog(d);
                          }}
                        >
                          <Clock className="mr-2 h-4 w-4" /> Tạm khoá nhận chuyến
                        </Button>
                      )}
                    </div>
                  )}
                  {viewDriver && (
                    <Button
                      variant="outline"
                      className={
                        viewDriver.tripReceiveHidden
                          ? 'text-emerald-700 hover:text-emerald-800 border-emerald-300 dark:border-emerald-800 dark:text-emerald-300'
                          : 'text-rose-700 hover:text-rose-800 border-rose-300 dark:border-rose-800 dark:text-rose-300'
                      }
                      onClick={() => {
                        const d = viewDriver;
                        setViewDriver(null);
                        openHiddenTripLockDialog(d);
                      }}
                    >
                      {viewDriver.tripReceiveHidden ? (
                        <><Eye className="mr-2 h-4 w-4" /> Mở khoá ẩn chuyến</>
                      ) : (
                        <><EyeOff className="mr-2 h-4 w-4" /> Khoá ẩn nhận chuyến</>
                      )}
                    </Button>
                  )}
                  {status !== 'pending' && (
                    <Button
                      onClick={() => {
                        if (!viewDriver) return;
                        // Close the detail Dialog before opening the confirm
                        // AlertDialog — Radix leaves body.pointer-events=none
                        // when two modals close in rapid succession.
                        const d = viewDriver;
                        setViewDriver(null);
                        setMoveBackTarget(d);
                      }}
                      className="bg-blue-600 hover:bg-blue-700 text-white"
                    >
                      <RotateCcw className="mr-2 h-4 w-4" /> Đưa lại Chờ duyệt
                    </Button>
                  )}
                  {status !== 'rejected' && (
                    <Button variant="outline" className="text-destructive hover:text-destructive" onClick={() => setDetailAction('reject')}>
                      <XCircle className="mr-2 h-4 w-4" /> Từ chối
                    </Button>
                  )}
                  {status !== 'approved' && (
                    <Button className="bg-green-600 hover:bg-green-700" onClick={() => setDetailAction('approve')}>
                      <CheckCircle className="mr-2 h-4 w-4" /> Duyệt
                    </Button>
                  )}
                </div>
              )}

              {detailAction === 'approve' && (
                <div className="space-y-3">
                  <Label>Loại dịch vụ được phép</Label>
                  <div className="flex flex-col gap-2">
                    {['RIDE', 'CARPOOL', 'DELIVERY'].map((service) => (
                      <div key={service} className="flex items-center space-x-2">
                        <Checkbox
                          id={`detail-approve-${service}`}
                          checked={detailServices.includes(service)}
                          onCheckedChange={(checked) => {
                            if (checked) setDetailServices([...detailServices, service]);
                            else setDetailServices(detailServices.filter(s => s !== service));
                          }}
                        />
                        <Label htmlFor={`detail-approve-${service}`} className="text-sm font-normal cursor-pointer">
                          {service === 'RIDE' ? 'Chở khách (Taxi)' : service === 'CARPOOL' ? 'Đi chung' : 'Giao hàng'}
                        </Label>
                      </div>
                    ))}
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">Ghi chú nội bộ (tuỳ chọn — không hiện cho tài xế)</label>
                    <Textarea value={detailAdminNote} onChange={(e) => setDetailAdminNote(e.target.value)} placeholder="Ghi chú cho admin…" rows={2} disabled={isSubmittingDetail} />
                  </div>
                  <div className="flex justify-end gap-2 pt-1">
                    <Button variant="ghost" disabled={isSubmittingDetail} onClick={resetDetailAction}>Huỷ</Button>
                    <Button className="bg-green-600 hover:bg-green-700" disabled={isSubmittingDetail || detailServices.length === 0} onClick={handleDetailAction}>
                      {isSubmittingDetail && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                      Xác nhận duyệt
                    </Button>
                  </div>
                </div>
              )}

              {detailAction === 'reject' && status !== 'rejected' && (
                <div className="space-y-3">
                  <RejectReasonPicker
                    selectedValues={detailReasonValues}
                    onSelectedValuesChange={setDetailReasonValues}
                    note={detailReasonNote}
                    onNoteChange={setDetailReasonNote}
                    disabled={isSubmittingDetail}
                  />
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">Ghi chú nội bộ (tuỳ chọn — không hiện cho tài xế)</label>
                    <Textarea value={detailAdminNote} onChange={(e) => setDetailAdminNote(e.target.value)} placeholder="Ghi chú cho admin…" rows={2} disabled={isSubmittingDetail} />
                  </div>
                  <div className="flex justify-end gap-2 pt-1">
                    <Button variant="ghost" disabled={isSubmittingDetail} onClick={resetDetailAction}>Huỷ</Button>
                    <Button variant="destructive" disabled={isSubmittingDetail || detailReasonValues.length === 0} onClick={handleDetailAction}>
                      {isSubmittingDetail && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                      Xác nhận từ chối
                    </Button>
                  </div>
                </div>
              )}
            </div>
            );
          })()}
        </DialogContent>
      </Dialog>

      <WalletAdjustDialog
        driver={walletDriver}
        onClose={() => setWalletDriver(null)}
        onAdjusted={() => fetchDrivers(activeTab, filters, currentPage, pageSize, sortConfig)}
      />

      {/* Move-back-to-pending confirm */}
      <AlertDialog open={!!moveBackTarget} onOpenChange={(open) => { if (!open && !isMovingBack) { setMoveBackTarget(null); setMoveBackNote(''); } }}>
        <AlertDialogContent onCloseAutoFocus={(e) => { e.preventDefault(); document.body.style.pointerEvents = ''; }}>
          <AlertDialogHeader>
            <AlertDialogTitle>Đưa lại Chờ duyệt</AlertDialogTitle>
            <AlertDialogDescription>
              {getDriverApprovalStatus(moveBackTarget) === 'approved' ? (
                <>
                  Tài xế <span className="font-semibold text-foreground">{moveBackTarget?.name || moveBackTarget?.user?.fullName || 'N/A'}</span> sẽ chuyển từ "Đã duyệt" về "Chờ duyệt".
                </>
              ) : (
                <>
                  Tài xế <span className="font-semibold text-foreground">{moveBackTarget?.name || moveBackTarget?.user?.fullName || 'N/A'}</span> sẽ chuyển từ "Từ chối" về "Chờ duyệt". Lý do từ chối cũ sẽ bị xoá.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground">Ghi chú nội bộ (tuỳ chọn — không hiện cho tài xế)</label>
            <Textarea value={moveBackNote} onChange={(e) => setMoveBackNote(e.target.value)} placeholder="Ghi chú cho admin…" rows={2} disabled={isMovingBack} />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isMovingBack}>Hủy</AlertDialogCancel>
            <AlertDialogAction
              disabled={isMovingBack}
              onClick={async (e) => {
                e.preventDefault();
                if (!moveBackTarget) return;
                setIsMovingBack(true);
                try {
                  await moveDriverBackToPending(moveBackTarget.id, moveBackNote);
                  toast({ title: 'Đã đưa về Chờ duyệt', description: moveBackTarget.name || moveBackTarget.user?.fullName || '' });
                  setMoveBackTarget(null);
                  setMoveBackNote('');
                  if (viewDriver?.id === moveBackTarget.id) setViewDriver(null);
                  fetchDrivers(activeTab, filters, currentPage, pageSize, sortConfig);
                  refreshNeedsReviewCount();
                } catch (err: any) {
                  toast({ variant: 'destructive', title: 'Không thể thực hiện', description: err.message });
                } finally {
                  setIsMovingBack(false);
                }
              }}
            >
              {isMovingBack && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Xác nhận
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Ban account confirm — reason required */}
      <AlertDialog open={!!banTarget} onOpenChange={(open) => { if (!open && !isBanning) { setBanTarget(null); setBanReason(''); setBanNote(''); } }}>
        <AlertDialogContent onCloseAutoFocus={(e) => { e.preventDefault(); document.body.style.pointerEvents = ''; }}>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-destructive">
              <Ban className="h-5 w-5" /> Khoá tài khoản tài xế (vĩnh viễn)
            </AlertDialogTitle>
            <AlertDialogDescription>
              Tài xế <span className="font-semibold text-foreground">{banTarget?.name || banTarget?.user?.fullName || 'N/A'}</span> sẽ bị <span className="font-semibold">đăng xuất ngay</span> và <span className="font-semibold">không thể đăng nhập</span>, không nhận chuyến cho tới khi được mở khoá.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium">Lý do khoá <span className="text-destructive">*</span> (tài xế sẽ thấy lý do này)</label>
              <Textarea value={banReason} onChange={(e) => setBanReason(e.target.value)} placeholder="Ví dụ: gian lận cước, giả mạo hồ sơ…" rows={2} disabled={isBanning} autoFocus />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">Ghi chú nội bộ (tuỳ chọn — không hiện cho tài xế)</label>
              <Textarea value={banNote} onChange={(e) => setBanNote(e.target.value)} placeholder="Ghi chú cho admin…" rows={2} disabled={isBanning} />
            </div>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isBanning}>Huỷ</AlertDialogCancel>
            <AlertDialogAction
              disabled={isBanning || !banReason.trim()}
              onClick={(e) => { e.preventDefault(); handleConfirmBan(); }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isBanning && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Xác nhận khoá
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Unban account confirm */}
      <AlertDialog open={!!unbanTarget} onOpenChange={(open) => { if (!open && !isUnbanning) { setUnbanTarget(null); setUnbanNote(''); } }}>
        <AlertDialogContent onCloseAutoFocus={(e) => { e.preventDefault(); document.body.style.pointerEvents = ''; }}>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <LockOpen className="h-5 w-5" /> Mở khoá tài khoản
            </AlertDialogTitle>
            <AlertDialogDescription>
              Tài xế <span className="font-semibold text-foreground">{unbanTarget?.name || unbanTarget?.user?.fullName || 'N/A'}</span> sẽ đăng nhập lại được và trở lại trạng thái trước khi bị khoá.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground">Ghi chú nội bộ (tuỳ chọn)</label>
            <Textarea value={unbanNote} onChange={(e) => setUnbanNote(e.target.value)} placeholder="Ghi chú cho admin…" rows={2} disabled={isUnbanning} />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isUnbanning}>Huỷ</AlertDialogCancel>
            <AlertDialogAction disabled={isUnbanning} onClick={(e) => { e.preventDefault(); handleConfirmUnban(); }}>
              {isUnbanning && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Xác nhận mở khoá
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Suspend (temp trip-lock) confirm — presets or specific VN datetime */}
      <AlertDialog open={!!suspendTarget} onOpenChange={(open) => { if (!open && !isSuspending) { setSuspendTarget(null); } }}>
        <AlertDialogContent onCloseAutoFocus={(e) => { e.preventDefault(); document.body.style.pointerEvents = ''; }}>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-amber-700 dark:text-amber-400">
              <Clock className="h-5 w-5" /> Tạm khoá nhận chuyến
            </AlertDialogTitle>
            <AlertDialogDescription>
              Tài xế <span className="font-semibold text-foreground">{suspendTarget?.name || suspendTarget?.user?.fullName || 'N/A'}</span> sẽ <span className="font-semibold">không nhận chuyến mới</span> trong thời hạn (vẫn đăng nhập/dùng app được). Tự mở lại khi hết hạn.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-3">
            <div className="flex gap-2">
              <Button type="button" size="sm" variant={suspendMode === 'duration' ? 'default' : 'outline'} onClick={() => setSuspendMode('duration')} disabled={isSuspending}>Theo thời lượng</Button>
              <Button type="button" size="sm" variant={suspendMode === 'until' ? 'default' : 'outline'} onClick={() => setSuspendMode('until')} disabled={isSuspending}>Đến mốc cụ thể</Button>
            </div>

            {suspendMode === 'duration' ? (
              <div className="space-y-2">
                <div className="flex flex-wrap gap-1.5">
                  {SUSPEND_PRESETS.map((p) => (
                    <Button key={p.minutes} type="button" size="sm" variant={suspendMinutes === p.minutes ? 'default' : 'outline'} onClick={() => setSuspendMinutes(p.minutes)} disabled={isSuspending}>
                      {p.label}
                    </Button>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <Label className="text-xs text-muted-foreground whitespace-nowrap">Hoặc tự nhập số giờ:</Label>
                  <Input
                    type="number"
                    min={1}
                    className="h-8 w-24"
                    placeholder="giờ"
                    value={suspendMinutes && !SUSPEND_PRESETS.some((p) => p.minutes === suspendMinutes) ? String(suspendMinutes / 60) : ''}
                    onChange={(e) => { const h = Number(e.target.value); setSuspendMinutes(Number.isFinite(h) && h > 0 ? Math.round(h * 60) : null); }}
                    disabled={isSuspending}
                  />
                </div>
                {suspendMinutes ? (
                  <p className="text-xs text-muted-foreground">Kết thúc khoảng: {formatVnDateTime(new Date(Date.now() + suspendMinutes * 60000).toISOString())} (giờ VN)</p>
                ) : null}
              </div>
            ) : (
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">Thời điểm kết thúc (giờ VN)</Label>
                <Input type="datetime-local" className="h-9" value={suspendUntilLocal} onChange={(e) => setSuspendUntilLocal(e.target.value)} disabled={isSuspending} />
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-xs font-medium">Lý do <span className="text-destructive">*</span> (tài xế sẽ thấy)</label>
              <Textarea value={suspendReason} onChange={(e) => setSuspendReason(e.target.value)} placeholder="Ví dụ: vi phạm giờ giấc, cần xác minh lại…" rows={2} disabled={isSuspending} />
            </div>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isSuspending}>Huỷ</AlertDialogCancel>
            <AlertDialogAction
              disabled={isSuspending || !suspendReason.trim() || (suspendMode === 'duration' ? !suspendMinutes : !suspendUntilLocal)}
              onClick={(e) => { e.preventDefault(); handleConfirmSuspend(); }}
              className="bg-amber-600 text-white hover:bg-amber-700"
            >
              {isSuspending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Xác nhận khoá
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Unsuspend confirm */}
      <AlertDialog open={!!unsuspendTarget} onOpenChange={(open) => { if (!open && !isUnsuspending) { setUnsuspendTarget(null); setUnsuspendNote(''); } }}>
        <AlertDialogContent onCloseAutoFocus={(e) => { e.preventDefault(); document.body.style.pointerEvents = ''; }}>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <PlayCircle className="h-5 w-5" /> Gỡ khoá nhận chuyến
            </AlertDialogTitle>
            <AlertDialogDescription>
              Tài xế <span className="font-semibold text-foreground">{unsuspendTarget?.name || unsuspendTarget?.user?.fullName || 'N/A'}</span> sẽ nhận chuyến trở lại ngay.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground">Ghi chú nội bộ (tuỳ chọn)</label>
            <Textarea value={unsuspendNote} onChange={(e) => setUnsuspendNote(e.target.value)} placeholder="Ghi chú cho admin…" rows={2} disabled={isUnsuspending} />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isUnsuspending}>Huỷ</AlertDialogCancel>
            <AlertDialogAction disabled={isUnsuspending} onClick={(e) => { e.preventDefault(); handleConfirmUnsuspend(); }}>
              {isUnsuspending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Xác nhận gỡ khoá
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Hidden trip lock confirm */}
      <AlertDialog
        open={!!hiddenLockTarget}
        onOpenChange={(open) => {
          if (!open && !isUpdatingHiddenLock) {
            setHiddenLockTarget(null);
            setHiddenLockNote('');
          }
        }}
      >
        <AlertDialogContent onCloseAutoFocus={(e) => { e.preventDefault(); document.body.style.pointerEvents = ''; }}>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              {hiddenLockTarget?.nextHidden ? (
                <><EyeOff className="h-5 w-5 text-rose-600" /> Khoá ẩn nhận chuyến</>
              ) : (
                <><Eye className="h-5 w-5 text-emerald-600" /> Mở khoá ẩn nhận chuyến</>
              )}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {hiddenLockTarget?.nextHidden ? (
                <>
                  Bạn có chắc muốn <span className="font-semibold text-foreground">khoá ẩn nhận chuyến</span> của tài xế{' '}
                  <span className="font-semibold text-foreground">
                    {hiddenLockTarget?.driver.name || hiddenLockTarget?.driver.user?.fullName || 'N/A'}
                  </span>
                  ? Tài xế vẫn dùng app bình thường (không có thông báo khoá), nhưng toàn bộ chuyến sẽ bị ẩn và không thể nhận hay gán tay.
                </>
              ) : (
                <>
                  Bạn có chắc muốn <span className="font-semibold text-foreground">mở khoá ẩn nhận chuyến</span> cho tài xế{' '}
                  <span className="font-semibold text-foreground">
                    {hiddenLockTarget?.driver.name || hiddenLockTarget?.driver.user?.fullName || 'N/A'}
                  </span>
                  ? Tài xế sẽ thấy/nhận chuyến và xuất hiện lại trong danh sách gán tay.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground">
              Ghi chú nội bộ (tuỳ chọn — không hiện cho tài xế)
            </label>
            <Textarea
              value={hiddenLockNote}
              onChange={(e) => setHiddenLockNote(e.target.value)}
              placeholder="Ghi chú nội bộ cho admin…"
              rows={2}
              disabled={isUpdatingHiddenLock}
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isUpdatingHiddenLock}>Huỷ</AlertDialogCancel>
            <AlertDialogAction
              disabled={isUpdatingHiddenLock}
              onClick={(e) => {
                e.preventDefault();
                handleConfirmHiddenTripLock();
              }}
              className={
                hiddenLockTarget?.nextHidden
                  ? 'bg-rose-600 text-white hover:bg-rose-700'
                  : 'bg-emerald-600 text-white hover:bg-emerald-700'
              }
            >
              {isUpdatingHiddenLock && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {hiddenLockTarget?.nextHidden ? 'Xác nhận khoá ẩn' : 'Xác nhận mở khoá ẩn'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Assign Transport Company Dialog */}
      <Dialog open={!!assignDriver} onOpenChange={(open) => { if (!open) { setAssignDriver(null); setSelectedCompanyId(''); } }}>
        <DialogContent className="w-[95vw] sm:max-w-md p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle>Gán đơn vị vận tải</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <p className="text-sm text-muted-foreground">
              Gán đơn vị vận tải chính thức cho tài xế <span className="font-semibold text-foreground">{assignDriver?.name || assignDriver?.user?.fullName || 'N/A'}</span>.
            </p>
            {assignDriver?.customTransportCompanyName && (
              <div className="flex items-center gap-2 p-3 bg-amber-50 dark:bg-amber-950/30 rounded-md border border-amber-200 dark:border-amber-800">
                <span className="text-sm">Tài xế đã nhập: <span className="font-medium">{assignDriver.customTransportCompanyName}</span></span>
              </div>
            )}
            <div className="grid gap-2">
              <Label>Chọn đơn vị vận tải</Label>
              {/* Inline Command instead of Combobox/Popover — Radix Popover inside
                  Radix Dialog has focus/click conflicts because PopoverContent
                  is portaled outside the Dialog. A flat search + list has no
                  portal and no nested modal, so typing and clicking just work. */}
              <Command className="border rounded-md">
                <CommandInput placeholder="Tìm đơn vị..." />
                <CommandList className="max-h-64">
                  <CommandEmpty>Không tìm thấy đơn vị nào.</CommandEmpty>
                  <CommandGroup>
                    {transportCompanies.map((c) => (
                      <CommandItem
                        key={c.id}
                        value={`${c.name}__${c.id}`}
                        onSelect={() => setSelectedCompanyId(c.id)}
                      >
                        <CheckIcon className={cn('mr-2 h-4 w-4', selectedCompanyId === c.id ? 'opacity-100' : 'opacity-0')} />
                        {c.name}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                </CommandList>
              </Command>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setAssignDriver(null); setSelectedCompanyId(''); }}>Huỷ</Button>
            <Button onClick={handleAssign} disabled={!selectedCompanyId || isAssigning}>
              {isAssigning && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Gán đơn vị
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Assign Linked Transport Company (HTX liên kết) Dialog */}
      <Dialog
        open={!!assignLinkedDriver}
        onOpenChange={(open) => {
          if (!open) {
            setAssignLinkedDriver(null);
            setSelectedLinkedCompanyId('');
          }
        }}
      >
        <DialogContent className="w-[95vw] sm:max-w-md p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle>Gán HTX liên kết</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <p className="text-sm text-muted-foreground">
              Chuyển hồ sơ tài xế{' '}
              <span className="font-semibold text-foreground">
                {assignLinkedDriver?.name || assignLinkedDriver?.user?.fullName || 'N/A'}
              </span>{' '}
              về HTX liên kết để duyệt và quản lý (giữ nguyên HTX gốc trên phù hiệu).
            </p>
            {(assignLinkedDriver?.transportCompany?.name || assignLinkedDriver?.customTransportCompanyName) && (
              <div className="flex items-center gap-2 p-3 bg-muted/50 rounded-md border text-sm">
                <Building2 className="h-4 w-4 text-muted-foreground shrink-0" />
                <span>
                  HTX gốc:{' '}
                  <span className="font-medium">
                    {assignLinkedDriver?.transportCompany?.name || assignLinkedDriver?.customTransportCompanyName}
                  </span>
                </span>
              </div>
            )}
            <div className="grid gap-2">
              <Label>Chọn HTX liên kết</Label>
              <Command className="border rounded-md">
                <CommandInput placeholder="Tìm HTX liên kết..." />
                <CommandList className="max-h-64">
                  <CommandEmpty>Không tìm thấy HTX nào.</CommandEmpty>
                  <CommandGroup>
                    {[...transportCompanies]
                      .sort((a, b) => Number(Boolean(b.isLinkedPartner)) - Number(Boolean(a.isLinkedPartner)))
                      .map((c) => (
                        <CommandItem
                          key={c.id}
                          value={`${c.name}__${c.id}`}
                          onSelect={() => setSelectedLinkedCompanyId(c.id)}
                        >
                          <CheckIcon
                            className={cn('mr-2 h-4 w-4', selectedLinkedCompanyId === c.id ? 'opacity-100' : 'opacity-0')}
                          />
                          <span className="flex-1 truncate">{c.name}</span>
                          {c.isLinkedPartner && (
                            <Badge className="ml-2 bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-300 text-[10px]">
                              HTX liên kết
                            </Badge>
                          )}
                        </CommandItem>
                      ))}
                  </CommandGroup>
                </CommandList>
              </Command>
            </div>
          </div>
          <DialogFooter className="flex-wrap gap-2">
            {assignLinkedDriver?.linkedTransportCompanyId && (
              <Button
                variant="outline"
                className="mr-auto text-destructive hover:text-destructive"
                onClick={() => void handleAssignLinked(null)}
                disabled={isAssigningLinked}
              >
                Gỡ liên kết
              </Button>
            )}
            <Button
              variant="outline"
              onClick={() => {
                setAssignLinkedDriver(null);
                setSelectedLinkedCompanyId('');
              }}
              disabled={isAssigningLinked}
            >
              Huỷ
            </Button>
            <Button
              onClick={() => void handleAssignLinked(selectedLinkedCompanyId)}
              disabled={!selectedLinkedCompanyId || isAssigningLinked}
            >
              {isAssigningLinked && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Lưu HTX liên kết
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
