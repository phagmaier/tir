pub(crate) mod commands;
mod dictionary;
mod draft;
#[cfg(test)]
mod fixtures;
pub(crate) mod listing;
pub(crate) mod names;
mod project;

use crate::files;
use crate::git::DraftDates;
use names::{entry, is_backup_path, real_dir, regular_file};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::hash::{DefaultHasher, Hasher};
use std::io;
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};

const PROJECT: &str = "project.json";
const DRAFTS: &str = "drafts";
const DRAFT: &str = ".tir";
const COPY: &str = ".fountain";

pub(crate) struct Library {
    root: Result<PathBuf, String>,
    held: OnceLock<Folder>,
    configured: Option<String>,
    busy: Arc<Mutex<()>>,
    known: Mutex<HashMap<(String, String), u64>>,
    draft_dates: Mutex<DraftDates>,
}

impl Library {
    pub(crate) fn new(root: Option<PathBuf>, configured: Option<String>) -> Self {
        Library {
            root: root
                .ok_or_else(|| "Tir could not find the home folder, where the library is.".into()),
            held: OnceLock::new(),
            configured,
            busy: Arc::default(),
            known: Mutex::default(),
            draft_dates: Mutex::default(),
        }
    }

    pub(crate) fn root(&self) -> Result<&Path, &str> {
        self.root.as_deref().map_err(String::as_str)
    }

    pub(crate) fn hold(&self, folder: Folder) {
        let _ = self.held.set(folder);
    }

    pub(crate) fn busy(&self) -> Arc<Mutex<()>> {
        self.busy.clone()
    }

    pub(crate) fn configured(&self) -> Option<&str> {
        self.configured.as_deref()
    }

    pub(crate) fn finish_commands(&self) {
        drop(self.busy.lock());
    }

    fn known(&self) -> MutexGuard<'_, HashMap<(String, String), u64>> {
        self.known
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn holds(&self, folder: &str, draft: &str) -> Option<u64> {
        self.known()
            .get(&(folder.to_owned(), draft.to_owned()))
            .copied()
    }

    fn saw(&self, folder: &str, draft: &str, text: &str) {
        self.known().insert(
            (folder.to_owned(), draft.to_owned()),
            fingerprint(text.as_bytes()),
        );
    }

    fn moved(&self, folder: &str, draft: &str, to: &str) {
        let mut known = self.known();
        if let Some(text) = known.remove(&(folder.to_owned(), draft.to_owned())) {
            known.insert((folder.to_owned(), to.to_owned()), text);
        }
    }

    fn forget(&self, folder: &str, draft: &str) {
        self.known().remove(&(folder.to_owned(), draft.to_owned()));
    }

    fn moved_project(&self, folder: &str, to: Option<&str>) {
        let mut known = self.known();
        let drafts: Vec<_> = known
            .keys()
            .filter(|(project, _)| project == folder)
            .cloned()
            .collect();
        for key in drafts {
            if let Some(text) = known.remove(&key)
                && let Some(to) = to
            {
                known.insert((to.to_owned(), key.1), text);
            }
        }
    }
}

fn fingerprint(text: &[u8]) -> u64 {
    let mut hasher = DefaultHasher::new();
    hasher.write(text);
    hasher.finish()
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Folder {
    device: u64,
    inode: u64,
}

impl Folder {
    pub(crate) fn of(metadata: &fs::Metadata) -> Self {
        Folder {
            device: metadata.dev(),
            inode: metadata.ino(),
        }
    }
}

pub(crate) fn still_held(root: &Path, held: Folder) -> io::Result<()> {
    if fs::metadata(root).is_ok_and(|now| Folder::of(&now) == held) {
        return Ok(());
    }
    Err(io::Error::other(Changed(format!(
        "The library folder {} is not the one Tir opened: it was moved, replaced or deleted \
         while Tir was open. Tir will not read or write it until you close Tir and open it again.",
        root.display()
    ))))
}

pub(crate) fn root(
    configured: Option<&str>,
    home: Option<&Path>,
    sandbox: Option<&Path>,
) -> Option<PathBuf> {
    let named = configured.and_then(|path| {
        let path = match path.strip_prefix('~') {
            Some("") => home?.to_path_buf(),
            Some(rest) => home?.join(rest.strip_prefix('/')?),
            None => PathBuf::from(path),
        };
        path.is_absolute().then_some(path)
    });
    named.or_else(|| Some(sandbox.or(home)?.join("Screenplays")))
}

pub(crate) fn shown(root: &Path, home: Option<&Path>) -> String {
    match home.and_then(|home| root.strip_prefix(home).ok()) {
        Some(rest) if rest.as_os_str().is_empty() => "~".into(),
        Some(rest) => format!("~/{}", rest.display()),
        None => root.display().to_string(),
    }
}

#[derive(Debug)]
struct Changed(String);

impl std::fmt::Display for Changed {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for Changed {}

fn changed(error: &io::Error) -> bool {
    error.get_ref().is_some_and(|inner| inner.is::<Changed>())
}

fn refused(message: String) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidInput, message)
}

