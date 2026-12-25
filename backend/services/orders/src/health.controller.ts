import { Controller, Get } from '@nestjs/common';
import type { HealthResponse } from '@thrifted/contracts';
import { OrdersService } from './orders.service';

@Controller('health')
export class HealthController {
  constructor(private readonly orders: OrdersService) {}

  @Get()
  async health(): Promise<HealthResponse> {
    const db = await this.orders.pingDb();
    const nats = this.orders.bus.connected;
    return {
      status: db && nats ? 'ok' : 'degraded',
      service: 'orders',
      database: db ? 'up' : 'down',
      nats: nats ? 'up' : 'down',
      timestamp: new Date().toISOString(),
    };
  }
}

/** Alias so the gateway path /api/orders/health reaches health after stripping /api. */
@Controller('orders/health')
export class OrdersHealthAliasController {
  constructor(private readonly svc: OrdersService) {}

  @Get()
  async check(): Promise<HealthResponse> {
    const db = await this.svc.pingDb();
    const nats = this.svc.bus.connected;
    return {
      status: db && nats ? 'ok' : 'degraded',
      service: 'orders',
      database: db ? 'up' : 'down',
      nats: nats ? 'up' : 'down',
      timestamp: new Date().toISOString(),
    };
  }
}
