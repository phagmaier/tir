use super::make_library;
use super::names::regular_file;
use crate::error::Error;
use crate::files;
use std::fs;
use std::io;
use std::path::Path;

pub(crate) const DICTIONARY: &str = "dictionary.txt";
const LONGEST_WORD_BYTES: usize = 100;

pub(super) fn read_dictionary(root: &Path) -> Result<String, Error> {
    let file = root.join(DICTIONARY);
    match fs::symlink_metadata(&file) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(String::new()),
        _ => Ok(files::read_text(regular_file(&file)?)?),
    }
}

pub(super) fn add_word(root: &Path, word: &str) -> Result<(), Error> {
    let one = !word.is_empty()
        && word.len() <= LONGEST_WORD_BYTES
        && !word.chars().any(|c| c.is_whitespace() || c.is_control());
    if !one {
        return Err(Error::Refused(format!(
            "“{word}” is not a word Tir adds to the dictionary."
        )));
    }
    let file = root.join(DICTIONARY);
    let there = fs::symlink_metadata(&file).is_ok();
    let was = read_dictionary(root)?;
    if was.lines().any(|line| line.trim() == word) {
        return Ok(());
    }
    let mut text = was.clone();
    if !text.is_empty() && !text.ends_with('\n') {
        text.push('\n');
    }
    text.push_str(word);
    text.push('\n');
    make_library(root)?;
    if !there {
        return Ok(files::replace(&file, text.as_bytes())?);
    }
    files::replace_if(
        &file,
        text.as_bytes(),
        |held| held == was.as_bytes(),
        || {
            Error::Changed(format!(
                "{DICTIONARY} changed on disk while Tir was adding “{word}”, so Tir left it as \
                 it is. Add the word again."
            ))
        },
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::library::PROJECT;
    use crate::library::fixtures::*;
    use crate::library::listing::list;
    use crate::test_support::{TempDir, racing};
    use std::os::unix::fs::symlink;

    #[test]
    fn adds_the_writers_words_to_a_dictionary_in_the_library() {
        let dir = TempDir::new();
        let root = dir.0.join("Screenplays");
        assert_eq!(read_dictionary(&root).unwrap(), "");
        add_word(&root, "Okafor").unwrap();
        add_word(&root, "Halcyon").unwrap();
        add_word(&root, "Okafor").unwrap();
        assert_eq!(read_dictionary(&root).unwrap(), "Okafor\nHalcyon\n");
        fs::write(root.join(DICTIONARY), "Okafor\nTeo").unwrap();
        add_word(&root, "Tomás").unwrap();
        assert_eq!(read_dictionary(&root).unwrap(), "Okafor\nTeo\nTomás\n");
        let listing = list(&root).unwrap();
        assert_eq!(listing.names, [DICTIONARY]);
        assert!(listing.projects.is_empty());
    }

    #[test]
    fn refuses_what_is_no_word_and_a_dictionary_that_is_a_link() {
        let trial = Trial::new();
        for word in ["", "two words", "line\nbreak", "tab\t", &"long".repeat(26)] {
            assert!(
                matches!(add_word(&trial.root, word), Err(Error::Refused(_))),
                "{word:?}"
            );
        }
        assert_eq!(trial.names(""), ["Salt Line"]);
        symlink(trial.outside.join(PROJECT), trial.root.join(DICTIONARY)).unwrap();
        assert!(read_dictionary(&trial.root).is_err());
        assert!(add_word(&trial.root, "Okafor").is_err());
        trial.assert_outside_untouched();
    }

    #[test]
    fn a_dictionary_changed_as_tir_writes_it_is_kept() {
        let trial = Trial::new();
        add_word(&trial.root, "Okafor").unwrap();
        let words = trial.root.join(DICTIONARY);
        let error = racing(
            pull_when_tir_commits(words.clone(), words, "Okafor\nHalcyon\n"),
            || add_word(&trial.root, "Tomás"),
        )
        .unwrap_err();
        assert!(
            error
                .to_string()
                .starts_with("dictionary.txt changed on disk")
        );
        assert_eq!(trial.read(DICTIONARY), "Okafor\nHalcyon\n");
        add_word(&trial.root, "Tomás").unwrap();
        assert_eq!(trial.read(DICTIONARY), "Okafor\nHalcyon\nTomás\n");
        assert_eq!(trial.names(""), ["Salt Line", DICTIONARY]);
    }
}
