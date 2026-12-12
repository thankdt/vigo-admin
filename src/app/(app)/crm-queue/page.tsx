'use client';

import * as React from 'react';
import { Loader2, PhoneCall, PhoneOff, PhoneIncoming, Eye } from 'lucide-react';
import { PageHeader } from '@/components/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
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
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { toastApiError } from '@/hooks/use-api-error-toast';
import { useIsMobile } from '@/hooks/use-mobile';
import { useToast } from '@/hooks/use-toast';
import { useProvinceOptions } from '@/hooks/use-province-options';
import { useAuth } from '@/lib/auth-context';
import { getBookings, getCustomerCallReasons, recordBookingCustomerCall } from '@/lib/api';
import { provincePairLabel } from '@/lib/province-labels';
import type { Booking, CustomerCallStatus } from '@/lib/types';
import { cn } from '@/lib/utils';
import { formatVnDateTime } from '../leakage-review/leakage-labels';
import { BookingDetail } from '../bookings/components/booking-detail';
import {
  QUEUE_TAB_HINT,
  QUEUE_TAB_LABEL,
  QUEUE_TAB_ORDER,
  formatWaited,
  paramsForTab,
  rowIsBeforePhase,
  waitTone,
  waitedSince,
  type QueueTab,
} from './queue-tabs';

const PAGE_SIZE = 20;
// 5 cột cố định + cột "Người giữ việc" (chỉ 2 tab có người giữ).
const BASE_COLS = 5;

/**
 * Hàng đợi CSKH — mỗi dòng là MỘT VIỆC, không phải một chuyến.
 *
 * Giá trị của màn này nằm ở THAO TÁC NGAY TRÊN DÒNG. Nếu chỉ "bấm dòng mở dialog" thì
 * nó không nhanh hơn cách cũ ở trang Chuyến đi, và cả việc tách màn thành vô nghĩa.
 * `BookingDetail` vẫn mở được qua nút "Chi tiết" khi CSKH cần ngữ cảnh đầy đủ.
 *
 * KHÔNG có tạo chuyến, đổi trạng thái, điều tài — quyền `crm-queue` cố ý không cho
 * làm những việc đó (backend gate any-of với 'bookings' trên đúng 5 route đọc/ghi gọi).
 */
