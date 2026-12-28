// Server-side coupon validation and integer-paise discount computation.
// Coupons live in Firestore `coupons/{CODE_UPPER}` (admin-only in firestore.rules).

import type { DocumentData } from 'firebase-admin/firestore';

export interface CouponComputation {
  valid: boolean;
  code: string;
  originalAmount: number;
  discountAmount: number;
  finalAmount: number;
  isFree: boolean;
  reason?: string;
}

export function normalizeCouponCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
}

function toMillis(value: unknown): number | null {
  if (!value) return null;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'object' && value !== null && 'toMillis' in value && typeof (value as { toMillis: unknown }).toMillis === 'function') {
    return (value as { toMillis: () => number }).toMillis();
  }
  return null;
}

/**
 * Pure server-side coupon evaluation using integer paise arithmetic to avoid float drift.
 */
export function evaluateCouponDocument(
  couponCode: string,
  couponData: DocumentData | undefined,
  eventId: string,
  baseAmountInr: number,
  nowMs = Date.now()
): CouponComputation {
  const safeBase = Number.isFinite(baseAmountInr) && baseAmountInr > 0 ? baseAmountInr : 0;

  if (!couponCode || !couponData) {
    return {
      valid: false,
      code: couponCode,
      originalAmount: safeBase,
      discountAmount: 0,
      finalAmount: safeBase,
      isFree: safeBase === 0,
      reason: 'Invalid coupon code.',
    };
  }

  if (couponData.active !== true) {
    return {
      valid: false,
      code: couponCode,
      originalAmount: safeBase,
      discountAmount: 0,
      finalAmount: safeBase,
      isFree: safeBase === 0,
      reason: 'This coupon is no longer active.',
    };
  }

  const expiresMs = toMillis(couponData.expiresAt);
  if (expiresMs !== null && expiresMs < nowMs) {
    return {
      valid: false,
      code: couponCode,
      originalAmount: safeBase,
      discountAmount: 0,
      finalAmount: safeBase,
      isFree: safeBase === 0,
      reason: 'This coupon has expired.',
    };
  }

  if (Array.isArray(couponData.eventIds) && couponData.eventIds.length > 0) {
    if (!couponData.eventIds.includes(eventId)) {
      return {
        valid: false,
        code: couponCode,
        originalAmount: safeBase,
        discountAmount: 0,
        finalAmount: safeBase,
        isFree: safeBase === 0,
        reason: 'This coupon is not valid for the selected event.',
      };
    }
  }

  const maxUses = typeof couponData.maxUses === 'number' ? couponData.maxUses : null;
  const usedCount = typeof couponData.usedCount === 'number' ? couponData.usedCount : 0;
  if (maxUses !== null && usedCount >= maxUses) {
    return {
      valid: false,
      code: couponCode,
      originalAmount: safeBase,
      discountAmount: 0,
      finalAmount: safeBase,
      isFree: safeBase === 0,
      reason: 'This coupon has reached its usage limit.',
    };
  }

  const discountType = couponData.discountType;
  const discountValue = Number(couponData.discountValue);
  if (
    (discountType !== 'percent' && discountType !== 'flat') ||
    !Number.isFinite(discountValue) ||
    discountValue <= 0
  ) {
    return {
      valid: false,
      code: couponCode,
      originalAmount: safeBase,
      discountAmount: 0,
      finalAmount: safeBase,
      isFree: safeBase === 0,
      reason: 'Coupon discount configuration is invalid.',
    };
  }

  const basePaise = Math.round(safeBase * 100);
  const rawDiscountPaise =
    discountType === 'percent'
      ? Math.round(basePaise * (Math.min(100, discountValue) / 100))
      : Math.round(discountValue * 100);

  const clampedDiscountPaise = Math.min(basePaise, Math.max(0, rawDiscountPaise));
  const finalPaise = Math.max(0, basePaise - clampedDiscountPaise);

  return {
    valid: true,
    code: couponCode,
    originalAmount: basePaise / 100,
    discountAmount: clampedDiscountPaise / 100,
    finalAmount: finalPaise / 100,
    isFree: finalPaise === 0,
  };
}
