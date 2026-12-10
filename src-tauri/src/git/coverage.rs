use super::runner::{QUICK, none_on_exit_one, output};
use super::tree::{RawChange, is_file_mode, literal_folder};
use super::{Error, Git, io_failure, not_a_library_file, paths};
use crate::library::names;
use std::fs;
use std::path::Path;

#[derive(serde::Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Coverage {
    None,
    All,
    Older,
    Unknown,
}

impl Git {
    pub(crate) fn project_coverage(
        &self,
        root: &Path,
        branch: &str,
        folder: &str,
    ) -> Result<Coverage, Error> {
        let Some(tip) = self.heard(root, branch)? else {
            return Ok(Coverage::None);
        };
        let folder = literal_folder(folder);
        let held = self.text(root, &["ls-tree", "--name-only", &tip, "--", &folder])?;
        if held.is_empty() {
            return Ok(Coverage::None);
        }
        let same =
            none_on_exit_one(self.run(root, &["diff", "--quiet", &tip, "--", &folder]))?.is_some();
        let new = self.text(
            root,
            &["ls-files", "--others", "--exclude-standard", "--", &folder],
        )?;
        let ignored = self.run(
            root,
            &[
                "ls-files",
                "--others",
                "--ignored",
                "--exclude-standard",
                "-z",
                "--",
                &folder,
            ],
        )?;
        let stray = paths(&ignored).any(|file| !is_write_leftover(file));
        Ok(if same && new.is_empty() && !stray {
            Coverage::All
        } else {
            Coverage::Older
        })
    }

    pub(crate) fn draft_coverage(
        &self,
        root: &Path,
        branch: &str,
        path: &str,
    ) -> Result<Coverage, Error> {
        let Some(tip) = self.heard(root, branch)? else {
            return Ok(Coverage::None);
        };
        refuse_unless_stored_draft(root, path)?;
        let id = self.text(root, &["hash-object", "--no-filters", "--", path])?;
        let history = self.draft_folder_history(root, &tip, path)?;
        let mut records = paths(&history);
        let mut coverage = Coverage::None;
        while let Some(header) = records.next() {
            let name = records.next().ok_or_else(incomplete_draft_history)?;
            let Ok(name) = std::str::from_utf8(name) else {
                continue;
            };
            if !names::is_draft_path(name) {
                continue;
            }
            let change = RawChange::parse(header).ok_or_else(incomplete_draft_history)?;
            for (mode, object) in [
                (change.old_mode, change.old_id),
                (change.new_mode, change.new_id),
            ] {
                if !is_file_mode(mode) {
                    continue;
                }
                if object == id.as_bytes() {
                    self.run(root, &["cat-file", "-e", &format!("{id}^{{blob}}")])?;
                    return Ok(Coverage::All);
                }
                if name == path {
                    coverage = Coverage::Older;
                }
            }
        }
        Ok(coverage)
    }

    fn draft_folder_history(&self, root: &Path, tip: &str, path: &str) -> Result<Vec<u8>, Error> {
        let (folder, _) = path
            .rsplit_once('/')
            .expect("a library draft has a directory");
        let folder = literal_folder(folder);
        let mut command = self.command_in(root)?;
        command.args([
            "log",
            "--format=",
            "--raw",
            "--full-history",
            "--diff-merges=separate",
            "--root",
            "--no-renames",
            "--no-abbrev",
            "-z",
            tip,
            "--",
            &folder,
        ]);
        output(command, QUICK)
    }
}

fn is_write_leftover(path: &[u8]) -> bool {
    path.split(|&byte| byte == b'/')
        .any(|part| part.ends_with(b".tmp"))
}

fn refuse_unless_stored_draft(root: &Path, path: &str) -> Result<(), Error> {
    if !names::is_draft_path(path) {
        return Err(not_a_library_file(path));
    }
    let file = Path::new(path);
    for folder in file.ancestors().skip(1).take(2) {
        if !fs::symlink_metadata(root.join(folder))
            .map_err(io_failure)?
            .is_dir()
        {
            return Err(not_a_library_file(path));
        }
    }
    if !fs::symlink_metadata(root.join(file))
        .map_err(io_failure)?
        .is_file()
    {
        return Err(not_a_library_file(path));
    }
    Ok(())
}

