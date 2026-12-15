use crate::error::Error;
use crate::files;
use crate::library::names::is_visible_entry;
use crate::paths::Paths;
use crate::{lock, reveal};
use percent_encoding::percent_decode_str;
use serde::Serialize;
use std::borrow::Cow;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::State;
use tauri::http::HeaderMap;
use tauri::ipc::{InvokeBody, Request};

const FOUNTAIN: &str = "fountain";
const FDX: &str = "fdx";
const PDF: &str = "pdf";
const PDF_NAME_HEADER: &str = "tir-name";

#[derive(Default)]
pub(crate) struct Exports(Mutex<Vec<PathBuf>>);

#[derive(Debug, PartialEq, Serialize)]
pub(crate) struct Exported {
    shown: String,
    id: usize,
}

#[tauri::command(async)]
pub(crate) fn export_fountain(
    paths: State<'_, Paths>,
    exports: State<'_, Exports>,
    name: String,
    text: String,
) -> Result<Exported, Error> {
    exports.write(&paths, &name, FOUNTAIN, text.as_bytes())
}

#[tauri::command(async)]
pub(crate) fn export_fdx(
    paths: State<'_, Paths>,
    exports: State<'_, Exports>,
    name: String,
    text: String,
) -> Result<Exported, Error> {
    exports.write(&paths, &name, FDX, text.as_bytes())
}

#[tauri::command(async)]
pub(crate) fn export_pdf(
    paths: State<'_, Paths>,
    exports: State<'_, Exports>,
    request: Request<'_>,
) -> Result<Exported, Error> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err(Error::Other("The PDF did not arrive as a file.".into()));
    };
    let name = pdf_name(request.headers())
        .ok_or_else(|| Error::Other("The PDF arrived without a name.".into()))?;
    exports.write(&paths, &name, PDF, bytes)
}

#[tauri::command(async)]
pub(crate) fn show_export(
    paths: State<'_, Paths>,
    exports: State<'_, Exports>,
    id: usize,
) -> Result<(), Error> {
    exports.show(&paths, id, reveal::in_its_folder)
}

impl Exports {
    fn write(
        &self,
        paths: &Paths,
        name: &str,
        extension: &str,
        bytes: &[u8],
    ) -> Result<Exported, Error> {
        let path = export(paths, name, extension, bytes)?;
        let shown = paths.shown(&path);
        let mut written = lock(&self.0);
        written.push(path);
        Ok(Exported {
            shown,
            id: written.len() - 1,
        })
    }

    fn show(
        &self,
        paths: &Paths,
        id: usize,
        reveal: impl FnOnce(&Path) -> Result<(), String>,
    ) -> Result<(), Error> {
        let file = lock(&self.0)
            .get(id)
            .cloned()
            .ok_or_else(|| Error::Refused("Tir has no record of that export.".into()))?;
        let name = files::shown_name(&file);
        let folder = file
            .parent()
            .map(|folder| paths.shown(folder))
            .unwrap_or_default();
        match fs::symlink_metadata(&file) {
            Err(error) if error.kind() == io::ErrorKind::NotFound => {
                return Err(Error::Other(format!(
                    "“{name}” is no longer in {folder}. Tir exported it, but it has since been \
                     moved, renamed or deleted."
                )));
            }
            Err(error) => {
                return Err(Error::Other(format!(
                    "Tir exported “{name}” to {folder} but cannot reach it there now ({error})."
                )));
            }
            Ok(_) => {}
        }
        reveal(&file).map_err(|reason| {
            Error::Other(format!(
                "Tir exported “{name}” to {folder} but could not open a file manager to show it \
                 ({reason})."
            ))
        })
    }
}

fn pdf_name(headers: &HeaderMap) -> Option<String> {
    let encoded = headers.get(PDF_NAME_HEADER)?.to_str().ok()?;
    percent_decode_str(encoded)
        .decode_utf8()
        .ok()
        .map(Cow::into_owned)
}

