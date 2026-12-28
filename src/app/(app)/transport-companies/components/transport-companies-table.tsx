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
import { Button } from '@/components/ui/button';
import {
  MoreHorizontal,
  ArrowUpDown,
  Loader2,
  Plus,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Pencil,
  Trash2,
  Building2,
  KeyRound,
  CheckCircle2,
  Download,
  UserRound,
  Upload,
  FileText,
  ExternalLink,
  Copy,
  PenLine,
  Stamp,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import {
  getTransportCompanies,
  getTransportCompany,
  createTransportCompany,
  updateTransportCompany,
  deleteTransportCompany,
  assignTransportCompanyOwner,
  adminUploadContractTemplate,
  adminDeleteContractTemplate,
  adminUploadCompanySignatureAsset,
  adminDeleteCompanySignatureAsset,
  getDrivers,
  getTransportCompanyStats,
  type CompanyStats,
  type HtxDashboardRange,
} from '@/lib/api';
import { getImageUrl } from '@/lib/utils';
import Link from 'next/link';
import { useAuth } from '@/lib/auth-context';
import type { TransportCompany, Driver } from '@/lib/types';
import { downloadXlsx } from '@/lib/csv';
import { DRIVER_EXPORT_HEADER, driverExportRows } from './driver-export';
import { getDriverApprovalStatus } from '../../drivers/components/driver-approval';
import { useToast } from '@/hooks/use-toast';
import { DriverDetailDialog } from '../../drivers/components/driver-detail-dialog';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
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
} from '@/components/ui/alert-dialog';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';

type FormData = {
  name: string;
  ownerName: string;
  ownerPhone: string;
  isActive: boolean;
  isLinkedPartner: boolean;
  // Stored as percent in the form (e.g. 5 = 5%); converted to decimal on submit.
  htxCommissionPercent: string;
  taxCode: string;
  address: string;
  htxHotline: string;
  accountingHotline: string;
};

const emptyForm: FormData = {
  name: '',
  ownerName: '',
  ownerPhone: '',
  isActive: true,
  isLinkedPartner: false,
  htxCommissionPercent: '5',
  taxCode: '',
  address: '',
  htxHotline: '',
  accountingHotline: '',
};

function StatCell({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-md bg-muted/50 px-2.5 py-2">
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className="text-sm font-semibold tabular-nums">{value ?? '—'}</div>
    </div>
  );
}

