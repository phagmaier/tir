use super::{Git, git_dir, paths};
use crate::library::names;
use std::collections::{HashMap, HashSet};
use std::path::Path;

const DRAFT_PATHS: &str = ":(glob)*/drafts/*.tir";

#[derive(Default)]
pub(crate) struct DraftDates {
    head: String,
    commits: HashMap<String, Option<f64>>,
    whole_history: bool,
}

pub(crate) struct DatedDraft<'a> {
    pub(crate) folder: &'a str,
    pub(crate) file: &'a str,
    pub(crate) edited: &'a mut f64,
}

impl DraftDates {
    pub(crate) fn prefer_committed<'a>(
        &mut self,
        git: &Git,
        root: &Path,
        drafts: impl Iterator<Item = DatedDraft<'a>>,
    ) {
        let mut drafts = drafts.peekable();
        if drafts.peek().is_none() || !matches!(git_dir(root), Ok(true)) {
            return;
        }
        let Some(head) = git.date_query(root, &["rev-parse", "--verify", "HEAD"]) else {
            return;
        };
        let Ok(head) = std::str::from_utf8(head.trim_ascii_end()) else {
            return;
        };
        if self.head != head {
            self.walk(git, root, head);
        }
        if self.commits.is_empty() {
            return;
        }
        let Some(changed) = git.date_query(
            root,
            &[
                "diff-index",
                "--name-only",
                "--no-renames",
                "--no-ext-diff",
                "--no-textconv",
                "--ignore-submodules=all",
                "-z",
                head,
                "--",
                DRAFT_PATHS,
            ],
        ) else {
            return;
        };
        let changed: HashSet<_> = paths(&changed).collect();
        for DatedDraft {
            folder,
            file,
            edited,
        } in drafts
        {
            let path = names::draft_path(folder, file);
            if let Some(Some(time)) = self.commits.get(&path)
                && !changed.contains(path.as_bytes())
            {
                *edited = edited.min(*time);
            }
        }
    }

    fn walk(&mut self, git: &Git, root: &Path, head: &str) {
        let since = format!("{}..{head}", self.head);
        let grows = self.whole_history
            && git
                .date_query(root, &["merge-base", "--is-ancestor", &self.head, head])
                .is_some();
        let walked = git
            .date_query(
                root,
                &[
                    "log",
                    "--root",
                    "--no-renames",
                    "--no-ext-diff",
                    "--no-textconv",
                    "--no-notes",
                    "--no-show-signature",
                    "--no-color",
                    "--format=tformat:%x00%at",
                    "--name-status",
                    "-z",
                    if grows { &since } else { head },
                    "--",
                    DRAFT_PATHS,
                ],
            )
            .as_deref()
            .and_then(draft_commit_dates);
        self.whole_history = match walked {
            Some(walked) if grows => {
                self.commits.extend(walked);
                true
            }
            Some(walked) => {
                self.commits = walked;
                true
            }
            None => {
                self.commits.clear();
                false
            }
        };
        self.head = head.to_owned();
    }
}

