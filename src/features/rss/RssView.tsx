import { MouseEvent, useEffect, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertCircle,
  CheckCheck,
  ExternalLink,
  Mail,
  MailOpen,
  Plus,
  Radio,
  RefreshCw,
  Star,
} from "lucide-react";
import {
  useRssFeedsQuery,
  useRssItemQuery,
  useRssItemsQuery,
  RSS_ITEMS_PAGE_SIZE,
} from "@/hooks/queries";
import {
  useAddRssFeedMutation,
  useMarkAllRssItemsReadMutation,
  useMarkRssItemReadMutation,
  useMarkRssItemStarredMutation,
  useRefreshRssFeedMutation,
} from "@/hooks/mutations";
import { useRssStore } from "@/stores/rss.store";
import { useToastStore } from "@/stores/toast.store";
import { extractErrorMessage } from "@/lib/extractErrorMessage";
import { openExternalUrl, type RssItemSummary } from "@/lib/api";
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

  const feedsQuery = useRssFeedsQuery();
  const itemsQuery = useRssItemsQuery(selectedFeedId, unreadOnly, starredOnly, RSS_ITEMS_PAGE_SIZE, 0);
  const itemQuery = useRssItemQuery(selectedItemId);
  const addFeed = useAddRssFeedMutation();
  const refreshFeed = useRefreshRssFeedMutation();
  const markRead = useMarkRssItemReadMutation();
  const markStarred = useMarkRssItemStarredMutation();
  const markAllRead = useMarkAllRssItemsReadMutation();

  const feeds = feedsQuery.data ?? [];
  const items = itemsQuery.data ?? [];
  const selectedFeed = feeds.find((feed) => feed.id === selectedFeedId) ?? null;

  useEffect(() => {
    if (selectedFeedId && feedsQuery.isSuccess && !feeds.some((feed) => feed.id === selectedFeedId)) {
      setSelectedFeedId(null);
    }
  }, [feeds, feedsQuery.isSuccess, selectedFeedId, setSelectedFeedId]);

  useEffect(() => {
    if (selectedItemId && itemsQuery.isSuccess && !items.some((item) => item.id === selectedItemId)) {
      setSelectedItemId(null);
    }
  }, [items, itemsQuery.isSuccess, selectedItemId, setSelectedItemId]);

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
        <button className="rss-button rss-button--primary" onClick={() => setAddDialogOpen(true)}>
          <Plus size={15} />
          {t("rss.addFeed", "Add feed")}
        </button>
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
              label={t("rss.refreshFeed", "Refresh feed")}
              disabled={refreshFeed.isPending || !selectedFeedId}
              onClick={() => selectedFeedId && refreshFeed.mutate(selectedFeedId)}
            >
              <RefreshCw size={15} className={refreshFeed.isPending ? "spinner" : undefined} />
            </IconButton>
          </div>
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
          {!itemsQuery.isLoading && items.length === 0 && (
            <div className="rss-list-status">
              {emptyItemsMessage(t, unreadOnly, starredOnly)}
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
): string {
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
