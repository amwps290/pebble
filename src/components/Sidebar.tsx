import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Inbox,
  Send,
  FileEdit,
  Trash2,
  Archive,
  AlertTriangle,
  Folder,
  LayoutGrid,
  Settings,
  Search,
  Clock,
  Star,
  Radio,
  Plus,
  RefreshCw,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { useUIStore } from "../stores/ui.store";
import { isComposeDirty, useComposeStore } from "../stores/compose.store";
import { useConfirmStore } from "../stores/confirm.store";
import { useMailStore } from "../stores/mail.store";
import { useAccountsQuery, useFoldersForAccountsQuery, useRssFeedsQuery } from "../hooks/queries";
import {
  useAddRssFeedMutation,
  useDeleteRssFeedMutation,
  useRefreshAllRssFeedsMutation,
} from "../hooks/mutations";
import { useFolderUnreadCountsForAccounts } from "../hooks/queries/useFolderUnreadCounts";
import { useRssStore } from "../stores/rss.store";
import { useToastStore } from "../stores/toast.store";
import {
  ALL_ACCOUNTS_SELECT_VALUE,
  buildAllAccountsFolders,
  sortFoldersForSidebar,
  unreadCountForFolder,
} from "../lib/folderAggregation";
import { extractErrorMessage } from "../lib/extractErrorMessage";
import { RssAddFeedDialog } from "../features/rss/RssAddFeedDialog";
import type { Account, Folder as FolderType, RssFeed } from "../lib/api";

const EMPTY_ACCOUNTS: Account[] = [];
const EMPTY_FOLDERS: FolderType[] = [];

const ROLE_ICONS: Record<string, React.ReactNode> = {
  inbox: <Inbox size={16} />,
  sent: <Send size={16} />,
  drafts: <FileEdit size={16} />,
  trash: <Trash2 size={16} />,
  archive: <Archive size={16} />,
  spam: <AlertTriangle size={16} />,
};

function folderIcon(role: FolderType["role"]): React.ReactNode {
  return (role && ROLE_ICONS[role]) || <Folder size={16} />;
}

// Default folders shown when no account is configured
const DEFAULT_FOLDERS: { role: string; labelKey: string }[] = [
  { role: "inbox", labelKey: "sidebar.inbox" },
  { role: "sent", labelKey: "sidebar.sent" },
  { role: "archive", labelKey: "sidebar.archive" },
  { role: "drafts", labelKey: "sidebar.drafts" },
  { role: "trash", labelKey: "sidebar.trash" },
  { role: "spam", labelKey: "sidebar.spam" },
];

