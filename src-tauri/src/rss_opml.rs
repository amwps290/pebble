use pebble_core::{PebbleError, Result, RssFeed};
use quick_xml::events::{BytesStart, Event};
use quick_xml::Reader;
use std::collections::BTreeMap;

const MAX_OPML_BYTES: usize = 5 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct ParsedOpmlFeed {
    pub title: Option<String>,
    pub url: String,
    pub site_url: Option<String>,
    pub category: Option<String>,
}

#[derive(Debug, Default)]
struct OpmlGroup<'a> {
    children: BTreeMap<String, OpmlGroup<'a>>,
    feeds: Vec<&'a RssFeed>,
}

#[derive(Debug, Clone, Default)]
struct OutlineAttrs {
    title: Option<String>,
    text: Option<String>,
    xml_url: Option<String>,
    site_url: Option<String>,
    category: Option<String>,
}

pub(crate) fn parse_opml_feeds(data: &str) -> Result<Vec<ParsedOpmlFeed>> {
    if data.len() > MAX_OPML_BYTES {
        return Err(PebbleError::Validation(
            "OPML file is too large to import".to_string(),
        ));
    }

    let mut reader = Reader::from_str(data);
    reader.config_mut().trim_text(true);
    let mut feeds = Vec::new();
    let mut saw_opml = false;
    let mut category_stack: Vec<String> = Vec::new();
    let mut outline_stack: Vec<bool> = Vec::new();

    loop {
        match reader.read_event() {
            Ok(Event::Start(event)) => {
                if name_eq(event.name().as_ref(), b"opml") {
                    saw_opml = true;
                }
                if name_eq(event.name().as_ref(), b"outline") {
                    let attrs = parse_outline_attrs(&reader, &event)?;
                    if let Some(feed) = feed_from_outline(attrs.clone(), &category_stack) {
                        feeds.push(feed);
                        outline_stack.push(false);
                    } else {
                        let category = attrs
                            .title
                            .or(attrs.text)
                            .and_then(|value| normalize_category_name(&value));
                        if let Some(category) = category {
                            category_stack.push(category);
                            outline_stack.push(true);
                        } else {
                            outline_stack.push(false);
                        }
                    }
                }
            }
            Ok(Event::Empty(event)) => {
                if name_eq(event.name().as_ref(), b"opml") {
                    saw_opml = true;
                }
                if name_eq(event.name().as_ref(), b"outline") {
                    let attrs = parse_outline_attrs(&reader, &event)?;
                    if let Some(feed) = feed_from_outline(attrs, &category_stack) {
                        feeds.push(feed);
                    }
                }
            }
            Ok(Event::End(event)) => {
                if name_eq(event.name().as_ref(), b"outline")
                    && outline_stack.pop().unwrap_or(false)
                {
                    category_stack.pop();
                }
            }
            Ok(Event::Eof) => break,
            Err(e) => {
                return Err(PebbleError::Validation(format!("Invalid OPML XML: {e}")));
            }
            _ => {}
        }
    }

    if !saw_opml {
        return Err(PebbleError::Validation(
            "The selected file is not an OPML document".to_string(),
        ));
    }
    if feeds.is_empty() {
        return Err(PebbleError::Validation(
            "No RSS feed URLs were found in the OPML document".to_string(),
        ));
    }

    Ok(feeds)
}

pub(crate) fn build_opml(feeds: &[RssFeed]) -> String {
    let mut output = String::from(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0">
  <head>
    <title>Pebble RSS Subscriptions</title>
  </head>
  <body>
"#,
    );

    let groups = group_feeds(feeds);
    write_group(&mut output, &groups, 2);

    output.push_str("  </body>\n</opml>\n");
    output
}

