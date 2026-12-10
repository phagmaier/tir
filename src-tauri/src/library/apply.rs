use super::names::{entry, is_manifest, is_recorded_path, manifest_path, real_dir, regular_file};
use super::{Checked, DRAFTS, already_in_library, set_aside_and_check, taken};
use crate::error::Error;
use crate::files;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::ffi::{OsStr, OsString};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

const RETIRING_PREFIX: &str = ".tir-inbound-";
const RETIRING_SUFFIX: &str = ".tmp";

pub(crate) struct Write {
    pub(crate) path: String,
    edit: Edit,
}

enum Edit {
    Create(Vec<u8>),
    Replace { was: Vec<u8>, bytes: Vec<u8> },
    Remove(Vec<u8>),
}

impl Write {
    pub(crate) fn changing(
        path: String,
        was: Option<Vec<u8>>,
        bytes: Option<Vec<u8>>,
    ) -> Option<Self> {
        let edit = match (was, bytes) {
            (None, Some(bytes)) => Edit::Create(bytes),
            (Some(was), Some(bytes)) if was != bytes => Edit::Replace { was, bytes },
            (Some(was), None) => Edit::Remove(was),
            _ => return None,
        };
        Some(Self { path, edit })
    }

    fn was(&self) -> Option<&[u8]> {
        match &self.edit {
            Edit::Create(_) => None,
            Edit::Replace { was, .. } | Edit::Remove(was) => Some(was),
        }
    }

    pub(crate) fn bytes(&self) -> Option<&[u8]> {
        match &self.edit {
            Edit::Create(bytes) | Edit::Replace { bytes, .. } => Some(bytes),
            Edit::Remove(_) => None,
        }
    }

    pub(crate) fn creates(&self) -> bool {
        matches!(self.edit, Edit::Create(_))
    }

    fn removes(&self) -> bool {
        matches!(self.edit, Edit::Remove(_))
    }
}

#[derive(Debug, Default, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Application {
    aliases: BTreeMap<String, String>,
}

impl Application {
    fn aliased(&self, one: &str, other: &str) -> bool {
        self.aliases.get(one).is_some_and(|to| to == other)
            || self.aliases.get(other).is_some_and(|to| to == one)
    }

    fn under_old_spelling(&self, path: &str) -> bool {
        self.aliases.contains_key(path)
            || path
                .split_once('/')
                .is_some_and(|(project, _)| self.aliases.contains_key(project))
    }

    fn old_project_spellings(&self) -> impl Iterator<Item = &String> {
        self.aliases.keys().filter(|from| !from.contains('/'))
    }
}

enum DiskSpelling {
    Missing,
    Exact(PathBuf),
    Alias { requested: String, stored: String },
}

struct DiskNames<'a> {
    root: &'a Path,
    names: HashMap<PathBuf, HashSet<OsString>>,
}

impl<'a> DiskNames<'a> {
    fn new(root: &'a Path) -> Self {
        Self {
            root,
            names: HashMap::new(),
        }
    }

    fn locate(&mut self, path: &str) -> Result<DiskSpelling, Error> {
        let root = self.root;
        let mut parent = root.to_owned();
        let mut parts = path.split('/').peekable();
        while let Some(part) = parts.next() {
            let wanted = parent.join(part);
            let metadata = match fs::symlink_metadata(&wanted) {
                Ok(metadata) => Some(metadata),
                Err(error) if error.kind() == io::ErrorKind::NotFound => None,
                Err(error) => return Err(error.into()),
            };
            let names = self.names_in(&parent)?;
            if !names.contains(OsStr::new(part)) {
                return match stored_spelling(names, &parent, &wanted)? {
                    Some(stored) => alias(root, &wanted, &stored),
                    None if metadata.is_some() => Err(already_in_library(&wanted)),
                    None => Ok(DiskSpelling::Missing),
                };
            }
            let Some(metadata) = metadata else {
                return Ok(DiskSpelling::Missing);
            };
            if parts.peek().is_some() && !metadata.is_dir() {
                return Err(already_in_library(&wanted));
            }
            parent = wanted;
        }
        Ok(DiskSpelling::Exact(parent))
    }

    fn names_in(&mut self, dir: &Path) -> io::Result<&HashSet<OsString>> {
        if !self.names.contains_key(dir) {
            let names = fs::read_dir(dir)?
                .map(|entry| entry.map(|entry| entry.file_name()))
                .collect::<io::Result<_>>()?;
            self.names.insert(dir.to_owned(), names);
        }
        Ok(&self.names[dir])
    }

