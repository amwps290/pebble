import { MouseEvent, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertCircle,
  CheckCheck,
  Download,
  ExternalLink,
  Mail,
  MailOpen,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Star,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  useRssFeedsQuery,
  useRssItemQuery,
  useRssItemsQuery,
  RSS_ITEMS_PAGE_SIZE,
} from "@/hooks/queries";
import {
  useAddRssFeedMutation,
  useDeleteRssFeedMutation,
  useExportRssOpmlMutation,
  useImportRssOpmlMutation,
  useMarkAllRssItemsReadMutation,
  useMarkRssItemReadMutation,
  useMarkRssItemStarredMutation,
  useRefreshAllRssFeedsMutation,
  useRefreshRssFeedMutation,
} from "@/hooks/mutations";
import { useConfirmStore } from "@/stores/confirm.store";
import { useRssStore } from "@/stores/rss.store";
import { useToastStore } from "@/stores/toast.store";
import { extractErrorMessage } from "@/lib/extractErrorMessage";
import { openExternalUrl, type ImportRssOpmlResult, type RssFeed, type RssItemSummary } from "@/lib/api";
import { sanitizeHtml } from "@/lib/sanitizeHtml";
import { RssAddFeedDialog } from "./RssAddFeedDialog";

export default function RssView() {
  const { t } = useTranslation();
  const selectedFeedId = useRssStore((s) => s.selectedFeedId);
  const selectedItemId = useRssStore((s) => s.selectedItemId);
  const unreadOnly = useRssStore((s) => s.unreadOnly);
  const starredOnly = useRssStore((s) => s.starredOnly);
  const setSelectedFeedId = useRssStore((s) => s.setSelectedFeedId);
  const setSelectedItemId = useRssStore((s) => s.setSelectedItemId);
  const setUnreadOnly = useRssStore((s) => s.setUnreadOnly);
  const setStarredOnly = useRssStore((s) => s.setStarredOnly);
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [itemLimit, setItemLimit] = useState(RSS_ITEMS_PAGE_SIZE);
  const [searchQuery, setSearchQuery] = useState("");
  const [opmlImportResult, setOpmlImportResult] = useState<ImportRssOpmlResult | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const pendingSelectedFeedId = useRef<string | null>(null);

  const feedsQuery = useRssFeedsQuery();
  const itemsQuery = useRssItemsQuery(selectedFeedId, unreadOnly, starredOnly, searchQuery, itemLimit, 0);
  const itemQuery = useRssItemQuery(selectedItemId);
  const addFeed = useAddRssFeedMutation();
  const deleteFeed = useDeleteRssFeedMutation();
  const exportOpml = useExportRssOpmlMutation();
  const importOpml = useImportRssOpmlMutation();
  const refreshFeed = useRefreshRssFeedMutation();
  const refreshAll = useRefreshAllRssFeedsMutation();
  const markRead = useMarkRssItemReadMutation();
  const markStarred = useMarkRssItemStarredMutation();
  const markAllRead = useMarkAllRssItemsReadMutation();

  const feeds = feedsQuery.data ?? [];
  const items = itemsQuery.data ?? [];
  const selectedFeed = feeds.find((feed) => feed.id === selectedFeedId) ?? null;
  const hasPotentiallyMoreItems = items.length >= itemLimit;
  const feedGroups = useMemo(() => groupRssFeedsByCategory(feeds), [feeds]);

  useEffect(() => {
    setItemLimit(RSS_ITEMS_PAGE_SIZE);
  }, [selectedFeedId, unreadOnly, starredOnly, searchQuery]);

  useEffect(() => {
    if (selectedFeedId && feedsQuery.isSuccess && !feeds.some((feed) => feed.id === selectedFeedId)) {
      if (pendingSelectedFeedId.current === selectedFeedId) {
        return;
      }
      setSelectedFeedId(null);
    } else if (selectedFeedId && feeds.some((feed) => feed.id === selectedFeedId)) {
      pendingSelectedFeedId.current = null;
    }
  }, [feeds, feedsQuery.isSuccess, selectedFeedId, setSelectedFeedId]);

  useEffect(() => {
    if (selectedItemId && itemsQuery.isSuccess && !items.some((item) => item.id === selectedItemId)) {
      setSelectedItemId(null);
    }
  }, [items, itemsQuery.isSuccess, selectedItemId, setSelectedItemId]);

  async function handleAddFeed(url: string) {
    const feed = await addFeed.mutateAsync(url);
    pendingSelectedFeedId.current = feed.id;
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

  async function handleExportOpml() {
    try {
      const opml = await exportOpml.mutateAsync();
      downloadTextFile(opml, `pebble-rss-${new Date().toISOString().slice(0, 10)}.opml`);
      useToastStore.getState().addToast({
        message: t("rss.opmlExported", "OPML exported"),
        type: "success",
      });
    } catch (err) {
      useToastStore.getState().addToast({
        message: t("rss.opmlExportFailed", "Failed to export OPML: {{error}}", {
          error: extractErrorMessage(err),
        }),
        type: "error",
      });
    }
  }

  async function handleImportOpmlFile(file: File | null | undefined) {
    if (!file) return;
    try {
      const data = await file.text();
      const result = await importOpml.mutateAsync(data);
      setOpmlImportResult(result);
      if (result.feeds[0]) {
        pendingSelectedFeedId.current = result.feeds[0].id;
        setSelectedFeedId(result.feeds[0].id);
      }
      useToastStore.getState().addToast({
        message: t(
          "rss.opmlImported",
          "Imported {{added}} feeds, skipped {{skipped}}, errors {{errors}}",
          {
            added: result.added_count,
            skipped: result.skipped_count,
            errors: result.error_count,
          },
        ),
        type: result.error_count > 0 ? "info" : "success",
      });
    } catch (err) {
      useToastStore.getState().addToast({
        message: t("rss.opmlImportFailed", "Failed to import OPML: {{error}}", {
          error: extractErrorMessage(err),
        }),
        type: "error",
      });
    } finally {
      if (importInputRef.current) {
        importInputRef.current.value = "";
      }
    }
  }

  function handleRefreshVisibleScope() {
    if (selectedFeedId) {
      refreshFeed.mutate(selectedFeedId);
    } else {
      refreshAll.mutate();
    }
  }

  function handleSelectItem(item: RssItemSummary) {
    setSelectedItemId(item.id);
    if (!item.is_read) {
      markRead.mutate({ itemId: item.id, isRead: true });
    }
  }

  const loading = feedsQuery.isLoading;
  const error = feedsQuery.error ?? itemsQuery.error;

  if (loading) {
    return (
      <div className="rss-view rss-view--center">
        <RefreshCw className="spinner" size={18} />
        {t("common.loading", "Loading...")}
      </div>
    );
  }

  if (error && feeds.length === 0) {
    return (
      <div className="rss-view rss-view--center">
        <Radio size={40} strokeWidth={1.2} />
        <p className="rss-empty-title">{t("rss.loadError", "Failed to load RSS feeds")}</p>
        <p className="rss-empty-copy">{extractErrorMessage(error)}</p>
        <button className="rss-button rss-button--primary" onClick={() => feedsQuery.refetch()}>
          {t("common.retry", "Retry")}
        </button>
      </div>
    );
  }

  if (feeds.length === 0) {
    return (
      <div className="rss-view rss-view--center">
        <Radio size={44} strokeWidth={1.2} />
        <p className="rss-empty-title">{t("rss.emptyFeeds", "No RSS feeds")}</p>
        <div className="rss-empty-actions">
          <button className="rss-button rss-button--primary" onClick={() => setAddDialogOpen(true)}>
            <Plus size={15} />
            {t("rss.addFeed", "Add feed")}
          </button>
          <button
            className="rss-button"
            disabled={importOpml.isPending}
            onClick={() => importInputRef.current?.click()}
          >
            <Upload size={15} />
            {t("rss.importOpml", "Import OPML")}
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept=".opml,.xml,text/xml,application/xml"
            className="rss-file-input"
            data-testid="rss-opml-input"
            onChange={(event) => void handleImportOpmlFile(event.currentTarget.files?.[0])}
          />
        </div>
        {opmlImportResult && (
          <OpmlImportResultPanel
            result={opmlImportResult}
            onDismiss={() => setOpmlImportResult(null)}
          />
        )}
        {addDialogOpen && (
          <RssAddFeedDialog
            loading={addFeed.isPending}
            error={addFeed.error ? extractErrorMessage(addFeed.error) : null}
            onSubmit={handleAddFeed}
            onClose={() => setAddDialogOpen(false)}
          />
        )}
      </div>
    );
  }

  return (
    <div className="rss-view fade-in">
      <section className="rss-feed-pane">
        <div className="rss-pane-header">
          <div className="rss-pane-title rss-pane-title--truncate">{t("rss.feeds", "RSS feeds")}</div>
          <div className="rss-toolbar">
            <IconButton
              label={t("rss.refreshAll", "Refresh all")}
              disabled={refreshAll.isPending}
              onClick={() => refreshAll.mutate()}
            >
              <RefreshCw size={15} className={refreshAll.isPending ? "spinner" : undefined} />
            </IconButton>
            <IconButton
              label={t("rss.importOpml", "Import OPML")}
              disabled={importOpml.isPending}
              onClick={() => importInputRef.current?.click()}
            >
              <Upload size={15} />
            </IconButton>
            <IconButton
              label={t("rss.exportOpml", "Export OPML")}
              disabled={exportOpml.isPending}
              onClick={() => void handleExportOpml()}
            >
              <Download size={15} />
            </IconButton>
            <IconButton
              label={t("rss.addFeed", "Add feed")}
              disabled={addFeed.isPending}
              onClick={() => setAddDialogOpen(true)}
            >
              <Plus size={15} />
            </IconButton>
            <input
              ref={importInputRef}
              type="file"
              accept=".opml,.xml,text/xml,application/xml"
              className="rss-file-input"
              data-testid="rss-opml-input"
              onChange={(event) => void handleImportOpmlFile(event.currentTarget.files?.[0])}
            />
          </div>
        </div>
        {opmlImportResult && (
          <OpmlImportResultPanel
            result={opmlImportResult}
            onDismiss={() => setOpmlImportResult(null)}
          />
        )}
        <div className="rss-feed-list scroll-region">
          <FeedRow
            label={t("rss.allFeeds", "All feeds")}
            active={selectedFeedId === null}
            unreadCount={feeds.reduce((total, feed) => total + feed.unread_count, 0)}
            onClick={() => setSelectedFeedId(null)}
          />
          {feedGroups.uncategorized.map((feed) => (
            <FeedRow
              key={feed.id}
              label={feed.title || feed.url}
              active={feed.id === selectedFeedId}
              unreadCount={feed.unread_count}
              hasError={!!feed.last_error}
              deleteLabel={t("rss.deleteFeed", "Delete feed")}
              onClick={() => setSelectedFeedId(feed.id)}
              onDelete={() => void handleDeleteFeed(feed)}
            />
          ))}
          {feedGroups.groups.map((group) => (
            <div className="rss-feed-group" key={group.category}>
              <div className="rss-feed-group__heading">
                <span>{group.category}</span>
                {group.unreadCount > 0 && <span className="rss-badge">{group.unreadCount}</span>}
              </div>
              {group.feeds.map((feed) => (
                <FeedRow
                  key={feed.id}
                  label={feed.title || feed.url}
                  active={feed.id === selectedFeedId}
                  unreadCount={feed.unread_count}
                  hasError={!!feed.last_error}
                  deleteLabel={t("rss.deleteFeed", "Delete feed")}
                  onClick={() => setSelectedFeedId(feed.id)}
                  onDelete={() => void handleDeleteFeed(feed)}
                />
              ))}
            </div>
          ))}
          {feedsQuery.error && (
            <button className="rss-list-status rss-list-status--button" type="button" onClick={() => feedsQuery.refetch()}>
              {extractErrorMessage(feedsQuery.error)}
            </button>
          )}
        </div>
      </section>

      <section className="rss-item-pane">
        <div className="rss-pane-header">
          <div className="rss-pane-title rss-pane-title--truncate">
            {selectedFeed ? selectedFeed.title : t("rss.allFeeds", "All feeds")}
          </div>
          <div className="rss-toolbar">
            <button
              className={`rss-segment ${unreadOnly ? "rss-segment--active" : ""}`}
              onClick={() => setUnreadOnly(!unreadOnly)}
              type="button"
            >
              {t("rss.unreadOnly", "Unread")}
            </button>
            <button
              className={`rss-segment ${starredOnly ? "rss-segment--active" : ""}`}
              onClick={() => setStarredOnly(!starredOnly)}
              type="button"
            >
              <Star size={13} fill={starredOnly ? "currentColor" : "none"} />
              {t("rss.savedOnly", "Saved")}
            </button>
            <IconButton
              label={t("rss.markAllRead", "Mark all read")}
              disabled={markAllRead.isPending}
              onClick={() => markAllRead.mutate(selectedFeedId)}
            >
              <CheckCheck size={15} />
            </IconButton>
            <IconButton
              label={selectedFeedId ? t("rss.refreshFeed", "Refresh feed") : t("rss.refreshAll", "Refresh all")}
              disabled={refreshFeed.isPending || refreshAll.isPending}
              onClick={handleRefreshVisibleScope}
            >
              <RefreshCw
                size={15}
                className={refreshFeed.isPending || refreshAll.isPending ? "spinner" : undefined}
              />
            </IconButton>
          </div>
        </div>

        <div className="rss-search-row">
          <Search size={14} aria-hidden="true" />
          <input
            type="search"
            aria-label={t("rss.searchArticles", "Search articles")}
            placeholder={t("rss.searchArticles", "Search articles")}
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.currentTarget.value)}
          />
          {searchQuery && (
            <button
              type="button"
              aria-label={t("rss.clearSearch", "Clear search")}
              onClick={() => setSearchQuery("")}
            >
              <X size={13} />
            </button>
          )}
        </div>

        {selectedFeed?.last_error && (
          <div className="rss-feed-error">
            <AlertCircle size={14} />
            <span>{selectedFeed.last_error}</span>
          </div>
        )}

        <div className="rss-item-list scroll-region">
          {itemsQuery.isLoading && (
            <div className="rss-list-status">
              <RefreshCw className="spinner" size={16} />
              {t("common.loading", "Loading...")}
            </div>
          )}
          {!itemsQuery.isLoading && itemsQuery.error && (
            <button className="rss-list-status rss-list-status--button" type="button" onClick={() => itemsQuery.refetch()}>
              {extractErrorMessage(itemsQuery.error)}
            </button>
          )}
          {!itemsQuery.isLoading && !itemsQuery.error && items.length === 0 && (
            <div className="rss-list-status">
              {emptyItemsMessage(t, unreadOnly, starredOnly, searchQuery)}
            </div>
          )}
          {items.map((item) => (
            <ItemRow
              key={item.id}
              item={item}
              active={item.id === selectedItemId}
              onClick={() => handleSelectItem(item)}
            />
          ))}
          {!itemsQuery.isLoading && !itemsQuery.error && items.length > 0 && hasPotentiallyMoreItems && (
            <button
              type="button"
              className="rss-load-more"
              onClick={() => setItemLimit((limit) => limit + RSS_ITEMS_PAGE_SIZE)}
            >
              {t("rss.loadMore", "Load more")}
            </button>
          )}
        </div>
      </section>

      <ReaderPane
        item={itemQuery.data ?? null}
        loading={itemQuery.isLoading}
        error={itemQuery.error ? extractErrorMessage(itemQuery.error) : null}
        onToggleRead={(itemId, nextRead) => markRead.mutate({ itemId, isRead: nextRead })}
        onToggleStarred={(itemId, nextStarred) => markStarred.mutate({ itemId, isStarred: nextStarred })}
      />

      {addDialogOpen && (
        <RssAddFeedDialog
          loading={addFeed.isPending}
          error={addFeed.error ? extractErrorMessage(addFeed.error) : null}
          onSubmit={handleAddFeed}
          onClose={() => setAddDialogOpen(false)}
        />
      )}
    </div>
  );
}

