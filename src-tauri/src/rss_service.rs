use feed_rs::model::{Content, Link, Text};
use pebble_core::{new_id, now_timestamp, PebbleError, Result, RssFeed, RssItem};
use pebble_store::Store;
use reqwest::header::{
    HeaderMap, HeaderName, ETAG, IF_MODIFIED_SINCE, IF_NONE_MATCH, LAST_MODIFIED,
};
use reqwest::{Client, StatusCode, Url};
use std::sync::Arc;
use std::time::Duration;

pub(crate) struct ParsedRssDocument {
    pub title: String,
    pub site_url: Option<String>,
    pub description: Option<String>,
    pub items: Vec<RssItem>,
}

pub(crate) struct RssService {
    client: Client,
}

impl RssService {
    pub(crate) fn new() -> Result<Self> {
        let client = Client::builder()
            .timeout(Duration::from_secs(15))
            .user_agent(format!("Pebble/{} RSS", env!("CARGO_PKG_VERSION")))
            .build()
            .map_err(|e| PebbleError::Network(format!("Failed to create RSS HTTP client: {e}")))?;
        Ok(Self { client })
    }

    pub(crate) async fn refresh_feed(&self, store: Arc<Store>, feed_id: String) -> Result<RssFeed> {
        let feed = store
            .get_rss_feed(&feed_id)?
            .ok_or_else(|| PebbleError::Validation("RSS feed not found".to_string()))?;

        let mut request = self.client.get(&feed.url);
        if let Some(etag) = feed.etag.as_deref() {
            request = request.header(IF_NONE_MATCH, etag);
        }
        if let Some(last_modified) = feed.last_modified.as_deref() {
            request = request.header(IF_MODIFIED_SINCE, last_modified);
        }

        let response = match request.send().await {
            Ok(response) => response,
            Err(e) => {
                let message = format!("Failed to fetch RSS feed: {e}");
                store.set_rss_feed_error(&feed.id, &message, now_timestamp())?;
                return Err(PebbleError::Network(message));
            }
        };

        let fetched_at = now_timestamp();
        if response.status() == StatusCode::NOT_MODIFIED {
            store.mark_rss_feed_fetch_success(
                &feed.id,
                feed.etag.as_deref(),
                feed.last_modified.as_deref(),
                fetched_at,
            )?;
            return store
                .get_rss_feed(&feed.id)?
                .ok_or_else(|| PebbleError::Validation("RSS feed not found".to_string()));
        }

        if !response.status().is_success() {
            let message = format!("RSS feed returned HTTP {}", response.status());
            store.set_rss_feed_error(&feed.id, &message, fetched_at)?;
            return Err(PebbleError::Network(message));
        }

        let headers = response.headers().clone();
        let etag = header_value(&headers, &ETAG);
        let last_modified = header_value(&headers, &LAST_MODIFIED);
        let bytes = match response.bytes().await {
            Ok(bytes) => bytes,
            Err(e) => {
                let message = format!("Failed to read RSS response body: {e}");
                store.set_rss_feed_error(&feed.id, &message, fetched_at)?;
                return Err(PebbleError::Network(message));
            }
        };

        let parsed = match parse_feed_document(&feed.id, &bytes) {
            Ok(parsed) => parsed,
            Err(e) => {
                store.set_rss_feed_error(&feed.id, &e.to_string(), fetched_at)?;
                return Err(e);
            }
        };

        store.upsert_rss_items(&parsed.items)?;
        let title = if parsed.title.trim().is_empty() {
            feed.title.as_str()
        } else {
            parsed.title.as_str()
        };
        store.update_rss_feed_success(
            &feed.id,
            title,
            parsed.site_url.as_deref(),
            parsed.description.as_deref(),
            etag.as_deref(),
            last_modified.as_deref(),
            fetched_at,
        )?;

        store
            .get_rss_feed(&feed.id)?
            .ok_or_else(|| PebbleError::Validation("RSS feed not found".to_string()))
    }
}