    fn exact(&mut self, path: &str, application: &Application) -> Result<Option<PathBuf>, Error> {
        match self.locate(path)? {
            DiskSpelling::Exact(file) => Ok(Some(file)),
            DiskSpelling::Missing => Ok(None),
            DiskSpelling::Alias { requested, stored }
                if application.aliased(&requested, &stored) =>
            {
                Ok(None)
            }
            DiskSpelling::Alias { requested, .. } => {
                Err(already_in_library(&self.root.join(requested)))
            }
        }
    }
}

fn stored_spelling(
    names: &HashSet<OsString>,
    parent: &Path,
    wanted: &Path,
) -> Result<Option<PathBuf>, Error> {
    let mut found = None;
    for name in names {
        let stored = parent.join(name);
        if files::spelling_alias(&stored, wanted)? && found.replace(stored).is_some() {
            return Err(already_in_library(wanted));
        }
    }
    Ok(found)
}

fn alias(root: &Path, requested: &Path, stored: &Path) -> Result<DiskSpelling, Error> {
    let relative = |file: &Path| {
        file.strip_prefix(root)
            .ok()
            .and_then(Path::to_str)
            .map(str::to_owned)
            .ok_or_else(|| already_in_library(requested))
    };
    Ok(DiskSpelling::Alias {
        requested: relative(requested)?,
        stored: relative(stored)?,
    })
}

fn incoming_paths(writes: &[Write]) -> Result<BTreeMap<&str, &Write>, Error> {
    let mut paths = BTreeMap::new();
    for write in writes {
        if !is_recorded_path(&write.path) {
            return Err(Error::Refused(format!(
                "“{}” is not a Tir file.",
                write.path
            )));
        }
        if paths.insert(write.path.as_str(), write).is_some() {
            return Err(Error::Refused(format!(
                "“{}” is written more than once.",
                write.path
            )));
        }
    }
    Ok(paths)
}

pub(crate) fn prepare_application(root: &Path, writes: &[Write]) -> Result<Application, Error> {
    let paths = incoming_paths(writes)?;
    let mut disk = DiskNames::new(root);
    let mut application = Application::default();
    for write in writes {
        if write.creates()
            && let DiskSpelling::Alias { requested, stored } = disk.locate(&write.path)?
            && let Some(other) = application.aliases.insert(stored, requested.clone())
            && other != requested
        {
            return Err(already_in_library(&root.join(requested)));
        }
    }
    Preflight {
        disk,
        writes,
        paths,
        application: &application,
        expect: Expect::Before,
    }
    .check()?;
    Ok(application)
}

fn retiring_name(n: usize) -> String {
    format!("{RETIRING_PREFIX}{n}{RETIRING_SUFFIX}")
}

fn retiring_number(name: &str) -> Option<usize> {
    name.strip_prefix(RETIRING_PREFIX)?
        .strip_suffix(RETIRING_SUFFIX)?
        .parse()
        .ok()
}

