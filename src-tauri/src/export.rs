use crate::error::Error;
use crate::files;
use crate::library::names::is_visible_entry;
use crate::paths::Paths;
use percent_encoding::percent_decode_str;
use std::borrow::Cow;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use tauri::State;
use tauri::http::HeaderMap;
use tauri::ipc::{InvokeBody, Request};

const FOUNTAIN: &str = "fountain";
const FDX: &str = "fdx";
const PDF: &str = "pdf";
const PDF_NAME_HEADER: &str = "tir-name";

#[tauri::command(async)]
pub(crate) fn export_fountain(
    paths: State<'_, Paths>,
    name: String,
    text: String,
) -> Result<String, Error> {
    export(&paths, &name, FOUNTAIN, text.as_bytes())
}

#[tauri::command(async)]
pub(crate) fn export_fdx(
    paths: State<'_, Paths>,
    name: String,
    text: String,
) -> Result<String, Error> {
    export(&paths, &name, FDX, text.as_bytes())
}

#[tauri::command(async)]
pub(crate) fn export_pdf(paths: State<'_, Paths>, request: Request<'_>) -> Result<String, Error> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err(Error::Other("The PDF did not arrive as a file.".into()));
    };
    let name = pdf_name(request.headers())
        .ok_or_else(|| Error::Other("The PDF arrived without a name.".into()))?;
    export(&paths, &name, PDF, bytes)
}

fn pdf_name(headers: &HeaderMap) -> Option<String> {
    let encoded = headers.get(PDF_NAME_HEADER)?.to_str().ok()?;
    percent_decode_str(encoded)
        .decode_utf8()
        .ok()
        .map(Cow::into_owned)
}

fn export(paths: &Paths, name: &str, extension: &str, bytes: &[u8]) -> Result<String, Error> {
    if !is_visible_entry(name) {
        return Err(Error::Refused(format!(
            "“{name}” is not a name Tir gives an export."
        )));
    }
    let folder = paths
        .downloads()
        .ok_or_else(|| Error::Other("Tir could not find your Downloads folder.".into()))?;
    let path = write_numbered(folder, name, extension, bytes).map_err(|error| {
        Error::Other(format!(
            "“{name}.{extension}” could not be written to {} ({error}).",
            paths.shown(folder)
        ))
    })?;
    Ok(paths.shown(&path))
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
    use tauri::http::HeaderValue;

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

    #[test]
    fn exports_byte_for_byte_to_the_downloads_folder_and_says_where() {
        let (dir, downloads) = with_downloads(&[]);
        let not_utf8_pdf = b"%PDF-1.7\n%\xe2\xe3\xcf\xd3\n";
        let shown = export(&Paths::at_home(&dir.0), "Salt-Line", PDF, not_utf8_pdf).unwrap();
        assert_eq!(shown, "~/Downloads/Salt-Line.pdf");
        assert_eq!(
            fs::read(downloads.join("Salt-Line.pdf")).unwrap(),
            not_utf8_pdf
        );
        let again = export(&Paths::at_home(&dir.0), "Salt-Line", PDF, b"%PDF-1.7\n").unwrap();
        assert_eq!(again, "~/Downloads/Salt-Line_2.pdf");
        assert_eq!(
            fs::read(downloads.join("Salt-Line.pdf")).unwrap(),
            not_utf8_pdf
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