fn export(paths: &Paths, name: &str, extension: &str, bytes: &[u8]) -> Result<PathBuf, Error> {
    if !is_visible_entry(name) {
        return Err(Error::Refused(format!(
            "“{name}” is not a name Tir gives an export."
        )));
    }
    let folder = paths
        .downloads()
        .ok_or_else(|| Error::Other("Tir could not find your Downloads folder.".into()))?;
    write_numbered(folder, name, extension, bytes).map_err(|error| {
        Error::Other(format!(
            "“{name}.{extension}” could not be written to {} ({error}).",
            paths.shown(folder)
        ))
    })
}

fn write_numbered(folder: &Path, name: &str, extension: &str, bytes: &[u8]) -> io::Result<PathBuf> {
    create_if_missing(folder)?;
    let mut number = highest_number(folder, name, extension)? + 1;
    loop {
        let path = folder.join(numbered(name, number, extension));
        files::race(&path);
        match files::create_new(&path, bytes) {
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => number += 1,
            written => return written.map(|()| path),
        }
    }
}

fn create_if_missing(folder: &Path) -> io::Result<()> {
    match fs::create_dir(folder) {
        Err(error) if error.kind() == io::ErrorKind::AlreadyExists => Ok(()),
        created => created,
    }
}

fn numbered(name: &str, number: u64, extension: &str) -> String {
    match number {
        1 => format!("{name}.{extension}"),
        _ => format!("{name}_{number}.{extension}"),
    }
}

fn highest_number(folder: &Path, name: &str, extension: &str) -> io::Result<u64> {
    let mut highest = 0;
    for entry in fs::read_dir(folder)? {
        let entry = entry?.file_name();
        let number = entry
            .to_str()
            .and_then(|entry| number_of(entry, name, extension));
        highest = highest.max(number.unwrap_or(0));
    }
    Ok(highest)
}