fn taken(path: &Path, error: io::Error) -> io::Error {
    if error.kind() != io::ErrorKind::AlreadyExists {
        return error;
    }
    io::Error::new(
        io::ErrorKind::AlreadyExists,
        format!("“{}” is already in the library.", files::shown_name(path)),
    )
}

pub(crate) fn make_library(root: &Path) -> io::Result<()> {
    let mut missing = Vec::new();
    let mut dir = root;
    while fs::symlink_metadata(dir).is_err() {
        missing.push(dir);
        match dir.parent() {
            Some(parent) => dir = parent,
            None => break,
        }
    }
    fs::create_dir_all(root)?;
    for dir in missing.into_iter().rev() {
        if let Some(parent) = dir.parent() {
            files::sync_dir(parent)?;
        }
    }
    Ok(())
}

pub(crate) struct Write {
    pub(crate) path: String,
    pub(crate) was: Option<Vec<u8>>,
    pub(crate) bytes: Option<Vec<u8>>,
}

#[derive(Debug, Default, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Application {
    aliases: BTreeMap<String, String>,
}

enum DiskSpelling {
    Missing,
    Exact(PathBuf),
    Alias { requested: String, stored: String },
}

struct DiskNames<'a> {
    root: &'a Path,
    names: HashMap<PathBuf, HashSet<std::ffi::OsString>>,
}

impl<'a> DiskNames<'a> {
    fn new(root: &'a Path) -> Self {
        Self {
            root,
            names: HashMap::new(),
        }
    }

    fn locate(&mut self, path: &str) -> io::Result<DiskSpelling> {
        let mut parent = self.root.to_owned();
        let mut parts = path.split('/').peekable();
        while let Some(part) = parts.next() {
            let wanted = parent.join(part);
            let metadata = match fs::symlink_metadata(&wanted) {
                Ok(metadata) => metadata,
                Err(error) if error.kind() == io::ErrorKind::NotFound => {
                    return Ok(DiskSpelling::Missing);
                }
                Err(error) => return Err(error),
            };
            if !self.names.contains_key(&parent) {
                let names = fs::read_dir(&parent)?
                    .map(|entry| entry.map(|entry| entry.file_name()))
                    .collect::<io::Result<_>>()?;
                self.names.insert(parent.clone(), names);
            }
            let names = &self.names[&parent];
            if !names.contains(std::ffi::OsStr::new(part)) {
                let identity = (metadata.dev(), metadata.ino());
                let mut found = None;
                for name in names {
                    let other = parent.join(name);
                    let meta = fs::symlink_metadata(&other)?;
                    if (meta.dev(), meta.ino()) == identity && found.replace(other).is_some() {
                        return Err(taken(&wanted, io::ErrorKind::AlreadyExists.into()));
                    }
                }
                let relative = |file: &Path| {
                    file.strip_prefix(self.root)
                        .ok()
                        .and_then(Path::to_str)
                        .map(str::to_owned)
                        .ok_or_else(|| taken(&wanted, io::ErrorKind::AlreadyExists.into()))
                };
                return Ok(DiskSpelling::Alias {
                    requested: relative(&wanted)?,
                    stored: relative(
                        &found
                            .ok_or_else(|| taken(&wanted, io::ErrorKind::AlreadyExists.into()))?,
                    )?,
                });
            }
            if parts.peek().is_some() && !metadata.is_dir() {
                return Err(taken(&wanted, io::ErrorKind::AlreadyExists.into()));
            }
            parent = wanted;
        }
        Ok(DiskSpelling::Exact(parent))
    }

