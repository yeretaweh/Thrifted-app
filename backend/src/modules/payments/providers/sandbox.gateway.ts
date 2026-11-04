import { hmac, safeEqualHex } from '../../../common/crypto';
import { Errors } from '../../../common/errors';
import { PrismaService } from '../../../prisma/prisma.service';
import { InitializeInput, PaymentGateway, VerifyResult, WebhookEvent } from './payment-provider';

/**
 * A local stand-in for a hosted payment gateway, for development and tests
 * when no Paystack keys are available. It keeps its own ledger
 * (`SandboxTransaction`), serves a hosted "checkout" page, and notifies the
 * API through a signed webhook — so the same verify/webhook/idempotency code
 * runs as in production. No money ever moves. Refused in production by env
 * validation.
 */
export class SandboxGateway implements PaymentGateway {
  readonly name = 'sandbox' as const;

  constructor(
    private readonly prisma: PrismaService,
    private readonly secret: string,
    private readonly apiUrl: string,
  ) {}

  async initialize(input: InitializeInput) {
    await this.prisma.sandboxTransaction.create({
      data: { reference: input.reference, amountMinor: input.amountMinor, currency: input.currency, email: input.email, channel: input.channels[0] ?? 'card' },
    });
    const url = new URL(`/api/v1/payments/sandbox/checkout/${encodeURIComponent(input.reference)}`, this.apiUrl);
    url.searchParams.set('callback', input.callbackUrl);
    return { authorizationUrl: url.toString() };
  }

  async verify(reference: string): Promise<VerifyResult> {
    const t = await this.prisma.sandboxTransaction.findUnique({ where: { reference } });
    if (!t) throw Errors.notFound('Transaction');
    const status = (['success', 'failed', 'abandoned'].includes(t.status) ? t.status : 'pending') as VerifyResult['status'];
    return {
      status,
      amountMinor: t.amountMinor,
      currency: t.currency,
      channel: t.channel,
      channelDetail: t.channelDetail ?? undefined,
      providerTransactionId: `sbx_${t.reference}`,
      paidAt: status === 'success' ? t.updatedAt : undefined,
      message: status === 'failed' ? 'Declined (sandbox)' : undefined,
    };
  }

  async refund(input: { reference: string; amountMinor: number }) {
    const t = await this.prisma.sandboxTransaction.findUnique({ where: { reference: input.reference } });
    if (!t || t.status !== 'success') throw Errors.badRequest('REFUND_INVALID', 'Only successful payments can be refunded.');
    await this.prisma.sandboxTransaction.update({ where: { reference: input.reference }, data: { status: 'refunded' } });
    return { status: 'processed' as const, providerRefundId: `sbx_rf_${input.reference}` };
  }

  verifySignature(rawBody: Buffer, signature: string | undefined): boolean {
    if (!signature || !/^[0-9a-f]{128}$/i.test(signature)) return false;
    return safeEqualHex(hmac('sha512', this.secret, rawBody), signature.toLowerCase());
  }

  parseWebhook(body: unknown): WebhookEvent {
    const b = body as { event?: string; data?: { id?: string; reference?: string } };
    const type = (['charge.success', 'charge.failed'].includes(b.event ?? '') ? b.event : 'other') as WebhookEvent['type'];
    return { eventKey: `sandbox:${b.event}:${b.data?.id ?? b.data?.reference}`, type, reference: b.data?.reference, raw: body };
  }

  /** The hosted page's "Approve"/"Decline" — records the outcome and builds the signed webhook the gateway would send. */
  async complete(reference: string, outcome: 'success' | 'failed', detail?: string): Promise<{ body: string; signature: string }> {
    const t = await this.prisma.sandboxTransaction.findUnique({ where: { reference } });
    if (!t) throw Errors.notFound('Transaction');
    if (t.status !== 'pending') throw Errors.conflict('ALREADY_COMPLETED', 'This test payment was already completed.');
    const channelDetail = detail || (t.channel === 'mobile_money' ? 'MTN MoMo ••••0000 (test)' : 'Visa ••••4081 (test)');
    await this.prisma.sandboxTransaction.update({ where: { reference }, data: { status: outcome, channelDetail } });
    const body = JSON.stringify({ event: outcome === 'success' ? 'charge.success' : 'charge.failed', data: { id: `sbx_${reference}`, reference, amount: t.amountMinor, currency: t.currency } });
    return { body, signature: hmac('sha512', this.secret, body) };
  }
}
