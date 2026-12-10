use super::runner::{LOCAL, none_on_exit_one, output};
use super::{Error, Git, io_failure, paths};
use std::collections::HashSet;
use std::fs::{self, File};
use std::io::{self, Write};
use std::path::{Path, PathBuf};

pub(super) const EXCLUDE_HIDDEN: [&str; 2] = [":(exclude,glob).*/**", ":(exclude,glob)*/drafts/.*"];

const NO_PATHSPEC_MAGIC: &str = "./";

pub(crate) const IGNORE: &str = "\
# Tir backs up only its own files: each project's project.json and drafts,
# with their Fountain copies, and the dictionary.
/*
!/.gitignore
!/dictionary.txt
!/*/
/*/*
!/*/project.json
!/*/drafts/
/*/drafts/*
!/*/drafts/*.tir
!/*/drafts/*.fountain
# Files and folders a write or a deletion left behind when Tir stopped.
*.tmp
";

struct IgnoreProbe(PathBuf);

impl IgnoreProbe {
    fn new(root: &Path) -> io::Result<Self> {
        let (folder, ()) = crate::files::claim_first_free(
            |tag| root.join(format!(".git/tir-ignore-{tag}")),
            |folder| fs::create_dir(folder),
        )?;
        Ok(Self(folder))
    }

    fn paths_input(&self, additions: &[&str]) -> io::Result<File> {
        let input = self.0.join("paths");
        let mut file = File::create_new(&input)?;
        for path in additions {
            write!(file, "{NO_PATHSPEC_MAGIC}{path}\0")?;
        }
        drop(file);
        File::open(input)
    }

    fn work_tree(
        &self,
        root: &Path,
        planned_ignore: Option<&[u8]>,
        additions: &[&str],
    ) -> io::Result<PathBuf> {
        let work = self.0.join("work");
        fs::create_dir(&work)?;
        if let Some(bytes) = planned_ignore {
            fs::write(work.join(".gitignore"), bytes)?;
        }
        let mut dirs = HashSet::new();
        for path in additions {
            for dir in Path::new(path).ancestors().skip(1) {
                if !dir.as_os_str().is_empty() && dirs.insert(dir) {
                    copy_nested_ignore(root, dir, &work)?;
                }
            }
        }
        Ok(work)
    }
}

impl Drop for IgnoreProbe {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn copy_nested_ignore(root: &Path, dir: &Path, work: &Path) -> io::Result<()> {
    let source = root.join(dir).join(".gitignore");
    let dest = work.join(dir);
    fs::create_dir_all(&dest)?;
    match fs::symlink_metadata(&source) {
        Ok(metadata) if metadata.is_file() => fs::copy(&source, dest.join(".gitignore")).map(drop),
        Ok(_) => Ok(()),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error),
    }
}

fn first_ignored(listed: &[u8]) -> Result<String, Error> {
    paths(listed)
        .next()
        .and_then(|path| path.strip_prefix(NO_PATHSPEC_MAGIC.as_bytes()))
        .and_then(|path| std::str::from_utf8(path).ok())
        .map(str::to_owned)
        .ok_or_else(|| Error::Io("Git did not identify the ignored file.".into()))
}

impl Git {
    pub(crate) fn ignore(&self, root: &Path) -> Result<(), Error> {
        let ignore = root.join(".gitignore");
        if fs::symlink_metadata(&ignore).is_err() {
            crate::files::replace(&ignore, IGNORE.as_bytes()).map_err(io_failure)?;
        }
        Ok(())
    }

    pub(crate) fn ignored_write(
        &self,
        root: &Path,
        writes: &[crate::library::apply::Write],
    ) -> Result<Option<String>, Error> {
        let additions: Vec<_> = writes
            .iter()
            .filter(|write| write.creates())
            .map(|write| write.path.as_str())
            .collect();
        if additions.is_empty() {
            return Ok(None);
        }
        let mut command = self.command_in(root)?;
        let probe = IgnoreProbe::new(root).map_err(io_failure)?;
        command.stdin(probe.paths_input(&additions).map_err(io_failure)?);
        if let Some(ignore) = writes.iter().find(|write| write.path == ".gitignore") {
            let work = probe
                .work_tree(root, ignore.bytes(), &additions)
                .map_err(io_failure)?;
            command.current_dir(&work).env("GIT_WORK_TREE", work);
        }
        command.args([
            "-c",
            "core.ignorecase=false",
            "check-ignore",
            "--no-index",
            "--stdin",
            "-z",
        ]);
        none_on_exit_one(output(command, LOCAL))?
            .map(|ignored| first_ignored(&ignored))
            .transpose()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::{BRANCH, Repository};
    use crate::library::apply::Write;
    use crate::test_support::{TempDir, committed, library_in, sandboxed, subjects};

    #[test]
    fn makes_a_repository_that_records_only_tirs_files() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let root = library_in(&dir.0);
        assert_eq!(git.repository(&root), Ok(Repository::None));
        git.init(&root).unwrap();
        assert_eq!(git.repository(&root), Ok(Repository::Branch(BRANCH.into())));
        assert_eq!(fs::read_to_string(root.join(".gitignore")).unwrap(), IGNORE);
        fs::write(root.join("Salt Line/drafts/First Draft.tir.7-0.tmp"), "{").unwrap();
        fs::create_dir_all(root.join(".deleting.7-0.tmp/drafts")).unwrap();
        fs::write(root.join(".deleting.7-0.tmp/project.json"), "{}\n").unwrap();
        fs::write(root.join("Salt Line/research.pdf"), "%PDF").unwrap();
        fs::write(root.join("notes.txt"), "notes").unwrap();
        fs::write(root.join("dictionary.txt"), "Tomás\n").unwrap();
        assert!(git.changed(&root).unwrap());
        assert_eq!(
            git.commit(&root).unwrap().as_deref(),
            Some("Back up Salt Line and the dictionary")
        );
        assert_eq!(
            committed(&git, &root),
            [
                ".gitignore",
                "Salt Line/drafts/First Draft.fountain",
                "Salt Line/drafts/First Draft.tir",
                "Salt Line/project.json",
                "dictionary.txt",
            ]
        );
        assert!(!git.changed(&root).unwrap());
        assert_eq!(git.commit(&root), Ok(None));
        assert_eq!(subjects(&git, &root).len(), 1);
    }

    #[test]
    fn leaves_hidden_entries_out_instead_of_refusing_to_back_up() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let root = library_in(&dir.0);
        git.init(&root).unwrap();
        fs::write(root.join("Salt Line/drafts/.#First Draft.tir"), "lock").unwrap();
        fs::write(root.join("Salt Line/drafts/._First Draft.tir"), "meta").unwrap();
        fs::create_dir_all(root.join(".old/drafts")).unwrap();
        fs::write(root.join(".old/project.json"), "{}\n").unwrap();
        fs::write(root.join(".old/drafts/First Draft.tir"), "{}\n").unwrap();
        assert_eq!(
            git.commit(&root).unwrap().as_deref(),
            Some("Back up Salt Line")
        );
        assert_eq!(
            committed(&git, &root),
            [
                ".gitignore",
                "Salt Line/drafts/First Draft.fountain",
                "Salt Line/drafts/First Draft.tir",
                "Salt Line/project.json",
            ]
        );
        assert!(!git.changed(&root).unwrap());
    }

    #[test]
    fn keeps_a_gitignore_already_there() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let root = library_in(&dir.0);
        fs::write(root.join(".gitignore"), "*.pdf\n").unwrap();
        git.init(&root).unwrap();
        assert_eq!(
            fs::read_to_string(root.join(".gitignore")).unwrap(),
            "*.pdf\n"
        );
    }

    #[test]
    fn checks_a_path_starting_with_a_colon_as_itself() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let root = library_in(&dir.0);
        git.init(&root).unwrap();
        let writes = [
            Write::changing(
                ".gitignore".into(),
                Some(IGNORE.into()),
                Some(b"*.json\n".to_vec()),
            )
            .unwrap(),
            Write::changing(":Salt/project.json".into(), None, Some(b"{}\n".to_vec())).unwrap(),
        ];
        assert_eq!(
            git.ignored_write(&root, &writes),
            Ok(Some(":Salt/project.json".into()))
        );
    }

    #[test]
    fn checks_a_planned_gitignore_with_nested_rules_and_leaves_the_library_alone() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let root = library_in(&dir.0);
        git.init(&root).unwrap();
        fs::write(root.join("Salt Line/.gitignore"), "/drafts/Kept.tir\n").unwrap();
        let writes = [
            Write::changing(
                ".gitignore".into(),
                Some(IGNORE.into()),
                Some(format!("{IGNORE}# planned\n").into_bytes()),
            )
            .unwrap(),
            Write::changing(
                "Salt Line/drafts/Kept.tir".into(),
                None,
                Some(b"{}\n".to_vec()),
            )
            .unwrap(),
        ];
        assert_eq!(
            git.ignored_write(&root, &writes),
            Ok(Some("Salt Line/drafts/Kept.tir".into()))
        );
        assert_eq!(fs::read_to_string(root.join(".gitignore")).unwrap(), IGNORE);
        assert!(!root.join("Salt Line/drafts/Kept.tir").exists());
        let probes: Vec<_> = fs::read_dir(root.join(".git"))
            .unwrap()
            .map(|entry| entry.unwrap().file_name())
            .filter(|name| name.to_string_lossy().starts_with("tir-ignore-"))
            .collect();
        assert!(probes.is_empty(), "{probes:?}");
    }

    #[test]
    fn checks_new_paths_against_info_exclude_with_or_without_a_planned_gitignore() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let root = library_in(&dir.0);
        fs::write(root.join(".gitignore"), "*.pdf\n").unwrap();
        git.init(&root).unwrap();
        fs::create_dir_all(root.join(".git/info")).unwrap();
        fs::write(root.join(".git/info/exclude"), "Kept.tir\n").unwrap();
        let kept = || {
            Write::changing(
                "Salt Line/drafts/Kept.tir".into(),
                None,
                Some(b"{}\n".to_vec()),
            )
            .unwrap()
        };
        let planned = Write::changing(
            ".gitignore".into(),
            Some(b"*.pdf\n".to_vec()),
            Some(b"*.pdf\n*.txt\n".to_vec()),
        )
        .unwrap();
        assert_eq!(
            git.ignored_write(&root, &[kept()]),
            Ok(Some("Salt Line/drafts/Kept.tir".into()))
        );
        assert_eq!(
            git.ignored_write(&root, &[planned, kept()]),
            Ok(Some("Salt Line/drafts/Kept.tir".into()))
        );
    }
}