    fn exact(&mut self, path: &str, application: &Application) -> io::Result<Option<PathBuf>> {
        match self.locate(path)? {
            DiskSpelling::Exact(file) => Ok(Some(file)),
            DiskSpelling::Missing => Ok(None),
            DiskSpelling::Alias { requested, stored }
                if application.aliases.get(&requested) == Some(&stored)
                    || application.aliases.get(&stored) == Some(&requested) =>
            {
                Ok(None)
            }
            DiskSpelling::Alias { requested, .. } => Err(taken(
                &self.root.join(requested),
                io::ErrorKind::AlreadyExists.into(),
            )),
        }
    }
}

fn incoming_paths(writes: &[Write]) -> io::Result<BTreeMap<&str, (usize, &Write)>> {
    let mut paths = BTreeMap::new();
    for (n, write) in writes.iter().enumerate() {
        if write.path != ".gitignore" && !is_backup_path(&write.path) {
            return Err(refused(format!("“{}” is not a Tir file.", write.path)));
        }
        if paths.insert(write.path.as_str(), (n, write)).is_some() {
            return Err(refused(format!(
                "“{}” is written more than once.",
                write.path
            )));
        }
    }
    Ok(paths)
}

pub(crate) fn prepare_application(root: &Path, writes: &[Write]) -> io::Result<Application> {
    let paths = incoming_paths(writes)?;
    let mut disk = DiskNames::new(root);
    let mut application = Application::default();
    for write in writes {
        if write.was.is_none()
            && write.bytes.is_some()
            && let DiskSpelling::Alias { requested, stored } = disk.locate(&write.path)?
            && let Some(other) = application.aliases.insert(stored, requested.clone())
            && other != requested
        {
            return Err(taken(
                &root.join(requested),
                io::ErrorKind::AlreadyExists.into(),
            ));
        }
    }
    check_application(&mut disk, writes, &paths, &application, true)?;
    Ok(application)
}

fn retiring_name(n: usize) -> String {
    format!(".tir-inbound-{n}.tmp")
}

fn retiring_path(path: &str, n: usize) -> String {
    match path.rsplit_once('/') {
        Some((dir, _)) => format!("{dir}/{}", retiring_name(n)),
        None => retiring_name(n),
    }
}

fn project_write(path: &str) -> bool {
    path.ends_with("/project.json")
}

fn alias_removal(application: &Application, path: &str) -> bool {
    application.aliases.contains_key(path)
        || path
            .split_once('/')
            .is_some_and(|(project, _)| application.aliases.contains_key(project))
}

fn check_application(
    disk: &mut DiskNames<'_>,
    writes: &[Write],
    paths: &BTreeMap<&str, (usize, &Write)>,
    application: &Application,
    fresh: bool,
) -> io::Result<Vec<bool>> {
    for (from, to) in &application.aliases {
        let project = !from.contains('/') && !to.contains('/');
        let draft = from
            .rsplit_once('/')
            .zip(to.rsplit_once('/'))
            .is_some_and(|((a, _), (b, _))| a == b && a.ends_with("/drafts"));
        let from_file = if project {
            format!("{from}/{PROJECT}")
        } else {
            from.clone()
        };
        let to_file = if project {
            format!("{to}/{PROJECT}")
        } else {
            to.clone()
        };
        let deletion = |path: &str| {
            paths
                .get(path)
                .is_some_and(|(_, write)| write.was.is_some() && write.bytes.is_none())
        };
        if from == to
            || !(project || draft)
            || !deletion(&from_file)
            || !paths
                .get(to_file.as_str())
                .is_some_and(|(_, write)| write.was.is_none() && write.bytes.is_some())
        {
            return Err(taken(
                &disk.root.join(to),
                io::ErrorKind::AlreadyExists.into(),
            ));
        }
        if project && let Some(folder) = disk.exact(from, application)? {
            let mut dirs = vec![folder];
            while let Some(dir) = dirs.pop() {
                for item in fs::read_dir(dir)? {
                    let item = item?;
                    let path = item.path();
                    let name = item.file_name();
                    if name == DRAFTS
                        && path.parent() == Some(disk.root.join(from).as_path())
                        && item.file_type()?.is_dir()
                    {
                        dirs.push(path);
                        continue;
                    }
                    let relative = path.strip_prefix(disk.root).ok().and_then(Path::to_str);
                    let planned = relative.is_some_and(deletion);
                    let retiring = !fresh
                        && name.to_str().is_some_and(|name| {
                            name.strip_prefix(".tir-inbound-")
                                .and_then(|n| n.strip_suffix(".tmp"))
                                .and_then(|n| n.parse::<usize>().ok())
                                .and_then(|n| writes.get(n).map(|write| (n, write)))
                                .is_some_and(|(n, write)| {
                                    deletion(&write.path)
                                        && relative == Some(retiring_path(&write.path, n).as_str())
                                })
                        });
                    if !planned && !retiring {
                        return Err(taken(&path, io::ErrorKind::AlreadyExists.into()));
                    }
                }
            }
        }
    }
    let mut pending = Vec::with_capacity(writes.len());
    for (n, write) in writes.iter().enumerate() {
        let read = |path: Option<PathBuf>| -> io::Result<Option<Vec<u8>>> {
            path.map(|file| fs::read(regular_file(&file)?)).transpose()
        };
        let current = read(disk.exact(&write.path, application)?)?;
        let mut needed = current != write.bytes;
        if (fresh || needed) && current != write.was {
            if write.was.is_none() {
                return Err(taken(
                    &disk.root.join(&write.path),
                    io::ErrorKind::AlreadyExists.into(),
                ));
            }
            return Err(changed_on_disk(&write.path));
        }
        if write.bytes.is_none() && write.was.is_some() {
            let aside = retiring_path(&write.path, n);
            if let Some(file) = disk.exact(&aside, application)? {
                if fresh || current.is_some() || read(Some(file.clone()))? != write.was {
                    return Err(taken(&file, io::ErrorKind::AlreadyExists.into()));
                }
                needed = true;
            }
        }
        pending.push(needed);
    }
    Ok(pending)
}

