use pebble_core::{ListRssItemsParams, Result, RssFeed, RssItem, RssItemSummary};
use rusqlite::{params, params_from_iter, OptionalExtension, Row, ToSql};

use crate::Store;

const RSS_FEED_SELECT: &str = "f.id, f.url, f.title, f.site_url, f.category, f.description, f.etag, \
    f.last_modified, f.last_fetched_at, f.last_success_at, f.last_error, \
    COALESCE(unread.unread_count, 0), f.created_at, f.updated_at";

const RSS_ITEM_SUMMARY_SELECT: &str = "i.id, i.feed_id, f.title, i.guid, i.url, i.title, \
    i.author, i.summary, i.published_at, i.is_read, i.read_at, i.is_starred, \
    i.created_at, i.updated_at";

const RSS_ITEM_SELECT: &str = "i.id, i.feed_id, f.title, i.guid, i.url, i.title, \
    i.author, i.summary, i.content_html, i.content_text, i.published_at, \
    i.is_read, i.read_at, i.is_starred, i.created_at, i.updated_at";

fn rss_feed_unread_join() -> &'static str {
    "LEFT JOIN (
        SELECT feed_id, COUNT(*) AS unread_count
        FROM rss_items
        WHERE is_read = 0
        GROUP BY feed_id
    ) unread ON unread.feed_id = f.id"
}

fn row_to_rss_feed(row: &Row) -> rusqlite::Result<RssFeed> {
    let unread_count: i64 = row.get(11)?;
    Ok(RssFeed {
        id: row.get(0)?,
        url: row.get(1)?,
        title: row.get(2)?,
        site_url: row.get(3)?,
        category: row.get(4)?,
        description: row.get(5)?,
        etag: row.get(6)?,
        last_modified: row.get(7)?,
        last_fetched_at: row.get(8)?,
        last_success_at: row.get(9)?,
        last_error: row.get(10)?,
        unread_count: unread_count.max(0) as u32,
        created_at: row.get(12)?,
        updated_at: row.get(13)?,
    })
}

fn row_to_rss_item_summary(row: &Row) -> rusqlite::Result<RssItemSummary> {
    let is_read: i32 = row.get(9)?;
    let is_starred: i32 = row.get(11)?;
    Ok(RssItemSummary {
        id: row.get(0)?,
        feed_id: row.get(1)?,
        feed_title: row.get(2)?,
        guid: row.get(3)?,
        url: row.get(4)?,
        title: row.get(5)?,
        author: row.get(6)?,
        summary: row.get(7)?,
        published_at: row.get(8)?,
        is_read: is_read != 0,
        read_at: row.get(10)?,
        is_starred: is_starred != 0,
        created_at: row.get(12)?,
        updated_at: row.get(13)?,
    })
}

fn row_to_rss_item(row: &Row) -> rusqlite::Result<RssItem> {
    let is_read: i32 = row.get(11)?;
    let is_starred: i32 = row.get(13)?;
    Ok(RssItem {
        id: row.get(0)?,
        feed_id: row.get(1)?,
        feed_title: row.get(2)?,
        guid: row.get(3)?,
        url: row.get(4)?,
        title: row.get(5)?,
        author: row.get(6)?,
        summary: row.get(7)?,
        content_html: row.get(8)?,
        content_text: row.get(9)?,
        published_at: row.get(10)?,
        is_read: is_read != 0,
        read_at: row.get(12)?,
        is_starred: is_starred != 0,
        created_at: row.get(14)?,
        updated_at: row.get(15)?,
    })
}

fn clamp_limit(limit: u32) -> u32 {
    limit.clamp(1, 1_000)
}

fn fallback_rss_item_identity(item: &RssItem) -> Option<(&str, Option<&str>)> {
    let title = item.title.trim();
    let author = item
        .author
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty());
    if title.is_empty() || (item.published_at.is_none() && author.is_none()) {
        return None;
    }
    Some((title, author))
}

fn rss_search_like_pattern(query: &str) -> Option<String> {
    let query = query.trim();
    if query.is_empty() {
        return None;
    }

    let mut pattern = String::from("%");
    for ch in query.chars() {
        match ch {
            '\\' | '%' | '_' => {
                pattern.push('\\');
                pattern.push(ch);
            }
            _ => pattern.push(ch),
        }
    }
    pattern.push('%');
    Some(pattern)
}

