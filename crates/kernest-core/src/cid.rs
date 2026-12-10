//! CID-keyed fonts (SMO-59, Handbook 5.4.6): the Registry-Ordering-Supplement of a
//! character collection such as Adobe-Japan1-7, the glyph-name-to-CID mapping files
//! that go with it, and the CID each exported glyph gets.
//!
//! A glyph's CID comes from the imported mapping, else from a `cid01234` name, else
//! (Identity orderings only) from its glyph id. Glyphs left without one, or sharing
//! one, are numbered after the highest CID in use, and the export says so.

use std::collections::{BTreeMap, HashSet};

use crate::model::{CidSettings, Font};

type R<T> = Result<T, String>;

/// The largest CID (and glyph count) a CID-keyed CFF can hold.
pub const MAX_CID: u32 = 65535;

/// The largest supplement accepted (Adobe's collections are in single digits).
pub const MAX_SUPPLEMENT: u32 = 9999;

/// Collections offered in Font Info, newest supplements as of 2026.
pub const PRESETS: &[&str] = &[
    "Adobe-Japan1-7",
    "Adobe-GB1-6",
    "Adobe-CNS1-7",
    "Adobe-Korea1-2",
    "Adobe-KR-9",
    "Adobe-Identity-0",
];

/// `Adobe-Japan1-7` → registry Adobe, ordering Japan1, supplement 7. The ordering may
/// itself hold hyphens; the registry is the first part and the supplement the last.
pub fn parse_ros(s: &str) -> Option<CidSettings> {
    let s = s.trim();
    let (registry, rest) = s.split_once('-')?;
    let (ordering, supplement) = rest.rsplit_once('-')?;
    let supplement = supplement
        .trim()
        .parse()
        .ok()
        .filter(|&s| s <= MAX_SUPPLEMENT)?;
    let (registry, ordering) = (registry.trim(), ordering.trim());
    if registry.is_empty() || ordering.is_empty() {
        return None;
    }
    Some(CidSettings {
        registry: registry.to_string(),
        ordering: ordering.to_string(),
        supplement,
        map: BTreeMap::new(),
    })
}

/// The ROS as one string, `Adobe-Japan1-7`.
pub fn ros_string(c: &CidSettings) -> String {
    format!("{}-{}-{}", c.registry, c.ordering, c.supplement)
}

/// Whether CIDs follow glyph ids (Adobe-Identity-0 and other Identity orderings).
pub fn is_identity(c: &CidSettings) -> bool {
    c.ordering.eq_ignore_ascii_case("Identity")
}

/// The CID in a glyph name such as `cid01234` (any number of digits).
pub fn name_cid(name: &str) -> Option<u32> {
    let digits = name.strip_prefix("cid")?;
    if digits.is_empty() || !digits.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    digits.parse().ok().filter(|&c| c <= MAX_CID)
}

/// Reads a glyph-name-to-CID mapping file: one `CID glyphname` (or `glyphname CID`)
/// pair per line, as in AFDKO's mergefonts maps. A `mergefonts` header line, blank
/// lines and `#` comments are skipped; a CID may be written `\1234`.
pub fn parse_mapping(text: &str) -> R<BTreeMap<String, u32>> {
    let mut map = BTreeMap::new();
    for (i, raw) in text.lines().enumerate() {
        let line = raw.split('#').next().unwrap_or("").trim();
        if line.is_empty() || line.to_ascii_lowercase().starts_with("mergefonts") {
            continue;
        }
        let parts: Vec<&str> = line.split_whitespace().collect();
        let cid_of = |s: &str| s.strip_prefix('\\').unwrap_or(s).parse::<u64>().ok();
        let (cid, name) = match parts.as_slice() {
            [a, b] => match (cid_of(a), cid_of(b)) {
                (Some(c), _) => (c, *b),
                (None, Some(c)) => (c, *a),
                _ => return Err(format!("Line {}: expected a CID and a glyph name.", i + 1)),
            },
            _ => return Err(format!("Line {}: expected a CID and a glyph name.", i + 1)),
        };
        if cid > u64::from(MAX_CID) {
            return Err(format!("Line {}: CID {cid} is above 65535.", i + 1));
        }
        map.insert(name.to_string(), cid as u32);
    }
    if map.is_empty() {
        return Err("The mapping file lists no glyphs.".into());
    }
    Ok(map)
}

