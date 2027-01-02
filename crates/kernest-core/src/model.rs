//! In-memory font model.
//!
//! Units are font units (y up, baseline at 0), stored as `f64` so intermediate
//! edits and interpolation keep full precision; rounding happens at export.

use std::collections::{BTreeMap, BTreeSet};
use std::fmt;
use std::str::FromStr;

use serde::{Deserialize, Deserializer, Serialize, Serializer};

use crate::glyphdata::{self, Category};

/// A whole font family source: info, axes, masters, glyphs, kerning and features.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Font {
    pub info: FontInfo,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub axes: Vec<Axis>,
    pub masters: Vec<Master>,
    /// Named locations in the design space that are exported as fonts.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub instances: Vec<Instance>,
    /// Glyphs in glyph order.
    pub glyphs: Vec<Glyph>,
    /// Left-to-right kerning per master id.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub kerning: BTreeMap<String, Vec<KernPair>>,
    /// Right-to-left kerning per master id. A pair's sides are in reading order:
    /// `left` is the glyph read first (it stands on the right).
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub kerning_rtl: BTreeMap<String, Vec<KernPair>>,
    /// Vertical kerning per master id: `left` is the upper glyph, `right` the lower.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub kerning_vertical: BTreeMap<String, Vec<KernPair>>,
    /// OpenType feature code (AFDKO syntax).
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub features: String,
    /// Free-form notes for the designer. Saved in `.kernest` but never exported
    /// into font files, so private remarks cannot leak into a shipped font.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub notes: String,
    /// Which generated features are switched on. Generated code is kept out of
    /// `features` so a hand-written feature always wins over the generated one.
    #[serde(default, skip_serializing_if = "FeatureSettings::is_empty")]
    pub feature_settings: FeatureSettings,
    /// Colour palettes (CPAL): every palette has the same number of colours, and
    /// colour layers refer to them by index. Palette 0 is the default.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub palettes: Vec<Vec<crate::color::Color>>,
    /// Per-master palette overrides, keyed by master id (like `kerning`). A master
    /// listed here uses these palettes instead of `palettes`; in a variable font the
    /// differing colours cross-fade between masters.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub master_palettes: BTreeMap<String, Vec<Vec<crate::color::Color>>>,
    /// Saved smart and list filters for the Font View sidebar.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub filters: Vec<crate::smartfilter::Filter>,
    /// Several variable fonts cut from this one family. Empty means a single
    /// variable font covering every axis at its full range.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub variable_fonts: Vec<VariableFontSetting>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub export_presets: Vec<crate::presets::ExportPreset>,
}

/// Toggles for the features Kernest generates from glyph names. Only the tags
/// listed here are generated; anything the designer writes by hand is left alone.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FeatureSettings {
    #[serde(default, skip_serializing_if = "BTreeSet::is_empty")]
    pub automatic: BTreeSet<String>,
    /// Automatic features the designer switched off, so Update leaves them off (SMO-24).
    #[serde(default, skip_serializing_if = "BTreeSet::is_empty")]
    pub off: BTreeSet<String>,
    /// The designer's order for the generated features; tags not listed follow in
    /// Kernest's own order (SMO-24). Empty: Kernest's order.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub order: Vec<String>,
}

impl FeatureSettings {
    pub fn is_empty(&self) -> bool {
        self.automatic.is_empty() && self.off.is_empty() && self.order.is_empty()
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FontInfo {
    pub family_name: String,
    /// The family name in other languages, keyed by Glyphs language tag ("DEU", "JAN"…).
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub localized_family_names: BTreeMap<String, String>,
    pub units_per_em: u16,
    pub version_major: u16,
    pub version_minor: u16,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub designer: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub copyright: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub vendor_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub designer_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub manufacturer: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub manufacturer_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub license: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub license_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub trademark: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sample_text: Option<String>,
    /// When the font was made (Font Info › Date, SMO-32), in UTC as
    /// `YYYY-MM-DDTHH:MM:SSZ`; written to `head.created`. `None`: the export time.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub date: Option<String>,
    /// TrueType autohinting settings; `None` means the defaults.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hinting: Option<Hinting>,
    /// PostScript hinting values written into the CFF Private DICT; `None` means
    /// the standard defaults.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ps_hinting: Option<PsHinting>,
    /// TTFAutohint control instructions: per-glyph point deltas applied on top of
    /// the autohinter. Empty means none.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub control_instructions: String,
    /// The gasp table written into TrueType exports ("gasp Table"), in rising
    /// sizes. Empty leaves the table to the autohinter (or out when unhinted).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub gasp: Vec<GaspRange>,
    /// Write a legacy `kern` table into static fonts ("Export kern Table"), for
    /// apps that don't read kerning from GPOS.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub export_kern_table: bool,
    /// Snap grid for the edit view; `None` (or spacing 0) means no grid.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub grid: Option<Grid>,
    /// How far the arrow keys move a selection (SMO-68): plain, with Shift and with
    /// Ctrl. `None` is 1, 10 and 100.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub keyboard_increments: Option<KeyboardIncrements>,
    /// "Disable Automatic Alignment" (SMO-68): components added from now on are
    /// placed by hand; each component's own setting still decides for it.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub disables_automatic_alignment: bool,
    /// "Disable Nice Names" (SMO-68): the glyph names are the names in the exported
    /// fonts; production names aren't used.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub disables_nice_names: bool,
    /// The format version `.glyphs` files are written in (SMO-464): 2, or `None`
    /// for 3.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub glyphs_version: Option<u8>,
    /// Sets OS/2 fsSelection bit 7 so applications use the typo metrics for line
    /// spacing ("Use Typo Metrics" in Glyphs).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub use_typo_metrics: bool,
    /// Source settings Kernest doesn't use itself (Glyphs custom parameters), kept so
    /// they survive a trip back to `.glyphs`. Not applied on export.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub custom_parameters: Vec<CustomParameter>,
    /// The naming parameters among them that a `.glyphs` file holds as `properties`,
    /// and gets back that way.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub name_properties: Vec<String>,
    /// Virtual masters (S39): named design-space locations that only glyphs with
    /// intermediate layers there use; every other glyph stays as it is along them.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub virtual_masters: Vec<VirtualMaster>,
    /// Number values (S64) for feature code tokens such as `$padding`: by name, then
    /// by master id. A master without a value uses 0.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub numbers: BTreeMap<String, BTreeMap<String, f64>>,
    /// Vertical metrics beyond the standard ones: small cap, shoulder, another
    /// script's ascender… (SMO-492).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub named_metrics: Vec<NamedMetric>,
    /// Which glyphs a stem is for, by stem name; see [`crate::scope`].
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub stem_filters: BTreeMap<String, String>,
    /// The Dimensions notepad (SMO-482): notes by master id, then script, then
    /// field name. Only for the designer; export ignores them.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub dimensions: Dimensions,
    /// CID-keyed font (SMO-59): the character collection and each glyph's CID.
    /// `None` exports a name-keyed CFF.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cid: Option<CidSettings>,
}

/// Master id → script → field name → the note.
pub type Dimensions = BTreeMap<String, BTreeMap<String, BTreeMap<String, String>>>;

/// A CID-keyed CFF's Registry-Ordering-Supplement and glyph-to-CID mapping
/// (Handbook 5.4.6), such as Adobe-Japan1-7.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CidSettings {
    pub registry: String,
    pub ordering: String,
    pub supplement: u32,
    /// Glyph name → CID, from an imported mapping file. Glyphs not in it use the CID
    /// in a `cid01234` name, or (Identity orderings) their glyph id.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub map: BTreeMap<String, u32>,
}

/// A virtual master: a name and a location on the font's axes (design units).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VirtualMaster {
    pub name: String,
    pub location: BTreeMap<String, f64>,
}

/// A custom parameter: its name and its value as Glyphs writes it (plist text, such
/// as `1`, `"text"` or `(a, b)`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomParameter {
    pub name: String,
    pub value: String,
    /// Switched off in Glyphs (kept, but not applied there either).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub disabled: bool,
}

/// Arrow-key steps in font units (Glyphs' `keyboardIncrement`, `…Big`, `…Huge`).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyboardIncrements {
    pub small: f64,
    pub big: f64,
    pub huge: f64,
}

impl Default for KeyboardIncrements {
    fn default() -> Self {
        Self {
            small: 1.0,
            big: 10.0,
            huge: 100.0,
        }
    }
}

/// A snap grid in font units: nodes snap to `spacing / subdivision` steps.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Grid {
    pub spacing: u16,
    pub subdivision: u16,
}

impl Grid {
    /// The snap step, or `None` when the grid is off.
    pub fn step(&self) -> Option<f64> {
        if self.spacing == 0 || self.subdivision == 0 {
            None
        } else {
            Some(self.spacing as f64 / self.subdivision as f64)
        }
    }
}

/// Whether the font is sharpened for small sizes on export.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Sharpness {
    /// The autohinter hints the font.
    Automatic,
    /// Only the hints set on letters.
    ByHand,
    /// No TrueType hints at all.
    Off,
}