fn number_of(entry: &str, name: &str, extension: &str) -> Option<u64> {
    let entry = entry.to_lowercase();
    let suffix = entry
        .strip_suffix(extension)?
        .strip_suffix('.')?
        .strip_prefix(&name.to_lowercase())?;
    if suffix.is_empty() {
        return Some(1);
    }
    suffix.strip_prefix('_')?.parse::<u32>().ok().map(u64::from)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::{TempDir, names_in, racing};
    use std::cell::RefCell;
    use tauri::http::HeaderValue;

    const NO_FILE_MANAGER: &str = "No application is registered as handling this file";

    fn with_downloads(names: &[&str]) -> (TempDir, PathBuf) {
        let dir = TempDir::new();
        let downloads = dir.0.join("Downloads");
        fs::create_dir(&downloads).unwrap();
        for name in names {
            fs::write(downloads.join(name), name).unwrap();
        }
        (dir, downloads)
    }

    fn written_beside(names: &[&str], name: &str, extension: &str) -> String {
        let (_dir, downloads) = with_downloads(names);
        let path = write_numbered(&downloads, name, extension, b"new").unwrap();
        for name in names {
            assert_eq!(fs::read_to_string(downloads.join(name)).unwrap(), *name);
        }
        assert_eq!(fs::read(&path).unwrap(), b"new");
        assert_eq!(names_in(&downloads).len(), names.len() + 1);
        files::shown_name(&path)
    }

    fn revealing(
        exports: &Exports,
        paths: &Paths,
        id: usize,
        answer: Result<(), String>,
    ) -> (Result<(), Error>, Vec<PathBuf>) {
        let asked = RefCell::new(Vec::new());
        let result = exports.show(paths, id, |file| {
            asked.borrow_mut().push(file.to_path_buf());
            answer
        });
        (result, asked.into_inner())
    }

    #[test]
    fn exports_byte_for_byte_to_the_downloads_folder_and_says_where() {
        let (dir, downloads) = with_downloads(&[]);
        let paths = Paths::at_home(&dir.0);
        let exports = Exports::default();
        let not_utf8_pdf = b"%PDF-1.7\n%\xe2\xe3\xcf\xd3\n";
        let first = exports
            .write(&paths, "Salt-Line", PDF, not_utf8_pdf)
            .unwrap();
        assert_eq!(
            first,
            Exported {
                shown: "~/Downloads/Salt-Line.pdf".into(),
                id: 0
            }
        );
        assert_eq!(
            fs::read(downloads.join("Salt-Line.pdf")).unwrap(),
            not_utf8_pdf
        );
        let again = exports
            .write(&paths, "Salt-Line", PDF, b"%PDF-1.7\n")
            .unwrap();
        assert_eq!(
            again,
            Exported {
                shown: "~/Downloads/Salt-Line_2.pdf".into(),
                id: 1
            }
        );
        assert_eq!(
            fs::read(downloads.join("Salt-Line.pdf")).unwrap(),
            not_utf8_pdf
        );
    }

    #[test]
    fn shows_each_file_an_export_wrote_by_its_number_and_no_other() {
        let (dir, downloads) = with_downloads(&["Salt-Line.fdx"]);
        let paths = Paths::at_home(&dir.0);
        let exports = Exports::default();
        let mut written = Vec::new();
        for extension in [PDF, FDX, FOUNTAIN] {
            for _ in 0..2 {
                written.push(exports.write(&paths, "Salt-Line", extension, b"x").unwrap());
            }
        }
        let mut shown = Vec::new();
        for exported in &written {
            let (result, asked) = revealing(&exports, &paths, exported.id, Ok(()));
            result.unwrap();
            shown.extend(asked);
        }
        let numbered = [
            "Salt-Line.pdf",
            "Salt-Line_2.pdf",
            "Salt-Line_2.fdx",
            "Salt-Line_3.fdx",
            "Salt-Line.fountain",
            "Salt-Line_2.fountain",
        ];
        assert_eq!(shown, numbered.map(|name| downloads.join(name)));
    }

    #[test]
    fn remembers_nothing_for_an_export_that_wrote_nothing() {
        let dir = TempDir::new();
        let paths = Paths::at_home(&dir.0);
        let exports = Exports::default();
        let pdf = exports
            .write(&paths, "Salt-Line", PDF, b"%PDF-1.7\n")
            .unwrap();
        assert!(exports.write(&paths, "../Salt-Line", FDX, b"x").is_err());
        let unmounted = Paths::at_home(&dir.0.join("unmounted"));
        assert!(exports.write(&unmounted, "Salt-Line", FDX, b"x").is_err());
        let fdx = exports.write(&paths, "Salt-Line", FDX, b"x").unwrap();
        assert_eq!((pdf.id, fdx.id), (0, 1));
        let (result, asked) = revealing(&exports, &paths, 2, Ok(()));
        assert!(matches!(result, Err(Error::Refused(_))));
        assert!(asked.is_empty());
    }

    #[test]
    fn explains_a_removed_export_without_asking_the_desktop_or_calling_the_export_failed() {
        let (dir, downloads) = with_downloads(&[]);
        let paths = Paths::at_home(&dir.0);
        let exports = Exports::default();
        let exported = exports
            .write(&paths, "Salt-Line", PDF, b"%PDF-1.7\n")
            .unwrap();
        fs::rename(downloads.join("Salt-Line.pdf"), downloads.join("Kept.pdf")).unwrap();
        let (result, asked) = revealing(&exports, &paths, exported.id, Ok(()));
        assert_eq!(
            result.unwrap_err().to_string(),
            "“Salt-Line.pdf” is no longer in ~/Downloads. Tir exported it, but it has since been \
             moved, renamed or deleted."
        );
        assert!(asked.is_empty());
    }

    #[test]
    fn explains_a_desktop_that_cannot_show_the_export_without_calling_the_export_failed() {
        let dir = TempDir::new();
        let paths = Paths::at_home(&dir.0);
        let exports = Exports::default();
        let exported = exports.write(&paths, "Salt-Line", FDX, b"x").unwrap();
        let (result, _) = revealing(&exports, &paths, exported.id, Err(NO_FILE_MANAGER.into()));
        assert_eq!(
            result.unwrap_err().to_string(),
            "Tir exported “Salt-Line.fdx” to ~/Downloads but could not open a file manager to \
             show it (No application is registered as handling this file)."
        );
    }

    #[test]
    fn numbers_an_export_past_the_highest_there_so_the_newest_has_the_highest_number() {
        let beside = |names: &[&str]| written_beside(names, "Salt-Line", PDF);
        assert_eq!(
            beside(&["Salt-Line.pdf", "Salt-Line_2.pdf"]),
            "Salt-Line_3.pdf"
        );
        assert_eq!(
            beside(&["Salt-Line_9.pdf", "Salt-Line_10.pdf"]),
            "Salt-Line_11.pdf"
        );
        assert_eq!(beside(&["salt-line.PDF"]), "Salt-Line_2.pdf");
    }

    #[test]
    fn counts_no_other_script_format_or_file() {
        assert_eq!(
            written_beside(
                &[
                    "Aliens-2.pdf",
                    "Aliens-2_7.pdf",
                    "Aliens.fdx",
                    "Aliens_4.fountain",
                    "Aliens_notes.pdf",
                    "Aliens_5.pdf.part",
                    "My-Aliens_6.pdf",
                ],
                "Aliens",
                PDF
            ),
            "Aliens.pdf"
        );
    }

    #[test]
    fn takes_the_next_number_when_another_program_takes_a_name_first() {
        let (_dir, downloads) = with_downloads(&["Salt-Line.fdx"]);
        let taken = downloads.join("Salt-Line_2.fdx");
        let racer = {
            let taken = taken.clone();
            move |path: &Path| {
                if path == taken {
                    fs::write(path, "theirs").unwrap();
                }
            }
        };
        let path = racing(racer, || {
            write_numbered(&downloads, "Salt-Line", FDX, b"ours").unwrap()
        });
        assert_eq!(path, downloads.join("Salt-Line_3.fdx"));
        assert_eq!(fs::read(path).unwrap(), b"ours");
        assert_eq!(fs::read(taken).unwrap(), b"theirs");
    }

    #[test]
    fn never_writes_through_a_link_to_the_source() {
        let (dir, downloads) = with_downloads(&[]);
        let source = dir.0.join("source.fountain");
        fs::write(&source, "The tide is out.\n").unwrap();
        std::os::unix::fs::symlink(&source, downloads.join("Harbour.fountain")).unwrap();
        let path = write_numbered(&downloads, "Harbour", FOUNTAIN, b"The tide is in.\n").unwrap();
        assert_eq!(path, downloads.join("Harbour_2.fountain"));
        assert_eq!(fs::read(&source).unwrap(), b"The tide is out.\n");
    }

    #[test]
    fn makes_a_missing_downloads_folder_but_not_the_folders_above_it() {
        let dir = TempDir::new();
        let home = Paths::at_home(&dir.0);
        export(&home, "Salt-Line", PDF, b"%PDF-1.7\n").unwrap();
        assert_eq!(names_in(&dir.0.join("Downloads")), ["Salt-Line.pdf"]);

        let unmounted = Paths::at_home(&dir.0.join("unmounted"));
        let error = export(&unmounted, "Salt-Line", PDF, b"%PDF-1.7\n").unwrap_err();
        assert_eq!(
            error.to_string(),
            "“Salt-Line.pdf” could not be written to ~/Downloads (No such file or directory (os \
             error 2))."
        );
        assert_eq!(dir.names(), ["Downloads"]);
    }

    #[test]
    fn refuses_a_name_that_would_leave_the_folder_or_hide_the_file() {
        let (dir, downloads) = with_downloads(&[]);
        let paths = Paths::trial(&dir);
        for name in ["", "../Salt-Line", "/tmp/Salt-Line", ".Salt-Line"] {
            assert!(
                matches!(export(&paths, name, PDF, b""), Err(Error::Refused(_))),
                "{name}"
            );
        }
        assert!(names_in(&downloads).is_empty());
    }

    #[test]
    fn a_pdf_name_arrives_percent_encoded_since_a_header_holds_only_ascii() {
        let mut headers = HeaderMap::new();
        assert_eq!(pdf_name(&headers), None);
        headers.insert(
            PDF_NAME_HEADER,
            HeaderValue::from_static("Tom%C3%A1s%E2%80%93Redux"),
        );
        assert_eq!(pdf_name(&headers).as_deref(), Some("Tomás–Redux"));
        headers.insert(PDF_NAME_HEADER, HeaderValue::from_static("Tom%E1s"));
        assert_eq!(pdf_name(&headers), None);
    }
}
