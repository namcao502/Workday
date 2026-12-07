use url::Url;

// The window has no back button, so any web page outside the local server opens in the default browser.
pub fn is_external(url: &str, port: u16) -> bool {
    let Ok(parsed) = Url::parse(url) else {
        return false;
    };
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return false;
    }
    let is_app_host = matches!(parsed.host_str(), Some("localhost") | Some("127.0.0.1"));
    !is_app_host || parsed.port_or_known_default() != Some(port)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn is_external_true_for_web_pages_outside_the_app() {
        for url in [
            "https://jira.example.com/browse/AB-1",
            "http://localhost:5173/",
            "http://example.com:4870/",
        ] {
            assert!(is_external(url, 4870), "{url}");
        }
    }

    #[test]
    fn is_external_false_for_the_app_and_non_web_urls() {
        for url in [
            "http://localhost:4870/",
            "http://127.0.0.1:4870/api/health",
            "data:text/html,error",
            "about:blank",
            "not a url",
        ] {
            assert!(!is_external(url, 4870), "{url}");
        }
    }
}