/// Settings for TrueType autohinting on export: the ttfautohint options that matter
/// most. Kernest hints with tilvisan, a Rust port of ttfautohint.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Hinting {
    /// Smallest text size, in pixels per em, that gets hinting instructions.
    pub range_min: u16,
    /// Largest text size, in pixels per em, that gets hinting instructions.
    pub range_max: u16,
    /// Up to this size (pixels per em) the x-height is rounded up for legibility;
    /// 0 turns this off.
    pub increase_x_height: u16,
    /// Hint composite glyphs as a whole rather than through their components.
    #[serde(default)]
    pub hint_composites: bool,
    /// Above this size (pixels per em) no hinting instructions run at all (`-G`);
    /// `None` is 200, 0 means no limit.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hinting_limit: Option<u16>,
    /// Stem width for glyphs the hinter can't measure (`-H`, font units); `None`
    /// uses the default master's first horizontal stem.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fallback_stem_width: Option<u16>,
    /// Stem width mode for grayscale, GDI ClearType and DirectWrite ClearType
    /// (`-a`): three letters of n (natural), q (quantized) and s (strong), such as
    /// "qsq". `None` is "qsq".
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stem_width_mode: Option<String>,
    /// The script whose rules hint glyphs no script covers (`-D`), such as "latn".
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default_script: Option<String>,
    /// The script used for glyphs no script rules cover (`-f`); "none" or `None`
    /// leaves them unhinted.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fallback_script: Option<String>,
    /// Sizes where the x-height isn't snapped (`-X`, such as "8-12, 15"); `None`
    /// lets Kernest pick them from the x-height zone's overshoot.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub x_height_snapping_exceptions: Option<String>,
    /// Add blue zones for usWinAscent and usWinDescent, so nothing is clipped on
    /// Windows (`-W`).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub windows_compatibility: bool,
    /// Treat the font as a symbol font and hint it without script rules (`-s`).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub symbol: bool,
    /// Let the hinter move components of composite glyphs (`-p`).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub adjust_subglyphs: bool,
    /// Scale glyphs of the fallback script instead of hinting them (`-S`).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub fallback_scaling: bool,
    /// Add the TTFA table recording the options used (`-t`).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub ttfa_table: bool,
    /// Leave the autohinter's details out of the version string (`-n`).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub no_info: bool,
    /// The font's own choice; `None` leaves it to each export's "autohint".
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sharpness: Option<Sharpness>,
}

impl Default for Hinting {
    fn default() -> Self {
        Self {
            range_min: 8,
            range_max: 50,
            increase_x_height: 14,
            hint_composites: false,
            hinting_limit: None,
            fallback_stem_width: None,
            stem_width_mode: None,
            default_script: None,
            fallback_script: None,
            x_height_snapping_exceptions: None,
            windows_compatibility: false,
            symbol: false,
            adjust_subglyphs: false,
            fallback_scaling: false,
            ttfa_table: false,
            no_info: false,
            sharpness: None,
        }
    }
}

/// One gasp range ("gasp Table"): sizes up to `max_ppem` pixels per em use `flags`
/// (1 gridfit, 2 grayscale, 4 symmetric gridfit, 8 symmetric smoothing).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GaspRange {
    pub max_ppem: u16,
    pub flags: u16,
}

/// PostScript hinting values shared by every CFF export (the Private DICT's
/// blue zone controls). Defaults follow the CFF specification's recommendations.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PsHinting {
    /// Point size at which blue zones stop flattening overshoots (in points).
    pub blue_scale: f64,
    /// How far a stem may reach past a blue zone and still be flattened (units).
    pub blue_shift: f64,
    /// Extra slack around blue zones so nearby edges snap together (units).
    pub blue_fuzz: f64,
    /// FamilyBlues: the family's top zones and baseline (edge, overshoot pairs), so
    /// every style rounds them alike at small sizes. Empty leaves it out.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub family_blues: Vec<f64>,
    /// FamilyOtherBlues: the family's bottom zones below the baseline.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub family_other_blues: Vec<f64>,
    /// StemSnapH, in place of the masters' horizontal stems. Empty uses the stems.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub stem_snap_h: Vec<f64>,
    /// StemSnapV, in place of the masters' vertical stems. Empty uses the stems.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub stem_snap_v: Vec<f64>,
    /// Flex hints: shallow curve pairs (at most 20 units deep, such as cupped serifs)
    /// are written as flex, so they flatten at small sizes (Handbook 13.2.1). CFF only.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub flex: bool,
}

impl Default for PsHinting {
    fn default() -> Self {
        Self {
            blue_scale: 0.039625,
            blue_shift: 7.0,
            blue_fuzz: 1.0,
            family_blues: Vec::new(),
            family_other_blues: Vec::new(),
            stem_snap_h: Vec::new(),
            stem_snap_v: Vec::new(),
            flex: false,
        }
    }
}

/// An alignment zone: a flat edge (`position`) and its overshoot (`size`).
/// A positive size is a top zone (BlueValues); a negative size is a bottom zone
/// (OtherBlues). The baseline zone has position 0 and a negative size.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Zone {
    pub position: f64,
    pub size: f64,
}

/// A standard stem width used for hinting. The first horizontal stem becomes
/// StdHW, the first vertical stem StdVW; all of them become StemSnapH/V.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Stem {
    pub name: String,
    pub horizontal: bool,
    pub value: f64,
}

/// A node a TrueType hint is attached to: its path (counting paths only) and its
/// node index on that path.
pub type NodeRef = [usize; 2];

/// What a TrueType hint does (Glyphs' TT Instructor hint types).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TtHintKind {
    /// Snaps a node to the pixel grid (Glyphs "TTAnchor").
    Anchor,
    /// Keeps the distance between two nodes, rounded consistently ("TTStem").
    Stem,
    /// Moves a node by the same amount as another ("TTAlign").
    Align,
    /// Keeps a node's relative position between two others ("TTInterpolate").
    Interpolate,
    /// A stem at an angle ("TTDiagonal").
    Diagonal,
    /// Moves a node by a set amount at chosen sizes ("TTDelta").
    Delta,
}

impl TtHintKind {
    /// The name Glyphs writes as the hint's `type`.
    pub fn glyphs_name(self) -> &'static str {
        match self {
            TtHintKind::Anchor => "TTSnap",
            TtHintKind::Stem => "TTStem",
            TtHintKind::Align => "TTShift",
            TtHintKind::Interpolate => "TTInterpolate",
            TtHintKind::Diagonal => "TTDiagonal",
            TtHintKind::Delta => "TTDelta",
        }
    }

    pub fn from_glyphs(name: &str) -> Option<Self> {
        Some(match name {
            // Glyphs 3 writes "TTSnap" and "TTShift"; older files (and earlier
            // versions of Kernest) have the other spellings.
            "TTSnap" | "TTAnchor" | "Anchor" => TtHintKind::Anchor,
            "TTStem" => TtHintKind::Stem,
            "TTShift" | "TTAlign" | "Align" => TtHintKind::Align,
            "TTInterpolate" | "Interpolate" => TtHintKind::Interpolate,
            "TTDiagonal" | "Diagonal" => TtHintKind::Diagonal,
            "TTDelta" | "Delta" => TtHintKind::Delta,
            _ => return None,
        })
    }
}

/// How a TrueType hint rounds its node to the grid (Glyphs' `options`).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TtRounding {
    #[default]
    Round,
    RoundUp,
    RoundDown,
    DontRound,
    /// Rounds under GDI ClearType only ("Round only in GDI ClearType").
    GdiOnly,
}

impl TtRounding {
    /// Glyphs' `options` value.
    pub fn glyphs_value(self) -> i64 {
        match self {
            TtRounding::Round => 0,
            TtRounding::RoundUp => 1,
            TtRounding::RoundDown => 2,
            // Elsewhere it doesn't round; a Kernest key marks the rest.
            TtRounding::DontRound | TtRounding::GdiOnly => 4,
        }
    }

    pub fn from_glyphs(v: i64) -> Self {
        match v & 7 {
            1 => TtRounding::RoundUp,
            2 => TtRounding::RoundDown,
            4 => TtRounding::DontRound,
            _ => TtRounding::Round,
        }
    }
}

/// A manual TrueType hint (SMO-72, Handbook 14.4). `horizontal` hints move nodes up
/// and down (they control y), as in Glyphs; the others move them sideways.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TtHint {
    pub kind: TtHintKind,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub horizontal: bool,
    /// The node the hint starts from.
    pub origin: NodeRef,
    /// The second node of a stem, align or diagonal hint.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target: Option<NodeRef>,
    /// Glyphs' `target = up` / `down` on an anchor: the direction it rounds to.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub direction: Option<String>,
    /// The reference nodes of an interpolate (or a diagonal's other pair).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub other1: Option<NodeRef>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub other2: Option<NodeRef>,
    #[serde(default, skip_serializing_if = "is_round")]
    pub rounding: TtRounding,
    /// The TrueType stem a stem hint uses, or the zone a snap uses, by index into
    /// the master's list. `None` picks one ("Auto"); -1 uses none (a stem hint's
    /// `stem = -2` in Glyphs).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stem: Option<i64>,
    /// One of the three stems of a triple hint, which keep a pixel between them.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub triple: bool,
    /// Glyphs keys Kernest doesn't read yet (such as a delta's `settings`, `place`
    /// and `scale`), as plist text, so they survive a trip through Kernest.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub extra: String,
}

fn is_round(r: &TtRounding) -> bool {
    *r == TtRounding::Round
}

impl TtHint {
    /// Every node the hint uses.
    pub fn nodes(&self) -> impl Iterator<Item = NodeRef> + '_ {
        std::iter::once(self.origin)
            .chain(self.target)
            .chain(self.other1)
            .chain(self.other2)
    }

    /// Whether every node it uses exists on the layer.
    pub fn is_valid_on(&self, layer: &Layer) -> bool {
        let paths: Vec<usize> = layer
            .shapes
            .iter()
            .filter_map(|s| match s {
                Shape::Path(p) => Some(p.nodes.len()),
                _ => None,
            })
            .collect();
        self.nodes()
            .all(|[p, n]| paths.get(p).is_some_and(|len| n < *len))
    }
}