impl Store {
    pub fn insert_rss_feed(&self, feed: &RssFeed) -> Result<()> {
        self.with_write(|conn| {
            conn.execute(
                "INSERT INTO rss_feeds (
                    id, url, title, site_url, category, description, etag, last_modified,
                    last_fetched_at, last_success_at, last_error, created_at, updated_at
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
                params![
                    feed.id,
                    feed.url,
                    feed.title,
                    feed.site_url,
                    feed.category,
                    feed.description,
                    feed.etag,
                    feed.last_modified,
                    feed.last_fetched_at,
                    feed.last_success_at,
                    feed.last_error,
                    feed.created_at,
                    feed.updated_at,
                ],
            )?;
            Ok(())
        })
    }

    pub fn list_rss_feeds(&self) -> Result<Vec<RssFeed>> {
        self.with_read(|conn| {
            let sql = format!(
                "SELECT {RSS_FEED_SELECT}
                 FROM rss_feeds f
                 {}
                 ORDER BY COALESCE(f.category, '') COLLATE NOCASE ASC,
                          f.title COLLATE NOCASE ASC,
                          f.created_at ASC",
                rss_feed_unread_join()
            );
            let mut stmt = conn.prepare(&sql)?;
            let rows = stmt.query_map([], row_to_rss_feed)?;
            let mut feeds = Vec::new();
            for row in rows {
                feeds.push(row?);
            }
            Ok(feeds)
        })
    }

    pub fn get_rss_feed(&self, feed_id: &str) -> Result<Option<RssFeed>> {
        self.with_read(|conn| {
            let sql = format!(
                "SELECT {RSS_FEED_SELECT}
                 FROM rss_feeds f
                 {}
                 WHERE f.id = ?1",
                rss_feed_unread_join()
            );
            conn.query_row(&sql, params![feed_id], row_to_rss_feed)
                .optional()
                .map_err(Into::into)
        })
    }

    pub fn get_rss_feed_by_url(&self, url: &str) -> Result<Option<RssFeed>> {
        self.with_read(|conn| {
            let sql = format!(
                "SELECT {RSS_FEED_SELECT}
                 FROM rss_feeds f
                 {}
                 WHERE f.url = ?1",
                rss_feed_unread_join()
            );
            conn.query_row(&sql, params![url], row_to_rss_feed)
                .optional()
                .map_err(Into::into)
        })
    }

    pub fn delete_rss_feed(&self, feed_id: &str) -> Result<()> {
        self.with_write(|conn| {
            conn.execute("DELETE FROM rss_feeds WHERE id = ?1", params![feed_id])?;
            Ok(())
        })
    }

    pub fn update_rss_feed_success(
        &self,
        feed_id: &str,
        title: &str,
        site_url: Option<&str>,
        description: Option<&str>,
        etag: Option<&str>,
        last_modified: Option<&str>,
        fetched_at: i64,
    ) -> Result<()> {
        self.with_write(|conn| {
            conn.execute(
                "UPDATE rss_feeds
                 SET title = ?1,
                     site_url = ?2,
                     description = ?3,
                     etag = ?4,
                     last_modified = ?5,
                     last_fetched_at = ?6,
                     last_success_at = ?6,
                     last_error = NULL,
                     updated_at = ?6
                 WHERE id = ?7",
                params![
                    title,
                    site_url,
                    description,
                    etag,
                    last_modified,
                    fetched_at,
                    feed_id,
                ],
            )?;
            Ok(())
        })
    }

    pub fn mark_rss_feed_fetch_success(
        &self,
        feed_id: &str,
        etag: Option<&str>,
        last_modified: Option<&str>,
        fetched_at: i64,
    ) -> Result<()> {
        self.with_write(|conn| {
            conn.execute(
                "UPDATE rss_feeds
                 SET etag = ?1,
                     last_modified = ?2,
                     last_fetched_at = ?3,
                     last_success_at = ?3,
                     last_error = NULL,
                     updated_at = ?3
                 WHERE id = ?4",
                params![etag, last_modified, fetched_at, feed_id],
            )?;
            Ok(())
        })
    }