pub(crate) fn normalize_feed_url(raw: &str) -> Result<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(PebbleError::Validation(
            "RSS feed URL is required".to_string(),
        ));
    }
    let url = Url::parse(trimmed)
        .map_err(|e| PebbleError::Validation(format!("Invalid RSS feed URL: {e}")))?;
    match url.scheme() {
        "http" | "https" => Ok(url.to_string()),
        _ => Err(PebbleError::Validation(
            "RSS feed URL must use http or https".to_string(),
        )),
    }
}

pub(crate) fn parse_feed_document(feed_id: &str, bytes: &[u8]) -> Result<ParsedRssDocument> {
    let feed = feed_rs::parser::parse(bytes)
        .map_err(|e| PebbleError::Validation(format!("Invalid RSS/Atom feed: {e}")))?;
    let title = feed
        .title
        .as_ref()
        .map(text_value)
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| "Untitled feed".to_string());
    let site_url = alternate_link(&feed.links);
    let description = feed
        .description
        .as_ref()
        .map(text_value)
        .filter(|value| !value.is_empty());
    let now = now_timestamp();

    let items = feed
        .entries
        .into_iter()
        .map(|entry| {
            let title = entry
                .title
                .as_ref()
                .map(text_value)
                .filter(|value| !value.is_empty())
                .unwrap_or_else(|| "(untitled)".to_string());
            let summary = entry
                .summary
                .as_ref()
                .map(text_value)
                .filter(|value| !value.is_empty());
            let (content_html, content_text) = entry
                .content
                .as_ref()
                .map(split_content_body)
                .filter(|(html, text)| html.is_some() || text.is_some())
                .unwrap_or_else(|| split_optional_body(summary.clone()));
            let author = entry.authors.first().and_then(|author| {
                let name = author.name.trim();
                if name.is_empty() {
                    author.email.clone()
                } else {
                    Some(name.to_string())
                }
            });
            let published_at = entry
                .published
                .as_ref()
                .or(entry.updated.as_ref())
                .map(|date| date.timestamp());
            let url = alternate_link(&entry.links);
            let guid = non_empty_string(entry.id);

            RssItem {
                id: new_id(),
                feed_id: feed_id.to_string(),
                feed_title: None,
                guid,
                url,
                title,
                author,
                summary,
                content_html,
                content_text,
                published_at,
                is_read: false,
                read_at: None,
                is_starred: false,
                created_at: now,
                updated_at: now,
            }
        })
        .collect();

    Ok(ParsedRssDocument {
        title,
        site_url,
        description,
        items,
    })
}

fn header_value(headers: &HeaderMap, name: &HeaderName) -> Option<String> {
    headers
        .get(name)
        .and_then(|value| value.to_str().ok())
        .map(str::to_string)
}

fn text_value(text: &Text) -> String {
    text.content.trim().to_string()
}

fn split_content_body(content: &Content) -> (Option<String>, Option<String>) {
    split_optional_body(content.body.clone())
}

fn split_optional_body(body: Option<String>) -> (Option<String>, Option<String>) {
    let Some(body) = body
        .map(|body| body.trim().to_string())
        .filter(|body| !body.is_empty())
    else {
        return (None, None);
    };
    if looks_like_html_fragment(&body) {
        (Some(body), None)
    } else {
        (None, Some(body))
    }
}

fn looks_like_html_fragment(value: &str) -> bool {
    let lower = value.to_ascii_lowercase();
    [
        "<a ",
        "<article",
        "<b>",
        "<blockquote",
        "<br",
        "<code",
        "<div",
        "<em>",
        "<figure",
        "<h1",
        "<h2",
        "<h3",
        "<h4",
        "<h5",
        "<h6",
        "<hr",
        "<img",
        "<li",
        "<ol",
        "<p",
        "<pre",
        "<section",
        "<span",
        "<strong",
        "<table",
        "<tbody",
        "<td",
        "<th",
        "<thead",
        "<tr",
        "<ul",
        "</a>",
        "</article>",
        "</b>",
        "</blockquote>",
        "</code>",
        "</div>",
        "</em>",
        "</figure>",
        "</h1>",
        "</h2>",
        "</h3>",
        "</h4>",
        "</h5>",
        "</h6>",
        "</li>",
        "</ol>",
        "</p>",
        "</pre>",
        "</section>",
        "</span>",
        "</strong>",
        "</table>",
        "</tbody>",
        "</td>",
        "</th>",
        "</thead>",
        "</tr>",
        "</ul>",
    ]
    .iter()
    .any(|tag| lower.contains(tag))
}