/// A manual PostScript stem hint on a layer. `width` 0 makes it a ghost hint,
/// which snaps a single edge; `ghost_top` then picks the edge (top or right when
/// true, bottom or left when false).
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Hint {
    pub horizontal: bool,
    /// The edge the hint starts at: y for horizontal hints, x for vertical.
    pub position: f64,
    #[serde(default)]
    pub width: f64,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub ghost_top: bool,
    /// The node the hint starts on (SMO-497). A linked hint follows its nodes.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub origin: Option<NodeRef>,
    /// The node a stem's far edge is on. Unset for ghost hints.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target: Option<NodeRef>,
}

impl Hint {
    pub fn is_ghost(&self) -> bool {
        self.width == 0.0
    }

    /// Where `layer`'s nodes put a linked hint: its position and width. `None` for
    /// an unlinked hint, or when a node it names isn't there.
    pub fn from_nodes(&self, layer: &Layer) -> Option<(f64, f64)> {
        let paths: Vec<&Path> = layer
            .shapes
            .iter()
            .filter_map(|s| match s {
                Shape::Path(p) => Some(p),
                _ => None,
            })
            .collect();
        let at = |[p, n]: NodeRef| {
            let node = paths.get(p)?.nodes.get(n)?;
            Some(if self.horizontal { node.y } else { node.x })
        };
        let start = at(self.origin?)?;
        match self.target {
            // A stem linked at one end keeps its width.
            Some(t) => {
                let end = at(t)?;
                Some((start.min(end), (end - start).abs()))
            }
            None => Some((start, self.width)),
        }
    }

    pub fn unlink(&mut self) {
        (self.origin, self.target) = (None, None);
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Axis {
    pub name: String,
    pub tag: String,
    /// User-space coordinates, as in a designspace `<axis>` element.
    pub min: f64,
    pub default: f64,
    pub max: f64,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub hidden: bool,
    /// avar: piecewise-linear user → design points, sorted by user value.
    /// Empty means user and design coordinates are the same.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub map: Vec<(f64, f64)>,
    /// STAT axis value labels: the names apps show for positions on this axis.
    /// Empty means the axis has no named values.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub labels: Vec<AxisValue>,
}

/// One STAT axis value label. Values are in user coordinates, as in a designspace
/// `<label>` and the STAT axis value tables.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AxisValue {
    pub name: String,
    /// The nominal user value this label names.
    pub value: f64,
    /// Optional range of user values the label covers (a format 2 axis value).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max: Option<f64>,
    /// Whether apps may leave this name out of a style name (e.g. "Regular").
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub elidable: bool,
    /// A linked user value (a format 3 axis value), e.g. Bold linking to Regular.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub linked_value: Option<f64>,
}

/// One variable font cut from the family: a name, the file it exports to, the part
/// of each axis it covers, and the glyphs it keeps. Written as a designspace 5
/// `<variable-font>`; because fontc ignores those, export compiles each one from a
/// reduced designspace instead.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VariableFontSetting {
    pub name: String,
    /// Base file name (no extension) for the exported variable font.
    pub file_name: String,
    /// Per-axis user-range restrictions. An axis not listed keeps its full range.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub axes: Vec<VariableAxisSubset>,
    /// This variable font's own user → design mapping points by axis tag ("Axis
    /// Mappings" on a variable font setting). An axis not listed uses the font's.
    #[serde(default, skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    pub axis_mappings: std::collections::BTreeMap<String, Vec<(f64, f64)>>,
    /// Glyphs to keep; empty keeps every glyph. `.notdef` and component targets are
    /// always kept so the subset still composes.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub glyphs: Vec<String>,
    /// Glyph swaps for this variable font (see [`Instance::rename_glyphs`]).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub rename_glyphs: Vec<[String; 2]>,
    /// Glyphs left out of this variable font.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub remove_glyphs: Vec<String>,
    /// Masters (by name) left out of this variable font ("Disable Masters"); the axis
    /// ranges shrink to the masters that remain.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub disabled_masters: Vec<String>,
    /// The variable font's own family name ("Variable Font Family Name"); `None`
    /// uses the font's.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub family_name: Option<String>,
    /// Name records set by hand for this variable font ("Name Table Entry").
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub name_records: Vec<NameRecord>,
    /// Feature code changes for this variable font (Replace Feature, Remove
    /// Features…; see [`crate::featureedits`]), applied in order.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub feature_parameters: Vec<CustomParameter>,
    /// Glyph processing for this variable font (Decompose Glyphs, Decompose
    /// Components in Variable Font…).
    #[serde(default, flatten)]
    pub processing: GlyphProcessing,
    /// The master (by name) this variable font uses as its default ("Variable Font
    /// Origin"): fvar's default values sit at its location. `None` keeps the
    /// font's default master.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub origin: Option<String>,
    /// Whether export adds a STAT table ("Export STAT Table"); off leaves it out.
    #[serde(default = "yes", skip_serializing_if = "is_true")]
    pub export_stat: bool,
}

/// Glyph processing for one export (SMO-28), as Glyphs' parameters do it. Glyph
/// lists take `*` and `?` wildcards. Empty or off means nothing changes.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GlyphProcessing {
    /// Only these glyphs are exported ("Keep Glyphs"); empty keeps every glyph.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub keep_glyphs: Vec<String>,
    /// Glyphs whose components become outlines ("Decompose Glyphs").
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub decompose_glyphs: Vec<String>,
    /// Every component becomes outlines ("Decompose Components in Variable Font").
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub decompose_components: bool,
    /// Filters run on each glyph before overlaps are removed ("PreFilter"), such as
    /// `RoundCorner;20`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub pre_filters: Vec<String>,
    /// Filters run on each glyph after overlaps are removed ("Filter").
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub filters: Vec<String>,
    /// Overlaps stay, even when the export removes them ("Remove Overlap" off).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub keep_overlaps: bool,
}

impl GlyphProcessing {
    pub fn is_empty(&self) -> bool {
        *self == Self::default()
    }
}

/// The part of one axis a variable font covers, in user coordinates. A missing
/// bound falls back to the axis's own minimum or maximum.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VariableAxisSubset {
    pub tag: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Master {
    /// Stable identifier referenced by layers and kerning. Never shown to users.
    pub id: String,
    pub name: String,
    /// Design-space location keyed by axis tag.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub location: BTreeMap<String, f64>,
    pub metrics: Metrics,
    /// Global guides: drawn in every glyph of this master.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub guides: Vec<Guide>,
    /// Alignment zones for PostScript hinting (blue values).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub alignment_zones: Vec<Zone>,
    /// Standard stem widths for PostScript hinting.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub stems: Vec<Stem>,
    /// OpenType line spacing and underline values set by hand.
    #[serde(default, skip_serializing_if = "VerticalMetrics::is_empty")]
    pub vertical: VerticalMetrics,
    /// Glyphs custom parameters set on this master (Handbook 6.2.6), value text intact.
    /// The OS/2 and post ones are applied on export (see `os2params`); the rest are
    /// kept for Save As .glyphs.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub custom_parameters: Vec<CustomParameter>,
    /// Glyphs' stock master icon (`iconName`, such as `Bold`), kept for Save As
    /// .glyphs. A glyph drawn as the icon is the "Master Icon Glyph Name" parameter.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon_name: Option<String>,
    /// The file it is linked from by a custom parameter; never saved.
    #[serde(skip)]
    pub linked: Option<String>,
}

/// OpenType vertical metrics for one master. Values left unset are worked out by the
/// compiler from the ascender and descender.
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VerticalMetrics {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub typo_ascender: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub typo_descender: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub typo_line_gap: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hhea_ascender: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hhea_descender: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hhea_line_gap: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub win_ascent: Option<f64>,
    /// Positive below the baseline, as in the OS/2 table.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub win_descent: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub underline_thickness: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub underline_position: Option<f64>,
    /// vhea ascender, descender and line gap for vertical typesetting (Glyphs'
    /// `vheaVertAscender`…). Unset: half the em above and below, as ufo2ft does.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub vhea_ascender: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub vhea_descender: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub vhea_line_gap: Option<f64>,
}

impl VerticalMetrics {
    pub fn is_empty(&self) -> bool {
        *self == Self::default()
    }

    /// Every value, in a fixed order, to work on them together (interpolation).
    pub fn values_mut(&mut self) -> [&mut Option<f64>; 13] {
        [
            &mut self.typo_ascender,
            &mut self.typo_descender,
            &mut self.typo_line_gap,
            &mut self.hhea_ascender,
            &mut self.hhea_descender,
            &mut self.hhea_line_gap,
            &mut self.win_ascent,
            &mut self.win_descent,
            &mut self.underline_thickness,
            &mut self.underline_position,
            &mut self.vhea_ascender,
            &mut self.vhea_descender,
            &mut self.vhea_line_gap,
        ]
    }
}

/// A vertical metric with a name and the glyphs it is for.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NamedMetric {
    pub name: String,
    /// See [`crate::scope`]; empty: every glyph.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub filter: String,
    /// Position and overshoot, by master id.
    #[serde(default)]
    pub values: BTreeMap<String, Zone>,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Metrics {
    pub ascender: f64,
    pub cap_height: f64,
    pub x_height: f64,
    pub descender: f64,
    #[serde(default)]
    pub italic_angle: f64,
}

impl Default for Metrics {
    fn default() -> Self {
        Self {
            ascender: 800.0,
            cap_height: 700.0,
            x_height: 500.0,
            descender: -200.0,
            italic_angle: 0.0,
        }
    }
}

