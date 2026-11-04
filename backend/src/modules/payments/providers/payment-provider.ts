export type ProviderName = 'paystack' | 'sandbox';

export interface InitializeInput {
  reference: string;
  amountMinor: number;
  currency: string;
  email: string;
  /** Which payment channels to offer on the hosted page. */
  channels: ('card' | 'mobile_money')[];
  callbackUrl: string;
  metadata: Record<string, unknown>;
}

export interface VerifyResult {
  status: 'success' | 'failed' | 'abandoned' | 'pending' | 'reversed';
  amountMinor: number;
  currency: string;
  channel?: string;
  channelDetail?: string;
  providerTransactionId?: string;
  paidAt?: Date;
  message?: string;
}

export interface WebhookEvent {
  /** Unique per delivery-worthy event, used to make processing idempotent. */
  eventKey: string;
  type: 'charge.success' | 'charge.failed' | 'refund.processed' | 'refund.failed' | 'other';
  reference?: string;
  raw: unknown;
}

/**
 * What the payments module needs from a gateway. Paystack implements it
 * against the real API; the sandbox implements it locally for development.
 * Adding Flutterwave or a direct MoMo integration means one more class.
 */
export interface PaymentGateway {
  readonly name: ProviderName;
  initialize(input: InitializeInput): Promise<{ authorizationUrl: string; accessCode?: string }>;
  verify(reference: string): Promise<VerifyResult>;
  refund(input: { reference: string; amountMinor: number }): Promise<{ status: 'pending' | 'processed'; providerRefundId?: string }>;
  /** Checks the signature against the exact raw request bytes. */
  verifySignature(rawBody: Buffer, signature: string | undefined): boolean;
  parseWebhook(body: unknown): WebhookEvent;
}

export const PAYMENT_GATEWAY = Symbol('PAYMENT_GATEWAY');
