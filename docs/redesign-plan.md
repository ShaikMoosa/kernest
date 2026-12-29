# Kernest redesign: build order

Written 2026-12-26 against version 2.25.0. Nothing here is built yet.

Designs: <https://claude.ai/artifact/9YXw8b4o7Ki6MRWYE2bPNq>. Names in `code` are the artboards.

## The order

| Stage | What | Screens | Size | Needs | Linear |
|---|---|---|---|---|---|
| 0 | Groundwork | 0 | L | – | [SMO-532](https://linear.app/smoosa/issue/SMO-532) |
| 1 | Top bar and search | 3 | M | 0 | [SMO-533](https://linear.app/smoosa/issue/SMO-533) |
| 2 | Draw: the main panel | 4 | L | 1 | [SMO-534](https://linear.app/smoosa/issue/SMO-534) |
| 3 | Draw: parts, colour, effects, tracing | 6 | XL | 2 | [SMO-538](https://linear.app/smoosa/issue/SMO-538) |
| 4 | Glyphs | 4 | L | 1 | [SMO-535](https://linear.app/smoosa/issue/SMO-535) |
| 5 | Space and preview | 4 | L | 1 | [SMO-536](https://linear.app/smoosa/issue/SMO-536) |
| 6 | Font | 6 | L | 1 | [SMO-537](https://linear.app/smoosa/issue/SMO-537) |
| 7 | Masters | 3 | XL | 2, 6 | [SMO-539](https://linear.app/smoosa/issue/SMO-539) |
| 8 | Export | 3 | M | 6 | [SMO-540](https://linear.app/smoosa/issue/SMO-540) |
| 9 | Start, settings and help | 10 | L | 1, 8 | [SMO-542](https://linear.app/smoosa/issue/SMO-542) |
| 10 | New abilities | 2 | XL | 2, 4, 5 | [SMO-541](https://linear.app/smoosa/issue/SMO-541) |

Sizes compare the stages with each other. They are not time estimates.

Stages 4, 5 and 6 don't depend on each other, so their order can change. The order above puts the
screens used most first.

## Rules for every stage

1. **Old and new side by side.** The new layout sits behind a setting, *New layout (preview)*, off by
   default. (On by default from the end of stage 9.) Kernest stays releasable after every stage.
2. **Nothing is removed.** The full menu bar stays. Before a stage is done, each of its rows in the
   `FeatureMap` artboard is tried in the app.
3. **Same commands underneath.** New screens call the commands the old ones call. Font data, undo and
   export change only where this plan says so.
4. **Old names still work.** When a label changes, its old name stays findable in search.
5. **Every stage includes** Spanish, Arabic and Chinese text, right-to-left layout, dark mode,
   keyboard use, and the Handbook pages it touches.
6. **Small pull requests.** Each numbered step below is about one pull request, with an
   OpenCodeReview pass before every merge.

---

## Stage 0: Groundwork

No visible change. It comes first because:

- `EditView.tsx` is 5,570 lines, and nearly all of it is one component. The Draw panel can't be
  rearranged safely until that is split.
- `App.tsx` (2,532 lines) holds the tabs, menus and dialogs together.
- The interface has no automated tests, so breakage would only be found by hand.

Steps:

1. Add a small set of interface tests: open the sample font, draw, move a point, undo, kern, export.
2. Split `EditView` into canvas, toolbar, layers and one file per panel section. Behaviour stays the same.
3. Move the menu commands out of `App.tsx` into one list with name, old names, shortcut and place.
   Menus, search and shortcuts all read from it.
4. Build the shared pieces: panel section, switch, segmented control, card, table, selection bar.
5. Add the *New layout (preview)* setting.

**Done when** the tests pass before and after the split, and the app looks identical with the setting off.

## Stage 1: Top bar and search

| Screen | Reuses | New |
|---|---|---|
| `Search` | Menu search, Ctrl+K | Glyphs, settings and Handbook pages in the results; old names |
| `DarkMode` | Light and dark colour tokens | Clearer steps between panel, field and canvas |
| `SmallWindow` | Panels that close below 1200 px | Panels as small cards over the canvas |

Steps:

1. Glyphs / Draw / Space / Masters / Font across the top. Each opens today's screen until its own
   stage arrives: Space opens the text tab, Masters opens the masters page in Font settings.
2. Undo, Redo, Saved, Preview and Export in the top bar. Undo keeps following the tab in front (ADR 0001).
3. Search, dark colours and small windows.

**Done when** every current screen can be reached from the new bar.

## Stage 2: Draw, the main panel

| Screen | Reuses | New |
|---|---|---|
| `DrawShape` | Position, transform, align, layers, spacing | One panel that follows the selection; shape names |
| `DrawPoints` | Path menu, Fit Curve, Harmonize, measuring | Plain names; stem comparison with other letters |
| `DrawAdd` | Existing add commands | One searchable + menu |
| `ViewOptions` | 20 Show items | Three presets |

Steps:

1. Right panel in Figma's order, sections folding to one line.
2. Named toolbar and the bar above the selection.
3. Layers / Glyphs / Parts tabs on the left. Parts is a plain list until stage 3.
4. Point panel, + menu, view presets.
5. Shape names, such as "Crossbar".

**File format:** step 5 adds a name to each path, so the format version goes from 48 to 49. Older
versions of Kernest can't open a font saved after that. It is a separate step so it can wait.

**Done when** the drawing part of the sample-font tour works using only the new panel.

## Stage 3: Draw, the rest

| Screen | Reuses | New |
|---|---|---|
| `DrawParts` | Components, corners, caps, segments, brushes | Picture library, drag in, "Make these 4" |
| `DrawSmart` | Smart components | Short / tall / in-between view |
| `DrawColour` | Colour layers, gradients, palettes | Editing in the panel, copy colours to other letters |
| `DrawEffects` | All filters and their preview | Preview on the letter itself |
| `DrawTrace` | Images, guides, notes, background | Picture fade. *Trace to outline* waits for stage 10 |
| `DrawTech` | Hints, TrueType tools, bitmaps, pixel preview | One view for all of them |

Build in the order colour, parts, smart parts, effects, trace, tech.

Effects still change the outline when applied. Effects that can be switched off later are not in this plan.

**Done when** the Paint, Filter, Smart and Add Component dialogs aren't needed in the new layout.

## Stage 4: Glyphs

| Screen | Reuses | New |
|---|---|---|
| `GlyphsGrid` | Grid, categories, batch actions, palette | Selection bar, "To do" list |
| `GlyphsList` | List columns, smart filters | Filter built beside the list, live count |
| `AddGlyphs` | Add Glyphs, glyph sets, Glyph Info, composites | One browser for all five |
| `Organise` | Rename, order, Paste Special | Before-and-after list |

**Done when** a selection of letters can be edited without opening the Glyph menu.

## Stage 5: Space and preview

| Screen | Reuses | New |
|---|---|---|
| `SpaceWords` | Text tabs, spacing and kerning by drag | Spacing and kerning in one mode, pair list |
| `SpacePairs` | Kerning tab | Letters drawn in every row, list of common pairs not kerned |
| `SpaceGroups` | Left and right groups | Groups as cards, drag between them, overlay |
| `PreviewWindow` | Preview strip, both preview windows, feature preview | One preview for all of them |

Suggested values and suggested groups wait for stage 10. Until then those buttons are not shown.

**Done when** the old Kerning tab and both preview windows have a full replacement.

## Stage 6: Font

| Screen | Reuses | New |
|---|---|---|
| `FontDetails` | General | Font-menu sample, list of what is missing |
| `FontMetrics` | Master heights, line spacing | Dragging the lines |
| `FontStyles` | Instances, variable fonts | A sample of each style, "Suggest a full set" |
| `FontFeatures` | Features editor, snippets | Cards with an on/off switch |
| `FontColours` | Palettes | Live samples, contrast check |
| `FontTech` | "Other", custom parameters, CID, hinting | Cards by purpose |

`FontInfoView.tsx` (2,270 lines) becomes one file per page as each is built.

**Done when** all fields in today's Font settings are found by the new settings search.

## Stage 7: Masters

| Screen | Reuses | New |
|---|---|---|
| `MastersEdit` | Editor canvas, show all masters, variation preview | Several live canvases side by side |
| `MastersMap` | Axes, masters, instances, axis mapping | A map you can drag |
| `MastersCompare` | Compare windows, blend warnings **and the existing automatic fix** | One list, more kinds of fix |

It needs the split canvas from stage 0 and the styles from stage 6. Three live canvases are the main
speed risk, so step 1 is a test with a large font before the design is settled.

**Done when** a three-weight font can be drawn, checked and fixed without leaving Masters.

## Stage 8: Export

| Screen | Reuses | New |
|---|---|---|
| `Export` | Export dialog, presets, UFO export | "Where will you use it?", check before export |
| `ExportCheck` | Font checks | Plain wording, a fix button where a safe fix exists |
| `ExportTest` | **Install for testing and the browser test page, which already exist** | Finish page, website code |

**Done when** a first-time user can export and install without choosing a file format.

## Stage 9: Start, settings and help

| Screen | Reuses | New |
|---|---|---|
| `Welcome2` | Welcome window | One page |
| `Home` | Start window, recent fonts, **the "Aa" picture drawn for `.kernest` folders** | Font cards (other file types need a picture too), "continue where you stopped" |
| `NewFont` | Four-step wizard | One page with live preview |
| `Import` | All import commands | One page with matching |
| `SaveFiles` | Save As, backups, projects | Seeing and restoring a backup inside Kernest |
| `Settings` | Settings dialog | Full page, picture choices |
| `Shortcuts` | Shortcut list and presets | Search by pressing a key, clash warning |
| `Plugins` | Plug-in Manager and plug-in settings | One page |
| `Scripts` | Macro Panel, script list, modules | Full page, examples |
| `HelpHub` | Tour, checklist, What's New, updates | One page. Lessons wait for stage 10 |

These are used least often, so they come late. The guided tour is rewritten here, once the screens it
points at are final.

**Then the switch** (done in stage 9, SMO-542): the new layout becomes the default. The old one stays available for at least one
release and is removed only when you say so.

## Stage 10: New abilities

These are not a new arrangement of old tools. Each needs its own small design and testing on real
fonts, and each can ship or be dropped by itself.

| Ability | Screen | Main risk |
|---|---|---|
| Change stems on many letters at once | `GlyphsBoard` | Finding matching stems reliably |
| Make h, m, u, r from n | `GlyphsGuide` | Results need to be a good start, not just a copy |
| Suggested spacing and kerning | `SpaceWords`, `SpacePairs` | Taste: must be easy to refuse |
| Suggested groups | `SpaceGroups` | Low |
| Trace a scan to an outline | `DrawTrace` | Clean curves from messy scans; may need a library |
| Search by meaning | `Search` | Low if it uses a word list; it works offline |
| Short lessons | `HelpHub` | Writing and translating them |

Suggested first: `GlyphsBoard`, then `GlyphsGuide`. They save the most repeated work.

---

## Releases

| After stage | What users get |
|---|---|
| 0–2 | First preview of the new layout, off by default |
| 3 | Draw complete |
| 4–5 | Glyphs and Space complete |
| 6–8 | Font, Masters and Export complete |
| 9 | New layout on by default |
| 10 | One ability per release |

## Risks

| Risk | What we do about it |
|---|---|
| Splitting `EditView` breaks drawing | Tests first, then small moves with no other changes |
| Two layouts drift apart | Both use the same commands; bug fixes go below the screens |
| Experienced users lose their habits | Old names in search, shortcuts unchanged, old layout kept until stage 9 is out |
| Four languages slow each step | Translate within each step; `check:i18n` fails if text is missing |
| Older versions can't open new files | One known change (shape names), kept as its own step |

## Decisions needed

1. **Build behind a preview setting?** Recommended: yes. Without it, users see a half-changed app for many releases.
2. **Shape names in stage 2 or later?** Recommended: at the end of stage 2, because of the file format change.
3. **How is it tracked?** Decided 2026-12-26: one Linear epic per stage, SMO-532 to SMO-542 (see the table above).
