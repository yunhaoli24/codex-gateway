import { EventEmitter } from "@posva/event-emitter";
import type { RealtimeServerMessage } from "~~/shared/types";

type ThreadRemovedMessage = Extract<RealtimeServerMessage, { type: "thread.removed" }>;
const events = new EventEmitter<{ removed: { userId: number; message: ThreadRemovedMessage } }>();

export const threadRemovalEvents = {
  publish(userId: number, hostId: number, threadId: string) {
    events.emit("removed", { userId, message: { type: "thread.removed", hostId, threadId } });
  },
  subscribe(userId: number, callback: (message: ThreadRemovedMessage) => void) {
    return events.on("removed", (event) => {
      if (event.userId === userId) callback(event.message);
    });
  },
};