fn retiring_path(path: &str, n: usize) -> String {
    match path.rsplit_once('/') {
        Some((dir, _)) => format!("{dir}/{}", retiring_name(n)),
        None => retiring_name(n),
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Expect {
    Before,
    BeforeOrAfter,
}

struct Preflight<'a> {
    disk: DiskNames<'a>,
    writes: &'a [Write],
    paths: BTreeMap<&'a str, &'a Write>,
    application: &'a Application,
    expect: Expect,
}

impl Preflight<'_> {
    fn check(&mut self) -> Result<Vec<bool>, Error> {
        let application = self.application;
        for (from, to) in &application.aliases {
            self.check_alias(from, to)?;
        }
        let writes = self.writes;
        writes
            .iter()
            .enumerate()
            .map(|(n, write)| self.write_pending(n, write))
            .collect()
    }

    fn removes(&self, path: &str) -> bool {
        self.paths.get(path).is_some_and(|write| write.removes())
    }

    fn creates(&self, path: &str) -> bool {
        self.paths.get(path).is_some_and(|write| write.creates())
    }

    fn check_alias(&mut self, from: &str, to: &str) -> Result<(), Error> {
        let project = !from.contains('/') && !to.contains('/');
        let draft =
            from.rsplit_once('/')
                .zip(to.rsplit_once('/'))
                .is_some_and(|((a, _), (b, _))| {
                    a == b && a.rsplit_once('/').is_some_and(|(_, dir)| dir == DRAFTS)
                });
        let (from_file, to_file) = if project {
            (manifest_path(from), manifest_path(to))
        } else {
            (from.to_owned(), to.to_owned())
        };
        if from == to || !(project || draft) || !self.removes(&from_file) || !self.creates(&to_file)
        {
            return Err(already_in_library(&self.disk.root.join(to)));
        }
        if project && let Some(folder) = self.disk.exact(from, self.application)? {
            self.check_old_project_folder(from, folder)?;
        }
        Ok(())
    }

    fn check_old_project_folder(&self, from: &str, folder: PathBuf) -> Result<(), Error> {
        let root = self.disk.root;
        let drafts = root.join(from).join(DRAFTS);
        let mut dirs = vec![folder];
        while let Some(dir) = dirs.pop() {
            for item in fs::read_dir(dir)? {
                let item = item?;
                let path = item.path();
                if path == drafts && item.file_type()?.is_dir() {
                    dirs.push(path);
                    continue;
                }
                let relative = path.strip_prefix(root).ok().and_then(Path::to_str);
                let planned = relative.is_some_and(|relative| self.removes(relative));
                let retiring = self.expect == Expect::BeforeOrAfter
                    && relative.is_some_and(|relative| self.is_planned_retirement(relative));
                if !planned && !retiring {
                    return Err(already_in_library(&path));
                }
            }
        }
        Ok(())
    }

    fn is_planned_retirement(&self, relative: &str) -> bool {
        let name = relative.rsplit_once('/').map_or(relative, |(_, name)| name);
        retiring_number(name)
            .and_then(|n| self.writes.get(n).map(|write| (n, write)))
            .is_some_and(|(n, write)| write.removes() && relative == retiring_path(&write.path, n))
    }

    fn write_pending(&mut self, n: usize, write: &Write) -> Result<bool, Error> {
        let current = read_regular(self.disk.exact(&write.path, self.application)?)?;
        let mut needed = current.as_deref() != write.bytes();
        if (self.expect == Expect::Before || needed) && current.as_deref() != write.was() {
            if write.was().is_none() {
                return Err(already_in_library(&self.disk.root.join(&write.path)));
            }
            return Err(changed_on_disk(&write.path));
        }
        if write.removes()
            && let Some(file) = self
                .disk
                .exact(&retiring_path(&write.path, n), self.application)?
        {
            if self.expect == Expect::Before
                || current.is_some()
                || read_regular(Some(file.clone()))?.as_deref() != write.was()
            {
                return Err(already_in_library(&file));
            }
            needed = true;
        }
        Ok(needed)
    }
}

fn read_regular(file: Option<PathBuf>) -> Result<Option<Vec<u8>>, Error> {
    file.map(|file| Ok(fs::read(regular_file(&file)?)?))
        .transpose()
}

#[derive(Clone, Copy, Eq, Ord, PartialEq, PartialOrd)]
enum Phase {
    RemoveAliasManifest,
    RemoveAliasFile,
    Create,
    Replace,
    WriteManifest,
    Remove,
    RemoveManifest,
}

impl Phase {
    fn of(path: &str, edit: &Edit, application: &Application) -> Self {
        let manifest = is_manifest(path);
        match edit {
            Edit::Remove(_) if application.under_old_spelling(path) => {
                if manifest {
                    Self::RemoveAliasManifest
                } else {
                    Self::RemoveAliasFile
                }
            }
            Edit::Create(_) | Edit::Replace { .. } if manifest => Self::WriteManifest,
            Edit::Create(_) => Self::Create,
            Edit::Replace { .. } => Self::Replace,
            Edit::Remove(_) if manifest => Self::RemoveManifest,
            Edit::Remove(_) => Self::Remove,
        }
    }

    fn removes_alias(self) -> bool {
        matches!(self, Self::RemoveAliasManifest | Self::RemoveAliasFile)
    }
}

struct Step<'a> {
    phase: Phase,
    n: usize,
    path: &'a str,
    edit: &'a Edit,
}

impl Step<'_> {
    fn write(&self, root: &Path) -> Result<(), Error> {
        match self.edit {
            Edit::Create(bytes) => {
                let file = place(root, self.path)?;
                files::create_new(&file, bytes).map_err(|error| taken(&file, error))
            }
            Edit::Replace { was, bytes } => {
                let file = place(root, self.path)?;
                files::replace_if(
                    regular_file(&file)?,
                    bytes,
                    |held| held == was,
                    || changed_on_disk(self.path),
                )
            }
            Edit::Remove(was) => retire(root, self.path, self.n, was),
        }
    }
}

