use super::ignore::EXCLUDE_HIDDEN;
use super::runner::{LOCAL, output};
use super::tree::Change;
use super::{Error, Git, library_path, not_a_library_file, paths};
use std::collections::{HashMap, HashSet};
use std::os::unix::fs::MetadataExt;
use std::path::Path;
use std::{fs, io};

impl Git {
    pub fn changed(&self, root: &Path) -> Result<bool, Error> {
        let mut args = vec!["status", "--porcelain", "-z", "--"];
        args.extend(EXCLUDE_HIDDEN);
        self.run(root, &args).map(|status| !status.is_empty())
    }

    fn stage(&self, root: &Path) -> Result<(), Error> {
        const EXACT_CASE: &str = "core.ignorecase=false";
        const STALE_ENTRIES_PER_COMMAND: usize = 128;
        let mut args = vec![
            "-c",
            EXACT_CASE,
            "ls-files",
            "-t",
            "-z",
            "--cached",
            "--others",
            "--exclude-standard",
            "--",
        ];
        args.extend(EXCLUDE_HIDDEN);
        let candidates = self.run(root, &args)?;
        let mut added = HashSet::new();
        for path in paths(&candidates).filter_map(|record| record.strip_prefix(b"? ")) {
            if let Some(identity) = library_file_identity(root, library_path(path)?)? {
                added.insert(identity);
            }
        }
        let mut stale = Vec::new();
        let mut spellings = HashMap::new();
        for record in paths(&candidates).filter(|record| !record.starts_with(b"? ")) {
            let Some(path) = record.get(2..) else {
                return Err(Error::Io("Git did not return a tagged file name.".into()));
            };
            let path = library_path(path)?;
            if let Some(identity) = library_file_identity(root, path)?
                && added.contains(&identity)
                && !has_stored_spelling(root, path, &mut spellings)
                    .map_err(|error| Error::Io(error.to_string()))?
            {
                stale.push(path);
            }
        }
        for chunk in stale.chunks(STALE_ENTRIES_PER_COMMAND) {
            let mut args = vec!["-c", EXACT_CASE, "update-index", "--force-remove", "--"];
            args.extend_from_slice(chunk);
            self.run(root, &args)?;
        }
        let mut args = vec!["-c", EXACT_CASE, "add", "--all", "--"];
        args.extend(EXCLUDE_HIDDEN);
        self.run(root, &args)?;
        Ok(())
    }

    pub fn commit(&self, root: &Path) -> Result<Option<String>, Error> {
        self.stage(root)?;
        let staged = self.run(
            root,
            &["diff", "--cached", "--name-only", "--no-renames", "-z"],
        )?;
        let paths = paths(&staged)
            .map(library_path)
            .collect::<Result<Vec<_>, _>>()?;
        if paths.is_empty() {
            return Ok(None);
        }
        let message = commit_message(paths.into_iter());
        let mut command = self.command_in(root)?;
        self.apply_settings(
            self.command(root),
            &mut command,
            &[("user.name", "Tir"), ("user.email", "tir@localhost")],
            |scope, key| {
                matches!(scope, b"system" | b"global" | b"local")
                    && matches!(key, "user.name" | "user.email")
            },
        )?;
        command.args([
            "-c",
            "commit.gpgSign=false",
            "commit",
            "-q",
            "--no-verify",
            "-m",
            &message,
        ]);
        output(command, LOCAL)?;
        Ok(Some(message))
    }

