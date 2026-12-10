use crate::git::{Error, Git};
use soup::gio::Cancellable;
use soup::prelude::*;
use std::path::Path;
use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::thread;
use std::time::Duration;

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Transport {
    Ssh,
    Https,
}

#[derive(Debug, PartialEq)]
pub(crate) struct Address {
    pub(crate) owner: String,
    pub(crate) name: String,
    pub(crate) transport: Transport,
}

impl Address {
    pub(crate) fn https(&self) -> String {
        format!("https://github.com/{}/{}.git", self.owner, self.name)
    }

    pub(crate) fn url(&self) -> String {
        match self.transport {
            Transport::Ssh => format!("git@github.com:{}/{}.git", self.owner, self.name),
            Transport::Https => self.https(),
        }
    }
}

const LONGEST_OWNER: usize = 39;
const LONGEST_NAME: usize = 100;

pub(crate) fn parse(address: &str) -> Option<Address> {
    let address = address.trim();
    let (path, transport) = if let Some(path) = address.strip_prefix("git@github.com:") {
        (path, Transport::Ssh)
    } else if let Some(path) = address.strip_prefix("ssh://git@github.com/") {
        (path, Transport::Ssh)
    } else {
        (
            address.strip_prefix("https://github.com/")?,
            Transport::Https,
        )
    };
    let path = path.strip_suffix('/').unwrap_or(path);
    let path = path.strip_suffix(".git").unwrap_or(path);
    let (owner, name) = path.split_once('/')?;
    (github_owner(owner) && github_repository(name)).then(|| Address {
        owner: owner.to_owned(),
        name: name.to_owned(),
        transport,
    })
}

