//! Safe external URL opening and privacy-first link metadata previews.
//!
//! Links are only opened in the system browser after an explicit user click (AGENTS.md §5).
//! Link previews are only fetched on explicit user click and block loopback / private /
//! link-local addresses to prevent SSRF.

use serde::Serialize;
use std::net::IpAddr;
use std::time::Duration;
use url::Url;

const MAX_HTML_BYTES: usize = 256 * 1024;
const PREVIEW_TIMEOUT: Duration = Duration::from_secs(5);

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct LinkPreview {
    pub url: String,
    pub domain: String,
    pub title: String,
    pub description: String,
    pub site_name: String,
}

/// Parses and validates that `raw` is a safe `http://` or `https://` URL.
pub fn parse_safe_url(raw: &str) -> Result<Url, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.chars().any(|c| c.is_control()) {
        return Err("That link is not valid.".into());
    }
    let parsed = Url::parse(trimmed).map_err(|_| "That link is not valid.".to_string())?;
    match parsed.scheme() {
        "http" | "https" => {}
        _ => return Err("Only web links (http or https) can be opened.".into()),
    }
    if parsed.host_str().is_none() {
        return Err("That link has no web address.".into());
    }
    Ok(parsed)
}

/// Opens a validated `http://` or `https://` URL in the OS default browser.
pub fn open_external(raw: &str) -> Result<(), String> {
    let url = parse_safe_url(raw)?;
    let s = url.as_str();
    #[cfg(target_os = "macos")]
    let status = std::process::Command::new("open").arg(s).status();
    #[cfg(target_os = "windows")]
    let status = std::process::Command::new("rundll32").args(["url.dll,FileProtocolHandler", s]).status();
    #[cfg(all(unix, not(target_os = "macos")))]
    let status = std::process::Command::new("xdg-open").arg(s).status();

    match status {
        Ok(st) if st.success() => Ok(()),
        _ => Err("Could not open that link in your browser.".into()),
    }
}

fn is_public_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            !v4.is_private()
                && !v4.is_loopback()
                && !v4.is_link_local()
                && !v4.is_broadcast()
                && !v4.is_multicast()
                && !v4.is_unspecified()
                && !(v4.octets()[0] == 100 && (v4.octets()[1] & 0b1100_0000) == 64) // CGNAT 100.64.0.0/10
        }
        IpAddr::V6(v6) => {
            !v6.is_loopback()
                && !v6.is_multicast()
                && !v6.is_unspecified()
                && (v6.segments()[0] & 0xfe00) != 0xfc00 // unique local fc00::/7
                && (v6.segments()[0] & 0xffc0) != 0xfe80 // link-local fe80::/10
        }
    }
}

/// Fetches text-only metadata (title, description, site name) for a public `http(s)` URL.
pub async fn fetch_preview(raw: &str) -> Result<LinkPreview, String> {
    let url = parse_safe_url(raw)?;
    let host = url.host_str().ok_or_else(|| "That link has no web address.".to_string())?.to_string();
    let port = url.port_or_known_default().unwrap_or(443);

    // Block localhost and non-public IP addresses before connecting (SSRF protection).
    let addrs = tokio::net::lookup_host((host.as_str(), port))
        .await
        .map_err(|_| "Could not reach that website.".to_string())?;
    let mut found_public = false;
    for addr in addrs {
        if !is_public_ip(addr.ip()) {
            return Err("Previews are not loaded for local or private network addresses.".into());
        }
        found_public = true;
    }
    if !found_public {
        return Err("Could not reach that website.".into());
    }

    let client = reqwest::Client::builder()
        .timeout(PREVIEW_TIMEOUT)
        .redirect(reqwest::redirect::Policy::limited(3))
        .user_agent("VeasnaLite/0.1 (LinkPreview)")
        .build()
        .map_err(|_| "Could not start the preview request.".to_string())?;

    let mut resp = client
        .get(url.clone())
        .header("Accept", "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1")
        .send()
        .await
        .map_err(|_| "Could not load a preview for that link.".to_string())?;

    if !resp.status().is_success() {
        return Err("That website did not return a preview.".into());
    }
    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();
    if !content_type.is_empty() && !content_type.contains("html") && !content_type.contains("xml") {
        return Err("That link is not a web page.".into());
    }

    let mut buf = Vec::new();
    while let Some(chunk) = resp.chunk().await.map_err(|_| "Could not read that web page.".to_string())? {
        let take = (MAX_HTML_BYTES.saturating_sub(buf.len())).min(chunk.len());
        buf.extend_from_slice(&chunk[..take]);
        if buf.len() >= MAX_HTML_BYTES {
            break;
        }
    }

    let html = String::from_utf8_lossy(&buf);
    let mut preview = parse_html_meta(&html, url.as_str(), &host);
    if preview.title.is_empty() && preview.description.is_empty() {
        preview.title = host.clone();
    }
    Ok(preview)
}

