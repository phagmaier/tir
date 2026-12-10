use super::{FDX, FOUNTAIN, has_extension};
use crate::error::Error;
use crate::files;
use percent_encoding::percent_decode_str;
use std::borrow::Cow;
use std::ffi::OsStr;
use std::io;
use std::path::{Path, PathBuf};
use tauri::WebviewWindow;
use tauri::http::HeaderMap;
use tauri::ipc::{InvokeBody, Request};
use tauri_plugin_dialog::DialogExt;

const PDF: &str = "pdf";
const PDF_NAME_HEADER: &str = "tir-name";

#[tauri::command(async)]
pub(crate) fn export_fountain(
    window: WebviewWindow,
    name: String,
    text: String,
) -> Result<(), Error> {
    export(&window, Export::FOUNTAIN, name, text.as_bytes()).map_err(Error::Other)
}

#[tauri::command(async)]
pub(crate) fn export_fdx(window: WebviewWindow, name: String, text: String) -> Result<(), Error> {
    export(&window, Export::FDX, name, text.as_bytes()).map_err(Error::Other)
}

#[tauri::command]
pub(crate) async fn export_pdf(window: WebviewWindow, request: Request<'_>) -> Result<(), Error> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err(Error::Other("The PDF did not arrive as a file.".into()));
    };
    let name = suggested_pdf_name(request.headers())
        .ok_or_else(|| Error::Other("The PDF arrived without a file name.".into()))?;
    export(&window, Export::PDF, name, bytes).map_err(Error::Other)
}

fn suggested_pdf_name(headers: &HeaderMap) -> Option<String> {
    let encoded = headers.get(PDF_NAME_HEADER)?.to_str().ok()?;
    percent_decode_str(encoded)
        .decode_utf8()
        .ok()
        .map(Cow::into_owned)
}

struct Export {
    title: &'static str,
    kind: &'static str,
    extension: &'static str,
}

impl Export {
    const FOUNTAIN: Self = Self {
        title: "Export Fountain",
        kind: "Fountain",
        extension: FOUNTAIN,
    };
    const FDX: Self = Self {
        title: "Export Final Draft",
        kind: "Final Draft",
        extension: FDX,
    };
    const PDF: Self = Self {
        title: "Export PDF",
        kind: "PDF",
        extension: PDF,
    };
}

fn export(window: &WebviewWindow, to: Export, name: String, bytes: &[u8]) -> Result<(), String> {
    let suggestion = Path::new(&name);
    if suggestion.file_name() != Some(OsStr::new(&name)) || !has_extension(suggestion, to.extension)
    {
        return Err(format!(
            "The suggested name is not a {} file name.",
            to.kind
        ));
    }
    let Some(picked) = window
        .dialog()
        .file()
        .set_parent(window)
        .set_title(to.title)
        .set_file_name(name)
        .add_filter(to.kind, &[to.extension])
        .blocking_save_file()
    else {
        return Ok(());
    };
    write_new(
        picked.into_path().map_err(|error| error.to_string())?,
        to.extension,
        bytes,
    )
}

fn write_new(mut path: PathBuf, extension: &str, bytes: &[u8]) -> Result<(), String> {
    if path.extension().is_none() {
        path.set_extension(extension);
    }
    if !has_extension(&path, extension) {
        return Err(format!("Choose a name that ends in .{extension}."));
    }
    files::create_new(&path, bytes).map_err(|error| {
        let name = files::shown_name(&path);
        if error.kind() == io::ErrorKind::AlreadyExists {
            format!("“{name}” already exists. Choose a new file name; Tir won't replace it.")
        } else {
            format!("“{name}” could not be exported ({error}).")
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::TempDir;
    use std::fs;
    use tauri::http::HeaderValue;

    #[test]
    fn exports_only_to_a_new_file_and_never_replaces_the_source() {
        let dir = TempDir::new();
        let source = dir.0.join("source.fountain");
        let original = b"The tide is out.\n";
        fs::write(&source, original).unwrap();
        let export = "Title: Harbour\n\nThe tide is in.\n";
        assert!(
            write_new(source.clone(), FOUNTAIN, export.as_bytes())
                .unwrap_err()
                .contains("already exists")
        );

        let alias = dir.0.join("alias.fountain");
        std::os::unix::fs::symlink(&source, &alias).unwrap();
        assert!(write_new(alias.clone(), FOUNTAIN, export.as_bytes()).is_err());
        assert_eq!(fs::read_link(alias).unwrap(), source);
        assert_eq!(fs::read(&source).unwrap(), original);

        write_new(dir.0.join("export"), FOUNTAIN, export.as_bytes()).unwrap();
        assert_eq!(
            fs::read_to_string(dir.0.join("export.fountain")).unwrap(),
            export
        );
        assert_eq!(
            dir.names(),
            ["alias.fountain", "export.fountain", "source.fountain"]
        );
    }

    #[test]
    fn exports_a_pdf_byte_for_byte_only_under_a_pdf_name() {
        let dir = TempDir::new();
        let not_utf8_pdf = b"%PDF-1.7\n%\xe2\xe3\xcf\xd3\n";
        assert!(
            write_new(dir.0.join("Salt Line.fountain"), PDF, not_utf8_pdf)
                .unwrap_err()
                .contains("ends in .pdf")
        );
        write_new(dir.0.join("Salt Line - First Draft"), PDF, not_utf8_pdf).unwrap();
        let written = dir.0.join("Salt Line - First Draft.pdf");
        assert_eq!(fs::read(&written).unwrap(), not_utf8_pdf);
        assert!(
            write_new(written.clone(), PDF, b"%PDF-1.7\n")
                .unwrap_err()
                .contains("already exists")
        );
        assert_eq!(fs::read(&written).unwrap(), not_utf8_pdf);
        assert_eq!(dir.names(), ["Salt Line - First Draft.pdf"]);
    }

    #[test]
    fn a_pdf_name_arrives_percent_encoded_since_a_header_holds_only_ascii() {
        let mut headers = HeaderMap::new();
        assert_eq!(suggested_pdf_name(&headers), None);
        headers.insert(
            PDF_NAME_HEADER,
            HeaderValue::from_static("Tom%C3%A1s%20%E2%80%93%20First%20Draft.pdf"),
        );
        assert_eq!(
            suggested_pdf_name(&headers).as_deref(),
            Some("Tomás – First Draft.pdf")
        );
        headers.insert(PDF_NAME_HEADER, HeaderValue::from_static("Tom%E1s.pdf"));
        assert_eq!(suggested_pdf_name(&headers), None);
    }
}