export default function Sidebar() {
  const { t } = useTranslation();
  const activeView = useUIStore((s) => s.activeView);
  const setActiveView = useUIStore((s) => s.setActiveView);
  const sidebarCollapsed = useUIStore((s) => s.sidebarCollapsed);
  const activeFolderId = useMailStore((s) => s.activeFolderId);
  const activeAccountId = useMailStore((s) => s.activeAccountId);
  const setActiveAccountId = useMailStore((s) => s.setActiveAccountId);
  const setActiveFolderId = useMailStore((s) => s.setActiveFolderId);
  const [mailExpanded, setMailExpanded] = useState(true);
  const [rssExpanded, setRssExpanded] = useState(true);
  const showMailContents = sidebarCollapsed || mailExpanded;

  const showUnread = useUIStore((s) => s.showFolderUnreadCount);
  const { data: accounts = EMPTY_ACCOUNTS } = useAccountsQuery();
  const allAccountsMode = accounts.length > 1 && !activeAccountId;
  const folderAccountIds = useMemo(
    () => activeAccountId ? [activeAccountId] : accounts.map((account) => account.id),
    [accounts, activeAccountId],
  );
  const { data: folders = EMPTY_FOLDERS, isFetched: foldersFetched } = useFoldersForAccountsQuery(folderAccountIds);
  const { data: unreadCounts = {} } = useFolderUnreadCountsForAccounts(folderAccountIds);
  const ROLE_LABELS: Record<string, string> = {
    inbox: t("sidebar.inbox"),
    sent: t("sidebar.sent"),
    drafts: t("sidebar.drafts"),
    trash: t("sidebar.trash"),
    archive: t("sidebar.archive"),
    spam: t("sidebar.spam"),
  };
  const folderLabel = (folder: FolderType) => (folder.role && ROLE_LABELS[folder.role]) || folder.name;

  const displayedFolders = useMemo(
    () => allAccountsMode ? buildAllAccountsFolders(folders) : folders,
    [allAccountsMode, folders],
  );
  const hasRealFolders = displayedFolders.length > 0;

  // Keep system folders stable across all-account and single-account views.
  const dedupedFolders = useMemo(() => {
    return sortFoldersForSidebar(displayedFolders);
  }, [displayedFolders]);

  // Auto-select the only account. With multiple accounts, null means the
  // combined "all accounts" mailbox.
  useEffect(() => {
    if (accounts.length === 1 && !activeAccountId) {
      setActiveAccountId(accounts[0].id);
    }
  }, [accounts, activeAccountId, setActiveAccountId]);

  // Auto-select inbox folder when folders load.
  // If the selected account has no folders, try the next account.
  useEffect(() => {
    if (displayedFolders.length > 0 && !activeFolderId) {
      const inbox = displayedFolders.find((f) => f.role === "inbox");
      setActiveFolderId((inbox ?? displayedFolders[0]).id);
    } else if (!allAccountsMode && foldersFetched && displayedFolders.length === 0 && activeAccountId && accounts.length > 1) {
      const idx = accounts.findIndex((a) => a.id === activeAccountId);
      const next = accounts[idx + 1] ?? accounts.find((a) => a.id !== activeAccountId);
      if (next) {
        setActiveAccountId(next.id);
      }
    }
  }, [displayedFolders, foldersFetched, activeFolderId, setActiveFolderId, accounts, activeAccountId, setActiveAccountId, allAccountsMode]);

  async function confirmDiscardDraft() {
    if (isComposeDirty()) {
      const confirmed = await useConfirmStore.getState().confirm({
        title: t("compose.discardDraft", "Discard draft"),
        message: t("compose.discardDraftConfirm", "You have an unsaved draft. Discard and leave?"),
        destructive: true,
      });
      return confirmed;
    }
    return true;
  }

  async function safeSetActiveView(view: Parameters<typeof setActiveView>[0]): Promise<boolean> {
    if (isComposeDirty()) {
      const confirmed = await confirmDiscardDraft();
      if (!confirmed) return false;
      useComposeStore.getState().discardComposeAndSetActiveView(view);
      return true;
    }
    setActiveView(view);
    return true;
  }

  async function handleFolderClick(folderId: string) {
    if (isComposeDirty()) {
      const confirmed = await confirmDiscardDraft();
      if (!confirmed) return;
      useComposeStore.getState().discardComposeAndSetActiveView("inbox");
      setActiveFolderId(folderId);
      return;
    }
    setActiveView("inbox");
    setActiveFolderId(folderId);
  }

  const buttonBase: React.CSSProperties = {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    borderRadius: "6px",
    padding: sidebarCollapsed ? "7px" : "6px 10px",
    width: "100%",
    border: "none",
    cursor: "pointer",
    fontSize: "13px",
    textAlign: "left",
    justifyContent: sidebarCollapsed ? "center" : "flex-start",
  };

  return (
    <aside
      aria-label={t("sidebar.navigation", "Sidebar")}
      style={{
        width: sidebarCollapsed ? "48px" : "200px",
        flexShrink: 0,
        backgroundColor: "var(--color-sidebar-bg)",
        borderRight: "1px solid var(--color-border)",
        transition: "width 150ms ease",
        display: "flex",
        flexDirection: "column",
        height: "100%",
        overflow: "hidden",
      }}
    >
      {/* Search button */}
      <nav aria-label={t("sidebar.search", "Search")} style={{ padding: "8px 6px 0", display: "flex", flexDirection: "column", gap: "1px" }}>
        <SidebarButton
          icon={<Search size={16} />}
          label={t("search.title", "Search")}
          isActive={activeView === "search"}
          collapsed={sidebarCollapsed}
          style={buttonBase}
          onClick={() => safeSetActiveView("search")}
        />
      </nav>

      <div
        className="scroll-region sidebar-sections-scroll"
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: "auto",
          paddingBottom: "6px",
        }}
      >
        {!sidebarCollapsed && (
          <SidebarSectionHeader
            label={t("sidebar.mail", "Mail")}
            expanded={mailExpanded}
            onToggle={() => setMailExpanded((expanded) => !expanded)}
          />
        )}

        {/* Account switcher */}
        {!sidebarCollapsed && showMailContents && accounts.length > 1 && (
          <div style={{ padding: "0 10px 8px" }}>
            <select
              aria-label={t("settings.emailAccounts", "Email Accounts")}
              value={activeAccountId || ALL_ACCOUNTS_SELECT_VALUE}
              onChange={(e) => {
                setActiveAccountId(e.target.value === ALL_ACCOUNTS_SELECT_VALUE ? null : e.target.value);
                setActiveFolderId(null);
              }}
              style={{
                width: "100%",
                padding: "6px 10px",
                fontSize: "13px",
                borderRadius: "8px",
                border: "1.5px solid color-mix(in srgb, var(--color-accent) 50%, var(--color-border))",
                backgroundColor: "color-mix(in srgb, var(--color-accent) 6%, transparent)",
                color: "var(--color-text-primary)",
                cursor: "pointer",
              }}
            >
              <option value={ALL_ACCOUNTS_SELECT_VALUE}>
                {t("sidebar.allAccounts", "All accounts")}
              </option>
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.email}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Folders section */}
        {showMailContents && (
          <nav
            className="sidebar-folder-scroll"
            aria-label={t("sidebar.mailFolders", "Mail folders")}
            style={{
              padding: "0 6px",
              display: "flex",
              flexDirection: "column",
              gap: "1px",
            }}
          >
            {hasRealFolders
              ? dedupedFolders.flatMap((folder) => {
                  const items: React.ReactNode[] = [];
                  if (folder.role === "drafts") {
                    items.push(
                      <SidebarButton
                        key="__starred__"
                        icon={<Star size={16} />}
                        label={t("sidebar.starred", "Starred")}
                        isActive={activeView === "starred"}
                        collapsed={sidebarCollapsed}
                        style={buttonBase}
                        onClick={() => safeSetActiveView("starred")}
                      />
                    );
                  }
                  const isActive = folder.id === activeFolderId && activeView === "inbox";
                  items.push(
                    <SidebarButton
                      key={folder.id}
                      icon={folderIcon(folder.role)}
                      label={folderLabel(folder)}
                      badge={showUnread ? unreadCountForFolder(folder.id, folders, unreadCounts) : undefined}
                      isActive={isActive}
                      collapsed={sidebarCollapsed}
                      style={buttonBase}
                      onClick={() => handleFolderClick(folder.id)}
                    />
                  );
                  return items;
                })
              : DEFAULT_FOLDERS.flatMap((df, index) => {
                  const items: React.ReactNode[] = [];
                  if (df.role === "drafts") {
                    items.push(
                      <SidebarButton
                        key="__starred__"
                        icon={<Star size={16} />}
                        label={t("sidebar.starred", "Starred")}
                        isActive={activeView === "starred"}
                        collapsed={sidebarCollapsed}
                        style={buttonBase}
                        onClick={() => safeSetActiveView("starred")}
                      />
                    );
                  }
                  items.push(
                    <SidebarButton
                      key={df.role}
                      icon={ROLE_ICONS[df.role] || <Folder size={16} />}
                      label={t(df.labelKey)}
                      isActive={index === 0 && activeView === "inbox"}
                      collapsed={sidebarCollapsed}
                      style={buttonBase}
                      onClick={() => safeSetActiveView("inbox")}
                    />
                  );
                  return items;
                })}
          </nav>
        )}

        <RssSidebarSection
          activeView={activeView}
          collapsed={sidebarCollapsed}
          expanded={rssExpanded}
          buttonBase={buttonBase}
          onActivateRss={() => safeSetActiveView("rss")}
          onToggle={() => setRssExpanded((expanded) => !expanded)}
        />
      </div>

      {/* Divider */}
      <div
        style={{
          height: "1px",
          backgroundColor: "var(--color-border)",
          margin: "0 6px",
        }}
      />

      {/* Bottom nav: Snoozed + Kanban + Settings */}
      <nav
        aria-label={t("sidebar.tools", "Tools")}
        style={{
          padding: "6px 6px 8px",
          display: "flex",
          flexDirection: "column",
          gap: "1px",
        }}
      >
        <SidebarButton
          icon={<Clock size={16} />}
          label={t("sidebar.snoozed", "Snoozed")}
          isActive={activeView === "snoozed"}
          collapsed={sidebarCollapsed}
          style={buttonBase}
          onClick={() => safeSetActiveView("snoozed")}
        />
        <SidebarButton
          icon={<LayoutGrid size={16} />}
          label={t("sidebar.kanban", "Kanban")}
          isActive={activeView === "kanban"}
          collapsed={sidebarCollapsed}
          style={buttonBase}
          onClick={() => safeSetActiveView("kanban")}
        />
        <SidebarButton
          icon={<Settings size={16} />}
          label={t("sidebar.settings", "Settings")}
          isActive={activeView === "settings"}
          collapsed={sidebarCollapsed}
          style={buttonBase}
          onClick={() => safeSetActiveView("settings")}
        />
      </nav>
    </aside>
  );
}

