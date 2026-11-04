import { Module } from '@nestjs/common';
import { ENV } from '../../config/config.module';
import type { Env } from '../../config/env';
import { PrismaService } from '../../prisma/prisma.service';
import { PaymentsController } from '../payments/payments.controller';
import { PaymentsService } from '../payments/payments.service';
import { PAYMENT_GATEWAY, PaymentGateway } from '../payments/providers/payment-provider';
import { PaystackGateway } from '../payments/providers/paystack.gateway';
import { SandboxGateway } from '../payments/providers/sandbox.gateway';
import { CheckoutService } from './checkout.service';
import { OrderLifecycleService } from './order-lifecycle.service';
import { OrdersController, SellerOrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { ReservationsJob } from './reservations.job';

/** Checkout, orders, payments and fulfilment — one module because their state machines are intertwined. */
@Module({
  controllers: [OrdersController, SellerOrdersController, PaymentsController],
  providers: [
    {
      provide: PAYMENT_GATEWAY,
      inject: [ENV, PrismaService],
      useFactory: (env: Env, prisma: PrismaService): PaymentGateway =>
        env.PAYMENT_PROVIDER === 'paystack'
          ? new PaystackGateway(env.PAYSTACK_SECRET_KEY!, env.PAYSTACK_BASE_URL)
          : new SandboxGateway(prisma, env.SANDBOX_WEBHOOK_SECRET!, env.API_PUBLIC_URL),
    },
    PaymentsService,
    OrderLifecycleService,
    CheckoutService,
    OrdersService,
    ReservationsJob,
  ],
  exports: [OrdersService, OrderLifecycleService, PaymentsService, PAYMENT_GATEWAY],
})
export class CommerceModule {}
