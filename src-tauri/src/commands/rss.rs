use crate::rss_opml::{build_opml, parse_opml_feeds};
use crate::rss_service::{normalize_feed_url, RssService};
use crate::state::AppState;
use pebble_core::{
    new_id, now_timestamp, AddRssFeedRequest, ListRssItemsParams, PebbleError, RssFeed, RssItem,
    RssItemSummary,
};
use serde::Serialize;
use std::collections::HashSet;
use tauri::State;

#[derive(Debug, Clone, Serialize)]
pub struct ImportRssOpmlResult {
    pub added_count: usize,
    pub skipped_count: usize,
    pub error_count: usize,
    pub feeds: Vec<RssFeed>,
    pub errors: Vec<String>,
}

#[tauri::command]
pub async fn list_rss_feeds(
    state: State<'_, AppState>,
) -> std::result::Result<Vec<RssFeed>, PebbleError> {
    let store = state.store.clone();
    tokio::task::spawn_blocking(move || store.list_rss_feeds())
        .await
        .map_err(|e| PebbleError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn add_rss_feed(
    state: State<'_, AppState>,
    request: AddRssFeedRequest,
) -> std::result::Result<RssFeed, PebbleError> {
    let url = normalize_feed_url(&request.url)?;
    if state.store.get_rss_feed_by_url(&url)?.is_some() {
        return Err(PebbleError::Validation(
            "RSS feed already exists".to_string(),
        ));
    }

    let now = now_timestamp();
    let feed = RssFeed {
        id: new_id(),
        title: url.clone(),
        url,
        site_url: None,
        category: None,
        description: None,
        etag: None,
        last_modified: None,
        last_fetched_at: None,
        last_success_at: None,
        last_error: None,
        unread_count: 0,
        created_at: now,
        updated_at: now,
    };
    state.store.insert_rss_feed(&feed)?;

    let service = RssService::new()?;
    match service
        .refresh_feed(state.store.clone(), feed.id.clone())
        .await
    {
        Ok(feed) => Ok(feed),
        Err(err) => {
            tracing::warn!("Initial RSS refresh failed for {}: {}", feed.url, err);
            state.store.get_rss_feed(&feed.id)?.ok_or(err)
        }
    }
}

#[tauri::command]
pub async fn export_rss_opml(
    state: State<'_, AppState>,
) -> std::result::Result<String, PebbleError> {
    let store = state.store.clone();
    let feeds = tokio::task::spawn_blocking(move || store.list_rss_feeds())
        .await
        .map_err(|e| PebbleError::Internal(format!("Task join error: {e}")))??;
    Ok(build_opml(&feeds))
}

#[tauri::command]
pub async fn import_rss_opml(
    state: State<'_, AppState>,
    data: String,
) -> std::result::Result<ImportRssOpmlResult, PebbleError> {
    let outlines = parse_opml_feeds(&data)?;
    let service = RssService::new()?;
    let mut seen_urls = HashSet::new();
    let mut result = ImportRssOpmlResult {
        added_count: 0,
        skipped_count: 0,
        error_count: 0,
        feeds: Vec::new(),
        errors: Vec::new(),
    };

    for outline in outlines {
        let url = match normalize_feed_url(&outline.url) {
            Ok(url) => url,
            Err(err) => {
                result.error_count += 1;
                result.errors.push(format!("{}: {}", outline.url, err));
                continue;
            }
        };

        if !seen_urls.insert(url.clone()) || state.store.get_rss_feed_by_url(&url)?.is_some() {
            result.skipped_count += 1;
            continue;
        }

        let now = now_timestamp();
        let feed = RssFeed {
            id: new_id(),
            title: outline
                .title
                .as_deref()
                .map(str::trim)
                .filter(|title| !title.is_empty())
                .unwrap_or(&url)
                .to_string(),
            url: url.clone(),
            site_url: outline.site_url,
            category: outline.category,
            description: None,
            etag: None,
            last_modified: None,
            last_fetched_at: None,
            last_success_at: None,
            last_error: None,
            unread_count: 0,
            created_at: now,
            updated_at: now,
        };

        if let Err(err) = state.store.insert_rss_feed(&feed) {
            result.error_count += 1;
            result.errors.push(format!("{}: {}", url, err));
            continue;
        }

        result.added_count += 1;
        match service
            .refresh_feed(state.store.clone(), feed.id.clone())
            .await
        {
            Ok(feed) => result.feeds.push(feed),
            Err(err) => {
                result.error_count += 1;
                result.errors.push(format!("{}: {}", url, err));
                result
                    .feeds
                    .push(state.store.get_rss_feed(&feed.id)?.unwrap_or(feed));
            }
        }
    }

    Ok(result)
}

#[tauri::command]
pub async fn delete_rss_feed(
    state: State<'_, AppState>,
    feed_id: String,
) -> std::result::Result<(), PebbleError> {
    let store = state.store.clone();
    tokio::task::spawn_blocking(move || store.delete_rss_feed(&feed_id))
        .await
        .map_err(|e| PebbleError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn refresh_rss_feed(
    state: State<'_, AppState>,
    feed_id: String,
) -> std::result::Result<RssFeed, PebbleError> {
    let service = RssService::new()?;
    service.refresh_feed(state.store.clone(), feed_id).await
}

#[tauri::command]
pub async fn refresh_all_rss_feeds(
    state: State<'_, AppState>,
) -> std::result::Result<Vec<RssFeed>, PebbleError> {
    let feeds = state.store.list_rss_feeds()?;
    let service = RssService::new()?;
    for feed in feeds {
        if let Err(err) = service
            .refresh_feed(state.store.clone(), feed.id.clone())
            .await
        {
            tracing::warn!("RSS refresh failed for {}: {}", feed.url, err);
        }
    }
    state.store.list_rss_feeds()
}

#[tauri::command]
pub async fn list_rss_items(
    state: State<'_, AppState>,
    feed_id: Option<String>,
    unread_only: bool,
    starred_only: bool,
    query: Option<String>,
    limit: u32,
    offset: u32,
) -> std::result::Result<Vec<RssItemSummary>, PebbleError> {
    let store = state.store.clone();
    let params = ListRssItemsParams {
        feed_id,
        unread_only,
        starred_only,
        query,
        limit,
        offset,
    };
    tokio::task::spawn_blocking(move || store.list_rss_items(&params))
        .await
        .map_err(|e| PebbleError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn get_rss_item(
    state: State<'_, AppState>,
    item_id: String,
) -> std::result::Result<Option<RssItem>, PebbleError> {
    let store = state.store.clone();
    tokio::task::spawn_blocking(move || store.get_rss_item(&item_id))
        .await
        .map_err(|e| PebbleError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn mark_rss_item_read(
    state: State<'_, AppState>,
    item_id: String,
    is_read: bool,
) -> std::result::Result<(), PebbleError> {
    let store = state.store.clone();
    tokio::task::spawn_blocking(move || store.mark_rss_item_read(&item_id, is_read))
        .await
        .map_err(|e| PebbleError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn mark_rss_item_starred(
    state: State<'_, AppState>,
    item_id: String,
    is_starred: bool,
) -> std::result::Result<(), PebbleError> {
    let store = state.store.clone();
    tokio::task::spawn_blocking(move || store.mark_rss_item_starred(&item_id, is_starred))
        .await
        .map_err(|e| PebbleError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn mark_all_rss_items_read(
    state: State<'_, AppState>,
    feed_id: Option<String>,
) -> std::result::Result<usize, PebbleError> {
    let store = state.store.clone();
    tokio::task::spawn_blocking(move || store.mark_all_rss_items_read(feed_id.as_deref()))
        .await
        .map_err(|e| PebbleError::Internal(format!("Task join error: {e}")))?
}
