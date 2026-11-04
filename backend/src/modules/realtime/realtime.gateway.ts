import { Inject, Logger } from '@nestjs/common';
import { OnGatewayConnection, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { ENV } from '../../config/config.module';
import type { Env } from '../../config/env';

export type RealtimeEvent = 'notification:new' | 'message:new' | 'conversation:read' | 'order:updated';

/**
 * Socket.IO endpoint at `/realtime`. Clients authenticate with their access
 * token in the handshake (`auth: { token }`); each socket joins a private
 * `user:<id>` room and the server only ever emits to those rooms, so one user
 * can never subscribe to another user's events.
 */
@WebSocketGateway({ namespace: '/realtime', cors: { origin: (process.env.CORS_ORIGINS ?? 'http://localhost:4200').split(','), credentials: true } })
export class RealtimeGateway implements OnGatewayConnection {
  private readonly logger = new Logger(RealtimeGateway.name);
  @WebSocketServer() server: Server;

  constructor(
    private readonly auth: JwtAuthGuard,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async handleConnection(socket: Socket): Promise<void> {
    const token = (socket.handshake.auth?.token as string | undefined) ?? '';
    try {
      const user = await this.auth.authenticate(token);
      socket.data.userId = user.id;
      await socket.join(room(user.id));
      socket.emit('ready', { userId: user.id });
    } catch (err) {
      socket.emit('auth_error', { code: (err as { code?: string }).code ?? 'TOKEN_INVALID' });
      socket.disconnect(true);
    }
  }

  emitToUser(userId: string, event: RealtimeEvent, payload: unknown): void {
    this.server?.to(room(userId)).emit(event, payload);
  }

  /** Signs every open socket of a user out (password change, suspension). */
  disconnectUser(userId: string): void {
    this.server?.in(room(userId)).disconnectSockets(true);
  }
}

const room = (userId: string) => `user:${userId}`;
