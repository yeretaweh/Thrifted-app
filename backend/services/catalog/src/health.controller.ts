import { Controller, Get } from '@nestjs/common';
import type { HealthResponse } from '@thrifted/contracts';
import { CatalogService } from './catalog.service';

@Controller('health')
export class HealthController {
  constructor(private readonly catalog: CatalogService) {}

  @Get()
  async health(): Promise<HealthResponse> {
    const db = await this.catalog.pingDb();
    const nats = this.catalog.bus.connected;
    return {
      status: db && nats ? 'ok' : 'degraded',
      service: 'catalog',
      database: db ? 'up' : 'down',
      nats: nats ? 'up' : 'down',
      timestamp: new Date().toISOString(),
    };
  }
}
