import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import {
  CreateOrderDto,
  EventBus,
  isUuid,
  NatsSubjects,
  OrderPlacedEventData,
  OrderStatus,
  OrderView,
  retry,
} from '@thrifted/contracts';
import { initSchema, pool } from './db';

interface OrderRow {
  id: string;
  seller_id: string;
  status: OrderStatus;
  customer_email: string | null;
  total_cents: number;
  currency: string;
  created_at: Date;
}

interface ItemRow {
  order_id: string;
  product_id: string;
  quantity: number;
  unit_price_cents: number;
}

@Injectable()
export class OrdersService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OrdersService.name);
  readonly bus = new EventBus({
    servers: process.env.NATS_URL ?? 'nats://localhost:4222',
    name: 'orders-service',
    logger: (m) => this.logger.warn(m),
  });

  async onModuleInit(): Promise<void> {
    await retry('orders_db', async () => {
      await pool.query('SELECT 1');
      await initSchema();
    }, 30, 2000, (m) => this.logger.warn(m));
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

  private async views(rows: OrderRow[]): Promise<OrderView[]> {
    if (rows.length === 0) return [];
    const { rows: items } = await pool.query<ItemRow>(
      'SELECT order_id, product_id, quantity, unit_price_cents FROM order_items WHERE order_id = ANY($1::uuid[]) ORDER BY id',
      [rows.map((r) => r.id)],
    );
    return rows.map((r) => ({
      id: r.id,
      sellerId: r.seller_id,
      status: r.status,
      customerEmail: r.customer_email,
      totalCents: r.total_cents,
      currency: r.currency.trim(),
      createdAt: r.created_at.toISOString(),
      items: items
        .filter((i) => i.order_id === r.id)
        .map((i) => ({ productId: i.product_id, quantity: i.quantity, unitPriceCents: i.unit_price_cents })),
    }));
  }

  async list(sellerId: string): Promise<OrderView[]> {
    const { rows } = await pool.query<OrderRow>(
      'SELECT * FROM orders WHERE seller_id = $1 ORDER BY created_at DESC LIMIT 500',
      [sellerId],
    );
    return this.views(rows);
  }

  async get(sellerId: string, id: string): Promise<OrderView> {
    if (!isUuid(id)) throw new BadRequestException('order id must be a UUID');
    const { rows } = await pool.query<OrderRow>('SELECT * FROM orders WHERE id = $1 AND seller_id = $2', [id, sellerId]);
    if (rows.length === 0) throw new NotFoundException(`Order ${id} not found for this seller`);
    return (await this.views(rows))[0];
  }

  async create(sellerId: string, dto: CreateOrderDto): Promise<OrderView> {
    if (!dto || !Array.isArray(dto.items) || dto.items.length === 0) {
      throw new BadRequestException('items must be a non-empty array');
    }
    if (dto.items.length > 100) throw new BadRequestException('Too many items');
    let total = 0;
    for (const item of dto.items) {
      if (!item || !isUuid(item.productId)) throw new BadRequestException('each item needs a productId UUID');
      if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
        throw new BadRequestException('each item needs a positive integer quantity');
      }
      if (!Number.isInteger(item.unitPriceCents) || item.unitPriceCents < 0) {
        throw new BadRequestException('each item needs a non-negative integer unitPriceCents');
      }
      total += item.quantity * item.unitPriceCents;
    }
    const currency = (dto.currency ?? 'USD').toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) throw new BadRequestException('currency must be a 3-letter code');
    const email =
      typeof dto.customerEmail === 'string' && dto.customerEmail.trim() ? dto.customerEmail.trim() : null;
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      throw new BadRequestException('customerEmail is not a valid email');
    }

    const client = await pool.connect();
    let orderId: string;
    try {
      await client.query('BEGIN');
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO orders (seller_id, status, customer_email, total_cents, currency)
         VALUES ($1, 'placed', $2, $3, $4) RETURNING id`,
        [sellerId, email, total, currency],
      );
      orderId = inserted.rows[0].id;
      for (const item of dto.items) {
        await client.query(
          `INSERT INTO order_items (order_id, seller_id, product_id, quantity, unit_price_cents)
           VALUES ($1, $2, $3, $4, $5)`,
          [orderId, sellerId, item.productId, item.quantity, item.unitPriceCents],
        );
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }

    const order = await this.get(sellerId, orderId);
    if (this.bus.connected) {
      const data: OrderPlacedEventData = {
        orderId: order.id,
        sellerId,
        items: order.items,
        totalCents: order.totalCents,
        currency: order.currency,
      };
      await this.bus
        .publish(NatsSubjects.orders.orderPlaced, sellerId, data)
        .catch((err: Error) => this.logger.error(`Failed to publish order.placed: ${err.message}`));
    } else {
      this.logger.warn('NATS not connected; orders.order.placed not published');
    }
    return order;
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
