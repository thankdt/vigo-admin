'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { TripAgreementDialog } from '../../components/trip-agreement-dialog';
import { AddressAutocomplete } from '@/app/(app)/bookings/components/address-autocomplete';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import {
  createDriverReturnTrip,
  estimateTripPrice,
  getAgentMe,
  downloadBookingContractPdf,
  type AgentMe,
  type DriverReturnTripResult,
  type RetailPassengerInput,
} from '@/lib/api';
import {
  Car,
  CheckCircle2,
  AlertCircle,
  Loader2,
  MapPin,
  Phone,
  User,
  Users,
  Minus,
  Plus,
  DollarSign,
  Receipt,
  RotateCcw,
  Navigation,
  Share2,
  Home,
  Download,
  Trash2,
  FileText,
  Split,
  UserPlus,
  Copy,
  Info,
  ChevronRight,
  X,
} from 'lucide-react';

interface AddressPoint {
  address: string;
  lat: number;
  long: number;
}

const emptyPoint = (): AddressPoint => ({ address: '', lat: 0, long: 0 });
const fmtVnd = (n: number | null | undefined) => (n == null ? '—' : `${n.toLocaleString('vi-VN')}₫`);

const getReturnTripFloorPrice = (count: number) => {
  const c = Math.max(1, count);
  const capped = Math.min(3, c);
  return capped <= 1 ? 150_000 : capped * 100_000;
};

/** Mốc cuối áp dụng thuế GTGT giảm 8% theo NQ 204/2025/QH15 (từ 01/01/2027 về 10%). */
const VAT8_LAST_DATE_VN = '2026-12-31';

const getCurrentStatutoryVatPercent = (now: Date = new Date()): number => {
  const vnDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  return vnDate <= VAT8_LAST_DATE_VN ? 8 : 10;
};

/**
 * Tính toán các khoản khấu trừ tài khoản và thu nhập thực nhận cho chuyến tự đặt:
 * - Giá cước khách trả (totalPriceInclVat) đã bao gồm VAT (8% đến hết 31/12/2026, 10% từ 01/01/2027).
 * - Giá trước VAT: priceBeforeVat = Math.round(totalPriceInclVat / (1 + vatPercent / 100))
 * - Thuế VAT: vatAmount = totalPriceInclVat - priceBeforeVat
 * - Phí sàn (10%): platformFee = Math.round(priceBeforeVat * 0.1)
 * - Thuế TNCN (1.5%): pitAmount = Math.round((priceBeforeVat - platformFee) * 0.015)
 * - Thuế khấu trừ (VAT + TNCN): taxTotal = vatAmount + pitAmount
 * - Tổng khấu trừ tài khoản: totalDeduction = platformFee + taxTotal
 * - Thu nhập thực nhận của tài xế: driverEarnings = totalPriceInclVat - totalDeduction
 */
const calculateReturnTripEarnings = (
  totalPriceInclVat: number,
  vatPercent: number = getCurrentStatutoryVatPercent(),
) => {
  if (!totalPriceInclVat || totalPriceInclVat <= 0) {
    return {
      vatPercent,
      priceBeforeVat: 0,
      vatAmount: 0,
      platformFee: 0,
      pitAmount: 0,
      taxTotal: 0,
      totalDeduction: 0,
      driverEarnings: 0,
    };
  }

  const finalPrice = Math.round(totalPriceInclVat);
  const vatRate = vatPercent / 100;
  const priceBeforeVat = Math.round(finalPrice / (1 + vatRate));
  const vatAmount = finalPrice - priceBeforeVat;
  const platformFee = Math.round(priceBeforeVat * 0.1);
  const taxableEarnings = Math.max(0, priceBeforeVat - platformFee);
  const pitAmount = Math.round(taxableEarnings * 0.015);
  const taxTotal = vatAmount + pitAmount;
  const totalDeduction = platformFee + taxTotal;
  const driverEarnings = Math.max(0, finalPrice - totalDeduction);

  return {
    vatPercent,
    finalPrice,
    priceBeforeVat,
    vatAmount,
    platformFee,
    pitAmount,
    taxTotal,
    totalDeduction,
    driverEarnings,
  };
};

interface RetailPassengerItem {
  id: string;
  name: string;
  phone: string;
  pickup: AddressPoint;
  dropoff: AddressPoint;
  minPrice: number | null;
  distanceKm: number | null;
  isEstimating: boolean;
  needVat: boolean;
  companyName: string;
  taxCode: string;
  companyAddress: string;
  invoiceEmail: string;
}

const createInitialRetailPassenger = (): RetailPassengerItem => ({
  id: Math.random().toString(36).substring(2, 9),
  name: '',
  phone: '',
  pickup: emptyPoint(),
  dropoff: emptyPoint(),
  minPrice: null,
  distanceKm: null,
  isEstimating: false,
  needVat: false,
  companyName: '',
  taxCode: '',
  companyAddress: '',
  invoiceEmail: '',
});

