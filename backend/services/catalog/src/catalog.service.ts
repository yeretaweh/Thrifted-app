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
  CreateProductDto,
  DomainEvent,
  EventBus,
  isUuid,
  NatsSubjects,
  OrderPlacedEventData,
  ProductCreatedEventData,
  ProductView,
  retry,
  UpdateInventoryDto,
} from '@thrifted/contracts';
import { initSchema, pool } from './db';

interface ProductRow {
  id: string;
  seller_id: string;
  sku: string | null;
  name: string;
  description: string | null;
  price_cents: number;
  currency: string;
  stock: number;
  created_at: Date;
  updated_at: Date;
}

function view(row: ProductRow): ProductView {
  return {
    id: row.id,
    sellerId: row.seller_id,
    sku: row.sku,
    name: row.name,
    description: row.description,
    priceCents: row.price_cents,
    currency: row.currency.trim(),
    stock: row.stock,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function isNonNegInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0;
}

@Injectable()
export class CatalogService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CatalogService.name);
  readonly bus = new EventBus({
    servers: process.env.NATS_URL ?? 'nats://localhost:4222',
    name: 'catalog-service',
    logger: (m) => this.logger.warn(m),
  });

  async onModuleInit(): Promise<void> {
    await retry('catalog_db', async () => {
      await pool.query('SELECT 1');
      await initSchema();
    }, 30, 2000, (m) => this.logger.warn(m));
    try {
      await retry('nats', () => this.bus.connect(), 30, 2000, (m) => this.logger.warn(m));
      await this.bus.subscribe<OrderPlacedEventData>(
        'catalog-order-placed',
        NatsSubjects.orders.orderPlaced,
        (event) => this.onOrderPlaced(event),
      );
      this.logger.log(`Subscribed to ${NatsSubjects.orders.orderPlaced}`);
    } catch (err) {
      this.logger.error(`NATS unavailable, events disabled: ${(err as Error).message}`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.bus.close().catch(() => undefined);
    await pool.end().catch(() => undefined);
  }

  async list(sellerId: string): Promise<ProductView[]> {
    const { rows } = await pool.query<ProductRow>(
      'SELECT * FROM products WHERE seller_id = $1 ORDER BY created_at DESC LIMIT 500',
      [sellerId],
    );
    return rows.map(view);
  }

  async create(sellerId: string, dto: CreateProductDto): Promise<ProductView> {
    if (!dto || typeof dto !== 'object') throw new BadRequestException('Body is required');
    const name = typeof dto.name === 'string' ? dto.name.trim() : '';
    if (!name || name.length > 200) throw new BadRequestException('name is required (max 200 chars)');
    if (!isNonNegInt(dto.priceCents)) throw new BadRequestException('priceCents must be a non-negative integer');
    const stock = dto.stock ?? 0;
    if (!isNonNegInt(stock)) throw new BadRequestException('stock must be a non-negative integer');
    const currency = (dto.currency ?? 'USD').toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) throw new BadRequestException('currency must be a 3-letter code');
    const sku = typeof dto.sku === 'string' && dto.sku.trim() ? dto.sku.trim() : null;
    const description = typeof dto.description === 'string' ? dto.description : null;

    let row: ProductRow;
    try {
      const res = await pool.query<ProductRow>(
        `INSERT INTO products (seller_id, sku, name, description, price_cents, currency, stock)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
        [sellerId, sku, name, description, dto.priceCents, currency, stock],
      );
      row = res.rows[0];
    } catch (err) {
      if ((err as { code?: string }).code === '23505') {
        throw new ConflictException(`sku "${sku}" already exists for this seller`);
      }
      throw err;
    }

    const product = view(row);
    if (this.bus.connected) {
      const data: ProductCreatedEventData = {
        id: product.id,
        sellerId,
        sku: product.sku,
        name: product.name,
        priceCents: product.priceCents,
        currency: product.currency,
        stock: product.stock,
      };
      await this.bus
        .publish(NatsSubjects.catalog.productCreated, sellerId, data)
        .catch((err: Error) => this.logger.error(`Failed to publish product.created: ${err.message}`));
    }
    return product;
  }

  async updateInventory(sellerId: string, id: string, dto: UpdateInventoryDto): Promise<ProductView> {
    if (!isUuid(id)) throw new BadRequestException('product id must be a UUID');
    if (!dto || (dto.stock === undefined && dto.delta === undefined)) {
      throw new BadRequestException('Provide stock or delta');
    }
    if (dto.stock !== undefined && dto.delta !== undefined) {
      throw new BadRequestException('Provide only one of stock or delta');
    }
    let res;
    if (dto.stock !== undefined) {
      if (!isNonNegInt(dto.stock)) throw new BadRequestException('stock must be a non-negative integer');
      res = await pool.query<ProductRow>(
        'UPDATE products SET stock = $3, updated_at = now() WHERE id = $1 AND seller_id = $2 RETURNING *',
        [id, sellerId, dto.stock],
      );
    } else {
      if (typeof dto.delta !== 'number' || !Number.isInteger(dto.delta)) {
        throw new BadRequestException('delta must be an integer');
      }
      res = await pool.query<ProductRow>(
        `UPDATE products SET stock = stock + $3, updated_at = now()
         WHERE id = $1 AND seller_id = $2 AND stock + $3 >= 0 RETURNING *`,
        [id, sellerId, dto.delta],
      );
      if (res.rows.length === 0) {
        const exists = await pool.query('SELECT 1 FROM products WHERE id = $1 AND seller_id = $2', [id, sellerId]);
        if (exists.rows.length > 0) throw new ConflictException('Insufficient stock for this change');
      }
    }
    if (res.rows.length === 0) throw new NotFoundException(`Product ${id} not found for this seller`);
    return view(res.rows[0]);
  }

  /** Asynchronously decrements stock for each item of a placed order, scoped to the order's seller. */
  async onOrderPlaced(event: DomainEvent<OrderPlacedEventData>): Promise<void> {
    const sellerId = event.sellerId ?? event.data?.sellerId;
    const items = event.data?.items ?? [];
    if (!isUuid(event.id) || !isUuid(sellerId)) {
      this.logger.warn(`Ignoring malformed ${event.type} event`);
      return;
    }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const seen = await client.query(
        'INSERT INTO processed_events (event_id, subject) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING event_id',
        [event.id, event.type],
      );
      if (seen.rows.length === 0) {
        await client.query('ROLLBACK');
        this.logger.log(`Event ${event.id} already processed`);
        return;
      }
      for (const item of items) {
        if (!isUuid(item.productId) || !Number.isInteger(item.quantity) || item.quantity <= 0) continue;
        const updated = await client.query(
          `UPDATE products SET stock = stock - $3, updated_at = now()
           WHERE id = $1 AND seller_id = $2 AND stock >= $3`,
          [item.productId, sellerId, item.quantity],
        );
        if (updated.rowCount === 0) {
          this.logger.warn(
            `Order ${event.data.orderId}: could not decrement ${item.quantity} of product ${item.productId} (missing or insufficient stock)`,
          );
        }
      }
      await client.query('COMMIT');
      this.logger.log(`Decremented stock for order ${event.data.orderId} (seller ${sellerId})`);
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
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