pub(crate) fn apply_application(
    root: &Path,
    writes: &[Write],
    application: &Application,
    mut after: impl FnMut(usize) -> io::Result<()>,
) -> io::Result<()> {
    let paths = incoming_paths(writes)?;
    let mut disk = DiskNames::new(root);
    let pending = check_application(&mut disk, writes, &paths, application, false)?;
    let mut phase = [
        Vec::new(),
        Vec::new(),
        Vec::new(),
        Vec::new(),
        Vec::new(),
        Vec::new(),
        Vec::new(),
    ];
    let mut emptied = Vec::new();
    for (n, write) in writes.iter().enumerate() {
        let project = project_write(&write.path);
        let file = root.join(&write.path);
        if let Some(parent) = file.parent()
            && !alias_removal(application, &write.path)
        {
            if write.bytes.is_none() {
                emptied.push(parent.to_owned());
            }
            if !pending[n] && disk.exact(&write.path, application)?.is_some() {
                files::sync_dir(parent)?;
            }
        }
        if !pending[n] {
            continue;
        }
        let order = match (&write.bytes, &write.was) {
            (None, _) if alias_removal(application, &write.path) => usize::from(!project),
            (Some(_), _) if project => 4,
            (Some(_), None) => 2,
            (Some(_), Some(_)) => 3,
            (None, _) if !project => 5,
            (None, _) => 6,
        };
        phase[order].push(n);
    }
    let mut done = 0;
    for (order, phase) in phase.into_iter().enumerate() {
        if order == 2 {
            let mut disk = DiskNames::new(root);
            for from in application
                .aliases
                .keys()
                .filter(|from| !from.contains('/'))
            {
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
        }
        for n in phase {
            let write = &writes[n];
            match (&write.bytes, &write.was) {
                (Some(bytes), None) => {
                    let file = place(root, &write.path)?;
                    files::create_new(&file, bytes).map_err(|error| taken(&file, error))?;
                }
                (Some(bytes), Some(was)) => {
                    let file = place(root, &write.path)?;
                    files::replace_if(
                        regular_file(&file)?,
                        bytes,
                        |held| held == was.as_slice(),
                        || changed_on_disk(&write.path),
                    )?;
                }
                (None, Some(was)) => retire(root, &write.path, n, was)?,
                (None, None) => continue,
            }
            done += 1;
            after(done)?;
        }
    }
    emptied.sort_unstable();
    emptied.dedup();
    for dir in emptied.iter().rev() {
        let mut dir = dir.as_path();
        while dir != root {
            match fs::remove_dir(dir) {
                Ok(()) => {}
                Err(error) if error.kind() == io::ErrorKind::NotFound => {}
                Err(error)
                    if matches!(
                        error.kind(),
                        io::ErrorKind::DirectoryNotEmpty | io::ErrorKind::AlreadyExists
                    ) =>
                {
                    break;
                }
                Err(error) => return Err(error),
            }
            let Some(parent) = dir.parent() else { break };
            if parent.is_dir() {
                files::sync_dir(parent)?;
            }
            dir = parent;
        }
    }
    Ok(())
}

fn retire(root: &Path, path: &str, n: usize, was: &[u8]) -> io::Result<()> {
    let file = root.join(path);
    let aside = file.with_file_name(retiring_name(n));
    let parent = file.parent().unwrap_or(root);
    match fs::symlink_metadata(&aside) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => {
            files::move_new(&file, &aside)?;
            files::sync_dir(parent)?;
        }
        Err(error) => return Err(error),
        Ok(_) => {}
    }
    if !files::held(&aside, |bytes| bytes == was)? {
        files::move_new(&aside, &file)?;
        files::sync_dir(parent)?;
        return Err(changed_on_disk(path));
    }
    fs::remove_file(&aside)?;
    files::sync_dir(parent)
}