    pub fn set_rss_feed_error(
        &self,
        feed_id: &str,
        last_error: &str,
        fetched_at: i64,
    ) -> Result<()> {
        self.with_write(|conn| {
            conn.execute(
                "UPDATE rss_feeds
                 SET last_fetched_at = ?1,
                     last_error = ?2,
                     updated_at = ?1
                 WHERE id = ?3",
                params![fetched_at, last_error, feed_id],
            )?;
            Ok(())
        })
    }

    pub fn upsert_rss_items(&self, items: &[RssItem]) -> Result<usize> {
        self.with_write(|conn| {
            let tx = conn.unchecked_transaction()?;
            let mut changed = 0usize;

            for item in items {
                let mut existing_id = None;
                if let Some(guid) = item.guid.as_deref().filter(|s| !s.is_empty()) {
                    existing_id = tx
                        .query_row(
                            "SELECT id FROM rss_items WHERE feed_id = ?1 AND guid = ?2",
                            params![item.feed_id, guid],
                            |row| row.get::<_, String>(0),
                        )
                        .optional()?;
                }
                if existing_id.is_none() {
                    if let Some(url) = item.url.as_deref().filter(|s| !s.is_empty()) {
                        existing_id = tx
                            .query_row(
                                "SELECT id FROM rss_items WHERE feed_id = ?1 AND url = ?2",
                                params![item.feed_id, url],
                                |row| row.get::<_, String>(0),
                            )
                            .optional()?;
                    }
                }
                if existing_id.is_none() {
                    if let Some((title, author)) = fallback_rss_item_identity(item) {
                        existing_id = tx
                            .query_row(
                                "SELECT id FROM rss_items
                                 WHERE feed_id = ?1
                                   AND guid IS NULL
                                   AND url IS NULL
                                   AND TRIM(title) = ?2
                                   AND (
                                     published_at = ?3
                                     OR (published_at IS NULL AND ?3 IS NULL)
                                   )
                                   AND (
                                     NULLIF(TRIM(author), '') = ?4
                                     OR (NULLIF(TRIM(author), '') IS NULL AND ?4 IS NULL)
                                   )
                                 ORDER BY created_at ASC, id ASC
                                 LIMIT 1",
                                params![item.feed_id, title, item.published_at, author],
                                |row| row.get::<_, String>(0),
                            )
                            .optional()?;
                    }
                }

                if let Some(existing_id) = existing_id {
                    tx.execute(
                        "UPDATE rss_items
                         SET guid = ?1,
                             url = ?2,
                             title = ?3,
                             author = ?4,
                             summary = ?5,
                             content_html = ?6,
                             content_text = ?7,
                             published_at = ?8,
                             updated_at = ?9
                         WHERE id = ?10",
                        params![
                            item.guid,
                            item.url,
                            item.title,
                            item.author,
                            item.summary,
                            item.content_html,
                            item.content_text,
                            item.published_at,
                            item.updated_at,
                            existing_id,
                        ],
                    )?;
                } else {
                    let id = if item.id.trim().is_empty() {
                        pebble_core::new_id()
                    } else {
                        item.id.clone()
                    };
                    tx.execute(
                        "INSERT INTO rss_items (
                            id, feed_id, guid, url, title, author, summary, content_html,
                            content_text, published_at, is_read, read_at, is_starred,
                            created_at, updated_at
                         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
                        params![
                            id,
                            item.feed_id,
                            item.guid,
                            item.url,
                            item.title,
                            item.author,
                            item.summary,
                            item.content_html,
                            item.content_text,
                            item.published_at,
                            item.is_read as i32,
                            item.read_at,
                            item.is_starred as i32,
                            item.created_at,
                            item.updated_at,
                        ],
                    )?;
                }
                changed += 1;
            }

            tx.commit()?;
            Ok(changed)
        })
    }