export function TransportCompaniesTable() {
  // /users/detail gate bằng function `users` (isRouteAllowed -> topSegment '/users').
  // Không có quyền mà vẫn hiện link thì bấm vào chỉ bị guard đá về /no-access — ẩn hẳn.
  const { can } = useAuth();
  const [companies, setCompanies] = React.useState<TransportCompany[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const { toast } = useToast();

  const [searchTerm, setSearchTerm] = React.useState('');
  const [sortConfig, setSortConfig] = React.useState<{ key: keyof TransportCompany; direction: 'ascending' | 'descending' } | null>(null);

  // Pagination
  const [currentPage, setCurrentPage] = React.useState(1);
  const [totalPages, setTotalPages] = React.useState(1);
  const [totalItems, setTotalItems] = React.useState(0);
  const [pageSize, setPageSize] = React.useState(20);

  // Form dialog
  const [formOpen, setFormOpen] = React.useState(false);
  const [formData, setFormData] = React.useState<FormData>(emptyForm);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [editingTemplateInfo, setEditingTemplateInfo] = React.useState<{
    url: string | null;
    name: string | null;
    updatedAt: string | null;
  }>({ url: null, name: null, updatedAt: null });
  const [uploadingTemplate, setUploadingTemplate] = React.useState(false);
  const adminTemplateInputRef = React.useRef<HTMLInputElement | null>(null);
  const [editingSignatureInfo, setEditingSignatureInfo] = React.useState<{
    sigUrl: string | null;
    sigSignedUrl: string | null;
    stampUrl: string | null;
    stampSignedUrl: string | null;
  }>({ sigUrl: null, sigSignedUrl: null, stampUrl: null, stampSignedUrl: null });
  const [uploadingAssetKind, setUploadingAssetKind] = React.useState<'signature' | 'stamp' | null>(null);
  const [deletingAssetKind, setDeletingAssetKind] = React.useState<'signature' | 'stamp' | null>(null);
  const adminSigInputRef = React.useRef<HTMLInputElement | null>(null);
  const adminStampInputRef = React.useRef<HTMLInputElement | null>(null);
  const editingIdRef = React.useRef<string | null>(null);
  const assetReqSeqRef = React.useRef(0);
  const [isSaving, setIsSaving] = React.useState(false);

  // Delete dialog
  const [deleteTarget, setDeleteTarget] = React.useState<TransportCompany | null>(null);

  // Assign-owner dialog — admin links a User account to this TC so the owner can sign into
  // htx.vigogroup.vn. Existing phone → upgraded to TRANSPORT_COMPANY_OWNER + password reset.
  const [assignTarget, setAssignTarget] = React.useState<TransportCompany | null>(null);
  const [assignForm, setAssignForm] = React.useState({ phone: '', password: '', fullName: '' });
  const [isAssigning, setIsAssigning] = React.useState(false);

  // Drivers-of-company dialog
  const [viewDriversCompany, setViewDriversCompany] = React.useState<TransportCompany | null>(null);
  const [companyDrivers, setCompanyDrivers] = React.useState<Driver[]>([]);
  const [companyDriversLoading, setCompanyDriversLoading] = React.useState(false);
  const [viewDriver, setViewDriver] = React.useState<Driver | null>(null);
  const [driversPage, setDriversPage] = React.useState(1);
  const [driversTotalPages, setDriversTotalPages] = React.useState(1);
  const [driversTotal, setDriversTotal] = React.useState(0);
  const [exportingDrivers, setExportingDrivers] = React.useState(false);
  const DRIVERS_PAGE_SIZE = 20;

  // Export the FULL driver list of the open HTX to xlsx. The on-screen list is
  // paginated, so we page through all of them. Backend caps limit at 100
  // (pagination.dto @Max(100)), so use 100/page and loop over totalPages —
  // limit>100 → VAL_001 "Limit cannot exceed 100" and the export fails.
  const handleExportDrivers = React.useCallback(async () => {
    const company = viewDriversCompany;
    if (!company || exportingDrivers) return;
    setExportingDrivers(true);
    try {
      const all: Driver[] = [];
      let page = 1;
      let totalPages = 1;
      do {
        const res = await getDrivers({ anyTransportCompanyId: company.id, limit: 100, page });
        all.push(...res.data);
        totalPages = Math.max(1, (res as any).meta?.totalPages ?? 1);
        page += 1;
      } while (page <= totalPages);

      if (all.length === 0) {
        toast({ title: 'Không có tài xế để xuất' });
        return;
      }
      const stamp = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10); // VN date
      const safe = (company.name || 'htx').replace(/[^\p{L}\p{N}]+/gu, '-').toLowerCase();
      await downloadXlsx(`tai-xe_${safe}_${stamp}.xlsx`, DRIVER_EXPORT_HEADER, driverExportRows(all), 'Tài xế');
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Xuất Excel thất bại', description: err.message });
    } finally {
      setExportingDrivers(false);
    }
  }, [viewDriversCompany, exportingDrivers, toast]);

  const fetchCompanyDriversPage = React.useCallback(async (companyId: string, page: number) => {
    setCompanyDriversLoading(true);
    try {
      const response = await getDrivers({ anyTransportCompanyId: companyId, limit: DRIVERS_PAGE_SIZE, page });
      setCompanyDrivers(response.data);
      const meta = (response as any).meta;
      setDriversTotal(meta?.total ?? 0);
      setDriversTotalPages(Math.max(1, meta?.totalPages ?? 1));
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Lỗi', description: err.message });
    } finally {
      setCompanyDriversLoading(false);
    }
  }, [toast]);

  // --- Company stats (detail dialog) ---
  const [companyStats, setCompanyStats] = React.useState<CompanyStats | null>(null);
  const [statsLoading, setStatsLoading] = React.useState(false);
  const [statsPreset, setStatsPreset] = React.useState<'day' | 'month' | 'year' | 'custom'>('month');
  const [statsFrom, setStatsFrom] = React.useState('');
  const [statsTo, setStatsTo] = React.useState('');

  const fetchStats = React.useCallback(async (companyId: string, range: HtxDashboardRange) => {
    setStatsLoading(true);
    try {
      setCompanyStats(await getTransportCompanyStats(companyId, range));
    } catch {
      setCompanyStats(null);
    } finally {
      setStatsLoading(false);
    }
  }, []);

  const todayISO = () => new Date().toISOString().slice(0, 10);

  const openViewDrivers = (company: TransportCompany) => {
    setViewDriversCompany(company);
    setDriversPage(1);
    fetchCompanyDriversPage(company.id, 1);
    // Default stats window: this month.
    setStatsPreset('month');
    setCompanyStats(null);
    fetchStats(company.id, { mode: 'period', period: 'month', dateISO: todayISO() });
  };

  const handleStatsPreset = (value: 'day' | 'month' | 'year' | 'custom') => {
    setStatsPreset(value);
    if (value !== 'custom' && viewDriversCompany) {
      fetchStats(viewDriversCompany.id, { mode: 'period', period: value, dateISO: todayISO() });
    }
  };

  const applyCustomRange = () => {
    if (viewDriversCompany && statsFrom && statsTo) {
      fetchStats(viewDriversCompany.id, { mode: 'range', from: statsFrom, to: statsTo });
    }
  };

  const fmtVnd = (n: number | undefined) => new Intl.NumberFormat('vi-VN').format(n ?? 0);

  React.useEffect(() => {
    if (viewDriversCompany && driversPage > 1) {
      fetchCompanyDriversPage(viewDriversCompany.id, driversPage);
    }
  }, [driversPage, viewDriversCompany, fetchCompanyDriversPage]);

  const fetchCompanies = React.useCallback(async (search: string, page: number, limit: number) => {
    setIsLoading(true);
    setError(null);
    try {
      const response = await getTransportCompanies({ search, page, limit });
      setCompanies(response.data);
      const meta = (response as any).meta;
      const total = meta?.total ?? 0;
      const apiLimit = meta?.limit ?? limit;
      setTotalItems(total);
      setTotalPages(Math.max(1, Math.ceil(total / apiLimit)));
    } catch (err: any) {
      setError(err.message);
      toast({
        variant: 'destructive',
        title: 'Không thể tải danh sách đơn vị vận tải',
        description: err.message,
      });
    } finally {
      setIsLoading(false);
    }
  }, [toast]);

  React.useEffect(() => {
    const timer = setTimeout(() => {
      fetchCompanies(searchTerm, currentPage, pageSize);
    }, 500);
    return () => clearTimeout(timer);
  }, [fetchCompanies, searchTerm, currentPage, pageSize]);

  const sortedCompanies = React.useMemo(() => {
    let sortable = [...companies];
    if (sortConfig !== null) {
      sortable.sort((a, b) => {
        const aVal = a[sortConfig.key] as any;
        const bVal = b[sortConfig.key] as any;
        if (aVal < bVal) return sortConfig.direction === 'ascending' ? -1 : 1;
        if (aVal > bVal) return sortConfig.direction === 'ascending' ? 1 : -1;
        return 0;
      });
    }
    return sortable;
  }, [companies, sortConfig]);

  const requestSort = (key: keyof TransportCompany) => {
    let direction: 'ascending' | 'descending' = 'ascending';
    if (sortConfig && sortConfig.key === key && sortConfig.direction === 'ascending') {
      direction = 'descending';
    }
    setSortConfig({ key, direction });
  };

  const openCreateForm = () => {
    editingIdRef.current = null;
    assetReqSeqRef.current += 1;
    setEditingId(null);
    setEditingTemplateInfo({ url: null, name: null, updatedAt: null });
    setEditingSignatureInfo({ sigUrl: null, sigSignedUrl: null, stampUrl: null, stampSignedUrl: null });
    setFormData(emptyForm);
    setFormOpen(true);
  };

  const openEditForm = (company: TransportCompany) => {
    const targetId = company.id;
    editingIdRef.current = targetId;
    const reqSeq = ++assetReqSeqRef.current;
    setEditingId(targetId);
    setEditingTemplateInfo({
      url: company.contractTemplateUrl ?? null,
      name: company.contractTemplateName ?? null,
      updatedAt: company.contractTemplateUpdatedAt ?? null,
    });
    setEditingSignatureInfo({
      sigUrl: company.htxSignatureUrl ?? null,
      sigSignedUrl: company.htxSignatureSignedUrl ?? null,
      stampUrl: company.htxStampUrl ?? null,
      stampSignedUrl: company.htxStampSignedUrl ?? null,
    });
    setFormData({
      name: company.name,
      ownerName: company.ownerName || '',
      ownerPhone: company.ownerPhone || '',
      isActive: company.isActive,
      isLinkedPartner: Boolean(company.isLinkedPartner),
      htxCommissionPercent: ((company.htxCommissionRate ?? 0.05) * 100).toString(),
      taxCode: company.taxCode ?? '',
      address: company.address ?? '',
      htxHotline: company.htxHotline ?? '',
      accountingHotline: company.accountingHotline ?? '',
    });
    setFormOpen(true);

    if (typeof getTransportCompany === 'function') {
      getTransportCompany(targetId)
        .then((fresh) => {
          if (editingIdRef.current !== targetId || assetReqSeqRef.current !== reqSeq) return;
          setEditingSignatureInfo({
            sigUrl: fresh.htxSignatureUrl ?? null,
            sigSignedUrl: fresh.htxSignatureSignedUrl ?? null,
            stampUrl: fresh.htxStampUrl ?? null,
            stampSignedUrl: fresh.htxStampSignedUrl ?? null,
          });
        })
        .catch(() => {
          /* best-effort */
        });
    }
  };

  const syncCompanyAssetInList = React.useCallback(
    (companyId: string, res: { htxSignatureUrl: string | null; htxStampUrl: string | null }) => {
      setCompanies((prev) =>
        prev.map((c) =>
          c.id === companyId
            ? {
                ...c,
                htxSignatureUrl: res.htxSignatureUrl,
                htxStampUrl: res.htxStampUrl,
              }
            : c,
        ),
      );
    },
    [],
  );

  const handleSave = async () => {
    if (!formData.name.trim()) {
      toast({ variant: 'destructive', title: 'Lỗi', description: 'Tên đơn vị vận tải là bắt buộc.' });
      return;
    }

    const percentNum = Number(formData.htxCommissionPercent);
    if (!Number.isFinite(percentNum) || percentNum < 0 || percentNum > 100) {
      toast({ variant: 'destructive', title: 'Lỗi', description: 'Mức hoa hồng phải là số 0-100.' });
      return;
    }

    setIsSaving(true);
    try {
      const payload = {
        name: formData.name.trim(),
        ownerName: formData.ownerName.trim() || undefined,
        ownerPhone: formData.ownerPhone.trim() || undefined,
        isActive: formData.isActive,
        isLinkedPartner: formData.isLinkedPartner,
        htxCommissionRate: percentNum / 100,
        taxCode: formData.taxCode.trim() || undefined,
        address: formData.address.trim() || undefined,
        htxHotline: formData.htxHotline.trim() || undefined,
        accountingHotline: formData.accountingHotline.trim() || undefined,
      };

      if (editingId) {
        await updateTransportCompany(editingId, payload);
        toast({ title: 'Đã cập nhật', description: `Đơn vị "${formData.name}" đã được cập nhật.` });
      } else {
        await createTransportCompany(payload);
        toast({ title: 'Đã tạo', description: `Đơn vị "${formData.name}" đã được tạo.` });
      }
      setFormOpen(false);
      fetchCompanies(searchTerm, currentPage, pageSize);
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Lỗi', description: err.message });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteTransportCompany(deleteTarget.id);
      toast({ title: 'Đã xoá', description: `Đơn vị "${deleteTarget.name}" đã được vô hiệu hoá.` });
      setDeleteTarget(null);
      fetchCompanies(searchTerm, currentPage, pageSize);
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Lỗi', description: err.message });
    }
  };

  const openAssignOwner = (company: TransportCompany) => {
    // Pre-fill name/phone from existing freeform fields so admin doesn't retype if the row was
    // first created via the legacy "ownerName/ownerPhone" form.
    setAssignTarget(company);
    setAssignForm({
      phone: company.ownerPhone || '',
      password: '',
      fullName: company.ownerName || '',
    });
  };

  const handleAssignOwner = async () => {
    if (!assignTarget) return;
    if (!assignForm.phone.trim() || !/^\d{8,15}$/.test(assignForm.phone.trim())) {
      toast({ variant: 'destructive', title: 'Lỗi', description: 'Số điện thoại phải là 8-15 chữ số.' });
      return;
    }
    if (!assignForm.password || assignForm.password.length < 6) {
      toast({ variant: 'destructive', title: 'Lỗi', description: 'Mật khẩu phải tối thiểu 6 ký tự.' });
      return;
    }
    setIsAssigning(true);
    try {
      await assignTransportCompanyOwner(assignTarget.id, {
        phone: assignForm.phone.trim(),
        password: assignForm.password,
        fullName: assignForm.fullName.trim() || undefined,
      });
      toast({
        title: 'Đã gán chủ HTX',
        description: `Chủ HTX có thể đăng nhập htx.vigogroup.vn bằng SĐT ${assignForm.phone.trim()}.`,
      });
      setAssignTarget(null);
      setAssignForm({ phone: '', password: '', fullName: '' });
      fetchCompanies(searchTerm, currentPage, pageSize);
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Không gán được', description: err.message });
    } finally {
      setIsAssigning(false);
    }
  };

  return (
    <>
      <div className="flex flex-col gap-3 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <Input
          placeholder="Tìm theo tên, chủ HTX, SĐT..."
          value={searchTerm}
          onChange={(e) => { setSearchTerm(e.target.value); setCurrentPage(1); }}
          className="w-full sm:max-w-sm"
        />
        <Button onClick={openCreateForm} className="w-full sm:w-auto">
          <Plus className="mr-2 h-4 w-4" />
          Thêm đơn vị
        </Button>
      </div>

      <Card>
        <Table stackBelow="lg">
          <TableHeader>
            <TableRow>
              <TableHead>
                <Button variant="ghost" onClick={() => requestSort('name')}>
                  Tên đơn vị
                  <ArrowUpDown className="ml-2 h-4 w-4" />
                </Button>
              </TableHead>
              <TableHead>Chủ đơn vị</TableHead>
              <TableHead>SĐT chủ</TableHead>
              <TableHead>
                <Button variant="ghost" onClick={() => requestSort('driverCount' as keyof TransportCompany)}>
                  Số tài xế
                  <ArrowUpDown className="ml-2 h-4 w-4" />
                </Button>
              </TableHead>
              <TableHead>Trạng thái</TableHead>
              <TableHead>
                <Button variant="ghost" onClick={() => requestSort('createdAt')}>
                  Ngày tạo
                  <ArrowUpDown className="ml-2 h-4 w-4" />
                </Button>
              </TableHead>
              <TableHead className={STICKY_ACTION_HEAD_CLASS}>
                <span className="sr-only">Thao tác</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow>
                <TableCell colSpan={7} className="h-24 text-center">
                  <Loader2 className="mx-auto h-8 w-8 animate-spin text-primary" />
                </TableCell>
              </TableRow>
            ) : error ? (
              <TableRow>
                <TableCell colSpan={7} className="text-center text-destructive">
                  {error}
                </TableCell>
              </TableRow>
            ) : sortedCompanies.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="h-24 text-center">
                  <div className="flex flex-col items-center gap-2">
                    <Building2 className="h-8 w-8 text-muted-foreground" />
                    <span className="text-muted-foreground">Chưa có đơn vị vận tải nào.</span>
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              sortedCompanies.map((company) => (
                <TableRow
                  key={company.id}
                  className="cursor-pointer hover:bg-muted/50"
                  onClick={() => openViewDrivers(company)}
                >
                  <TableCell data-card="header" className="font-semibold">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span>{company.name}</span>
                      {company.isLinkedPartner && (
                        <Badge className="bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-300 text-[10px] font-medium">
                          HTX liên kết
                        </Badge>
                      )}
                    </div>
                  </TableCell>
                  <TableCell data-label="Chủ đơn vị">{company.ownerName || <span className="text-muted-foreground">—</span>}</TableCell>
                  <TableCell data-label="SĐT chủ">{company.ownerPhone || <span className="text-muted-foreground">—</span>}</TableCell>
                  <TableCell data-label="Số tài xế">
                    <div className="flex flex-wrap items-center gap-1">
                      <Badge variant="secondary">{company.driverCount ?? 0}</Badge>
                      {(company.linkedDriverCount ?? 0) > 0 && (
                        <Badge className="bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-300 text-[11px]">
                          +{company.linkedDriverCount} liên kết
                        </Badge>
                      )}
                    </div>
                  </TableCell>
                  <TableCell data-label="Trạng thái">
                    {company.isActive ? (
                      <Badge className="bg-green-100 text-green-800 dark:bg-green-900/50 dark:text-green-400">Hoạt động</Badge>
                    ) : (
                      <Badge variant="destructive">Ngừng hoạt động</Badge>
                    )}
                  </TableCell>
                  <TableCell data-label="Ngày tạo">
                    <span className="text-sm text-muted-foreground">
                      {company.createdAt
                        ? new Date(company.createdAt).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' })
                        : 'N/A'}
                    </span>
                  </TableCell>
                  <TableCell data-card="menu" className={STICKY_ACTION_CELL_CLASS} onClick={(e) => e.stopPropagation()}>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="h-8 w-8 p-0">
                          <span className="sr-only">Mở menu</span>
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuLabel>Thao tác</DropdownMenuLabel>
                        <DropdownMenuItem onSelect={() => setTimeout(() => openEditForm(company), 0)}>
                          <Pencil className="mr-2 h-4 w-4" />
                          Chỉnh sửa
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => setTimeout(() => openAssignOwner(company), 0)}>
                          <KeyRound className="mr-2 h-4 w-4" />
                          {company.ownerUserId ? 'Đặt lại tài khoản chủ' : 'Gán chủ HTX'}
                          {company.ownerUserId && <CheckCircle2 className="ml-auto h-3.5 w-3.5 text-green-600" />}
                        </DropdownMenuItem>
                        {/* Chủ HTX rời khỏi mặc định của danh bạ khách (/users lọc role=USER)
                            nên cần đường vào hồ sơ tài khoản từ đúng nhà của họ. */}
                        {company.ownerUserId && can('users') && (
                          <DropdownMenuItem asChild>
                            <Link href={`/users/detail?id=${company.ownerUserId}`}>
                              <UserRound className="mr-2 h-4 w-4" />
                              Xem hồ sơ tài khoản chủ
                            </Link>
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          onSelect={() => setTimeout(() => setDeleteTarget(company), 0)}
                          className="text-destructive focus:text-destructive"
                        >
                          <Trash2 className="mr-2 h-4 w-4" />
                          Xoá
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>

        {/* Pagination Controls */}
        <div className="flex flex-col gap-3 border-t px-3 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-4 sm:py-4">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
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
          <div className="flex items-center justify-between gap-2 sm:justify-end">
            <span className="text-sm text-muted-foreground">
              Trang {currentPage} / {totalPages}
            </span>
            <div className="flex items-center gap-1">
              <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => setCurrentPage(1)} disabled={currentPage <= 1 || isLoading}>
                <ChevronsLeft className="h-4 w-4" />
              </Button>
              <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))} disabled={currentPage <= 1 || isLoading}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))} disabled={currentPage >= totalPages || isLoading}>
                <ChevronRight className="h-4 w-4" />
              </Button>
              <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => setCurrentPage(totalPages)} disabled={currentPage >= totalPages || isLoading}>
                <ChevronsRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>
      </Card>

      {/* Create / Edit Dialog */}
      <Dialog
        open={formOpen}
        onOpenChange={(open) => {
          if (!open) {
            editingIdRef.current = null;
            assetReqSeqRef.current += 1;
            setEditingId(null);
            setFormOpen(false);
          }
        }}
      >
        <DialogContent className="sm:max-w-md max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingId ? 'Chỉnh sửa đơn vị vận tải' : 'Thêm đơn vị vận tải mới'}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid gap-2">
              <Label htmlFor="company-name">
                Tên đơn vị <span className="text-destructive">*</span>
              </Label>
              <Input
                id="company-name"
                placeholder="VD: HTX Vận tải Đông Anh"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="owner-name">Tên chủ đơn vị</Label>
              <Input
                id="owner-name"
                placeholder="VD: Nguyễn Văn A"
                value={formData.ownerName}
                onChange={(e) => setFormData({ ...formData, ownerName: e.target.value })}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="owner-phone">SĐT chủ đơn vị</Label>
              <Input
                id="owner-phone"
                placeholder="VD: 0912345678"
                value={formData.ownerPhone}
                onChange={(e) => setFormData({ ...formData, ownerPhone: e.target.value })}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="htx-commission">Mức hoa hồng HTX (%)</Label>
              <Input
                id="htx-commission"
                type="number"
                step="0.01"
                min="0"
                max="100"
                placeholder="5"
                value={formData.htxCommissionPercent}
                onChange={(e) => setFormData({ ...formData, htxCommissionPercent: e.target.value })}
              />
              <p className="text-xs text-muted-foreground">HTX nhận % này × tiền khách trả mỗi chuyến (sau discount, kèm VAT + phụ phí).</p>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor="tax-code">Mã số thuế</Label>
                <Input
                  id="tax-code"
                  placeholder="VD: 0101234567"
                  value={formData.taxCode}
                  onChange={(e) => setFormData({ ...formData, taxCode: e.target.value })}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="htx-hotline">Hotline HTX</Label>
                <Input
                  id="htx-hotline"
                  placeholder="VD: 19001234"
                  value={formData.htxHotline}
                  onChange={(e) => setFormData({ ...formData, htxHotline: e.target.value })}
                />
              </div>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="accounting-hotline">Hotline kế toán</Label>
              <Input
                id="accounting-hotline"
                placeholder="VD: 0901234568"
                value={formData.accountingHotline}
                onChange={(e) => setFormData({ ...formData, accountingHotline: e.target.value })}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="address">Địa chỉ</Label>
              <Textarea
                id="address"
                placeholder="Địa chỉ trụ sở chính"
                value={formData.address}
                onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                rows={2}
              />
            </div>
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label htmlFor="is-linked-partner">HTX liên kết</Label>
                <p className="text-xs text-muted-foreground">Tiếp nhận và quản lý hồ sơ tài xế liên kết từ HTX ngoài danh sách</p>
              </div>
              <Switch
                id="is-linked-partner"
                checked={formData.isLinkedPartner}
                onCheckedChange={(checked) => setFormData({ ...formData, isLinkedPartner: checked })}
              />
            </div>
            {editingId && (
              <>
                <div className="space-y-2 rounded-md border p-3 bg-muted/30">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-sm font-medium">
                      <FileText className="h-4 w-4 text-primary" />
                      Mẫu hợp đồng liên kết
                    </div>
                    <input
                      ref={adminTemplateInputRef}
                      type="file"
                      accept=".pdf,.doc,.docx,image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file || !editingId) return;
                        setUploadingTemplate(true);
                        try {
                          const updated = await adminUploadContractTemplate(editingId, file);
                          setEditingTemplateInfo({
                            url: updated.contractTemplateUrl,
                            name: updated.contractTemplateName,
                            updatedAt: updated.contractTemplateUpdatedAt,
                          });
                          toast({ title: 'Đã tải lên mẫu hợp đồng' });
                          fetchCompanies(searchTerm, currentPage, pageSize);
                        } catch (err: any) {
                          toast({ variant: 'destructive', title: 'Lỗi tải mẫu hợp đồng', description: err.message });
                        } finally {
                          setUploadingTemplate(false);
                        }
                      }}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs gap-1"
                      disabled={uploadingTemplate}
                      onClick={() => adminTemplateInputRef.current?.click()}
                    >
                      {uploadingTemplate ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                      {editingTemplateInfo.url ? 'Đổi mẫu' : 'Tải mẫu lên'}
                    </Button>
                  </div>
                  {editingTemplateInfo.url ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="truncate font-medium">{editingTemplateInfo.name || 'Mẫu hợp đồng'}</span>
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-6 px-2 text-xs gap-1"
                          onClick={() => window.open(getImageUrl(editingTemplateInfo.url!), '_blank')}
                        >
                          <ExternalLink className="h-3 w-3" /> Xem
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-6 px-2 text-xs text-destructive hover:text-destructive"
                          onClick={async () => {
                            if (!editingId) return;
                            try {
                              await adminDeleteContractTemplate(editingId);
                              setEditingTemplateInfo({ url: null, name: null, updatedAt: null });
                              toast({ title: 'Đã gỡ mẫu hợp đồng' });
                              fetchCompanies(searchTerm, currentPage, pageSize);
                            } catch (err: any) {
                              toast({ variant: 'destructive', title: 'Lỗi', description: err.message });
                            }
                          }}
                        >
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">Chưa tải lên mẫu hợp đồng (PDF / Word / Ảnh).</p>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs gap-1 text-indigo-700 dark:text-indigo-300"
                    onClick={async () => {
                      const url = `https://htx.vigogroup.vn/htx/contract-submit?tc=${encodeURIComponent(editingId)}`;
                      try {
                        await navigator.clipboard.writeText(url);
                        toast({ title: 'Đã sao chép link nộp hợp đồng cho tài xế' });
                      } catch {
                        toast({ title: 'Link nộp hợp đồng', description: url });
                      }
                    }}
                  >
                    <Copy className="h-3 w-3" /> Copy link nộp HĐ cho tài xế
                  </Button>
                </div>

                {/* Chữ ký & con dấu điện tử HTX (Admin tải hộ / quản lý) */}
                <div className="space-y-2.5 rounded-md border p-3 bg-muted/30">
                  <div className="flex items-center gap-1.5 text-sm font-medium">
                    <PenLine className="h-4 w-4 text-primary" />
                    Chữ ký & con dấu điện tử HTX
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Dùng khi Chủ HTX ký điện tử hợp đồng liên kết 1 bước trên cổng HTX (ảnh PNG/JPG/WEBP ≤ 5MB).
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {/* Chữ ký */}
                    <div className="rounded border bg-background p-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium">Chữ ký đại diện</span>
                        <input
                          ref={adminSigInputRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
                          className="hidden"
                          onChange={async (e) => {
                            const f = e.target.files?.[0];
                            e.target.value = '';
                            const targetId = editingId;
                            if (!f || !targetId) return;
                            const reqSeq = ++assetReqSeqRef.current;
                            setUploadingAssetKind('signature');
                            try {
                              const res = await adminUploadCompanySignatureAsset(targetId, 'signature', f);
                              syncCompanyAssetInList(targetId, res);
                              if (editingIdRef.current === targetId && assetReqSeqRef.current === reqSeq) {
                                setEditingSignatureInfo({
                                  sigUrl: res.htxSignatureUrl,
                                  sigSignedUrl: res.htxSignatureSignedUrl,
                                  stampUrl: res.htxStampUrl,
                                  stampSignedUrl: res.htxStampSignedUrl,
                                });
                              }
                              toast({ title: 'Đã tải lên chữ ký HTX' });
                            } catch (err: any) {
                              toast({ variant: 'destructive', title: 'Lỗi tải chữ ký', description: err.message });
                            } finally {
                              setUploadingAssetKind(null);
                            }
                          }}
                        />
                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-6 px-2 text-xs gap-1"
                            disabled={Boolean(uploadingAssetKind || deletingAssetKind)}
                            onClick={() => adminSigInputRef.current?.click()}
                          >
                            {uploadingAssetKind === 'signature' ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Upload className="h-3 w-3" />
                            )}
                            {editingSignatureInfo.sigUrl ? 'Đổi' : 'Tải lên'}
                          </Button>
                          {editingSignatureInfo.sigUrl && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-6 w-6 text-destructive hover:text-destructive"
                              disabled={Boolean(uploadingAssetKind || deletingAssetKind)}
                              onClick={async () => {
                                const targetId = editingId;
                                if (!targetId) return;
                                const reqSeq = ++assetReqSeqRef.current;
                                setDeletingAssetKind('signature');
                                try {
                                  const res = await adminDeleteCompanySignatureAsset(targetId, 'signature');
                                  syncCompanyAssetInList(targetId, res);
                                  if (editingIdRef.current === targetId && assetReqSeqRef.current === reqSeq) {
                                    setEditingSignatureInfo({
                                      sigUrl: res.htxSignatureUrl,
                                      sigSignedUrl: res.htxSignatureSignedUrl,
                                      stampUrl: res.htxStampUrl,
                                      stampSignedUrl: res.htxStampSignedUrl,
                                    });
                                  }
                                  toast({ title: 'Đã gỡ chữ ký HTX' });
                                } catch (err: any) {
                                  toast({ variant: 'destructive', title: 'Lỗi', description: err.message });
                                } finally {
                                  setDeletingAssetKind(null);
                                }
                              }}
                            >
                              {deletingAssetKind === 'signature' ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <Trash2 className="h-3 w-3" />
                              )}
                            </Button>
                          )}
                        </div>
                      </div>
                      <div className="h-16 rounded border bg-white flex items-center justify-center p-1">
                        {editingSignatureInfo.sigSignedUrl ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={editingSignatureInfo.sigSignedUrl}
                            alt="Chữ ký đại diện HTX"
                            className="max-h-full max-w-full object-contain"
                          />
                        ) : (
                          <span className="text-[11px] text-slate-400">Chưa có chữ ký</span>
                        )}
                      </div>
                    </div>

                    {/* Con dấu đỏ */}
                    <div className="rounded border bg-background p-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium flex items-center gap-1">
                          <Stamp className="h-3.5 w-3.5 text-rose-600" />
                          Con dấu đỏ
                        </span>
                        <input
                          ref={adminStampInputRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
                          className="hidden"
                          onChange={async (e) => {
                            const f = e.target.files?.[0];
                            e.target.value = '';
                            const targetId = editingId;
                            if (!f || !targetId) return;
                            const reqSeq = ++assetReqSeqRef.current;
                            setUploadingAssetKind('stamp');
                            try {
                              const res = await adminUploadCompanySignatureAsset(targetId, 'stamp', f);
                              syncCompanyAssetInList(targetId, res);
                              if (editingIdRef.current === targetId && assetReqSeqRef.current === reqSeq) {
                                setEditingSignatureInfo({
                                  sigUrl: res.htxSignatureUrl,
                                  sigSignedUrl: res.htxSignatureSignedUrl,
                                  stampUrl: res.htxStampUrl,
                                  stampSignedUrl: res.htxStampSignedUrl,
                                });
                              }
                              toast({ title: 'Đã tải lên con dấu đỏ HTX' });
                            } catch (err: any) {
                              toast({ variant: 'destructive', title: 'Lỗi tải con dấu', description: err.message });
                            } finally {
                              setUploadingAssetKind(null);
                            }
                          }}
                        />
                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-6 px-2 text-xs gap-1"
                            disabled={Boolean(uploadingAssetKind || deletingAssetKind)}
                            onClick={() => adminStampInputRef.current?.click()}
                          >
                            {uploadingAssetKind === 'stamp' ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Upload className="h-3 w-3" />
                            )}
                            {editingSignatureInfo.stampUrl ? 'Đổi' : 'Tải lên'}
                          </Button>
                          {editingSignatureInfo.stampUrl && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-6 w-6 text-destructive hover:text-destructive"
                              disabled={Boolean(uploadingAssetKind || deletingAssetKind)}
                              onClick={async () => {
                                const targetId = editingId;
                                if (!targetId) return;
                                const reqSeq = ++assetReqSeqRef.current;
                                setDeletingAssetKind('stamp');
                                try {
                                  const res = await adminDeleteCompanySignatureAsset(targetId, 'stamp');
                                  syncCompanyAssetInList(targetId, res);
                                  if (editingIdRef.current === targetId && assetReqSeqRef.current === reqSeq) {
                                    setEditingSignatureInfo({
                                      sigUrl: res.htxSignatureUrl,
                                      sigSignedUrl: res.htxSignatureSignedUrl,
                                      stampUrl: res.htxStampUrl,
                                      stampSignedUrl: res.htxStampSignedUrl,
                                    });
                                  }
                                  toast({ title: 'Đã gỡ con dấu đỏ HTX' });
                                } catch (err: any) {
                                  toast({ variant: 'destructive', title: 'Lỗi', description: err.message });
                                } finally {
                                  setDeletingAssetKind(null);
                                }
                              }}
                            >
                              {deletingAssetKind === 'stamp' ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <Trash2 className="h-3 w-3" />
                              )}
                            </Button>
                          )}
                        </div>
                      </div>
                      <div className="h-16 rounded border bg-white flex items-center justify-center p-1">
                        {editingSignatureInfo.stampSignedUrl ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={editingSignatureInfo.stampSignedUrl}
                            alt="Con dấu đỏ HTX"
                            className="max-h-full max-w-full object-contain"
                          />
                        ) : (
                          <span className="text-[11px] text-slate-400">Chưa có con dấu</span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-between">
                  <Label htmlFor="is-active">Trạng thái hoạt động</Label>
                  <Switch
                    id="is-active"
                    checked={formData.isActive}
                    onCheckedChange={(checked) => setFormData({ ...formData, isActive: checked })}
                  />
                </div>
              </>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFormOpen(false)} disabled={isSaving}>
              Huỷ
            </Button>
            <Button onClick={handleSave} disabled={isSaving}>
              {isSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {editingId ? 'Cập nhật' : 'Tạo mới'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Assign-owner dialog — admin links a User account so the owner can sign into htx.vigogroup.vn */}
      <Dialog open={!!assignTarget} onOpenChange={(open) => { if (!open && !isAssigning) setAssignTarget(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {assignTarget?.ownerUserId ? 'Đặt lại tài khoản chủ HTX' : 'Gán chủ HTX'}
            </DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <p className="text-sm text-muted-foreground">
              Tạo / cập nhật tài khoản đăng nhập cho chủ HTX <span className="font-medium text-foreground">{assignTarget?.name}</span>.
              Chủ HTX dùng SĐT + mật khẩu này để đăng nhập tại <span className="font-mono text-xs">htx.vigogroup.vn</span>.
            </p>
            <div className="grid gap-2">
              <Label htmlFor="assign-phone">
                Số điện thoại <span className="text-destructive">*</span>
              </Label>
              <Input
                id="assign-phone"
                placeholder="VD: 0912345678"
                value={assignForm.phone}
                onChange={(e) => setAssignForm({ ...assignForm, phone: e.target.value })}
              />
              <p className="text-xs text-muted-foreground">
                Nếu SĐT đã tồn tại trong hệ thống, tài khoản sẽ được nâng cấp thành chủ HTX và đặt lại mật khẩu.
              </p>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="assign-fullname">Họ tên</Label>
              <Input
                id="assign-fullname"
                placeholder="VD: Nguyễn Văn A"
                value={assignForm.fullName}
                onChange={(e) => setAssignForm({ ...assignForm, fullName: e.target.value })}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="assign-password">
                Mật khẩu <span className="text-destructive">*</span>
              </Label>
              <Input
                id="assign-password"
                type="password"
                placeholder="Tối thiểu 6 ký tự"
                value={assignForm.password}
                onChange={(e) => setAssignForm({ ...assignForm, password: e.target.value })}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAssignTarget(null)} disabled={isAssigning}>
              Huỷ
            </Button>
            <Button onClick={handleAssignOwner} disabled={isAssigning}>
              {isAssigning && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {assignTarget?.ownerUserId ? 'Cập nhật' : 'Gán chủ'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Drivers-of-company dialog — click TC row to see who's in it */}
      <Dialog open={!!viewDriversCompany} onOpenChange={(open) => { if (!open) { setViewDriversCompany(null); setCompanyDrivers([]); setDriversPage(1); setCompanyStats(null); } }}>
        <DialogContent className="sm:max-w-4xl max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Chi tiết đơn vị: {viewDriversCompany?.name}</DialogTitle>
          </DialogHeader>

          {/* Stats dashboard — driver counts (point-in-time) + trips/money (filtered) */}
          <div className="rounded-lg border p-3 space-y-3">
            <div>
              <div className="text-xs font-medium text-muted-foreground mb-1.5">Tài xế</div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <StatCell label="Tổng" value={companyStats?.driverCounts.total} />
                <StatCell label="Đã duyệt" value={companyStats?.driverCounts.approved} />
                <StatCell label="Chờ duyệt" value={companyStats?.driverCounts.pending} />
                <StatCell label="Từ chối" value={companyStats?.driverCounts.rejected} />
              </div>
            </div>

            <div className="flex flex-wrap items-end gap-2 border-t pt-3">
              <div className="grid gap-1 w-full sm:w-auto">
                <Label className="text-xs">Khoảng thời gian</Label>
                <Select value={statsPreset} onValueChange={(v) => handleStatsPreset(v as 'day' | 'month' | 'year' | 'custom')}>
                  <SelectTrigger className="h-9 w-full sm:h-8 sm:w-[140px]"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="day">Hôm nay</SelectItem>
                    <SelectItem value="month">Tháng này</SelectItem>
                    <SelectItem value="year">Năm nay</SelectItem>
                    <SelectItem value="custom">Tùy chọn</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {statsPreset === 'custom' && (
                <>
                  <Input type="date" className="h-9 min-w-0 flex-1 sm:h-8 sm:w-[150px] sm:flex-none" value={statsFrom} onChange={(e) => setStatsFrom(e.target.value)} />
                  <span className="pb-2 text-muted-foreground">→</span>
                  <Input type="date" className="h-9 min-w-0 flex-1 sm:h-8 sm:w-[150px] sm:flex-none" value={statsTo} onChange={(e) => setStatsTo(e.target.value)} />
                  <Button size="sm" className="h-9 sm:h-8" onClick={applyCustomRange} disabled={!statsFrom || !statsTo || statsLoading}>Áp dụng</Button>
                </>
              )}
              {statsLoading && <Loader2 className="mb-1.5 h-4 w-4 animate-spin text-muted-foreground" />}
            </div>

            <div>
              <div className="text-xs font-medium text-muted-foreground mb-1.5">Chuyến xe</div>
              <div className="grid grid-cols-1 gap-2 min-[400px]:grid-cols-3">
                <StatCell label="Tổng cuốc" value={companyStats?.totalTripCount} />
                <StatCell label="Thành công" value={companyStats?.ticketCount} />
                <StatCell label="Hủy" value={companyStats?.cancelledTripCount} />
              </div>
            </div>

            <div>
              <div className="text-xs font-medium text-muted-foreground mb-1.5">Doanh thu</div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                <StatCell label="Tổng cuốc xe" value={companyStats ? `${fmtVnd(companyStats.grossRevenue)} đ` : undefined} />
                <StatCell label="Hoa hồng (HH)" value={companyStats ? `${fmtVnd(companyStats.commissionAmount)} đ` : undefined} />
                <StatCell label="PIT" value={companyStats ? `${fmtVnd(companyStats.pitAmount)} đ` : undefined} />
                <StatCell label="VAT" value={companyStats ? `${fmtVnd(companyStats.vatAmount)} đ` : undefined} />
                <StatCell label="HH nhận" value={companyStats ? `${fmtVnd(companyStats.htxCommissionAmount)} đ` : undefined} />
              </div>
            </div>
          </div>

          <div className="mt-1 flex items-center justify-between gap-2">
            <div className="text-sm font-medium">
              Danh sách tài xế{' '}
              <span className="text-muted-foreground font-normal">
                ({companyDriversLoading && companyDrivers.length === 0 ? 'đang tải…' : `${driversTotal}`})
              </span>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={handleExportDrivers}
              disabled={exportingDrivers || driversTotal === 0}
            >
              {exportingDrivers ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Download className="mr-1.5 h-4 w-4" />}
              Tải Excel
            </Button>
          </div>
          <div>
            {companyDriversLoading && companyDrivers.length === 0 ? (
              <div className="py-12 text-center"><Loader2 className="mx-auto h-6 w-6 animate-spin text-primary" /></div>
            ) : companyDrivers.length === 0 ? (
              <div className="py-12 text-center text-muted-foreground">Đơn vị này chưa có tài xế nào.</div>
            ) : (
              <Table stackBelow="sm">
                <TableHeader>
                  <TableRow>
                    <TableHead>Tên tài xế</TableHead>
                    <TableHead>SĐT</TableHead>
                    <TableHead>Biển số</TableHead>
                    <TableHead>Trạng thái duyệt</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {companyDrivers.map((d) => {
                    const name = d.name || d.user?.fullName || '—';
                    const phone = d.phone || d.user?.phone || '—';
                    const plate = d.vehicle?.plateNumber || d.vehicleRegistration?.plateNumber || '—';
                    const status = getDriverApprovalStatus(d);
                    const approvalBadge =
                      status === 'approved' ? <Badge className="bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-400">Đã duyệt</Badge>
                      : status === 'rejected' ? <Badge variant="destructive">Từ chối</Badge>
                      : <Badge variant="secondary">Chờ duyệt</Badge>;
                    return (
                      <TableRow
                        key={d.id}
                        className="cursor-pointer hover:bg-muted/50"
                        onClick={() => setViewDriver(d)}
                      >
                        <TableCell data-card="header" className="font-medium">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span>{name}</span>
                            {viewDriversCompany && d.linkedTransportCompanyId === viewDriversCompany.id && (
                              <Badge variant="outline" className="h-4 px-1.5 text-[10px] border-purple-300 bg-purple-50 text-purple-700">
                                Liên kết
                              </Badge>
                            )}
                            {viewDriversCompany &&
                              d.linkedTransportCompanyId &&
                              d.linkedTransportCompanyId !== viewDriversCompany.id && (
                                <Badge variant="outline" className="h-4 px-1.5 text-[10px] border-amber-300 bg-amber-50 text-amber-800">
                                  Hoa hồng về {d.linkedTransportCompany?.name || 'HTX liên kết'}
                                </Badge>
                              )}
                          </div>
                        </TableCell>
                        <TableCell data-label="SĐT">{phone}</TableCell>
                        <TableCell data-label="Biển số" className="font-mono text-sm">{plate}</TableCell>
                        <TableCell data-label="Trạng thái duyệt">{approvalBadge}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </div>
          {driversTotalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
              <span className="text-sm text-muted-foreground">
                Trang {driversPage} / {driversTotalPages} · {driversTotal} tài xế
              </span>
              <div className="flex items-center gap-1">
                <Button variant="outline" size="icon" className="h-8 w-8" disabled={driversPage <= 1 || companyDriversLoading} onClick={() => setDriversPage(1)}>
                  <ChevronsLeft className="h-4 w-4" />
                </Button>
                <Button variant="outline" size="icon" className="h-8 w-8" disabled={driversPage <= 1 || companyDriversLoading} onClick={() => setDriversPage((p) => Math.max(1, p - 1))}>
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button variant="outline" size="icon" className="h-8 w-8" disabled={driversPage >= driversTotalPages || companyDriversLoading} onClick={() => setDriversPage((p) => Math.min(driversTotalPages, p + 1))}>
                  <ChevronRight className="h-4 w-4" />
                </Button>
                <Button variant="outline" size="icon" className="h-8 w-8" disabled={driversPage >= driversTotalPages || companyDriversLoading} onClick={() => setDriversPage(driversTotalPages)}>
                  <ChevronsRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Driver detail dialog — nested above the drivers-of-company dialog */}
      <DriverDetailDialog driver={viewDriver} onClose={() => setViewDriver(null)} />

      {/* Delete confirm dialog */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Xác nhận xoá</AlertDialogTitle>
            <AlertDialogDescription>
              Bạn có chắc muốn vô hiệu hoá đơn vị &ldquo;{deleteTarget?.name}&rdquo;? Đơn vị sẽ không bị xoá khỏi hệ thống mà chỉ chuyển sang trạng thái ngừng hoạt động.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Huỷ</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Xoá
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
