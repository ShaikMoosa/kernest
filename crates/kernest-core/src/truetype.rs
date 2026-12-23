//! The TrueType hinting a compiled font came with (SMO-477): its `cvt`, `fpgm` and
//! `prep` tables and the `maxp` limits they need, kept as font custom parameters so
//! they're saved, shown in Font Info (where they can be switched off or removed) and
//! written back on export. Glyph programs live in [`crate::Glyph::tt_code`].

use crate::model::{CustomParameter, FontInfo};

pub const CVT: &str = "cvt Table";
pub const FPGM: &str = "fpgm Table";
pub const PREP: &str = "prep Table";
/// The units-per-em the tables were made for, then `maxp`'s zones, twilight points,
/// storage, function and instruction definitions, stack and instruction sizes.
pub const LIMITS: &str = "TrueType Limits";

/// Bytes as a parameter value: `x` and hex digits. The letter keeps a plist reader
/// from taking the digits for a number.
pub fn encode(bytes: &[u8]) -> String {
    use std::fmt::Write;
    bytes.iter().fold("x".to_string(), |mut s, b| {
        let _ = write!(s, "{b:02x}");
        s
    })
}

/// The bytes of a value written by [`encode`], quoted or not.
pub fn decode(value: &str) -> Option<Vec<u8>> {
    let hex = value.trim().trim_matches('"').strip_prefix('x')?;
    if hex.len() % 2 != 0 || !hex.is_ascii() {
        return None;
    }
    (0..hex.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&hex[i..i + 2], 16).ok())
        .collect()
}

pub fn parameter(name: &str, bytes: &[u8]) -> CustomParameter {
    CustomParameter {
        name: name.into(),
        value: encode(bytes),
        disabled: false,
    }
}

/// The bytes of the switched-on parameter `name`, if the font has one.
pub fn table(info: &FontInfo, name: &str) -> Option<Vec<u8>> {
    info.custom_parameters
        .iter()
        .find(|p| !p.disabled && p.name == name)
        .and_then(|p| decode(&p.value))
}

/// Whether the font brings its own TrueType programs, which then take the
/// autohinter's place.
pub fn is_kept(info: &FontInfo) -> bool {
    table(info, FPGM).is_some() || table(info, PREP).is_some()
}

#[cfg(test)]
mod tests {
    #[test]
    fn values_round_trip() {
        let bytes = [0u8, 1, 0xb0, 0xff];
        let v = super::encode(&bytes);
        assert_eq!(v, "x0001b0ff");
        assert_eq!(super::decode(&v).unwrap(), bytes);
        assert_eq!(super::decode("\"x00\"").unwrap(), [0]);
        assert!(super::decode("x0").is_none() && super::decode("12").is_none());
    }
}