/// A colour label on a glyph or layer, to organise work (Glyphs Handbook 5.3.5): one
/// of Glyphs' twelve colours by index, or a colour of its own. Saved as a number or an
/// `[r, g, b, a]` array.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum ColorLabel {
    Index(u8),
    Rgba([u8; 4]),
}

/// Glyphs' twelve label colours, by index: name and RGB.
pub const COLOR_LABELS: [(&str, [u8; 3]); 12] = [
    ("Red", [247, 74, 74]),
    ("Orange", [247, 151, 54]),
    ("Brown", [168, 115, 66]),
    ("Yellow", [247, 222, 54]),
    ("Light Green", [140, 214, 87]),
    ("Dark Green", [58, 156, 80]),
    ("Cyan", [79, 201, 219]),
    ("Blue", [51, 117, 230]),
    ("Purple", [148, 87, 207]),
    ("Pink", [237, 101, 170]),
    ("Light Gray", [189, 189, 189]),
    ("Dark Gray", [110, 110, 110]),
];

impl ColorLabel {
    /// The label as RGBA, for drawing and for UFO's `public.markColor`.
    pub fn rgba(self) -> [u8; 4] {
        match self {
            ColorLabel::Index(i) => {
                let [r, g, b] = COLOR_LABELS
                    .get(usize::from(i))
                    .map_or([128, 128, 128], |c| c.1);
                [r, g, b, 255]
            }
            ColorLabel::Rgba(c) => c,
        }
    }

    /// One of the twelve when the colour matches it exactly, else the colour itself.
    pub fn from_rgba(c: [u8; 4]) -> ColorLabel {
        COLOR_LABELS
            .iter()
            .position(|(_, rgb)| *rgb == [c[0], c[1], c[2]] && c[3] == 255)
            .map_or(ColorLabel::Rgba(c), |i| ColorLabel::Index(i as u8))
    }

    /// A valid label: an index 0–11, or any colour.
    pub fn is_valid(self) -> bool {
        !matches!(self, ColorLabel::Index(i) if usize::from(i) >= COLOR_LABELS.len())
    }
}

/// The categories a glyph can be given (Glyphs' names).
pub const GLYPH_CATEGORIES: &[&str] = &[
    "Letter",
    "Number",
    "Punctuation",
    "Symbol",
    "Separator",
    "Mark",
    "Other",
];

/// The cases a glyph can be given (Glyphs' names).
pub const GLYPH_CASES: &[&str] = &["noCase", "upper", "lower", "smallCaps", "minor", "other"];

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Glyph {
    pub name: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub unicodes: Vec<Codepoint>,
    #[serde(default = "yes", skip_serializing_if = "is_true")]
    pub export: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub left_group: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub right_group: Option<String>,
    /// Groups for vertical kerning: the one for this glyph's top edge and the one
    /// for its bottom edge.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub top_group: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bottom_group: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tags: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    /// When the glyph last changed (SMO-55), in UTC as `YYYY-MM-DDTHH:MM:SSZ`; set by
    /// every recorded edit of the glyph and kept through Glyphs' `lastChange`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_change: Option<String>,
    /// The name this glyph carries in exported fonts when production names are used.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub production_name: Option<String>,
    /// Writing direction set for this glyph; `None` takes it from glyph data.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub direction: Option<WritingDirection>,
    /// Glyph property overrides (SMO-54), in Glyphs' terms; `None` takes the value from
    /// glyph data. Category: one of [`GLYPH_CATEGORIES`].
    #[serde(default, rename = "category", skip_serializing_if = "Option::is_none")]
    pub category_override: Option<String>,
    /// Subcategory such as Nonspacing, Ligature or Fraction.
    #[serde(
        default,
        rename = "subCategory",
        skip_serializing_if = "Option::is_none"
    )]
    pub subcategory_override: Option<String>,
    /// Case: one of [`GLYPH_CASES`].
    #[serde(default, rename = "case", skip_serializing_if = "Option::is_none")]
    pub case_override: Option<String>,
    /// Script in Glyphs' lowercase form, such as `latin` or `arabic`.
    #[serde(default, rename = "script", skip_serializing_if = "Option::is_none")]
    pub script_override: Option<String>,
    /// The name glyphs sort by in Font View instead of their own.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sort_name: Option<String>,
    /// The glyph's colour label (SMO-52).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color_label: Option<ColorLabel>,
    /// A locked glyph refuses every edit until it is unlocked.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub locked: bool,
    /// Never autohint this glyph: without manual hints it gets no PostScript hints.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub no_autohint: bool,
    /// For a smart glyph: the axes components of it can be set on.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub smart_axes: Vec<SmartAxis>,
    /// One layer per master, plus any brace (intermediate), bracket (alternate) and
    /// smart pole layers.
    pub layers: Vec<Layer>,
    /// Bitmap pictures for the sbix table (S63), one per pixel size.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub bitmaps: Vec<GlyphBitmap>,
    /// A drawing for the SVG table (S63).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub svg: Option<GlyphSvg>,
    /// The TrueType outline data (`glyf` entry, as [`crate::truetype::encode`] writes
    /// it) of a hinted glyph from a compiled font (SMO-477). Its instructions go back
    /// into an export whose outline for this glyph is still the same.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tt_code: Option<String>,
    /// The file it is linked from by a custom parameter; never saved.
    #[serde(skip)]
    pub linked: Option<String>,
}

/// A PNG picture of a glyph at one pixel size (an sbix strike). Like a layer image,
/// the file is referenced by path, relative to the font file where possible.
/// A glyph's writing direction (Glyphs' `direction`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum WritingDirection {
    #[serde(rename = "LTR")]
    Ltr,
    #[serde(rename = "RTL")]
    Rtl,
    #[serde(rename = "BIDI")]
    Bidi,
}

