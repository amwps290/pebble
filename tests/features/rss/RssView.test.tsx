import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import RssView from "../../../src/features/rss/RssView";
import { useRssStore } from "../../../src/stores/rss.store";
import type { RssFeed, RssItem, RssItemSummary } from "../../../src/lib/api";

const mocks = vi.hoisted(() => ({
  feeds: [] as RssFeed[],
  items: [] as RssItemSummary[],
  item: null as RssItem | null,
  feedsError: null as unknown,
  itemsError: null as unknown,
  itemError: null as unknown,
  addMutateAsync: vi.fn(),
  deleteMutateAsync: vi.fn(),
  refreshFeedMutate: vi.fn(),
  refreshAllMutate: vi.fn(),
  markReadMutate: vi.fn(),
  markStarredMutate: vi.fn(),
  markAllReadMutate: vi.fn(),
}));

vi.mock("react-i18next", () => ({
  initReactI18next: {
    type: "3rdParty",
    init: vi.fn(),
  },
  useTranslation: () => ({
    t: (_key: string, fallback?: string) => fallback ?? _key,
  }),
}));

vi.mock("../../../src/hooks/queries", () => ({
  RSS_ITEMS_PAGE_SIZE: 100,
  useRssFeedsQuery: () => ({
    data: mocks.feeds,
    isLoading: false,
    isSuccess: true,
    error: mocks.feedsError,
    refetch: vi.fn(),
  }),
  useRssItemsQuery: () => ({
    data: mocks.items,
    isLoading: false,
    isSuccess: true,
    error: mocks.itemsError,
  }),
  useRssItemQuery: () => ({
    data: mocks.item,
    isLoading: false,
    error: mocks.itemError,
  }),
}));

vi.mock("../../../src/hooks/mutations", () => ({
  useAddRssFeedMutation: () => ({
    mutateAsync: mocks.addMutateAsync,
    isPending: false,
    error: null,
  }),
  useDeleteRssFeedMutation: () => ({
    mutateAsync: mocks.deleteMutateAsync,
    isPending: false,
    error: null,
  }),
  useRefreshRssFeedMutation: () => ({
    mutate: mocks.refreshFeedMutate,
    isPending: false,
  }),
  useRefreshAllRssFeedsMutation: () => ({
    mutate: mocks.refreshAllMutate,
    isPending: false,
  }),
  useMarkRssItemReadMutation: () => ({
    mutate: mocks.markReadMutate,
    isPending: false,
  }),
  useMarkRssItemStarredMutation: () => ({
    mutate: mocks.markStarredMutate,
    isPending: false,
  }),
  useMarkAllRssItemsReadMutation: () => ({
    mutate: mocks.markAllReadMutate,
    isPending: false,
  }),
}));

vi.mock("../../../src/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../src/lib/api")>();
  return {
    ...actual,
    openExternalUrl: vi.fn().mockResolvedValue(undefined),
  };
});

function feed(overrides: Partial<RssFeed> = {}): RssFeed {
  return {
    id: "feed-1",
    url: "https://example.com/feed.xml",
    title: "Example Feed",
    site_url: "https://example.com",
    description: null,
    etag: null,
    last_modified: null,
    last_fetched_at: null,
    last_success_at: null,
    last_error: null,
    unread_count: 1,
    created_at: 1,
    updated_at: 1,
    ...overrides,
  };
}

function itemSummary(overrides: Partial<RssItemSummary> = {}): RssItemSummary {
  return {
    id: "item-1",
    feed_id: "feed-1",
    feed_title: "Example Feed",
    guid: "guid-1",
    url: "https://example.com/post",
    title: "First item",
    author: "Ada",
    summary: "Summary",
    published_at: 1,
    is_read: false,
    read_at: null,
    is_starred: false,
    created_at: 1,
    updated_at: 1,
    ...overrides,
  };
}

function fullItem(overrides: Partial<RssItem> = {}): RssItem {
  return {
    ...itemSummary({ is_read: true }),
    content_html: "<p>Article body</p>",
    content_text: null,
    ...overrides,
  };
}

describe("RssView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.feeds = [];
    mocks.items = [];
    mocks.item = null;
    mocks.feedsError = null;
    mocks.itemsError = null;
    mocks.itemError = null;
    useRssStore.setState({
      selectedFeedId: null,
      selectedItemId: null,
      unreadOnly: false,
      starredOnly: false,
    });
  });

  it("shows an empty state and opens the add feed dialog", () => {
    render(<RssView />);

    expect(screen.getByText("No RSS feeds")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Add feed" }));

    expect(screen.getByRole("textbox", { name: "Feed URL" })).toBeTruthy();
  });

  it("selects an unread item and marks it read", async () => {
    mocks.feeds = [feed()];
    mocks.items = [itemSummary()];

    render(<RssView />);

    fireEvent.click(screen.getByRole("button", { name: /First item/ }));

    await waitFor(() => {
      expect(useRssStore.getState().selectedItemId).toBe("item-1");
    });
    expect(mocks.markReadMutate).toHaveBeenCalledWith({ itemId: "item-1", isRead: true });
  });

  it("toggles read state from the reader toolbar", () => {
    mocks.feeds = [feed()];
    mocks.items = [itemSummary({ is_read: true })];
    mocks.item = fullItem({ is_read: true });
    useRssStore.setState({ selectedItemId: "item-1" });

    render(<RssView />);

    fireEvent.click(screen.getByRole("button", { name: "Mark unread" }));

    expect(mocks.markReadMutate).toHaveBeenCalledWith({ itemId: "item-1", isRead: false });
  });

  it("toggles saved state from the reader toolbar", () => {
    mocks.feeds = [feed()];
    mocks.items = [itemSummary({ is_read: true })];
    mocks.item = fullItem({ is_read: true, is_starred: false });
    useRssStore.setState({ selectedItemId: "item-1" });

    render(<RssView />);

    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(mocks.markStarredMutate).toHaveBeenCalledWith({ itemId: "item-1", isStarred: true });
  });

  it("toggles the saved-only filter", () => {
    mocks.feeds = [feed()];
    mocks.items = [itemSummary({ is_starred: true })];

    render(<RssView />);

    fireEvent.click(screen.getByRole("button", { name: "Saved" }));

    expect(useRssStore.getState().starredOnly).toBe(true);
  });

  it("renders plain content stored in the html field as text", () => {
    mocks.feeds = [feed()];
    mocks.items = [itemSummary({ is_read: true })];
    mocks.item = fullItem({
      is_read: true,
      content_html: "first line\nsecond line",
      content_text: null,
    });
    useRssStore.setState({ selectedItemId: "item-1" });

    render(<RssView />);

    expect(screen.getByText(/first line/)).toBeTruthy();
    expect(screen.getByText(/second line/)).toBeTruthy();
  });
});