/// The CID of each glyph in `names` (glyph id order, `.notdef` first), and notes on
/// glyphs that had to be numbered.
pub fn assign(names: &[String], c: &CidSettings) -> R<(Vec<u32>, Vec<String>)> {
    if names.len() > MAX_CID as usize {
        return Err(format!(
            "A CID-keyed font holds at most 65535 glyphs; this one has {}.",
            names.len()
        ));
    }
    let identity = is_identity(c);
    let wanted: Vec<Option<u32>> = names
        .iter()
        .enumerate()
        .map(|(gid, name)| {
            if gid == 0 {
                return Some(0);
            }
            c.map
                .get(name)
                .copied()
                .or_else(|| name_cid(name))
                .or_else(|| identity.then_some(gid as u32))
        })
        .collect();
    let mut used = HashSet::new();
    let mut cids: Vec<Option<u32>> = Vec::with_capacity(names.len());
    let (mut unmapped, mut clashing) = (Vec::new(), Vec::new());
    for (gid, w) in wanted.iter().enumerate() {
        match w {
            Some(cid) if used.insert(*cid) => cids.push(Some(*cid)),
            Some(_) => {
                clashing.push(names[gid].clone());
                cids.push(None);
            }
            None => {
                unmapped.push(names[gid].clone());
                cids.push(None);
            }
        }
    }
    let first_free = used.iter().max().map_or(0, |m| m + 1);
    let mut next = first_free;
    let mut out = Vec::with_capacity(cids.len());
    for cid in cids {
        out.push(cid.unwrap_or_else(|| {
            while used.contains(&next) {
                next += 1;
            }
            used.insert(next);
            next
        }));
    }
    if out.iter().any(|&c| c > MAX_CID) {
        return Err("The glyphs need CIDs above 65535; map fewer glyphs to high CIDs.".into());
    }
    let list = |v: &[String]| {
        let mut s = v.iter().take(5).cloned().collect::<Vec<_>>().join(", ");
        if v.len() > 5 {
            s.push_str(", …");
        }
        s
    };
    let mut notes = Vec::new();
    if !unmapped.is_empty() {
        notes.push(if unmapped.len() == 1 {
            format!(
                "1 glyph has no CID in the mapping, so it was numbered {first_free}: {}",
                list(&unmapped)
            )
        } else {
            format!(
                "{} glyphs have no CID in the mapping, so they were numbered from {first_free}: {}",
                unmapped.len(),
                list(&unmapped)
            )
        });
    }
    if !clashing.is_empty() {
        notes.push(if clashing.len() == 1 {
            format!(
                "1 glyph shares a CID with another glyph and was renumbered: {}",
                list(&clashing)
            )
        } else {
            format!(
                "{} glyphs share a CID with another glyph and were renumbered: {}",
                clashing.len(),
                list(&clashing)
            )
        });
    }
    Ok((out, notes))
}

/// Font Info › CID-keyed font: sets the collection (keeping an imported mapping), or
/// with `None` turns CID keying off and drops the mapping.
pub fn set_ros(font: &Font, ros: Option<(String, String, u32)>) -> R<Font> {
    let mut f = font.clone();
    f.info.cid = match ros {
        None => None,
        Some((registry, ordering, supplement)) => {
            if supplement > MAX_SUPPLEMENT {
                return Err("The supplement is a whole number from 0 to 9999.".into());
            }
            let (registry, ordering) = (registry.trim().to_string(), ordering.trim().to_string());
            let ok =
                |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_graphic() && b != b'-');
            if !ok(&registry)
                || ordering.is_empty()
                || !ordering.bytes().all(|b| b.is_ascii_graphic())
            {
                return Err(
                    "The registry and ordering are plain ASCII words, such as Adobe and Japan1."
                        .into(),
                );
            }
            let map = font
                .info
                .cid
                .as_ref()
                .map(|c| c.map.clone())
                .unwrap_or_default();
            Some(CidSettings {
                registry,
                ordering,
                supplement,
                map,
            })
        }
    };
    Ok(f)
}

