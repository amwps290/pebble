import { create } from "zustand";

interface RssState {
  selectedFeedId: string | null;
  selectedItemId: string | null;
  unreadOnly: boolean;
  starredOnly: boolean;
  setSelectedFeedId: (feedId: string | null) => void;
  setSelectedItemId: (itemId: string | null) => void;
  setUnreadOnly: (unreadOnly: boolean) => void;
  setStarredOnly: (starredOnly: boolean) => void;
}

export const useRssStore = create<RssState>((set) => ({
  selectedFeedId: null,
  selectedItemId: null,
  unreadOnly: false,
  starredOnly: false,
  setSelectedFeedId: (feedId) => set({ selectedFeedId: feedId, selectedItemId: null }),
  setSelectedItemId: (itemId) => set({ selectedItemId: itemId }),
  setUnreadOnly: (unreadOnly) => set({ unreadOnly, selectedItemId: null }),
  setStarredOnly: (starredOnly) => set({ starredOnly, selectedItemId: null }),
}));