export default function ReturnTripPage() {
  const router = useRouter();
  const { toast } = useToast();

  const [tripMode, setTripMode] = React.useState<'GROUP' | 'RETAIL'>('RETAIL');
  const [me, setMe] = React.useState<AgentMe | null>(null);
  const [driverPhone, setDriverPhone] = React.useState('');
  const [isEditingDriverPhone, setIsEditingDriverPhone] = React.useState(false);
  const [isAgreementOpen, setIsAgreementOpen] = React.useState(true);

  // ── GROUP MODE STATES ────────────────────────────────────────────────
  const [customerPhone, setCustomerPhone] = React.useState('');
  const [customerName, setCustomerName] = React.useState('');
  const [requestedSeats, setRequestedSeats] = React.useState<number>(1);
  const [companionNames, setCompanionNames] = React.useState<string[]>([]);
  const [note, setNote] = React.useState('');
  const [pickup, setPickup] = React.useState<AddressPoint>(emptyPoint());
  const [dropoff, setDropoff] = React.useState<AddressPoint>(emptyPoint());
  const [isEstimatingGroup, setIsEstimatingGroup] = React.useState(false);
  const [groupDistanceKm, setGroupDistanceKm] = React.useState<number | null>(null);
  const [groupCustomPriceStr, setGroupCustomPriceStr] = React.useState('');
  const [groupNeedVat, setGroupNeedVat] = React.useState(false);
  const [groupCompanyName, setGroupCompanyName] = React.useState('');
  const [groupTaxCode, setGroupTaxCode] = React.useState('');
  const [groupCompanyAddress, setGroupCompanyAddress] = React.useState('');
  const [groupInvoiceEmail, setGroupInvoiceEmail] = React.useState('');

  // ── RETAIL MODE STATES ───────────────────────────────────────────────
  const [retailPassengers, setRetailPassengers] = React.useState<RetailPassengerItem[]>([
    createInitialRetailPassenger(),
  ]);
  const [retailNote, setRetailNote] = React.useState('');
  const [retailTotalPriceStr, setRetailTotalPriceStr] = React.useState(() =>
    getReturnTripFloorPrice(1).toString(),
  );
  // Ghi nhận tài xế đã tự sửa / xoá ô giá cước để effect auto-prefill không ghi đè lại giá sàn.
  const retailPriceTouchedRef = React.useRef(false);

  // ── SUBMISSION & RESULT STATES ───────────────────────────────────────
  const [submitting, setSubmitting] = React.useState(false);
  const [createdBooking, setCreatedBooking] = React.useState<DriverReturnTripResult | null>(null);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [downloadingContractIndex, setDownloadingContractIndex] = React.useState<number | 'all' | null>(null);

  // Load current agent/driver
  React.useEffect(() => {
    getAgentMe()
      .then((m) => {
        setMe(m);
        if (m?.phone) {
          setDriverPhone(m.phone);
        }
      })
      .catch((err) => {
        console.error('Failed to load agent info:', err);
      });
  }, []);

  // Update companion names array size when requestedSeats changes (Group Mode)
  React.useEffect(() => {
    if (requestedSeats <= 1) {
      setCompanionNames([]);
    } else {
      setCompanionNames((prev) => {
        const next = [...prev];
        while (next.length < requestedSeats - 1) next.push('');
        return next.slice(0, requestedSeats - 1);
      });
    }
  }, [requestedSeats]);

  // Recalculate distance for Group mode
  React.useEffect(() => {
    if (!pickup.lat || !pickup.long || !dropoff.lat || !dropoff.long) {
      setGroupDistanceKm(null);
      return;
    }

    let active = true;
    setIsEstimatingGroup(true);
    setErrorMessage(null);

    estimateTripPrice({
      pickup: { address: pickup.address, lat: pickup.lat, long: pickup.long },
      dropoff: { address: dropoff.address, lat: dropoff.lat, long: dropoff.long },
      serviceType: 'CARPOOL',
      requestedSeats: 1,
    })
      .then((res) => {
        if (!active) return;
        setGroupDistanceKm(res.distanceKm ?? null);
      })
      .catch((err) => {
        if (!active) return;
        console.error('Failed to estimate return trip distance:', err);
      })
      .finally(() => {
        if (active) setIsEstimatingGroup(false);
      });

    return () => {
      active = false;
    };
  }, [pickup.lat, pickup.long, dropoff.lat, dropoff.long, pickup.address, dropoff.address]);

  // Sàn tối thiểu Group mode: 1 người 150k, 2 người 200k, từ 3 người 300k (tối đa tính 3 người)
  const groupMinPrice = getReturnTripFloorPrice(requestedSeats || 1);
  const groupCustomPrice = Number(groupCustomPriceStr.replace(/\D/g, '')) || 0;
  const isGroupPriceBelowFloor =
    groupCustomPrice <= 0 || groupCustomPrice < groupMinPrice;

  // Sàn tối thiểu Retail mode: 1 người 150k, 2 người 200k, từ 3 người 300k (tối đa tính 3 người)
  const retailFloorPrice = getReturnTripFloorPrice(retailPassengers.length);
  const retailCustomPriceTotal = Number(retailTotalPriceStr.replace(/\D/g, '')) || 0;
  const isRetailPriceBelowFloor =
    retailCustomPriceTotal <= 0 || retailCustomPriceTotal < retailFloorPrice;

  // Auto-prefill giá sàn khi số khách lẻ thay đổi và tài xế CHƯA tự sửa/xoá ô giá.
  // Không đưa `retailTotalPriceStr` vào deps để tránh vừa xoá trắng ô giá là bị điền lại ngay.
  React.useEffect(() => {
    if (retailFloorPrice > 0 && !retailPriceTouchedRef.current) {
      setRetailTotalPriceStr(retailFloorPrice.toString());
    }
  }, [retailFloorPrice]);

  // Nếu con trỏ đang đứng ngay sau dấu '.' phân cách nghìn (vd "150.|000") và bấm Backspace,
  // trình duyệt chỉ xoá dấu '.' → chuỗi số vẫn nguyên "150000" nên tưởng bị kẹt. Xoá chữ số đứng
  // ngay trước dấu '.' đó để thao tác Backspace tự nhiên trên cả mobile WebView lẫn desktop.
  const handleFormattedPriceKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    setValue: (nextRaw: string) => void,
    onTouch?: () => void,
  ) => {
    if (e.key !== 'Backspace') return;
    const input = e.currentTarget;
    const start = input.selectionStart;
    const end = input.selectionEnd;
    if (start == null || end == null || start !== end || start <= 0) return;
    const displayed = input.value;
    if (/\d/.test(displayed[start - 1])) return;

    // Tìm chữ số gần nhất bên trái ký tự phân cách để xoá nó.
    let digitPos = start - 1;
    while (digitPos >= 0 && !/\d/.test(displayed[digitPos])) {
      digitPos -= 1;
    }
    if (digitPos < 0) return;
    e.preventDefault();
    const nextDisplayed = displayed.slice(0, digitPos) + displayed.slice(digitPos + 1);
    onTouch?.();
    setValue(nextDisplayed.replace(/\D/g, ''));
  };

  const updateRetailPassenger = (index: number, updates: Partial<RetailPassengerItem>) => {
    setRetailPassengers((prev) => {
      const next = [...prev];
      if (index >= 0 && index < next.length) {
        next[index] = { ...next[index], ...updates };
      }
      return next;
    });
  };

  const addRetailPassenger = () => {
    if (retailPassengers.length >= 7) {
      toast({
        variant: 'destructive',
        title: 'Đạt giới hạn',
        description: 'Tối đa 7 khách lẻ trong một chuyến xe.',
      });
      return;
    }
    setRetailPassengers((prev) => [...prev, createInitialRetailPassenger()]);
  };

  const removeRetailPassenger = (index: number) => {
    if (retailPassengers.length <= 1) return;
    setRetailPassengers((prev) => prev.filter((_, i) => i !== index));
  };

  // ── Form Submissions ────────────────────────────────────────────────
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (tripMode === 'GROUP') {
      // Validate Group Mode
      if (!customerPhone.trim()) {
        setErrorMessage('Vui lòng nhập số điện thoại khách hàng.');
        return;
      }
      if (!pickup.lat || !pickup.long || !pickup.address) {
        setErrorMessage('Vui lòng chọn điểm đón hợp lệ từ gợi ý tìm kiếm.');
        return;
      }
      if (!dropoff.lat || !dropoff.long || !dropoff.address) {
        setErrorMessage('Vui lòng chọn điểm trả hợp lệ từ gợi ý tìm kiếm.');
        return;
      }
      if (!groupCustomPrice || groupCustomPrice <= 0) {
        setErrorMessage(
          `Vui lòng nhập giá cước cho chuyến đi (tối thiểu ${fmtVnd(groupMinPrice)}).`,
        );
        return;
      }
      if (groupCustomPrice < groupMinPrice) {
        setErrorMessage(
          `Giá cước chuyến đi (${fmtVnd(groupCustomPrice)}) không đủ giá trị tối thiểu (${fmtVnd(groupMinPrice)}).`,
        );
        return;
      }
      if (groupNeedVat) {
        if (!groupCompanyName.trim() || !groupTaxCode.trim() || !groupCompanyAddress.trim()) {
          setErrorMessage('Vui lòng điền đầy đủ Tên công ty, MST và Địa chỉ công ty để xuất hoá đơn.');
          return;
        }
      }

      const cleanedCompanions = companionNames.map((n) => n.trim()).filter((n) => n.length > 0);
      const primaryTrimmed = customerName.trim();
      const allPassengerNames =
        primaryTrimmed || cleanedCompanions.length > 0
          ? [primaryTrimmed, ...cleanedCompanions]
          : [];

      setSubmitting(true);
      try {
        const res = await createDriverReturnTrip({
          tripMode: 'GROUP',
          customerPhone: customerPhone.trim(),
          customerName: customerName.trim() || undefined,
          pickupAddress: pickup,
          dropoffAddress: dropoff,
          customPrice: groupCustomPrice,
          requestedSeats,
          passengerNames: allPassengerNames.length > 0 ? allPassengerNames : undefined,
          driverPhone: driverPhone.trim() || undefined,
          note: note.trim() || undefined,
          vatInfo: groupNeedVat
            ? {
                companyName: groupCompanyName.trim(),
                taxCode: groupTaxCode.trim(),
                companyAddress: groupCompanyAddress.trim(),
                invoiceEmail: groupInvoiceEmail.trim() || undefined,
              }
            : undefined,
        });

        setCreatedBooking(res);
        toast({
          title: 'Tự đặt chuyến thành công!',
          description: `Chuyến xe #${res.code || res.id.slice(0, 8).toUpperCase()} đã được nhận thành công.`,
        });

        if (typeof window !== 'undefined') {
          try {
            const w = window as any;
            if (w.VigoApp?.postMessage) {
              w.VigoApp.postMessage('return-trip-created');
            }
          } catch (_) {}
        }
      } catch (err: any) {
        console.error('Error creating group return trip:', err);
        setErrorMessage(err.message || 'Không thể tự đặt chuyến. Vui lòng thử lại.');
        toast({
          variant: 'destructive',
          title: 'Tạo chuyến thất bại',
          description: err.message || 'Vui lòng kiểm tra lại thông tin.',
        });
      } finally {
        setSubmitting(false);
      }
    } else {
      // Validate Retail Mode
      if (retailPassengers.length === 0) {
        setErrorMessage('Vui lòng thêm ít nhất một khách lẻ.');
        return;
      }

      for (let i = 0; i < retailPassengers.length; i++) {
        const p = retailPassengers[i];
        if (!p.phone.trim()) {
          setErrorMessage(`Khách lẻ #${i + 1} chưa có số điện thoại.`);
          return;
        }
        if (!p.pickup.lat || !p.pickup.long || !p.pickup.address) {
          setErrorMessage(`Khách lẻ #${i + 1} chưa chọn điểm đón hợp lệ từ gợi ý.`);
          return;
        }
        if (!p.dropoff.lat || !p.dropoff.long || !p.dropoff.address) {
          setErrorMessage(`Khách lẻ #${i + 1} chưa chọn điểm trả hợp lệ từ gợi ý.`);
          return;
        }

        if (p.needVat) {
          if (!p.companyName.trim() || !p.taxCode.trim() || !p.companyAddress.trim()) {
            setErrorMessage(`Khách lẻ #${i + 1}: Vui lòng điền đầy đủ Tên công ty, MST và Địa chỉ công ty để xuất hoá đơn.`);
            return;
          }
        }
      }

      if (retailCustomPriceTotal <= 0) {
        setErrorMessage(
          `Vui lòng nhập giá cước cho chuyến đi (tối thiểu ${fmtVnd(retailFloorPrice)}).`,
        );
        return;
      }

      if (retailCustomPriceTotal < retailFloorPrice) {
        setErrorMessage(
          `Giá cước chuyến đi (${fmtVnd(retailCustomPriceTotal)}) không đủ giá trị tối thiểu (${fmtVnd(retailFloorPrice)}).`,
        );
        return;
      }

      const count = retailPassengers.length;
      const basePerPassenger = Math.floor(retailCustomPriceTotal / count / 1000) * 1000;
      let allocatedTotal = 0;

      const retailPassengersPayload: RetailPassengerInput[] = retailPassengers.map((p, idx) => {
        let pPrice = basePerPassenger;
        if (idx === count - 1) {
          pPrice = retailCustomPriceTotal - allocatedTotal;
        } else {
          allocatedTotal += basePerPassenger;
        }

        return {
          name: p.name.trim() || undefined,
          phone: p.phone.trim(),
          pickupAddress: p.pickup,
          dropoffAddress: p.dropoff,
          seats: 1,
          price: pPrice,
          minPrice: p.minPrice ?? undefined,
          needVat: p.needVat,
          vatInfo: p.needVat
            ? {
                companyName: p.companyName.trim(),
                taxCode: p.taxCode.trim(),
                companyAddress: p.companyAddress.trim(),
                invoiceEmail: p.invoiceEmail.trim() || undefined,
              }
            : undefined,
        };
      });

      setSubmitting(true);
      try {
        const res = await createDriverReturnTrip({
          tripMode: 'RETAIL',
          customPrice: retailCustomPriceTotal,
          driverPhone: driverPhone.trim() || undefined,
          note: retailNote.trim() || undefined,
          retailPassengers: retailPassengersPayload,
        });

        setCreatedBooking(res);
        const codes = res.createdBookings
          ?.map((b) => b.code || b.id.slice(0, 8).toUpperCase())
          .filter(Boolean);
        const codesStr =
          codes && codes.length > 0
            ? codes.map((c) => `#${c}`).join(', ')
            : `#${res.code || res.id.slice(0, 8).toUpperCase()}`;
        toast({
          title: 'Tự đặt chuyến thành công!',
          description: `Đã tạo ${res.createdBookings?.length || retailPassengers.length} chuyến xe lẻ riêng biệt (${codesStr}) cho tài xế.`,
        });

        if (typeof window !== 'undefined') {
          try {
            const w = window as any;
            if (w.VigoApp?.postMessage) {
              w.VigoApp.postMessage('return-trip-created');
            }
          } catch (_) {}
        }
      } catch (err: any) {
        console.error('Error creating retail return trip:', err);
        setErrorMessage(err.message || 'Không thể tự đặt chuyến khách lẻ. Vui lòng thử lại.');
        toast({
          variant: 'destructive',
          title: 'Tạo chuyến thất bại',
          description: err.message || 'Vui lòng kiểm tra lại thông tin.',
        });
      } finally {
        setSubmitting(false);
      }
    }
  };

  const handleDownloadContract = async (bookingId: string, passengerIndex?: number) => {
    try {
      setDownloadingContractIndex(passengerIndex !== undefined ? passengerIndex : 'all');
      await downloadBookingContractPdf(bookingId, passengerIndex);
      toast({
        title: 'Tải hợp đồng thành công',
        description:
          passengerIndex !== undefined
            ? `Hợp đồng khách lẻ #${passengerIndex + 1} đã được tải về.`
            : 'Hợp đồng điện tử đã được tải về.',
      });
    } catch (err: any) {
      console.error('Download contract failed:', err);
      toast({
        variant: 'destructive',
        title: 'Lỗi tải hợp đồng',
        description: err.message || 'Không thể tải hợp đồng lúc này.',
      });
    } finally {
      setDownloadingContractIndex(null);
    }
  };

  const handleDownloadAllRetailContracts = async () => {
    const list = createdBooking?.retailPassengers || [];
    setDownloadingContractIndex('all');
    try {
      for (let i = 0; i < list.length; i++) {
        const bId = list[i].bookingId || createdBooking?.id;
        if (bId) {
          await downloadBookingContractPdf(bId);
        }
      }
      toast({
        title: 'Tải hợp đồng thành công',
        description: `Đã tải toàn bộ ${list.length} hợp đồng điện tử của các chuyến lẻ.`,
      });
    } catch (err: any) {
      console.error('Download all contracts failed:', err);
      toast({
        variant: 'destructive',
        title: 'Lỗi tải hợp đồng',
        description: err.message || 'Không thể tải đủ hợp đồng lúc này.',
      });
    } finally {
      setDownloadingContractIndex(null);
    }
  };

  const handleResetForm = () => {
    setCreatedBooking(null);
    setErrorMessage(null);
    setCustomerPhone('');
    setCustomerName('');
    setRequestedSeats(1);
    setCompanionNames([]);
    setNote('');
    setPickup(emptyPoint());
    setDropoff(emptyPoint());
    setGroupDistanceKm(null);
    setGroupCustomPriceStr('');
    setGroupNeedVat(false);
    setGroupCompanyName('');
    setGroupTaxCode('');
    setGroupCompanyAddress('');
    setGroupInvoiceEmail('');

    setRetailPassengers([createInitialRetailPassenger()]);
    setRetailNote('');
    retailPriceTouchedRef.current = false;
    setRetailTotalPriceStr(getReturnTripFloorPrice(1).toString());
  };

  // ── SUCCESS VIEW ─────────────────────────────────────────────────────
  if (createdBooking) {
    const isRetailTrip =
      createdBooking.tripMode === 'RETAIL' ||
      (Array.isArray(createdBooking.retailPassengers) && createdBooking.retailPassengers.length > 0);

    const tripCodes =
      isRetailTrip && createdBooking.createdBookings && createdBooking.createdBookings.length > 0
        ? createdBooking.createdBookings
            .map((b) => b.code || b.id.slice(0, 8).toUpperCase())
            .join(', ')
        : (createdBooking.code || createdBooking.id.slice(0, 8).toUpperCase());

    return (
      <div className="max-w-2xl mx-auto space-y-6">
        <Card className="border-green-500/30 bg-green-500/5 shadow-md">
          <CardHeader className="text-center pb-2">
            <div className="mx-auto mb-2 flex h-14 w-14 items-center justify-center rounded-full bg-green-100 text-green-600 dark:bg-green-950/50 dark:text-green-400">
              <CheckCircle2 className="h-8 w-8" />
            </div>
            <CardTitle className="text-2xl font-bold text-green-700 dark:text-green-400">
              Tự đặt chuyến thành công!
            </CardTitle>
            <CardDescription className="text-sm">
              {isRetailTrip
                ? `Đã tạo ${createdBooking.createdBookings?.length || createdBooking.retailPassengers?.length} chuyến xe lẻ riêng biệt và gán trực tiếp cho tài xế.`
                : 'Chuyến xe đã được tự động nhận và xếp cho tài xế.'}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 pt-2">
            <div className="rounded-lg border bg-card p-4 space-y-3 text-sm">
              <div className="flex justify-between items-center border-b pb-2">
                <span className="text-muted-foreground">
                  {isRetailTrip ? 'Mã các chuyến lẻ:' : 'Mã chuyến đi:'}
                </span>
                <span className="font-mono font-bold text-base text-primary">
                  {tripCodes}
                </span>
              </div>
              <div className="flex justify-between items-center border-b pb-2">
                <span className="text-muted-foreground">Hình thức:</span>
                <Badge variant={isRetailTrip ? 'secondary' : 'outline'} className="font-medium">
                  {isRetailTrip
                    ? `Khách lẻ (${createdBooking.createdBookings?.length || createdBooking.retailPassengers?.length} chuyến lẻ riêng biệt)`
                    : 'Bao xe'}
                </Badge>
              </div>
              <div className="flex justify-between items-center border-b pb-2">
                <span className="text-muted-foreground">Trạng thái:</span>
                <Badge className="bg-emerald-600 hover:bg-emerald-700">Đã nhận (ACCEPTED)</Badge>
              </div>
              <div className="flex justify-between items-center border-b pb-2">
                <span className="text-muted-foreground">Tổng giá cước:</span>
                <span className="font-bold text-lg text-emerald-600">
                  {fmtVnd(createdBooking.price)}
                </span>
              </div>
              <div className="flex justify-between items-center border-b pb-2">
                <span className="text-muted-foreground">Hình thức thanh toán:</span>
                <Badge variant="outline" className="font-normal">Tiền mặt (CASH)</Badge>
              </div>

              {/* GROUP TRIP SUMMARY */}
              {!isRetailTrip && (
                <>
                  <div className="flex justify-between items-center border-b pb-2">
                    <span className="text-muted-foreground">Khách hàng:</span>
                    <span className="font-medium">
                      {createdBooking.customerName || 'Khách vãng lai'} ({createdBooking.customerPhone || customerPhone})
                    </span>
                  </div>
                  <div className="flex justify-between items-center border-b pb-2">
                    <span className="text-muted-foreground">Số lượng khách / Ghế:</span>
                    <Badge variant="secondary" className="font-semibold">
                      {createdBooking.requestedSeats || requestedSeats} ghế
                    </Badge>
                  </div>
                  <div className="space-y-2 pt-1 border-b pb-2">
                    <div className="flex items-start gap-2">
                      <MapPin className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                      <div>
                        <div className="text-xs text-muted-foreground">Điểm đón:</div>
                        <div className="font-medium text-xs">{createdBooking.pickupAddress?.address || pickup.address}</div>
                      </div>
                    </div>
                    <div className="flex items-start gap-2">
                      <Navigation className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                      <div>
                        <div className="text-xs text-muted-foreground">Điểm trả:</div>
                        <div className="font-medium text-xs">{createdBooking.dropoffAddress?.address || dropoff.address}</div>
                      </div>
                    </div>
                  </div>

                  {createdBooking.vatInfo ? (
                    <div className="rounded-md bg-muted/50 p-2.5 text-xs space-y-1">
                      <div className="font-semibold flex items-center gap-1">
                        <Receipt className="h-3.5 w-3.5 text-primary" /> Hoá đơn VAT gộp:
                      </div>
                      <div>Công ty: {createdBooking.vatInfo.companyName}</div>
                      <div>MST: {createdBooking.vatInfo.taxCode}</div>
                      {createdBooking.vatInfo.invoiceEmail && <div>Email: {createdBooking.vatInfo.invoiceEmail}</div>}
                    </div>
                  ) : (
                    <div className="rounded-md bg-muted/30 p-2 text-xs text-muted-foreground border flex items-center justify-between">
                      <span className="flex items-center gap-1.5">
                        <Receipt className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                        <span>Hoá đơn VAT:</span>
                      </span>
                      <Badge variant="outline" className="text-[11px] font-normal">Xuất dạng Khách lẻ</Badge>
                    </div>
                  )}

                  <div className="pt-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleDownloadContract(createdBooking.id)}
                      disabled={downloadingContractIndex === 'all'}
                      className="w-full gap-2 text-xs font-semibold"
                    >
                      {downloadingContractIndex === 'all' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <FileText className="h-3.5 w-3.5 text-primary" />
                      )}
                      Tải hợp đồng điện tử (PDF)
                    </Button>
                  </div>
                </>
              )}

              {/* RETAIL TRIP SUMMARY & INDIVIDUAL CONTRACTS */}
              {isRetailTrip && createdBooking.retailPassengers && (
                <div className="space-y-3 pt-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-xs text-muted-foreground uppercase tracking-wide">
                      Danh sách {createdBooking.retailPassengers.length} chuyến xe lẻ & hợp đồng riêng:
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleDownloadAllRetailContracts}
                      disabled={downloadingContractIndex === 'all'}
                      className="h-7 text-xs gap-1.5"
                    >
                      {downloadingContractIndex === 'all' ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Download className="h-3 w-3" />
                      )}
                      Tải toàn bộ {createdBooking.retailPassengers.length} hợp đồng
                    </Button>
                  </div>

                  <div className="space-y-2.5">
                    {createdBooking.retailPassengers.map((p, idx) => {
                      const passengerBookingId = p.bookingId || createdBooking.id;
                      const passengerBookingCode =
                        p.bookingCode || p.bookingId?.slice(0, 8).toUpperCase() || `${idx + 1}`;
                      return (
                        <div
                          key={idx}
                          className="rounded-lg border bg-muted/30 p-3 space-y-2 text-xs hover:border-primary/40 transition-colors"
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <Badge className="bg-primary/10 text-primary border-primary/20 text-xs font-mono font-bold">
                                #{passengerBookingCode}
                              </Badge>
                              <span className="font-semibold text-sm text-foreground">
                                {p.name || 'Khách hàng'} - {p.phone}
                              </span>
                            </div>
                            <span className="font-bold text-emerald-600 text-sm">
                              {fmtVnd(p.price)}
                            </span>
                          </div>

                          <div className="grid grid-cols-1 gap-1 text-muted-foreground text-[11px]">
                            <div className="flex items-center gap-1">
                              <Badge variant="outline" className="text-[10px] py-0 px-1.5 text-emerald-600 border-emerald-600/40">
                                Chuyến lẻ độc lập
                              </Badge>
                            </div>
                            <div className="flex items-start gap-1">
                              <span className="text-emerald-600 font-medium shrink-0">Đón:</span>
                              <span className="truncate">{p.pickupAddress?.address}</span>
                            </div>
                            <div className="flex items-start gap-1">
                              <span className="text-rose-600 font-medium shrink-0">Trả:</span>
                              <span className="truncate">{p.dropoffAddress?.address}</span>
                            </div>
                          </div>

                          {p.needVat && p.vatInfo ? (
                            <div className="rounded bg-background/80 p-1.5 border text-[11px] space-y-0.5">
                              <div className="font-medium text-foreground flex items-center gap-1">
                                <Receipt className="h-3 w-3 text-primary" /> VAT: {p.vatInfo.companyName}
                              </div>
                              <div className="text-muted-foreground">MST: {p.vatInfo.taxCode}</div>
                            </div>
                          ) : (
                            <div className="rounded bg-background/40 p-1.5 border text-[11px] text-muted-foreground flex items-center justify-between">
                              <span className="flex items-center gap-1">
                                <Receipt className="h-3 w-3 text-muted-foreground" /> Hoá đơn VAT:
                              </span>
                              <Badge variant="outline" className="text-[10px] font-normal py-0 px-1">Xuất dạng Khách lẻ</Badge>
                            </div>
                          )}

                          <div className="pt-1 flex items-center justify-between gap-2">
                            {p.shareLink ? (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => {
                                  navigator.clipboard.writeText(p.shareLink || '');
                                  toast({ title: `Đã sao chép link chuyến #${passengerBookingCode}` });
                                }}
                                className="h-7 text-xs gap-1 text-muted-foreground hover:text-foreground"
                              >
                                <Copy className="h-3 w-3" /> Link chuyến
                              </Button>
                            ) : (
                              <div />
                            )}
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => handleDownloadContract(passengerBookingId)}
                              disabled={downloadingContractIndex === idx || downloadingContractIndex === 'all'}
                              className="h-7 text-xs gap-1.5 font-medium"
                            >
                              {downloadingContractIndex === idx ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <Download className="h-3 w-3 text-primary" />
                              )}
                              Tải HĐ chuyến #{passengerBookingCode}
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {createdBooking.shareLink && (
              <div className="rounded-lg border border-primary/20 bg-primary/5 p-3 flex items-center justify-between text-xs">
                <div className="flex items-center gap-2 truncate pr-2">
                  <Share2 className="h-4 w-4 text-primary shrink-0" />
                  <span className="truncate">{createdBooking.shareLink}</span>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    navigator.clipboard.writeText(createdBooking.shareLink || '');
                    toast({ title: 'Đã sao chép link hành trình' });
                  }}
                >
                  Sao chép
                </Button>
              </div>
            )}

            <div className="flex flex-col gap-2 pt-2">
              <Button
                onClick={() => {
                  if (typeof window !== 'undefined') {
                    const w = window as any;
                    if (w.VigoApp?.postMessage) {
                      w.VigoApp.postMessage(
                        createdBooking?.id
                          ? `open-booking:${createdBooking.id}`
                          : 'close',
                      );
                      return;
                    }
                  }
                  router.push('/agent-portal/dashboard');
                }}
                className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-semibold gap-2 shadow-sm"
              >
                <Home className="h-4 w-4" /> Về trang chủ nhận khách
              </Button>
              <Button onClick={handleResetForm} variant="outline" className="w-full gap-2">
                <RotateCcw className="h-4 w-4" /> Tự đặt chuyến khác
              </Button>
              <Button
                onClick={() => router.push('/agent-portal/orders')}
                variant="ghost"
                className="w-full"
              >
                Xem danh sách đơn của tôi
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  // ── MAIN FORM VIEW ───────────────────────────────────────────────────
  return (
    <div className="max-w-2xl mx-auto space-y-6">
      {/* Popup xác nhận thoả thuận chuyến đi */}
      <TripAgreementDialog open={isAgreementOpen} onOpenChange={setIsAgreementOpen} />

      <div>
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
          <Car className="h-6 w-6 text-primary" /> Tự đặt chuyến
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Tài xế tự đặt cuốc cho chính mình với giá cước thoả thuận.
        </p>
      </div>

      {/* Tabs Mode Selector */}
      <Tabs
        value={tripMode}
        onValueChange={(v) => {
          setTripMode(v as 'GROUP' | 'RETAIL');
          setErrorMessage(null);
        }}
        className="w-full"
      >
        <TabsList className="grid w-full grid-cols-2 h-12 p-1 bg-muted/60">
          <TabsTrigger
            value="RETAIL"
            className="text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 data-[state=active]:bg-background data-[state=active]:text-primary data-[state=active]:shadow"
          >
            <Split className="h-4 w-4" />
            Khách lẻ (Nhiều khách)
          </TabsTrigger>
          <TabsTrigger
            value="GROUP"
            className="text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 data-[state=active]:bg-background data-[state=active]:text-primary data-[state=active]:shadow"
          >
            <Car className="h-4 w-4" />
            Bao xe
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {errorMessage && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>Lỗi</AlertTitle>
          <AlertDescription>{errorMessage}</AlertDescription>
        </Alert>
      )}

      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Driver assignment (common to both modes) */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base font-semibold flex items-center justify-between">
              <span className="flex items-center gap-2">
                <User className="h-4 w-4 text-primary" />
                <span>{me?.displayName ? `Tài xế: ${me.displayName}` : 'Tài xế nhận chuyến'}</span>
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 text-xs text-primary font-normal"
                onClick={() => setIsEditingDriverPhone(!isEditingDriverPhone)}
              >
                {isEditingDriverPhone ? 'Khoá SĐT' : 'Đổi tài xế khác'}
              </Button>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <div className="space-y-1">
              <Label htmlFor="driverPhone" className="text-xs text-muted-foreground">
                Số điện thoại tài xế nhận chuyến
              </Label>
              <Input
                id="driverPhone"
                type="tel"
                value={driverPhone}
                onChange={(e) => setDriverPhone(e.target.value)}
                disabled={!isEditingDriverPhone}
                placeholder="Nhập SĐT tài xế..."
                className="font-medium bg-muted/30"
              />
              <p className="text-[11px] text-muted-foreground">
                {isEditingDriverPhone
                  ? 'Nhập SĐT tài xế đang hoạt động để gán chuyến trực tiếp.'
                  : 'Mặc định là SĐT của bạn đang đăng nhập. Chuyến sẽ được gán ngay cho bạn.'}
              </p>
            </div>
          </CardContent>
        </Card>

        {/* ════════════════════════════════════════════════════════════════ */}
        {/* MODE 1: KHÁCH HÀNG ĐI CHUNG                                      */}
        {/* ════════════════════════════════════════════════════════════════ */}
        {tripMode === 'GROUP' && (
          <div className="space-y-5">
            {/* Customer info */}
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-semibold flex items-center gap-2">
                  <Phone className="h-4 w-4 text-primary" /> Thông tin khách hàng
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="customerPhone" className="text-xs font-medium">
                      Số điện thoại khách <span className="text-rose-500">*</span>
                    </Label>
                    <Input
                      id="customerPhone"
                      type="tel"
                      required
                      placeholder="0987654321"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="customerName" className="text-xs font-medium">
                      Tên khách hàng / người đi (hiện trên hợp đồng)
                    </Label>
                    <Input
                      id="customerName"
                      placeholder="VD: Nguyễn Văn A, Chị Hoa..."
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                    />
                  </div>
                </div>

                {/* Passenger count / seats selector */}
                <div className="space-y-2 pt-2 border-t">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-medium flex items-center gap-1.5">
                      <Users className="h-3.5 w-3.5 text-primary" />
                      Số lượng khách / Số ghế <span className="text-rose-500">*</span>
                    </Label>
                    <span className="text-xs font-semibold text-primary">
                      {requestedSeats} khách ({requestedSeats} ghế)
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="flex rounded-md border p-1 bg-muted/40 gap-1 flex-1">
                      {[1, 2, 3, 4].map((num) => (
                        <button
                          key={num}
                          type="button"
                          onClick={() => setRequestedSeats(num)}
                          className={cn(
                            'flex-1 py-1.5 text-xs font-medium rounded transition-colors',
                            requestedSeats === num
                              ? 'bg-background text-foreground shadow-sm font-semibold'
                              : 'text-muted-foreground hover:text-foreground',
                          )}
                        >
                          {num} khách
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center border rounded-md h-9 px-1 bg-background shrink-0">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 rounded-sm"
                        disabled={requestedSeats <= 1}
                        onClick={() => setRequestedSeats((s) => Math.max(1, s - 1))}
                      >
                        <Minus className="h-3 w-3" />
                      </Button>
                      <span className="w-7 text-center text-sm font-bold">{requestedSeats}</span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 rounded-sm"
                        disabled={requestedSeats >= 7}
                        onClick={() => setRequestedSeats((s) => Math.min(7, s + 1))}
                      >
                        <Plus className="h-3 w-3" />
                      </Button>
                    </div>
                  </div>

                  {requestedSeats > 1 && (
                    <div className="space-y-2 pt-2">
                      <Label className="text-[11px] text-muted-foreground">
                        Tên các khách đi cùng (tuỳ chọn):
                      </Label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {companionNames.map((name, idx) => (
                          <Input
                            key={idx}
                            placeholder={`Khách ${idx + 2} (người đi cùng)`}
                            value={name}
                            onChange={(e) => {
                              const val = e.target.value;
                              setCompanionNames((prev) => {
                                const next = [...prev];
                                next[idx] = val;
                                return next;
                              });
                            }}
                            className="h-8 text-xs"
                          />
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-1.5 pt-1">
                  <Label htmlFor="note" className="text-xs font-medium">
                    Ghi chú cuốc xe (tuỳ chọn)
                  </Label>
                  <Textarea
                    id="note"
                    rows={2}
                    placeholder="Ví dụ: Đón ở cổng phụ, khách có 1 vali..."
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                </div>
              </CardContent>
            </Card>

            {/* Route */}
            <Card className="overflow-visible">
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-semibold flex items-center gap-2">
                  <MapPin className="h-4 w-4 text-primary" /> Lộ trình di chuyển
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 overflow-visible">
                <div className="space-y-1.5 relative z-20">
                  <Label className="text-xs font-medium flex items-center gap-1.5">
                    <span className="flex h-2 w-2 rounded-full bg-emerald-500" />
                    Điểm đón khách <span className="text-rose-500">*</span>
                  </Label>
                  <AddressAutocomplete
                    value={pickup.address}
                    placeholder="Tìm địa chỉ đón khách..."
                    onSelect={(data) => setPickup(data)}
                    onClear={() => setPickup(emptyPoint())}
                  />
                </div>

                <div className="space-y-1.5 relative z-10">
                  <Label className="text-xs font-medium flex items-center gap-1.5">
                    <span className="flex h-2 w-2 rounded-full bg-rose-500" />
                    Điểm trả khách <span className="text-rose-500">*</span>
                  </Label>
                  <AddressAutocomplete
                    value={dropoff.address}
                    placeholder="Tìm địa chỉ trả khách..."
                    onSelect={(data) => setDropoff(data)}
                    onClear={() => setDropoff(emptyPoint())}
                  />
                </div>

                {(isEstimatingGroup || groupMinPrice != null) && (
                  <div className="rounded-lg bg-muted/60 p-3.5 border text-sm space-y-2">
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span>Khoảng cách ước tính:</span>
                      <span className="font-semibold text-foreground">
                        {isEstimatingGroup ? (
                          <Loader2 className="h-3 w-3 animate-spin inline mr-1" />
                        ) : groupDistanceKm != null ? (
                          `${groupDistanceKm.toFixed(1)} km`
                        ) : (
                          '—'
                        )}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-muted-foreground">
                        Giá sàn tối thiểu ({requestedSeats} người):
                      </span>
                      <span className="text-base font-bold text-primary">
                        {fmtVnd(groupMinPrice)}
                      </span>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Agreed Price & Payment */}
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-semibold flex items-center gap-2">
                  <DollarSign className="h-4 w-4 text-primary" /> Giá cước & Thanh toán
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="groupCustomPrice" className="text-xs font-medium">
                      Giá cước thoả thuận (VNĐ) <span className="text-rose-500">*</span>
                    </Label>
                    {groupMinPrice != null && (
                      <button
                        type="button"
                        onClick={() => setGroupCustomPriceStr(groupMinPrice.toString())}
                        className="text-xs text-primary hover:underline"
                      >
                        Điền giá sàn ({fmtVnd(groupMinPrice)})
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Input
                      id="groupCustomPrice"
                      type="text"
                      inputMode="numeric"
                      placeholder={groupMinPrice ? groupMinPrice.toLocaleString('vi-VN') : '0'}
                      value={
                        groupCustomPrice > 0
                          ? groupCustomPrice.toLocaleString('vi-VN')
                          : groupCustomPriceStr
                      }
                      onKeyDown={(e) => handleFormattedPriceKeyDown(e, setGroupCustomPriceStr)}
                      onChange={(e) => {
                        const raw = e.target.value.replace(/\D/g, '');
                        setGroupCustomPriceStr(raw);
                      }}
                      className={`text-lg font-bold ${groupCustomPriceStr ? 'pr-16' : 'pr-10'} ${
                        isGroupPriceBelowFloor ? 'border-rose-500 focus-visible:ring-rose-500' : ''
                      }`}
                    />
                    {groupCustomPriceStr && (
                      <button
                        type="button"
                        aria-label="Xoá giá cước"
                        onClick={() => setGroupCustomPriceStr('')}
                        className="absolute right-8 top-1/2 -translate-y-1/2 rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground font-semibold">
                      ₫
                    </span>
                  </div>

                  {groupMinPrice != null && (
                    <>
                      {groupCustomPrice <= 0 ? (
                        <p className="text-xs font-medium text-rose-500 flex items-center gap-1 mt-1">
                          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                          Giá cước chuyến đi chưa được nhập (tối thiểu {fmtVnd(groupMinPrice)}).
                        </p>
                      ) : groupCustomPrice < groupMinPrice ? (
                        <p className="text-xs font-medium text-rose-500 flex items-center gap-1 mt-1">
                          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                          Giá cước chuyến đi ({fmtVnd(groupCustomPrice)}) không đủ giá trị tối thiểu ({fmtVnd(groupMinPrice)}).
                        </p>
                      ) : null}
                    </>
                  )}
                </div>

                <div className="space-y-1.5 pt-2 border-t">
                  <Label className="text-xs font-medium">Hình thức thanh toán</Label>
                  <div className="flex items-center justify-between rounded-lg border p-3 bg-muted/20">
                    <div className="flex items-center gap-2">
                      <DollarSign className="h-4 w-4 text-emerald-600" />
                      <div>
                        <div className="font-semibold text-sm">Tiền mặt (CASH)</div>
                        <div className="text-xs text-muted-foreground">Khách thanh toán trực tiếp cho tài xế</div>
                      </div>
                    </div>
                    <Badge variant="secondary" className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
                      Mặc định
                    </Badge>
                  </div>
                </div>

                {groupCustomPrice > 0 && (() => {
                  const est = calculateReturnTripEarnings(groupCustomPrice);
                  return (
                    <div className="rounded-xl bg-slate-50 dark:bg-slate-900/40 border p-3.5 text-xs space-y-2">
                      <div className="space-y-1.5 pb-2 border-b border-dashed border-slate-200 dark:border-slate-800">
                        <div className="flex items-center justify-between text-muted-foreground">
                          <span>Phí sàn (10%):</span>
                          <span className="font-medium text-foreground">{fmtVnd(est.platformFee)}</span>
                        </div>
                        <div className="flex items-center justify-between text-muted-foreground">
                          <span>Thuế khấu trừ (VAT {est.vatPercent}% + TNCN 1.5%):</span>
                          <span className="font-medium text-foreground">{fmtVnd(est.taxTotal)}</span>
                        </div>
                      </div>
                      <div className="flex items-center justify-between pt-0.5">
                        <span className="font-semibold text-slate-800 dark:text-slate-200">Thu nhập ước tính tài xế:</span>
                        <span className="text-sm font-bold text-emerald-600 dark:text-emerald-400">{fmtVnd(est.driverEarnings)}</span>
                      </div>
                    </div>
                  );
                })()}

                {/* Lưu ý thoả thuận giá & Hợp đồng vận chuyển */}
                <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/70 dark:bg-emerald-950/20 dark:border-emerald-900/50 p-3 text-xs space-y-1.5">
                  <div className="flex items-start gap-2">
                    <Info className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <div className="space-y-1 flex-1">
                      <p className="text-slate-700 dark:text-slate-300 leading-snug">
                        Giá chuyến đi được tính dựa trên hành trình vận chuyển (điểm đi - điểm đến). Tài xế chịu trách nhiệm về mức giá thoả thuận với khách hàng.
                      </p>
                      <button
                        type="button"
                        onClick={() => setIsAgreementOpen(true)}
                        className="font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 underline inline-flex items-center gap-1 active:opacity-80"
                      >
                        <span>Xem lưu ý thoả thuận giá & Hợp đồng điện tử</span>
                        <ChevronRight className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* VAT Invoice (gộp chung cho cả đoàn đi chung) */}
            <Card>
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-base font-semibold flex items-center gap-2">
                    <Receipt className="h-4 w-4 text-primary" /> Xuất hoá đơn VAT (Gộp)
                  </CardTitle>
                  <Switch checked={groupNeedVat} onCheckedChange={setGroupNeedVat} />
                </div>
                <CardDescription className="text-xs">
                  Bật nếu khách hàng yêu cầu công ty xuất hoá đơn điện tử gộp cho toàn bộ cuốc xe.
                </CardDescription>
                <div className="mt-2.5 flex items-start gap-1.5 rounded-md bg-muted/40 p-2.5 text-xs text-muted-foreground border">
                  <AlertCircle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
                  <span>
                    <strong className="text-foreground font-medium">Chú thích:</strong> Nếu không cấu hình thông tin xuất hoá đơn, hoá đơn sẽ tự động được xuất dưới dạng <strong>Khách lẻ</strong>.
                  </span>
                </div>
              </CardHeader>
              {groupNeedVat && (
                <CardContent className="space-y-3 pt-0 border-t mt-3">
                  <div className="space-y-1.5 pt-3">
                    <Label htmlFor="groupCompanyName" className="text-xs font-medium">
                      Tên công ty / Đơn vị <span className="text-rose-500">*</span>
                    </Label>
                    <Input
                      id="groupCompanyName"
                      placeholder="Công ty TNHH..."
                      value={groupCompanyName}
                      onChange={(e) => setGroupCompanyName(e.target.value)}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="groupTaxCode" className="text-xs font-medium">
                        Mã số thuế (MST) <span className="text-rose-500">*</span>
                      </Label>
                      <Input
                        id="groupTaxCode"
                        placeholder="0123456789"
                        value={groupTaxCode}
                        onChange={(e) => setGroupTaxCode(e.target.value)}
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="groupInvoiceEmail" className="text-xs font-medium">
                        Email nhận hoá đơn
                      </Label>
                      <Input
                        id="groupInvoiceEmail"
                        type="email"
                        placeholder="ketoan@congty.com"
                        value={groupInvoiceEmail}
                        onChange={(e) => setGroupInvoiceEmail(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="groupCompanyAddress" className="text-xs font-medium">
                      Địa chỉ công ty <span className="text-rose-500">*</span>
                    </Label>
                    <Input
                      id="groupCompanyAddress"
                      placeholder="Số nhà, đường, phường, quận, tỉnh/thành..."
                      value={groupCompanyAddress}
                      onChange={(e) => setGroupCompanyAddress(e.target.value)}
                    />
                  </div>
                </CardContent>
              )}
            </Card>
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════ */}
        {/* MODE 2: KHÁCH LẺ (NHIỀU KHÁCH, ĐIỂM ĐÓN/TRẢ RIÊNG, HĐ RIÊNG)     */}
        {/* ════════════════════════════════════════════════════════════════ */}
        {tripMode === 'RETAIL' && (
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                Danh sách khách lẻ ({retailPassengers.length})
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={addRetailPassenger}
                disabled={retailPassengers.length >= 7}
                className="h-8 gap-1.5 text-xs text-primary font-semibold"
              >
                <UserPlus className="h-3.5 w-3.5" /> Thêm khách lẻ
              </Button>
            </div>

            {/* Render each Retail Passenger Card */}
            {retailPassengers.map((p, idx) => (
              <RetailPassengerCard
                key={p.id}
                index={idx}
                totalPassengers={retailPassengers.length}
                passenger={p}
                onUpdate={(updates) => updateRetailPassenger(idx, updates)}
                onRemove={() => removeRetailPassenger(idx)}
              />
            ))}

            {/* Trip-level Note */}
            <Card>
              <CardContent className="pt-4 pb-4">
                <div className="space-y-1.5">
                  <Label htmlFor="retailNote" className="text-xs font-medium">
                    Ghi chú chung chuyến đi (tuỳ chọn)
                  </Label>
                  <Textarea
                    id="retailNote"
                    rows={2}
                    placeholder="Ghi chú về thứ tự đón trả, hành lý, lộ trình..."
                    value={retailNote}
                    onChange={(e) => setRetailNote(e.target.value)}
                  />
                </div>
              </CardContent>
            </Card>

            {/* Retail Total Price */}
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-semibold flex items-center gap-2">
                  <DollarSign className="h-4 w-4 text-primary" /> Tổng giá cước chuyến đi
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {/* Overall price input */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="retailTotalPrice" className="text-xs font-medium">
                      Giá cước chuyến đi <span className="text-rose-500">*</span>
                    </Label>
                    {retailFloorPrice > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          retailPriceTouchedRef.current = true;
                          setRetailTotalPriceStr(retailFloorPrice.toString());
                        }}
                        className="text-xs text-primary hover:underline"
                      >
                        Điền giá tối thiểu ({fmtVnd(retailFloorPrice)})
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Input
                      id="retailTotalPrice"
                      type="text"
                      inputMode="numeric"
                      placeholder={retailFloorPrice ? retailFloorPrice.toLocaleString('vi-VN') : '0'}
                      value={
                        retailCustomPriceTotal > 0
                          ? retailCustomPriceTotal.toLocaleString('vi-VN')
                          : retailTotalPriceStr
                      }
                      onKeyDown={(e) =>
                        handleFormattedPriceKeyDown(e, setRetailTotalPriceStr, () => {
                          retailPriceTouchedRef.current = true;
                        })
                      }
                      onChange={(e) => {
                        retailPriceTouchedRef.current = true;
                        const raw = e.target.value.replace(/\D/g, '');
                        setRetailTotalPriceStr(raw);
                      }}
                      className={`text-lg font-bold ${retailTotalPriceStr ? 'pr-16' : 'pr-10'} ${
                        isRetailPriceBelowFloor
                          ? 'border-rose-500 focus-visible:ring-rose-500'
                          : ''
                      }`}
                    />
                    {retailTotalPriceStr && (
                      <button
                        type="button"
                        aria-label="Xoá giá cước chuyến đi"
                        onClick={() => {
                          retailPriceTouchedRef.current = true;
                          setRetailTotalPriceStr('');
                        }}
                        className="absolute right-8 top-1/2 -translate-y-1/2 rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground font-semibold">
                      ₫
                    </span>
                  </div>

                  {retailCustomPriceTotal <= 0 ? (
                    <p className="text-xs font-medium text-rose-500 flex items-center gap-1 mt-1">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      Giá cước chuyến đi chưa được nhập (tối thiểu {fmtVnd(retailFloorPrice)}).
                    </p>
                  ) : retailCustomPriceTotal < retailFloorPrice ? (
                    <p className="text-xs font-medium text-rose-500 flex items-center gap-1 mt-1">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      Giá cước chuyến đi ({fmtVnd(retailCustomPriceTotal)}) không đủ giá trị tối thiểu ({fmtVnd(retailFloorPrice)}).
                    </p>
                  ) : null}
                </div>

                <div className="space-y-1.5 pt-2 border-t">
                  <Label className="text-xs font-medium">Hình thức thanh toán</Label>
                  <div className="flex items-center justify-between rounded-lg border p-3 bg-muted/20">
                    <div className="flex items-center gap-2">
                      <DollarSign className="h-4 w-4 text-emerald-600" />
                      <div>
                        <div className="font-semibold text-sm">Tiền mặt (CASH)</div>
                        <div className="text-xs text-muted-foreground">Khách thanh toán trực tiếp cho tài xế</div>
                      </div>
                    </div>
                    <Badge variant="secondary" className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
                      Mặc định
                    </Badge>
                  </div>
                </div>

                {retailCustomPriceTotal > 0 && (() => {
                  const est = calculateReturnTripEarnings(retailCustomPriceTotal);
                  return (
                    <div className="rounded-xl bg-slate-50 dark:bg-slate-900/40 border p-3.5 text-xs space-y-2">
                      <div className="space-y-1.5 pb-2 border-b border-dashed border-slate-200 dark:border-slate-800">
                        <div className="flex items-center justify-between text-muted-foreground">
                          <span>Phí sàn (10%):</span>
                          <span className="font-medium text-foreground">{fmtVnd(est.platformFee)}</span>
                        </div>
                        <div className="flex items-center justify-between text-muted-foreground">
                          <span>Thuế khấu trừ (VAT {est.vatPercent}% + TNCN 1.5%):</span>
                          <span className="font-medium text-foreground">{fmtVnd(est.taxTotal)}</span>
                        </div>
                      </div>
                      <div className="flex items-center justify-between pt-0.5">
                        <span className="font-semibold text-slate-800 dark:text-slate-200">Thu nhập ước tính tài xế:</span>
                        <span className="text-sm font-bold text-emerald-600 dark:text-emerald-400">{fmtVnd(est.driverEarnings)}</span>
                      </div>
                    </div>
                  );
                })()}

                {/* Lưu ý thoả thuận giá & Hợp đồng vận chuyển */}
                <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/70 dark:bg-emerald-950/20 dark:border-emerald-900/50 p-3 text-xs space-y-1.5">
                  <div className="flex items-start gap-2">
                    <Info className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <div className="space-y-1 flex-1">
                      <p className="text-slate-700 dark:text-slate-300 leading-snug">
                        Giá chuyến đi được tính dựa trên hành trình vận chuyển (điểm đi - điểm đến). Tài xế chịu trách nhiệm về mức giá thoả thuận với khách hàng.
                      </p>
                      <button
                        type="button"
                        onClick={() => setIsAgreementOpen(true)}
                        className="font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 underline inline-flex items-center gap-1 active:opacity-80"
                      >
                        <span>Xem lưu ý thoả thuận giá & Hợp đồng điện tử</span>
                        <ChevronRight className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Submit action */}
        <div className="pt-2">
          <Button
            type="submit"
            size="lg"
            className="w-full text-base font-semibold shadow-lg"
            disabled={
              submitting ||
              (tripMode === 'GROUP' && (isGroupPriceBelowFloor || isEstimatingGroup)) ||
              (tripMode === 'RETAIL' && isRetailPriceBelowFloor)
            }
          >
            {submitting ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin mr-2" /> Đang đặt và nhận chuyến...
              </>
            ) : (
              <>
                {tripMode === 'RETAIL'
                  ? `Tự đặt chuyến cho ${retailPassengers.length} khách lẻ`
                  : 'Tự đặt và nhận chuyến'}
              </>
            )}
          </Button>
        </div>
      </form>
    </div>
  );
}

// ── RETAIL PASSENGER CARD COMPONENT ────────────────────────────────────
function RetailPassengerCard({
  index,
  totalPassengers,
  passenger,
  onUpdate,
  onRemove,
}: {
  index: number;
  totalPassengers: number;
  passenger: RetailPassengerItem;
  onUpdate: (updates: Partial<RetailPassengerItem>) => void;
  onRemove: () => void;
}) {
  const { pickup, dropoff } = passenger;
  const onUpdateRef = React.useRef(onUpdate);
  onUpdateRef.current = onUpdate;

  // Auto-estimate floor price when pickup/dropoff change (1 seat by default)
  React.useEffect(() => {
    if (!pickup.lat || !pickup.long || !dropoff.lat || !dropoff.long) {
      onUpdateRef.current({ minPrice: null, distanceKm: null, isEstimating: false });
      return;
    }

    let active = true;
    onUpdateRef.current({ isEstimating: true });

    estimateTripPrice({
      pickup: { address: pickup.address, lat: pickup.lat, long: pickup.long },
      dropoff: { address: dropoff.address, lat: dropoff.lat, long: dropoff.long },
      serviceType: 'CARPOOL',
      requestedSeats: 1,
    })
      .then((res) => {
        if (!active) return;
        const floor = res.finalPrice || res.price;
        onUpdateRef.current({
          minPrice: floor,
          distanceKm: res.distanceKm ?? null,
          isEstimating: false,
        });
      })
      .catch((err) => {
        if (!active) return;
        console.error(`Failed to estimate retail price for passenger ${index + 1}:`, err);
        onUpdateRef.current({ minPrice: null, isEstimating: false });
      });

    return () => {
      active = false;
    };
  }, [pickup.lat, pickup.long, pickup.address, dropoff.lat, dropoff.long, dropoff.address, index]);

  return (
    <Card className="border-primary/20 shadow-sm overflow-visible">
      <CardHeader className="pb-3 bg-muted/20 border-b">
        <div className="flex items-center justify-between">
          <CardTitle className="text-sm font-semibold flex items-center gap-2">
            <span className="flex h-6 w-6 rounded-full bg-primary/10 text-primary items-center justify-center text-xs font-bold">
              {index + 1}
            </span>
            <span>Khách lẻ #{index + 1}</span>
            {passenger.needVat && (
              <Badge variant="outline" className="text-[10px] py-0 px-1.5 text-emerald-600 border-emerald-600/40">
                VAT
              </Badge>
            )}
          </CardTitle>

          {totalPassengers > 1 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onRemove}
              className="h-7 text-xs text-rose-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/20 px-2 gap-1"
            >
              <Trash2 className="h-3.5 w-3.5" /> Xoá khách
            </Button>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-4 pt-4 overflow-visible">
        {/* Passenger Contact Info */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label className="text-xs font-medium">
              Số điện thoại khách <span className="text-rose-500">*</span>
            </Label>
            <Input
              type="tel"
              placeholder="0987654321"
              value={passenger.phone}
              onChange={(e) => onUpdate({ phone: e.target.value })}
              className="h-9"
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-medium">
              Tên khách hàng / người đi (hiện trên hợp đồng)
            </Label>
            <Input
              placeholder="VD: Nguyễn Văn A, Chị Hoa..."
              value={passenger.name}
              onChange={(e) => onUpdate({ name: e.target.value })}
              className="h-9"
            />
          </div>
        </div>

        {/* Individual Route */}
        <div className="space-y-3 pt-2 border-t overflow-visible">
          <div className="space-y-1 relative z-20">
            <Label className="text-xs font-medium flex items-center gap-1.5">
              <span className="flex h-2 w-2 rounded-full bg-emerald-500" />
              Điểm đón của khách #{index + 1} <span className="text-rose-500">*</span>
            </Label>
            <AddressAutocomplete
              value={passenger.pickup.address}
              placeholder="Tìm địa chỉ đón..."
              onSelect={(data) => onUpdate({ pickup: data })}
              onClear={() => onUpdate({ pickup: emptyPoint() })}
            />
          </div>

          <div className="space-y-1 relative z-10">
            <Label className="text-xs font-medium flex items-center gap-1.5">
              <span className="flex h-2 w-2 rounded-full bg-rose-500" />
              Điểm trả của khách #{index + 1} <span className="text-rose-500">*</span>
            </Label>
            <AddressAutocomplete
              value={passenger.dropoff.address}
              placeholder="Tìm địa chỉ trả..."
              onSelect={(data) => onUpdate({ dropoff: data })}
              onClear={() => onUpdate({ dropoff: emptyPoint() })}
            />
          </div>
        </div>

        {/* Individual VAT Switch */}
        <div className="pt-2 border-t space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs font-semibold flex items-center gap-1.5">
                <Receipt className="h-3.5 w-3.5 text-primary" />
                Xuất hoá đơn VAT riêng cho khách này
              </div>
              <div className="text-[11px] text-muted-foreground">
                Bật nếu khách này yêu cầu xuất hoá đơn công ty riêng.
              </div>
            </div>
            <Switch
              checked={passenger.needVat}
              onCheckedChange={(checked) => onUpdate({ needVat: checked })}
            />
          </div>

          <div className="flex items-start gap-1.5 rounded-md bg-muted/40 p-2 text-[11px] text-muted-foreground border">
            <AlertCircle className="h-3.5 w-3.5 text-amber-500 shrink-0 mt-0.5" />
            <span>
              <strong className="text-foreground font-medium">Chú thích:</strong> Nếu không cấu hình thông tin xuất hoá đơn, hoá đơn sẽ tự động được xuất dưới dạng <strong>Khách lẻ</strong>.
            </span>
          </div>

          {passenger.needVat && (
            <div className="space-y-2.5 rounded-md bg-muted/20 p-3 border text-xs">
              <div className="space-y-1">
                <Label className="text-[11px] font-medium">
                  Tên công ty / Đơn vị <span className="text-rose-500">*</span>
                </Label>
                <Input
                  placeholder="Công ty TNHH..."
                  value={passenger.companyName}
                  onChange={(e) => onUpdate({ companyName: e.target.value })}
                  className="h-8 text-xs"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label className="text-[11px] font-medium">
                    Mã số thuế (MST) <span className="text-rose-500">*</span>
                  </Label>
                  <Input
                    placeholder="0123456789"
                    value={passenger.taxCode}
                    onChange={(e) => onUpdate({ taxCode: e.target.value })}
                    className="h-8 text-xs"
                  />
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] font-medium">Email nhận hoá đơn</Label>
                  <Input
                    type="email"
                    placeholder="ketoan@congty.com"
                    value={passenger.invoiceEmail}
                    onChange={(e) => onUpdate({ invoiceEmail: e.target.value })}
                    className="h-8 text-xs"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-[11px] font-medium">
                  Địa chỉ công ty <span className="text-rose-500">*</span>
                </Label>
                <Input
                  placeholder="Số nhà, đường, phường, quận, tỉnh/thành..."
                  value={passenger.companyAddress}
                  onChange={(e) => onUpdate({ companyAddress: e.target.value })}
                  className="h-8 text-xs"
                />
              </div>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
