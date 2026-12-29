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
 * Server-authoritative coupon validation client.
 * Online payment gateway (Cashfree) is disabled — paid checkout and verification
 * fail closed immediately without making external payment requests.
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

  createOrder: async (_data: CreateOrderPayload): Promise<CashfreeOrderResponse> => {
    throw new Error('Online payments disabled');
  },

  verifyPayment: async (_orderId: string): Promise<VerifyPaymentResponse> => {
    throw new Error('Online payments disabled');
  },
};
