//! Which filenames people can use. The rules match
//! `src/platform/project-file.js` and `src/platform/hairstyles.js`, so a
//! project also works as a file on Windows, macOS and Linux.

const RESERVED: [&str; 4] = ["con", "prn", "aux", "nul"];

/// A project, including the two older extensions.
pub fn is_project(file: &str) -> bool {
    is_filename(file, &[".humanoit", ".ultrahuman", ".forma"])
}

/// A mesh that can be fitted or exported.
pub fn is_mesh(file: &str) -> bool {
    is_filename(file, &[".glb", ".obj"])
}

/// A personal hairstyle.
pub fn is_hairstyle(file: &str) -> bool {
    is_filename(file, &[".hair"])
}

/// The name without its extension.
pub fn stem(file: &str) -> &str {
    file.rsplit_once('.').map_or(file, |(name, _)| name)
}

fn is_filename(file: &str, extensions: &[&str]) -> bool {
    let lower = file.to_lowercase();
    extensions.iter().any(|extension| lower.ends_with(extension))
        && file.len() <= 255
        && file.trim() == file
        && !file.starts_with('.')
        && !file.chars().any(|c| c.is_control() || "<>:\"/\\|?*".contains(c))
        && !is_device(lower.split('.').next().unwrap_or_default())
}

// Windows opens these as devices, whatever the extension.
fn is_device(stem: &str) -> bool {
    let numbered = |prefix| {
        stem.strip_prefix(prefix)
            .is_some_and(|number: &str| number.len() == 1 && number.bytes().all(|b| b.is_ascii_digit()))
    };
    RESERVED.contains(&stem) || numbered("com") || numbered("lpt")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_in_any_script_and_older_extensions_are_projects() {
        for good in ["Mara.humanoit", "Arpi 01 · Երևան.humanoit", "Мара 2.forma", "a.b.HUMANOIT", "a.ultrahuman"]
        {
            assert!(is_project(good), "{good}");
        }
    }

    #[test]
    fn paths_devices_and_hidden_files_are_refused() {
        for bad in [
            "",
            ".humanoit",
            ".hidden.humanoit",
            "../a.humanoit",
            "a/b.humanoit",
            "a\\b.humanoit",
            " a.humanoit",
            "con.humanoit",
            "LPT1.forma",
            "a\n.humanoit",
            "a.humanoit\0",
        ] {
            assert!(!is_project(bad), "{bad:?}");
        }
    }

    #[test]
    fn each_kind_has_its_own_extensions() {
        assert!(is_mesh("Target.OBJ") && is_mesh("a.glb") && is_hairstyle("Bob.HAIR"));
        assert!(!is_mesh("a.humanoit") && !is_project("a.glb") && !is_hairstyle("a.jpg"));
    }

    #[test]
    fn a_name_can_be_255_bytes_long() {
        assert!(is_hairstyle(&format!("{}.hair", "x".repeat(250))));
        assert!(!is_hairstyle(&format!("{}.hair", "x".repeat(251))));
    }
}
