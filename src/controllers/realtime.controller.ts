import { z } from "zod";
import { REALTIME_SSE_EVENT, RealtimeEventResource } from "@/dto/realtime";
import { authSession } from "@/lib/auth/session";
import { ForbiddenError } from "@/lib/errors";
import { parseInput } from "@/lib/validation";
import { groupMembersService } from "@/services/group-members.service";
import { realtimeService } from "@/services/realtime.service";
import { SSE_WIRE } from "@/types/realtime";

const STREAM_MAX_LIFETIME_MS = 50_000;
const STREAM_HEARTBEAT_MS = 20_000;

async function openStream(
  rawInput: unknown = {},
  signal?: AbortSignal,
): Promise<ReadableStream<Uint8Array>> {
  const request = parseInput(
    z
      .object({
        groupId: z.string().uuid().optional(),
      })
      .optional()
      .default({}),
    rawInput,
  );

  const userId = await authSession.getUserId();

  let allowedGroupIds: ReadonlySet<string>;
  if (request.groupId) {
    const membership = await groupMembersService.getByGroupAndUser(
      request.groupId,
      userId,
    );
    if (!membership) {
      throw new ForbiddenError();
    }
    allowedGroupIds = new Set<string>([request.groupId]);
  } else {
    const memberships = await groupMembersService.listByUser(userId);
    allowedGroupIds = new Set<string>(memberships.map((m) => m.group_id));
  }

  const encoder = new TextEncoder();
  let cleanupStream: (() => void) | null = null;

  return new ReadableStream<Uint8Array>({
    async start(controller): Promise<void> {
      let closed = false;
      let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
      let lifetimeTimer: ReturnType<typeof setTimeout> | null = null;
      let unsubscribe: (() => void) | null = null;

      const closeStream = (): void => {
        if (closed) return;
        closed = true;
        if (heartbeatTimer !== null) {
          clearInterval(heartbeatTimer);
          heartbeatTimer = null;
        }
        if (lifetimeTimer !== null) {
          clearTimeout(lifetimeTimer);
          lifetimeTimer = null;
        }
        if (signal) {
          signal.removeEventListener(SSE_WIRE.ABORT_EVENT, handleAbort);
        }
        if (unsubscribe) {
          const fn = unsubscribe;
          unsubscribe = null;
          fn();
        }
        if (controller.desiredSize !== null) {
          controller.close();
        }
      };

      const handleAbort = (): void => {
        closeStream();
      };

      cleanupStream = closeStream;

      if (signal?.aborted) {
        closeStream();
        return;
      }

      if (signal) {
        signal.addEventListener(SSE_WIRE.ABORT_EVENT, handleAbort, {
          once: true,
        });
      }

      const enqueueChunk = (text: string): void => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          closeStream();
        }
      };

      enqueueChunk(SSE_WIRE.RETRY_CONNECTED);

      try {
        unsubscribe = await realtimeService.subscribeToEvents(
          userId,
          allowedGroupIds,
          (event) => {
            const resource = RealtimeEventResource.from(event);
            const frame = [
              SSE_WIRE.ID_PREFIX,
              resource.id,
              SSE_WIRE.NEWLINE,
              SSE_WIRE.EVENT_PREFIX,
              resource.event,
              SSE_WIRE.NEWLINE,
              SSE_WIRE.DATA_PREFIX,
              JSON.stringify(resource),
              SSE_WIRE.FRAME_END,
            ].join(String());
            enqueueChunk(frame);
          },
        );
      } catch {
        closeStream();
        return;
      }

      if (closed) {
        if (unsubscribe) {
          const fn = unsubscribe;
          unsubscribe = null;
          fn();
        }
        return;
      }

      heartbeatTimer = setInterval(() => {
        enqueueChunk(SSE_WIRE.PING);
      }, STREAM_HEARTBEAT_MS);

      lifetimeTimer = setTimeout(() => {
        const reconnectFrame = [
          SSE_WIRE.EVENT_PREFIX,
          REALTIME_SSE_EVENT.RECONNECT,
          SSE_WIRE.NEWLINE,
          SSE_WIRE.DATA_PREFIX,
          SSE_WIRE.EMPTY_JSON,
          SSE_WIRE.FRAME_END,
        ].join(String());
        enqueueChunk(reconnectFrame);
        closeStream();
      }, STREAM_MAX_LIFETIME_MS);
    },
    cancel(): void {
      if (cleanupStream) {
        cleanupStream();
      }
    },
  });
}

export const realtimeController = {
  openStream,
};
