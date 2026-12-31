use serde_json::Value;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum WindowAction {
    Minimize,
    ToggleMaximize,
    Close,
    QueryState,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ShellCommand {
    Window(WindowAction),
    ServerRestart,
    ServerUpdate,
    EditorAllowForeground,
    ExplorerAllowForeground,
    ConfirmReady,
    ConfirmAnswer { id: String, answer: bool },
}

// Reads a message posted by the page; anything unknown or malformed is None.
pub fn parse_message(json: &str) -> Option<ShellCommand> {
    let root: Value = serde_json::from_str(json).ok()?;
    let message_type = root.get("type")?.as_str()?;
    let action = root.get("action")?.as_str()?;
    match (message_type, action) {
        ("window", "minimize") => Some(ShellCommand::Window(WindowAction::Minimize)),
        ("window", "toggleMaximize") => Some(ShellCommand::Window(WindowAction::ToggleMaximize)),
        ("window", "close") => Some(ShellCommand::Window(WindowAction::Close)),
        ("window", "queryState") => Some(ShellCommand::Window(WindowAction::QueryState)),
        ("server", "restart") => Some(ShellCommand::ServerRestart),
        ("server", "update") => Some(ShellCommand::ServerUpdate),
        ("editor", "allowForeground") => Some(ShellCommand::EditorAllowForeground),
        ("explorer", "allowForeground") => Some(ShellCommand::ExplorerAllowForeground),
        ("confirm", "ready") => Some(ShellCommand::ConfirmReady),
        ("confirm", "answer") => {
            let id = root.get("id")?.as_str()?.to_string();
            let answer = root.get("answer")?.as_bool()?;
            Some(ShellCommand::ConfirmAnswer { id, answer })
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_message_reads_every_known_command() {
        let cases = [
            (
                r#"{"type":"window","action":"minimize"}"#,
                ShellCommand::Window(WindowAction::Minimize),
            ),
            (
                r#"{"type":"window","action":"toggleMaximize"}"#,
                ShellCommand::Window(WindowAction::ToggleMaximize),
            ),
            (
                r#"{"type":"window","action":"close"}"#,
                ShellCommand::Window(WindowAction::Close),
            ),
            (
                r#"{"type":"window","action":"queryState"}"#,
                ShellCommand::Window(WindowAction::QueryState),
            ),
            (
                r#"{"type":"server","action":"restart"}"#,
                ShellCommand::ServerRestart,
            ),
            (
                r#"{"type":"server","action":"update"}"#,
                ShellCommand::ServerUpdate,
            ),
            (
                r#"{"type":"editor","action":"allowForeground"}"#,
                ShellCommand::EditorAllowForeground,
            ),
            (
                r#"{"type":"explorer","action":"allowForeground"}"#,
                ShellCommand::ExplorerAllowForeground,
            ),
            (
                r#"{"type":"confirm","action":"ready"}"#,
                ShellCommand::ConfirmReady,
            ),
            (
                r#"{"type":"confirm","action":"answer","id":"a1","answer":true}"#,
                ShellCommand::ConfirmAnswer {
                    id: "a1".to_string(),
                    answer: true,
                },
            ),
            (
                r#"{"type":"confirm","action":"answer","id":"a2","answer":false}"#,
                ShellCommand::ConfirmAnswer {
                    id: "a2".to_string(),
                    answer: false,
                },
            ),
        ];
        for (json, expected) in cases {
            assert_eq!(parse_message(json), Some(expected), "{json}");
        }
    }

    #[test]
    fn parse_message_ignores_unknown_or_malformed() {
        for json in [
            "{oops",
            "[1]",
            "\"window\"",
            "null",
            r#"{"action":"close"}"#,
            r#"{"type":"window"}"#,
            r#"{"type":"window","action":"explode"}"#,
            r#"{"type":"printer","action":"close"}"#,
            r#"{"type":"server","action":"stop"}"#,
            r#"{"type":"confirm","action":"answer","answer":true}"#,
            r#"{"type":"confirm","action":"answer","id":5,"answer":true}"#,
            r#"{"type":"confirm","action":"answer","id":"a1","answer":"yes"}"#,
            r#"{"type":"confirm","action":"answer","id":"a1"}"#,
        ] {
            assert_eq!(parse_message(json), None, "{json}");
        }
    }
}