impl WritingDirection {
    /// From a Glyphs value (`LTR`, `RTL`, `BIDI`), any case.
    pub fn parse(s: &str) -> Option<Self> {
        match s.trim().to_ascii_uppercase().as_str() {
            "LTR" => Some(Self::Ltr),
            "RTL" => Some(Self::Rtl),
            "BIDI" => Some(Self::Bidi),
            _ => None,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Ltr => "LTR",
            Self::Rtl => "RTL",
            Self::Bidi => "BIDI",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GlyphBitmap {
    /// The pixel size (pixels per em) this picture is drawn for.
    pub ppem: u16,
    pub path: String,
    /// Position of the picture's bottom-left corner, in font units. Each image pixel
    /// covers units-per-em / ppem font units.
    #[serde(default)]
    pub x: f64,
    #[serde(default)]
    pub y: f64,
}

/// An SVG drawing of a glyph, placed like a layer image: its bottom-left corner at
/// (x, y) in font units, one SVG unit per font unit times `scale`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GlyphSvg {
    pub path: String,
    #[serde(default)]
    pub x: f64,
    #[serde(default)]
    pub y: f64,
    #[serde(default = "one")]
    pub scale: f64,
}

fn yes() -> bool {
    true
}
fn is_true(b: &bool) -> bool {
    *b
}

impl Glyph {
    pub fn new(name: impl Into<String>, unicodes: Vec<Codepoint>) -> Self {
        Self {
            linked: None,
            no_autohint: false,
            name: name.into(),
            unicodes,
            export: true,
            left_group: None,
            right_group: None,
            top_group: None,
            bottom_group: None,
            tags: Vec::new(),
            note: None,
            last_change: None,
            production_name: None,
            direction: None,
            category_override: None,
            subcategory_override: None,
            case_override: None,
            script_override: None,
            sort_name: None,
            color_label: None,
            locked: false,
            smart_axes: Vec::new(),
            layers: Vec::new(),
            bitmaps: Vec::new(),
            svg: None,
            tt_code: None,
        }
    }

    /// A layer by key: a master id gives that master's own layer; the id of a brace or
    /// bracket layer (such as `m01~2`) gives that layer.
    pub fn layer(&self, key: &str) -> Option<&Layer> {
        self.layers.iter().find(|l| l.matches(key))
    }

    pub fn layer_mut(&mut self, key: &str) -> Option<&mut Layer> {
        self.layers.iter_mut().find(|l| l.matches(key))
    }

    /// Brace (intermediate) layers.
    pub fn brace_layers(&self) -> impl Iterator<Item = &Layer> {
        self.layers.iter().filter(|l| l.location.is_some())
    }

    /// Bracket (alternate) layers.
    pub fn bracket_layers(&self) -> impl Iterator<Item = &Layer> {
        self.layers.iter().filter(|l| !l.bracket.is_empty())
    }

    /// Smart pole layers.
    pub fn smart_layers(&self) -> impl Iterator<Item = &Layer> {
        self.layers.iter().filter(|l| l.smart.is_some())
    }

    /// Whether components of this glyph can be set on smart axes.
    pub fn is_smart(&self) -> bool {
        !self.smart_axes.is_empty()
    }

    /// The distinct bracket ranges this glyph has alternates for, in first-seen order.
    pub fn bracket_groups(&self) -> Vec<Vec<AxisRange>> {
        let mut groups: Vec<Vec<AxisRange>> = Vec::new();
        for l in self.bracket_layers() {
            if !groups.contains(&l.bracket) {
                groups.push(l.bracket.clone());
            }
        }
        groups
    }

    /// A fresh id for a new brace or bracket layer belonging to `master_id`.
    pub fn new_layer_id(&self, master_id: &str) -> String {
        (1..)
            .map(|n| format!("{master_id}~{n}"))
            .find(|id| !self.layers.iter().any(|l| l.id.as_deref() == Some(id)))
            .expect("an unused id")
    }

    /// The category from glyph data: the first code point, or the name for unencoded
    /// glyphs. [`Glyph::category`] applies the overrides on top.
    pub fn auto_category(&self) -> Category {
        // Custom glyph data comes before the built-in data (SMO-57).
        if let Some(c) = self
            .custom_entry()
            .as_ref()
            .and_then(crate::customdata::category_of)
        {
            return c;
        }
        match self.unicodes.first() {
            Some(cp) => glyphdata::category(cp.0),
            None => glyphdata::category_for_name(&self.name),
        }
    }

    /// The glyph's category: the category and case overrides if set, else glyph data.
    /// Letters split into Uppercase, Lowercase and other Letter by their case.
    pub fn category(&self) -> Category {
        let auto = self.auto_category();
        let base = match self.category_override.as_deref() {
            Some("Mark") => Category::Mark,
            Some("Number") => Category::Number,
            Some("Punctuation") => Category::Punctuation,
            Some("Symbol") => Category::Symbol,
            Some("Separator") => Category::Separator,
            Some("Other") => Category::Other,
            Some("Letter") if !auto.is_letter() => Category::Letter,
            _ => auto,
        };
        if !base.is_letter() {
            return base;
        }
        match self.case_override.as_deref() {
            Some("upper") => Category::Uppercase,
            Some("lower") => Category::Lowercase,
            Some(_) => Category::Letter,
            None => base,
        }
    }

    /// The subcategory: the override if set, else glyph data (empty when none).
    pub fn subcategory(&self) -> String {
        match &self.subcategory_override {
            Some(s) => s.clone(),
            None => self
                .custom_entry()
                .and_then(|e| e.sub_category)
                .unwrap_or_else(|| {
                    glyphdata::subcategory(self.unicodes.first().map(|c| c.0), &self.name)
                        .to_string()
                }),
        }
    }

    /// This glyph's entry in the open font's custom glyph data, if it has one.
    pub fn custom_entry(&self) -> Option<crate::customdata::CustomEntry> {
        crate::customdata::lookup(&self.name, self.unicodes.first().map(|c| c.0))
    }

    /// The script as Font View shows it ("Latin", "Arabic"): the override if set, else
    /// glyph data.
    pub fn script(&self) -> String {
        match self
            .script_override
            .clone()
            .or_else(|| self.custom_entry().and_then(|e| e.script))
        {
            Some(s) => {
                let mut c = s.chars();
                c.next()
                    .map(|f| f.to_uppercase().chain(c).collect())
                    .unwrap_or_default()
            }
            None => glyphdata::script_of(self).to_string(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Layer {
    /// The master this layer belongs to. For brace and bracket layers it is the master
    /// they were made from (and, for bracket layers, the master they replace).
    pub master_id: String,
    /// Set for brace and bracket layers only, e.g. `m01~1`; master layers are found by
    /// their master id.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    /// Brace (intermediate) layer: its own design-space location (by axis tag), which
    /// adds a source to the glyph's interpolation.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub location: Option<BTreeMap<String, f64>>,
    /// Bracket (alternate) layer: replaces `master_id`'s layer wherever the location is
    /// inside every one of these ranges.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub bracket: Vec<AxisRange>,
    /// Smart pole layer: its position on the glyph's smart axes (by axis name). The
    /// glyph's master layer is the pole at every axis' minimum.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub smart: Option<BTreeMap<String, f64>>,
    /// Colour layer: drawn in colour on top of the glyph's other colour layers of the
    /// same master, in layer order (COLR). Every master has the same colour layers.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<crate::color::ColorInfo>,
    pub width: f64,
    /// Vertical advance for vertical typesetting (Glyphs' `vertWidth`). Unset: the
    /// master's typo ascender minus its typo descender.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub vert_width: Option<f64>,
    /// How far the vertical origin sits below the typo ascender (Glyphs'
    /// `vertOrigin`). Unset: the origin is at the typo ascender.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub vert_origin: Option<f64>,
    /// This layer's own colour label (SMO-52), drawn beside the glyph's.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color_label: Option<ColorLabel>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub shapes: Vec<Shape>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub anchors: Vec<Anchor>,
    #[serde(default, skip_serializing_if = "MetricsKeys::is_empty")]
    pub metrics_keys: MetricsKeys,
    /// Local guides: drawn only in this layer.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub guides: Vec<Guide>,
    /// Manual PostScript stem hints, exported with CFF outlines.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub hints: Vec<Hint>,
    /// Manual TrueType hints (SMO-72), attached to nodes, as Glyphs' TT Instructor
    /// places them.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tt_hints: Vec<TtHint>,
    /// A reference drawing behind the outline (a previous version or a scan).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub background: Option<Background>,
    /// A backup layer: a saved version of this master's drawing, by name. It isn't
    /// exported, interpolated or checked; it's kept for reference.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub backup: Option<String>,
    /// Corner, cap and segment components placed on this layer's paths.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub parts: Vec<crate::parts::PathPart>,
    /// Review notes on the canvas (S32): never exported.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub annotations: Vec<Annotation>,
    /// Contexts of contextual anchors (`*top`), by anchor name, written as in Glyphs
    /// (`f *`): where marks attach to that anchor instead (Handbook 3.5.6).
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub anchor_contexts: BTreeMap<String, String>,
    /// A placed image, such as a scan to trace (S33): never exported.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub image: Option<LayerImage>,
    /// Higher-order interpolation (S40): curves some nodes follow on their way to
    /// the next master up an axis.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub hoi: Vec<crate::hoi::HoiCurve>,
}

/// What an annotation draws.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AnnotationKind {
    Text,
    Arrow,
    Circle,
    Plus,
    Minus,
}

/// A note or correction mark on a glyph layer.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Annotation {
    pub kind: AnnotationKind,
    pub x: f64,
    pub y: f64,
    /// Text annotations: the note.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub text: String,
    /// Arrows: the direction they point, in degrees (0 points right).
    #[serde(default, skip_serializing_if = "is_zero")]
    pub angle: f64,
    /// Text: box width; circles: diameter. 0 means the default size.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub size: f64,
}

fn is_zero(v: &f64) -> bool {
    *v == 0.0
}

/// An image placed on a layer. The path is kept as given (relative to the font
/// file where possible), so images in a folder next to the font travel with it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LayerImage {
    pub path: String,
    /// Position of the image's bottom-left corner, in font units.
    pub x: f64,
    pub y: f64,
    /// Scale: 1 draws one image point per font unit.
    #[serde(default = "one")]
    pub scale_x: f64,
    #[serde(default = "one")]
    pub scale_y: f64,
    /// Rotation in degrees, counter-clockwise, around the bottom-left corner.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub angle: f64,
    /// The part of the image shown, in image points from its bottom-left corner:
    /// [x, y, width, height]. `None` shows the whole image.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub crop: Option<[f64; 4]>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub locked: bool,
    /// How far the picture is faded in the editor, in percent; `None` is the usual 45.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fade: Option<f64>,
}

fn one() -> f64 {
    1.0
}

/// A straight guide line through `(x, y)` at `angle` degrees from horizontal.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Guide {
    pub x: f64,
    pub y: f64,
    #[serde(default)]
    pub angle: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub locked: bool,
    /// A measurement guide (SMO-37): the distances between its crossings with the
    /// outline are shown whenever guides are (Glyphs `showMeasurement`).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub show_measurement: bool,
    /// The angle can't be changed by dragging or typing.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub angle_locked: bool,
    /// What a layer's guide moves with when its sidebearings or width change; unset,
    /// it stays where it is.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub follows: Option<GuideSide>,
    /// A master's guide shows only in these glyphs: names separated by spaces, `*`
    /// standing for any text. Unset, it shows in every glyph.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub glyphs: Option<String>,
}

/// The side of a glyph a guide keeps its distance to.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum GuideSide {
    Left,
    Right,
    /// Both: the guide stays in the same place between them.
    Both,
}

/// The reference drawing behind a layer's outline: shapes and anchors kept aside so
/// the designer can trace over them without them exporting.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Background {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub shapes: Vec<Shape>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub anchors: Vec<Anchor>,
}

impl Background {
    pub fn is_empty(&self) -> bool {
        self.shapes.is_empty() && self.anchors.is_empty()
    }
}

impl Font {
    /// One direction's kerning, per master id.
    pub fn kerning_in(&self, direction: KernDirection) -> &BTreeMap<String, Vec<KernPair>> {
        match direction {
            KernDirection::Ltr => &self.kerning,
            KernDirection::Rtl => &self.kerning_rtl,
            KernDirection::Vertical => &self.kerning_vertical,
        }
    }

    pub fn kerning_in_mut(
        &mut self,
        direction: KernDirection,
    ) -> &mut BTreeMap<String, Vec<KernPair>> {
        match direction {
            KernDirection::Ltr => &mut self.kerning,
            KernDirection::Rtl => &mut self.kerning_rtl,
            KernDirection::Vertical => &mut self.kerning_vertical,
        }
    }

    /// All three kerning tables, for edits that reach every pair (renames, scaling).
    pub fn kerning_tables_mut(&mut self) -> [&mut BTreeMap<String, Vec<KernPair>>; 3] {
        [
            &mut self.kerning,
            &mut self.kerning_rtl,
            &mut self.kerning_vertical,
        ]
    }

