import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import {
  BUSINESS_DOMAIN_KEYS,
  BusinessDomainKey,
  CreateStoreDto,
  DomainsUpdatedEventData,
  EventBus,
  isSellerSlug,
  isUuid,
  NatsSubjects,
  retry,
  SellerDomainView,
  StoreCreatedEventData,
  StoreView,
  UpdateSellerDomainsDto,
} from '@thrifted/contracts';
import { initSchema, pool } from './db';

interface StoreRow {
  id: string;
  name: string;
  slug: string;
  custom_domain: string | null;
  created_at: Date;
  updated_at: Date;
}

interface DomainRow {
  store_id: string;
  domain_key: BusinessDomainKey;
  enabled: boolean;
  deployed: boolean;
  endpoint: string | null;
  version: string | null;
  metadata: Record<string, unknown>;
  updated_at: Date;
}

const DOMAIN_KEY_SET = new Set<string>(BUSINESS_DOMAIN_KEYS);
const DOMAIN_RE = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;

@Injectable()
export class SellersService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SellersService.name);
  readonly bus = new EventBus({
    servers: process.env.NATS_URL ?? 'nats://localhost:4222',
    name: 'sellers-service',
    logger: (m) => this.logger.warn(m),
  });
  dbReady = false;

  async onModuleInit(): Promise<void> {
    await retry('sellers_db', async () => {
      await pool.query('SELECT 1');
      await initSchema();
    }, 30, 2000, (m) => this.logger.warn(m));
    this.dbReady = true;
    try {
      await retry('nats', () => this.bus.connect(), 30, 2000, (m) => this.logger.warn(m));
    } catch (err) {
      this.logger.error(`NATS unavailable, events disabled: ${(err as Error).message}`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.bus.close().catch(() => undefined);
    await pool.end().catch(() => undefined);
  }

  private async publish<T>(subject: string, sellerId: string, data: T): Promise<void> {
    if (!this.bus.connected) {
      this.logger.warn(`Skipping ${subject}: NATS not connected`);
      return;
    }
    try {
      await this.bus.publish(subject, sellerId, data);
    } catch (err) {
      this.logger.error(`Failed to publish ${subject}: ${(err as Error).message}`);
    }
  }

  private domainView(row: DomainRow): SellerDomainView {
    return {
      domain: row.domain_key,
      enabled: row.enabled,
      deployed: row.deployed,
      endpoint: row.endpoint,
      version: row.version,
      metadata: row.metadata ?? {},
      updatedAt: row.updated_at.toISOString(),
    };
  }

  private async domainsFor(storeIds: string[]): Promise<Map<string, SellerDomainView[]>> {
    const map = new Map<string, SellerDomainView[]>();
    if (storeIds.length === 0) return map;
    const { rows } = await pool.query<DomainRow>(
      'SELECT * FROM store_domains WHERE store_id = ANY($1::uuid[]) ORDER BY domain_key',
      [storeIds],
    );
    for (const row of rows) {
      const list = map.get(row.store_id) ?? [];
      list.push(this.domainView(row));
      map.set(row.store_id, list);
    }
    return map;
  }

  private view(row: StoreRow, domains: SellerDomainView[]): StoreView {
    return {
      id: row.id,
      name: row.name,
      slug: row.slug,
      customDomain: row.custom_domain,
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
      domains,
    };
  }

  async create(dto: CreateStoreDto): Promise<StoreView> {
    if (!dto || typeof dto !== 'object') throw new BadRequestException('Body is required');
    const name = typeof dto.name === 'string' ? dto.name.trim() : '';
    const slug = typeof dto.slug === 'string' ? dto.slug.trim().toLowerCase() : '';
    const customDomain =
      typeof dto.customDomain === 'string' && dto.customDomain.trim()
        ? dto.customDomain.trim().toLowerCase()
        : null;
    if (!name || name.length > 120) throw new BadRequestException('name is required (max 120 chars)');
    if (!isSellerSlug(slug)) {
      throw new BadRequestException('slug must be lowercase letters, digits and single hyphens');
    }
    if (customDomain && !DOMAIN_RE.test(customDomain)) {
      throw new BadRequestException('customDomain must be a valid hostname');
    }

    const client = await pool.connect();
    let store: StoreRow;
    try {
      await client.query('BEGIN');
      const inserted = await client.query<StoreRow>(
        'INSERT INTO stores (name, slug, custom_domain) VALUES ($1, $2, $3) RETURNING *',
        [name, slug, customDomain],
      );
      store = inserted.rows[0];
      for (const key of BUSINESS_DOMAIN_KEYS) {
        await client.query(
          'INSERT INTO store_domains (store_id, domain_key) VALUES ($1, $2)',
          [store.id, key],
        );
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      if ((err as { code?: string }).code === '23505') {
        throw new ConflictException('slug or customDomain is already in use');
      }
      throw err;
    } finally {
      client.release();
    }

    const data: StoreCreatedEventData = {
      id: store.id,
      slug: store.slug,
      name: store.name,
      customDomain: store.custom_domain,
    };
    await this.publish(NatsSubjects.sellers.storeCreated, store.id, data);
    const domains = await this.domainsFor([store.id]);
    return this.view(store, domains.get(store.id) ?? []);
  }

  async list(): Promise<StoreView[]> {
    const { rows } = await pool.query<StoreRow>('SELECT * FROM stores ORDER BY created_at DESC LIMIT 200');
    const domains = await this.domainsFor(rows.map((r) => r.id));
    return rows.map((r) => this.view(r, domains.get(r.id) ?? []));
  }

  async getBySlug(slug: string): Promise<StoreView> {
    const { rows } = await pool.query<StoreRow>('SELECT * FROM stores WHERE slug = $1', [slug.toLowerCase()]);
    if (rows.length === 0) throw new NotFoundException(`Store "${slug}" not found`);
    const domains = await this.domainsFor([rows[0].id]);
    return this.view(rows[0], domains.get(rows[0].id) ?? []);
  }

  /** Resolve a store by its custom domain (used by gateways / storefronts). */
  async getByCustomDomain(host: string): Promise<StoreView> {
    const { rows } = await pool.query<StoreRow>('SELECT * FROM stores WHERE custom_domain = $1', [host.toLowerCase()]);
    if (rows.length === 0) throw new NotFoundException(`No store for domain "${host}"`);
    const domains = await this.domainsFor([rows[0].id]);
    return this.view(rows[0], domains.get(rows[0].id) ?? []);
  }

  async updateDomains(id: string, dto: UpdateSellerDomainsDto): Promise<StoreView> {
    if (!isUuid(id)) throw new BadRequestException('id must be a UUID');
    if (!dto || !Array.isArray(dto.domains) || dto.domains.length === 0) {
      throw new BadRequestException('domains must be a non-empty array');
    }
    for (const d of dto.domains) {
      if (!d || !DOMAIN_KEY_SET.has(d.domain)) {
        throw new BadRequestException(`domain must be one of: ${BUSINESS_DOMAIN_KEYS.join(', ')}`);
      }
      for (const flag of ['enabled', 'deployed'] as const) {
        if (d[flag] !== undefined && typeof d[flag] !== 'boolean') {
          throw new BadRequestException(`${flag} must be a boolean`);
        }
      }
      if (d.endpoint !== undefined && d.endpoint !== null) {
        if (typeof d.endpoint !== 'string' || !/^https?:\/\/\S+$/i.test(d.endpoint)) {
          throw new BadRequestException('endpoint must be an http(s) URL or null');
        }
      }
      if (d.version !== undefined && d.version !== null && typeof d.version !== 'string') {
        throw new BadRequestException('version must be a string or null');
      }
      if (d.metadata !== undefined && (typeof d.metadata !== 'object' || d.metadata === null || Array.isArray(d.metadata))) {
        throw new BadRequestException('metadata must be an object');
      }
    }

    const existing = await pool.query<StoreRow>('SELECT * FROM stores WHERE id = $1', [id]);
    if (existing.rows.length === 0) throw new NotFoundException(`Store ${id} not found`);

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const d of dto.domains) {
        await client.query(
          `INSERT INTO store_domains (store_id, domain_key, enabled, deployed, endpoint, version, metadata)
           VALUES ($1, $2, COALESCE($3, TRUE), COALESCE($4, FALSE), $5, $6, COALESCE($7::jsonb, '{}'::jsonb))
           ON CONFLICT (store_id, domain_key) DO UPDATE SET
             enabled = COALESCE($3, store_domains.enabled),
             deployed = COALESCE($4, store_domains.deployed),
             endpoint = CASE WHEN $8 THEN $5 ELSE store_domains.endpoint END,
             version = CASE WHEN $9 THEN $6 ELSE store_domains.version END,
             metadata = COALESCE($7::jsonb, store_domains.metadata),
             updated_at = now()`,
          [
            id,
            d.domain,
            d.enabled ?? null,
            d.deployed ?? null,
            d.endpoint ?? null,
            d.version ?? null,
            d.metadata !== undefined ? JSON.stringify(d.metadata) : null,
            d.endpoint !== undefined,
            d.version !== undefined,
          ],
        );
      }
      await client.query('UPDATE stores SET updated_at = now() WHERE id = $1', [id]);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }

    const store = (await pool.query<StoreRow>('SELECT * FROM stores WHERE id = $1', [id])).rows[0];
    const domains = (await this.domainsFor([id])).get(id) ?? [];
    const data: DomainsUpdatedEventData = {
      sellerId: id,
      slug: store.slug,
      domains: domains.map((d) => ({
        domain: d.domain,
        enabled: d.enabled,
        deployed: d.deployed,
        endpoint: d.endpoint,
        version: d.version,
      })),
    };
    await this.publish(NatsSubjects.sellers.domainsUpdated, id, data);
    return this.view(store, domains);
  }

  async pingDb(): Promise<boolean> {
    try {
      await pool.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }
}