/// Extracts `<title>`, `og:title`, `og:description`, `description`, and `og:site_name` from HTML.
pub fn parse_html_meta(html: &str, url: &str, domain: &str) -> LinkPreview {
    let og_title = meta_content(html, "og:title").or_else(|| meta_content(html, "twitter:title"));
    let html_title = tag_text(html, "title");
    let description = meta_content(html, "og:description")
        .or_else(|| meta_content(html, "twitter:description"))
        .or_else(|| meta_content(html, "description"))
        .unwrap_or_default();
    let site_name = meta_content(html, "og:site_name").unwrap_or_default();

    LinkPreview {
        url: url.to_string(),
        domain: domain.to_string(),
        title: clip(&decode_entities(&og_title.or(html_title).unwrap_or_default()), 160),
        description: clip(&decode_entities(&description), 240),
        site_name: clip(&decode_entities(&site_name), 80),
    }
}

fn tag_text(html: &str, tag: &str) -> Option<String> {
    let lower = html.to_ascii_lowercase();
    let open = format!("<{tag}");
    let start = lower.find(&open)?;
    let after_open = html[start..].find('>')? + start + 1;
    let close = format!("</{tag}>");
    let end = lower[after_open..].find(&close)? + after_open;
    let text = html[after_open..end].trim();
    (!text.is_empty()).then(|| collapse_ws(text))
}

fn meta_content(html: &str, key: &str) -> Option<String> {
    let lower = html.to_ascii_lowercase();
    let target = key.to_ascii_lowercase();
    let mut pos = 0;
    while let Some(rel) = lower[pos..].find("<meta") {
        let start = pos + rel;
        let Some(end_rel) = lower[start..].find('>') else { break };
        let tag = &html[start..=start + end_rel];
        let tag_lower = &lower[start..=start + end_rel];
        let prop = attr_value(tag, tag_lower, "property").or_else(|| attr_value(tag, tag_lower, "name"));
        if prop.as_deref().is_some_and(|p| p.eq_ignore_ascii_case(&target))
            && let Some(val) = attr_value(tag, tag_lower, "content")
        {
            let cleaned = collapse_ws(&val);
            if !cleaned.is_empty() {
                return Some(cleaned);
            }
        }
        pos = start + end_rel + 1;
    }
    None
}

fn attr_value(tag: &str, tag_lower: &str, name: &str) -> Option<String> {
    let pat = format!("{name}=");
    let mut i = 0;
    while let Some(rel) = tag_lower[i..].find(&pat) {
        let pos = i + rel;
        // Ensure attribute name is preceded by whitespace.
        if pos > 0 && !tag_lower.as_bytes()[pos - 1].is_ascii_whitespace() {
            i = pos + pat.len();
            continue;
        }
        let rest = &tag[pos + pat.len()..];
        let bytes = rest.as_bytes();
        if let Some(&q @ (b'"' | b'\'')) = bytes.first() {
            if let Some(end) = rest[1..].find(q as char) {
                return Some(rest[1..1 + end].to_string());
            }
        } else {
            let end = rest.find(|c: char| c.is_whitespace() || c == '>').unwrap_or(rest.len());
            return Some(rest[..end].to_string());
        }
        break;
    }
    None
}

fn collapse_ws(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn clip(s: &str, max: usize) -> String {
    let mut out: String = s.chars().take(max).collect();
    if s.chars().count() > max {
        out.push('…');
    }
    out
}

fn decode_entities(s: &str) -> String {
    s.replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
        .replace("&nbsp;", " ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_only_http_and_https_urls() {
        assert!(parse_safe_url("https://example.org/hello").is_ok());
        assert!(parse_safe_url("http://example.org").is_ok());
        assert!(parse_safe_url("javascript:alert(1)").is_err());
        assert!(parse_safe_url("file:///etc/passwd").is_err());
        assert!(parse_safe_url("https://example.org/\nfoo").is_err());
    }

    #[test]
    fn extracts_og_and_title_metadata() {
        let html = r#"
            <html><head>
              <title>Fallback &amp; Title</title>
              <meta property="og:title" content="Veasna &quot;Lite&quot;">
              <meta name="description" content="Private   serverless   messenger">
              <meta property="og:site_name" content="Veasna">
            </head></html>
        "#;
        let p = parse_html_meta(html, "https://veasna.im", "veasna.im");
        assert_eq!(p.title, "Veasna \"Lite\"");
        assert_eq!(p.description, "Private serverless messenger");
        assert_eq!(p.site_name, "Veasna");
    }

    #[test]
    fn blocks_private_and_loopback_ips() {
        use std::net::{Ipv4Addr, Ipv6Addr};
        assert!(!is_public_ip(IpAddr::V4(Ipv4Addr::LOCALHOST)));
        assert!(!is_public_ip(IpAddr::V4(Ipv4Addr::new(192, 168, 1, 1))));
        assert!(!is_public_ip(IpAddr::V4(Ipv4Addr::new(10, 0, 0, 1))));
        assert!(!is_public_ip(IpAddr::V6(Ipv6Addr::LOCALHOST)));
        assert!(is_public_ip(IpAddr::V4(Ipv4Addr::new(93, 184, 216, 34))));
    }
}