pub(crate) fn apply_application(
    root: &Path,
    writes: &[Write],
    application: &Application,
) -> Result<(), Error> {
    let pending = Preflight {
        paths: incoming_paths(writes)?,
        disk: DiskNames::new(root),
        writes,
        application,
        expect: Expect::BeforeOrAfter,
    }
    .check()?;
    let mut steps = Vec::new();
    let mut emptied = Vec::new();
    for ((n, write), pending) in writes.iter().enumerate().zip(pending) {
        if !application.under_old_spelling(&write.path) {
            let parent = folder_of(root, &write.path);
            if !pending {
                sync_again(&parent, write)?;
            }
            if write.bytes().is_none() {
                emptied.push(parent);
            }
        }
        if pending {
            steps.push(Step {
                phase: Phase::of(&write.path, &write.edit, application),
                n,
                path: &write.path,
                edit: &write.edit,
            });
        }
    }
    steps.sort_by_key(|step| step.phase);
    let alias_removals = steps.partition_point(|step| step.phase.removes_alias());
    write_in_order(root, &steps[..alias_removals])?;
    remove_old_project_folders(root, application)?;
    write_in_order(root, &steps[alias_removals..])?;
    Ok(remove_emptied_folders(root, emptied)?)
}

fn write_in_order(root: &Path, steps: &[Step]) -> Result<(), Error> {
    for step in steps {
        step.write(root)?;
        files::between_writes()?;
    }
    Ok(())
}

fn sync_again(folder: &Path, write: &Write) -> io::Result<()> {
    match files::sync_dir(folder) {
        Err(error) if write.removes() && error.kind() == io::ErrorKind::NotFound => Ok(()),
        result => result,
    }
}

fn remove_old_project_folders(root: &Path, application: &Application) -> Result<(), Error> {
    let mut disk = DiskNames::new(root);
    for from in application.old_project_spellings() {
        if let Some(folder) = disk.exact(from, application)? {
            match fs::remove_dir(folder.join(DRAFTS)) {
                Err(error) if error.kind() == io::ErrorKind::NotFound => {}
                result => result?,
            }
            files::sync_dir(&folder)?;
            fs::remove_dir(folder)?;
        }
        files::sync_dir(root)?;
    }
    Ok(())
}

fn remove_emptied_folders(root: &Path, mut emptied: Vec<PathBuf>) -> io::Result<()> {
    emptied.sort_unstable();
    emptied.dedup();
    for dir in emptied.iter().rev() {
        remove_while_empty(root, dir)?;
    }
    Ok(())
}

fn remove_while_empty(root: &Path, mut dir: &Path) -> io::Result<()> {
    while dir != root
        && let Some(parent) = dir.parent()
    {
        match fs::remove_dir(dir) {
            Ok(()) => {}
            Err(error) if error.kind() == io::ErrorKind::NotFound => {}
            Err(error)
                if matches!(
                    error.kind(),
                    io::ErrorKind::DirectoryNotEmpty | io::ErrorKind::AlreadyExists
                ) =>
            {
                return Ok(());
            }
            Err(error) => return Err(error),
        }
        if parent.is_dir() {
            files::sync_dir(parent)?;
        }
        dir = parent;
    }
    Ok(())
}

fn retire(root: &Path, path: &str, n: usize, was: &[u8]) -> Result<(), Error> {
    let parent = folder_of(root, path);
    let set_aside_or_resume = |file: &Path| {
        let aside = root.join(retiring_path(path, n));
        match fs::symlink_metadata(&aside) {
            Err(error) if error.kind() == io::ErrorKind::NotFound => {
                files::move_new(file, &aside)?;
                files::sync_dir(&parent)?;
            }
            Err(error) => return Err(error),
            Ok(_) => {}
        }
        Ok(aside)
    };
    let changed = |aside: &Path| {
        Ok(if files::held(aside, |bytes| bytes == was)? {
            None
        } else {
            Some(changed_on_disk(path))
        })
    };
    match set_aside_and_check(&root.join(path), set_aside_or_resume, changed)? {
        Checked::Unchanged(aside) => {
            fs::remove_file(&aside)?;
            Ok(files::sync_dir(&parent)?)
        }
        Checked::PutBack(why) => {
            files::sync_dir(&parent)?;
            Err(why)
        }
        Checked::NotPutBack { error, .. } => Err(kept_aside(path, n, error)),
    }
}

fn folder_of(root: &Path, path: &str) -> PathBuf {
    match path.rsplit_once('/') {
        Some((folder, _)) => root.join(folder),
        None => root.to_owned(),
    }
}

fn place(root: &Path, path: &str) -> Result<PathBuf, Error> {
    let Some((folders, name)) = path.rsplit_once('/') else {
        return Ok(root.join(path));
    };
    let mut dir = root.to_owned();
    for part in folders.split('/') {
        let inner = dir.join(entry(part)?);
        match fs::create_dir(&inner) {
            Ok(()) => {}
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {
                real_dir(inner.clone())?;
            }
            Err(error) => return Err(error.into()),
        }
        files::sync_dir(&dir)?;
        dir = inner;
    }
    Ok(dir.join(name))
}

