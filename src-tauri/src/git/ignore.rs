use super::runner::{LOCAL, exec, failed};
use super::{Error, Git, paths};
use std::collections::HashSet;
use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};

pub(super) const EXCLUDE_HIDDEN: [&str; 2] = [":(exclude,glob).*/**", ":(exclude,glob)*/drafts/.*"];

const NO_PATHSPEC_MAGIC: &str = "./";

pub const IGNORE: &str = "\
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
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        loop {
            let next = NEXT.fetch_add(1, Ordering::Relaxed);
            let path = root.join(format!(".git/tir-ignore-{}-{next}", std::process::id()));
            match fs::create_dir(&path) {
                Ok(()) => return Ok(Self(path)),
                Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {}
                Err(error) => return Err(error),
            }
        }
    }
}

impl Drop for IgnoreProbe {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

impl Git {
    pub fn ignore(&self, root: &Path) -> Result<(), Error> {
        let ignore = root.join(".gitignore");
        if fs::symlink_metadata(&ignore).is_err() {
            crate::files::replace(&ignore, IGNORE.as_bytes())
                .map_err(|error| Error::Io(error.to_string()))?;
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
        let check = || -> io::Result<_> {
            let probe = IgnoreProbe::new(root)?;
            let input = probe.0.join("paths");
            let mut file = fs::File::create_new(&input)?;
            for &path in &additions {
                write!(file, "{NO_PATHSPEC_MAGIC}{path}\0")?;
            }
            drop(file);
            command.stdin(fs::File::open(input)?);
            if let Some(ignore) = writes.iter().find(|write| write.path == ".gitignore") {
                let work = probe.0.join("work");
                fs::create_dir(&work)?;
                if let Some(bytes) = &ignore.bytes {
                    fs::write(work.join(".gitignore"), bytes)?;
                }
                let mut dirs = HashSet::new();
                for path in additions {
                    for dir in Path::new(path).ancestors().skip(1) {
                        if dir.as_os_str().is_empty() || !dirs.insert(dir) {
                            continue;
                        }
                        let source = root.join(dir).join(".gitignore");
                        let dest = work.join(dir);
                        fs::create_dir_all(&dest)?;
                        match fs::symlink_metadata(&source) {
                            Ok(metadata) if metadata.is_file() => {
                                fs::copy(&source, dest.join(".gitignore"))?;
                            }
                            Ok(_) => {}
                            Err(error) if error.kind() == io::ErrorKind::NotFound => {}
                            Err(error) => return Err(error),
                        }
                    }
                }
                command.current_dir(&work).env("GIT_WORK_TREE", work);
            }
            Ok(probe)
        };
        let _probe = check().map_err(|error| Error::Io(error.to_string()))?;
        command.args([
            "-c",
            "core.ignorecase=false",
            "check-ignore",
            "--no-index",
            "--stdin",
            "-z",
        ]);
        let result = exec(command, LOCAL)?;
        match result.status.code() {
            Some(0) => paths(&result.stdout)
                .next()
                .and_then(|path| path.strip_prefix(NO_PATHSPEC_MAGIC.as_bytes()))
                .and_then(|path| std::str::from_utf8(path).ok())
                .map(|path| Some(path.to_owned()))
                .ok_or_else(|| Error::Io("Git did not identify the ignored file.".into())),
            Some(1) => Ok(None),
            _ => Err(failed(&result)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::fixtures::library;
    use crate::git::{BRANCH, Repository};
    use crate::library::apply::Write;
    use crate::test_support::{TempDir, committed, sandboxed, subjects};

    #[test]
    fn makes_a_repository_that_records_only_tirs_files() {
        let dir = TempDir::new();
        let git = sandboxed(&dir);
        let root = library(&dir);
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
        let root = library(&dir);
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
        let root = library(&dir);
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
        let root = library(&dir);
        git.init(&root).unwrap();
        let writes = [
            Write {
                path: ".gitignore".into(),
                was: Some(IGNORE.into()),
                bytes: Some(b"*.json\n".to_vec()),
            },
            Write {
                path: ":Salt/project.json".into(),
                was: None,
                bytes: Some(b"{}\n".to_vec()),
            },
        ];
        assert_eq!(
            git.ignored_write(&root, &writes),
            Ok(Some(":Salt/project.json".into()))
        );
    }
}
