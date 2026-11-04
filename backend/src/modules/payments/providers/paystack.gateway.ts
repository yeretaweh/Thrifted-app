import { Logger } from '@nestjs/common';
import { hmac, safeEqualHex } from '../../../common/crypto';
import { Errors } from '../../../common/errors';
import { InitializeInput, PaymentGateway, VerifyResult, WebhookEvent } from './payment-provider';

interface PaystackResponse<T> {
  status: boolean;
  message: string;
  data: T;
}

const TIMEOUT_MS = 15_000;

/**
 * Paystack (https://paystack.com/docs/api) — supports cards and Mobile Money
 * (MTN, Telecel, AirtelTigo) in Ghana through its hosted checkout. Amounts are
 * in pesewas. Works with test keys (sk_test_…) and live keys alike.
 */
export class PaystackGateway implements PaymentGateway {
  readonly name = 'paystack' as const;
  private readonly logger = new Logger(PaystackGateway.name);

  constructor(
    private readonly secretKey: string,
    private readonly baseUrl: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async initialize(input: InitializeInput) {
    const data = await this.call<{ authorization_url: string; access_code: string; reference: string }>('POST', '/transaction/initialize', {
      email: input.email,
      amount: input.amountMinor,
      currency: input.currency,
      reference: input.reference,
      callback_url: input.callbackUrl,
      channels: input.channels,
      metadata: input.metadata,
    });
    return { authorizationUrl: data.authorization_url, accessCode: data.access_code };
  }

  async verify(reference: string): Promise<VerifyResult> {
    const d = await this.call<{
      status: string;
      amount: number;
      currency: string;
      channel?: string;
      id?: number;
      paid_at?: string;
      gateway_response?: string;
      authorization?: { last4?: string; brand?: string; card_type?: string; bank?: string; mobile_money_number?: string };
    }>('GET', `/transaction/verify/${encodeURIComponent(reference)}`);
    const status: VerifyResult['status'] =
      d.status === 'success' ? 'success' : d.status === 'failed' ? 'failed' : d.status === 'abandoned' ? 'abandoned' : d.status === 'reversed' ? 'reversed' : 'pending';
    const a = d.authorization;
    const channelDetail =
      d.channel === 'mobile_money'
        ? `${a?.bank ?? 'Mobile Money'}${a?.last4 ? ` ••••${a.last4}` : ''}`
        : a?.last4
          ? `${(a.brand ?? a.card_type ?? 'Card').trim().replace(/^\w/, (c) => c.toUpperCase())} ••••${a.last4}`
          : undefined;
    return {
      status,
      amountMinor: d.amount,
      currency: d.currency,
      channel: d.channel,
      channelDetail,
      providerTransactionId: d.id ? String(d.id) : undefined,
      paidAt: d.paid_at ? new Date(d.paid_at) : undefined,
      message: d.gateway_response,
    };
  }

  async refund(input: { reference: string; amountMinor: number }) {
    const d = await this.call<{ id?: number; status?: string }>('POST', '/refund', { transaction: input.reference, amount: input.amountMinor });
    return { status: d.status === 'processed' ? ('processed' as const) : ('pending' as const), providerRefundId: d.id ? String(d.id) : undefined };
  }

  /** Paystack signs the raw body with HMAC-SHA512 using the secret key (`x-paystack-signature`). */
  verifySignature(rawBody: Buffer, signature: string | undefined): boolean {
    if (!signature || !/^[0-9a-f]{128}$/i.test(signature)) return false;
    return safeEqualHex(hmac('sha512', this.secretKey, rawBody), signature.toLowerCase());
  }

  parseWebhook(body: unknown): WebhookEvent {
    const b = body as { event?: string; data?: { id?: number | string; reference?: string; transaction_reference?: string; transaction?: { reference?: string } } };
    const event = b.event ?? 'unknown';
    const reference = b.data?.reference ?? b.data?.transaction_reference ?? b.data?.transaction?.reference;
    const type: WebhookEvent['type'] =
      event === 'charge.success' ? 'charge.success' : event === 'charge.failed' ? 'charge.failed' : event === 'refund.processed' ? 'refund.processed' : event === 'refund.failed' ? 'refund.failed' : 'other';
    return { eventKey: `paystack:${event}:${b.data?.id ?? reference ?? 'none'}`, type, reference, raw: body };
  }

  private async call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        headers: { Authorization: `Bearer ${this.secretKey}`, 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
      this.logger.error({ err, path }, 'Paystack unreachable');
      throw Errors.badGateway('PAYMENT_PROVIDER_UNAVAILABLE', 'The payment service is not responding. Please try again in a moment.');
    }
    const json = (await res.json().catch(() => null)) as PaystackResponse<T> | null;
    if (!res.ok || !json?.status) {
      // Paystack's message is logged, not forwarded (it can reference account configuration).
      this.logger.warn({ path, status: res.status, message: json?.message }, 'Paystack request failed');
      throw Errors.badGateway('PAYMENT_PROVIDER_ERROR', 'The payment could not be processed by the provider. Please try again.');
    }
    return json.data;
  }
}
