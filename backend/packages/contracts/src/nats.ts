import { randomUUID } from 'node:crypto';
import {
  AckPolicy,
  connect,
  DeliverPolicy,
  JSONCodec,
  NatsConnection,
  RetentionPolicy,
  StorageType,
} from 'nats';
import { DomainEvent, THRIFTED_STREAM, THRIFTED_STREAM_SUBJECTS } from './events';

const codec = JSONCodec<DomainEvent<unknown>>();

export interface EventBusOptions {
  servers: string;
  name: string;
  logger?: (message: string) => void;
}

export interface EventHandler<T> {
  (event: DomainEvent<T>): Promise<void>;
}

/**
 * Small JetStream helper shared by every domain service.
 * - ensures the THRIFTED stream exists
 * - publishes DomainEvent envelopes
 * - runs durable pull consumers with explicit acks
 */
export class EventBus {
  private nc?: NatsConnection;
  private stopped = false;

  constructor(private readonly options: EventBusOptions) {}

  get connected(): boolean {
    return !!this.nc && !this.nc.isClosed();
  }

  async connect(): Promise<void> {
    this.nc = await connect({
      servers: this.options.servers,
      name: this.options.name,
      maxReconnectAttempts: -1,
      reconnectTimeWait: 2000,
    });
    await this.ensureStream();
  }

  private async ensureStream(): Promise<void> {
    if (!this.nc) throw new Error('NATS not connected');
    const jsm = await this.nc.jetstreamManager();
    try {
      await jsm.streams.info(THRIFTED_STREAM);
    } catch {
      try {
        await jsm.streams.add({
          name: THRIFTED_STREAM,
          subjects: [...THRIFTED_STREAM_SUBJECTS],
          retention: RetentionPolicy.Limits,
          storage: StorageType.File,
        });
      } catch (err) {
        // Another service may have created it concurrently.
        await jsm.streams.info(THRIFTED_STREAM).catch(() => {
          throw err;
        });
      }
    }
  }

  async publish<T>(subject: string, sellerId: string, data: T): Promise<DomainEvent<T>> {
    if (!this.nc) throw new Error('NATS not connected');
    const event: DomainEvent<T> = {
      id: randomUUID(),
      type: subject,
      occurredAt: new Date().toISOString(),
      sellerId,
      data,
    };
    await this.nc.jetstream().publish(subject, codec.encode(event as DomainEvent<unknown>), {
      msgID: event.id,
    });
    return event;
  }

  /** Starts a durable consumer loop in the background. */
  async subscribe<T>(durable: string, subject: string, handler: EventHandler<T>): Promise<void> {
    if (!this.nc) throw new Error('NATS not connected');
    const jsm = await this.nc.jetstreamManager();
    try {
      await jsm.consumers.info(THRIFTED_STREAM, durable);
    } catch {
      await jsm.consumers.add(THRIFTED_STREAM, {
        durable_name: durable,
        filter_subject: subject,
        ack_policy: AckPolicy.Explicit,
        deliver_policy: DeliverPolicy.All,
        max_deliver: 10,
        ack_wait: 30 * 1_000_000_000,
      });
    }
    const consumer = await this.nc.jetstream().consumers.get(THRIFTED_STREAM, durable);
    const log = this.options.logger ?? (() => undefined);
    void (async () => {
      while (!this.stopped) {
        try {
          const messages = await consumer.consume();
          for await (const msg of messages) {
            if (this.stopped) break;
            try {
              const event = codec.decode(msg.data) as DomainEvent<T>;
              await handler(event);
              msg.ack();
            } catch (err) {
              log(`[${durable}] failed to handle ${msg.subject}: ${(err as Error).message}`);
              msg.nak(5000);
            }
          }
        } catch (err) {
          if (this.stopped) break;
          log(`[${durable}] consumer loop error: ${(err as Error).message}`);
          await new Promise((r) => setTimeout(r, 2000));
        }
      }
    })();
  }

  async close(): Promise<void> {
    this.stopped = true;
    if (this.nc && !this.nc.isClosed()) {
      await this.nc.drain();
    }
  }
}

/** Retries an async startup step (DB / NATS may boot after the service). */
export async function retry<T>(
  label: string,
  fn: () => Promise<T>,
  attempts = 30,
  delayMs = 2000,
  logger: (m: string) => void = console.log,
): Promise<T> {
  let lastError: unknown;
  for (let i = 1; i <= attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      logger(`${label} not ready (attempt ${i}/${attempts}): ${(err as Error).message}`);
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw lastError;
}
