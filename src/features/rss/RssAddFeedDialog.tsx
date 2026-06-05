import { FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";

export function RssAddFeedDialog({
  loading,
  error,
  onSubmit,
  onClose,
}: {
  loading: boolean;
  error: string | null;
  onSubmit: (url: string) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [url, setUrl] = useState("");

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!url.trim()) return;
    await onSubmit(url);
  }

  return (
    <div className="rss-dialog-backdrop" role="presentation" onMouseDown={() => onClose()}>
      <form
        className="rss-dialog"
        aria-label={t("rss.addFeed", "Add feed")}
        onSubmit={handleSubmit}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <h2>{t("rss.addFeed", "Add feed")}</h2>
        <input
          autoFocus
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          placeholder="https://example.com/feed.xml"
          aria-label={t("rss.feedUrl", "Feed URL")}
        />
        {error && <p className="rss-dialog-error">{error}</p>}
        <div className="rss-dialog-actions">
          <button className="rss-button" type="button" onClick={onClose}>
            {t("common.cancel", "Cancel")}
          </button>
          <button className="rss-button rss-button--primary" type="submit" disabled={loading}>
            {loading ? t("common.loading", "Loading...") : t("rss.addFeed", "Add feed")}
          </button>
        </div>
      </form>
    </div>
  );
}