fn parse_outline_attrs(reader: &Reader<&[u8]>, event: &BytesStart<'_>) -> Result<OutlineAttrs> {
    let mut attrs = OutlineAttrs::default();
    for attr in event.attributes() {
        let attr =
            attr.map_err(|e| PebbleError::Validation(format!("Invalid OPML attribute: {e}")))?;
        let value = attr
            .decode_and_unescape_value(reader.decoder())
            .map_err(|e| PebbleError::Validation(format!("Invalid OPML attribute value: {e}")))?
            .trim()
            .to_string();
        if value.is_empty() {
            continue;
        }

        match attr.key.as_ref().to_ascii_lowercase().as_slice() {
            b"title" => attrs.title = Some(value),
            b"text" => attrs.text = Some(value),
            b"xmlurl" => attrs.xml_url = Some(value),
            b"htmlurl" | b"html_url" => attrs.site_url = Some(value),
            b"category" => attrs.category = normalize_category_name(&value),
            _ => {}
        }
    }
    Ok(attrs)
}

fn feed_from_outline(attrs: OutlineAttrs, category_stack: &[String]) -> Option<ParsedOpmlFeed> {
    let url = attrs.xml_url?;
    let category = attrs
        .category
        .or_else(|| category_from_stack(category_stack));

    Some(ParsedOpmlFeed {
        title: attrs.title.or(attrs.text),
        url,
        site_url: attrs.site_url,
        category,
    })
}

fn category_from_stack(category_stack: &[String]) -> Option<String> {
    if category_stack.is_empty() {
        None
    } else {
        Some(category_stack.join(" / "))
    }
}

fn normalize_category_name(value: &str) -> Option<String> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return None;
    }

    let parts: Vec<&str> = trimmed
        .split('/')
        .map(str::trim)
        .filter(|part| !part.is_empty())
        .collect();
    if parts.is_empty() {
        None
    } else {
        Some(parts.join(" / "))
    }
}

fn category_segments(value: &str) -> Vec<String> {
    value
        .split('/')
        .flat_map(|part| part.split(" / "))
        .map(str::trim)
        .filter(|part| !part.is_empty())
        .map(str::to_string)
        .collect()
}

fn group_feeds(feeds: &[RssFeed]) -> OpmlGroup<'_> {
    let mut root = OpmlGroup::default();
    for feed in feeds {
        let Some(category) = feed.category.as_deref().and_then(normalize_category_name) else {
            root.feeds.push(feed);
            continue;
        };

        let mut group = &mut root;
        for segment in category_segments(&category) {
            group = group.children.entry(segment).or_default();
        }
        group.feeds.push(feed);
    }
    root
}

fn write_group(output: &mut String, group: &OpmlGroup<'_>, indent_level: usize) {
    for feed in &group.feeds {
        write_feed_outline(output, feed, indent_level);
    }
    for (name, child) in &group.children {
        let indent = " ".repeat(indent_level * 2);
        output.push_str(&indent);
        output.push_str("<outline text=\"");
        output.push_str(&escape_attr(name));
        output.push_str("\" title=\"");
        output.push_str(&escape_attr(name));
        output.push_str("\">\n");
        write_group(output, child, indent_level + 1);
        output.push_str(&indent);
        output.push_str("</outline>\n");
    }
}

fn write_feed_outline(output: &mut String, feed: &RssFeed, indent_level: usize) {
    let indent = " ".repeat(indent_level * 2);
    output.push_str(&indent);
    output.push_str("<outline type=\"rss\"");
    output.push_str(" text=\"");
    output.push_str(&escape_attr(&feed.title));
    output.push('"');
    output.push_str(" title=\"");
    output.push_str(&escape_attr(&feed.title));
    output.push('"');
    output.push_str(" xmlUrl=\"");
    output.push_str(&escape_attr(&feed.url));
    output.push('"');
    if let Some(site_url) = feed
        .site_url
        .as_deref()
        .filter(|value| !value.trim().is_empty())
    {
        output.push_str(" htmlUrl=\"");
        output.push_str(&escape_attr(site_url));
        output.push('"');
    }
    output.push_str(" />\n");
}

fn name_eq(actual: &[u8], expected: &[u8]) -> bool {
    actual.eq_ignore_ascii_case(expected)
}

