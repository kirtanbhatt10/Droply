import type { Server, Socket } from 'socket.io';
import type { z } from 'zod';
import {
  ClientEvent,
  ErrorCode,
  LIMITS,
  peerDecisionSchema,
  peerKickSchema,
  roomCloseSchema,
  roomCreateSchema,
  roomJoinSchema,
  roomLeaveSchema,
  roomPreviewSchema,
  roomRejoinSchema,
  roomResumeSchema,
  roomStatusSchema,
  roomUpdateSchema,
  signalSchema,
  type Ack,
  type ClientEventName,
  type RoomStateValue,
} from '@droply/shared';
import type { AppConfig } from '../config/env.js';
import { RoomError, type RoomManager } from '../rooms/room-manager.js';
import type { Limiters } from '../services/rate-limiter.js';
import { clientIp } from '../utils/client-ip.js';
import { logTag } from '../utils/crypto.js';
import type { Logger } from '../utils/logger.js';
import { approximateSize, validate } from '../validation/validate.js';

export interface HandlerDeps {
  manager: RoomManager;
  limiters: Limiters;
  config: AppConfig;
  logger: Logger;
}

type AnyAck = (response: Ack<Record<string, unknown>>) => void;

/** Events that check a room credential and therefore feed the brute-force brake. */
const CREDENTIAL_EVENTS: ReadonlySet<ClientEventName> = new Set([
  ClientEvent.RoomPreview,
  ClientEvent.RoomJoin,
  ClientEvent.RoomRejoin,
  ClientEvent.RoomResume,
]);

export function registerSocketHandlers(io: Server, deps: HandlerDeps): void {
  const { manager, limiters, config, logger } = deps;
  const connectionsPerIp = new Map<string, number>();

  // Connection limit per client IP.
  io.use((socket, next) => {
    const ip = clientIp(socket.handshake.address, socket.handshake.headers, config.trustProxy);
    const count = connectionsPerIp.get(ip) ?? 0;
    if (count >= config.maxConnectionsPerIp) {
      logger.warn({ ip: logTag(ip) }, 'connection limit reached');
      next(new Error(ErrorCode.RateLimited));
      return;
    }
    connectionsPerIp.set(ip, count + 1);
    socket.data.ip = ip;
    socket.once('disconnect', () => {
      const remaining = (connectionsPerIp.get(ip) ?? 1) - 1;
      if (remaining <= 0) connectionsPerIp.delete(ip);
      else connectionsPerIp.set(ip, remaining);
    });
    next();
  });

  io.on('connection', (socket: Socket) => {
    const ip: string = socket.data.ip;
    const log = logger.child({ socket: logTag(socket.id), ip: logTag(ip) });
    log.debug('socket connected');

    function on<S extends z.ZodType>(
      event: ClientEventName,
      schema: S,
      handler: (data: z.output<S>) => Record<string, unknown> | void,
    ): void {
      socket.on(event, (payload: unknown, ack: unknown) => {
        // Every client event must carry an acknowledgement callback.
        if (typeof ack !== 'function') return;
        const reply = ack as AnyAck;

        const rate = limiters.socketEvents.consume(socket.id);
        if (!rate.allowed) {
          reply({ ok: false, error: ErrorCode.RateLimited, retryAfterMs: rate.retryAfterMs });
          return;
        }

        if (CREDENTIAL_EVENTS.has(event)) {
          const attempt = limiters.joinAttempts.consume(ip);
          if (!attempt.allowed || !limiters.authFailures.peek(ip)) {
            reply({
              ok: false,
              error: ErrorCode.RateLimited,
              retryAfterMs: attempt.retryAfterMs || 60_000,
            });
            return;
          }
        }
        if (event === ClientEvent.RoomCreate) {
          const create = limiters.roomCreate.consume(ip);
          if (!create.allowed) {
            reply({ ok: false, error: ErrorCode.RateLimited, retryAfterMs: create.retryAfterMs });
            return;
          }
        }

        if (approximateSize(payload) > LIMITS.SIGNALING_MAX_MESSAGE_BYTES) {
          reply({ ok: false, error: ErrorCode.InvalidPayload });
          return;
        }
        const parsed = validate(schema, payload);
        if (!parsed.ok) {
          log.debug({ event }, 'rejected invalid payload');
          reply({ ok: false, error: ErrorCode.InvalidPayload });
          return;
        }

        try {
          const result = handler(parsed.data) ?? {};
          reply({ ok: true, ...result });
        } catch (error) {
          if (error instanceof RoomError) {
            if (error.code === ErrorCode.RoomUnavailable && CREDENTIAL_EVENTS.has(event)) {
              limiters.authFailures.consume(ip);
            }
            log.debug({ event, code: error.code }, 'request refused');
            reply({ ok: false, error: error.code });
            return;
          }
          log.error({ event, err: error }, 'unhandled error in socket handler');
          reply({ ok: false, error: ErrorCode.Internal });
        }
      });
    }

    on(ClientEvent.RoomCreate, roomCreateSchema, (data) => {
      const result = manager.create(socket.id, ip, data);
      log.info({ room: logTag(result.room.roomId), group: data.allowGroup }, 'room created');
      return { ...result };
    });

    on(ClientEvent.RoomResume, roomResumeSchema, (data) => {
      const result = manager.resume(socket.id, data.roomId, data.ownerToken);
      log.info({ room: logTag(data.roomId) }, 'owner resumed');
      return { ...result };
    });

    on(ClientEvent.RoomUpdate, roomUpdateSchema, (data) => {
      manager.update(socket.id, data.roomId, data.fileCount, data.totalSize);
    });

    on(ClientEvent.RoomClose, roomCloseSchema, (data) => {
      manager.close(socket.id, data.roomId);
      log.info({ room: logTag(data.roomId) }, 'room closed by owner');
    });

    on(ClientEvent.RoomStatus, roomStatusSchema, (data) => {
      const state = manager.reportStatus(socket.id, data.roomId, data.state as RoomStateValue);
      return { state };
    });

    on(ClientEvent.RoomPreview, roomPreviewSchema, (data) => ({ ...manager.preview(data) }));

    on(ClientEvent.RoomJoin, roomJoinSchema, (data) => {
      const result = manager.join(
        socket.id,
        data.roomId,
        data.joinToken,
        data.label,
        socket.handshake.headers['user-agent'],
      );
      log.info({ room: logTag(data.roomId) }, 'join requested');
      return { ...result };
    });

    on(ClientEvent.RoomRejoin, roomRejoinSchema, (data) => ({
      ...manager.rejoin(socket.id, data.roomId, data.peerId, data.peerToken),
    }));

    on(ClientEvent.RoomLeave, roomLeaveSchema, (data) => {
      manager.leave(socket.id, data.roomId);
    });

    on(ClientEvent.PeerDecision, peerDecisionSchema, (data) => {
      const peer = manager.decide(socket.id, data.roomId, data.peerId, data.approve);
      log.info({ room: logTag(data.roomId), approved: data.approve }, 'join decision');
      return { peer };
    });

    on(ClientEvent.PeerKick, peerKickSchema, (data) => {
      manager.kick(socket.id, data.roomId, data.peerId);
    });

    on(ClientEvent.Signal, signalSchema, (data) => {
      manager.relay(socket.id, data.roomId, data.to, data.payload);
    });

    socket.on('disconnect', (reason) => {
      manager.disconnect(socket.id);
      limiters.socketEvents.reset(socket.id);
      log.debug({ reason }, 'socket disconnected');
    });
  });
}
