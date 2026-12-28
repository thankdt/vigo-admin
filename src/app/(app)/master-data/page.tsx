'use client';

import * as React from 'react';
import { PageHeader } from "@/components/page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { KmTablesManager } from "./components/km-tables-manager";
import { PricingMacroManager } from "./components/pricing-macro-manager";
import { SpecialZonesManager } from "./components/special-zones-manager";
import { WardGroupsManager } from "./components/ward-groups-manager";
import { HolidayPricingManager } from "./components/holiday-pricing-manager";

const VALID_TABS = new Set([
  'area-adjustments',
  'km-tables',
  'special-zones',
  'holidays',
  'ward-groups',
]);

// Spec "bỏ tuyến → tỉnh hoạt động": không còn màn Tuyến đường / Bảng giá theo tuyến (backend trả 410 cho mọi
// thao tác ghi). Giá = bảng km + điều chỉnh theo phường/tỉnh (tab "Điều chỉnh khu vực") + đồng giá sân bay
// (tab "Sân bay & đồng giá") + lịch phụ phí ngày lễ (tab "Giá ngày lễ", cùng quyền `master-data` với cả trang).
export default function MasterDataPage() {
  const [activeTab, setActiveTab] = React.useState('area-adjustments');

  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const param = new URLSearchParams(window.location.search).get('tab');
    if (param && VALID_TABS.has(param)) {
      setActiveTab(param);
    }
  }, []);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Vùng & Giá khu vực"
        description="Quản lý nhóm xã, bảng giá theo km, điều chỉnh giá theo phường/xã, tỉnh/thành, đồng giá sân bay và lịch giá ngày lễ."
      />
      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className="grid h-auto w-full grid-cols-2 gap-1 sm:grid-cols-5">
          <TabsTrigger value="area-adjustments">Điều chỉnh khu vực</TabsTrigger>
          <TabsTrigger value="km-tables">Bảng giá theo km</TabsTrigger>
          <TabsTrigger value="special-zones">Sân bay & đồng giá</TabsTrigger>
          <TabsTrigger value="holidays">Giá ngày lễ</TabsTrigger>
          <TabsTrigger value="ward-groups">Nhóm xã</TabsTrigger>
        </TabsList>

        <TabsContent value="area-adjustments">
          <PricingMacroManager />
        </TabsContent>

        <TabsContent value="km-tables">
          <KmTablesManager />
        </TabsContent>

        <TabsContent value="special-zones">
          <SpecialZonesManager />
        </TabsContent>

        <TabsContent value="holidays">
          <HolidayPricingManager />
        </TabsContent>

        <TabsContent value="ward-groups">
          <WardGroupsManager />
        </TabsContent>
      </Tabs>
    </div>
  );
}
