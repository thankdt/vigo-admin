import * as React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import {
  normalizeConfigValue,
  validateConfigValue,
} from '@/app/(app)/settings/components/config-value-validate';
import {
  extractRoundTripBreakdown,
  subtractableDiscountTotal,
} from './price-breakdown-utils';
import { bookingToDraft } from './duplicate-utils';
import { PriceBreakdownCard } from './booking-detail';
import type { Booking } from '@/lib/types';

describe('vigo-admin Bao xe 2 chiều (Round-trip)', () => {
  describe('settings config-value-validate sync', () => {
    it('validates and normalizes PRICING_ROUND_TRIP_* keys matching backend rules', () => {
      expect(validateConfigValue('PRICING_ROUND_TRIP_ENABLED', 'true')).toBeNull();
      expect(validateConfigValue('PRICING_ROUND_TRIP_ENABLED', 'TRUE')).not.toBeNull();
      expect(validateConfigValue('PRICING_ROUND_TRIP_RETURN_DISCOUNT_PERCENT', '40')).toBeNull();
      expect(normalizeConfigValue('PRICING_ROUND_TRIP_RETURN_DISCOUNT_PERCENT', ' 045 ')).toBe('45');
      expect(validateConfigValue('PRICING_ROUND_TRIP_RETURN_DISCOUNT_PERCENT', '95')).not.toBeNull();
      expect(validateConfigValue('PRICING_ROUND_TRIP_FREE_WAIT_HOURS', '1.5')).toBeNull();
      expect(validateConfigValue('PRICING_ROUND_TRIP_FREE_WAIT_HOURS', '25')).not.toBeNull();
      expect(validateConfigValue('PRICING_ROUND_TRIP_WAIT_FEE_PER_HOUR', '50000')).toBeNull();
      expect(validateConfigValue('PRICING_ROUND_TRIP_MAX_HOURS', '24')).toBeNull();
      expect(validateConfigValue('PRICING_ROUND_TRIP_MAX_HOURS', '0')).not.toBeNull();
      expect(validateConfigValue('PRICING_ROUND_TRIP_SAME_DAY_ONLY', 'false')).toBeNull();
      expect(validateConfigValue('PRICING_ROUND_TRIP_UNKNOWN', '1')).not.toBeNull();
    });
  });

  describe('price-breakdown-utils', () => {
    it('extracts round-trip breakdown and NEVER double-subtracts returnDiscountAmount', () => {
      const breakdown = {
        transportPrice: 1_280_000,
        sizeSurcharge: 0,
        weightSurcharge: 0,
        weekendSurcharge: 0,
        holidaySurcharge: 0,
        serviceFee: 10_000,
        vatAmount: 111_200,
        loyaltyDiscount: 0,
        promotionDiscount: 0,
        isRoundTrip: true,
        outboundPrice: 800_000,
        returnLegPrice: 480_000,
        returnDiscountPercent: 40,
        returnDiscountAmount: 320_000,
        waitingFee: 100_000,
        estimatedWaitMinutes: 240,
        freeWaitMinutes: 120,
        billableWaitMinutes: 120,
        waitFeePerHour: 50_000,
      };
      const rt = extractRoundTripBreakdown(breakdown);
      expect(rt).not.toBeNull();
      expect(rt?.outboundPrice).toBe(800_000);
      expect(rt?.returnLegPrice).toBe(480_000);
      expect(rt?.waitingFee).toBe(100_000);
      expect(subtractableDiscountTotal(breakdown)).toBe(0);
    });
  });

  describe('duplicate-utils bookingToDraft', () => {
    it('preserves isRoundTrip and returnScheduledTime for RIDE bookings', () => {
      const b: Booking = {
        id: 'bk-rt-1',
        customerId: 'c-1',
        pickupAddress: { address: 'Hà Nội', lat: 21.0285, lng: 105.8542 },
        dropoffAddress: { address: 'Hải Phòng', lat: 20.8449, lng: 106.6881 },
        price: 1_390_000,
        finalPrice: 1_501_200,
        status: 'COMPLETED',
        serviceType: 'RIDE',
        requestedVehicleType: 'CAR_4',
        isRoundTrip: true,
        returnScheduledTime: '2026-12-10T07:00:00.000Z',
        createdAt: '2026-12-09T01:00:00.000Z',
        customer: { id: 'c-1', fullName: 'Nguyễn Văn A', phone: '0901234567' },
      };
      const draft = bookingToDraft(b);
      expect(draft.isRoundTrip).toBe(true);
      expect(draft.returnScheduledTime).not.toBe('');
    });
  });

  describe('PriceBreakdownCard round-trip render', () => {
    it('renders outbound price, discounted return price, and waiting fee cleanly', () => {
      const booking: Booking = {
        id: 'bk-rt-card',
        customerId: 'c-1',
        pickupAddress: { address: 'Hà Nội', lat: 21.0285, lng: 105.8542 },
        dropoffAddress: { address: 'Hải Phòng', lat: 20.8449, lng: 106.6881 },
        price: 1_390_000,
        finalPrice: 1_501_200,
        status: 'PICKED_UP',
        serviceType: 'RIDE',
        isRoundTrip: true,
        roundTripStage: 'WAITING_RETURN',
        distanceKm: 75,
        createdAt: '2026-12-09T01:00:00.000Z',
        customer: null,
        priceBreakdown: {
          transportPrice: 1_280_000,
          sizeSurcharge: 0,
          weightSurcharge: 0,
          weekendSurcharge: 0,
          holidaySurcharge: 0,
          serviceFee: 10_000,
          vatAmount: 111_200,
          loyaltyDiscount: 0,
          promotionDiscount: 0,
          isRoundTrip: true,
          outboundPrice: 800_000,
          returnLegPrice: 480_000,
          returnDiscountPercent: 40,
          returnDiscountAmount: 320_000,
          waitingFee: 100_000,
          estimatedWaitMinutes: 240,
          freeWaitMinutes: 120,
          billableWaitMinutes: 120,
          waitFeePerHour: 50_000,
        },
      };
      render(<PriceBreakdownCard booking={booking} />);
      expect(screen.getByText(/Cước chiều đi/)).toBeInTheDocument();
      expect(screen.getByText(/Cước chiều về/)).toBeInTheDocument();
      expect(screen.getByText(/giảm 40%/)).toBeInTheDocument();
      expect(screen.getByText(/Phí chờ vượt miễn phí/)).toBeInTheDocument();
      expect(screen.getByText(/75\.0 km \/ chiều/)).toBeInTheDocument();
    });

    it('reconciles grossed-up voucher + loyalty stacking on round-trip breakdown to exact finalPrice', () => {
      // Real: outbound 800k + return 480k (-40%) + wait 100k + serviceFee 10k = 1,390k
      // Loyalty 50k (real) + Voucher 160k (promoGrossedUp: deltaOut=100k, deltaRet=60k)
      // Gross price = 1,550k; totalDiscount = 210k; priceAfterDiscount = 1,340k; VAT 8% = 107,200; final = 1,447,200
      const booking: Booking = {
        id: 'bk-rt-promo-card',
        customerId: 'c-1',
        pickupAddress: { address: 'Hà Nội', lat: 21.0285, lng: 105.8542 },
        dropoffAddress: { address: 'Hải Phòng', lat: 20.8449, lng: 106.6881 },
        price: 1_550_000,
        finalPrice: 1_447_200,
        status: 'PICKED_UP',
        serviceType: 'RIDE',
        isRoundTrip: true,
        distanceKm: 75,
        createdAt: '2026-12-09T01:00:00.000Z',
        customer: null,
        priceBreakdown: {
          transportPrice: 1_440_000,
          sizeSurcharge: 0,
          weightSurcharge: 0,
          weekendSurcharge: 0,
          holidaySurcharge: 0,
          serviceFee: 10_000,
          vatAmount: 107_200,
          loyaltyDiscount: 50_000,
          promotionDiscount: 160_000,
          promoGrossedUp: true,
          isRoundTrip: true,
          outboundPrice: 900_000,
          returnLegPrice: 540_000,
          returnDiscountPercent: 40,
          returnDiscountAmount: 360_000,
          waitingFee: 100_000,
        },
      };
      render(<PriceBreakdownCard booking={booking} />);
      expect(screen.getByText(/900\.000/)).toBeInTheDocument();
      expect(screen.getByText(/540\.000/)).toBeInTheDocument();
      expect(screen.getByText(/1\.340\.000/)).toBeInTheDocument();
      expect(screen.getByText(/1\.447\.200/)).toBeInTheDocument();
    });
  });
});