export default function CrmQueuePage() {
  const { me, loading: authLoading } = useAuth();
  const { toast } = useToast();
  const isCompactPhone = useIsMobile(640);
  // Tên tỉnh cho cột "Hành trình". Soft-fail: tải lỗi thì "01" vẫn có nhãn, mã khác hiện "Mã tỉnh <mã>".
  const { names: provinceNames } = useProvinceOptions();

  const [tab, setTab] = React.useState<QueueTab>('before');
  const [page, setPage] = React.useState(1);
  const [rows, setRows] = React.useState<Booking[]>([]);
  const [totalPages, setTotalPages] = React.useState(1);
  const [total, setTotal] = React.useState(0);
  const [loading, setLoading] = React.useState(true);
  const [reasons, setReasons] = React.useState<string[]>([]);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [detailId, setDetailId] = React.useState<string | null>(null);
  // Phân biệt "hết việc" với "không tải được" — hai thứ này trông giống hệt nhau
  // trên một bảng rỗng, mà hành động của CSKH thì khác hẳn.
  const [loadFailed, setLoadFailed] = React.useState(false);
  /**
   * Số việc của TỪNG tab, hiện ngay trên nhãn tab.
   *
   * Đây là thứ đắt giá nhất của màn này: không có nó, CSKH mở trang ra phải bấm lần lượt
   * 5 tab mới biết hôm nay việc nằm ở đâu.
   *
   * ⚠️ `limit: 1` KHÔNG làm truy vấn rẻ đi: `getManyAndCount` vẫn chạy một COUNT trên toàn
   * tập khớp điều kiện (TypeORM tước limit khỏi câu COUNT). Nó chỉ cắt phần trả về. Vì vậy
   * chỉ nạp lúc mở màn và sau khi một việc được xử lý xong — KHÔNG nạp theo từng lần đổi
   * tab hay lật trang. Nếu sau này thấy nặng thì gộp 5 request thành một endpoint đếm.
   */
  const [counts, setCounts] = React.useState<Partial<Record<QueueTab, number>>>({});

  // Đồng hồ cho cột "Đã chờ". Chốt một mốc mỗi lần tải thay vì gọi Date.now() trong
  // lúc render: các dòng phải cùng một mốc, và render không được phụ thuộc thời điểm.
  const [nowMs, setNowMs] = React.useState(() => Date.now());

  // Chống request cũ về sau ghi đè danh sách của bộ lọc hiện tại.
  const reqIdRef = React.useRef(0);
  const countsReqRef = React.useRef(0);

  const load = React.useCallback(async () => {
    // Tab "Việc của tôi" lọc theo id admin đang đăng nhập. Gọi khi chưa có `me` sẽ
    // thành `claimedBy: undefined` -> backend bỏ lọc -> trả TOÀN BỘ chuyến.
    if (!me?.id) return;
    const reqId = ++reqIdRef.current;
    setLoading(true);
    setLoadFailed(false);
    try {
      const res = await getBookings({ page, limit: PAGE_SIZE, ...paramsForTab(tab, me.id) });
      if (reqId !== reqIdRef.current) return;
      /**
       * Xử lý nốt dòng cuối của trang cuối làm tổng trang co lại. Không kẹp thì `page` treo
       * ở số cũ, request sau trả rỗng -> bảng báo "hết việc" (sai) MÀ khối phân trang bị ẩn
       * vì totalPages===1 -> không còn nút Trước để quay lại. Chỉ thoát được bằng F5.
       *
       * 🚨 KẸP SÀN TRƯỚC rồi mới so sánh (sửa 2026-08-18). Bản trước so thẳng
       * `page > res.totalPages`, mà backend trả `totalPages = 0` khi tab HẾT VIỆC
       * (`Math.ceil(0/20)`) và `api.ts` chỉ chặn `undefined` bằng `??` nên số 0 đi thẳng
       * vào đây. Ở trang 1: `1 > 0` đúng -> `setPage(Math.max(1,0))` = setPage(1) = ĐÚNG
       * GIÁ TRỊ ĐANG CÓ -> React bail-out, `load` không đổi identity, effect KHÔNG chạy
       * lại -> `return` xảy ra TRƯỚC `setRows` nên bảng GIỮ NGUYÊN dòng cũ.
       *
       * Hậu quả không phải chuyện hiển thị: việc CSKH vừa ghi kết quả vẫn nằm đó kèm nút
       * "Đã gọi được"/"Không liên lạc được" còn sống. Bấm lại là gọi khách lần hai và đẻ
       * thêm một dòng `booking_customer_call_event` (`recordCustomerCall` không idempotent).
       * Và đổi sang một tab rỗng thì 20 dòng của tab CŨ nằm dưới header tab MỚI — đúng thứ
       * mà nhánh `catch` bên dưới cố ý chặn.
       *
       * Đây là trạng thái KẾT THÚC BÌNH THƯỜNG hằng ngày của hàng đợi, không phải ca hiếm.
       */
      const totalPages = Math.max(1, res.totalPages);
      if (page > totalPages) {
        setPage(totalPages);
        return; // effect chạy lại với page đã kẹp
      }
      setRows(res.data);
      setTotalPages(totalPages);
      setTotal(res.total);
      setNowMs(Date.now());
    } catch (err) {
      if (reqId !== reqIdRef.current) return;
      // Dọn bảng: giữ lại 20 dòng của tab TRƯỚC dưới header của tab MỚI là hiện dữ liệu
      // sai kèm nhãn cột sai, tệ hơn hẳn bảng rỗng.
      setRows([]);
      setTotal(0);
      setLoadFailed(true);
      toastApiError(err, 'Không tải được hàng đợi');
    } finally {
      if (reqId === reqIdRef.current) setLoading(false);
    }
  }, [tab, page, me?.id]);

  React.useEffect(() => {
    load();
  }, [load]);

  const loadCounts = React.useCallback(async () => {
    if (!me?.id) return;
    // Cùng chốt chống-đua với `load` ở trên: hai lần đếm chồng nhau (ghi kết quả liên
    // tiếp) thì vòng CŨ về sau sẽ đè số MỚI, badge đứng sai cho tới lần ghi kế tiếp.
    const reqId = ++countsReqRef.current;
    const entries = await Promise.all(
      QUEUE_TAB_ORDER.map(async (t) => {
        try {
          const res = await getBookings({ ...paramsForTab(t, me.id), page: 1, limit: 1 });
          return [t, res.total] as const;
        } catch {
          // Một tab lỗi không được làm hỏng con số của 4 tab kia.
          return [t, undefined] as const;
        }
      }),
    );
    if (reqId !== countsReqRef.current) return;
    setCounts(Object.fromEntries(entries.filter(([, v]) => v !== undefined)));
  }, [me?.id]);

  React.useEffect(() => {
    loadCounts();
  }, [loadCounts]);

  // Danh mục lý do do ops sửa trong Cài đặt — tải một lần, hỏng thì để rỗng chứ không
  // chặn cả màn: ghi cuộc gọi vẫn được vì `reason` không bắt buộc.
  React.useEffect(() => {
    getCustomerCallReasons()
      .then(setReasons)
      .catch(() => setReasons([]));
  }, []);

  const changeTab = (next: QueueTab) => {
    setTab(next);
    setPage(1);
  };

  const record = async (
    booking: Booking,
    status: CustomerCallStatus,
    extra?: { reason?: string; note?: string },
  ) => {
    setBusyId(booking.id);
    try {
      await recordBookingCustomerCall(booking.id, {
        status,
        ...(extra?.reason ? { reason: extra.reason } : {}),
        ...(extra?.note?.trim() ? { note: extra.note.trim() } : {}),
      });
      toast({ title: status === 'CLAIMED' ? 'Đã nhận việc gọi' : 'Đã ghi kết quả gọi' });
      // Tải lại để dòng vừa xử lý rời khỏi tab — đó là tín hiệu "việc đã xong".
      await load();
      // Việc vừa chuyển từ tab này sang tab khác -> con số của CẢ HAI tab đều sai.
      void loadCounts();
    } catch (err) {
      /**
       * 🚨 409 = THUA CUỘC GIÀNH VIỆC, không phải lỗi hệ thống. Backend chốt "nhận việc"
       * bằng update có điều kiện và trả `RES_004` kèm TÊN người đang giữ.
       *
       * Phải nạp lại bảng: người thua đang nhìn một dòng "chưa ai nhận" đã cũ, nếu để
       * nguyên thì họ bấm lại và lại thua, không hiểu vì sao.
       */
      if ((err as { errorCode?: string })?.errorCode === 'RES_004') {
        toast({
          title: 'Việc này vừa có người khác nhận',
          description: (err as { message?: string })?.message,
        });
        await load();
        void loadCounts();
      } else {
        toastApiError(err, 'Không ghi được cuộc gọi');
      }
    } finally {
      setBusyId(null);
    }
  };

  // Chỉ 2 tab này mới có người giữ việc. Ba tab kia lọc `uncalled` nên theo đúng định
  // nghĩa bộ lọc, không dòng nào có người giữ — cột đó sẽ luôn là gạch ngang.
  // Ở "Đang có người giữ" thì cột này là THÔNG TIN CHÍNH: nó trả lời "ai đang ôm việc".
  const showOwnerCol = tab === 'mine' || tab === 'holding';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Hàng đợi CSKH"
        description="Mỗi dòng là MỘT VIỆC gọi khách. Bấm “Nhận gọi” để lấy việc về mình, gọi xong ghi kết quả — việc sẽ tự rời khỏi hàng đợi. Một chuyến cần gọi 2 lần: trước khi đi (xác nhận) và sau khi đi xong (hỏi thăm)."
      />

      <Card className="space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Tabs value={tab} onValueChange={(v) => changeTab(v as QueueTab)}>
            {/* Xuống dòng khi hẹp: 5 tab với nhãn đầy đủ dài ~914px, tràn khỏi
                viewport <1250px và đẩy tab cuối ra ngoài màn. Cùng cách 4 trang
                anh em đang dùng (bookings, driver-penalties, driver-cancel-review). */}
            <TabsList className="h-auto flex-wrap">
              {QUEUE_TAB_ORDER.map((k) => {
                const n = counts[k];
                return (
                  <TabsTrigger key={k} value={k} className="gap-1.5">
                    {QUEUE_TAB_LABEL[k]}
                    {n !== undefined && (
                      <span
                        className={cn(
                          'rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums',
                          n === 0
                            ? 'bg-muted text-muted-foreground'
                            : k === 'overdue'
                              ? 'bg-destructive/15 text-destructive'
                              : 'bg-primary/15 text-primary',
                        )}
                      >
                        {n.toLocaleString('vi-VN')}
                      </span>
                    )}
                  </TabsTrigger>
                );
              })}
            </TabsList>
          </Tabs>
          <div className="text-sm text-muted-foreground">
            {loading ? 'Đang tải…' : total > PAGE_SIZE ? `${total.toLocaleString('vi-VN')} việc` : null}
          </div>
        </div>

        {/* Giải thích tab ĐANG ĐỨNG. Nhãn tab một mình không nói được gọi để LÀM GÌ, và
            người mới không đoán được vì sao việc vừa nhận lại biến mất khỏi tab hiện tại. */}
        <p className="border-l-2 border-muted-foreground/30 pl-3 text-sm text-muted-foreground">
          {QUEUE_TAB_HINT[tab]}
        </p>

        {isCompactPhone ? (
          authLoading || loading ? (
            <div className="flex h-24 items-center justify-center">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : rows.length === 0 ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              {loadFailed
                ? 'Không tải được danh sách — xem thông báo lỗi rồi thử lại.'
                : 'Không còn việc nào trong tab này.'}
            </div>
          ) : (
            <div className="space-y-2.5" data-testid="crm-queue-mobile-list">
              {rows.map((b) => {
                const isBefore = rowIsBeforePhase(b);
                const owner = isBefore ? b.callBeforeBy : b.callAfterBy;
                const claimed = (isBefore ? b.callBeforeStatus : b.callAfterStatus) === 'CLAIMED';
                const busy = busyId === b.id;
                const since = waitedSince(b);
                const tone = waitTone(since, nowMs);
                const journey =
                  provincePairLabel(b.pickupProvinceCode, b.dropoffProvinceCode, provinceNames) ||
                  b.route?.name ||
                  '—';
                return (
                  <div key={b.id} className="space-y-2.5 rounded-lg border bg-card p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate font-medium">{b.customer?.fullName || '—'}</p>
                        {b.customer?.phone ? (
                          <a
                            href={`tel:${b.customer.phone}`}
                            className="inline-flex min-h-8 items-center py-1 text-sm font-medium text-primary hover:underline"
                          >
                            {b.customer.phone}
                          </a>
                        ) : (
                          <p className="text-xs text-muted-foreground">—</p>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span
                          className={cn(
                            'rounded-md bg-muted px-2 py-0.5 text-xs tabular-nums',
                            tone === 'danger' && 'bg-destructive/15 font-semibold text-destructive',
                            tone === 'warn' &&
                              'bg-amber-100 font-medium text-amber-700 dark:bg-amber-950/40 dark:text-amber-400',
                          )}
                        >
                          {formatWaited(since, nowMs)}
                        </span>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8"
                          onClick={() => setDetailId(b.id)}
                          aria-label="Xem chi tiết chuyến"
                        >
                          <Eye className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                    <div className="space-y-1 text-xs text-muted-foreground">
                      <p className="text-sm text-foreground">{journey}</p>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span>{formatVnDateTime(isBefore ? b.scheduledTime : b.completedAt)}</span>
                        {showOwnerCol && owner?.fullName && (
                          <Badge variant="secondary" className="text-[11px]">
                            {owner.fullName}
                          </Badge>
                        )}
                      </div>
                    </div>
                    {!claimed ? (
                      <Button
                        size="sm"
                        className="w-full"
                        disabled={busy}
                        onClick={() => record(b, 'CLAIMED')}
                      >
                        {busy ? (
                          <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <PhoneIncoming className="mr-1.5 h-3.5 w-3.5" />
                        )}
                        Nhận gọi
                      </Button>
                    ) : (
                      <div className="grid grid-cols-1 gap-2 min-[380px]:grid-cols-2">
                        <ResultButton
                          label="Đã gọi được"
                          className="w-full"
                          icon={<PhoneCall className="mr-1.5 h-3.5 w-3.5" />}
                          reasons={reasons}
                          disabled={busy}
                          onSubmit={(reason, note) => record(b, 'CALLED', { reason, note })}
                        />
                        <ResultButton
                          label="Không liên lạc được"
                          variant="outline"
                          className="w-full"
                          icon={<PhoneOff className="mr-1.5 h-3.5 w-3.5" />}
                          reasons={reasons}
                          disabled={busy}
                          onSubmit={(reason, note) => record(b, 'UNREACHED', { reason, note })}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )
        ) : (
          <Table stackBelow="xl">
            <TableHeader>
              <TableRow>
                <TableHead>Khách</TableHead>
                <TableHead>Hành trình</TableHead>
                <TableHead>Giờ đón / hoàn thành</TableHead>
                <TableHead>Đã chờ</TableHead>
                {showOwnerCol && <TableHead>Người giữ việc</TableHead>}
                <TableHead className={cn(STICKY_ACTION_HEAD_CLASS, 'text-right')}>Thao tác</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {authLoading || loading ? (
                <TableRow>
                  <TableCell colSpan={BASE_COLS + (showOwnerCol ? 1 : 0)} className="h-24 text-center">
                    <Loader2 className="mx-auto h-5 w-5 animate-spin text-muted-foreground" />
                  </TableCell>
                </TableRow>
              ) : rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={BASE_COLS + (showOwnerCol ? 1 : 0)} className="h-24 text-center text-muted-foreground">
                    {loadFailed
                      ? 'Không tải được danh sách — xem thông báo lỗi rồi thử lại.'
                      : 'Không còn việc nào trong tab này.'}
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((b) => {
                  // Pha theo DÒNG, không theo tab — tab "Việc của tôi" chứa lẫn cả hai pha.
                  const isBefore = rowIsBeforePhase(b);
                  const owner = isBefore ? b.callBeforeBy : b.callAfterBy;
                  const claimed = (isBefore ? b.callBeforeStatus : b.callAfterStatus) === 'CLAIMED';
                  const busy = busyId === b.id;
                  return (
                    <TableRow key={b.id}>
                      <TableCell data-card="header">
                        <p className="font-medium">{b.customer?.fullName || '—'}</p>
                        <p className="text-xs text-muted-foreground">{b.customer?.phone || '—'}</p>
                      </TableCell>
                      {/* Cặp tỉnh đón → trả (chuyến mới không còn tuyến); chuyến LỊCH SỬ chưa có
                          mã tỉnh mới rơi về tên tuyến cũ. */}
                      <TableCell data-label="Hành trình" data-card="wide" className="text-sm">
                        {provincePairLabel(b.pickupProvinceCode, b.dropoffProvinceCode, provinceNames) || b.route?.name || '—'}
                      </TableCell>
                      <TableCell data-label="Giờ đón / hoàn thành" className="whitespace-nowrap text-sm">
                        {formatVnDateTime(isBefore ? b.scheduledTime : b.completedAt)}
                      </TableCell>
                      <TableCell data-label="Đã chờ" className="whitespace-nowrap text-sm">
                        {(() => {
                          const since = waitedSince(b);
                          const tone = waitTone(since, nowMs);
                          return (
                            <span
                              className={cn(
                                'tabular-nums',
                                tone === 'danger' && 'font-semibold text-destructive',
                                tone === 'warn' && 'font-medium text-amber-600 dark:text-amber-500',
                              )}
                            >
                              {formatWaited(since, nowMs)}
                            </span>
                          );
                        })()}
                      </TableCell>
                      {showOwnerCol && (
                        <TableCell data-label="Người giữ việc" className="whitespace-nowrap text-sm">
                          {owner?.fullName ? (
                            <Badge variant="secondary">{owner.fullName}</Badge>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                      )}
                      <TableCell data-card="actions" className={cn(STICKY_ACTION_CELL_CLASS, 'text-right whitespace-nowrap')}>
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          {!claimed && (
                            <Button size="sm" disabled={busy} onClick={() => record(b, 'CLAIMED')}>
                              {busy ? (
                                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <PhoneIncoming className="mr-1.5 h-3.5 w-3.5" />
                              )}
                              Nhận gọi
                            </Button>
                          )}
                          {claimed && (
                            <>
                              <ResultButton
                                label="Đã gọi được"
                                icon={<PhoneCall className="mr-1.5 h-3.5 w-3.5" />}
                                reasons={reasons}
                                disabled={busy}
                                onSubmit={(reason, note) => record(b, 'CALLED', { reason, note })}
                              />
                              <ResultButton
                                label="Không liên lạc được"
                                variant="outline"
                                icon={<PhoneOff className="mr-1.5 h-3.5 w-3.5" />}
                                reasons={reasons}
                                disabled={busy}
                                onSubmit={(reason, note) => record(b, 'UNREACHED', { reason, note })}
                              />
                            </>
                          )}
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8"
                            onClick={() => setDetailId(b.id)}
                            aria-label="Xem chi tiết chuyến"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        )}

        {(totalPages > 1 || page > 1) && (
          <div className="flex items-center justify-end gap-2">
            <span className="text-sm text-muted-foreground">
              Trang {page}/{totalPages}
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Trước
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => p + 1)}
            >
              Sau
            </Button>
          </div>
        )}
      </Card>

      {detailId && (
        <BookingDetail
          bookingId={detailId}
          onClose={() => setDetailId(null)}
          // Ghi từ dialog cũng làm việc rời tab -> số trên nhãn tab phải nạp lại.
          // Chỉ gọi `load` là badge đứng số cũ tới khi F5.
          onCallRecorded={() => {
            void load();
            void loadCounts();
          }}
          onReopened={() => {
            void load();
            void loadCounts();
          }}
        />
      )}
    </div>
  );
}

/**
 * Nút ghi kết quả gọi + popover chọn lý do và ghi chú. Cả hai KHÔNG bắt buộc — bắt
 * buộc lý do sẽ khiến CSKH chọn bừa cho xong, dữ liệu thống kê thành rác.
 */
function ResultButton({
  label,
  icon,
  reasons,
  disabled,
  variant = 'default',
  className,
  onSubmit,
}: {
  label: string;
  icon: React.ReactNode;
  reasons: string[];
  disabled?: boolean;
  variant?: 'default' | 'outline';
  className?: string;
  onSubmit: (reason?: string, note?: string) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [reason, setReason] = React.useState<string>('');
  const [note, setNote] = React.useState('');

  const submit = () => {
    onSubmit(reason || undefined, note || undefined);
    setOpen(false);
    setReason('');
    setNote('');
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button size="sm" variant={variant} className={className} disabled={disabled}>
          {icon}
          {label}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 space-y-3">
        <div className="space-y-1.5">
          <Label className="text-xs">Lý do (tuỳ chọn)</Label>
          <Select value={reason} onValueChange={setReason}>
            <SelectTrigger>
              <SelectValue placeholder="Chọn lý do" />
            </SelectTrigger>
            <SelectContent>
              {reasons.map((r) => (
                <SelectItem key={r} value={r}>
                  {r}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">Ghi chú nội bộ (tuỳ chọn)</Label>
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ghi chú…" />
        </div>
        <Button size="sm" className="w-full" onClick={submit}>
          Lưu {label.toLowerCase()}
        </Button>
      </PopoverContent>
    </Popover>
  );
}