    pub(crate) fn commit_both(
        &self,
        root: &Path,
        ours: &str,
        theirs: &str,
        writes: &[crate::library::apply::Write],
    ) -> Result<(String, Vec<Change>), Error> {
        self.stage(root)?;
        let tree = self.text(root, &["write-tree"])?;
        let changes = self.changes(root, Some(ours), &tree)?;
        let mismatch = |path: &str| {
            Error::Refused(format!(
                "Git’s staged copy of “{path}” differs from Tir’s combination plan. \
                 No combination was published."
            ))
        };
        let mut planned: HashMap<_, _> = writes
            .iter()
            .map(|write| (write.path.as_str(), write.bytes.as_deref()))
            .collect();
        for change in &changes {
            let Some(bytes) = planned.remove(change.path.as_str()) else {
                return Err(mismatch(&change.path));
            };
            match (&change.after, bytes) {
                (None, None) => {}
                (Some(id), Some(bytes)) if self.blob(root, id)?.as_slice() == bytes => {}
                _ => return Err(mismatch(&change.path)),
            }
        }
        if let Some(path) = planned.keys().min() {
            return Err(mismatch(path));
        }
        let message = format!(
            "{}, combined with the other computer's",
            commit_message(changes.iter().map(|change| change.path.as_str()))
        );
        let mut command = self.command_in(root)?;
        self.apply_settings(
            self.command(root),
            &mut command,
            &[("user.name", "Tir"), ("user.email", "tir@localhost")],
            |scope, key| {
                matches!(scope, b"system" | b"global" | b"local")
                    && matches!(key, "user.name" | "user.email")
            },
        )?;
        command.args([
            "commit-tree",
            "--no-gpg-sign",
            &tree,
            "-p",
            ours,
            "-p",
            theirs,
            "-m",
            &message,
        ]);
        let made = output(command, LOCAL)?;
        Ok((String::from_utf8_lossy(&made).trim().to_owned(), changes))
    }

    pub(crate) fn publish_combination(
        &self,
        root: &Path,
        branch: &str,
        ours: &str,
        made: &str,
    ) -> Result<(), Error> {
        let reference = format!("refs/heads/{branch}");
        self.run(
            root,
            &[
                "update-ref",
                "-m",
                "Tir: combined with GitHub",
                &reference,
                made,
                ours,
            ],
        )
        .map(drop)
    }

    pub(crate) fn forward_position(
        &self,
        root: &Path,
        branch: &str,
        from: Option<&str>,
        to: &str,
    ) -> Result<(bool, bool), Error> {
        let reference = format!("refs/heads/{branch}");
        let head = self.head(root)?;
        let at_target = head.as_deref() == Some(to);
        if self.text(root, &["symbolic-ref", "-q", "HEAD"])? != reference
            || (!at_target && head.as_deref() != from)
        {
            return Err(Error::Refused(
                "The library’s branch moved while Tir was bringing in changes. \
                 Tir has kept the unfinished work and will not record it."
                    .into(),
            ));
        }
        if index_missing(root) {
            return Ok((at_target, false));
        }
        let index_at_target = self.index_matches(root, Some(to))?;
        if !index_at_target && !self.index_matches(root, from)? {
            return Err(Error::Refused(
                "The library’s index changed while Tir was bringing in changes. \
                 Tir has kept the unfinished work and will not record it."
                    .into(),
            ));
        }
        Ok((at_target, index_at_target))
    }

    fn index_matches(&self, root: &Path, commit: Option<&str>) -> Result<bool, Error> {
        let Some(commit) = commit else {
            return self
                .run(root, &["ls-files", "-z"])
                .map(|files| files.is_empty());
        };
        match self.run(
            root,
            &[
                "diff-index",
                "--cached",
                "--quiet",
                "--no-ext-diff",
                commit,
                "--",
            ],
        ) {
            Ok(_) => Ok(true),
            Err(Error::Failed { code: Some(1), .. }) => Ok(false),
            Err(error) => Err(error),
        }
    }

    pub fn move_branch(
        &self,
        root: &Path,
        branch: &str,
        from: Option<&str>,
        to: &str,
    ) -> Result<(), Error> {
        let (at_target, index_at_target) = self.forward_position(root, branch, from, to)?;
        let reference = format!("refs/heads/{branch}");
        if !at_target {
            self.run(
                root,
                &[
                    "-c",
                    "core.fsync=reference",
                    "-c",
                    "core.fsyncMethod=fsync",
                    "update-ref",
                    "--no-deref",
                    "-m",
                    "Tir: brought in changes from GitHub",
                    &reference,
                    to,
                    from.unwrap_or(""),
                ],
            )?;
        }
        if !index_at_target {
            self.run(
                root,
                &[
                    "-c",
                    "core.fsync=index",
                    "-c",
                    "core.fsyncMethod=fsync",
                    "read-tree",
                    "--reset",
                    to,
                ],
            )?;
        }
        let git_dir = root.join(".git");
        let reference = git_dir.join(reference);
        let mut parent = reference.parent().unwrap_or(&git_dir);
        while parent != git_dir {
            if parent.is_dir() {
                crate::files::sync_dir(parent).map_err(|error| Error::Io(error.to_string()))?;
            }
            parent = parent.parent().unwrap_or(&git_dir);
        }
        crate::files::sync_dir(&git_dir).map_err(|error| Error::Io(error.to_string()))
    }
}