fn changed_on_disk(path: &str) -> Error {
    Error::Changed(format!(
        "“{path}” changed on disk while Tir was bringing in changes, so Tir stopped there."
    ))
}

fn kept_aside(path: &str, n: usize, error: io::Error) -> Error {
    Error::Other(format!(
        "“{path}” changed on disk while Tir was bringing in changes, and Tir could not put it \
         back: it is kept as the hidden file “{}” ({error}).",
        retiring_path(path, n)
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::library::fixtures::*;
    use crate::library::project::create_project;
    use crate::test_support::{
        after_each_write, failing_syncs, folding_case, racing, refusing_renames, snapshot,
        stopping_after_write,
    };
    use std::cell::RefCell;
    use std::rc::Rc;

    fn sync_write(path: &str, was: Option<&str>, bytes: Option<&str>) -> Write {
        let bytes_of = |text: &str| text.as_bytes().to_vec();
        Write::changing(path.into(), was.map(bytes_of), bytes.map(bytes_of)).unwrap()
    }

    fn spellings(
        root: &Path,
        pairs: &[(&str, &str)],
    ) -> impl FnMut(&Path, &Path) -> bool + 'static {
        let pairs: Vec<(PathBuf, PathBuf)> = pairs
            .iter()
            .map(|(stored, spelling)| (root.join(stored), root.join(spelling)))
            .collect();
        move |stored, spelling| pairs.iter().any(|(a, b)| a == stored && b == spelling)
    }

    fn alias_application(root: &Path, writes: &[Write], pairs: &[(&str, &str)]) -> Application {
        let application =
            folding_case(spellings(root, pairs), || prepare_application(root, writes)).unwrap();
        let aliases: BTreeMap<String, String> = pairs
            .iter()
            .map(|&(stored, spelling)| (stored.to_owned(), spelling.to_owned()))
            .collect();
        assert_eq!(application.aliases, aliases);
        application
    }

    fn changed_between(
        root: &Path,
        before: &[(PathBuf, Vec<u8>)],
        after: &[(PathBuf, Vec<u8>)],
    ) -> Vec<String> {
        let mut changed: Vec<String> = before
            .iter()
            .filter(|entry| !after.contains(entry))
            .chain(after.iter().filter(|entry| !before.contains(entry)))
            .map(|(path, _)| {
                path.strip_prefix(root)
                    .unwrap()
                    .to_str()
                    .unwrap()
                    .to_owned()
            })
            .collect();
        changed.sort();
        changed.dedup();
        changed
    }

    #[test]
    fn incoming_changes_remove_aliases_first_and_manifests_last() {
        let trial = Trial::new();
        let root = &trial.root;
        create_tide_line(root);
        create_project(root, "Low Tide", LOW, "First Draft.tir", FIRST, FIRST_COPY).unwrap();
        fs::write(root.join("dictionary.txt"), "Brann\n").unwrap();
        let writes = [
            sync_write("Low Tide/project.json", Some(LOW), Some(TIDE)),
            sync_write("Tide Line/project.json", Some(TIDE), None),
            sync_write("salt line/project.json", None, Some(CASE_FINAL)),
            sync_write("Tide Line/drafts/First Draft.tir", Some(REWRITE), None),
            sync_write("dictionary.txt", Some("Brann\n"), Some("Brann\nAoife\n")),
            sync_write(
                "Low Tide/drafts/First Draft.tir",
                Some(FIRST),
                Some(REWRITE),
            ),
            sync_write("salt line/drafts/first draft.tir", None, Some(REWRITE)),
            sync_write("Salt Line/drafts/First Draft.tir", Some(FIRST), None),
            sync_write("Salt Line/project.json", Some(SALT), None),
            sync_write(
                "Tide Line/drafts/First Draft.fountain",
                Some(REWRITE_COPY),
                None,
            ),
            sync_write(
                "Salt Line/drafts/First Draft.fountain",
                Some(FIRST_COPY),
                None,
            ),
            sync_write(
                "salt line/drafts/first draft.fountain",
                None,
                Some(REWRITE_COPY),
            ),
        ];
        let application = alias_application(root, &writes, &[("Salt Line", "salt line")]);
        let steps = Rc::new(RefCell::new(Vec::new()));
        let watch = {
            let (library, steps) = (root.to_path_buf(), Rc::clone(&steps));
            let mut seen = snapshot(root);
            move || {
                let now = snapshot(&library);
                steps
                    .borrow_mut()
                    .push(changed_between(&library, &seen, &now));
                seen = now;
                Ok(())
            }
        };
        after_each_write(watch, || apply_application(root, &writes, &application)).unwrap();
        assert_eq!(
            steps.take(),
            [
                vec!["Salt Line/project.json"],
                vec!["Salt Line/drafts/First Draft.tir"],
                vec!["Salt Line/drafts/First Draft.fountain"],
                vec![
                    "Salt Line",
                    "Salt Line/drafts",
                    "salt line",
                    "salt line/drafts",
                    "salt line/drafts/first draft.tir",
                ],
                vec!["salt line/drafts/first draft.fountain"],
                vec!["dictionary.txt"],
                vec!["Low Tide/drafts/First Draft.tir"],
                vec!["Low Tide/project.json"],
                vec!["salt line/project.json"],
                vec!["Tide Line/drafts/First Draft.tir"],
                vec!["Tide Line/drafts/First Draft.fountain"],
                vec!["Tide Line/project.json"],
            ]
        );
        assert_eq!(trial.names(""), ["Low Tide", "dictionary.txt", "salt line"]);
    }

    #[test]
    fn incoming_draft_case_alias_keeps_the_new_spelling_and_edited_bytes() {
        let trial = Trial::new();
        let root = &trial.root;
        let from = "Salt Line/drafts/First Draft.tir";
        let to = "Salt Line/drafts/first draft.tir";
        let from_copy = "Salt Line/drafts/First Draft.fountain";
        let to_copy = "Salt Line/drafts/first draft.fountain";
        let writes = [
            sync_write(from, Some(FIRST), None),
            sync_write(to, None, Some(REWRITE)),
            sync_write(from_copy, Some(FIRST_COPY), None),
            sync_write(to_copy, None, Some(REWRITE_COPY)),
            sync_write("Salt Line/project.json", Some(SALT), Some(CASE_FINAL)),
        ];
        let application = alias_application(root, &writes, &[(from, to), (from_copy, to_copy)]);
        let interrupted =
            stopping_after_write(1, || apply_application(root, &writes, &application));
        assert!(interrupted.is_err());
        let journal = serde_json::to_vec(&application).unwrap();
        let application = serde_json::from_slice(&journal).unwrap();
        apply_application(root, &writes, &application).unwrap();
        apply_application(root, &writes, &application).unwrap();
        assert_eq!(
            trial.names("Salt Line/drafts"),
            ["first draft.fountain", "first draft.tir"]
        );
        assert_eq!(fs::read_to_string(root.join(to)).unwrap(), REWRITE);
        assert_eq!(
            fs::read_to_string(root.join(to_copy)).unwrap(),
            REWRITE_COPY
        );
        assert_eq!(
            fs::read_to_string(root.join("Salt Line/project.json")).unwrap(),
            CASE_FINAL
        );
    }

    #[test]
    fn incoming_project_case_alias_resumes_a_retirement_and_protects_unrelated_entries() {
        let trial = Trial::new();
        let root = &trial.root;
        let from = "Salt Line/project.json";
        let to = "salt line/project.json";
        let writes = [
            sync_write(from, Some(SALT), None),
            sync_write("Salt Line/drafts/First Draft.tir", Some(FIRST), None),
            sync_write(
                "Salt Line/drafts/First Draft.fountain",
                Some(FIRST_COPY),
                None,
            ),
            sync_write(to, None, Some(CASE_FINAL)),
            sync_write("salt line/drafts/first draft.tir", None, Some(REWRITE)),
            sync_write(
                "salt line/drafts/first draft.fountain",
                None,
                Some(REWRITE_COPY),
            ),
        ];
        let application = alias_application(root, &writes, &[("Salt Line", "salt line")]);
        let unrelated = root.join("Salt Line/drafts/notes.txt");
        fs::write(&unrelated, "The writer's notes").unwrap();
        assert!(matches!(
            apply_application(root, &writes, &application),
            Err(Error::Taken(_))
        ));
        assert_eq!(
            fs::read_to_string(&unrelated).unwrap(),
            "The writer's notes"
        );
        assert_eq!(fs::read_to_string(root.join(from)).unwrap(), SALT);
        fs::remove_file(unrelated).unwrap();
        fs::rename(root.join(from), root.join(retiring_path(from, 0))).unwrap();
        apply_application(root, &writes, &application).unwrap();
        apply_application(root, &writes, &application).unwrap();
        assert_eq!(trial.names(""), ["salt line"]);
        assert_eq!(
            trial.names("salt line/drafts"),
            ["first draft.fountain", "first draft.tir"]
        );
        assert_eq!(fs::read_to_string(root.join(to)).unwrap(), CASE_FINAL);
        assert_eq!(
            fs::read_to_string(root.join("salt line/drafts/first draft.tir")).unwrap(),
            REWRITE
        );
    }

    #[test]
    fn an_incoming_removal_puts_back_a_file_changed_after_the_check() {
        let trial = Trial::new();
        let root = &trial.root;
        let copy = "Salt Line/drafts/First Draft.fountain";
        let writes = [
            sync_write("Salt Line/drafts/Second.tir", None, Some(REWRITE)),
            sync_write(copy, Some(FIRST_COPY), None),
        ];
        let application = prepare_application(root, &writes).unwrap();
        let edited = root.join(copy);
        let error = racing(
            move |path| {
                if path == edited {
                    fs::write(path, "edited").unwrap();
                }
            },
            || apply_application(root, &writes, &application),
        )
        .unwrap_err();
        assert!(matches!(error, Error::Changed(_)), "{error}");
        assert_eq!(
            error.to_string(),
            "“Salt Line/drafts/First Draft.fountain” changed on disk while Tir was bringing in \
             changes, so Tir stopped there."
        );
        assert_eq!(trial.read(copy), "edited");
        assert_eq!(
            trial.names("Salt Line/drafts"),
            ["First Draft.fountain", "First Draft.tir", "Second.tir"]
        );
    }

    #[test]
    fn an_incoming_removal_that_cannot_put_back_a_changed_file_leaves_it_set_aside() {
        let trial = Trial::new();
        let root = &trial.root;
        let copy = "Salt Line/drafts/First Draft.fountain";
        let writes = [
            sync_write("Salt Line/drafts/Second.tir", None, Some(REWRITE)),
            sync_write(copy, Some(FIRST_COPY), None),
        ];
        let application = prepare_application(root, &writes).unwrap();
        let (put_back, edited) = (root.join(copy), root.join(copy));
        let error = refusing_renames(
            move |_, to| to == put_back,
            || {
                racing(
                    move |path| {
                        if path == edited {
                            fs::write(path, "edited").unwrap();
                        }
                    },
                    || apply_application(root, &writes, &application),
                )
            },
        )
        .unwrap_err();
        assert_eq!(
            error.to_string(),
            "“Salt Line/drafts/First Draft.fountain” changed on disk while Tir was bringing in \
             changes, and Tir could not put it back: it is kept as the hidden file \
             “Salt Line/drafts/.tir-inbound-1.tmp” (Permission denied (os error 13))."
        );
        assert_eq!(trial.read(&retiring_path(copy, 1)), "edited");
        assert_eq!(
            trial.names("Salt Line/drafts"),
            [".tir-inbound-1.tmp", "First Draft.tir", "Second.tir"]
        );
    }

    #[test]
    fn a_replay_syncs_the_folder_of_a_file_the_stopped_run_removed() {
        let trial = Trial::new();
        let root = &trial.root;
        let writes = [sync_write(
            "Salt Line/drafts/First Draft.fountain",
            Some(FIRST_COPY),
            None,
        )];
        let application = prepare_application(root, &writes).unwrap();
        let folder = root.join("Salt Line/drafts");
        let synced_after_removing = folder.clone();
        let mut syncs = 0;
        let stopped = failing_syncs(
            move |dir| {
                syncs += usize::from(dir == synced_after_removing);
                dir == synced_after_removing && syncs == 2
            },
            || apply_application(root, &writes, &application),
        );
        assert!(matches!(stopped, Err(Error::Io(_))), "{stopped:?}");
        assert_eq!(trial.names("Salt Line/drafts"), ["First Draft.tir"]);
        let replay = failing_syncs(
            move |dir| dir == folder,
            || apply_application(root, &writes, &application),
        );
        assert!(matches!(replay, Err(Error::Io(_))), "{replay:?}");
    }

    #[test]
    fn a_replay_finishes_when_the_removals_took_their_folders() {
        let trial = Trial::new();
        let root = &trial.root;
        create_tide_line(root);
        let writes = [
            sync_write("Tide Line/project.json", Some(TIDE), None),
            sync_write("Tide Line/drafts/First Draft.tir", Some(REWRITE), None),
            sync_write(
                "Tide Line/drafts/First Draft.fountain",
                Some(REWRITE_COPY),
                None,
            ),
        ];
        let application = prepare_application(root, &writes).unwrap();
        apply_application(root, &writes, &application).unwrap();
        apply_application(root, &writes, &application).unwrap();
        assert_eq!(trial.names(""), ["Salt Line"]);
    }

    #[test]
    fn a_replay_syncs_the_folder_of_a_file_the_stopped_run_wrote() {
        let trial = Trial::new();
        let root = &trial.root;
        let created = "Salt Line/drafts/Second.tir";
        let writes = [sync_write(created, None, Some(REWRITE))];
        let application = prepare_application(root, &writes).unwrap();
        for run in ["stopped", "replay"] {
            let unsynced = root.join("Salt Line/drafts");
            let result = failing_syncs(
                move |dir| dir == unsynced,
                || apply_application(root, &writes, &application),
            );
            assert!(matches!(result, Err(Error::Io(_))), "{run}: {result:?}");
            assert_eq!(trial.read(created), REWRITE);
        }
    }

    #[test]
    fn a_replay_syncs_the_folder_above_one_the_stopped_run_made() {
        let trial = Trial::new();
        let root = &trial.root;
        let writes = [sync_write("Tide Line/project.json", None, Some(TIDE))];
        let application = prepare_application(root, &writes).unwrap();
        for run in ["stopped", "replay"] {
            let library = root.clone();
            let result = failing_syncs(
                move |dir| dir == library,
                || apply_application(root, &writes, &application),
            );
            assert!(matches!(result, Err(Error::Io(_))), "{run}: {result:?}");
        }
    }

    #[test]
    fn an_incoming_spelling_of_a_stored_draft_is_its_alias_only_when_the_stored_one_goes() {
        let trial = Trial::new();
        let root = &trial.root;
        let stored = "Salt Line/drafts/First Draft.tir";
        let spelling = "Salt Line/drafts/first draft.tir";
        let renamed = [
            sync_write(stored, Some(FIRST), None),
            sync_write(spelling, None, Some(REWRITE)),
        ];
        let added = [sync_write(spelling, None, Some(REWRITE))];
        let (application, refused) = folding_case(spellings(root, &[(stored, spelling)]), || {
            (
                prepare_application(root, &renamed),
                prepare_application(root, &added),
            )
        });
        assert_eq!(
            application.unwrap().aliases,
            BTreeMap::from([(stored.to_owned(), spelling.to_owned())])
        );
        let refused = refused.unwrap_err();
        assert!(matches!(refused, Error::Taken(_)), "{refused}");
        assert_eq!(
            refused.to_string(),
            "“first draft.tir” is already in the library."
        );
    }

    #[test]
    fn a_spelling_of_a_stored_name_not_found_before_writing_is_refused() {
        let trial = Trial::new();
        let root = &trial.root;
        let stored = "Salt Line/drafts/First Draft.tir";
        let spelling = "Salt Line/drafts/first draft.tir";
        fs::remove_file(root.join(stored)).unwrap();
        let writes = [sync_write(spelling, None, Some(REWRITE))];
        let application = prepare_application(root, &writes).unwrap();
        fs::write(root.join(stored), FIRST).unwrap();
        let before = snapshot(root);
        let refused = folding_case(spellings(root, &[(stored, spelling)]), || {
            apply_application(root, &writes, &application)
        })
        .unwrap_err();
        assert!(matches!(refused, Error::Taken(_)), "{refused}");
        assert_eq!(
            refused.to_string(),
            "“first draft.tir” is already in the library."
        );
        assert_eq!(snapshot(root), before);
    }

    #[test]
    fn an_incoming_name_that_spells_two_stored_ones_is_refused() {
        let trial = Trial::new();
        let root = &trial.root;
        let draft = "Salt Line/drafts/First Draft.tir";
        let copy = "Salt Line/drafts/First Draft.fountain";
        let spelling = "Salt Line/drafts/first draft.tir";
        let writes = [
            sync_write(draft, Some(FIRST), None),
            sync_write(copy, Some(FIRST_COPY), None),
            sync_write(spelling, None, Some(REWRITE)),
        ];
        let refused = folding_case(
            spellings(root, &[(draft, spelling), (copy, spelling)]),
            || prepare_application(root, &writes),
        )
        .unwrap_err();
        assert!(matches!(refused, Error::Taken(_)), "{refused}");
        assert_eq!(
            refused.to_string(),
            "“first draft.tir” is already in the library."
        );
    }

    #[test]
    fn an_incoming_removal_sets_the_file_aside_under_a_name_recovery_recognises() {
        assert_eq!(
            retiring_path("Salt Line/drafts/First Draft.tir", 2),
            "Salt Line/drafts/.tir-inbound-2.tmp"
        );
        assert_eq!(retiring_path("dictionary.txt", 0), ".tir-inbound-0.tmp");
    }
}