fn non_empty_string(value: String) -> Option<String> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

fn alternate_link(links: &[Link]) -> Option<String> {
    links
        .iter()
        .find(|link| {
            link.rel
                .as_deref()
                .map(|rel| rel.eq_ignore_ascii_case("alternate"))
                .unwrap_or(true)
        })
        .or_else(|| links.first())
        .map(|link| link.href.trim().to_string())
        .filter(|href| !href.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rss_parser_reads_rss_fixture() {
        let xml = br#"<?xml version="1.0" encoding="UTF-8"?>
            <rss version="2.0">
              <channel>
                <title>Example RSS</title>
                <link>https://example.com</link>
                <description>RSS description</description>
                <item>
                  <guid>item-guid</guid>
                  <title>RSS item</title>
                  <link>https://example.com/post</link>
                  <description><![CDATA[<p>Summary</p>]]></description>
                  <pubDate>Wed, 01 Jan 2025 00:00:00 GMT</pubDate>
                  <author>author@example.com</author>
                </item>
              </channel>
            </rss>"#;

        let parsed = parse_feed_document("feed-1", xml).unwrap();

        assert_eq!(parsed.title, "Example RSS");
        assert_eq!(parsed.site_url.as_deref(), Some("https://example.com/"));
        assert_eq!(parsed.items.len(), 1);
        assert_eq!(parsed.items[0].guid.as_deref(), Some("item-guid"));
        assert_eq!(
            parsed.items[0].url.as_deref(),
            Some("https://example.com/post")
        );
        assert_eq!(parsed.items[0].title, "RSS item");
    }

    #[test]
    fn rss_parser_reads_atom_fixture() {
        let xml = br#"<?xml version="1.0" encoding="UTF-8"?>
            <feed xmlns="http://www.w3.org/2005/Atom">
              <title>Example Atom</title>
              <link href="https://example.org/" rel="alternate" />
              <updated>2025-01-02T00:00:00Z</updated>
              <entry>
                <id>tag:example.org,2025:1</id>
                <title>Atom item</title>
                <link href="https://example.org/post" />
                <updated>2025-01-02T01:00:00Z</updated>
                <author><name>Ada</name></author>
                <content type="html">&lt;p&gt;Atom body&lt;/p&gt;</content>
              </entry>
            </feed>"#;

        let parsed = parse_feed_document("feed-1", xml).unwrap();

        assert_eq!(parsed.title, "Example Atom");
        assert_eq!(parsed.site_url.as_deref(), Some("https://example.org/"));
        assert_eq!(parsed.items.len(), 1);
        assert_eq!(
            parsed.items[0].guid.as_deref(),
            Some("tag:example.org,2025:1")
        );
        assert_eq!(parsed.items[0].author.as_deref(), Some("Ada"));
        assert_eq!(
            parsed.items[0].content_html.as_deref(),
            Some("<p>Atom body</p>")
        );
    }

    #[test]
    fn rss_parser_keeps_unmarked_content_as_plain_text() {
        let xml = br#"<?xml version="1.0" encoding="UTF-8"?>
            <rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/">
              <channel>
                <title>Plain Content Feed</title>
                <link>https://example.net</link>
                <description>Plain feed</description>
                <item>
                  <guid>plain-content</guid>
                  <title>Plain content item</title>
                  <link>https://example.net/plain</link>
                  <description>Short summary</description>
                  <content:encoded><![CDATA[first line
second line

https://example.net/plain]]></content:encoded>
                </item>
              </channel>
            </rss>"#;

        let parsed = parse_feed_document("feed-1", xml).unwrap();

        assert_eq!(parsed.items.len(), 1);
        assert_eq!(parsed.items[0].content_html, None);
        assert_eq!(
            parsed.items[0].content_text.as_deref(),
            Some("first line\nsecond line\n\nhttps://example.net/plain")
        );
    }
}
