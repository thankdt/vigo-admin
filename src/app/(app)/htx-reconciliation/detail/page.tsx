'use client';

import * as React from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { Loader2, ArrowLeft, Building2, Download, Table2 } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import { getHtxTrips, type HtxTripRow, type HtxReconTotals } from '@/lib/api';
import { downloadXlsxGrouped } from '@/lib/csv';
import { FinanceFilter, PRESETS, type DateRange } from '../../finance/components/finance-filter';
import { expandHtxRow, HTX_LEAF_COLS, buildHtxExportHeader, HTX_PAYMENT_LABEL } from '../htx-recon-shared';
import { HtxHeadTailRow1, HtxHeadLowerRows, HtxLeafCells, HtxMobileFinancialBlock } from '../htx-recon-table';

const fmtVnTime = (iso: string) =>
  new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

// Leading (non-financial) columns: STT, Mã chuyến, Ngày giờ, Tài xế, Biển số xe, TÊN HTX/ĐVCCX, Hình thức TT
const LEADING = 7;
const TOTAL_COLS = LEADING + HTX_LEAF_COLS.length;

export default function HtxDetailPage() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { toast } = useToast();
  const id = searchParams.get('id') ?? '';
  const [range, setRange] = React.useState<DateRange>(PRESETS[2].range());
  const [name, setName] = React.useState('');
  const [trips, setTrips] = React.useState<HtxTripRow[]>([]);
  const [totals, setTotals] = React.useState<HtxReconTotals | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [showWideMatrix, setShowWideMatrix] = React.useState(false);

  const load = React.useCallback(async () => {
    if (!id) { setLoading(false); return; }
    setLoading(true);
    try {
      const res = await getHtxTrips(id, range.from, range.to);
      setName(res.htx.name);
      setTrips(res.trips);
      setTotals(res.totals);
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Không tải được chi tiết HTX', description: err.message });
    } finally {
      setLoading(false);
    }
  }, [id, range.from, range.to, toast]);

  React.useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  const handleExport = async () => {
    if (trips.length === 0) { toast({ title: 'Không có dữ liệu để xuất' }); return; }
    const { headerRows, merges } = buildHtxExportHeader(['STT', 'Mã chuyến', 'Ngày giờ hoàn thành', 'Tài xế', 'SĐT', 'Biển số xe', 'TÊN HTX/ĐVCCX', 'Hình thức TT']);
    const body: Array<Array<string | number>> = trips.map((t, i) => {
      const ex = expandHtxRow(t);
      // Mốc hoàn thành (chứng từ đối soát theo ngày tiền về); fallback createdAt khi backend cũ.
      return [i + 1, t.bookingId, fmtVnTime(t.completedAt ?? t.createdAt), t.driverName, t.driverPhone, t.plate, name, HTX_PAYMENT_LABEL, ...HTX_LEAF_COLS.map((c) => ex[c.key])];
    });
    if (totals) {
      const ex = expandHtxRow(totals);
      body.push(['', 'TỔNG', '', '', '', '', '', '', ...HTX_LEAF_COLS.map((c) => ex[c.key])]);
    }
    const safeName = (name || 'htx').replace(/[^\p{L}\p{N}]+/gu, '-').toLowerCase();
    await downloadXlsxGrouped(`doi-soat-${safeName}_${range.from}_${range.to}.xlsx`, headerRows, merges, body, 'Đối soát HTX');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start gap-3">
        <Button variant="outline" size="icon" className="h-9 w-9 shrink-0" onClick={() => router.push('/htx-reconciliation')}>
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div className="min-w-0 flex-1">
          <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight sm:text-2xl">
            <Building2 className="h-5 w-5 shrink-0 sm:h-6 sm:w-6" /> <span className="break-words">{name || 'HTX'}</span>
          </h1>
          <p className="text-sm text-muted-foreground">Chi tiết từng chuyến của HTX trong kỳ.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
          <Badge variant="secondary">{trips.length} chuyến</Badge>
          <Button
            type="button"
            variant={showWideMatrix ? 'secondary' : 'outline'}
            size="sm"
            className="hidden xl:inline-flex"
            onClick={() => setShowWideMatrix((v) => !v)}
          >
            <Table2 className="mr-1.5 h-4 w-4" />
            {showWideMatrix ? 'Chế độ gọn' : 'Bảng đầy đủ'}
          </Button>
          <Button variant="outline" size="sm" onClick={handleExport} disabled={loading || trips.length === 0}>
            <Download className="mr-1.5 h-4 w-4" /> Xuất Excel
          </Button>
        </div>
      </div>

      <Card className="p-4">
        <FinanceFilter value={range} onChange={setRange} isLoading={loading} />
      </Card>

      <Card>
        {/* Mặc định hiển thị danh sách chuyến đối soát gọn không cuộn ngang trên mọi màn hình (kể cả MacBook) */}
        <div data-htx-compact="" className={showWideMatrix ? 'xl:hidden divide-y' : 'divide-y'}>
          {loading ? (
            <div className="flex h-24 items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-primary" />
            </div>
          ) : trips.length === 0 ? (
            <div className="flex h-24 items-center justify-center text-sm text-muted-foreground">
              Không có chuyến nào trong kỳ.
            </div>
          ) : (
            <>
              {totals && (
                <div className="bg-muted/40 p-3.5 sm:p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold">TỔNG KỲ ({trips.length} chuyến)</span>
                    <span className="text-xs text-muted-foreground">{HTX_PAYMENT_LABEL}</span>
                  </div>
                  <HtxMobileFinancialBlock row={expandHtxRow(totals)} />
                </div>
              )}
              {trips.map((t, i) => (
                <div key={t.bookingId} className="p-3.5 sm:p-4 space-y-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <div className="font-semibold text-sm">
                        #{i + 1} · {t.driverName || '—'}
                        {t.plate ? <span className="ml-1.5 font-mono text-xs uppercase text-muted-foreground">({t.plate})</span> : null}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        SĐT: {t.driverPhone || '—'} · Hoàn thành: {fmtVnTime(t.completedAt ?? t.createdAt)}
                      </div>
                      <div className="font-mono text-[11px] text-muted-foreground break-all">
                        Mã chuyến: {t.bookingId}
                      </div>
                    </div>
                  </div>
                  <HtxMobileFinancialBlock row={expandHtxRow(t)} />
                </div>
              ))}
            </>
          )}
        </div>

        {/* Tuỳ chọn mở bảng ma trận 26 cột đầy đủ (khớp file Excel) trên màn hình lớn */}
        {showWideMatrix && (
        <div className="hidden xl:block">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead rowSpan={4} className="align-bottom whitespace-nowrap">STT</TableHead>
                <TableHead rowSpan={4} className="align-bottom whitespace-nowrap">Mã chuyến</TableHead>
                <TableHead rowSpan={4} className="align-bottom whitespace-nowrap">Ngày giờ hoàn thành</TableHead>
                <TableHead rowSpan={4} className="align-bottom whitespace-nowrap">Tài xế</TableHead>
                <TableHead rowSpan={4} className="align-bottom whitespace-nowrap">Biển số xe</TableHead>
                <TableHead rowSpan={4} className="align-bottom whitespace-nowrap">TÊN HTX/ĐVCCX</TableHead>
                <TableHead rowSpan={4} className="align-bottom whitespace-nowrap">Hình thức TT</TableHead>
                <HtxHeadTailRow1 />
              </TableRow>
              <HtxHeadLowerRows />
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow><TableCell colSpan={TOTAL_COLS} className="h-24 text-center"><Loader2 className="mx-auto h-6 w-6 animate-spin text-primary" /></TableCell></TableRow>
              ) : trips.length === 0 ? (
                <TableRow><TableCell colSpan={TOTAL_COLS} className="h-24 text-center text-muted-foreground">Không có chuyến nào trong kỳ.</TableCell></TableRow>
              ) : (
                trips.map((t, i) => (
                  <TableRow key={t.bookingId}>
                    <TableCell className="tabular-nums">{i + 1}</TableCell>
                    <TableCell className="font-mono text-xs whitespace-nowrap">{t.bookingId}</TableCell>
                    <TableCell className="whitespace-nowrap">{fmtVnTime(t.completedAt ?? t.createdAt)}</TableCell>
                    <TableCell className="whitespace-nowrap">
                      <div className="font-medium">{t.driverName || '—'}</div>
                      <div className="text-xs text-muted-foreground">{t.driverPhone || '—'}</div>
                    </TableCell>
                    <TableCell className="font-mono text-xs uppercase whitespace-nowrap">{t.plate || '—'}</TableCell>
                    <TableCell className="whitespace-nowrap">{name || '—'}</TableCell>
                    <TableCell className="whitespace-nowrap">{HTX_PAYMENT_LABEL}</TableCell>
                    <HtxLeafCells row={expandHtxRow(t)} />
                  </TableRow>
                ))
              )}
            </TableBody>
            {totals && !loading && trips.length > 0 && (
              <TableFooter>
                <TableRow className="font-semibold">
                  <TableCell colSpan={LEADING} className="whitespace-nowrap">TỔNG</TableCell>
                  <HtxLeafCells row={expandHtxRow(totals)} />
                </TableRow>
              </TableFooter>
            )}
          </Table>
        </div>
        )}
      </Card>
      <p className="text-xs text-muted-foreground">
        Đơn vị: đồng (đ). VAT tính theo thuế suất thực tế của từng chuyến (8% đến hết 31/12/2026, 10% từ 01/01/2027). Tổng khách trả = (Cước vận tải HTX + VAT) + (Phí APP trước VAT + VAT), và luôn bằng (Tài xế thực nhận + HTX, ĐVCCX nhận + VIGO nhận).
      </p>
    </div>
  );
}
