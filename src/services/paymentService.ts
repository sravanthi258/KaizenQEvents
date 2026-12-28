import { apiFetch, ApiClientError } from './apiClient';

export interface CouponValidationResponse {
  ok: true;
  valid: boolean;
  code: string;
  originalAmount: number;
  discountAmount: number;
  finalAmount: number;
  isFree: boolean;
  reason?: string;
}

export interface CreateOrderPayload {
  eventId: string;
  fullName: string;
  email: string;
  phone: string;
  year: string;
  college: string;
  branch: string;
  couponCode?: string;
  returnUrl?: string;
}

export interface CashfreeOrderResponse {
  ok: true;
  requiresPayment: boolean;
  orderId?: string;
  paymentSessionId?: string;
  amount?: number;
  finalAmount?: number;
  originalAmount: number;
  discountAmount: number;
  couponCode: string;
}

export interface VerifyPaymentResponse {
  ok: boolean;
  status: 'paid' | 'pending' | 'refunded' | string;
  alreadySettled?: boolean;
  orderId: string;
  ticketId?: string;
  paymentId?: string;
  amountPaid?: number;
  message?: string;
}

/**
 * Server-authoritative payment & coupon client backed by Vercel Serverless Functions (`/api/*`).
 * Never trusts client-supplied amounts, discounts, or payment confirmation statuses.
 */
export const paymentService = {
  validateCoupon: async (
    eventId: string,
    couponCode: string
  ): Promise<CouponValidationResponse> => {
    try {
      return await apiFetch<CouponValidationResponse>('/api/coupons/validate', {
        method: 'POST',
        body: JSON.stringify({ eventId, couponCode }),
      });
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 401) {
        throw new Error('Please sign in first to verify a coupon code.');
      }
      throw new Error(
        error instanceof Error ? error.message : 'Unable to validate coupon right now.'
      );
    }
  },

  createOrder: async (data: CreateOrderPayload): Promise<CashfreeOrderResponse> => {
    try {
      // Never pass client-supplied amount/price/discount fields to the backend.
      return await apiFetch<CashfreeOrderResponse>('/api/payments/create-order', {
        method: 'POST',
        body: JSON.stringify({
          eventId: data.eventId,
          fullName: data.fullName,
          email: data.email,
          phone: data.phone,
          year: data.year,
          college: data.college,
          branch: data.branch,
          couponCode: data.couponCode || '',
          returnUrl: data.returnUrl,
        }),
      });
    } catch (error) {
      throw new Error(
        error instanceof Error ? error.message : 'Payment initiation failed.'
      );
    }
  },

  verifyPayment: async (orderId: string): Promise<VerifyPaymentResponse> => {
    try {
      return await apiFetch<VerifyPaymentResponse>('/api/payments/verify', {
        method: 'POST',
        body: JSON.stringify({ orderId }),
      });
    } catch (error) {
      throw new Error(
        error instanceof Error ? error.message : 'Payment verification failed.'
      );
    }
  },
};