fn place(root: &Path, path: &str) -> io::Result<PathBuf> {
    let mut dir = root.to_owned();
    let mut parts: Vec<&str> = path.split('/').collect();
    let name = parts.pop().unwrap_or_default();
    for part in parts {
        dir.push(entry(part)?);
        match fs::create_dir(&dir) {
            Ok(()) => files::sync_dir(dir.parent().unwrap_or(root))?,
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {
                real_dir(dir.clone())?;
            }
            Err(error) => return Err(error),
        }
    }
    Ok(dir.join(name))
}

fn changed_on_disk(path: &str) -> io::Error {
    io::Error::other(Changed(format!(
        "“{path}” changed on disk while Tir was bringing in changes, so Tir stopped there."
    )))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::library::fixtures::*;
    use std::os::unix::fs::symlink;

    #[test]
    fn finds_the_library() {
        let home = Path::new("/home/you");
        let sandbox = Path::new("/tmp/tir-trial");
        assert_eq!(
            root(None, Some(home), None),
            Some(PathBuf::from("/home/you/Screenplays"))
        );
        assert_eq!(
            root(None, Some(home), Some(sandbox)),
            Some(PathBuf::from("/tmp/tir-trial/Screenplays"))
        );
        assert_eq!(
            root(Some("/srv/scripts"), Some(home), Some(sandbox)),
            Some(PathBuf::from("/srv/scripts"))
        );
        assert_eq!(
            root(Some("~/Scripts/Tir"), Some(home), None),
            Some(PathBuf::from("/home/you/Scripts/Tir"))
        );
        assert_eq!(
            root(Some("~"), Some(home), None),
            Some(PathBuf::from("/home/you"))
        );
        for unplaceable in ["Scripts", "", "~other/Scripts", "./Scripts"] {
            assert_eq!(
                root(Some(unplaceable), Some(home), None),
                Some(PathBuf::from("/home/you/Screenplays")),
                "{unplaceable}"
            );
        }
        assert_eq!(
            root(Some("~/Scripts"), None, Some(sandbox)),
            Some(PathBuf::from("/tmp/tir-trial/Screenplays"))
        );
        assert_eq!(root(None, None, None), None);
    }

    #[test]
    fn shows_the_library_from_the_home_folder() {
        let home = Path::new("/home/you");
        let shown_in = |root: &str, home| shown(Path::new(root), home);
        assert_eq!(
            shown_in("/home/you/Screenplays", Some(home)),
            "~/Screenplays"
        );
        assert_eq!(
            shown_in("/home/you/Scripts/Tir", Some(home)),
            "~/Scripts/Tir"
        );
        assert_eq!(shown_in("/home/you", Some(home)), "~");
        assert_eq!(
            shown_in("/home/young/Screenplays", Some(home)),
            "/home/young/Screenplays"
        );
        assert_eq!(
            shown_in("/tmp/tir-trial/Screenplays", Some(home)),
            "/tmp/tir-trial/Screenplays"
        );
        assert_eq!(
            shown_in("/home/you/Screenplays", None),
            "/home/you/Screenplays"
        );
    }

    #[test]
    fn refuses_a_library_folder_put_in_place_of_the_one_tir_holds() {
        let trial = Trial::new();
        let held = Folder::of(&fs::metadata(&trial.root).unwrap());
        still_held(&trial.root, held).unwrap();
        let aside = trial.dir.0.join("Screenplays.old");
        fs::rename(&trial.root, &aside).unwrap();
        fs::create_dir(&trial.root).unwrap();
        let error = still_held(&trial.root, held).unwrap_err();
        assert!(changed(&error), "{error}");
        fs::remove_dir(&trial.root).unwrap();
        assert!(changed(&still_held(&trial.root, held).unwrap_err()));
    }

    #[test]
    fn the_library_reached_through_a_link_is_the_folder_tir_holds() {
        let trial = Trial::new();
        let held = Folder::of(&fs::metadata(&trial.root).unwrap());
        let aside = trial.dir.0.join("Screenplays.old");
        fs::rename(&trial.root, &aside).unwrap();
        symlink(&aside, &trial.root).unwrap();
        still_held(&trial.root, held).unwrap();
    }

    #[test]
    fn remembers_what_each_draft_held_as_drafts_and_projects_move() {
        let library = Library::new(None, None);
        library.saw("Salt Line", "First Draft.tir", FIRST);
        library.saw("Salt Line", "Rewrite.tir", REWRITE);
        library.saw("Low Tide", "First Draft.tir", REWRITE);
        let first = Some(fingerprint(FIRST.as_bytes()));
        let rewrite = Some(fingerprint(REWRITE.as_bytes()));
        assert_eq!(library.holds("Salt Line", "First Draft.tir"), first);
        assert_eq!(library.holds("Salt Line", "Gone.tir"), None);
        library.moved("Salt Line", "Rewrite.tir", "Second.tir");
        assert_eq!(library.holds("Salt Line", "Rewrite.tir"), None);
        assert_eq!(library.holds("Salt Line", "Second.tir"), rewrite);
        library.moved_project("Salt Line", Some("Salt"));
        assert_eq!(library.holds("Salt Line", "First Draft.tir"), None);
        assert_eq!(library.holds("Salt", "First Draft.tir"), first);
        assert_eq!(library.holds("Salt", "Second.tir"), rewrite);
        assert_eq!(library.holds("Low Tide", "First Draft.tir"), rewrite);
        library.forget("Salt", "Second.tir");
        assert_eq!(library.holds("Salt", "Second.tir"), None);
        library.moved_project("Salt", None);
        assert_eq!(library.holds("Salt", "First Draft.tir"), None);
        assert_eq!(library.holds("Low Tide", "First Draft.tir"), rewrite);
    }

    fn sync_write(path: &str, was: Option<&str>, bytes: Option<&str>) -> Write {
        Write {
            path: path.into(),
            was: was.map(|text| text.as_bytes().to_vec()),
            bytes: bytes.map(|text| text.as_bytes().to_vec()),
        }
    }

    fn alias_application(root: &Path, writes: &[Write], pairs: &[(&str, &str)]) -> Application {
        let mut application = prepare_application(root, writes).unwrap();
        for &(from, to) in pairs {
            if root.join(to).exists() {
                assert_eq!(application.aliases.get(from).map(String::as_str), Some(to));
            } else {
                assert!(application.aliases.insert(from.into(), to.into()).is_none());
            }
        }
        application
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
        let interrupted = apply_application(root, &writes, &application, |done| {
            assert_eq!(done, 1);
            Err(io::Error::other("Stopped after retiring the old draft"))
        });
        assert!(interrupted.is_err());
        let journal = serde_json::to_vec(&application).unwrap();
        let application = serde_json::from_slice(&journal).unwrap();
        apply_application(root, &writes, &application, |_| Ok(())).unwrap();
        apply_application(root, &writes, &application, |_| Ok(())).unwrap();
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
        assert_eq!(
            apply_application(root, &writes, &application, |_| Ok(()))
                .unwrap_err()
                .kind(),
            io::ErrorKind::AlreadyExists
        );
        assert_eq!(
            fs::read_to_string(&unrelated).unwrap(),
            "The writer's notes"
        );
        assert_eq!(fs::read_to_string(root.join(from)).unwrap(), SALT);
        fs::remove_file(unrelated).unwrap();
        fs::rename(root.join(from), root.join(retiring_path(from, 0))).unwrap();
        apply_application(root, &writes, &application, |_| Ok(())).unwrap();
        apply_application(root, &writes, &application, |_| Ok(())).unwrap();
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
    fn an_incoming_removal_sets_the_file_aside_under_a_name_recovery_recognises() {
        assert_eq!(
            retiring_path("Salt Line/drafts/First Draft.tir", 2),
            "Salt Line/drafts/.tir-inbound-2.tmp"
        );
        assert_eq!(retiring_path("dictionary.txt", 0), ".tir-inbound-0.tmp");
    }
}