fn github_owner(owner: &str) -> bool {
    !owner.is_empty()
        && owner.len() <= LONGEST_OWNER
        && owner.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

fn github_repository(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= LONGEST_NAME
        && name != "."
        && name != ".."
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
}

#[derive(Debug, PartialEq)]
pub(crate) enum Seen {
    Public,
    Nothing,
    Unknown(String),
}

pub(crate) enum Anonymous {
    Api,
    Sandboxed(Git),
}

const LONGEST_API_STEP_SECONDS: u32 = 20;

impl Anonymous {
    pub(crate) fn sees(&self, root: &Path, address: &Address, limit: Duration) -> Seen {
        if limit.is_zero() {
            return Seen::Unknown(TOO_LONG.into());
        }
        match self {
            Anonymous::Api => {
                let url = format!(
                    "https://api.github.com/repos/{}/{}",
                    address.owner, address.name
                );
                match get(&url, limit) {
                    Ok((status, body)) => answer(status, &body),
                    Err(error) => Seen::Unknown(error),
                }
            }
            Anonymous::Sandboxed(git) => match git.branch_tips(root, &address.https(), limit) {
                Ok(_) => Seen::Public,
                Err(Error::Failed { .. }) => Seen::Nothing,
                Err(error) => Seen::Unknown(error.to_string()),
            },
        }
    }
}

const TOO_LONG: &str = "GitHub took too long to answer";

fn answer(status: u32, body: &[u8]) -> Seen {
    match status {
        200 => {
            let private = serde_json::from_slice::<serde_json::Value>(body)
                .ok()
                .and_then(|repository| repository.get("private")?.as_bool());
            match private {
                Some(false) => Seen::Public,
                Some(true) => Seen::Nothing,
                None => Seen::Unknown("GitHub's answer did not say".into()),
            }
        }
        404 => Seen::Nothing,
        403 | 429 => Seen::Unknown("GitHub asked Tir to wait before asking again".into()),
        _ => Seen::Unknown(format!("GitHub answered {status}")),
    }
}

fn get(url: &str, limit: Duration) -> Result<(u32, Vec<u8>), String> {
    let session = soup::Session::new();
    let seconds = limit
        .as_secs_f64()
        .ceil()
        .clamp(1.0, f64::from(LONGEST_API_STEP_SECONDS));
    session.set_timeout(seconds as u32);
    session.set_user_agent("Tir");
    let message = soup::Message::new("GET", url).map_err(|error| error.to_string())?;
    if let Some(headers) = message.request_headers() {
        headers.append("Accept", "application/vnd.github+json");
    }
    let cancellable = Cancellable::new();
    let running = cancel_after(limit, &cancellable);
    let sent = session.send_and_read(&message, Some(&cancellable));
    drop(running);
    let body = sent.map_err(|error| {
        if error.matches(soup::gio::IOErrorEnum::Cancelled) {
            TOO_LONG.into()
        } else {
            error.to_string()
        }
    })?;
    Ok((message.status_code(), body.to_vec()))
}

fn cancel_after(limit: Duration, cancellable: &Cancellable) -> Sender<()> {
    let (running, finished) = mpsc::channel::<()>();
    let timer = cancellable.clone();
    thread::spawn(move || {
        if finished.recv_timeout(limit) == Err(RecvTimeoutError::Timeout) {
            timer.cancel();
        }
    });
    running
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::{TempDir, anonymous};

    fn named(pasted: &str) -> Option<(String, String, Transport)> {
        parse(pasted).map(|address| (address.owner, address.name, address.transport))
    }

    #[test]
    fn reads_the_addresses_github_gives() {
        let ssh = Some((
            "mara".to_string(),
            "screenplays".to_string(),
            Transport::Ssh,
        ));
        let https = Some((
            "mara".to_string(),
            "screenplays".to_string(),
            Transport::Https,
        ));
        for (pasted, expected) in [
            ("git@github.com:mara/screenplays.git", &ssh),
            ("git@github.com:mara/screenplays", &ssh),
            ("ssh://git@github.com/mara/screenplays.git", &ssh),
            ("https://github.com/mara/screenplays.git", &https),
            ("https://github.com/mara/screenplays", &https),
            ("  https://github.com/mara/screenplays/\n", &https),
        ] {
            assert_eq!(&named(pasted), expected, "{pasted}");
        }
        assert_eq!(
            named("git@github.com:Mara-E/salt_line.v2.git"),
            Some(("Mara-E".into(), "salt_line.v2".into(), Transport::Ssh))
        );
        let ssh = parse("ssh://git@github.com/mara/screenplays").unwrap();
        assert_eq!(ssh.url(), "git@github.com:mara/screenplays.git");
        assert_eq!(ssh.https(), "https://github.com/mara/screenplays.git");
        let https = parse("https://github.com/mara/screenplays").unwrap();
        assert_eq!(https.url(), "https://github.com/mara/screenplays.git");
    }

    #[test]
    fn refuses_what_is_no_github_repository() {
        for pasted in [
            "",
            "screenplays",
            "github.com/mara/screenplays",
            "git@gitlab.com:mara/screenplays.git",
            "https://github.com/mara",
            "https://github.com/mara/screenplays/tree/main",
            "https://github.com/../screenplays",
            "git@github.com:mara/..",
            "git@github.com:mara/screen plays.git",
            "https://github.com/mara/screenplays.git?x=1",
            "https://github.com.evil.example/mara/screenplays.git",
            "file:///home/mara/screenplays.git",
            "/home/mara/screenplays.git",
            "ext::sh -c touch% /tmp/x",
        ] {
            assert_eq!(named(pasted), None, "{pasted}");
        }
    }

    #[test]
    fn takes_owner_and_repository_names_only_as_long_as_github_allows() {
        let owner = "o".repeat(39);
        let name = "n".repeat(100);
        assert!(parse(&format!("git@github.com:{owner}/{name}.git")).is_some());
        assert!(parse(&format!("git@github.com:{owner}o/{name}.git")).is_none());
        assert!(parse(&format!("git@github.com:{owner}/{name}n.git")).is_none());
    }

    #[test]
    fn reads_what_githubs_api_says_with_no_login() {
        let public = br#"{"id":1,"name":"screenplays","private":false,"visibility":"public"}"#;
        assert_eq!(answer(200, public), Seen::Public);
        let missing = br#"{"message":"Not Found","documentation_url":"https://docs.github.com/rest/repos/repos#get-a-repository","status":"404"}"#;
        assert_eq!(answer(404, missing), Seen::Nothing);
        assert_eq!(answer(200, br#"{"private":true}"#), Seen::Nothing);
        assert!(matches!(answer(200, b"<html>"), Seen::Unknown(_)));
        assert!(matches!(answer(403, b"{}"), Seen::Unknown(_)));
        assert!(matches!(answer(429, b"{}"), Seen::Unknown(_)));
        assert!(matches!(answer(500, b""), Seen::Unknown(_)));
    }

    #[test]
    fn asks_nothing_with_no_time_left() {
        let dir = TempDir::new();
        let address = parse("git@github.com:mara/screenplays.git").unwrap();
        let trial = anonymous(&dir);
        for anonymous in [Anonymous::Api, trial] {
            assert_eq!(
                anonymous.sees(&dir.0, &address, Duration::ZERO),
                Seen::Unknown("GitHub took too long to answer".into())
            );
        }
    }

    #[test]
    fn stops_a_request_that_outlasts_its_time() {
        let silent_server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!(
            "http://{}/repos/mara/screenplays",
            silent_server.local_addr().unwrap()
        );
        let started = std::time::Instant::now();
        assert_eq!(
            get(&url, Duration::from_millis(300)),
            Err(TOO_LONG.to_string())
        );
        let shortest_soup_timeout = Duration::from_secs(1);
        assert!(
            started.elapsed() < shortest_soup_timeout - Duration::from_millis(100),
            "{:?}",
            started.elapsed()
        );
    }
}
