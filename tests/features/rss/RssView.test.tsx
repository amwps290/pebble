import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import RssView from "../../../src/features/rss/RssView";
import { useConfirmStore } from "../../../src/stores/confirm.store";
import { useRssStore } from "../../../src/stores/rss.store";
import type { RssFeed, RssItem, RssItemSummary } from "../../../src/lib/api";

const mocks = vi.hoisted(() => ({
  feeds: [] as RssFeed[],
  items: [] as RssItemSummary[],
  item: null as RssItem | null,
  feedsError: null as unknown,
  itemsError: null as unknown,
  itemError: null as unknown,
  rssItemsQueryArgs: [] as unknown[][],
  addMutateAsync: vi.fn(),
  deleteMutateAsync: vi.fn(),
  exportOpmlMutateAsync: vi.fn(),
  importOpmlMutateAsync: vi.fn(),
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
  useRssItemsQuery: (...args: unknown[]) => {
    mocks.rssItemsQueryArgs.push(args);
    return {
      data: mocks.items,
      isLoading: false,
      isSuccess: true,
      error: mocks.itemsError,
    };
  },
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
  useExportRssOpmlMutation: () => ({
    mutateAsync: mocks.exportOpmlMutateAsync,
    isPending: false,
  }),
  useImportRssOpmlMutation: () => ({
    mutateAsync: mocks.importOpmlMutateAsync,
    isPending: false,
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
    category: null,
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
    mocks.rssItemsQueryArgs = [];
    mocks.exportOpmlMutateAsync.mockResolvedValue("<opml version=\"2.0\" />");
    mocks.importOpmlMutateAsync.mockResolvedValue({
      added_count: 1,
      skipped_count: 0,
      error_count: 0,
      feeds: [feed()],
      errors: [],
    });
    useRssStore.setState({
      selectedFeedId: null,
      selectedItemId: null,
      unreadOnly: false,
      starredOnly: false,
    });
    useConfirmStore.setState({
      isOpen: false,
      resolve: null,
      confirm: vi.fn().mockResolvedValue(true),
    });
  });

  it("shows an empty state and opens the add feed dialog", () => {
    render(<RssView />);

    expect(screen.getByText("No RSS feeds")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Add feed" }));

    expect(screen.getByRole("textbox", { name: "Feed URL" })).toBeTruthy();
  });

  it("allows OPML import from the empty state", async () => {
    render(<RssView />);

    expect(screen.getByRole("button", { name: "Import OPML" })).toBeTruthy();

    const input = screen.getByTestId("rss-opml-input") as HTMLInputElement;
    const file = new File(["<opml version=\"2.0\" />"], "feeds.opml", { type: "text/xml" });
    Object.defineProperty(file, "text", {
      configurable: true,
      value: vi.fn().mockResolvedValue("<opml version=\"2.0\" />"),
    });
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => {
      expect(mocks.importOpmlMutateAsync).toHaveBeenCalledWith("<opml version=\"2.0\" />");
    });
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

  it("selects a feed from the RSS view feed pane", () => {
    mocks.feeds = [
      feed(),
      feed({
        id: "feed-2",
        url: "https://example.org/feed.xml",
        title: "Another Feed",
        unread_count: 0,
      }),
    ];

    render(<RssView />);

    fireEvent.click(screen.getByRole("button", { name: /Another Feed/ }));

    expect(useRssStore.getState().selectedFeedId).toBe("feed-2");
  });

  it("refreshes all feeds from the RSS view when no feed is selected", () => {
    mocks.feeds = [feed()];

    render(<RssView />);

    fireEvent.click(screen.getAllByRole("button", { name: "Refresh all" })[0]);

    expect(mocks.refreshAllMutate).toHaveBeenCalled();
  });

  it("refreshes the selected feed from the RSS view toolbar", () => {
    mocks.feeds = [feed()];
    useRssStore.setState({ selectedFeedId: "feed-1" });

    render(<RssView />);

    fireEvent.click(screen.getByRole("button", { name: "Refresh feed" }));

    expect(mocks.refreshFeedMutate).toHaveBeenCalledWith("feed-1");
  });

  it("exports OPML from the RSS view feed pane", async () => {
    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    const originalAnchorClick = HTMLAnchorElement.prototype.click;
    const createObjectURL = vi.fn().mockReturnValue("blob:opml");
    const revokeObjectURL = vi.fn();
    const anchorClick = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
    Object.defineProperty(HTMLAnchorElement.prototype, "click", { configurable: true, value: anchorClick });
    mocks.feeds = [feed()];

    render(<RssView />);

    fireEvent.click(screen.getByRole("button", { name: "Export OPML" }));

    await waitFor(() => {
      expect(mocks.exportOpmlMutateAsync).toHaveBeenCalled();
    });
    expect(createObjectURL).toHaveBeenCalled();
    expect(anchorClick).toHaveBeenCalled();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:opml");
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: originalCreateObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: originalRevokeObjectURL });
    Object.defineProperty(HTMLAnchorElement.prototype, "click", { configurable: true, value: originalAnchorClick });
  });

  it("imports OPML from a selected file", async () => {
    mocks.feeds = [feed()];
    const imported = feed({ id: "feed-imported", title: "Imported Feed" });
    mocks.importOpmlMutateAsync.mockResolvedValue({
      added_count: 1,
      skipped_count: 0,
      error_count: 0,
      feeds: [imported],
      errors: [],
    });

    render(<RssView />);

    const input = screen.getByTestId("rss-opml-input") as HTMLInputElement;
    const file = new File(["<opml version=\"2.0\" />"], "feeds.opml", { type: "text/xml" });
    Object.defineProperty(file, "text", {
      configurable: true,
      value: vi.fn().mockResolvedValue("<opml version=\"2.0\" />"),
    });
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => {
      expect(mocks.importOpmlMutateAsync).toHaveBeenCalledWith("<opml version=\"2.0\" />");
    });
    await waitFor(() => {
      expect(useRssStore.getState().selectedFeedId).toBe("feed-imported");
    });
  });

  it("shows OPML import error details after a partial import", async () => {
    mocks.feeds = [feed()];
    mocks.importOpmlMutateAsync.mockResolvedValue({
      added_count: 1,
      skipped_count: 1,
      error_count: 2,
      feeds: [feed({ id: "feed-imported", title: "Imported Feed" })],
      errors: ["https://bad.example/feed.xml: Invalid RSS/Atom feed", "https://slow.example/rss: timeout"],
    });

    render(<RssView />);

    const input = screen.getByTestId("rss-opml-input") as HTMLInputElement;
    const file = new File(["<opml version=\"2.0\" />"], "feeds.opml", { type: "text/xml" });
    Object.defineProperty(file, "text", {
      configurable: true,
      value: vi.fn().mockResolvedValue("<opml version=\"2.0\" />"),
    });
    fireEvent.change(input, { target: { files: [file] } });

    expect(await screen.findByText("OPML import report")).toBeTruthy();
    expect(screen.getByText("https://bad.example/feed.xml: Invalid RSS/Atom feed")).toBeTruthy();
    expect(screen.getByText("https://slow.example/rss: timeout")).toBeTruthy();
  });

  it("groups RSS feeds by imported OPML category", () => {
    mocks.feeds = [
      feed({ id: "feed-rust", title: "Rust Feed", category: "Tech / Rust", unread_count: 2 }),
      feed({ id: "feed-news", title: "News Feed", category: "News", unread_count: 1 }),
      feed({ id: "feed-plain", title: "Plain Feed", category: null, unread_count: 0 }),
    ];

    render(<RssView />);

    expect(screen.getByText("Tech / Rust")).toBeTruthy();
    expect(screen.getByText("News")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Plain Feed/ })).toBeTruthy();
  });

  it("deletes a feed from the RSS view feed pane after confirmation", async () => {
    mocks.feeds = [feed()];
    useRssStore.setState({ selectedFeedId: "feed-1" });

    render(<RssView />);

    fireEvent.click(screen.getByLabelText("Delete feed"));

    await waitFor(() => {
      expect(mocks.deleteMutateAsync).toHaveBeenCalledWith("feed-1");
    });
    expect(useRssStore.getState().selectedFeedId).toBeNull();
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

  it("loads more RSS items by increasing the item query limit", async () => {
    mocks.feeds = [feed()];
    mocks.items = Array.from({ length: 100 }, (_, index) =>
      itemSummary({
        id: `item-${index + 1}`,
        guid: `guid-${index + 1}`,
        title: `Item ${index + 1}`,
      }),
    );

    render(<RssView />);

    expect(mocks.rssItemsQueryArgs.at(-1)?.[4]).toBe(100);

    fireEvent.click(screen.getByRole("button", { name: "Load more" }));

    await waitFor(() => {
      expect(mocks.rssItemsQueryArgs.at(-1)?.[4]).toBe(200);
    });
  });

  it("filters RSS items by search text", async () => {
    mocks.feeds = [feed()];
    mocks.items = [itemSummary()];

    render(<RssView />);

    fireEvent.change(screen.getByRole("searchbox", { name: "Search articles" }), {
      target: { value: "rust" },
    });

    await waitFor(() => {
      expect(mocks.rssItemsQueryArgs.at(-1)?.[3]).toBe("rust");
    });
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
