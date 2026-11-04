import { inject, Injectable } from '@angular/core';
import { Api, ApiError } from '../core/api';

export type ReportTarget = 'product' | 'seller' | 'user' | 'order' | 'message';

/** Lets signed-in users flag listings, shops, orders or messages for the moderators. */
@Injectable({ providedIn: 'root' })
export class ReportsService {
  private readonly api = inject(Api);

  async report(input: { targetType: ReportTarget; targetId: string; reason: string; details?: string }): Promise<{ ok: true } | { ok: false; error: string }> {
    try {
      await this.api.post('/reports', { ...input, details: input.details || undefined });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: ApiError.from(err).message };
    }
  }
}
