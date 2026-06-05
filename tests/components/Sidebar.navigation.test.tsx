import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Sidebar from "../../src/components/Sidebar";
import { useComposeStore } from "../../src/stores/compose.store";
import { useConfirmStore } from "../../src/stores/confirm.store";
import { useMailStore } from "../../src/stores/mail.store";
import { useRssStore } from "../../src/stores/rss.store";
import { useUIStore } from "../../src/stores/ui.store";
import type { RssFeed } from "../../src/lib/api";

const mocks = vi.hoisted(() => ({
  rssFeeds: [] as RssFeed[],
}));

vi.mock("react-i18next", () => ({
  initReactI18next: {
    type: "3rdParty",
    init: vi.fn(),
  },
  useTranslation: () => ({
    t: (key: string, fallback?: string) => {
      const labels: Record<string, string> = {
        "search.title": "Search",
        "sidebar.navigation": "Sidebar",
        "sidebar.search": "Search",
        "sidebar.mail": "Mail",
        "sidebar.mailFolders": "Mail folders",
        "sidebar.tools": "Tools",
        "sidebar.inbox": "Inbox",
        "sidebar.sent": "Sent",
        "sidebar.drafts": "Drafts",
        "sidebar.trash": "Trash",
        "sidebar.archive": "Archive",
        "sidebar.spam": "Spam",
        "sidebar.starred": "Starred",
        "sidebar.snoozed": "Snoozed",
        "sidebar.rss": "RSS",
        "sidebar.kanban": "Kanban",
        "sidebar.settings": "Settings",
      };
      return labels[key] ?? fallback ?? key;
    },
  }),
}));

vi.mock("../../src/hooks/queries", () => ({
  useAccountsQuery: () => ({
    data: [
      {
        id: "account-1",
        email: "user@example.com",
        display_name: "User",
        provider: "imap",
        created_at: 1,
        updated_at: 1,
      },
    ],
  }),
  useFoldersForAccountsQuery: () => ({
    data: [
      {
        id: "folder-inbox",
        account_id: "account-1",
        remote_id: "INBOX",
        name: "Inbox",
        folder_type: "folder",
        role: "inbox",
        parent_id: null,
        color: null,
        is_system: true,
        sort_order: 0,
      },
    ],
    isFetched: true,
  }),
  useRssFeedsQuery: () => ({
    data: mocks.rssFeeds,
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  }),
}));

vi.mock("../../src/hooks/queries/useFolderUnreadCounts", () => ({
  useFolderUnreadCountsForAccounts: () => ({ data: {} }),
}));

vi.mock("../../src/hooks/mutations", () => ({
  useAddRssFeedMutation: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
    error: null,
  }),
  useDeleteRssFeedMutation: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
    error: null,
  }),
  useRefreshAllRssFeedsMutation: () => ({
    mutate: vi.fn(),
    isPending: false,
  }),
}));

describe("Sidebar navigation", () => {
  beforeEach(() => {
    useUIStore.setState({
      sidebarCollapsed: false,
      activeView: "compose",
      previousView: "inbox",
      showFolderUnreadCount: false,
    });
    useMailStore.setState({
      activeAccountId: "account-1",
      activeFolderId: "folder-inbox",
    });
    useComposeStore.setState({
      composeMode: "new",
      composeReplyTo: null,
      composeDirty: true,
      showComposeLeaveConfirm: false,
      pendingView: null,
    });
    useConfirmStore.setState({
      confirm: vi.fn().mockResolvedValue(true),
    });
    useRssStore.setState({
      selectedFeedId: null,
      selectedItemId: null,
      unreadOnly: false,
    });
    mocks.rssFeeds = [];
  });

  it.each([
    ["Snoozed", "snoozed"],
    ["All feeds", "rss"],
    ["Kanban", "kanban"],
    ["Settings", "settings"],
  ] as const)("switches to the %s view from sidebar navigation", async (label, view) => {
    useUIStore.setState({ activeView: "inbox" });
    useComposeStore.setState({ composeDirty: false, composeMode: null });

    render(<Sidebar />);

    fireEvent.click(screen.getByRole("button", { name: label }));

    await waitFor(() => {
      expect(useUIStore.getState().activeView).toBe(view);
    });
  });

  it("keeps the sidebar from shrinking under wide message content", () => {
    render(<Sidebar />);

    const sidebar = screen.getByLabelText("Sidebar");

    expect(sidebar.style.flexShrink).toBe("0");
  });

  it("uses non-submit buttons for sidebar navigation actions", () => {
    render(<Sidebar />);

    expect(screen.getByRole("button", { name: "Snoozed" }).getAttribute("type")).toBe("button");
    expect(screen.getByRole("button", { name: "All feeds" }).getAttribute("type")).toBe("button");
    expect(screen.getByRole("button", { name: "Kanban" }).getAttribute("type")).toBe("button");
    expect(screen.getByRole("button", { name: "Settings" }).getAttribute("type")).toBe("button");
  });

  it("renders RSS feeds in the sidebar and selects a feed", async () => {
    useUIStore.setState({ activeView: "inbox" });
    useComposeStore.setState({ composeDirty: false, composeMode: null });
    mocks.rssFeeds = [{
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
      unread_count: 2,
      created_at: 1,
      updated_at: 1,
    }];

    render(<Sidebar />);

    fireEvent.click(screen.getByRole("button", { name: /Example Feed/ }));

    await waitFor(() => {
      expect(useUIStore.getState().activeView).toBe("rss");
    });
    expect(useRssStore.getState().selectedFeedId).toBe("feed-1");
  });

  it("collapses the Mail section without hiding RSS", () => {
    useUIStore.setState({ activeView: "inbox" });
    useComposeStore.setState({ composeDirty: false, composeMode: null });

    render(<Sidebar />);

    fireEvent.click(screen.getByRole("button", { name: "Mail" }));

    expect(screen.queryByRole("navigation", { name: "Mail folders" })).toBeNull();
    expect(screen.getByRole("button", { name: "All feeds" })).toBeTruthy();
  });

  it("collapses the RSS section without hiding Mail", () => {
    useUIStore.setState({ activeView: "inbox" });
    useComposeStore.setState({ composeDirty: false, composeMode: null });

    render(<Sidebar />);

    fireEvent.click(screen.getByRole("button", { name: "RSS" }));

    expect(screen.queryByRole("button", { name: "All feeds" })).toBeNull();
    expect(screen.getByRole("navigation", { name: "Mail folders" })).toBeTruthy();
  });

  it("leaves a dirty compose draft after confirming sidebar navigation", async () => {
    render(<Sidebar />);

    fireEvent.click(screen.getByRole("button", { name: "Settings" }));

    await waitFor(() => {
      expect(useUIStore.getState().activeView).toBe("settings");
    });
    expect(useComposeStore.getState().composeDirty).toBe(false);
    expect(useComposeStore.getState().showComposeLeaveConfirm).toBe(false);
    expect(useComposeStore.getState().pendingView).toBe(null);
  });
});