fn incomplete_draft_history() -> Error {
    Error::Io("Git returned incomplete draft history.".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::BRANCH;
    use crate::git::fixtures::connected_to_bare;
    use crate::git::transfer::{NETWORK, Pushed};
    use crate::test_support::{TempDir, draft_fixture, edit, elsewhere, laptop};
    use std::path::PathBuf;

    #[test]
    fn tells_how_much_of_a_project_or_draft_github_holds() {
        let dir = TempDir::new();
        let (git, root, _) = connected_to_bare(&dir);
        let draft = "Salt Line/drafts/First Draft.tir";
        assert_eq!(
            git.project_coverage(&root, BRANCH, "Salt Line").unwrap(),
            Coverage::None
        );
        git.push(&root, BRANCH, NETWORK).unwrap();
        assert_eq!(
            git.project_coverage(&root, BRANCH, "Salt Line").unwrap(),
            Coverage::All
        );
        assert_eq!(
            git.draft_coverage(&root, BRANCH, draft).unwrap(),
            Coverage::All
        );
        edit(&root, "{\"later\":1}\n");
        assert_eq!(
            git.draft_coverage(&root, BRANCH, draft).unwrap(),
            Coverage::Older
        );
        git.commit(&root).unwrap();
        assert_eq!(
            git.project_coverage(&root, BRANCH, "Salt Line").unwrap(),
            Coverage::Older
        );
        git.push(&root, BRANCH, NETWORK).unwrap();
        assert_eq!(
            git.project_coverage(&root, BRANCH, "Salt Line").unwrap(),
            Coverage::All
        );
        fs::write(root.join("Salt Line/drafts/Rewrite.tir"), "{\"new\":1}\n").unwrap();
        assert_eq!(
            git.project_coverage(&root, BRANCH, "Salt Line").unwrap(),
            Coverage::Older
        );
        assert_eq!(
            git.draft_coverage(&root, BRANCH, "Salt Line/drafts/Rewrite.tir")
                .unwrap(),
            Coverage::None
        );
    }

    #[test]
    fn counts_a_projects_unrecorded_files_but_not_a_writes_leftovers() {
        let dir = TempDir::new();
        let (git, root, _) = connected_to_bare(&dir);
        git.push(&root, BRANCH, NETWORK).unwrap();
        fs::write(root.join("Salt Line/research.pdf"), "%PDF").unwrap();
        assert_eq!(
            git.project_coverage(&root, BRANCH, "Salt Line").unwrap(),
            Coverage::Older
        );
        fs::remove_file(root.join("Salt Line/research.pdf")).unwrap();
        fs::write(root.join("Salt Line/drafts/First Draft.123-1.tmp"), "{").unwrap();
        assert_eq!(
            git.project_coverage(&root, BRANCH, "Salt Line").unwrap(),
            Coverage::All
        );
    }

    #[test]
    fn matches_a_project_name_with_pattern_characters_only_as_itself() {
        let dir = TempDir::new();
        let (git, root, _) = connected_to_bare(&dir);
        git.push(&root, BRANCH, NETWORK).unwrap();
        fs::create_dir_all(root.join("[Salt] Line/drafts")).unwrap();
        fs::write(root.join("[Salt] Line/project.json"), "{}\n").unwrap();
        assert_eq!(
            git.project_coverage(&root, BRANCH, "[Salt] Line").unwrap(),
            Coverage::None
        );
        assert_eq!(
            git.project_coverage(&root, BRANCH, "S*").unwrap(),
            Coverage::None
        );
    }

    #[test]
    fn finds_renamed_draft_bytes_only_in_known_remote_history() {
        let dir = TempDir::new();
        let (git, root, _) = connected_to_bare(&dir);
        let original = "Salt Line/drafts/First Draft.tir";
        let renamed = "Salt Line/drafts/[Final] Rêwrite.tir";
        assert_eq!(git.push(&root, BRANCH, NETWORK), Ok(Pushed::Done));

        fs::rename(root.join(original), root.join(renamed)).unwrap();
        assert_eq!(
            git.draft_coverage(&root, BRANCH, renamed),
            Ok(Coverage::All)
        );

        fs::write(root.join(renamed), "{\"local\":1}\n").unwrap();
        git.commit(&root).unwrap();
        assert_eq!(
            git.draft_coverage(&root, BRANCH, renamed),
            Ok(Coverage::None)
        );
        assert_eq!(git.push(&root, BRANCH, NETWORK), Ok(Pushed::Done));

        fs::write(root.join(renamed), draft_fixture("INT.", 1)).unwrap();
        assert_eq!(
            git.draft_coverage(&root, BRANCH, renamed),
            Ok(Coverage::All)
        );
        fs::write(root.join(renamed), "{\"new\":1}\n").unwrap();
        assert_eq!(
            git.draft_coverage(&root, BRANCH, renamed),
            Ok(Coverage::Older)
        );
    }

    #[test]
    fn identical_bytes_in_another_project_are_no_backup_of_a_draft() {
        let dir = TempDir::new();
        let (git, root, _) = connected_to_bare(&dir);
        assert_eq!(git.push(&root, BRANCH, NETWORK), Ok(Pushed::Done));
        let other = "Tide Line/drafts/First Draft.tir";
        fs::create_dir_all(root.join("Tide Line/drafts")).unwrap();
        fs::write(root.join(other), draft_fixture("INT.", 1)).unwrap();
        assert_eq!(git.draft_coverage(&root, BRANCH, other), Ok(Coverage::None));
    }

    fn merged_on_the_laptop(dir: &TempDir, bare: &Path) -> PathBuf {
        let laptop = laptop(dir, bare);
        elsewhere(dir, &laptop, &["checkout", "-q", "-b", "side"]);
        edit(&laptop, "{\"side\":1}\n");
        elsewhere(dir, &laptop, &["commit", "-q", "-am", "Side"]);
        elsewhere(dir, &laptop, &["checkout", "-q", BRANCH]);
        edit(&laptop, "{\"main\":1}\n");
        elsewhere(dir, &laptop, &["commit", "-q", "-am", "Main"]);
        elsewhere(
            dir,
            &laptop,
            &["merge", "-q", "-s", "ours", "-m", "Merge", "side"],
        );
        laptop
    }

    #[test]
    fn finds_draft_bytes_from_the_side_a_merge_left_out() {
        let dir = TempDir::new();
        let (git, root, bare) = connected_to_bare(&dir);
        assert_eq!(git.push(&root, BRANCH, NETWORK), Ok(Pushed::Done));
        let laptop = merged_on_the_laptop(&dir, &bare);
        elsewhere(&dir, &laptop, &["push", "-q", "origin", BRANCH]);
        git.fetch(&root, BRANCH, NETWORK).unwrap();
        edit(&root, "{\"side\":1}\n");
        assert_eq!(
            git.draft_coverage(&root, BRANCH, "Salt Line/drafts/First Draft.tir"),
            Ok(Coverage::All)
        );
    }

    #[test]
    fn finds_draft_bytes_a_merge_made_itself() {
        let dir = TempDir::new();
        let (git, root, bare) = connected_to_bare(&dir);
        assert_eq!(git.push(&root, BRANCH, NETWORK), Ok(Pushed::Done));
        let laptop = merged_on_the_laptop(&dir, &bare);
        edit(&laptop, "{\"merged\":1}\n");
        elsewhere(&dir, &laptop, &["commit", "-q", "--amend", "-am", "Merge"]);
        elsewhere(&dir, &laptop, &["push", "-q", "origin", BRANCH]);
        git.fetch(&root, BRANCH, NETWORK).unwrap();
        edit(&root, "{\"merged\":1}\n");
        assert_eq!(
            git.draft_coverage(&root, BRANCH, "Salt Line/drafts/First Draft.tir"),
            Ok(Coverage::All)
        );
    }
}