fn index_missing(root: &Path) -> bool {
    matches!(
        fs::symlink_metadata(root.join(".git/index")),
        Err(error) if error.kind() == io::ErrorKind::NotFound
    )
}

fn library_file_identity(root: &Path, path: &str) -> Result<Option<(u64, u64)>, Error> {
    match fs::symlink_metadata(root.join(path)) {
        Ok(metadata) if metadata.is_file() => Ok(Some((metadata.dev(), metadata.ino()))),
        Ok(_) => Err(not_a_library_file(path)),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(Error::Io(error.to_string())),
    }
}

fn has_stored_spelling<'a>(
    root: &Path,
    path: &'a str,
    spellings: &mut HashMap<&'a str, bool>,
) -> io::Result<bool> {
    if let Some(&stored) = spellings.get(path) {
        return Ok(stored);
    }
    let (parent, name) = path.rsplit_once('/').unwrap_or(("", path));
    let mut stored = false;
    if parent.is_empty() || has_stored_spelling(root, parent, spellings)? {
        for entry in fs::read_dir(root.join(parent))? {
            if entry?.file_name() == name {
                stored = true;
                break;
            }
        }
    }
    spellings.insert(path, stored);
    Ok(stored)
}

fn commit_message<'a>(paths: impl Iterator<Item = &'a str>) -> String {
    let mut projects: Vec<&str> = Vec::new();
    let mut dictionary = false;
    let mut library = false;
    for path in paths {
        match path.split_once('/') {
            Some((folder, _)) => {
                if !projects.contains(&folder) {
                    projects.push(folder);
                }
            }
            None if path == "dictionary.txt" => dictionary = true,
            None => library = true,
        }
    }
    projects.sort_unstable();
    let mut parts: Vec<String> = Vec::new();
    const NAMED: usize = 3;
    for project in projects.iter().take(NAMED) {
        parts.push((*project).to_owned());
    }
    if projects.len() > NAMED {
        let more = projects.len() - NAMED;
        parts.push(format!(
            "{more} more {}",
            if more == 1 { "project" } else { "projects" }
        ));
    }
    if dictionary {
        parts.push("the dictionary".into());
    }
    if library && parts.is_empty() {
        parts.push("the library".into());
    }
    match parts.split_last() {
        Some((last, [])) => format!("Back up {last}"),
        Some((last, rest)) => format!("Back up {} and {last}", rest.join(", ")),
        None => "Back up the library".into(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::fixtures::{edit, library};
    use crate::git::ignore::IGNORE;
    use crate::library::apply::Write;
    use crate::test_support::{TempDir, draft_fixture, elsewhere, sandboxed, subjects};
    use std::os::unix::fs::PermissionsExt;

    #[test]
    fn refuses_unrelated_files_without_rewriting_the_index() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let root = library(&dir);
        git.init(&root).unwrap();
        git.commit(&root).unwrap();
        let foreign = "Salt Line/research.pdf";
        fs::write(root.join(foreign), "%PDF").unwrap();
        fs::write(root.join(".gitignore"), "").unwrap();
        assert!(git.commit(&root).unwrap_err().to_string().contains(foreign));
        assert!(
            git.run(&root, &["diff", "--cached", "--name-only"])
                .unwrap()
                .is_empty()
        );
        fs::write(root.join(".gitignore"), IGNORE).unwrap();
        git.run(&root, &["add", "-f", "--", foreign]).unwrap();
        assert!(git.commit(&root).unwrap_err().to_string().contains(foreign));
        assert_eq!(
            git.text(&root, &["diff", "--cached", "--name-only"])
                .unwrap(),
            foreign
        );
        assert_eq!(subjects(&git, &root).len(), 1);
    }

    #[test]
    fn commits_with_the_writers_name_when_git_has_one() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let root = library(&dir);
        git.init(&root).unwrap();
        git.commit(&root).unwrap();
        assert_eq!(
            git.text(&root, &["log", "-1", "--format=%an <%ae>"])
                .unwrap(),
            "Tir <tir@localhost>"
        );
        fs::write(
            dir.0.join("gitconfig"),
            "[user]\n\tname = Mara Ellison\n\temail = mara@example.com\n",
        )
        .unwrap();
        fs::write(root.join("Salt Line/drafts/First Draft.tir"), "{\"x\":1}\n").unwrap();
        assert_eq!(
            git.commit(&root).unwrap().as_deref(),
            Some("Back up Salt Line")
        );
        assert_eq!(
            git.text(&root, &["log", "-1", "--format=%an <%ae>"])
                .unwrap(),
            "Mara Ellison <mara@example.com>"
        );
    }

    #[test]
    fn runs_no_hook_and_signs_nothing() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let root = library(&dir);
        git.init(&root).unwrap();
        let hooks = dir.0.join("hooks");
        fs::create_dir(&hooks).unwrap();
        let hook = hooks.join("pre-commit");
        fs::write(&hook, "#!/bin/sh\nexit 1\n").unwrap();
        fs::set_permissions(&hook, fs::Permissions::from_mode(0o755)).unwrap();
        fs::write(
            dir.0.join("gitconfig"),
            format!(
                "[core]\n\thooksPath = {}\n[commit]\n\tgpgSign = true\n[gpg]\n\tprogram = /nonexistent/gpg\n",
                hooks.display()
            ),
        )
        .unwrap();
        assert!(git.commit(&root).unwrap().is_some());
    }

    #[test]
    fn names_what_a_commit_backs_up() {
        let cases: [(&[&str], &str); 6] = [
            (&["Salt Line/drafts/First Draft.tir"], "Back up Salt Line"),
            (
                &[
                    "Salt Line/project.json",
                    "Low Tide/drafts/A.tir",
                    "Salt Line/drafts/A.tir",
                ],
                "Back up Low Tide and Salt Line",
            ),
            (&["dictionary.txt"], "Back up the dictionary"),
            (&[".gitignore"], "Back up the library"),
            (
                &[
                    "A/project.json",
                    "B/project.json",
                    "C/project.json",
                    "D/project.json",
                    "E/x",
                    "dictionary.txt",
                ],
                "Back up A, B, C, 2 more projects and the dictionary",
            ),
            (
                &["A/x", "B/x", "C/x", "D/x", ".gitignore"],
                "Back up A, B, C and 1 more project",
            ),
        ];
        for (paths, expected) in cases {
            assert_eq!(commit_message(paths.iter().copied()), expected, "{paths:?}");
        }
    }

    #[test]
    fn refuses_a_combination_whose_staged_tree_is_not_the_plan() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let root = library(&dir);
        git.init(&root).unwrap();
        git.commit(&root).unwrap();
        let ours = git.head(&root).unwrap().unwrap();
        let theirs = elsewhere(
            &dir,
            &root,
            &[
                "commit-tree",
                "-p",
                &ours,
                "-m",
                "Theirs",
                &format!("{ours}^{{tree}}"),
            ],
        );
        edit(&root, "{\"combined\":1}\n");
        let draft = |path: &str, bytes: &[u8]| Write {
            path: path.into(),
            was: Some(draft_fixture("INT.", 1).into_bytes()),
            bytes: Some(bytes.to_vec()),
        };
        let combined = || draft("Salt Line/drafts/First Draft.tir", b"{\"combined\":1}\n");
        let other_bytes = draft("Salt Line/drafts/First Draft.tir", b"{\"other\":1}\n");
        let unstaged = draft("Salt Line/drafts/Second.tir", b"{}\n");
        for writes in [vec![], vec![other_bytes], vec![combined(), unstaged]] {
            let error = git.commit_both(&root, &ours, &theirs, &writes).unwrap_err();
            assert!(
                error
                    .to_string()
                    .contains("differs from Tir’s combination plan"),
                "{error}"
            );
        }
        assert!(
            git.commit_both(&root, &ours, &theirs, &[combined()])
                .is_ok()
        );
    }
}