    /// Whether the font has vertical metrics: a layer with a vertical width or origin,
    /// or a master with vhea values. Export then writes vhea and vmtx.
    pub fn uses_vertical_metrics(&self) -> bool {
        self.masters.iter().any(|m| {
            m.vertical.vhea_ascender.is_some()
                || m.vertical.vhea_descender.is_some()
                || m.vertical.vhea_line_gap.is_some()
        }) || self.glyphs.iter().any(|g| {
            g.layers
                .iter()
                .any(|l| l.vert_width.is_some() || l.vert_origin.is_some())
        }) || self.kerning_vertical.values().any(|p| !p.is_empty())
    }
}

impl Layer {
    pub fn new(master_id: impl Into<String>, width: f64) -> Self {
        Self {
            master_id: master_id.into(),
            id: None,
            location: None,
            bracket: Vec::new(),
            smart: None,
            color: None,
            width,
            vert_width: None,
            vert_origin: None,
            color_label: None,
            shapes: Vec::new(),
            anchors: Vec::new(),
            metrics_keys: MetricsKeys::default(),
            guides: Vec::new(),
            hints: Vec::new(),
            tt_hints: Vec::new(),
            background: None,
            backup: None,
            parts: Vec::new(),
            annotations: Vec::new(),
            anchor_contexts: BTreeMap::new(),
            image: None,
            hoi: Vec::new(),
        }
    }

    pub fn is_empty(&self) -> bool {
        self.shapes.is_empty()
    }

    /// A master's own layer (not a brace or bracket layer).
    pub fn is_master(&self) -> bool {
        self.id.is_none()
    }

    /// The key that finds this layer with [`Glyph::layer`].
    pub fn key(&self) -> &str {
        self.id.as_deref().unwrap_or(&self.master_id)
    }

    fn matches(&self, key: &str) -> bool {
        match &self.id {
            Some(id) => id == key,
            None => self.master_id == key,
        }
    }

    /// A short label: `{wght 550}` for a brace layer, `[wght 600–]` for a bracket layer.
    pub fn label(&self) -> Option<String> {
        if let Some(loc) = &self.location {
            let parts: Vec<String> = loc
                .iter()
                .map(|(t, v)| format!("{t} {}", fmt_num(*v)))
                .collect();
            return Some(format!("{{{}}}", parts.join(", ")));
        }
        if !self.bracket.is_empty() {
            let parts: Vec<String> = self.bracket.iter().map(AxisRange::to_string).collect();
            return Some(format!("[{}]", parts.join(", ")));
        }
        if let Some(pole) = &self.smart {
            let parts: Vec<String> = pole
                .iter()
                .map(|(a, v)| format!("{a} {}", fmt_num(*v)))
                .collect();
            return Some(format!("Pole {}", parts.join(", ")));
        }
        None
    }
}

/// An axis range for bracket layers, in design units: `min <= value <= max`, where a
/// missing bound is open.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AxisRange {
    pub tag: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max: Option<f64>,
}

impl AxisRange {
    pub fn contains(&self, v: f64) -> bool {
        self.min.is_none_or(|m| v >= m) && self.max.is_none_or(|m| v <= m)
    }
}

impl fmt::Display for AxisRange {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match (self.min, self.max) {
            (Some(a), Some(b)) => write!(f, "{} {}–{}", self.tag, fmt_num(a), fmt_num(b)),
            (Some(a), None) => write!(f, "{} {}–", self.tag, fmt_num(a)),
            (None, Some(b)) => write!(f, "{} –{}", self.tag, fmt_num(b)),
            (None, None) => write!(f, "{} any", self.tag),
        }
    }
}

/// Whether `loc` (design units by tag; missing axes at their default) is inside every range.
pub fn in_bracket(font: &Font, ranges: &[AxisRange], loc: &BTreeMap<String, f64>) -> bool {
    ranges.iter().all(|r| {
        let v = loc
            .get(&r.tag)
            .copied()
            .or_else(|| {
                font.axes
                    .iter()
                    .find(|a| a.tag == r.tag)
                    .map(|a| crate::designspace::design_bounds(a).1)
            })
            .unwrap_or(0.0);
        r.contains(v)
    })
}

/// Metrics keys such as `=n` or `=|H` that link sidebearings to other glyphs.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MetricsKeys {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub left: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub right: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub width: Option<String>,
}

impl MetricsKeys {
    pub fn is_empty(&self) -> bool {
        self.left.is_none() && self.right.is_none() && self.width.is_none()
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Shape {
    Path(Path),
    #[serde(rename_all = "camelCase")]
    Component {
        base: String,
        /// Affine transform `[xx, xy, yx, yy, dx, dy]`.
        #[serde(default = "identity", skip_serializing_if = "is_identity")]
        transform: [f64; 6],
        /// For a smart component: its value on each of the base glyph's smart axes
        /// (axes left out sit at their minimum).
        #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
        smart: BTreeMap<String, f64>,
        /// Whether the component is placed by its anchors (true) or by hand (false).
        #[serde(default = "yes", skip_serializing_if = "is_true")]
        align: bool,
        /// The anchor it attaches to when that isn't the plain one, such as
        /// `top_viet` for a mark whose own anchor is `_top` (SMO-89, Handbook 9.1.7).
        #[serde(default, skip_serializing_if = "Option::is_none")]
        anchor: Option<String>,
        /// Locked (SMO-62, Handbook 9.1.9): it stays where it is when the layer is
        /// edited; it can still be selected, and unlocked again.
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        locked: bool,
    },
}

impl Shape {
    /// A plain component of `base`, aligned by its anchors.
    pub fn component(base: impl Into<String>, transform: [f64; 6]) -> Shape {
        Shape::Component {
            base: base.into(),
            transform,
            smart: BTreeMap::new(),
            align: true,
            anchor: None,
            locked: false,
        }
    }
}

/// An axis of a smart glyph (one used as a smart component), such as "Width" from
/// 0 to 100. The master layer sits at every axis' minimum; pole layers sit elsewhere.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SmartAxis {
    pub name: String,
    pub min: f64,
    pub max: f64,
}

pub const IDENTITY: [f64; 6] = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0];
fn identity() -> [f64; 6] {
    IDENTITY
}
fn is_identity(t: &[f64; 6]) -> bool {
    *t == IDENTITY
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Path {
    #[serde(default = "yes")]
    pub closed: bool,
    pub nodes: Vec<Node>,
    /// Locked paths can't be selected for editing; the flag travels with the file.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub locked: bool,
    /// Drawn with a pen of this stroke instead of filled (expanded to outlines on
    /// export).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stroke: Option<crate::stroke::PathStroke>,
    /// A mask: this path is subtracted from every shape below it (non-destructive).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub mask: bool,
    /// What the designer calls this shape, such as "Crossbar". Empty for none.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub name: String,
}

/// A point on an outline. Serialised compactly as `"x y kind [smooth [g2]]"`,
/// e.g. `"120 0 line"`, `"300 700 curve smooth"` or `"300 700 curve smooth g2"`, to
/// keep files readable.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Node {
    pub x: f64,
    pub y: f64,
    pub kind: NodeKind,
    pub smooth: bool,
    /// Super-smooth (G2): the node is kept where the curvature on both sides is the
    /// same (see `harmonize`). Always smooth too.
    pub g2: bool,
}

impl Node {
    pub fn new(x: f64, y: f64, kind: NodeKind) -> Self {
        Self {
            x,
            y,
            kind,
            smooth: false,
            g2: false,
        }
    }
    pub fn on_curve(&self) -> bool {
        self.kind != NodeKind::OffCurve
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NodeKind {
    Line,
    Curve,
    QCurve,
    OffCurve,
}

impl NodeKind {
    fn as_str(self) -> &'static str {
        match self {
            NodeKind::Line => "line",
            NodeKind::Curve => "curve",
            NodeKind::QCurve => "qcurve",
            NodeKind::OffCurve => "offcurve",
        }
    }
}

fn fmt_num(v: f64) -> String {
    if v.fract() == 0.0 && v.abs() < 1e15 {
        format!("{}", v as i64)
    } else {
        // Shortest representation that parses back to exactly the same value.
        format!("{v}")
    }
}

impl fmt::Display for Node {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "{} {} {}",
            fmt_num(self.x),
            fmt_num(self.y),
            self.kind.as_str()
        )?;
        if self.smooth || self.g2 {
            f.write_str(" smooth")?;
        }
        if self.g2 {
            f.write_str(" g2")?;
        }
        Ok(())
    }
}

impl FromStr for Node {
    type Err = String;
    fn from_str(s: &str) -> Result<Self, Self::Err> {
        let mut it = s.split_whitespace();
        let mut num = |what: &str| -> Result<f64, String> {
            it.next()
                .ok_or_else(|| format!("point \"{s}\" is missing {what}"))?
                .parse::<f64>()
                .map_err(|_| format!("point \"{s}\" has an invalid {what}"))
        };
        let x = num("x")?;
        let y = num("y")?;
        let mut rest = s.split_whitespace().skip(2);
        let kind = match rest.next() {
            Some("line") => NodeKind::Line,
            Some("curve") => NodeKind::Curve,
            Some("qcurve") => NodeKind::QCurve,
            Some("offcurve") => NodeKind::OffCurve,
            other => return Err(format!("point \"{s}\" has unknown kind {other:?}")),
        };
        let (mut smooth, mut g2) = (false, false);
        for flag in rest {
            match flag {
                "smooth" => smooth = true,
                "g2" => g2 = true,
                other => return Err(format!("point \"{s}\" has unknown flag \"{other}\"")),
            }
        }
        Ok(Node {
            x,
            y,
            kind,
            smooth: smooth || g2,
            g2,
        })
    }
}

impl Serialize for Node {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.collect_str(self)
    }
}