fn draft_commit_dates(log: &[u8]) -> Option<HashMap<String, Option<f64>>> {
    let mut fields = log.split(|&byte| byte == 0).peekable();
    let mut commits = HashMap::new();
    let mut time = None;
    while let Some(field) = fields.next() {
        if field.is_empty() {
            if fields.peek().is_none() {
                break;
            }
            let seconds: u64 = std::str::from_utf8(fields.next()?).ok()?.parse().ok()?;
            time = Some(seconds as f64 * 1_000.0);
        } else {
            let status = field.strip_prefix(b"\n").unwrap_or(field);
            let path = fields.next()?;
            if let Ok(path) = std::str::from_utf8(path)
                && !commits.contains_key(path)
            {
                commits.insert(path.to_owned(), if status == b"D" { None } else { time });
            }
        }
    }
    Some(commits)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::BRANCH;
    use crate::git::fixtures::{JANUARY, JANUARY_DATE};
    use crate::test_support::{TempDir, edit, elsewhere, library_in, sandboxed, wrapped};
    use std::fs;
    use std::path::PathBuf;

    const LATER_THAN_ANY_COMMIT: f64 = 2e12;

    const FEBRUARY: f64 = 1_580_515_200_000.0;

    const FEBRUARY_DATE: &str = "2020-02-01T00:00:00Z";

    fn commit_dated(dir: &TempDir, root: &Path, date: &str) {
        elsewhere(dir, root, &["add", "--all"]);
        elsewhere(dir, root, &["commit", "-qm", "Drafts", "--date", date]);
    }

    fn dated_library(dir: &TempDir, date: &str) -> (Git, PathBuf) {
        let git = sandboxed(dir);
        let root = library_in(&dir.0);
        git.init(&root).unwrap();
        commit_dated(dir, &root, date);
        (git, root)
    }

    fn failing_log(dir: &TempDir, failing: &Path) -> Git {
        wrapped(
            dir,
            &format!(
                "if [ -e '{}' ]; then case \" $* \" in *' log '*) exit 1;; esac; fi",
                failing.display()
            ),
        )
    }

    fn listed(git: &Git, root: &Path, dates: &mut DraftDates, files: &[&str]) -> Vec<f64> {
        let mut edited = vec![LATER_THAN_ANY_COMMIT; files.len()];
        dates.prefer_committed(
            git,
            root,
            files
                .iter()
                .zip(edited.iter_mut())
                .map(|(file, edited)| DatedDraft {
                    folder: "Salt Line",
                    file,
                    edited,
                }),
        );
        edited
    }

    #[test]
    fn walks_only_the_commits_a_descendant_head_adds() {
        let dir = TempDir::new();
        let (git, root) = dated_library(&dir, JANUARY_DATE);
        let mut dates = DraftDates::default();
        assert_eq!(
            listed(&git, &root, &mut dates, &["First Draft.tir"]),
            [JANUARY]
        );
        dates
            .commits
            .insert("Salt Line/drafts/Kept.tir".into(), Some(42.0));
        edit(&root, "{\"two\":2}\n");
        fs::write(root.join("Salt Line/drafts/Second.tir"), "{}\n").unwrap();
        commit_dated(&dir, &root, FEBRUARY_DATE);
        assert_eq!(
            listed(
                &git,
                &root,
                &mut dates,
                &["First Draft.tir", "Second.tir", "Kept.tir"]
            ),
            [FEBRUARY, FEBRUARY, 42.0]
        );
    }

    #[test]
    fn walks_the_whole_history_again_when_head_moves_to_no_descendant() {
        let dir = TempDir::new();
        let (git, root) = dated_library(&dir, JANUARY_DATE);
        let mut dates = DraftDates::default();
        listed(&git, &root, &mut dates, &["First Draft.tir"]);
        dates
            .commits
            .insert("Salt Line/drafts/Kept.tir".into(), Some(42.0));
        edit(&root, "{\"two\":2}\n");
        commit_dated(&dir, &root, FEBRUARY_DATE);
        assert_eq!(
            listed(&git, &root, &mut dates, &["First Draft.tir", "Kept.tir"]),
            [FEBRUARY, 42.0]
        );
        elsewhere(&dir, &root, &["reset", "-q", "--hard", "HEAD~1"]);
        assert_eq!(
            listed(&git, &root, &mut dates, &["First Draft.tir", "Kept.tir"]),
            [JANUARY, LATER_THAN_ANY_COMMIT]
        );
    }

    #[test]
    fn a_draft_deleted_and_made_again_keeps_its_own_date() {
        let dir = TempDir::new();
        let (git, root) = dated_library(&dir, JANUARY_DATE);
        let mut dates = DraftDates::default();
        assert_eq!(
            listed(&git, &root, &mut dates, &["First Draft.tir"]),
            [JANUARY]
        );
        let draft = root.join("Salt Line/drafts/First Draft.tir");
        fs::remove_file(&draft).unwrap();
        commit_dated(&dir, &root, FEBRUARY_DATE);
        fs::write(&draft, "{}\n").unwrap();
        assert_eq!(
            listed(&git, &root, &mut dates, &["First Draft.tir"]),
            [LATER_THAN_ANY_COMMIT]
        );
        assert_eq!(
            listed(
                &git,
                &root,
                &mut DraftDates::default(),
                &["First Draft.tir"]
            ),
            [LATER_THAN_ANY_COMMIT]
        );
    }

    #[test]
    fn keeps_a_modification_time_earlier_than_the_drafts_commit() {
        let dir = TempDir::new();
        let (git, root) = dated_library(&dir, FEBRUARY_DATE);
        let mut edited = JANUARY;
        DraftDates::default().prefer_committed(
            &git,
            &root,
            std::iter::once(DatedDraft {
                folder: "Salt Line",
                file: "First Draft.tir",
                edited: &mut edited,
            }),
        );
        assert_eq!(edited, JANUARY);
    }

    #[test]
    fn a_draft_a_merge_brought_in_keeps_the_date_of_the_commit_that_changed_it() {
        let dir = TempDir::new();
        let (git, root) = dated_library(&dir, JANUARY_DATE);
        elsewhere(&dir, &root, &["checkout", "-q", "-b", "side"]);
        edit(&root, "{\"side\":1}\n");
        commit_dated(&dir, &root, FEBRUARY_DATE);
        elsewhere(&dir, &root, &["checkout", "-q", BRANCH]);
        elsewhere(
            &dir,
            &root,
            &["merge", "-q", "--no-ff", "-m", "Merge", "side"],
        );
        assert_eq!(
            listed(
                &git,
                &root,
                &mut DraftDates::default(),
                &["First Draft.tir"]
            ),
            [FEBRUARY]
        );
    }

    #[test]
    fn walks_the_whole_history_after_a_walk_that_failed() {
        let dir = TempDir::new();
        let (_, root) = dated_library(&dir, JANUARY_DATE);
        let failing = dir.0.join("failing");
        let git = failing_log(&dir, &failing);
        fs::write(&failing, "").unwrap();
        let mut dates = DraftDates::default();
        assert_eq!(
            listed(&git, &root, &mut dates, &["First Draft.tir"]),
            [LATER_THAN_ANY_COMMIT]
        );
        fs::remove_file(&failing).unwrap();
        fs::write(root.join("dictionary.txt"), "Harbour\n").unwrap();
        commit_dated(&dir, &root, FEBRUARY_DATE);
        assert_eq!(
            listed(&git, &root, &mut dates, &["First Draft.tir"]),
            [JANUARY]
        );
    }

    #[test]
    fn a_failed_walk_drops_every_cached_date_until_head_moves() {
        let dir = TempDir::new();
        let (_, root) = dated_library(&dir, JANUARY_DATE);
        let failing = dir.0.join("failing");
        let git = failing_log(&dir, &failing);
        let mut dates = DraftDates::default();
        assert_eq!(
            listed(&git, &root, &mut dates, &["First Draft.tir"]),
            [JANUARY]
        );
        edit(&root, "{\"two\":2}\n");
        commit_dated(&dir, &root, FEBRUARY_DATE);
        fs::write(&failing, "").unwrap();
        assert_eq!(
            listed(&git, &root, &mut dates, &["First Draft.tir"]),
            [LATER_THAN_ANY_COMMIT]
        );
        fs::remove_file(&failing).unwrap();
        assert_eq!(
            listed(&git, &root, &mut dates, &["First Draft.tir"]),
            [LATER_THAN_ANY_COMMIT]
        );
    }
}