function downloadTextFile(content: string, filename: string) {
  const blob = new Blob([content], { type: "text/x-opml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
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

function FeedRow({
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
    <div className={`rss-feed-row rss-feed-row--split ${active ? "rss-feed-row--active" : ""}`}>
      <button
        type="button"
        className="rss-feed-row__button"
        onClick={onClick}
        aria-current={active ? "page" : undefined}
      >
        <span className="rss-feed-row__label">{label}</span>
        {hasError && <AlertCircle className="rss-feed-row__error" size={13} aria-hidden="true" />}
        {unreadCount > 0 && <span className="rss-badge">{unreadCount}</span>}
      </button>
      {onDelete && (
        <button
          type="button"
          aria-label={deleteLabel}
          className="rss-feed-row__delete"
          onClick={onDelete}
        >
          <Trash2 size={13} />
        </button>
      )}
    </div>
  );
}

function OpmlImportResultPanel({
  result,
  onDismiss,
}: {
  result: ImportRssOpmlResult;
  onDismiss: () => void;
}) {
  const { t } = useTranslation();
  const visibleErrors = result.errors.slice(0, 8);
  const hiddenErrorCount = Math.max(0, result.errors.length - visibleErrors.length);
  const hasIssues = result.skipped_count > 0 || result.error_count > 0;

  return (
    <div className={`rss-opml-result ${hasIssues ? "rss-opml-result--issues" : ""}`} role="status">
      <div className="rss-opml-result__header">
        <div>
          <div className="rss-opml-result__title">
            {t("rss.opmlImportReport", "OPML import report")}
          </div>
          <div className="rss-opml-result__summary">
            {t(
              "rss.opmlImportSummary",
              "Added {{added}} feeds, skipped {{skipped}}, errors {{errors}}",
              {
                added: result.added_count,
                skipped: result.skipped_count,
                errors: result.error_count,
              },
            )}
          </div>
        </div>
        <button
          type="button"
          aria-label={t("rss.dismissImportReport", "Dismiss import report")}
          onClick={onDismiss}
        >
          <X size={13} />
        </button>
      </div>
      {visibleErrors.length > 0 && (
        <ul className="rss-opml-result__errors">
          {visibleErrors.map((error, index) => (
            <li key={`${error}-${index}`}>{error}</li>
          ))}
          {hiddenErrorCount > 0 && (
            <li>
              {t("rss.opmlMoreErrors", "And {{count}} more errors", {
                count: hiddenErrorCount,
              })}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

function ItemRow({
  item,
  active,
  onClick,
}: {
  item: RssItemSummary;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`rss-item-row ${active ? "rss-item-row--active" : ""} ${!item.is_read ? "rss-item-row--unread" : ""}`}
      onClick={onClick}
      aria-current={active ? "page" : undefined}
    >
      <div className="rss-item-row__meta">
        <span>{item.feed_title}</span>
        <span>{formatDate(item.published_at ?? item.created_at)}</span>
      </div>
      <div className="rss-item-row__title">{item.title}</div>
      {item.summary && <div className="rss-item-row__summary">{stripHtml(item.summary)}</div>}
      {item.is_starred && (
        <Star className="rss-item-row__star" size={14} fill="currentColor" aria-hidden="true" />
      )}
    </button>
  );
}

function ReaderPane({
  item,
  loading,
  error,
  onToggleRead,
  onToggleStarred,
}: {
  item: import("@/lib/api").RssItem | null;
  loading: boolean;
  error: string | null;
  onToggleRead: (itemId: string, nextRead: boolean) => void;
  onToggleStarred: (itemId: string, nextStarred: boolean) => void;
}) {
  const { t } = useTranslation();
  const htmlBody = item?.content_html?.trim() ?? "";
  const sanitizedHtml = useMemo(
    () => htmlBody && looksLikeHtmlFragment(htmlBody) ? sanitizeHtml(htmlBody) : null,
    [htmlBody],
  );
  const textBody = item?.content_text || (!sanitizedHtml ? item?.content_html : null) || item?.summary || "";

  function handleArticleLinkClick(event: MouseEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement | null;
    const anchor = target?.closest("a[href]") as HTMLAnchorElement | null;
    const href = anchor?.href;
    if (!href) return;
    event.preventDefault();
    void openExternalUrl(href).catch((err) => console.warn("Failed to open RSS link", err));
  }

  if (!item && !loading && !error) {
    return (
      <section className="rss-reader-pane rss-reader-pane--empty">
        <MailOpen size={40} strokeWidth={1.2} />
        <p>{t("rss.selectArticle", "Select an article")}</p>
      </section>
    );
  }

  if (loading) {
    return (
      <section className="rss-reader-pane rss-reader-pane--empty">
        <RefreshCw className="spinner" size={18} />
        <p>{t("common.loading", "Loading...")}</p>
      </section>
    );
  }

  if (error) {
    return (
      <section className="rss-reader-pane rss-reader-pane--empty">
        <AlertCircle size={32} strokeWidth={1.4} />
        <p>{error}</p>
      </section>
    );
  }

  if (!item) return null;

  return (
    <article className="rss-reader-pane">
      <header className="rss-reader-header">
        <div className="rss-reader-kicker">
          <span>{item.feed_title}</span>
          <span>{formatDate(item.published_at ?? item.created_at)}</span>
        </div>
        <h1>{item.title}</h1>
        {item.author && <div className="rss-reader-author">{item.author}</div>}
        <div className="rss-reader-actions">
          <button
            type="button"
            className="rss-button"
            aria-pressed={item.is_starred}
            onClick={() => onToggleStarred(item.id, !item.is_starred)}
          >
            <Star size={15} fill={item.is_starred ? "currentColor" : "none"} />
            {item.is_starred ? t("rss.unsaveArticle", "Unsave") : t("rss.saveArticle", "Save")}
          </button>
          <button
            type="button"
            className="rss-button"
            onClick={() => onToggleRead(item.id, !item.is_read)}
          >
            {item.is_read ? <Mail size={15} /> : <MailOpen size={15} />}
            {item.is_read ? t("rss.markUnread", "Mark unread") : t("rss.markRead", "Mark read")}
          </button>
          {item.url && (
            <button
              type="button"
              className="rss-button"
              onClick={() => void openExternalUrl(item.url!)}
            >
              <ExternalLink size={15} />
              {t("rss.openArticle", "Open")}
            </button>
          )}
        </div>
      </header>
      <div className="rss-reader-content scroll-region" onClick={handleArticleLinkClick}>
        {sanitizedHtml ? (
          <div className="rss-article-html" dangerouslySetInnerHTML={{ __html: sanitizedHtml }} />
        ) : (
          <p className="rss-article-text">{textBody}</p>
        )}
      </div>
    </article>
  );
}

function emptyItemsMessage(
  t: ReturnType<typeof useTranslation>["t"],
  unreadOnly: boolean,
  starredOnly: boolean,
  searchQuery: string,
): string {
  if (searchQuery.trim()) {
    return t("rss.noSearchResults", "No matching articles");
  }
  if (unreadOnly && starredOnly) {
    return t("rss.noSavedUnreadItems", "No saved unread articles");
  }
  if (starredOnly) {
    return t("rss.noSavedItems", "No saved articles");
  }
  if (unreadOnly) {
    return t("rss.noUnreadItems", "No unread articles");
  }
  return t("rss.noItems", "No articles");
}

function IconButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="rss-icon-button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function formatDate(timestamp: number | null): string {
  if (!timestamp) return "";
  return new Date(timestamp * 1000).toLocaleDateString();
}

function stripHtml(value: string): string {
  const template = document.createElement("template");
  template.innerHTML = value;
  return (template.content.textContent ?? value).trim();
}

function looksLikeHtmlFragment(value: string): boolean {
  return /<\/?(a|article|b|blockquote|br|code|div|em|figure|h[1-6]|hr|img|li|ol|p|pre|section|span|strong|table|tbody|td|th|thead|tr|ul)\b/i.test(value);
}