impl<'de> Deserialize<'de> for Node {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        let s = String::deserialize(d)?;
        s.parse().map_err(serde::de::Error::custom)
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Anchor {
    pub name: String,
    pub x: f64,
    pub y: f64,
}

/// Which of a font's three kerning tables.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum KernDirection {
    #[default]
    Ltr,
    Rtl,
    Vertical,
}

impl KernDirection {
    pub const ALL: [KernDirection; 3] = [Self::Ltr, Self::Rtl, Self::Vertical];
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct KernPair {
    /// Glyph name, or `@group` for a kerning group.
    pub left: String,
    pub right: String,
    pub value: f64,
}

/// A Unicode code point, serialised as an uppercase hex string such as `"0041"`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Codepoint(pub u32);

impl Codepoint {
    pub fn char(self) -> Option<char> {
        char::from_u32(self.0)
    }
}

impl fmt::Display for Codepoint {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{:04X}", self.0)
    }
}

impl Serialize for Codepoint {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.collect_str(self)
    }
}

impl<'de> Deserialize<'de> for Codepoint {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        let s = String::deserialize(d)?;
        u32::from_str_radix(s.trim_start_matches("U+"), 16)
            .ok()
            .filter(|v| char::from_u32(*v).is_some())
            .map(Codepoint)
            .ok_or_else(|| {
                serde::de::Error::custom(format!("\"{s}\" is not a valid Unicode code point"))
            })
    }
}

impl Font {
    /// The layer a static font at `master_id`'s location uses: the master's bracket
    /// layer if that location is inside its ranges, otherwise the master layer.
    pub fn static_layer(&self, glyph: &str, master_id: &str) -> Option<&Layer> {
        let g = self.glyph(glyph)?;
        let loc = &self.master(master_id)?.location;
        g.bracket_layers()
            .find(|l| l.master_id == master_id && in_bracket(self, &l.bracket, loc))
            .or_else(|| g.layer(master_id))
    }

    /// A new, empty single-master font with the given glyph set.
    pub fn new(family_name: impl Into<String>, codepoints: impl IntoIterator<Item = u32>) -> Self {
        let master = Master {
            linked: None,
            id: "m01".into(),
            name: "Regular".into(),
            location: BTreeMap::new(),
            metrics: Metrics::default(),
            guides: Vec::new(),
            alignment_zones: Vec::new(),
            stems: Vec::new(),
            vertical: Default::default(),
            custom_parameters: Vec::new(),
            icon_name: None,
        };
        let glyphs = codepoints
            .into_iter()
            .map(|cp| {
                let mut g = Glyph::new(glyphdata::name_for(cp), vec![Codepoint(cp)]);
                let width = if cp == 0x20 { 250.0 } else { 600.0 };
                g.layers.push(Layer::new(&master.id, width));
                g
            })
            .collect();
        Font {
            info: FontInfo {
                name_properties: Vec::new(),
                export_kern_table: false,
                gasp: Vec::new(),
                family_name: family_name.into(),
                localized_family_names: BTreeMap::new(),
                units_per_em: 1000,
                version_major: 1,
                version_minor: 0,
                designer: None,
                copyright: None,
                vendor_id: None,
                designer_url: None,
                manufacturer: None,
                manufacturer_url: None,
                license: None,
                license_url: None,
                description: None,
                trademark: None,
                sample_text: None,
                date: None,
                hinting: None,
                ps_hinting: None,
                control_instructions: String::new(),
                grid: None,
                use_typo_metrics: false,
                custom_parameters: Vec::new(),
                virtual_masters: Vec::new(),
                numbers: BTreeMap::new(),
                named_metrics: Vec::new(),
                stem_filters: BTreeMap::new(),
                dimensions: BTreeMap::new(),
                cid: None,
                keyboard_increments: None,
                disables_automatic_alignment: false,
                disables_nice_names: false,
                glyphs_version: None,
            },
            axes: Vec::new(),
            masters: vec![master],
            glyphs,
            instances: Vec::new(),
            kerning: BTreeMap::new(),
            kerning_rtl: BTreeMap::new(),
            kerning_vertical: BTreeMap::new(),
            features: String::new(),
            notes: String::new(),
            feature_settings: FeatureSettings::default(),
            palettes: Vec::new(),
            master_palettes: BTreeMap::new(),
            filters: Vec::new(),
            variable_fonts: Vec::new(),
            export_presets: Vec::new(),
        }
    }

    pub fn glyph(&self, name: &str) -> Option<&Glyph> {
        self.glyphs.iter().find(|g| g.name == name)
    }

    pub fn glyph_mut(&mut self, name: &str) -> Option<&mut Glyph> {
        self.glyphs.iter_mut().find(|g| g.name == name)
    }

    pub fn master(&self, id: &str) -> Option<&Master> {
        self.masters.iter().find(|m| m.id == id)
    }

    /// Checks structural invariants: unique names, layers reference real masters,
    /// every glyph has a layer for every master. Components may point at missing glyphs
    /// (they are drawn as placeholders and left out of exports; see `badrefs`).
    /// The number of colours in each palette (0 without palettes).
    pub fn palette_size(&self) -> usize {
        self.palettes.first().map_or(0, Vec::len)
    }

    pub fn validate(&self) -> crate::Result<()> {
        use std::collections::HashSet;
        let bad = |m: String| Err(crate::Error::Invalid(m));
        crate::presets::validate(&self.export_presets).map_err(crate::Error::Invalid)?;
        if self.masters.is_empty() {
            return bad("a font needs at least one master".into());
        }
        let master_ids: HashSet<&str> = self.masters.iter().map(|m| m.id.as_str()).collect();
        if master_ids.len() != self.masters.len() {
            return bad("master ids must be unique".into());
        }
        if self.palettes.iter().any(|p| p.len() != self.palette_size()) {
            return bad("every colour palette must have the same number of colours".into());
        }
        let mut names = HashSet::new();
        for g in &self.glyphs {
            if g.name.is_empty() {
                return bad("glyph names cannot be empty".into());
            }
            if !names.insert(g.name.as_str()) {
                return bad(format!("glyph name \"{}\" is used twice", g.name));
            }
        }
        let tags: HashSet<&str> = self.axes.iter().map(|a| a.tag.as_str()).collect();
        for g in &self.glyphs {
            let mut layer_ids = HashSet::new();
            for l in &g.layers {
                if let Some(id) = &l.id {
                    if !id.contains('~') || !layer_ids.insert(id.as_str()) {
                        return bad(format!(
                            "glyph \"{}\" has a bad or repeated layer id \"{id}\"",
                            g.name
                        ));
                    }
                    let kinds = usize::from(l.location.is_some())
                        + usize::from(!l.bracket.is_empty())
                        + usize::from(l.smart.is_some())
                        + usize::from(l.color.is_some())
                        + usize::from(l.backup.is_some());
                    if kinds != 1 {
                        return bad(format!(
                            "layer \"{id}\" of \"{}\" must be one of a brace, bracket, smart pole, colour or backup layer",
                            g.name
                        ));
                    }
                    if let Some(c) = &l.color {
                        if let Some(i) = c.paint.colors().find(|i| {
                            *i != crate::color::TEXT_COLOR && *i as usize >= self.palette_size()
                        }) {
                            return bad(format!(
                                "colour layer \"{id}\" of \"{}\" uses colour {i}, which the palette doesn't have",
                                g.name
                            ));
                        }
                    }
                    if let Some(s) = l.color.as_ref().and_then(|c| c.stroke) {
                        if let Err(e) = s.check(self.palette_size()) {
                            return bad(format!(
                                "colour layer \"{id}\" of \"{}\" has a bad stroke: {e}",
                                g.name
                            ));
                        }
                    }
                    if let Some(pole) = &l.smart {
                        if let Some(a) = pole
                            .keys()
                            .find(|a| !g.smart_axes.iter().any(|s| &s.name == *a))
                        {
                            return bad(format!(
                                "layer \"{id}\" of \"{}\" uses unknown smart axis \"{a}\"",
                                g.name
                            ));
                        }
                    }
                    let used: Vec<&str> = match &l.location {
                        Some(loc) => loc.keys().map(String::as_str).collect(),
                        None => l.bracket.iter().map(|r| r.tag.as_str()).collect(),
                    };
                    if let Some(t) = used.iter().find(|t| !tags.contains(**t)) {
                        return bad(format!(
                            "layer \"{id}\" of \"{}\" uses unknown axis \"{t}\"",
                            g.name
                        ));
                    }
                } else if l.location.is_some()
                    || !l.bracket.is_empty()
                    || l.smart.is_some()
                    || l.color.is_some()
                {
                    return bad(format!(
                        "a brace or bracket layer of \"{}\" has no id",
                        g.name
                    ));
                }
                if !master_ids.contains(l.master_id.as_str()) {
                    return bad(format!(
                        "glyph \"{}\" has a layer for unknown master \"{}\"",
                        g.name, l.master_id
                    ));
                }
            }
            for m in &self.masters {
                if g.layer(&m.id).is_none() {
                    return bad(format!(
                        "glyph \"{}\" has no layer for master \"{}\"",
                        g.name, m.name
                    ));
                }
            }
        }
        Ok(())
    }
}

