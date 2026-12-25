import { Controller, Get } from '@nestjs/common';
import type { HealthResponse } from '@thrifted/contracts';
import { SellersService } from './sellers.service';

@Controller('health')
export class HealthController {
  constructor(private readonly sellers: SellersService) {}

  @Get()
  async health(): Promise<HealthResponse> {
    const db = await this.sellers.pingDb();
    const nats = this.sellers.bus.connected;
    return {
      status: db && nats ? 'ok' : 'degraded',
      service: 'sellers',
      database: db ? 'up' : 'down',
      nats: nats ? 'up' : 'down',
      timestamp: new Date().toISOString(),
    };
  }
}

/** Alias so the gateway path /api/sellers/health reaches health after stripping /api. */
@Controller('sellers/health')
export class SellersHealthAliasController {
  constructor(private readonly svc: SellersService) {}

  @Get()
  async check(): Promise<HealthResponse> {
    const db = await this.svc.pingDb();
    const nats = this.svc.bus.connected;
    return {
      status: db && nats ? 'ok' : 'degraded',
      service: 'sellers',
      database: db ? 'up' : 'down',
      nats: nats ? 'up' : 'down',
      timestamp: new Date().toISOString(),
    };
  }
}