/// Replaces the glyph-name-to-CID mapping (empty clears it). CID keying must be on.
pub fn set_map(font: &Font, map: BTreeMap<String, u32>) -> R<Font> {
    let mut f = font.clone();
    let c = f
        .info
        .cid
        .as_mut()
        .ok_or("Turn on CID keying before importing a mapping.")?;
    c.map = map;
    Ok(f)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ros(s: &str) -> CidSettings {
        parse_ros(s).unwrap()
    }

    #[test]
    fn ros_strings_round_trip() {
        let c = ros("Adobe-Japan1-7");
        assert_eq!(
            (c.registry.as_str(), c.ordering.as_str(), c.supplement),
            ("Adobe", "Japan1", 7)
        );
        assert_eq!(ros_string(&c), "Adobe-Japan1-7");
        let k = ros(" Adobe-KR-9 ");
        assert_eq!(k.ordering, "KR");
        assert!(parse_ros("Adobe-Japan1").is_none());
        assert!(parse_ros("Adobe--3").is_none());
        assert!(parse_ros("Japan1").is_none());
        assert!(parse_ros("Adobe-Japan1-10000").is_none());
        assert!(parse_ros("Adobe-Japan1-99999999999").is_none());
        for p in PRESETS {
            assert_eq!(ros_string(&ros(p)), *p);
        }
    }

    #[test]
    fn cid_names() {
        assert_eq!(name_cid("cid01234"), Some(1234));
        assert_eq!(name_cid("cid1"), Some(1));
        assert_eq!(name_cid("cid"), None);
        assert_eq!(name_cid("cid12a"), None);
        assert_eq!(name_cid("cid70000"), None);
        assert_eq!(name_cid("uni4E00"), None);
    }

    #[test]
    fn mapping_files_in_either_column_order() {
        let m = parse_mapping(
            "mergefonts\n# comment\n0 .notdef\n1 space\n\\842 uni4E00\nuni4E01 843 # trailing\n\n",
        )
        .unwrap();
        assert_eq!(m.get("space"), Some(&1));
        assert_eq!(m.get("uni4E00"), Some(&842));
        assert_eq!(m.get("uni4E01"), Some(&843));
        assert_eq!(m.len(), 4);
        assert_eq!(
            parse_mapping("1 a b").unwrap_err(),
            "Line 1: expected a CID and a glyph name."
        );
        assert_eq!(
            parse_mapping("a b").unwrap_err(),
            "Line 1: expected a CID and a glyph name."
        );
        assert_eq!(
            parse_mapping("0 .notdef\n70000 x").unwrap_err(),
            "Line 2: CID 70000 is above 65535."
        );
        assert_eq!(
            parse_mapping("# nothing\n").unwrap_err(),
            "The mapping file lists no glyphs."
        );
    }

    #[test]
    fn assignment_follows_map_then_names_then_identity() {
        let names: Vec<String> = [".notdef", "space", "cid00500", "uni4E00", "extra"]
            .map(String::from)
            .into();
        let mut c = ros("Adobe-Japan1-7");
        c.map.insert("space".into(), 1);
        c.map.insert("uni4E00".into(), 1200);
        let (cids, notes) = assign(&names, &c).unwrap();
        assert_eq!(cids, vec![0, 1, 500, 1200, 1201]);
        assert_eq!(
            notes,
            vec!["1 glyph has no CID in the mapping, so it was numbered 1201: extra".to_string()]
        );
        // Identity: glyph ids.
        let (cids, notes) = assign(&names, &ros("Adobe-Identity-0")).unwrap();
        assert_eq!(cids, vec![0, 1, 500, 3, 4]);
        assert!(notes.is_empty());
    }

    #[test]
    fn clashing_cids_are_renumbered() {
        let names: Vec<String> = [".notdef", "a", "b"].map(String::from).into();
        let mut c = ros("Adobe-Japan1-7");
        c.map.insert("a".into(), 7);
        c.map.insert("b".into(), 7);
        let (cids, notes) = assign(&names, &c).unwrap();
        assert_eq!(cids, vec![0, 7, 8]);
        assert_eq!(
            notes,
            vec!["1 glyph shares a CID with another glyph and was renumbered: b".to_string()]
        );
    }

    #[test]
    fn too_many_glyphs_or_cids_are_refused() {
        let names: Vec<String> = (0..65536).map(|i| format!("g{i}")).collect();
        assert!(assign(&names, &ros("Adobe-Identity-0")).is_err());
        let names: Vec<String> = [".notdef", "a", "b"].map(String::from).into();
        let mut c = ros("Adobe-Japan1-7");
        c.map.insert("a".into(), 65535);
        assert!(assign(&names, &c).is_err(), "b would need CID 65536");
    }

    #[test]
    fn settings_keep_the_mapping_until_turned_off() {
        let f = crate::sample::sample_font();
        assert!(set_map(&f, BTreeMap::new()).is_err());
        let f = set_ros(&f, Some(("Adobe".into(), "Japan1".into(), 7))).unwrap();
        let f = set_map(&f, BTreeMap::from([("A".to_string(), 34)])).unwrap();
        let f = set_ros(&f, Some(("Adobe".into(), "Japan1".into(), 6))).unwrap();
        assert_eq!(f.info.cid.as_ref().unwrap().map.len(), 1);
        assert!(set_ros(&f, Some(("Ad obe".into(), "Japan1".into(), 6))).is_err());
        assert!(set_ros(&f, Some(("Adobe-X".into(), "Japan1".into(), 6))).is_err());
        assert!(set_ros(&f, Some(("Adobe".into(), "Japan1".into(), 10_000))).is_err());
        assert!(set_ros(&f, Some(("Adobe".into(), "Japan1".into(), 9999))).is_ok());
        let off = set_ros(&f, None).unwrap();
        assert!(off.info.cid.is_none());
    }
}