/// A named location in the design space, exported as its own font (e.g. "SemiBold").
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Instance {
    pub name: String,
    /// Design-space location keyed by axis tag.
    #[serde(default)]
    pub location: BTreeMap<String, f64>,
    #[serde(default = "yes", skip_serializing_if = "is_true")]
    pub export: bool,
    /// OS/2 usWeightClass override; `None` lets export derive it from the axes.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub weight_class: Option<u16>,
    /// OS/2 usWidthClass override; `None` lets export derive it from the axes.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub width_class: Option<u16>,
    /// Style linking (bold/italic flags and the family they link to); `None`
    /// means export derives the style map from the instance name and location.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub style_link: Option<StyleLink>,
    /// Glyph swaps at export ("Rename Glyphs"): each pair trades drawings, so the
    /// first glyph is drawn like the second and the other way round.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub rename_glyphs: Vec<[String; 2]>,
    /// Glyphs left out of this export ("Remove Glyphs").
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub remove_glyphs: Vec<String>,
    /// This instance's own family name, so one source can export several families
    /// (Glyphs "familyNames" / "familyName"). `None` uses the font's family name.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub family_name: Option<String>,
    /// Family names in other languages, keyed by Glyphs language tag ("DEU", "JAN"…).
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub localized_family_names: BTreeMap<String, String>,
    /// Feature code changes for this instance's export (Replace Feature, Remove
    /// Features…; see [`crate::featureedits`]), applied in order.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub feature_parameters: Vec<CustomParameter>,
    /// Glyph processing for this instance's export (Keep Glyphs, Decompose
    /// Glyphs, Filter, PreFilter, Remove Overlap off).
    #[serde(default, flatten)]
    pub processing: GlyphProcessing,
    /// Masters (by name) this instance is interpolated without ("Disable Masters").
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub disabled_masters: Vec<String>,
    /// Whether TrueType autohinting runs for this instance when the export asks for
    /// it ("Autohint"); off exports it unhinted.
    #[serde(default = "yes", skip_serializing_if = "is_true")]
    pub autohint: bool,
    /// Naming overrides: PostScript and full names, style-map family, file name and
    /// name table entries (Glyphs naming parameters).
    #[serde(default, skip_serializing_if = "NameOverrides::is_empty")]
    pub names: NameOverrides,
    /// Glyphs custom parameters set on this instance, value text intact: the OS/2 and
    /// post ones (see `os2params`), which win over the master's and the font's in
    /// this instance's static fonts (SMO-169).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub custom_parameters: Vec<CustomParameter>,
    /// The naming parameters among them that a `.glyphs` file holds as `properties`,
    /// and gets back that way.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub name_properties: Vec<String>,
}

/// An instance's naming overrides. Empty fields use the names export derives.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NameOverrides {
    /// nameID 6 and the CFF FontName ("postscriptFontName").
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub postscript_font_name: Option<String>,
    /// nameID 4, the full font name ("postscriptFullName").
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub full_name: Option<String>,
    /// nameID 18, the Mac compatible full name ("compatibleFullName").
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub compatible_full_name: Option<String>,
    /// nameID 1, the family name for style linking ("styleMapFamilyName").
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub style_map_family_name: Option<String>,
    /// Output file name without extension ("fileName").
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub file_name: Option<String>,
    /// Name records set by hand ("Name Table Entry").
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub records: Vec<NameRecord>,
    /// Axis tags whose STAT label at this instance's location is elidable
    /// ("Elidable STAT Axis Value Name"), like Regular on the weight axis.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub elidable_stat_axes: Vec<String>,
    /// The axis whose STAT entry takes this instance's style name as its display
    /// string ("Style Name as STAT entry"), for an instance that differs from the
    /// origin on that one axis only (Semibold, Condensed).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub style_name_stat_axis: Option<String>,
}

impl NameOverrides {
    pub fn is_empty(&self) -> bool {
        *self == Self::default()
    }
}

/// One name table record ("Name Table Entry"): `nameID; text`, optionally with the
/// platform, encoding and language ids (Windows English Unicode by default).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NameRecord {
    pub name_id: u16,
    pub platform_id: u16,
    pub encoding_id: u16,
    pub language_id: u16,
    pub value: String,
}

impl NameRecord {
    /// Parses Glyphs' syntax: `nameID; text`, `nameID platformID; text` or
    /// `nameID platformID encID langID; text`. Numbers may be decimal, octal (leading
    /// 0) or hexadecimal (0x). Name IDs 1, 2, 3, 5 and 6 are set by export and can't be
    /// overridden here.
    pub fn parse(s: &str) -> Result<Self, String> {
        let (ids, value) = s.split_once(';').ok_or_else(|| {
            format!(
                "\"{}\" needs a semicolon between the name ID and the text, like \"0; © 2026 Me\".",
                s.trim()
            )
        })?;
        let value = value.trim().to_string();
        if value.is_empty() {
            return Err(format!("\"{}\" has no text after the semicolon.", s.trim()));
        }
        let num = |t: &str| -> Result<u16, String> {
            let n = if let Some(h) = t.strip_prefix("0x").or_else(|| t.strip_prefix("0X")) {
                u32::from_str_radix(h, 16)
            } else if t.len() > 1 && t.starts_with('0') {
                u32::from_str_radix(&t[1..], 8)
            } else {
                t.parse::<u32>()
            };
            n.ok()
                .and_then(|n| u16::try_from(n).ok())
                .ok_or_else(|| format!("\"{t}\" isn't a number from 0 to 65535."))
        };
        let nums = ids
            .split_whitespace()
            .map(num)
            .collect::<Result<Vec<u16>, String>>()?;
        let (name_id, platform_id, encoding_id, language_id) = match nums[..] {
            [id] => (id, 3, 1, 0x409),
            [id, 1] => (id, 1, 0, 0),
            [id, 3] => (id, 3, 1, 0x409),
            [_, p] => return Err(format!("Platform {p} isn't supported; use 1 (Mac) or 3 (Windows).")),
            [id, p, e, l] if p == 1 || p == 3 => (id, p, e, l),
            [_, p, _, _] => return Err(format!("Platform {p} isn't supported; use 1 (Mac) or 3 (Windows).")),
            _ => {
                return Err(format!(
                    "\"{}\" should start with a name ID, optionally followed by the platform, or the platform, encoding and language IDs.",
                    ids.trim()
                ))
            }
        };
        if matches!(name_id, 1 | 2 | 3 | 5 | 6) {
            return Err(format!(
                "Name ID {name_id} is set by export; use the instance's names instead."
            ));
        }
        Ok(Self {
            name_id,
            platform_id,
            encoding_id,
            language_id,
            value,
        })
    }

    /// Back to Glyphs' syntax, as short as the ids allow.
    pub fn to_glyphs(&self) -> String {
        let ids = match (self.platform_id, self.encoding_id, self.language_id) {
            (3, 1, 0x409) => self.name_id.to_string(),
            (1, 0, 0) => format!("{} 1", self.name_id),
            (p, e, l) => format!("{} {p} {e} {l}", self.name_id),
        };
        format!("{ids}; {}", self.value)
    }
}

impl Instance {
    /// The family this instance exports under: its own family name, or `font_family`.
    pub fn family<'a>(&'a self, font_family: &'a str) -> &'a str {
        match self.family_name.as_deref().map(str::trim) {
            Some(f) if !f.is_empty() => f,
            _ => font_family,
        }
    }

    /// Whether this instance names a family other than `font_family`.
    pub fn has_own_family(&self, font_family: &str) -> bool {
        self.family(font_family) != font_family
    }
}

/// How an instance participates in the four-style (RIBBI) style map. `base` is
/// the style-map family name the linked styles share (usually the family name).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StyleLink {
    #[serde(default)]
    pub bold: bool,
    #[serde(default)]
    pub italic: bool,
    #[serde(default)]
    pub base: String,
}

#[cfg(test)]
mod name_record_tests {
    use super::NameRecord;

    #[test]
    fn parses_glyphs_name_table_entries() {
        let r = NameRecord::parse("0; © 2026 Me").unwrap();
        assert_eq!(
            (r.name_id, r.platform_id, r.encoding_id, r.language_id),
            (0, 3, 1, 0x409)
        );
        assert_eq!(r.value, "© 2026 Me");
        let mac = NameRecord::parse("9 1; Mac").unwrap();
        assert_eq!(
            (mac.platform_id, mac.encoding_id, mac.language_id),
            (1, 0, 0)
        );
        // Hexadecimal and octal ids.
        let full = NameRecord::parse("0x10 3 1 0x407; Familie").unwrap();
        assert_eq!((full.name_id, full.language_id), (16, 0x407));
        assert_eq!(NameRecord::parse("010; x").unwrap().name_id, 8);
        // Round trip, as short as the ids allow.
        assert_eq!(r.to_glyphs(), "0; © 2026 Me");
        assert_eq!(mac.to_glyphs(), "9 1; Mac");
        assert_eq!(full.to_glyphs(), "16 3 1 1031; Familie");
        assert_eq!(NameRecord::parse(&full.to_glyphs()).unwrap(), full);
        // Mistakes.
        assert!(NameRecord::parse("0 © 2026").is_err());
        assert!(NameRecord::parse("6; MyFont-Bold").is_err());
        assert!(NameRecord::parse("0 2; x").is_err());
        assert!(NameRecord::parse("0;  ").is_err());
        assert!(NameRecord::parse("70000; x").is_err());
    }
}

#[cfg(test)]
mod picture_fade_tests {
    use super::LayerImage;

    #[test]
    fn a_picture_saves_its_fade_only_when_set() {
        let plain: LayerImage = serde_json::from_str(r#"{"path":"a.png","x":0,"y":0}"#).unwrap();
        assert_eq!(plain.fade, None);
        assert!(!serde_json::to_string(&plain).unwrap().contains("fade"));
        let faded = LayerImage {
            fade: Some(70.0),
            ..plain
        };
        let back: LayerImage =
            serde_json::from_str(&serde_json::to_string(&faded).unwrap()).unwrap();
        assert_eq!(back, faded);
    }
}
