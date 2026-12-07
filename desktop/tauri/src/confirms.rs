use std::collections::HashMap;

use serde_json::json;
use tokio::sync::oneshot;
use uuid::Uuid;

// The shell's questions asked in the page (the app's own dialog) instead of a Windows message box.
#[derive(Default)]
pub struct Confirms {
    is_page_ready: bool,
    pending: HashMap<String, oneshot::Sender<bool>>,
}

impl Confirms {
    // Set once the loaded page said it shows questions; a page that did not gets a message box.
    pub fn page_ready(&mut self) {
        self.is_page_ready = true;
    }

    // The page is going away, so nothing it showed can be answered any more.
    pub fn page_left(&mut self) {
        self.is_page_ready = false;
        for (_, sender) in self.pending.drain() {
            let _ = sender.send(false);
        }
    }

    pub fn is_page_ready(&self) -> bool {
        self.is_page_ready
    }

    pub fn ask(&mut self) -> (String, oneshot::Receiver<bool>) {
        let id = Uuid::new_v4().simple().to_string();
        let (sender, receiver) = oneshot::channel();
        self.pending.insert(id.clone(), sender);
        (id, receiver)
    }

    pub fn answer(&mut self, id: &str, answer: bool) {
        if let Some(sender) = self.pending.remove(id) {
            let _ = sender.send(answer);
        }
    }
}

pub fn confirm_message(
    id: &str,
    title: &str,
    message: &str,
    confirm_label: &str,
    cancel_label: Option<&str>,
) -> String {
    json!({
        "type": "confirm",
        "id": id,
        "title": title,
        "message": message,
        "confirmLabel": confirm_label,
        "cancelLabel": cancel_label,
    })
    .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn confirm_ask_resolves_with_the_answer_for_its_id() {
        let mut confirms = Confirms::default();
        let (id, mut receiver) = confirms.ask();
        assert_eq!(id.len(), 32);
        assert!(id.chars().all(|character| character.is_ascii_hexdigit()));

        confirms.answer("other", false);
        assert!(receiver.try_recv().is_err());

        confirms.answer(&id, true);
        assert_eq!(receiver.try_recv(), Ok(true));
    }

    #[test]
    fn confirm_page_left_answers_no_and_is_no_longer_ready() {
        let mut confirms = Confirms::default();
        confirms.page_ready();
        assert!(confirms.is_page_ready());
        let (_, mut receiver) = confirms.ask();

        confirms.page_left();

        assert_eq!(receiver.try_recv(), Ok(false));
        assert!(!confirms.is_page_ready());
    }

    #[test]
    fn confirm_message_carries_the_question_and_a_null_cancel_for_a_notice() {
        let message = confirm_message("a1", "Title", "Sure?", "OK", None);
        let value: serde_json::Value = serde_json::from_str(&message).unwrap();
        assert_eq!(value["type"], "confirm");
        assert_eq!(value["id"], "a1");
        assert_eq!(value["title"], "Title");
        assert_eq!(value["message"], "Sure?");
        assert_eq!(value["confirmLabel"], "OK");
        assert!(value["cancelLabel"].is_null());

        let question = confirm_message("a2", "T", "M", "Yes", Some("No"));
        let value: serde_json::Value = serde_json::from_str(&question).unwrap();
        assert_eq!(value["cancelLabel"], "No");
    }
}
