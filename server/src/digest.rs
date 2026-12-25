//! SHA-256 as lowercase hex, the form used in file names and catalogs.

use sha2::{Digest, Sha256};

/// Hashes `bytes`.
pub fn sha256(bytes: &[u8]) -> String {
    Sha256::digest(bytes).iter().map(|byte| format!("{byte:02x}")).collect()
}

/// Whether `text` could be a result of [`sha256`].
pub fn is_sha256(text: &str) -> bool {
    text.len() == 64 && text.bytes().all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_a_published_hash() {
        assert_eq!(sha256(b"abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    }

    #[test]
    fn only_lowercase_hex_of_the_right_length_is_a_hash() {
        assert!(is_sha256(&"0f".repeat(32)));
        for bad in ["0F".repeat(32), "0".repeat(63), "0g".repeat(32), String::new()] {
            assert!(!is_sha256(&bad), "{bad}");
        }
    }
}