fn escape_attr(value: &str) -> String {
    value
        .chars()
        .flat_map(|ch| match ch {
            '&' => "&amp;".chars().collect::<Vec<_>>(),
            '"' => "&quot;".chars().collect::<Vec<_>>(),
            '\'' => "&apos;".chars().collect::<Vec<_>>(),
            '<' => "&lt;".chars().collect::<Vec<_>>(),
            '>' => "&gt;".chars().collect::<Vec<_>>(),
            _ => vec![ch],
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn feed(title: &str, url: &str, site_url: Option<&str>, category: Option<&str>) -> RssFeed {
        RssFeed {
            id: format!("feed-{title}"),
            url: url.to_string(),
            title: title.to_string(),
            site_url: site_url.map(str::to_string),
            category: category.map(str::to_string),
            description: None,
            etag: None,
            last_modified: None,
            last_fetched_at: None,
            last_success_at: None,
            last_error: None,
            unread_count: 0,
            created_at: 1,
            updated_at: 1,
        }
    }

    #[test]
    fn parses_opml_outline_urls_and_titles() {
        let data = r#"<?xml version="1.0"?>
<opml version="2.0">
  <body>
    <outline text="Tech">
      <outline type="rss" text="Example &amp; Feed" xmlUrl="https://example.com/feed.xml" htmlUrl="https://example.com" />
      <outline type="rss" title="Another" xmlUrl="https://example.org/rss" />
    </outline>
  </body>
</opml>"#;

        let feeds = parse_opml_feeds(data).unwrap();

        assert_eq!(feeds.len(), 2);
        assert_eq!(feeds[0].title.as_deref(), Some("Example & Feed"));
        assert_eq!(feeds[0].url, "https://example.com/feed.xml");
        assert_eq!(feeds[0].site_url.as_deref(), Some("https://example.com"));
        assert_eq!(feeds[0].category.as_deref(), Some("Tech"));
        assert_eq!(feeds[1].title.as_deref(), Some("Another"));
        assert_eq!(feeds[1].category.as_deref(), Some("Tech"));
    }

    #[test]
    fn parses_nested_opml_categories_and_category_attribute() {
        let data = r#"<?xml version="1.0"?>
<opml version="2.0">
  <body>
    <outline text="Tech">
      <outline text="Rust">
        <outline type="rss" text="Rust Blog" xmlUrl="https://blog.rust-lang.org/feed.xml" />
      </outline>
      <outline type="rss" text="Explicit" category="/News/World" xmlUrl="https://example.com/world.xml" />
    </outline>
  </body>
</opml>"#;

        let feeds = parse_opml_feeds(data).unwrap();

        assert_eq!(feeds.len(), 2);
        assert_eq!(feeds[0].category.as_deref(), Some("Tech / Rust"));
        assert_eq!(feeds[1].category.as_deref(), Some("News / World"));
    }

    #[test]
    fn rejects_non_opml_documents() {
        let err = parse_opml_feeds("<rss><channel /></rss>").unwrap_err();
        assert!(err.to_string().contains("not an OPML"));
    }

    #[test]
    fn exports_feed_list_as_opml() {
        let opml = build_opml(&[
            feed(
                "A & B",
                "https://example.com/feed.xml",
                Some("https://example.com/?a=1&b=2"),
                None,
            ),
            feed(
                "Quotes \"Feed\"",
                "https://example.org/rss",
                None,
                Some("Tech / Rust"),
            ),
        ]);

        assert!(opml.contains("<opml version=\"2.0\">"));
        assert!(opml.contains("title=\"A &amp; B\""));
        assert!(opml.contains("htmlUrl=\"https://example.com/?a=1&amp;b=2\""));
        assert!(opml.contains("<outline text=\"Tech\" title=\"Tech\">"));
        assert!(opml.contains("<outline text=\"Rust\" title=\"Rust\">"));
        assert!(opml.contains("title=\"Quotes &quot;Feed&quot;\""));
    }
}