function SidebarSectionHeader({
  label,
  expanded,
  onToggle,
}: {
  label: string;
  expanded: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className="sidebar-section-header"
      aria-expanded={expanded}
      onClick={onToggle}
    >
      {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
      <span>{label}</span>
    </button>
  );
}

function RssSidebarSection({
  activeView,
  collapsed,
  expanded,
  buttonBase,
  onActivateRss,
  onToggle,
}: {
  activeView: string;
  collapsed: boolean;
  expanded: boolean;
  buttonBase: React.CSSProperties;
  onActivateRss: () => Promise<boolean>;
  onToggle: () => void;
}) {
  const { t } = useTranslation();
  const selectedFeedId = useRssStore((s) => s.selectedFeedId);
  const setSelectedFeedId = useRssStore((s) => s.setSelectedFeedId);
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const feedsQuery = useRssFeedsQuery();
  const addFeed = useAddRssFeedMutation();
  const deleteFeed = useDeleteRssFeedMutation();
  const refreshAll = useRefreshAllRssFeedsMutation();

  const feeds = feedsQuery.data ?? [];
  const totalUnread = feeds.reduce((total, feed) => total + feed.unread_count, 0);
  const feedGroups = useMemo(() => groupRssFeedsByCategory(feeds), [feeds]);

  async function handleSelectFeed(feedId: string | null) {
    const activated = await onActivateRss();
    if (!activated) return;
    setSelectedFeedId(feedId);
  }

  async function handleAddClick() {
    const activated = await onActivateRss();
    if (!activated) return;
    setAddDialogOpen(true);
  }

  async function handleAddFeed(url: string) {
    const feed = await addFeed.mutateAsync(url);
    setSelectedFeedId(feed.id);
    setAddDialogOpen(false);
    if (feed.last_error) {
      useToastStore.getState().addToast({
        message: t("rss.addedWithError", "Feed added, but refresh failed"),
        type: "info",
      });
    }
  }

  async function handleDeleteFeed(feed: RssFeed) {
    const confirmed = await useConfirmStore.getState().confirm({
      title: t("rss.deleteFeed", "Delete feed"),
      message: t("rss.deleteFeedConfirm", "Delete {{title}} and its saved articles?", {
        title: feed.title || feed.url,
      }),
      destructive: true,
      confirmLabel: t("common.delete", "Delete"),
    });
    if (!confirmed) return;
    await deleteFeed.mutateAsync(feed.id);
    if (selectedFeedId === feed.id) {
      setSelectedFeedId(null);
    }
  }

  if (collapsed) {
    return (
      <nav
        aria-label={t("rss.title", "RSS")}
        style={{ padding: "8px 6px 0", display: "flex", flexDirection: "column", gap: "1px" }}
      >
        <SidebarButton
          icon={<Radio size={16} />}
          label={t("sidebar.rss", "RSS")}
          badge={totalUnread}
          isActive={activeView === "rss"}
          collapsed={collapsed}
          style={buttonBase}
          onClick={() => handleSelectFeed(null)}
        />
      </nav>
    );
  }

  return (
    <section className="rss-sidebar-section" aria-label={t("rss.title", "RSS")}>
      <div className="rss-sidebar-header">
        <button
          type="button"
          className="rss-sidebar-toggle"
          aria-expanded={expanded}
          onClick={onToggle}
        >
          {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          <span>{t("sidebar.rss", "RSS")}</span>
        </button>
        <div className="rss-sidebar-actions">
          <button
            type="button"
            className="rss-sidebar-icon-button"
            title={t("rss.refreshAll", "Refresh all")}
            aria-label={t("rss.refreshAll", "Refresh all")}
            disabled={refreshAll.isPending}
            onClick={() => refreshAll.mutate()}
          >
            <RefreshCw size={13} className={refreshAll.isPending ? "spinner" : undefined} />
          </button>
          <button
            type="button"
            className="rss-sidebar-icon-button"
            title={t("rss.addFeed", "Add feed")}
            aria-label={t("rss.addFeed", "Add feed")}
            onClick={handleAddClick}
          >
            <Plus size={13} />
          </button>
        </div>
      </div>

      {expanded && (
        <>
          <nav className="rss-sidebar-feed-list" aria-label={t("rss.feeds", "RSS feeds")}>
            <RssSidebarFeedRow
              label={t("rss.allFeeds", "All feeds")}
              active={activeView === "rss" && selectedFeedId === null}
              unreadCount={totalUnread}
              onClick={() => handleSelectFeed(null)}
            />
            {feedGroups.uncategorized.map((feed) => (
              <RssSidebarFeedRow
                key={feed.id}
                label={feed.title || feed.url}
                active={activeView === "rss" && selectedFeedId === feed.id}
                unreadCount={feed.unread_count}
                hasError={!!feed.last_error}
                onClick={() => handleSelectFeed(feed.id)}
                onDelete={() => handleDeleteFeed(feed)}
                deleteLabel={t("rss.deleteFeed", "Delete feed")}
              />
            ))}
            {feedGroups.groups.map((group) => (
              <div className="rss-sidebar-feed-group" key={group.category}>
                <div className="rss-sidebar-feed-group__heading">
                  <span>{group.category}</span>
                  {group.unreadCount > 0 && <span className="rss-badge">{group.unreadCount}</span>}
                </div>
                {group.feeds.map((feed) => (
                  <RssSidebarFeedRow
                    key={feed.id}
                    label={feed.title || feed.url}
                    active={activeView === "rss" && selectedFeedId === feed.id}
                    unreadCount={feed.unread_count}
                    hasError={!!feed.last_error}
                    onClick={() => handleSelectFeed(feed.id)}
                    onDelete={() => handleDeleteFeed(feed)}
                    deleteLabel={t("rss.deleteFeed", "Delete feed")}
                  />
                ))}
              </div>
            ))}
          </nav>

          {feedsQuery.isLoading && (
            <div className="rss-sidebar-status">
              <RefreshCw size={13} className="spinner" />
              {t("common.loading", "Loading...")}
            </div>
          )}
          {feedsQuery.error && feeds.length === 0 && (
            <button className="rss-sidebar-status rss-sidebar-status--button" type="button" onClick={() => feedsQuery.refetch()}>
              {extractErrorMessage(feedsQuery.error)}
            </button>
          )}
        </>
      )}

      {addDialogOpen && (
        <RssAddFeedDialog
          loading={addFeed.isPending}
          error={addFeed.error ? extractErrorMessage(addFeed.error) : null}
          onSubmit={handleAddFeed}
          onClose={() => setAddDialogOpen(false)}
        />
      )}
    </section>
  );
}

type RssFeedGroup = {
  category: string;
  feeds: RssFeed[];
  unreadCount: number;
};

function groupRssFeedsByCategory(feeds: RssFeed[]): { uncategorized: RssFeed[]; groups: RssFeedGroup[] } {
  const uncategorized: RssFeed[] = [];
  const byCategory = new Map<string, RssFeed[]>();

  for (const feed of feeds) {
    const category = feed.category?.trim();
    if (!category) {
      uncategorized.push(feed);
      continue;
    }
    byCategory.set(category, [...(byCategory.get(category) ?? []), feed]);
  }

  const groups = Array.from(byCategory.entries())
    .map(([category, groupFeeds]) => ({
      category,
      feeds: groupFeeds,
      unreadCount: groupFeeds.reduce((total, feed) => total + feed.unread_count, 0),
    }))
    .sort((a, b) => a.category.localeCompare(b.category));

  return { uncategorized, groups };
}

function RssSidebarFeedRow({
  label,
  active,
  unreadCount,
  hasError,
  deleteLabel,
  onClick,
  onDelete,
}: {
  label: string;
  active: boolean;
  unreadCount: number;
  hasError?: boolean;
  deleteLabel?: string;
  onClick: () => void;
  onDelete?: () => void;
}) {
  return (
    <button
      type="button"
      className={`rss-feed-row ${active ? "rss-feed-row--active" : ""}`}
      onClick={onClick}
      aria-current={active ? "page" : undefined}
    >
      <span className="rss-feed-row__label">{label}</span>
      {hasError && <AlertCircle className="rss-feed-row__error" size={13} />}
      {unreadCount > 0 && <span className="rss-badge">{unreadCount}</span>}
      {onDelete && (
        <span
          role="button"
          tabIndex={0}
          aria-label={deleteLabel}
          className="rss-feed-row__delete"
          onClick={(event) => {
            event.stopPropagation();
            onDelete();
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              event.stopPropagation();
              onDelete();
            }
          }}
        >
          <Trash2 size={13} />
        </span>
      )}
    </button>
  );
}

// Reusable sidebar button to avoid repetitive hover logic
function SidebarButton({
  icon, label, badge, isActive, collapsed, style, disabled, onClick,
}: {
  icon: React.ReactNode;
  label: string;
  badge?: number;
  isActive: boolean;
  collapsed: boolean;
  style: React.CSSProperties;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={collapsed ? label : undefined}
      aria-current={isActive ? "page" : undefined}
      title={collapsed ? label : undefined}
      disabled={disabled}
      style={{
        ...style,
        backgroundColor: isActive
          ? "var(--color-sidebar-active)"
          : style.backgroundColor ?? "transparent",
        color: style.color ?? "var(--color-text-primary)",
        opacity: disabled ? 0.45 : 1,
        cursor: disabled ? "default" : "pointer",
        transition: "background-color 0.15s ease, opacity 0.15s ease",
      }}
      onMouseEnter={(e) => {
        if (!isActive && !style.backgroundColor)
          e.currentTarget.style.backgroundColor = "var(--color-sidebar-hover)";
      }}
      onMouseLeave={(e) => {
        if (!isActive && !style.backgroundColor)
          e.currentTarget.style.backgroundColor = "transparent";
      }}
    >
      {icon}
      {!collapsed && (
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }}>
          {label}
        </span>
      )}
      {!collapsed && badge != null && badge > 0 && (
        <span style={{
          fontSize: "11px",
          fontWeight: 600,
          color: "var(--color-accent)",
          minWidth: "18px",
          textAlign: "right",
        }}>
          {badge}
        </span>
      )}
    </button>
  );
}
