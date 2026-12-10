use crate::git;
use serde::ser::{Serialize, SerializeStruct, Serializer};
use std::{fmt, io};

#[derive(Debug)]
pub(crate) enum Error {
    Changed(String),
    Refused(String),
    Taken(String),
    Io(io::Error),
    Other(String),
}

impl Error {
    fn kind(&self) -> &'static str {
        match self {
            Error::Changed(_) => "changed",
            Error::Refused(_) | Error::Taken(_) | Error::Io(_) | Error::Other(_) => "other",
        }
    }

    pub(crate) fn is_missing(&self) -> bool {
        matches!(self, Error::Io(error) if error.kind() == io::ErrorKind::NotFound)
    }
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::Changed(message)
            | Error::Refused(message)
            | Error::Taken(message)
            | Error::Other(message) => f.write_str(message),
            Error::Io(error) => error.fmt(f),
        }
    }
}

impl Serialize for Error {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut error = serializer.serialize_struct("Error", 2)?;
        error.serialize_field("kind", self.kind())?;
        error.serialize_field("message", &self.to_string())?;
        error.end()
    }
}

impl From<io::Error> for Error {
    fn from(error: io::Error) -> Self {
        Error::Io(error)
    }
}

impl From<String> for Error {
    fn from(message: String) -> Self {
        Error::Other(message)
    }
}

impl From<git::Error> for Error {
    fn from(error: git::Error) -> Self {
        Error::Other(error.to_string())
    }
}

impl From<serde_json::Error> for Error {
    fn from(error: serde_json::Error) -> Self {
        Error::Other(error.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reaches_the_page_as_changed_or_other_with_the_message_the_writer_reads() {
        let page = |error: Error| serde_json::to_value(error).unwrap();
        assert_eq!(
            page(Error::Changed("“First Draft” has changed on disk.".into())),
            json!({ "kind": "changed", "message": "“First Draft” has changed on disk." })
        );
        let refusal = "“Salt Line” is already in the library.";
        for variant in [Error::Refused, Error::Taken, Error::Other] {
            assert_eq!(
                page(variant(refusal.into())),
                json!({ "kind": "other", "message": refusal })
            );
        }
        assert_eq!(
            page(io::Error::new(io::ErrorKind::NotFound, "The draft file is missing.").into()),
            json!({ "kind": "other", "message": "The draft file is missing." })
        );
    }
}
