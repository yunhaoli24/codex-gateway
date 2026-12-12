import { defineStore, skipHydrate } from "pinia";
import { useAccountLocalStorage } from "@/composables/storage/useAccountLocalStorage";

export const useTimelinePreferencesStore = defineStore("timeline-preferences", () => {
  const showModerationMetadata = useAccountLocalStorage("show-moderation-metadata", false);
  return { showModerationMetadata: skipHydrate(showModerationMetadata) };
});
