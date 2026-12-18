import { gatewayLog } from "../logging";

type ConfigChange = "config.pinnedThreads.changed" | "config.sidebar.changed";
type PinnedThreadSubscriber = (type: ConfigChange) => void;

class PinnedThreadEvents {
  private readonly subscribersByUser = new Map<number, Set<PinnedThreadSubscriber>>();

  publish(userId: number, type: ConfigChange = "config.pinnedThreads.changed") {
    for (const subscriber of this.subscribersByUser.get(userId) ?? []) {
      try {
        subscriber(type);
      } catch (error) {
        gatewayLog("warn", "gateway", "pinned thread subscriber failed", {
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  subscribe(userId: number, subscriber: PinnedThreadSubscriber) {
    const subscribers = this.subscribersByUser.get(userId) ?? new Set<PinnedThreadSubscriber>();
    subscribers.add(subscriber);
    this.subscribersByUser.set(userId, subscribers);
    return () => {
      subscribers.delete(subscriber);
      if (!subscribers.size) this.subscribersByUser.delete(userId);
    };
  }
}

export const pinnedThreadEvents = new PinnedThreadEvents();
