import { Body, Controller, Get, Headers, HttpCode, Inject, Param, Post, Query, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiExcludeEndpoint, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { IsIn, IsOptional } from 'class-validator';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthUser, CurrentUser, Public, RawResponse, Roles } from '../../common/decorators';
import { Errors } from '../../common/errors';
import { formatCedis } from '../../common/money';
import { ENV } from '../../config/config.module';
import type { Env } from '../../config/env';
import { PrismaService } from '../../prisma/prisma.service';
import { orderNumberParam } from '../orders/orders.controller';
import { PaymentsService } from './payments.service';
import { SandboxGateway } from './providers/sandbox.gateway';

class SandboxOutcomeDto {
  @IsIn(['success', 'failed']) outcome: 'success' | 'failed';
  @IsOptional() @IsIn(['mtn', 'telecel', 'airteltigo', 'visa', 'mastercard']) detail?: string;
}

const REF = /^TW-\d{2}[A-Z0-9]{6,10}-[A-Z0-9]{6}$/;

@ApiTags('Payments')
@Controller({ path: 'payments', version: '1' })
export class PaymentsController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Post('orders/:number/initialize')
  @Roles('buyer')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Start (or retry) payment for an unpaid order; returns the hosted checkout URL' })
  initialize(@CurrentUser() user: AuthUser, @Param('number') number: string) {
    return this.payments.initializeForBuyer(user, orderNumberParam(number));
  }

  @Get('verify/:reference')
  @Roles('buyer')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'After returning from checkout: confirm the payment with the provider and get the order' })
  verify(@CurrentUser() user: AuthUser, @Param('reference') reference: string) {
    if (!REF.test(reference)) throw Errors.notFound('Payment');
    return this.payments.verifyForBuyer(user, reference);
  }

  @Public()
  @SkipThrottle()
  @RawResponse()
  @Post('webhooks/paystack')
  @HttpCode(200)
  @ApiOperation({ summary: 'Paystack webhook (x-paystack-signature HMAC-SHA512 of the raw body)' })
  paystack(@Req() req: RawBodyRequest<Request>, @Headers('x-paystack-signature') signature?: string) {
    if (this.payments.gateway.name !== 'paystack') throw Errors.notFound('Webhook');
    return this.payments.handleWebhook(req.rawBody, signature);
  }

  @Public()
  @SkipThrottle()
  @RawResponse()
  @Post('webhooks/sandbox')
  @HttpCode(200)
  @ApiOperation({ summary: 'Sandbox gateway webhook (x-sandbox-signature HMAC-SHA512 of the raw body)' })
  sandboxWebhook(@Req() req: RawBodyRequest<Request>, @Headers('x-sandbox-signature') signature?: string) {
    if (this.payments.gateway.name !== 'sandbox') throw Errors.notFound('Webhook');
    return this.payments.handleWebhook(req.rawBody, signature);
  }

  // ── Sandbox hosted checkout (development only) ─────────────

  @Public()
  @RawResponse()
  @ApiExcludeEndpoint()
  @Get('sandbox/checkout/:reference')
  async sandboxPage(@Param('reference') reference: string, @Query('callback') callback: string | undefined, @Res() res: Response) {
    const gw = this.sandbox();
    if (!REF.test(reference)) throw Errors.notFound('Transaction');
    const t = await this.prisma.sandboxTransaction.findUnique({ where: { reference } });
    if (!t) throw Errors.notFound('Transaction');
    const back = this.safeCallback(callback);
    const momo = t.channel === 'mobile_money';
    const done = t.status !== 'pending';
    const action = `/api/v1/payments/sandbox/checkout/${encodeURIComponent(reference)}?callback=${encodeURIComponent(back)}`;
    res.setHeader('Content-Security-Policy', `default-src 'none'; style-src 'unsafe-inline'; form-action 'self' ${new URL(this.env.APP_PUBLIC_URL).origin}; frame-ancestors 'none'`);
    res.type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Test payment</title>
<style>body{font:15px/1.5 system-ui,sans-serif;background:#f5f5f4;margin:0;display:grid;place-items:center;min-height:100vh}main{background:#fff;border-radius:16px;padding:32px;max-width:420px;width:90%;box-shadow:0 10px 30px #0001}
.tag{display:inline-block;background:#fef3c7;color:#92400e;border-radius:999px;padding:2px 10px;font-size:12px;font-weight:600}h1{font-size:22px;margin:12px 0 4px}.amt{font-size:32px;font-weight:700;margin:12px 0}
button{width:100%;padding:12px;border-radius:999px;border:0;font-size:15px;font-weight:600;cursor:pointer;margin-top:8px}.ok{background:#111;color:#fff}.no{background:#fff;border:1px solid #d4d4d4}label{display:block;margin-top:12px;font-size:13px;color:#525252}select{width:100%;padding:8px;border-radius:8px;border:1px solid #d4d4d4}</style></head>
<body><main><span class="tag">SANDBOX — no real money moves</span><h1>${momo ? 'Mobile Money' : 'Card'} payment</h1><div>${escapeHtml(t.email)}</div><div class="amt">${formatCedis(t.amountMinor)}</div><div style="color:#737373;font-size:13px">Reference ${escapeHtml(reference)}</div>
${done ? `<p><strong>This test payment is already ${escapeHtml(t.status)}.</strong></p><p><a href="${escapeHtml(back)}">Return to the shop</a></p>` : `<form method="post" action="${escapeHtml(action)}">
<label>${momo ? 'Network' : 'Card'}<select name="detail">${momo ? '<option value="mtn">MTN MoMo</option><option value="telecel">Telecel Cash</option><option value="airteltigo">AirtelTigo Money</option>' : '<option value="visa">Visa ••••4081</option><option value="mastercard">Mastercard ••••5559</option>'}</select></label>
<button class="ok" name="outcome" value="success">Approve payment</button><button class="no" name="outcome" value="failed">Decline</button></form>`}
</main></body></html>`);
  }

  @Public()
  @RawResponse()
  @ApiExcludeEndpoint()
  @Post('sandbox/checkout/:reference')
  async sandboxComplete(@Param('reference') reference: string, @Query('callback') callback: string | undefined, @Body() dto: SandboxOutcomeDto, @Res() res: Response) {
    const gw = this.sandbox();
    if (!REF.test(reference)) throw Errors.notFound('Transaction');
    const labels: Record<string, string> = { mtn: 'MTN MoMo ••••0000 (test)', telecel: 'Telecel Cash ••••0000 (test)', airteltigo: 'AirtelTigo ••••0000 (test)', visa: 'Visa ••••4081 (test)', mastercard: 'Mastercard ••••5559 (test)' };
    const { body, signature } = await gw.complete(reference, dto.outcome, dto.detail ? labels[dto.detail] : undefined);
    // Deliver the webhook through the same verification path a real gateway call would take.
    await this.payments.handleWebhook(Buffer.from(body), signature);
    const back = new URL(this.safeCallback(callback));
    back.searchParams.set('reference', reference);
    res.redirect(303, back.toString());
  }

  private sandbox(): SandboxGateway {
    if (!(this.payments.gateway instanceof SandboxGateway)) throw Errors.notFound('Page');
    return this.payments.gateway;
  }

  /** Only ever redirect back to our own storefront. */
  private safeCallback(callback: string | undefined): string {
    const app = new URL(this.env.APP_PUBLIC_URL);
    try {
      const u = new URL(callback ?? '', app);
      if (u.origin === app.origin) return u.toString();
    } catch {
      // fall through
    }
    return new URL('/account/orders', app).toString();
  }
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
