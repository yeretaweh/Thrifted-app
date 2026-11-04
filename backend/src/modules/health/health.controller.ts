import { Controller, Get, HttpStatus, Inject } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Public, RawResponse } from '../../common/decorators';
import { AppError } from '../../common/errors';
import { ENV } from '../../config/config.module';
import type { Env } from '../../config/env';
import { PrismaService } from '../../prisma/prisma.service';

@ApiTags('Health')
@SkipThrottle()
@Public()
@RawResponse()
@Controller({ path: 'health', version: '1' })
export class HealthController {
  private readonly started = Date.now();
  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Get('live')
  @ApiOperation({ summary: 'Liveness: the process is up' })
  live() {
    return { status: 'ok', uptimeSeconds: Math.round((Date.now() - this.started) / 1000) };
  }

  @Get('ready')
  @ApiOperation({ summary: 'Readiness: the database answers (503 otherwise)' })
  async ready() {
    const t = Date.now();
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      throw new AppError(HttpStatus.SERVICE_UNAVAILABLE, 'DATABASE_UNAVAILABLE', 'Database is not reachable.');
    }
    return { status: 'ok', database: { status: 'up', latencyMs: Date.now() - t }, paymentProvider: this.env.PAYMENT_PROVIDER, mail: this.env.MAIL_TRANSPORT, version: process.env.npm_package_version ?? '1.0.0' };
  }
}
