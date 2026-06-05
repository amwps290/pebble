import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  useMarkRssItemReadMutation,
  useMarkRssItemStarredMutation,
} from "../../src/hooks/mutations/useRssMutations";
import { markRssItemRead, markRssItemStarred } from "../../src/lib/api";

vi.mock("../../src/lib/api", () => ({
  markRssItemRead: vi.fn().mockResolvedValue(undefined),
  markRssItemStarred: vi.fn().mockResolvedValue(undefined),
}));

describe("useRssMutations", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("invalidates feeds, item lists, and the selected RSS item after read changes", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const invalidateQueries = vi.spyOn(queryClient, "invalidateQueries");
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(() => useMarkRssItemReadMutation(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({ itemId: "item-1", isRead: true });
    });

    expect(markRssItemRead).toHaveBeenCalledWith("item-1", true);
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ["rss-feeds"] });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ["rss-items"] });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ["rss-item", "item-1"] });
  });

  it("invalidates RSS item lists and selected item after starred changes", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const invalidateQueries = vi.spyOn(queryClient, "invalidateQueries");
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(() => useMarkRssItemStarredMutation(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({ itemId: "item-1", isStarred: true });
    });

    expect(markRssItemStarred).toHaveBeenCalledWith("item-1", true);
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ["rss-items"] });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ["rss-item", "item-1"] });
  });
});