    pub fn list_rss_items(&self, params: &ListRssItemsParams) -> Result<Vec<RssItemSummary>> {
        let limit = i64::from(clamp_limit(params.limit));
        let offset = i64::from(params.offset);
        self.with_read(|conn| {
            let mut sql = format!(
                "SELECT {RSS_ITEM_SUMMARY_SELECT}
                 FROM rss_items i
                 JOIN rss_feeds f ON f.id = i.feed_id"
            );
            let mut clauses: Vec<&str> = Vec::new();
            let mut values: Vec<Box<dyn ToSql>> = Vec::new();

            if let Some(feed_id) = params.feed_id.as_deref() {
                clauses.push("i.feed_id = ?");
                values.push(Box::new(feed_id.to_string()));
            }
            if params.unread_only {
                clauses.push("i.is_read = 0");
            }
            if params.starred_only {
                clauses.push("i.is_starred = 1");
            }
            if let Some(pattern) = params
                .query
                .as_deref()
                .and_then(rss_search_like_pattern)
            {
                clauses.push(
                    "(i.title LIKE ? ESCAPE '\\'
                      OR COALESCE(i.summary, '') LIKE ? ESCAPE '\\'
                      OR COALESCE(i.author, '') LIKE ? ESCAPE '\\'
                      OR f.title LIKE ? ESCAPE '\\')",
                );
                values.push(Box::new(pattern.clone()));
                values.push(Box::new(pattern.clone()));
                values.push(Box::new(pattern.clone()));
                values.push(Box::new(pattern));
            }
            if !clauses.is_empty() {
                sql.push_str(" WHERE ");
                sql.push_str(&clauses.join(" AND "));
            }
            sql.push_str(
                " ORDER BY COALESCE(i.published_at, i.created_at) DESC, i.created_at DESC, i.id DESC
                  LIMIT ? OFFSET ?",
            );
            values.push(Box::new(limit));
            values.push(Box::new(offset));

            let mut stmt = conn.prepare(&sql)?;
            let rows = stmt.query_map(
                params_from_iter(values.iter().map(|value| value.as_ref())),
                row_to_rss_item_summary,
            )?;
            let mut items = Vec::new();
            for row in rows {
                items.push(row?);
            }
            Ok(items)
        })
    }

    pub fn get_rss_item(&self, item_id: &str) -> Result<Option<RssItem>> {
        self.with_read(|conn| {
            let sql = format!(
                "SELECT {RSS_ITEM_SELECT}
                 FROM rss_items i
                 JOIN rss_feeds f ON f.id = i.feed_id
                 WHERE i.id = ?1"
            );
            conn.query_row(&sql, params![item_id], row_to_rss_item)
                .optional()
                .map_err(Into::into)
        })
    }

    pub fn mark_rss_item_read(&self, item_id: &str, is_read: bool) -> Result<()> {
        self.with_write(|conn| {
            let now = pebble_core::now_timestamp();
            conn.execute(
                "UPDATE rss_items
                 SET is_read = ?1,
                     read_at = ?2,
                     updated_at = ?3
                 WHERE id = ?4",
                params![
                    is_read as i32,
                    if is_read { Some(now) } else { None },
                    now,
                    item_id,
                ],
            )?;
            Ok(())
        })
    }

    pub fn mark_rss_item_starred(&self, item_id: &str, is_starred: bool) -> Result<()> {
        self.with_write(|conn| {
            let now = pebble_core::now_timestamp();
            conn.execute(
                "UPDATE rss_items
                 SET is_starred = ?1,
                     updated_at = ?2
                 WHERE id = ?3",
                params![is_starred as i32, now, item_id],
            )?;
            Ok(())
        })
    }

    pub fn mark_all_rss_items_read(&self, feed_id: Option<&str>) -> Result<usize> {
        self.with_write(|conn| {
            let now = pebble_core::now_timestamp();
            let count = if let Some(feed_id) = feed_id {
                conn.execute(
                    "UPDATE rss_items
                     SET is_read = 1,
                         read_at = COALESCE(read_at, ?1),
                         updated_at = ?1
                     WHERE feed_id = ?2 AND is_read = 0",
                    params![now, feed_id],
                )?
            } else {
                conn.execute(
                    "UPDATE rss_items
                     SET is_read = 1,
                         read_at = COALESCE(read_at, ?1),
                         updated_at = ?1
                     WHERE is_read = 0",
                    params![now],
                )?
            };
            Ok(count)
        })
    }

    #[cfg(test)]
    pub fn count_rss_items(&self, feed_id: Option<&str>) -> Result<u32> {
        self.with_read(|conn| {
            let count: i64 = if let Some(feed_id) = feed_id {
                conn.query_row(
                    "SELECT COUNT(*) FROM rss_items WHERE feed_id = ?1",
                    params![feed_id],
                    |row| row.get(0),
                )?
            } else {
                conn.query_row("SELECT COUNT(*) FROM rss_items", [], |row| row.get(0))?
            };
            Ok(count.max(0) as u32)
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_feed(id: &str, url: &str) -> RssFeed {
        RssFeed {
            id: id.to_string(),
            url: url.to_string(),
            title: "Example Feed".to_string(),
            site_url: Some("https://example.com".to_string()),
            category: None,
            description: Some("Example description".to_string()),
            etag: None,
            last_modified: None,
            last_fetched_at: None,
            last_success_at: None,
            last_error: None,
            unread_count: 0,
            created_at: 10,
            updated_at: 10,
        }
    }

    fn sample_item(feed_id: &str, id: &str, guid: Option<&str>, url: Option<&str>) -> RssItem {
        RssItem {
            id: id.to_string(),
            feed_id: feed_id.to_string(),
            feed_title: None,
            guid: guid.map(str::to_string),
            url: url.map(str::to_string),
            title: format!("Item {id}"),
            author: Some("Author".to_string()),
            summary: Some("Summary".to_string()),
            content_html: Some("<p>Body</p>".to_string()),
            content_text: Some("Body".to_string()),
            published_at: Some(100),
            is_read: false,
            read_at: None,
            is_starred: false,
            created_at: 100,
            updated_at: 100,
        }
    }

    fn list_params(feed_id: Option<&str>, unread_only: bool) -> ListRssItemsParams {
        ListRssItemsParams {
            feed_id: feed_id.map(str::to_string),
            unread_only,
            starred_only: false,
            query: None,
            limit: 50,
            offset: 0,
        }
    }

    #[test]
    fn rss_feed_insert_list_and_delete() {
        let store = Store::open_in_memory().unwrap();
        let feed = sample_feed("feed-1", "https://example.com/feed.xml");

        store.insert_rss_feed(&feed).unwrap();

        let feeds = store.list_rss_feeds().unwrap();
        assert_eq!(feeds.len(), 1);
        assert_eq!(feeds[0].url, feed.url);
        assert_eq!(feeds[0].unread_count, 0);

        store.delete_rss_feed("feed-1").unwrap();
        assert!(store.list_rss_feeds().unwrap().is_empty());
    }

    #[test]
    fn rss_delete_feed_cascades_items() {
        let store = Store::open_in_memory().unwrap();
        let feed = sample_feed("feed-1", "https://example.com/feed.xml");
        store.insert_rss_feed(&feed).unwrap();
        store
            .upsert_rss_items(&[sample_item(
                "feed-1",
                "item-1",
                Some("guid-1"),
                Some("https://example.com/one"),
            )])
            .unwrap();

        store.delete_rss_feed("feed-1").unwrap();

        assert_eq!(store.count_rss_items(None).unwrap(), 0);
    }

    #[test]
    fn rss_upsert_dedupes_by_guid_then_preserves_read_state() {
        let store = Store::open_in_memory().unwrap();
        let feed = sample_feed("feed-1", "https://example.com/feed.xml");
        store.insert_rss_feed(&feed).unwrap();
        let mut item = sample_item(
            "feed-1",
            "item-1",
            Some("guid-1"),
            Some("https://example.com/one"),
        );
        store.upsert_rss_items(&[item.clone()]).unwrap();
        store.mark_rss_item_read("item-1", true).unwrap();

        item.id = "item-new".to_string();
        item.title = "Updated title".to_string();
        item.updated_at = 200;
        store.upsert_rss_items(&[item]).unwrap();

        assert_eq!(store.count_rss_items(None).unwrap(), 1);
        let stored = store.get_rss_item("item-1").unwrap().unwrap();
        assert_eq!(stored.title, "Updated title");
        assert!(stored.is_read);
        assert!(stored.read_at.is_some());
    }

    #[test]
    fn rss_items_can_be_starred_and_filtered() {
        let store = Store::open_in_memory().unwrap();
        store
            .insert_rss_feed(&sample_feed("feed-1", "https://example.com/feed.xml"))
            .unwrap();
        store
            .upsert_rss_items(&[
                sample_item("feed-1", "item-1", Some("guid-1"), Some("https://example.com/one")),
                sample_item("feed-1", "item-2", Some("guid-2"), Some("https://example.com/two")),
            ])
            .unwrap();

        store.mark_rss_item_starred("item-2", true).unwrap();

        let mut params = list_params(Some("feed-1"), false);
        params.starred_only = true;
        let items = store.list_rss_items(&params).unwrap();

        assert_eq!(items.len(), 1);
        assert_eq!(items[0].id, "item-2");
        assert!(items[0].is_starred);
    }

    #[test]
    fn rss_items_can_be_filtered_by_search_query() {
        let store = Store::open_in_memory().unwrap();
        store
            .insert_rss_feed(&sample_feed("feed-1", "https://example.com/feed.xml"))
            .unwrap();
        let mut rust_item = sample_item(
            "feed-1",
            "item-1",
            Some("guid-1"),
            Some("https://example.com/rust"),
        );
        rust_item.title = "Rust release notes".to_string();
        let mut design_item = sample_item(
            "feed-1",
            "item-2",
            Some("guid-2"),
            Some("https://example.com/design"),
        );
        design_item.title = "Design digest".to_string();
        store
            .upsert_rss_items(&[rust_item, design_item])
            .unwrap();

        let mut params = list_params(Some("feed-1"), false);
        params.query = Some("rust".to_string());
        let items = store.list_rss_items(&params).unwrap();

        assert_eq!(items.len(), 1);
        assert_eq!(items[0].id, "item-1");
    }

    #[test]
    fn rss_upsert_preserves_starred_state() {
        let store = Store::open_in_memory().unwrap();
        store
            .insert_rss_feed(&sample_feed("feed-1", "https://example.com/feed.xml"))
            .unwrap();
        let mut item = sample_item(
            "feed-1",
            "item-1",
            Some("guid-1"),
            Some("https://example.com/one"),
        );
        store.upsert_rss_items(&[item.clone()]).unwrap();
        store.mark_rss_item_starred("item-1", true).unwrap();

        item.title = "Updated title".to_string();
        item.updated_at = 200;
        store.upsert_rss_items(&[item]).unwrap();

        let stored = store.get_rss_item("item-1").unwrap().unwrap();
        assert_eq!(stored.title, "Updated title");
        assert!(stored.is_starred);
    }

    #[test]
    fn rss_upsert_dedupes_by_url_when_guid_is_missing() {
        let store = Store::open_in_memory().unwrap();
        store
            .insert_rss_feed(&sample_feed("feed-1", "https://example.com/feed.xml"))
            .unwrap();
        let mut item = sample_item("feed-1", "item-1", None, Some("https://example.com/one"));
        store.upsert_rss_items(&[item.clone()]).unwrap();

        item.id = "item-2".to_string();
        item.title = "Updated by URL".to_string();
        item.updated_at = 300;
        store.upsert_rss_items(&[item]).unwrap();

        assert_eq!(store.count_rss_items(Some("feed-1")).unwrap(), 1);
        let items = store
            .list_rss_items(&list_params(Some("feed-1"), false))
            .unwrap();
        assert_eq!(items[0].title, "Updated by URL");
    }

    #[test]
    fn rss_upsert_dedupes_by_fallback_identity_when_guid_and_url_are_missing() {
        let store = Store::open_in_memory().unwrap();
        store
            .insert_rss_feed(&sample_feed("feed-1", "https://example.com/feed.xml"))
            .unwrap();
        let mut item = sample_item("feed-1", "item-1", None, None);
        item.title = "Stable title".to_string();
        item.author = Some("Ada".to_string());
        item.published_at = Some(500);
        store.upsert_rss_items(&[item.clone()]).unwrap();
        store.mark_rss_item_read("item-1", true).unwrap();

        item.id = "item-2".to_string();
        item.summary = Some("Updated summary".to_string());
        item.updated_at = 600;
        store.upsert_rss_items(&[item]).unwrap();

        assert_eq!(store.count_rss_items(Some("feed-1")).unwrap(), 1);
        let stored = store.get_rss_item("item-1").unwrap().unwrap();
        assert_eq!(stored.summary.as_deref(), Some("Updated summary"));
        assert!(stored.is_read);
    }

    #[test]
    fn rss_upsert_keeps_title_only_items_separate_without_guid_or_url() {
        let store = Store::open_in_memory().unwrap();
        store
            .insert_rss_feed(&sample_feed("feed-1", "https://example.com/feed.xml"))
            .unwrap();
        let mut first = sample_item("feed-1", "item-1", None, None);
        first.author = None;
        first.published_at = None;
        let mut second = first.clone();
        second.id = "item-2".to_string();
        second.updated_at = 200;

        store.upsert_rss_items(&[first, second]).unwrap();

        assert_eq!(store.count_rss_items(Some("feed-1")).unwrap(), 2);
    }

    #[test]
    fn rss_mark_read_unread_and_unread_filter() {
        let store = Store::open_in_memory().unwrap();
        store
            .insert_rss_feed(&sample_feed("feed-1", "https://example.com/feed.xml"))
            .unwrap();
        store
            .upsert_rss_items(&[
                sample_item(
                    "feed-1",
                    "item-1",
                    Some("guid-1"),
                    Some("https://example.com/one"),
                ),
                sample_item(
                    "feed-1",
                    "item-2",
                    Some("guid-2"),
                    Some("https://example.com/two"),
                ),
            ])
            .unwrap();

        store.mark_rss_item_read("item-1", true).unwrap();
        let unread = store
            .list_rss_items(&list_params(Some("feed-1"), true))
            .unwrap();
        assert_eq!(unread.len(), 1);
        assert_eq!(unread[0].id, "item-2");

        store.mark_rss_item_read("item-1", false).unwrap();
        let item = store.get_rss_item("item-1").unwrap().unwrap();
        assert!(!item.is_read);
        assert!(item.read_at.is_none());
    }

    #[test]
    fn rss_mark_all_read_updates_scope_and_feed_counts() {
        let store = Store::open_in_memory().unwrap();
        store
            .insert_rss_feed(&sample_feed("feed-1", "https://example.com/feed.xml"))
            .unwrap();
        store
            .insert_rss_feed(&sample_feed("feed-2", "https://example.org/feed.xml"))
            .unwrap();
        store
            .upsert_rss_items(&[
                sample_item(
                    "feed-1",
                    "item-1",
                    Some("guid-1"),
                    Some("https://example.com/one"),
                ),
                sample_item(
                    "feed-2",
                    "item-2",
                    Some("guid-2"),
                    Some("https://example.org/two"),
                ),
            ])
            .unwrap();

        let updated = store.mark_all_rss_items_read(Some("feed-1")).unwrap();
        assert_eq!(updated, 1);

        let feeds = store.list_rss_feeds().unwrap();
        let feed_1 = feeds.iter().find(|feed| feed.id == "feed-1").unwrap();
        let feed_2 = feeds.iter().find(|feed| feed.id == "feed-2").unwrap();
        assert_eq!(feed_1.unread_count, 0);
        assert_eq!(feed_2.unread_count, 1);

        let updated = store.mark_all_rss_items_read(None).unwrap();
        assert_eq!(updated, 1);
        assert!(store
            .list_rss_items(&list_params(None, true))
            .unwrap()
            .is_empty());
    }

    #[test]
    fn rss_feed_error_and_success_status_are_persisted() {
        let store = Store::open_in_memory().unwrap();
        store
            .insert_rss_feed(&sample_feed("feed-1", "https://example.com/feed.xml"))
            .unwrap();

        store.set_rss_feed_error("feed-1", "timeout", 120).unwrap();
        let feed = store.get_rss_feed("feed-1").unwrap().unwrap();
        assert_eq!(feed.last_error.as_deref(), Some("timeout"));
        assert_eq!(feed.last_fetched_at, Some(120));
        assert_eq!(feed.last_success_at, None);

        store
            .update_rss_feed_success(
                "feed-1",
                "Updated Feed",
                Some("https://example.com"),
                Some("New description"),
                Some("\"etag\""),
                Some("Wed, 01 Jan 2025 00:00:00 GMT"),
                180,
            )
            .unwrap();
        let feed = store.get_rss_feed("feed-1").unwrap().unwrap();
        assert_eq!(feed.title, "Updated Feed");
        assert_eq!(feed.last_error, None);
        assert_eq!(feed.last_success_at, Some(180));
        assert_eq!(feed.etag.as_deref(), Some("\"etag\""));
    }
}
