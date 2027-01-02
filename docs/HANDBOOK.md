# Kernest Handbook

Kernest is a font editor for Windows. It works offline, and your fonts are plain files on your disk. This handbook covers everything the app can do today. Press **F1** in the app to open it.

- [Getting started](#getting-started)
- [Fonts and files](#fonts-and-files)
- [Glyphs tab](#glyphs-tab)
- [Editing a glyph](#editing-a-glyph)
- [Guides and background](#guides-and-background)
- [Spacing and kerning](#spacing-and-kerning)
- [Masters, axes and instances](#masters-axes-and-instances)
- [Export](#export)
- [Colour fonts](#colour-fonts)
- [Import](#import)
- [Scripting and plug-ins](#scripting-and-plug-ins)
- [Theme and language](#theme-and-language)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Command line](#command-line)

## Getting started

In the sample font, **A** and **V** are empty with their shape in the background to trace over, and the **I** of HIT is spaced too wide for you to fix.

The first time you open Kernest it shows **Welcome**, one page under the menu bar: pick how to start (a new font, an existing `.kernest` font, the sample font, or an import from another app), then set **I am** (**New to type design** turns on the guided tour, **Experienced** skips it), **Shortcuts like** (Figma unless you pick another; if you already used Kernest, your keys stay as they were), **Theme** and **Language**, and click **Continue**, or **Skip**. **Help › Welcome to Kernest** shows it again.

**Home** lists your recent fonts. Each is a card with a few of its letters; its **···** menu (or a right-click) has **Open**, **Show in Explorer** and **Remove from list**. **Continue where you stopped** says which glyph you were drawing and which are still empty, shows how many are drawn, and **Continue** opens the font at that glyph. A card gets its letters and its line once you have opened the font, and says when the font was changed. **Find a font** filters the cards, and Enter opens the first. Down the side are **Recent**, **Projects**, **Sample font**, **First font in 6 steps**, the Handbook, **Shortcuts**, **What's new**, **Settings** and **Plug-ins and scripts**; **More** has **Getting started**, the project on GitHub and **Show Home**. Drop a font, an SVG or a picture anywhere on the window to open it. With no font open, New Font comes first and the drawings are listed on Import once the font is made.

### New Font

New Font is **one page**. On one side: the **name**, **Which letters?** (Basic Latin, Western European, **More languages** for every other glyph set, or **Empty**; pick more than one), **How many weights?** (One, Weight, + Width or Custom) and the **Proportions** (cap height, x-height, ascender, descender and units per em). On the other, a preview: drag the lines behind **Hno**, or move a focused line with the arrow keys (Shift moves 10 units). Under it are the numbers of glyphs, masters and styles, and, for more than one weight, the axes, masters and suggested styles (with one weight they are under **More details**, with the sample text). Nothing is created until you press **Create font**.

### Guided tour and checklist

**Help › Help and First Steps** is a page. It shows the six first steps as cards, with **Show me** on the next one and **Start again** to clear them. **Search help** finds Handbook sections. **Short lessons** holds four lessons, on overshoot, arches, kerning and colour fonts; each takes a few minutes, works offline and has a button to the screen it talks about. The page also links to the Handbook, shortcuts, release notes, problem reports and About, and has the update settings.

If you chose the guided tour, a short six-step checklist walks the real screens. **Help › Getting started** opens it and shows how many steps are done. The steps are **Name it and pick letters**, **Draw n and o**, **Build h, m, u, r** from the parts of n, **Fix the gaps in “humour”** in **Space › Words**, **Add a bold**, and **Install it and type** from **Export**. A font without those letters counts the drawing you did instead. Each step points at the control to use; **Next** moves on without doing the work for you. The checklist ticks itself off as you actually do each one. **Show me** jumps to the relevant screen; **End tour** turns it off. **Start again** on the Help page turns the tour back on.

## Portable version

The `portable.zip` on the Releases page runs without installing: unzip it somewhere you can write to and run `kernest.exe`. While `portable.txt` is beside the program, settings, plug-ins, script modules, backups, logs and custom glyph data are kept in the `data` folder there instead of `%APPDATA%\Kernest`. To update, copy `data` into the new version's folder; the update notice links to the new zip. It needs Microsoft Edge WebView2 (built into Windows 11), and adds no Explorer right-click items or file associations.

## Fonts and files

A Kernest font is a **`.kernest` folder**. Inside it, `font.json` holds the font's info, masters, kerning and features, and the `glyphs` folder holds one readable JSON file per glyph. That makes fonts easy to keep in Git and to compare between versions.

- **New font** (Ctrl+N): choose a family name and the glyph sets to start with.
- **Open** (Ctrl+O): pick the `.kernest` folder. Fonts you've opened recently are listed on Home, whose **Open…** also opens `.glyphs`, `.glyphspackage` and UFO fonts.
- **Save** (Ctrl+S) and **Save As** (Ctrl+Shift+S): the title bar shows **Edited** while there are unsaved changes, and Kernest asks before closing a font with unsaved changes.
- **Open Sample Font**: a ready-made font to try things out with.

### Several fonts at once

Each font has its own window, with its own tabs and undo history. Once a window holds a font, opening, importing or creating another one opens a new window; a `.kernest` project that is already open comes to the front instead. Closing a window asks about that font's unsaved changes only, and **File › Exit** asks in each. The preview windows follow the font window used last.

- **Copy glyphs** with Ctrl+C in the Glyphs tab and paste with Ctrl+V in another window: glyphs of the same name are replaced, the rest are added, and missing components come along.
- **Kerning** copied in one window can be pasted in another.
- **Compare with Font**, **Add masters from a font** and **Compare Family** list the other open fonts.
- **Export › All open fonts** builds every style of every open font into one folder.

### Working in a .glyphs file

**File › Open .glyphs File…** (or double-clicking or dropping a `.glyphs` file) opens a Glyphs 2, 3 or 4 file as the font itself: **Save** writes it back where it is, in the same version.

- Data Kernest doesn't edit, such as plug-in and script `userData` or saved tabs, stays in the file. Parts you didn't change keep their text exactly.
- Before saving, Kernest asks if the file can't hold something you added, or if another program changed it since you opened it.
- Once you edit feature code, the file's classes and prefixes are saved as one prefix.
- **Copies, backups and projects**: **File › Copies, Backups and Projects…** is one page. **Save a copy** writes a `.kernest`, `.glyphs`, `.glyphspackage` or UFO copy into a folder you choose and leaves the open font as it is; **⋯** beside **Save** has **Save As…**, which keeps working in the new file. **Go back in time** lists the font's backups with what changed in each; **Look** compares one with the open font and **Restore** puts it back as one step that **Undo** reverses. **Every** and **Keep** set how often backups are made and how many are kept. **Projects** lists the projects you have had open, with **Export**, and **Open logs** shows the crash logs.
- **Save As** asks for a name and a format: a `.kernest` font, a `.glyphs` file, a `.glyphspackage` or a UFO, with the Glyphs format version for the two Glyphs ones. The font is then that file, and **Save** writes there. Whatever the format can't hold is listed before you save. A UFO holds one weight: from a font with more, Save As writes a copy of the weight you're on and the font stays as it was. **File › Import…** still opens a copy.
- **Font settings › Font tech › .glyphs format** chooses the version too. A font keeps that setting in a `.kernest` folder, and **File › Export** or **Save As .glyphs** writes `.glyphs` files in it. Changing the version of an open file rewrites it, keeping `userData` and saved tabs; Kernest asks first.
- Glyphs 2 has no place for some things, such as right-to-left kerning, stem names, gradient colour layers, more than three axes, and variable font settings beyond the family and file names. Saving names what would be lost and asks.
- **Glyphs 4** support follows the published file format and hasn't been tested against a file saved by Glyphs 4 itself. Where a Glyphs 4 file holds something Kernest can't read yet (shape groups, image shapes, the new curve kinds and so on), Kernest says which and opens it as a copy, so the file is never saved over.
- **File › Open .glyphspackage…** (or dropping the folder) opens a package the same way. **Save** rewrites only the files that changed, so version control shows just those. Packages hold Glyphs 3 or 4 files, so saving one as Glyphs 2 is refused.
- **File › Open UFO…** (or dropping the folder) opens a UFO 2 or 3 as the font itself. **Save** writes back only what you changed, in the same version. Other layers, images, `data`, custom `lib` keys and groups that aren't kerning groups stay. Kernest asks first if a UFO can't hold something you added, such as a second master or an instance. UFO 1 opens as a copy.
- `.designspace` files are still imported.

### Opening fonts from Windows

- **Right-click a `.kernest` folder › Open in Kernest.** A `.kernest` font is a folder, so double-clicking it opens it in Explorer, as with any folder. (On Windows 11, look under **Show more options** if it isn't on the short menu.)
- **Drag and drop** a `.kernest` folder onto the Kernest window or its taskbar button.
- **A `.glyphspackage` or `.ufo` folder** right-clicks to **Open in Kernest** and is opened as itself.
- **Other font sources** open the same ways and are imported:
  - double-click a `.glyphs` or `.designspace` file, or use **Open with › Kernest**. Kernest only becomes their default app if no other app has claimed them.
  - Compiled `.otf`, `.ttf` and `.woff2` fonts dropped on the window are imported too. Their outlines, widths, kerning and mark anchors come in, and so does what can be recovered for editing:
    - **Features:** the GSUB table is turned back into feature code (Font settings › Features): each lookup becomes a named `lookup` block with its lookup flags, and each feature lists the lookups it uses, per script and language where they differ. Single, multiple, alternate, ligature, contextual, chained contextual and reverse substitutions are all written out, so exporting again gives the same substitutions. Kerning and mark positioning come in as kerning and anchors (Kernest writes those features itself); other positioning features are listed as a comment, and the import report names them.
    - **PostScript hints:** an `.otf` font's stem hints (ghost hints included) become each glyph's hints, and its blue zones become the masters' alignment zones.
- **One window at a time:** if Kernest is already running, the font opens in that window, which asks first if there are unsaved changes.
- **`kernest://` links** open a font from a web page, a document or another app (the installer registers them). `kernest://show/C:/Fonts/My Font.glyphs?glyphs=a,b` opens the font and a tab for each glyph listed; `kernest://open/…` just opens the font. Spaces and other characters may be written as `%20` and so on. A link to a file that isn't there says so; glyphs the font doesn't have are named in a message. `kernest://show/?path=…&glyph=A` works too: repeat `path=` to open several fonts, give `production=uni01F4` to find a glyph by production name or code point, and `layer=` to show a master by name (brace, bracket and backup layers can't be chosen this way).
- **Export fonts here** and **Check font** on the same right-click menus build the font with the [command line](#command-line) into a `build` folder next to it (Check font then checks the result). A window shows what happened; press a key to close it.
- **Icon and tooltip:** when Kernest saves a `.kernest` folder it draws "Aa" in the font as the folder's icon and sets its tooltip to a summary such as *Kernest Sans · 3 masters · 412 glyphs · 7 instances*. (Explorer has no preview pane for folders, so this is what shows there.) The icon and a `desktop.ini` file live inside the folder and are hidden.

## Glyphs tab

The **Glyphs** screen shows every glyph. Switch between **Grid**, **List** and **[Board](#board-and-select-similar)** at the top; in Grid, a slider sets the cell size, as do **Ctrl+scroll**, **Ctrl+=** and **Ctrl+-**, with **Ctrl+0** for the default size. Both choices are remembered. **Text** tabs open from **Space** or **Window › New Text Tab**.

- **Left side:** **Letters** (the categories), **To do** (**Not drawn**, **Masters don't match**, **Spacing out of date** and, when there are any, **Interpolation warnings**), **Languages** with **Add** for more glyphs, and **My filters**, whose **+** has **New Filter…** and **Save Selection as List**.
- **Right panel:** edits the selected glyph or glyphs; see [The overview window](#the-overview-window).
- **Selection bar:** selecting glyphs shows a bar at the bottom: **Edit together** (one line of them, edited in place), **Type with these**, **Build accents** (Create Composites), **Set Anchors**, **Rename…**, **Duplicate**, **Copy**, **Delete** and **⋯** for colour labels, tags, export and locking. **F6** moves from the selected glyphs to this bar and back. **Ctrl+A** selects every glyph shown and **Esc** deselects.

- **Find glyphs:** filter by category on the left, or search by name, Unicode value (`0041` or `U+0041`) or the character itself.
- **Select:** click a glyph. Ctrl+click and Shift+click select more than one.
- **Open:** double-click a glyph, or press Enter, to edit it in its own tab.
- **Add glyphs** (Glyph › Add Glyphs…, Ctrl+Shift+G, or the **Add glyphs** button): Add Glyphs…, **Glyph Info…** and **Create Composites…** open one screen.
  - On the left, pick **By language**, **By set** or **By character**. The box above takes glyph names (`A.alt`, `a.sc`), characters (`Ж`, `€`) and code points (`U+20AC`, `uni0416`), separated by spaces, commas or new lines; under **By character** it searches the glyph database, and you tick the glyphs you want.
  - On the right you see every glyph that would be added. Click one to leave it out, and point at it to read its name, code point, category, script and parts.
  - **Build é from e and acute** makes accented glyphs from their parts. **Keep existing outlines** leaves drawn glyphs alone; turn it off to rebuild the composites you typed.
  - Glyphs already in the font are skipped. New glyphs get a layer in every master, and a suffixed glyph such as `a.sc` starts with the width of `a`.
- **Rename and organise:** on the Glyphs screen, **Rename…**, **Find and Replace…** and **Paste Special…** open in place of the grid.
  - **Rename** finds and replaces (or searches by pattern), or adds or removes an ending, for the selected glyphs or all of them. The table shows each name now and after, and whether it is free.
  - **Order**: drag the names, or **Edit as text**, then **Save order**.
  - **Copy and paste** pastes copied glyphs by name, into the selection, as new glyphs or as components. Under **Bring**, untick what should stay as it is.
  - While a glyph tab is in front, these are dialogs.
- **Export or not:** with glyphs selected, untick **Export this glyph** in the panel on the right (under **Details**) to leave them out of compiled fonts, for example parts used only as components. The Glyphs tab then shows "not exported". Glyphs you add whose names start with an underscore, such as `_part.shoulder` or `_corner.serif`, start out not exported.
- **Remove glyphs** (Glyph › Remove Glyph, Ctrl+Delete): removes the selected glyphs, or the glyph whose tab is open.
  - Components that use a removed glyph are turned into outlines in the other glyphs, so nothing changes shape.
  - Kerning pairs that name a removed glyph are removed too.
  - You can undo it with Ctrl+Z.

### The overview window

The panel on the right edits one glyph or many at once: **Spacing**, **Transform** (**Scale %**, **Rotate °**, **Slant °** and **Flip**, each applied when you press Enter or leave the field; separate X and Y scales, both skews, the origin and keeping metrics are under **Separate scales, origin and metrics**), **Kerning groups** and **Details** (name, Unicode, tags, colour label and export). **Mixed** means the selected glyphs differ. With several masters, **Changes go to** picks **This master** or **All masters** for spacing, transforms and curves. **More details** holds the preview, writing direction, vertical metrics, production name, layer colour and glyph properties; **Effects** and **Curves** fold below. In the header, **⋯** has the batch commands, with **Alternates next to base**. **Update Glyph Info** is under **Details**. A kerning group or tags typed for several glyphs is one undo step.

The **Spacing** fields take a number or a sum such as `300+20`. `+10`, `*2` and `/2` change what is there: with several glyphs selected, each one (and with **All masters**, each master) changes from its own value.

The header of the grid shows how many glyphs are drawn. A cell is marked when the glyph's masters can't blend or may blend badly, or it isn't exported or has no Unicode value.

**Right-click** a glyph (or several) to edit, copy, paste special, duplicate, rename, copy names, set a colour label or tags, export, lock or delete. The keys work too: Enter, Ctrl+C, Ctrl+D, F2 and Del.

### List view

**List** shows the glyphs as a table. It starts with Glyph, Name, Unicode, Width, **Left** and **Right** (LSB and RSB), **Groups** (left · right kerning group), **State** (**Drawn** or **Empty**) and Export. Right-click any column heading to choose the columns: besides these there are colour, category, subcategory, script, left and right group, tags, **ID** (the glyph id the glyph gets in exported fonts: `.notdef` is always 0, the others count from 1 in glyph order, and glyphs that don't export have none), **Char** (the glyph's character; a combining mark stands on a dotted circle ◌ so it shows), **Components** (the components in the master shown, in order), **LSB key**, **RSB key** and **Width key** (the metrics keys of the master shown), **Note** and **Last change**. ID, Char and Components can't be edited in the list. Glyph and Name always stay. Drag the edge of a heading to make its column wider or narrower (or focus the edge and press ← or →; Shift for bigger steps); double-click the edge to restore its width. **Reset Columns** in the same menu goes back to the starting set. Kernest remembers the columns and widths. The selected glyph is edited in the panel on the right. Click a column heading to sort by it (click again for descending, a third time to return to the font's own order); glyphs with an empty value sort last either way. Double-click a cell to edit it in place — width and sidebearings, metrics keys, groups, note, tags, export, and the name (which renames the glyph everywhere, see below); Enter or clicking away keeps the change, Escape cancels, and an empty metrics key or note clears it. Each edit is one undo step. **Last change** is when the glyph was last edited, undo and redo included, in your time zone; Kernest keeps it in the file and reads and writes it as Glyphs' `lastChange`.

### The sidebar: categories, languages, filters

**Ctrl+click** a second category to show glyphs from both. Cells are marked when metrics are out of sync (a warning), have annotations (✎) or have glyph info set by hand (ⓘ). In list view, drag a column heading to move the column. Removing glyphs asks whether components that use them become outlines or are dropped, and whether metrics keys that follow them are cleared.

Plain search also looks in glyph notes, and **Aa** beside the search box makes it match case.

- **Search** at the top finds glyphs by name, Unicode value (`0041` or `U+0041`) or the character itself, ignoring case. Turn on **.\*** beside the field to search names with a regular expression instead: `^a\.` finds every `a.` alternate, `.*\.sc$` the small caps, `^[A-Z]$` the single capitals. A regular expression is case-sensitive, so write `[aA]` for both cases, and it ignores spaces at either end. A pattern that isn't valid, is longer than 200 characters, or could take too long to run (a repeated group that itself repeats or has alternatives, such as `(a+)+` or `(a|b)+`) shows a message under the field and finds nothing. Kernest remembers whether regular expressions are on.
- **Categories** groups glyphs by what they are (Uppercase, Lowercase, Number, Punctuation, Symbol, Separator…). Click a category with an arrow to unfold its subcategories, each with its count, and click a subcategory to narrow the category to it; clicking the category again folds it and shows the whole category.
- **Languages** shows, per language, how many of its characters the font already has (`95 / 574`). Click a language to see the missing characters and **Add Missing** to add them all in one undo step.
- **Filters** holds saved smart filters and lists (below); on the new left side it is **My filters**. Click one to show only its glyphs; click again to show all. Give a filter a **Folder** in its dialog (existing folders are suggested) to group it: folders sort by name under the loose filters and unfold with a click. The **×** on a folder moves its filters back to the top level without deleting them; a folder with no filters left disappears. A font with a filter in a folder saves as file format 32, which Kernest 2.17.0 and older can't open.

### Smart filters

Rules can also test the number of paths or components, a component by name, hints, corner components, annotations, special layers, metrics keys, kerning groups, automatic alignment, the colour label and a predicate as used in feature code. A group can match **None of the following**.

**New Filter…** opens a panel over the top of the list that builds a filter from rules: category, subcategory, case, script, name contains / starts / ends, tag contains, and yes/no rules such as has components, has anchors, has Unicode, masters compatible, exported, metrics keys out of sync, colour glyph, smart glyph. Combine rules with **All rules** (every rule must match), **Any rule** (one is enough) or **None**, and nest groups to any depth. It shows a live count of matching glyphs as you change them; **Save filter** switches the Glyphs tab to it. **Save Selection as List** saves the current selection as a plain list of names instead.

### Tags, groups and production names

**Glyph Properties**, below, are under **More details** in the panel on the right.

- **Unicode** (**Details**, or the list's Unicode column) sets the characters a glyph stands for. Type `0041`, `U+0041` or the character itself; separate several values with commas, or clear the field to leave the glyph unencoded. If a value already belongs to another glyph, Kernest names that glyph and asks whether to move the value over. Undo with Ctrl+Z.
- **Tags** are free labels you put on glyphs (from the list or **Details**) to find them again with a "tag contains" filter.
- **Left / right group** set the kerning groups a glyph belongs to.
- **Writing direction** (Glyph Properties) sets a glyph as left to right, right to left or both; **Automatic** takes it from the glyph's script.
- **Vertical metrics** (Glyph Properties) are for vertical typesetting, as in CJK text: **TSB** and **BSB** are the space above and below the drawing, and **Height** is the vertical advance. Changing TSB moves the vertical origin and keeps BSB; changing BSB changes the height. Until a glyph has its own values, it uses the master's typo ascender as its top and typo ascender − typo descender as its height (**Use the default vertical metrics** goes back to those). Once any glyph has vertical metrics, exported fonts get vhea and vmtx tables (VVAR in variable fonts) and OTF files a VORG table. Glyphs files keep them as `vertWidth` and `vertOrigin`, and the vhea values as the vheaVert… parameters. Feature code can use them as `${H:TSB}` and `${H:BSB}`.
- **Production name** (**More details**) is the name the glyph gets in compiled fonts when you turn on **production names** in Export; the working name stays as it is. UFO sources always carry the mapping.
- **Category, Case, Subcategory and Script** (Glyph Properties) are worked out from each glyph's Unicode value and name. Set one to give a glyph your own value, for one glyph or for every selected one at once; **Automatic** goes back to the worked-out value.
  - The values steer the Glyphs tab's categories and filters, feature code (`${name:category}` and friends) and the automatic features.
  - They also set export's GDEF classes: a glyph with the category **Mark** is a mark, and one with the subcategory **Ligature** is a ligature.
  - **Case** splits letters into upper and lower case; small caps, minor and other count as letters without case.
- **Sort name** (Glyph Properties) is the name the list view sorts the Name column by, for example to keep `f_i` next to `f`.
- **Colour labels** help you track work and don't affect exported fonts. In Glyph Properties:
  - **Colour label** gives the selected glyphs one of Glyphs' twelve colours; **×** removes it.
  - **Layer colour** labels their layer in the shown master instead.
- **Where labels show:**
  - **Grid:** the glyph's colour tints the whole cell, and a layer colour tints the right half.
  - **List:** the **Colour** column shows both.
  - **Sidebar:** **Colours** lists the labels in use; click one to show only those glyphs.
  - **Editor:** the Layers panel shows each layer's colour.
- **Files:** Glyphs files keep labels as `color` on the glyph and the layer, including the RGBA colours Glyphs 3 allows, and UFOs as `public.markColor`. A font with labels saves at format version 21.
- Glyphs files keep these as `category`, `subCategory`, `case`, `script` and `sortName`, and UFOs in the glyph lib under the keys glyphsLib uses. A font with any of them saves at format version 20.

### Custom glyph data

Files named `GlyphData….xml` (for example `GlyphData-Custom.xml`), in Glyphs' GlyphData format, change what Kernest knows about glyph names. Each `<glyph>` entry can give a glyph's `name`, `unicode` (hex), `category`, `subCategory`, `case`, `script`, `production` name and `altNames`.

- **Where Kernest reads them:** its data folder (`%APPDATA%\Kernest`) and the folder the font file is in, both when a font opens. The font's folder wins over the data folder, and later files win over earlier ones (sorted by name).
- **What they change:** the name Add Glyphs gives a character and the character a name stands for, the category, subcategory, case and script the Glyphs tab shows and filters by, and the production name exported fonts get with **Use production names**. A glyph's own values in Glyph Properties still win over custom data.
- **Custom categories:** a category Kernest doesn't know, such as `Ornament`, becomes a category of its own in the sidebar, listed after the standard ones.
- **Settings › Glyph data** lists the files read for the open font and how many glyphs each defines. A file that isn't valid is listed with the reason and skipped. After adding or editing a file, click **Reload Glyph Data**.
- `kernest-cli` reads the same files when it exports, and reports any it skips.

### Glyph names

A glyph name uses only the letters A–Z and a–z, the digits 0–9, period, underscore and hyphen, starts with a letter or underscore (`.notdef` and `.null` are the exceptions), and is at most 63 characters long. Two glyphs can't share a name. Renaming in the list and in Rename Glyphs… checks a name as you type and says what is wrong with it, such as "starts with a digit" or "contains a space"; a name that can't be used isn't applied.

### Rename and batch commands

- **Rename Glyphs…** (Glyph menu, **Rename…** on the selection bar, or double-clicking a name in List) renames many glyphs at once: find and replace (plain text or a regular expression), add or remove a suffix, over the selection or the whole font. A preview shows old → new before you commit. Components, kerning, metrics keys, lists and feature code that name a renamed glyph are updated too; if feature code changes, Kernest shows you the rewritten lines. One undo step.
- **Batch** commands (**⋯** at the top of the right panel; they need a selection) apply a command to every selected glyph at once: Correct Path Direction, Remove Overlap, Tidy up Paths, Round Coordinates, Decompose Components, Update Metrics, Set Anchors, Create Composites. One undo step for the whole batch.
- **All masters**: in a font with several masters, tick **All masters** in that menu, or hold **Alt** while you choose one, to run Correct Path Direction, Remove Overlap, Tidy up Paths and Round Coordinates on every master and brace layer, not only the current master. Without it, those commands still reach every master of a glyph whose masters are compatible (except Remove Overlap, which can change each master's outline differently). Decompose Components, Update Metrics, Set Anchors and Create Composites always work on every layer.

### Palette for the selection

With glyphs selected, the panel on the right changes all of them at once, each as one undo step:

- **Transform** scales (in percent), rotates, slants and flips each selected glyph around a point of its own outline box. **Separate scales, origin and metrics** has X and Y apart, both skews and the 3×3 grid that picks the point. Scale 110% around the bottom left, for example, makes every selected glyph 10% bigger, standing on the same spot.
- **Spacing** sets the LSB, width and RSB of every selected glyph. Leave a field empty to keep that value as it is. Glyphs without outlines take a width but keep their sidebearings, and Kernest lists them.
- **Changes go to** applies either one to **All masters** of the selected glyphs, or **This master** only. Locked glyphs refuse the change.

### Board and Select similar

**Board** sits beside **Grid** and **List**. It shows each glyph large, grouped by shape: straight capitals, round and diagonal capitals, the other capitals, the main small letters and the rest of them, then the other kinds. The card under the pointer shows its baseline, x-height, cap height and width lines. **+ Add glyphs** is in the **⋯** menu at the top. The left panel has **Select similar**; the masters, where clicking a name switches to it and the eye beside another master shows its shapes faintly behind the glyphs; **Only this master**, which keeps your changes out of the other masters; and, under **More**, the to-do lists, languages, colours and filters. Click, Ctrl+click and Shift+click select, double-click or Enter opens, and the right-click menu and the bar of actions work as in the grid. Drag a card onto another in the same group to move it before that one in the glyph order; to move a glyph past another group, use the grid or list. Letters with a set place in a shape group can't be dragged.

Selected cards show dots at the ends of their upright edges. The actions for the selection sit under its group: **Edit together**, **Set Anchors**, **Build accents**, **Tidy up**, **Type with these**, and the rest under **⋯**. The bar at the bottom has the zoom, **View** (metric lines on every card, alternates next to their base) and the drawing tools: **Move** selects, and **Draw**, **Shape**, **Cut**, **Measure** and the tools under **⋯** open the first selected glyph with that tool. **Text** types with the selected glyphs.

On the Board the right panel starts with **Shared shapes**, and under **Spacing** has **Match H**, which gives the selected glyphs H's left and right spacing, and **Centre each**, which makes each glyph's two sides equal without changing its width. Details, effects and curves are under **More**.

**Select similar**, in the **⋯** menu beside **Add Glyphs…**, adds to the selection from the whole font:

- **Same stem:** glyphs with an upright stem as thick as the one most of the selected stems have, in the current master. Only a glyph's own outlines are looked at, so an accented letter built from parts isn't added; it follows its base when you change the stem.
- **Same width:** glyphs as wide as any selected one.
- **Uses this part:** glyphs built with a selected glyph as a component, directly or through another part.
- **Not drawn yet:** selects the glyphs with nothing drawn, in place of the current selection.

If a match is hidden by the search or a filter, Kernest shows all glyphs again so that you can see what is selected.

### Guide: letters from n, o and H

**Guide** on the Glyphs screen starts letters from a few you've drawn. The **Build your font** list on the left shows the key letters (n, o, H and O) and how far each group is; press a group to work on it, or **All glyphs** to return to the grid. The group's source letter sits in the middle, where you can edit it with the same tools as in Draw.

- **From n:** **h** is n with its left stem taken up to the ascender, **m** repeats the arch and right stem, **u** is n turned round, and **r** is n cut partway along the arch.
- **From o:** **b**, **d**, **p** and **q** are your o with n's left stem beside it, up or down, on either side. They need both o and n.
- **From H:** **I** is H's left stem, **L** adds a foot to it and **T** puts it under a bar; **E** and **F** are the stem and crossbar with arms added.

They are a starting point to adjust, not finished letters. Each card shows a preview. **Make** draws that letter in every master, adding the glyph if the font lacks it, and **Make all** draws the ones in the group you haven't drawn yet. A letter already drawn is replaced only if you press **Make again** and confirm; its intermediate, alternate, smart and colour layers are removed then, because they would no longer match. Each is one undo step. **In a word** shows the group's letters together.

**Shape** changes the drawn letter itself, in the current master, with a slider or by typing the number: **Stem thickness** works as under Upright stems, and for n **Letter width** opens or closes the space between its two stems and **Arch height** raises or lowers the top of its arch. **Space around it** sets its sidebearings, and for n **Match o** gives it o's. Letters already made don't follow these changes; make them again.

**Show all controls** opens the letter in Draw, with points, layers, anchors, groups and Advanced.

n and H need two upright stems drawn as outlines, and H a crossbar. A letter built from components has to be decomposed first.

### Upright stems

Select glyphs on the Glyphs screen, open **More details** on the right and look under **Shared shapes**. Kernest finds the thickness most of their upright stems share (a straight upright edge on each side, ink between). Type a new thickness, press **Preview** to compare before and after, then **Apply**. It is one undo step.

Each matching stem gets thicker or thinner and everything to its right moves along, so sidebearings, counters and serifs keep their sizes and the glyph gets wider or narrower. Composites follow their parts: accented letters built with automatic alignment get the new width too, while parts you placed by hand take the new shape but keep the glyph's width, so check their spacing. **This master** changes the current master; **All masters** changes each master's own matching stems by the same amount.

Only straight stems are changed. Round strokes, slanted strokes such as those of V, stems of a clearly different thickness, and stems whose edge is hidden by an overlapping shape are left alone, and Kernest says how many glyphs had no matching stem.

### Flat bars

**Flat bars** sits under Upright stems in **Shared shapes** and changes the horizontal strokes: crossbars, arms and slab serifs. When the selected glyphs have bars of different thicknesses, such as serifs of 70 and a crossbar of 82, pick the one to change under **Which bars**; Kernest starts with the commonest. Type a new thickness, **Preview**, then **Apply**. It is one undo step.

Heights, widths and spacing stay. A bar on the baseline or at the descender grows upwards, one at the x-height, cap height or ascender grows downwards, and any other grows both ways. Points that sit level with a bar's edge move with it. Composites work as for stems. **All masters** moves the same points in every master, so the same bar changes everywhere, each by as much; a glyph drawn with different points in another master is refused, so change one master at a time. A thickness that would make an outline cross over itself is refused too.

Only straight, level strokes are changed: round tops and bottoms, diagonals and strokes hidden by an overlapping shape are left alone.

### Copy and paste glyphs

With glyphs selected, **Edit › Copy Glyphs** copies them with all their layers; **Edit › Copy Glyph Names** copies just the names in six formats (space-separated, comma-separated, one per line, slashed `/a/b`, a Python list, or a `U+0041` list). **Edit › Paste Special…** pastes copied glyphs three ways: over the glyphs with the same names, into the selected glyphs in order (keeping their names and Unicodes), or as components inside the selected glyphs (adding any missing base glyphs first). Locked glyphs refuse a paste. Each paste is one undo step.

### Glyph order

The order glyphs appear in the Glyphs tab is the order they export in. Drag a cell (or a list row) onto another to move it before that glyph — one undo step. Dragging is paused while a column sort is active, since the sort rearranges the rows. You can also edit the order as text in **Font settings › Glyph order**: one name per line, every glyph exactly once; `.notdef` always stays first. Apply or discard the draft; applying is one undo step.

## Editing a glyph

**Ctrl+F** goes to **Find a glyph**; type words from its name or its code point and press **Enter** to take the first match. In a text tab that adds it to the text. You can also type a zoom value into the zoom control: the height in screen points at which 1000 font units are shown.

The **Glyphs** tab of the left panel opens another glyph; **Help and shortcuts** is at the foot of the **Layers** tab, and **+** by **Anchors** in the panel on the right adds one. Points, anchors, guides and resize handles thicken under the pointer, and a locked glyph draws them in red. Right-click a glyph tab and choose **Open in Window** to keep a large view of that glyph beside your work.

A tab holds a line of text. Opening a glyph gives a tab whose line is that glyph, and you edit glyphs where they stand in the line, with their neighbours and kerning around them:

- **T**, the **Text** button in the tool bar, or **Esc** with nothing selected switches to typing.
- **Esc** again, or a double-click on a letter, edits it in place. Esc takes the letter before the cursor.
- While editing, double-click a neighbouring letter to edit that one. The line stays where it is.
- With **View › Neighbouring letters** on (it is off at first), a glyph alone on its line is shown between spacing letters (H and O, n and o, or zeros). Double-click one to open it in its own tab.
- With **Show Metrics** on, each neighbour is labelled with its left sidebearing, width and right sidebearing.

Each glyph you open gets its own tab. The panel on the left has three tabs, **Layers** (one tree of the glyph's layers, with the shapes under the layer you're drawing), **Glyphs** (every glyph as a **Grid** or a **List**, drawn ones first, narrowed to a category or a saved filter by the box above; **+ Add glyphs** and **? Help** sit at its foot; Ctrl+F brings it up) and **[Parts](#inspector-and-side-panels)**; the canvas is in the middle and the **inspector** on the right. The tool bar floats at the bottom of the canvas; its six groups (Move, Draw, Shape, Cut, Measure, More) open when you hold the button or right-click it, and the zoom and **View** buttons sit at its end, with the status line at the top of the canvas.

- **+ Add** (Shift+A), at the end of the tools, lists everything you can add: shapes, parts, colour, effects, helpers and versions, with pencil paths, bitmap pictures, cap and segment parts under **More**. Esc closes it. Type to search, also by the menu's own names; Enter takes the first match.
- **The bar above a selection** (Move tool) has, for whole shapes, Join, Cut out, Mask (one shape), Flip and Make part; for points, Corner, Smooth, **Level handles** (turns the handles of the selected points flat or upright, whichever is nearer, keeping their lengths), Break here, Close path and Delete; for components, Swap, Edit part, Flip, Make separate and Show uses. **⋯** opens the right-click menu. The bar steps aside while you drag.
- **Whole shapes:** the panel has **Position and size** (X and Y of the bottom left corner, Turn, W, H, Slant) and six align buttons. **More** has the point X and Y refer to, Distribute and what to align to, Combine, Transform, Fit Curve and Dimensions.
- **Below that:** **Fill** (text colour and colour layers), **Stroke**, **Corners** (type a radius to round them, or pick a drawn corner part) and **Effects**; then Spacing, Glyph, Anchors and **Font tech**.
- **Nothing selected:** the panel has Spacing with **Same as** (the spacing of the closest letter, such as m for n) and **Centre**, then Glyph, Anchors, Colour, Guides, **In a word** and Font tech. Effects, Transform, Image, Background and the rest are under **More** at the bottom.
- **On the canvas:** drag the circle under a sidebearing line to change that side; the numbers show the left and right sidebearings and the width. Selected shapes have a box with handles and their size, and a single selected point shows its kind and place.
- **Changes go to**, under the panel's title, is **All masters** unless you pick **This master**: with All masters, moving, sizing, turning or aligning also moves the matching points of every compatible master.
- **Points:** with some of a shape's points selected, the right panel has **Point** (Corner or Smooth, X and Y, the handle lengths, Match both handles, Make first point), **Curve** (a **Tightness** slider, which with one point picked sets the curves either side of it, Smoother for super-smooth, Even out for Harmonize, Straighten), **Corners** (**Round** rounds the corners of that path; the list puts a corner part on the picked point), **Path** (Clean up, Fix direction, Points at extremes, Reverse, Open here, Join ends, Round to units, Remove overlap) and **Measure**, which gives the thickness at one point and compares it with letters that share its stems and arches. **Effects** and **Font tech** follow; **Align**, **Distribute**, spacing, the glyph's details, anchors and the Fit Curve range and presets are under **More**.
- **Shape names:** with one whole shape selected, double-click the panel's title to name it, such as Crossbar, or double-click it (or press F2) under its layer in the **Layers** tab. The name is the same in every master. A font with a named shape is saved in file format 49, which older versions of Kernest can't open; remove the names to save it as before. Join, Cut out and Remove overlap give each new outline the name of the shape most of its points came from. Names are not written to UFO or Glyphs files.
- **View** also has **Ascender line**, which is off at first.
- **What to show** (the **View** button) also has **Focus on one path**, the zoom buttons with **Full screen**, and under **More** the metric names, ascender line, neighbouring letters and side panels. **Plug-in overlays** appears when an overlay plug-in is on.
- **View** has three presets. **Clean** leaves the filled letter and its neighbours, **Drawing** adds points, lines, guides, anchors, notes, background and picture, and **Everything** switches all of them on. Each single switch is still there.

Each tool has a one-letter shortcut, shown on its button (turn that off in **Settings › Shortcuts › Learn as you go**). Any of them can be changed there.

| Tool | Key | What it does |
|---|---|---|
| Select | V | Click or drag to select points; drag to move them. Shift+V switches to lasso selection and back. |
| Pen | P | Click to add corner points, drag to add curve points. Click the first point to close the path. |
| Pencil | Shift+P | Draw freehand; when you let go the stroke becomes a path with few points. End near the start to close it. |
| Rectangle | F | Drag to draw a rectangle. |
| Ellipse | Shift+E | Drag to draw an ellipse. |
| Knife | E | Drag a line across the outline to cut paths where it crosses. |
| Rotate | R | Click to set the centre, then drag to turn the selection (everything, when nothing is selected). Shift turns in 15° steps. With the Figma shortcut preset the key is Shift+R. |
| Scale | S | Click to set the centre, then drag to resize. Shift keeps the proportions. With the Figma preset the key is K. |
| Measure | L | Drag a line across the outline to measure distances and angles. |
| Hand | H or hold Space | Drag to move around the canvas. |
| Zoom | Z or hold Ctrl+Space | Click to zoom in 2×, Alt+click to zoom out. Drag a rectangle to fill the view with it. Holding Ctrl+Space switches to it until you let go. The zoom value stays between 20 and 40000 points. |

**Editing an outline with the Pen and shape tools.** When you aren't in the middle of a new path:
- Click a segment to add a point there. Shift+click puts it at the nearest extreme or inflection.
- Click a point to open the path at that point.
- Hold Space while dragging out a new point to move the point itself.
- With the Select tool, drag the end of an open path onto another end to join them.
- With one point selected, Shift+Delete breaks the path there and keeps the point. With neighbouring points selected, it takes out the segment between them, as Alt+Delete does.
- Ctrl+Alt+arrows move points and stretch their handles in proportion. On the handle of a smooth point, the opposite handle mirrors its length and angle.
- With Rectangle or Ellipse, Alt draws from the centre, Shift keeps it square, and a click without dragging asks for the width and height.

**Italic masters.** With an italic angle set in Font settings › Masters and axes, the advance box leans, and the sidebearings (here, in the glyph list, in metrics keys and on export) are measured along the slant, crossing the edges at half the x-height. With two points selected, the info bar also shows their distance across the slant.

**Pencil (Shift+P).** Drag to draw; the raw stroke shows while you draw. When you let go, Kernest fits the stroke with as few points as it can: straight stretches become lines, sharp turns stay corners, and the rest becomes smooth curves that stay within 1.5 screen pixels of what you drew (never tighter than 1.5 units). A stroke that ends within 12 screen pixels of its start closes. Curves that turn far are split at their extremes, with level handles there, so a drawn circle comes out as four or five smooth points at its top, bottom and sides. Strokes shorter than a few units draw nothing, pen pressure is ignored, and Esc cancels a stroke in progress. The new path is selected, so you can adjust it at once, and Ctrl+Z removes it.

- **Moving points:**
  - arrow keys nudge the selection by 1 unit, Shift+arrows by 10 and Ctrl+arrows by 100 (change these steps in Font settings › Font tech › Drawing grid: **Arrow**, **Shift** and **Ctrl**);
  - **Alt**+arrows, and dragging with **Alt** held, move the selected points without their handles;
  - Enter, or double-clicking a point, switches between smooth and corner;
  - **Delete** removes them and keeps the shape: the curve between the points on either side is refitted to the old outline, keeping the direction it leaves and arrives in (a straight line where everything removed was straight). Removing the end of an open path shortens it. Selected handles, and paths with quadratic curves, are deleted without refitting;
  - **Alt+Delete** removes the segments whose two points are selected (click a segment to select both): a closed path opens there and an open path splits in two. With no whole segment selected, it deletes the points without refitting.
- **Duplicating by dragging:** hold **Alt** while dragging whole selected paths or components (double-click the outline to select a path) and a copy stays where they were; the selection moves on. The cursor shows a plus while Alt is held over such a selection. With only some points of a path selected, Alt-dragging moves them without their handles instead.
- **Drawing with modifiers:** while dragging out handles with the Draw tool, hold **Alt** to move only the next segment's handle, which makes a corner. Hold **Ctrl** to keep both handles on one line while giving them different lengths.
- **Magnetic snapping:** a point or anchor you drag snaps when it comes within a few pixels of:
  - another point's x or y, including handles;
  - a metric line (baseline, x-height, cap height, ascender, descender);
  - the left or right edge of the advance width, or its middle;
  - a guide.

  A red line shows what it snapped to. Hold **Ctrl** while dragging to place it freely. **Settings › Glyph editor › Snap distance** sets how close it has to come (0 turns snapping off).
- **Selecting:**
  - Ctrl+A selects everything.
  - Click a segment to select its two points; dragging it moves them with their handles. Double-click the outline to select its whole path.
  - With one point selected, **Tab** and **Shift+Tab** go to the next and previous point along the path. They wrap around a closed path and stop at the ends of an open one.
- **Line to curve:** **Alt**+click a straight segment to turn it into a curve, with handles at a third and two thirds of its length. The outline doesn't change until you pull the handles.
- **Super-smooth points:** press Alt+Shift+Enter, or Shift+double-click a point, to make the selected points super-smooth (G2) or turn them back into smooth points. A super-smooth point has a star marker. Kernest keeps it on the line between its handles at the point where the curvature is the same on both sides, so the curve flows through it with no jump in curvature. It moves there whenever its handles change, after the edit is made. Only points between two curves can be super-smooth. In a .glyphs file they are saved as smooth points at that position.
- **Harmonize** (Path menu, Ctrl+Shift+H) moves the selected smooth points, or every smooth point when none are selected, to that same point once. Points next to a straight line, at an inflection (where the curve changes direction) or on a flat side are left as they are.
- **Lasso selection:** to select along a free-form shape, hold the Select tool (or right-click it) and choose **Lasso Select**, or press Shift+V; the toolbar icon shows which one is on. Draw around the points, anchors and components you want. Where the lasso crosses itself, the parts it loops over twice are left out.
- **Adding and removing:** with either shape, Shift+drag adds to the selection and Ctrl+drag takes away from it. Alt+drag uses the other shape for that one drag.
- **Zoom:** Ctrl+= and Ctrl+- zoom in and out, and Ctrl+0 fits the glyph to the window.
- **Components** (Ctrl+Shift+C): add another glyph as a component. Kernest won't let a glyph contain itself.
- **Component placeholders:** a file can still bring in a component whose base glyph is missing, or two glyphs that contain each other. The font opens anyway. The glyph tab draws such a component as a dashed red box labelled with the base name and *missing* or *circular*, and a component whose base has nothing drawn in this master gets a grey box marked *empty*. Font settings lists the missing and circular ones at the top. The rest of the glyph stays editable. Add the missing glyph, or select the placeholder and delete it. Exports leave missing and circular components out and say so in the report.
- **Base glyphs and composites:** double-click a component, or click its name in the panel on the right, to open the glyph it comes from in its own tab. Right-click the canvas and choose **Glyphs Using “name”…** to list every glyph that uses this one as a component, also through other components (a dieresis inside `edieresis`); pick one to open it.
- **Component from Selection** (Glyph menu, or right-click with something selected) turns the selected paths and components into a new glyph:
  - A dialog suggests a name such as `_part.H`. Start the name with `_` to keep the new glyph out of exported fonts.
  - The new glyph goes right after the current one, with the shapes from every master and intermediate or alternate layer. A component of it takes their place at the same position.
  - The glyph's masters must have the same paths for this to work.
  - Ctrl+Z undoes it in one step.
- **Clipboard:** Ctrl+X, Ctrl+C and Ctrl+V cut, copy and paste paths and components, including between glyph tabs.
- **Sidebearings and width:** edit the left sidebearing, advance width and right sidebearing in the **Spacing** section of the panel on the right.
- **Measuring in the panel on the right:**
  - **One point:** type its X and Y.
  - **One handle:** X and Y, plus **ΔX** and **ΔY** from its point and its **Length**. A length you type keeps the handle's direction.
  - **Two points:** the distance between them (⟷), such as a stem width, with its ΔX and ΔY.
  - **Several points:** X and Y refer to a point of the selection's box. Pick it in the 3×3 grid, which is the same choice as the Transform panel's origin. Typing a value moves the whole selection. **W** and **H** are the selection's width and height: typing a size scales it from that same point, so with the left point picked the left edge stays put. Handles of selected points scale with them. The panel also counts what is selected, such as "12 points · 3 paths".
  - In any of these fields, ↑ and ↓ step the value by 1, and by 10 with Shift. Every number field also takes arithmetic: `300+20`, or `+10`, `*2` and `/2` to change the current value. A leading minus is a negative number.
- **Path › Correct Path Direction** (Ctrl+Shift+R): makes outer contours run counter-clockwise and counters (holes) clockwise, which is what the compiler expects. It also orders contours left to right, with each counter right after its outline.
- **Path › Add Extremes:** adds points where curves reach their horizontal and vertical extremes, on cubic and quadratic (TrueType) curves. It works on the selected paths, or on all paths if none is selected.
- **Inflections:** an inflection is where a curve changes the direction it bends, as in the middle of an S. **View › Show Inflections** marks each one with a small orange diamond. **Path › Add Points at Inflections** adds a point there without changing the outline, on the selected paths or on all of them. Like Add Extremes, it works across all compatible masters. Quadratic (TrueType) curves never have inflections.
- **Every master at once:** when a glyph's masters are compatible, both path commands work out the change on the master you're editing and make the same change in every master and intermediate layer, so the glyph stays compatible.
- **Path › Remove Overlap:** merges overlapping or touching contours of the layer you're editing into one outline (only that layer, so do it in every master to keep them compatible, or let export do it).
- **Metrics keys:** type a key instead of a number in the LSB, Width or RSB field to make it follow another glyph:
  - `=n` uses `n`'s value on the same side, and `=|H` uses the opposite side (H's right sidebearing for a left sidebearing);
  - add arithmetic such as `=o+10` or `=n*1.1`, or give a fixed value with `=40`;
  - `=n@200` measures the sidebearing 200 units above the baseline instead of at the edge, and `=|` alone centres a glyph by making one side match the other;
  - a key applies to every master; start it with `==` (for example `==m+15`) to keep it for this master only;
  - a key that is out of date shows in red with a **↻** button that updates it;
  - the key shows next to the field name, and × removes it; typing a plain number replaces it;
  - **Glyph › Update Metrics** re-applies every key in the font, and export applies them too.
- **Composites take their metrics from their first component:** a glyph with no paths of its own whose first component is placed by its anchors (the closed lock) gets that glyph's width and sidebearings, as Glyphs does. The LSB, Width and RSB fields say **auto**, and the composite follows when the base glyph changes, in the editor, with Update Metrics and on export. A number you type is kept as an offset, stored as a key such as `=+20` or `=-10`; on other glyphs such a key simply sets the value. Open the lock on the first component to set the metrics by hand. Glyphs files keep Glyphs' Disable Automatic Alignment in both directions.
- **View › Show Metrics** (Ctrl+Shift+M): shows or hides the metric lines (ascender, cap height, x-height, baseline, descender) and the advance box.

Every edit can be undone with **Ctrl+Z** and redone with **Ctrl+Y**. **Each glyph keeps its own undo history**, as in Glyphs:

- In a glyph's tab, Undo and Redo only touch that glyph. Edit `a`, then `b`, go back to `a` and press Ctrl+Z: the last change to `a` is undone and `b` stays as it is. The Edit menu says what will be undone, such as **Undo Edit Outlines in “a”**.
- The Glyphs tab, Font settings and text tabs use the font's history: Font settings, kerning, features, adding, removing and renaming glyphs, and edits made there (metrics in a text tab, the Glyphs tab actions, filters on several glyphs).
- An action on several glyphs at once (a batch, a filter on a selection, Paste Special) is one step in the font's history, **Undo Change Metrics in 10 glyphs** for example, and each glyph also gets its part in its own history. Undo in the Glyphs tab puts all of them back; undo in glyph `c`'s tab puts back only `c`. A glyph edited again since is left alone when the font's history goes back.
- A glyph's history lasts while the font is open, even if you close and reopen its tab; it follows the glyph when you rename it and goes away when you remove the glyph or close the font. Each glyph keeps its last 200 steps, and the font its last 500.

### Intermediate and alternate layers

Every master's layers are listed (another master's open from that master), and the eye beside a layer draws it over the canvas. Drag intermediate, alternate or backup layers to reorder them within their master, and drop a backup on its master to use it. **Ctrl+click** marks several, to show together or to remove marked backups. The eye shows on the row you point at. Under the layer you're drawing are its shapes: drag rows to reorder and click a name to select it on the canvas (**Ctrl** adds).

In the **Layers** list, **Only this master** hides the other masters and **+ › Hide backups** hides backup layers. With a backup layer open, **Backup name** renames it. The **Background** row opens **Send shape**, **Swap**, **Edit** and **Clear**.

Use the **Layers** list in the left panel to switch between the master's own layer and the glyph's extra layers; **+** above the list adds new ones, and the selected layer's own actions (Move…, Ranges…, Paint…, Remove) appear below them.

- **+ Intermediate** adds a brace layer: an extra drawing at its own location on the axes (for example `{wght 550}`), used when a glyph needs a correction between two masters.
  - It starts as the glyph interpolated there, so nothing changes until you edit it.
  - It must stay compatible with the masters (same paths, points and components).
  - **Move…** changes its location; **Remove** deletes it.
- **+ Alternate** adds bracket layers: a second design used wherever the location is inside the axis ranges you give (for example `[wght 600–]` for a simpler `$` at heavy weights).
  - Every master gets a copy to edit, and the alternates must be compatible with each other.
  - A range includes both its minimum and its maximum; leave a box empty for no limit.
  - **Ranges…** changes the ranges for all masters; **Remove** removes the alternate everywhere.
- **In exported fonts:** static fonts get the right design at their location. Variable fonts get intermediate layers as extra sources and swap alternates in with OpenType feature variations.

**Backups.** **+ Backup** saves a copy of the master's drawing (outline, anchors, width, guides and background) as a backup layer, named after the date and time. Backups appear in the Layer menu as **Backup: name**. They aren't exported, interpolated or checked for compatibility; they're kept for reference.

- **Use as master** swaps the backup's drawing with the master's, so the current drawing becomes the backup and nothing is lost.
- **Remove** deletes that backup only.
- Backup layers in Glyphs files (named layers such as "legacy" or a dated copy) are imported as backups and written back by Save As .glyphs.

### Smart components

A smart glyph is a component that stretches: each glyph that uses it sets its own values on the smart glyph's axes. For example, one `_stem` can be the stems of H, I and L at different heights.
Open a part whose name starts with `_part.` or `_smart.` and choose **Make it stretch** (or **Smart…** in the layer menu of any other glyph). The **Parts** tab lists its shapes and properties, and the canvas shows the part at both ends of a property, such as **Short** and **Tall**, and what Kernest makes **In between**. Click an end to draw it; **Draw it** adds an end that's missing, and **Back to the stretch view** returns. The right panel has a **Try it** slider with **From** and **To** for each property, **+ Property**, the glyphs that use the part, and under **Expert** the full smart settings. Use the glyph as a component (**Add Component**), and set its values with the sliders under **Stretch** in the panel on the right.

The full settings (**Expert**) work like this:

1. Add properties (axes) such as Height from 0 to 100. The master layer is the shape at every property's minimum.
2. Click **+ Pole** to add the shape at another position, for example Height 100. It appears in the **Layer** menu as "Smart Pole Height 100"; edit it point for point to the other extreme.
3. Use the glyph as a component. With the component selected, its axis values appear next to X and Y; type a value to reshape it.

**Smart glyph settings** has two tabs. **Properties** names each property and its range; tick **On / off (0–1)** for a switch such as Rounded. Renaming a property keeps its poles, the values set on components and the handle anchors, and changing a range keeps a pole at its end. **Layers** says whether each pole of the shown master sits at a property's minimum or maximum. With two or more properties you don't need every corner: with a Wide pole and a Tall pole, wide and tall together is worked out for you.

Select a component of a smart glyph to set its values in the panel on the right, under **Stretch**: a checkbox for an on/off property, otherwise a number and a slider. A number past the minimum or maximum, typed in the field, carries the change further (extrapolation); the slider and the canvas handles stay inside the range.

Poles must match the master layer point for point. On export, smart components become ordinary outlines. Smart components in Glyphs files import as smart components.

**Smart handles.** Give the smart glyph an anchor named exactly like one of its axes (for example an anchor `Height` on top of `_stem`, in the master layer and in each pole). Wherever the smart glyph is used, that anchor shows as a red diamond on the component. Drag it with the Select tool: it slides along the line between its positions at the axis' minimum and maximum, a label shows the value, and letting go sets it (one undoable step). Each axis with such an anchor gets its own handle.

**Width and Height properties.** A smart axis named exactly `Width` or `Height` is tied to the component's bounding box. Turn on **View › Show Bounding Box** and select the component. A square handle sits on the edge that grows with the axis: the right edge for Width and the top edge for Height, or the left or bottom one in a flipped component. Drag it: the value follows so the box ends where you let go, kept within the axis' range. A label shows the value, and letting go sets it in one undoable step. This also works when the poles aren't evenly spaced, for example a pole halfway that is already almost full height. An anchor named like the axis takes precedence and gives the diamond handle above instead.

### Corner, cap and segment components

Small glyphs placed onto an outline, so a serif, an ink trap or a decorative stroke is drawn once and reused everywhere. They stay live: the outline keeps its own points, and Kernest draws the components onto it wherever it's shown or exported. Change the component glyph and every place that uses it follows.

Right-click an on-curve point and choose:

- **Add Corner Component…:** a `_corner.name` glyph replaces the corner at that point. Draw the corner as an open path whose first point lies on the y axis above the origin and whose last point lies on the x axis, the origin being the corner (as in Glyphs; `origin`, `left` and `right` anchors work as in Glyphs too). Kernest turns, shears and slides it to fit the strokes either side of the point exactly as Glyphs does, so corner glyphs made in Glyphs place the same.
- **Add Cap Component…:** a `_cap.name` glyph replaces the segment from the point to the next one, such as the end of a stem. Draw the cap as an open path from its first point to its last, both on the baseline, bulging upwards; Kernest stretches it to fit between the two points, pointing out of the shape.
- **Add Segment Component…:** a `_segment.name` glyph replaces the segment from the point to the next one: a wave, a zigzag. Its path runs from its first point to its last (or from its `start` to its `end` anchor), is stretched to the segment's length and, on a curve, bent to follow it.

The **Corner components** section of the panel on the right lists them. Pick another glyph, set **Width %** and **Height %**, line a corner up with the outgoing stroke (◁), the incoming stroke (▷) or halfway (◁▷), flip it (⇋), or for a cap tick **Fit to stroke width** so its height scales with its width. **×** removes one; **Decompose** turns all of the glyph's components into outline, in every master. Markers on the canvas show where they sit.

**Extra points.** Where two closed paths cross, such as a crossbar running into a stem, there is nowhere on the outline to put a corner until the overlap is removed. Turn on **View › Show Extra Points** to mark those crossings with small circles, then right-click one › **Add Corner Component…**, for example to cut an ink trap into the joint. The overlap stays in your drawing: wherever the glyph is drawn or exported, the two paths are merged first and the corner is fitted at the crossing. A corner on an extra point is kept as long as those two segments still cross; if they no longer do, it's left out. In `.glyphs` files it's stored the way Glyphs refers to a crossing, `origin = (path, node, path, node)` (the points ending the two segments).

A component is added to the same point in every master and intermediate layer, and masters whose components differ are reported as incompatible. Corner components in Glyphs files stay live; Save As .glyphs writes Kernest's corner components as Glyphs corner components. Cap and segment components from Glyphs files are reported as left out (they work differently there), and Kernest's own caps and segments are written into the outline in a `.glyphs` copy.

### Path tools and filters

**Extrude** now keeps only the side of the block; tick **Don't subtract the original** to keep the drawing in the result.

The **Path** menu and the point right-click menu reshape existing outlines. Each change is one undoable step.

- **Knife (E):** drag a line across the outline. Every path the line *crosses* is cut at the crossings and split into separate closed paths; a line that stays inside a shape does nothing. Press Esc to cancel mid-drag.
- **Open Corner:** splits the selected corner point into two, opening the path there.
- **Reconnect Points / Connect Points:** joins the open ends back together (Reconnect merges a corner you opened; Connect draws a segment between two selected end points).
- **Close Open Paths:** closes every open path in the layer.
- **Make Point First:** rotates a closed path so the selected point becomes its first point (useful for matching point order between masters).
- **Reverse Selected Contours:** flips the direction of the selected paths.
- **Tidy up Paths (Ctrl+Shift+T):** removes redundant points, such as a point that sits exactly on a straight line between its neighbours.
- **Round Coordinates:** rounds every point to whole font units.
- **Correct Path Direction (Ctrl+Shift+R)**, **Add Extremes** and **Add Points at Inflections** are described under Editing a glyph above; they work across all compatible masters.

Choose a filter from the **Filter** menu or the **Effects** section of the panel on the right and it opens in the panel. The letter shows the result, with the old shape as a dashed line, while you move the sliders. **Apply to** picks the selected paths (Round corners and Offset), this glyph, or the glyphs picked in the Glyphs screen; **Changes go to**, above the effects, picks this master or all masters. **Keep size and spacing** (on to start with) fits the result back into the letter's old height and width, so the space on each side stays as it was; turn it off to let an effect such as Offset or Extrude make the letter bigger. It doesn't apply to Make stroke, Transformations, Transform Metrics or Interpolate with Background. Below are **Stroke › Draw with a pen** and **Combine** (**Join**, **Cut out**, **Overlap**). **Apply** changes the outline as one undo step and **Cancel** or Esc leaves it. **Repeat** runs the last filter again, and **More…** holds Transformations, Transform Metrics, Interpolate with Background and plug-in filters. The filters are:

- **Round Corners…:** rounds every corner by a radius you set.
- **Offset Curve…:** grows or shrinks the outline by a horizontal and vertical offset (make a stroke, or thin a shape).
- **Transformations…:** moves, scales, rotates or skews by exact amounts.
- **Extrude…:** sweeps the outline a **Distance** in a direction (**Angle**, 0° is to the right, 90° up), like a shadow or a 3D block, and merges the drawing, its moved copy and the sides into one shape. A square extruded at 45° becomes a hexagon.
- **Hatch Outline…:** fills the outline with parallel bars, **Thickness** thick and one every **Spacing** units, at an **Angle**.
- **Roughen…:** redraws the outline as straight segments about **Segment length** long and moves each point at random by up to the **Horizontal** and **Vertical** amounts. Each glyph gets its own pattern, the same every time you apply it.
- **Rounded Font…:** rounds every corner, outside and inside, with the **Radius**, as if the drawing were traced with a round pen. Parts thinner than twice the radius disappear.
- **Transform Metrics…:** scales the advance **Width** by a percentage, keeping the drawing centred, then adds units to the left and right sidebearings. Everything on the layer moves along.
- **Interpolate with Background…:** moves the outline part of the way towards the background layer (0% keeps it, 100% makes it the background). The background must match the outline point for point; glyphs whose background doesn't are left as they are and listed.
- Extrude, Hatch Outline, Roughen and Rounded Font rebuild the outline, so masters usually stop matching: with **All masters** on, they change only the current master where the others would no longer interpolate, and say so. They work on filled paths; stroked paths, masks, open paths and components stay as they are. Transform Metrics and Interpolate with Background keep every point and change all masters.
- Each filter can change every master (**Changes go to**) and, when several glyphs are selected in the Glyphs tab, all of them in one undo step (**Apply to**).
- **Repeat Last Filter (Ctrl+Shift+F):** re-applies the last filter and its settings to the current target.
- Locked glyphs are skipped: you get a notice and Apply is disabled until you unlock them.

### Strokes and pen points

A path can be drawn with a pen instead of being filled: an open stroke for a monoline design, or a closed path drawn as a ring. Select a path (any of its points) and use **Stroke** in the panel on the right. **Stroke** is at the top of the panel when the whole path is selected.

- **Draw with a stroke:** with the Pen tool on, turn on **Stroke › Draw with a pen** in the right panel and set **Width**, **Height**, **Join** and the caps. Each new path is drawn with them, and changing them also changes the path you are still drawing. Turned off, the pen draws outlines as before. (Hidden for **New to type design**.)
- **Stroke this path** gives it a 40-unit stroke. The editor then draws the stroke's outline, with the path itself as a thin line through it that you edit as usual.
- **Width** is how thick upright strokes are and **Height** how thick level ones are; **Height same as width** gives a round pen again.
- **Position:** where the path sits in the stroke: **Left** (the path is the stroke's left edge, as the path runs), **Centre**, **Right**, or any value from −100 to 100.
- **Join** and **caps:** joins are miter, round or bevel. Caps (open paths, one for each end) are flat, round, square, round inset (the round tip stops at the end point), or cut along an axis through the end point: **Aligned to axis** picks level or upright, whichever is nearer a square cut.
- **Fill** (closed paths): fills the inside too, so only the outer edge of the stroke shows.
- **Pen points** change the pen along the path. **Add pen point** puts one on the selected point, or partway along a segment; **Place on path** moves it anywhere (2 is the second point, 2.5 halfway to the third). Each has a **Pen width**, **Pen height**, **Angle** (turns the pen, which shows when width and height differ), **Position**, and **Progression in** / **out** (0 changes evenly; towards -1 the change stays close to the point, towards 2 the point's pen is held far along the segment). The pen changes from one point to the next, through any points between them. An open path's ends keep the stroke's settings unless they have a point of their own; on a closed path, a single point sets the pen for the whole path. The diamonds on the canvas are the pen points; click one to edit it.
- **Expand Outline** turns every stroked path of the glyph into ordinary outlines, in all masters at once. **Remove stroke** fills the path again.

The stroke settings apply to the same path in every master and intermediate layer, so the masters stay compatible; each master keeps its own width (and pen-point widths), which interpolate. A stroke's outline always has the same structure for the same path, whatever the width, so a thin and a heavy master interpolate in a variable font. Masters whose strokes differ in join, caps, fill, where pen points sit (which segment, or on a point) or smooth points are reported as incompatible.

Strokes are expanded to outlines when you export (TTF, OTF, WOFF2, variable fonts) and when you export UFO sources. Inner corners can leave small overlaps; static exports remove overlaps, and variable fonts allow them. Strokes are read from and written to .glyphs files (versions 2 and 3) as Glyphs' own stroke attributes and pen points; brushes are kept in the layer's user data.

### Brushes

A **brush** is a glyph whose outline is drawn along a path instead of a pen, for example an arrow that follows a curve. Name the glyph `_brush.something` (glyphs whose names start with an underscore aren't exported, so the brush itself stays out of your fonts) and give it a `start` and an `end` anchor: the part of the drawing between them stretches to the path's length and bends to follow it; anything beyond them extends past the path's ends. Without the anchors, the brush's left and right edges at y = 0 stand in.

In the Stroke panel, choose the brush from **Brush** (the list shows every glyph whose name starts with `_brush`). **Pen (no brush)** goes back to a pen. Change the brush glyph and every path drawn with it follows. Brush curves are split a fixed number of times before bending, so masters stay compatible.

### The pixel tool

The **Pixel** tool (X) draws a glyph out of components of a glyph named `pixel`, placed on the grid (Font settings › Font tech › Drawing grid; the spacing must be 2 or more and sets the pixel size).

- Click a grid cell to add a pixel there, or click a pixel to remove it. Drag to paint (or erase) a run of cells; the whole drag is one undoable step.
- If the font has no `pixel` glyph yet, Kernest offers to create one: a square the size of the grid, not exported.
- Change the `pixel` glyph (a dot, a cross, a diamond) and every pixel glyph changes with it.

### Masks and shape order

A **mask** is a path that cuts away from the shapes drawn before it, like a stencil, without changing their outlines. Use it to notch a stem or trim a serif while keeping both shapes editable.

- In the **Layers** tab, the rows under your layer are its shapes. The tree lists the layer's paths and components in drawing order, top drawn first.
- Select a path and tick **Mask** to make it a mask: it then cuts every shape above it in the list (the shapes drawn before it), and the editor shows it as a dashed outline with the cut-away area greyed.
- **↑** and **↓** move the selected shape. With **Reorder in all masters** ticked, the same move happens in every master and intermediate layer, so the glyph stays compatible.
- The Mask setting applies to the same path in every master. Masters with different masks are reported as incompatible.

Masks are applied when you export (fonts and UFO sources); the exported glyph has the cut outline and no mask. Save As .glyphs keeps masks, and Glyphs shows them as its own masks.

### Locks and focus

- **Lock a path:** right-click an edge › **Lock Path** (or **Unlock Path**). A locked path can't be selected, moved or edited; the knife and filters leave it alone.
- **Lock a component:** right-click the component › **Lock Component** (or **Unlock Component**). A locked component shows a small lock at its origin. You can still select it, but dragging, arrow-key nudges, the X and Y fields, Transformations and Align leave it where it is; select it with paths and the paths move without it. Locking also places it by hand, so its anchors no longer move it. Locks are kept in `.glyphs` files both ways.
- **Lock a glyph:** **Glyph › Locked** toggles a lock on the whole glyph. A locked glyph shows a badge, refuses edits with a short notice, and is marked in the Glyphs tab. Unlock it the same way.
- **Focus on Selected Path:** dims every other path so you can work on one contour without distraction. **Clear Focus** (or Esc) restores them. Focus is a view aid only — it changes nothing in the saved font.
- Locks are saved in the `.kernest` file. A font that uses any lock saves at format version 6; older files without locks keep opening and saving at their own version.

### Hints and pixel preview

Choose **Font tech** at the bottom of the panel on the right, or take the TrueType hint tool. The letter is shown with its hinted pixels, with cards beside it at 12, 16, 24 and 48 px as an export hints it. The panel has:

- **Hints** — **Automatic**, **By hand** or **Off**. By hand, the hints are listed and named on the letter (such as **Stem 90**), and you pick points and use **+ Stem**, **+ Snap** or **+ More**, which also switches between up-and-down (Y) and sideways (X) hints.
- **At one size** — **Size** is the preview size; **Shift** moves the picked points at that size alone.
- **Drawing mode** — Grayscale, ClearType or DirectWrite; **Compare** lays the unhinted outline over the pixels.
- **Pixel letters** and **Pictures in the font** — **+ Bitmap size** (the **Bitmaps and SVG** list), **+ Pixel tool**, **+ PNG** and **+ SVG**.
- **Curve compatibility**, and under **More** the preview text, **Autohint glyph**, **Remove hints**, the hinting preview, PostScript hints and the pixel preview.

**Done** returns to drawing.

- **PostScript hints:** the section lists the glyph's hints. With no manual hints, Kernest derives them automatically from the master's stems, draws them faintly on the canvas and shows their count. **+ Horizontal**, **+ Vertical** and **+ Ghost** add hints; each has a direction, position and width. A width of 0 makes a *ghost hint* that marks a single edge — the button beside it picks which edge (top/bottom for horizontal hints, right/left for vertical ones). Manual hints replace the automatic ones for that glyph, and hint bands are drawn across the advance on the canvas. Every change is one undoable step.
- **Pixel preview:** shows text at real pixel sizes, with **Hinted** and **Unhinted** columns side by side. Type a test string (it starts with the current glyph's character) and comma-separated sizes (12, 16 and 24 by default; 1–512 pixels). The hinted side uses the same TrueType hinting as the export, so zone and stem changes show up right away; the unhinted side stays the same. If hinting can't be applied — for example a mistake in the control instructions — the panel says why and the hinted side falls back to the unhinted outlines.

## Guides and background

### Guides

Drag a guide's round knob to move it, or drag its line elsewhere to turn it (Shift for 15° steps). **Alt+drag** drops a copy. With a guide selected, **Lock angle** stops it turning; a layer's guide can **move with** the left, right or both sidebearings when spacing changes; a master's guide can be limited to **Only in glyphs** (names separated by spaces, `*` for any text). **View › Metric names** hides the names on the metric lines.

With a guide selected, **Tab** and **Shift+Tab** move to the next or previous guide and the arrow keys move it (Shift for larger steps). Double-click its round knob to turn it by 90°. With two points selected, right-click and choose **Add Guide Through These Points**.

A guide is a straight reference line to align stems, serifs or whole glyphs against. A guide belongs either to the layer you're editing or to the master: a **global** guide is drawn in every glyph of that master, so one baseline or cap-height guide serves the whole font. Global guides are drawn in a different colour from local ones.

- **Add:** right-click the canvas and choose **Add Horizontal Guide** or **Add Vertical Guide**, or drag from the strip at the left or top edge of the canvas into the glyph. Dropping back on the strip cancels.
- **Move:** drag a guide to slide it. While you drag a point near a guide, the point snaps onto it.
- **Edit:** double-click a guide to open its panel: position (X, Y), angle, a name, and a lock. A locked guide can't be dragged until you unlock it.
- **Make global / Make local** in the panel moves the guide between the layer and the master, keeping its position, angle, name and lock.
- **Measure** in the panel makes it a **measurement guide**: wherever it crosses the outline (components included) a small square is drawn, with the distance between each pair of crossings, as with the Measure tool. Unlike the tool, a measurement guide keeps showing its numbers whatever tool is active, as long as guides are shown. A global measurement guide measures every glyph of its master. Measurement guides are kept in Glyphs files (`showMeasurement`).
- **Delete** removes the selected guide.
- **Show or hide:** View › Show Guides (Ctrl+Shift+L).

Guides are saved in the `.kernest` file, undo with Ctrl+Z, and are never exported into the font.

### Background

Each layer can hold a background drawing, shown tinted behind the outline. Use it to trace a sketch or keep an earlier version of the glyph while you rework the outline.

- **Edit › Selection to Background** (Ctrl+J) moves the selected paths out of the outline and into the background, replacing what was there. **Add to Background** (Ctrl+Shift+J) also moves them, but keeps the existing background and adds to it. With nothing selected, the whole layer is used.
- **Swap with Background** exchanges the outline and the background; **Clear Background** removes the background.
- **Many glyphs at once:** select them in the overview, then choose **Selection to Background**, **Add to Background** or **Swap with Background** in the right-click menu or the **Edit** menu (the two shortcuts work there too). Each glyph's whole drawn outline moves within the current master, and one Undo takes it all back. Components and anchors stay where they are, so accented letters keep their parts. The two move commands leave the background of a glyph with no outline as it is, while **Swap with Background** brings it forward. Locked glyphs are left alone.
- **Assign Background from Another Font…** puts a reference font behind many glyphs at once: select them in the overview (Ctrl+A for all), then choose it in the right-click menu or the **Edit** menu. The reference can be a font open in another window or a file, such as a `.ttf`, `.otf` or `.woff2`. Each glyph takes the drawing with the same code point, else the same name, scaled to your font's units per em, into the background of the current master. It replaces any background that was there, and one Undo takes it all back.
- **Edit Background** (Ctrl+B) lets you draw on the background directly: the pen, rectangle and ellipse tools edit the background while the outline stays untouched. Press Ctrl+B again to return to the outline. The sidebearing fields are paused while you edit the background.
- **Show or hide:** View › Show Background (Ctrl+Shift+B).

The background is saved in the `.kernest` file and never exported into the font.

### Images

Place a scan or a sketch behind a glyph to trace it.

- **Glyph › Add Image…** picks a PNG, JPEG or GIF file. The image sits behind the outline at its own size; drag it to move it (unless it's locked).
- **Drop image files on the Glyphs tab** to place many at once, in the current master. A file named after a glyph (`a.png`, `a.ss01.jpg`) goes to that glyph, wherever you drop it; a single file with any other name goes to the cell (or List row) you drop it on, which lights up as you drag. A picture more than twice the em tall or wide is scaled down to fit between the descender and the ascender. Files that aren't PNG, JPEG or GIF, are over 50 MB, or belong to locked glyphs are listed and left out. The whole drop is one undo step.
- Click a placed picture, or its row under **Layers**, and it gets its own panel: **X**, **Y**, **Turn**, **W** and **H**, buttons that line it up with the glyph, **Fade** to make it fainter or stronger, **Lock in place**, **Trace**, and the note tools. Cropping, replacing, revealing and removing it are under **More**. A bar above the picture has **Fit to cap height**, **Crop**, **Lock**, **Fade** and **Remove**. Under **Layers**, the **Background** row opens with **Send shape**, **Swap**, **Edit** and **Clear**.
- The panel sets position (X, Y), size (W, H, in font units), rotation and lock. **Crop to glyph** shows only the part inside the glyph's width, from descender to ascender; **Reset Crop** shows all of it again. **Reveal** opens the file's folder; **Replace…** picks another file; **Remove** takes the image away.
- **Trace to outline**, on the picture's bar and under **Trace** in its panel, adds outlines of the picture's dark shapes to the layer. It traces the part you see (crop to one letter first), where the picture stands, with points at the leftmost, rightmost, top and bottom of curves and at corners. **Detail**, in the selected picture's panel, sets how closely it follows the picture: lower is smoother with fewer points, higher keeps more of the grain. The picture stays, anything already drawn stays, and **Undo** takes the traced outlines away. It suits dark ink on light paper; expect to tidy the result, and straighten a scan that leans before tracing it (turn the picture).
- Each master and layer has its own image.
- **View › Show Image** shows or hides every image.

Kernest stores the image's file path, not the picture: relative to the font's folder when the image is inside it, so a folder you move together keeps working. If the file is missing, the editor shows an "Image not found" box in its place. Images are never exported. Save As .glyphs keeps them as Glyphs background images.

### Annotations

Annotations are review notes on the canvas, for yourself or for someone checking the design. Choose the **Annotate** tool (A), then pick a mark in its palette:

- **Text note:** click to place, then type the note in the palette. Its width can be set.
- **Arrow:** points at something; set its angle.
- **Circle:** rings an area; set its diameter.
- **Plus** and **Minus:** mark a spot to make thicker or thinner.

With the select arrow in the palette, click a mark to select it; **Shift+click** adds or removes more, and **Ctrl+A** selects them all. Drag to move the selection, use the arrow keys to move it by 1 unit (Shift: 10, Ctrl: 100), and press Delete (or **×**) to remove it. With one mark selected, a round handle reshapes it: a note's width (its text wraps), a circle's diameter, an arrow's direction. Double-click a note to edit its text; it can have several lines. **View › Show Annotations** shows or hides them all. Annotations are saved with the layer, are never exported, and come back from Save As .glyphs.

### Inspector and side panels

The inspector on the right follows what you select.

The panel is one list of sections that fold to their title: **Position and size** (with Align and Distribute), **Combine**, Transform, Fit Curve, Dimensions, Stroke and Corner components, **Spacing**, **Glyph**, **Anchors**, Image and **Font tech** (bitmaps, SVG, hints and pixel preview). Glyph and Anchors stay reachable while something is selected, a folded Spacing still shows its numbers, and Kernest remembers which of these sections you folded.

The **Parts** tab on the left shows the font's reusable pieces as pictures (their names without the `_part.`, `_corner.` or `_brush.` in front), with the part you have selected marked, in four groups: **Accents** (marks), **Building blocks** (smart parts and glyphs whose name starts with `_`), **Corners and ends** (`_corner`, `_cap`, `_segment`) and **Brushes** (`_brush`). Drag a part onto the glyph, or click it (Enter) for **Add to this glyph**, **Edit part** and **Show uses**; double-click opens it. An accent goes to its anchor; other parts land where you drop them. Corners, caps, segments and brushes go on the point you drop them on, or on the selected point. **+** creates a new part in that group.

With one part selected, the canvas says what the glyph is made from, the part gets a box with eight handles that scale it (Shift keeps its shape, Alt scales about its middle) and the anchor it sits on is marked. The right panel shows:

- **Part** — the button swaps it, **Sits on** names its anchor (in every master), then **Edit part** and **Make separate**.
- **Stretch** — sliders, for a part set up to stretch.
- **Position and size** — **X** and **Y** of its lower left corner, **Turn**, **W**, **H** and **Slant**, and the align buttons. Its scale in per cent and the lock that places it by its anchors are under **More**.
- **Build more from this** — for an accent, accented glyphs the font doesn't have yet, built in one step.
- **Spacing** — when the glyph takes its spacing from its first part, **Follows E** (for example) and **Set by hand**, which places that part by hand and brings back the sidebearing fields.

Hovering an **Align** or **Distribute** button shows the result before you click. Values apply when you press Enter or leave the field. **View › Show Sidebar**, or **Side panels** in the **View** button, hides both side panels; Kernest remembers the choice. That button also switches what the canvas shows.

**Picking whole shapes.** Click inside a shape to select it; it gets handles. Drag inside a selected shape to move it. Drag from inside a shape that isn't selected to draw a selection rectangle. Drag a handle to resize (Shift keeps the proportions, Alt resizes from the centre), or drag just outside a corner to rotate (Shift turns in 15° steps). Double-click inside the shape to go back to its points. Hold Alt over another shape to see the distances to it.

**Right-click** a shape, point or empty canvas for cut, copy, paste, duplicate, delete, flip, align, join, lock, anchors and guides. Right-click a tab to close it or the others.

**Edit › Duplicate** (Ctrl+D) copies the selection a little to the right and below. Shift+1 fits the glyph in the window and Shift+2 fits the selection.

### Preview area and preview window

**Preview** in the top bar opens one preview for everything. **Waterfall** shows the text from 144 to 12 px, **One size** at the size you pick, and **Paragraph** is a long text you can edit, with **Find** (Ctrl+F). It follows the text of the tab you came from until you type your own; **Samples…** fills in a sample string. **Kerning**, **Dark**, **Flip** and **Blur** are in the bar. On the right are the style (a master, an instance or all instances), OpenType features, language, direction, letter spacing, and **Send to Figma or Office…**, which loads the fonts for this Windows session. **Use real shaping** sets the text with the font as it would export; turn it off to see the glyphs as drawn and double-click one to open it. **Open in Window** puts the same preview in its own window, for a second display.

Type **/Placeholder** in the preview text (or press the **Placeholder** button) and it shows the glyph you are editing, so you can space a glyph in any context: with `/Placeholder` in place of the n in `ononnoon`, editing n changes them all. In the Edit View, **Home** and **End** open the previous and next glyph in the font; with Shift they follow the Font View's visible order, after its filters and search. The measure tool keeps to multiples of 45° while Shift is held, and **G** turns the measured line into a guide along it. Right-click the canvas for **Glyph Colour** and **Layer Colour**. In a text tab, a typed `\n` starts a new line, in a sample string too.

**Center glyph** keeps the glyph being edited in the middle of a long line. In a text tab, **Options › Language** shapes the preview with a language's localized forms.

**Flip** mirrors the preview and **Blur** softens it, to judge shapes and spacing afresh. **All instances** shows a line for each instance; click a name above the lines to hide or show it. Drag to move a long line around.

**View › Show Preview** (Ctrl+Alt+P) (**Preview strip** in the **View** button) opens a preview area under the canvas. It draws one line of text as it will look in the font, and updates as you edit.

- **Text:** the glyph being edited, by default. Type other text around it, such as `nn/a nn` (use `/glyphname` for glyphs without a character). Each glyph tab keeps its own text.
- **Master or instance:** the menu chooses what to draw. **Master being edited** follows the master you're working on; pick another master, or an instance to see the glyphs interpolated there.
- **Size** sets the text size, and **Invert** switches to white on black.
- Drag the line above the area to change its height, or focus it and press ↑ or ↓. Double-click a glyph in the preview to open it.
- The area's height, size, colours and the master or instance are remembered.

**Window › Text Preview** opens the Preview page at its long text, set in the font as it will look. Its **Open in Window** button shows the page in a window of its own, for example on a second display.

**Window › Preview Window** (Ctrl+Alt+Shift+P), or **Open in Window** in the preview area, opens the same preview in a separate window, for example on a second display. It follows the editor: the preview text of a glyph tab, or the text of a text tab, and keeps the last one while another tab is open. **Keep on Top** keeps it in front of the main window. The window has its own master or instance, size and colour choices, and it closes when Kernest closes.

### Fit Curve and Dimensions panels

**Fit Curve** sets how full the selected curves are. A curve segment counts as selected when both of its end points, or either of its handles, are selected. Each button moves both handles of every selected segment to that percentage of the way from its end point to the corner where the two handle lines meet: lower values give flatter, rounder curves, higher values squarer ones (a circle is about 55%). **From** and **To** set the range the eight buttons span, 55% to 85% at first; Kernest remembers them. Under the buttons the panel shows the selection's current tension, or "mixed" when the selected segments differ. Segments whose handles are parallel, point away from each other, or would only meet far beyond the segment (as on half of a two-point circle) have no usable corner and are left as they are. Each click is one undoable step.

**Dimensions** lists every master's standard stems from **Font settings › Masters**, with the master you're editing at full strength. Select two points and it shows the distance between them across (↔) and up and down (↕); a vertical stem that equals the distance across, or a horizontal stem that equals the distance up and down, is marked with ✓ (within half a unit). With no stems set, the panel says where to add them.

### Transform panel

The **Transform** section of the panel on the right scales, rotates, skews and mirrors the selected paths and components — or the whole layer when nothing is selected.

- **Scale X %** and **Scale Y %** resize; **Rotate °** turns counter-clockwise; **Skew X °** and **Skew Y °** slant; the two mirror buttons flip left-to-right or top-to-bottom.
- The nine-point picker chooses the origin the transform works around: a corner, an edge midpoint or the centre of the selection's bounding box.
- **All masters** applies the same transform to this layer in every master, so the glyph stays compatible.
- **Or from** turns about the baseline, half or full x-height or cap height, or the centre set with the Rotate or Scale tool.
- Typing a value applies it at once, as one step that Ctrl+Z undoes. **Reverse** applies the last scale, rotation or skew the other way.

**Components.** With one component selected, the panel on the right has its X and Y, scale, rotation and skew. **Swap** changes the glyph it uses.

**Aligning.** The row of align buttons lines up the selected paths, points, anchors and components:
- **Align left, centre and right** line them up horizontally; **top, middle and bottom** line them up vertically.
- **Distribute horizontally** and **Distribute vertically** leave equal gaps between three or more of them.
- What moves together:
  - a path with all of its points selected moves as one shape;
  - otherwise each selected point moves with its handles;
  - each component and anchor moves on its own.
- **to** picks what they line up with:
  - **Selection**: the box around the whole selection.
  - **Glyph width**: for left, centre and right, the left edge, the middle of the advance width or the right edge.
  - **A metric line**: for top, middle and bottom, the baseline, x-height, cap height, ascender or descender. For example, select points, choose **x-height** and click **Align top** to put them all on the x-height.
- Each click is one step that Ctrl+Z undoes. A moved component stops following its anchors.

**Boolean operations.** Three more buttons in the same row, also in the Path menu, combine closed paths:
- **Union** merges the selected paths, or every path when none is selected.
- **Subtract** takes the selected paths away from the unselected ones, for example a circle over a stem to cut a hole.
- **Intersect** keeps only the parts where the selected paths overlap the unselected ones.
- With nothing selected, Subtract and Intersect use the frontmost path (the last one drawn) as the selected one.
- A path counts as selected when any of its points is. Each side is merged first, and only unselected paths the selected ones reach change: paths elsewhere in the glyph stay as drawn.
- The result keeps curves and follows the usual path direction, so holes run the other way. On a compatible glyph, it applies to every master when the results still interpolate.
- Open, locked and stroked paths, and components, take no part. If open paths were selected, Kernest says so.

**Align Selection** (Path menu, Ctrl+Alt+Shift+A) lines the selected points, handles and anchors up on one line:
- It picks a vertical line when they're closer together horizontally, and a horizontal line otherwise.
- The transform origin picks the line: the origin's column gives left, centre or right; its row gives top, middle or bottom.
- With exactly one point and one component selected, the component moves so that its origin (its `origin` anchor, or else where the baseline starts) is on the point, and is placed by hand from then on.

### Measuring

With the **Measure** tool (L), drag a line across the outline. Kernest marks where the line crosses the outline and shows the distance between each pair of crossings, plus the line's angle — handy for checking stem widths and diagonals. Esc clears the measurement. While editing the background, the measure tool measures the background instead.

While the tool is active the canvas also shows the coordinates of every point and anchor (on-curve points in blue, off-curve points in green) and, in red, the X and Y distance between neighbouring on-curve points; with an italic angle, an X distance of 0 is a line that follows the slant. The ruler's angle is read counter-clockwise from straight up. Hold **Ctrl+Alt** in any other tool to get the Measure tool until you let go.

### Grid and view toggles

- **Grid:** Font settings › Font tech › Drawing grid has **Spacing** and **Split**. Points snap to a grid of Spacing ÷ Split units while drawing and dragging. Spacing 0 turns the grid off.
- **Other settings** (Font settings › Font tech), kept in the font and in `.glyphs` files as Glyphs keeps them:
  - **Arrow**, **Shift** and **Ctrl** (on **Drawing grid**): how far the arrow keys move a selection — plain, with Shift and with Ctrl (1, 10 and 100 unless set).
  - **Accents follow their base letter** (on **Parts and names**), switched off: components you add from now on are placed by hand instead of by their anchors. Components already in the font keep their own setting (change one with the anchor-lock button next to its name in the panel on the right).
  - **Use friendly glyph names** (on **Parts and names**), switched off: the exported fonts keep the glyph names as they are; production names (the glyph's own or from custom glyph data) aren't used, and Export's **Use production names** is off.
- **Master icons:** in Font settings › Masters and axes, **Icon glyph** names a glyph that is drawn, in each master, next to the master's name in the status bar of the Glyphs screen (Glyphs' "Master Icon Glyph Name" parameter). Glyphs' stock icons are kept for Save As .glyphs.
- **View menu:** Show Points, Show Anchors, Show Guides, Show Background and Show Bounding Box (the rectangle around the outline) each switch their drawing on or off. So do **Show Background Points** (the background's points), **Show Hints** (the PostScript hint bands) and **Show Info** (the box with the selection's position and size at the top of the sidebar). With **Fill Preview** on, the glyph is filled solid while you hold the Hand or Zoom tool.
- **Zoom and scroll:** pinch on a trackpad or Ctrl+scroll to zoom, **Ctrl+Alt+0** for Actual Size (one font unit to one screen point), and drag the bars on the right and bottom edges to scroll.
- **View button:** **Points, Metrics, Anchors, Guides, Zones** and **Background** are also in the **View** button at the end of the tool bar. Kernest remembers these choices between sessions.
- **Alignment zones** (View › Show Alignment Zones, or **Zones** in the View button) shade the master's zones (Font settings › Masters and axes) and mark points by height, so overshoots are easy to check:
  - **Gold diamond:** the point sits exactly on a metric line (baseline, x-height, cap height, ascender or descender).
  - **Ring:** the point is inside an alignment zone, as an overshoot should be.
  - **Small warning triangle:** the point is up to 3 units outside a zone or off a metric line, which is usually a slip.
  - Hovering a mark says which it is. Brace layers use their master's zones.

## Anchors and composites

With one anchor selected, **Tab** and **Shift+Tab** step to the next and previous anchor. **View › Show Mark Cloud** (on by default) draws, faintly, every mark that attaches to the selected anchor, placed on it, so you can see where each one lands; hover one to see its name.

**Reset** by the Anchors heading (or **Reset Anchors** on the right-click menu) replaces the anchors with the ones suggested for the glyph, in every master when the glyph is compatible. **Alt+drag** an anchor to leave it and place a copy, and double-click one to rename it.

An anchor is a named point that tells other glyphs where to sit: a mark above a letter, a second mark above the first, or the join between two cursive letters. Anchors are drawn with their name beside them, and their shape says where they sit: a diamond exactly on a metric line, a square in an alignment zone, a circle anywhere else.

- **Show or hide:** **View › Show Anchors** (Ctrl+Shift+A).
- **Add:** right-click the canvas and choose **Add Anchor**. **Rename** it in the panel on the right; **drag** it or nudge with the arrow keys (Shift for ×10); **Delete** removes it. Every anchor edit undoes with Ctrl+Z.
- **Glyph › Set Anchors** (Ctrl+U) puts sensible anchors on the selected glyphs (or the open glyph) in every master at once:
  - letters get `top` at cap height or x-height and `bottom` at the baseline, plus `ogonek` where the name calls for it;
  - marks get `_top` at the bottom of their outline and `top` at its top, so they hang from the letter's `top`; marks that sit below use `_bottom` and `bottom`;
  - ligatures get `caret_1`, `caret_2`… between their parts, and cursive letters get `entry` and `exit`.
  - Glyphs that take no anchors are left alone.
- **Components that align:** select a component and use the lock button beside X and Y. Closed (green) means the component is placed by its anchors and follows them when they move; open (grey) means you placed it by hand and it stays put. A mark placed by anchors offers its own `top` as a target, so a second mark stacks on the first instead of on the letter.
- **Turning it on and off:** right-click a component (or several selected ones) › **Disable Automatic Alignment** or **Enable Automatic Alignment**.
- **Ligatures:** in a glyph named like a ligature (`f_i`, `lam_alef-ar`), aligned letters stand side by side, each starting where the one before ends (right to left for Arabic, Hebrew and other right-to-left scripts), and the glyph is as wide as all of them. A UFO doesn't record alignment, so the ligatures of an opened UFO start out placed by hand.
- **Figures:** an aligned figure component (`one`, `twosuperior`, `zero.numr`) stays aligned when you move it straight up or down, with the arrow keys, Shift-drag or the Y field.
- **Glyph › Create Composites…** builds glyphs from their parts by name: `Aacute` becomes `A` + `acutecomb`, placed by anchors in every master. Glyphs that already have outlines keep them, unless you tick **Replace existing outlines**. **Add Glyphs** has the same option as "Build composites from their parts", so typing `Aacute acutecomb` draws the composite and its mark in one step.
- **Add Component** can add to every master at once: tick **Add to all masters** in the picker. Right-click a component and choose **Decompose Component** to turn just that one into outlines in the current master; nothing else moves.
  - **Preferred marks:** when a variant of a mark exists, composites use it:
    - a suffixed composite uses suffixed parts, so `aacute.sc` is built from `a.sc` and `acutecomb.sc`;
    - uppercase letters use `.case` marks (`Aacute` uses `acutecomb.case`);
    - `i` and `j` under a top mark become `idotless` and `jdotless` and use `.i` or `.narrow` marks (`imacron` uses `idotless` and `macroncomb.narrow`). Marks below, as in `idotbelow`, keep the dot.
    - Without a variant, the plain mark is used.
- **Alternate anchors:** a glyph can have more than one anchor of a kind, named with a suffix after an underscore: `top_viet` or `top_alt` next to `top`. With a component selected whose glyph or a mark before it has such anchors, the panel on the right shows **Anchor**. Pick `top_viet` to attach the component there instead of `top`; for example, an acute next to the circumflex in `ecircumflexacute`. The mark keeps its own `_top`. The choice applies in every master, and **Default** goes back to `top`. Ligature slots such as `top_1` aren't alternates. Glyphs files keep the choice both ways; a font that uses it saves at format version 28.
- **Contextual anchors:** an anchor whose name starts with an asterisk, such as `*top` on `i`, is a second place for marks to attach in a given context. Select it and type the context in **Context** next to its name, as in Glyphs: glyph names (or `@classes` and `[lists]`) around `*`, which stands for the glyph itself, such as `f *` (after f) or `* t` (before t); separate several contexts with `;`. Write `&` for the mark where it doesn't directly follow the glyph (`* @low &`), and `lookupflag …;` before a context to set its lookup flags (such as `lookupflag UseMarkFilteringSet @low;`). Add a suffix for a second contextual anchor of the same kind: `*bottom.noon` and `*bottom.reh` each have their own context, and both take the marks with `_bottom`. In exported fonts, a mark with `_top` attaches to `*top` where the context matches and to `top` everywhere else. A context naming a glyph the font doesn't have is reported on export and left out. Glyphs files keep the context both ways.
- **Anchors through components:** a composite has its components' anchors too, through any nesting, so marks attach to `Edieresis` with the `bottom` of its `E`. An anchor of the composite's own wins, and among components the later one wins (a mark's `top` above its letter's). Ligatures are left alone. A custom parameter **Propagate Anchors** set to `0` switches this off.
- **Joining parts:** give one part an `#exit` (or `exit`) anchor and the next an `#entry` (or `entry`), and the components connect there, as an `n` built from a stem and an arch. The composite's width covers them all. `#` anchors aren't exported.
- **Cursive preview:** in a text tab set right to left, each letter's `entry` meets the `exit` of the letter before it, as `curs` does in the exported font.
- **In exported fonts:** anchors become the OpenType `mark` and `mkmk` features (marks on letters, marks on marks), `curs` for cursive joins, and ligature carets in `GDEF`. Adding a mark by its name (`acutecomb`) also gives it its code point (U+0301), so text typed with combining marks shapes correctly.

## Spacing and kerning

The **Space** workspace has a **Words** / **Pairs** / **Groups** switch: Words is a text tab, Pairs is the kerning table. **Glyphs** in the top bar, or Ctrl+F, shows the glyph list. To see the result in long text, use **Preview** in the top bar (see [Preview area and preview window](#preview-area-and-preview-window)).

In **Words**, the bar holds the text, **Words**, **nnonn** and **HHOHH** (spacing strings; Words brings your text back) and **Samples**. **Options** also holds the writing direction and previous/next sample. Drag a gap to kern the pair, or drag a letter to move it between its neighbours (its width stays). The panel on the right has the pair's kerning with **Apply to: Similar letters / Only this pair**, the letter's spacing and groups, and **Pairs to check**: common pairs not kerned yet (click one, use **Next pair**, or press Enter in the text field). Where a pair looks loose it shows a suggested value, such as **0 → −70**: **Use** stores it (by the letters' kerning groups where they have them) and **Use all** takes the ones listed, each as one undo step. Below, **Suggested spacing** › **Review suggestions** compares the other letters of the shown master with n, o, H and O and lists new left and right sidebearings; **Use** or **Dismiss** each one, or **Use all**. It covers drawn Latin, Greek and Cyrillic capitals and small letters with their own outlines; letters with metrics keys, accented letters made of components, and locked letters, small capitals and superscripts are left alone. A monospaced font (marked as fixed pitch, or every drawn letter, figure and punctuation mark one width) gets no spacing or kerning suggestions, and composites that align automatically follow their base letter. Both are measured estimates, not a designer's eye: nothing changes until you use one, so look at it in words and undo what you don't like. The floating bar under the line has the drawing tools, which open the letter at the cursor, the zoom and **View**.

**Pairs** draws every pair in its row. On the left, **Show** narrows the list to whole groups, single pairs or the pairs the Words text uses, **Not kerned yet** offers common pairs (**Add** shows one at 0; it is kept once it gets a value), and the arrows pick the direction. On the right, set the space with the slider or the step buttons, choose what it **Applies to**, and see it in a word. **Changes go to: All masters** writes values to every master. Below the table, **Remove unused** is Clean Up, **Merge into groups** is Compress, and **Copy to other masters…** copies the pairs there or to the clipboard for **Paste**. **Search options** (with **Show All Glyphs**) is folded at the foot of the right panel.

**Groups** shows the kerning groups of one side as cards; **Right sides** / **Left sides** picks the side. Drag a letter to another card, or back to **Without a group**; **+** on a card takes letters or glyph names with spaces between them, **+ Group** starts a group from the picked letter, and **⋯** moves the picked letter there or deletes the group. On the right: the letters, their sides laid on top of each other, the group's name, and **Space on this side**. **Keep all letters the same** gives the other letters a metrics key that follows the first; **Linked spacing** on the left lists every such link, and **Update all** is Glyph › Update Metrics. **Suggest groups** (top left) compares the sides of the letters that have no group yet on the shown side, in every master, and proposes new groups and additions to the ones you have. Only the shape counts, not the spacing, and accents don't. Letters are grouped with their own kind (capitals, small letters, figures, punctuation) and script. Nothing changes until you accept: press a letter to leave it out, **Accept** one group, **Accept all**, or **Dismiss**. A letter takes the kerning of the group it joins; each accept is one undo step. Suggestions come from simple measuring, so check them, especially diagonals and open sides.

The rest of this section is about text tabs, which **Words** uses, and about kerning pairs.
- **Text tabs** (Window › New Text Tab, Ctrl+T): type sample text to see your glyphs together.
  - Click between two glyphs to place the cursor. The panel on the right shows that pair and the glyph after the cursor: the kerning **Value**, then **Spacing of** the glyph (its kerning with the glyph on each side, **Left**, **Width**, **Right**) and its **Left group** and **Right group**.
  - **With the mouse:** drag sideways between two letters, or drag the value badge under the cursor, to kern them. Drag the two small grips at the top of a glyph to change its left or right sidebearing. Escape cancels a drag.
  - **Apply to** appears when the pair has a kerning group: **All similar letters** (every glyph in the same groups) or **Only this pair** (an exception), with the two one-sided exceptions under **More exceptions**. It goes back to **All similar letters** when you move to another pair.
  - Glyphs that are not drawn yet show as a dashed box with the character.
  - The list on the left shows every glyph and whether it is drawn. Type in **Find a glyph**, then click one to add it to the end of the text.
  - **Spacing and kerning from the keyboard:** hold Shift as well for steps of 10 units. The status bar shows the new value for a moment, and each key press is one undo step.

    | Keys | Does |
    |---|---|
    | Alt+← / Alt+→ | Kern the pair at the cursor 1 unit tighter / looser |
    | Ctrl+← / Ctrl+→ | Right sidebearing 1 unit smaller / larger |
    | Ctrl+Alt+← / Ctrl+Alt+→ | Left sidebearing 1 unit larger / smaller |
    | Ctrl+Alt+↑ / Ctrl+Alt+↓ | Move the outline 1 unit right / left inside the same width (both sidebearings at once, for monospaced designs) |
    | Ctrl+Alt+E | Make the pair at the cursor an exception with its current value, or remove its exception |

    The sidebearing keys act on the glyph after the cursor (or before it, at the end of a line). A sidebearing linked by a metrics key is left alone, and the status bar says so. With **No kerning** chosen in the Kerning preview menu the kerning keys are off, and with **Kerning, spacing locked** the spacing keys are. Change any of these keys in **Settings › Shortcuts**.
  - **Kerning bars:** each kerned pair shows a bar under the baseline, as wide as the kerning: red where the glyphs move closer, green where they move apart, with the value below it. Exceptions have a dashed bar and a diamond marker. Hover a bar to see the pair it comes from (for example `@A | @V`); click it to open the **Kerning window** with that pair selected.
  - **Measurement line:** tick **Options › Measure** in the toolbar (or press Ctrl+Alt+M) to draw a dashed line across the text at one height, half the x-height at first. For every glyph it shows the distance from the glyph's left edge to where the line first meets the outline, the distances between crossings (stems and counters), and from the last crossing to the right edge. Type a height in the field under **Measure**, or drag the round grip at the start of the line. The setting and height are remembered. The line measures the current master, so it is hidden in vertical text, in Shape preview and while previewing another location.
  - **Kerning preview** (in the **Options** menu) has three settings, remembered between sessions:
    - **No kerning** sets the text without kerning, also in Shape preview and the Preview strip, and turns the kerning shortcuts and fields off. Use it to judge the spacing alone.
    - **Show kerning** (the default) shows and edits kerning as above.
    - **Kerning, spacing locked** shows kerning but locks the LSB, width and RSB fields, so only kerning can change.
  - **Options** also holds **Show at** (the master, an instance or a custom location), **Metrics** (which also labels every glyph's sidebearings and width), **Show Group Members** (the other glyphs of the pair's kerning groups, drawn faintly behind it, in left-to-right text) and **Shape preview**, which previews OpenType features on the sample text (see [Features](#features)).
  - The **Preview** strip at the bottom shows the text in every master at once; the status bar names the pair at the cursor and its kerning. The tab is named after its text.
  - The **Samples** menu lists the strings from **Settings › Sample texts**, by group. **Edit › Select Sample Text** (Ctrl+Alt+F) opens them in a picker: choose with the arrow keys and Enter, or click; **Keep open** leaves it up. **Edit › Select Next / Previous Sample String** step through them; assign keys in **Settings › Shortcuts**.
  - **Writing direction:** the three buttons in the toolbar set the tab to **left to right**, **right to left** or **vertical** (Ctrl+Alt+Shift+L, R or V). Each tab keeps its own direction.
    - Right to left, lines start at the right edge. The arrow keys follow the text, so ← moves to the next glyph, and Alt+→ tightens the pair at the cursor. Latin words and numbers inside right-to-left text keep their own order (a simplified bidi algorithm). Glyphs take their direction from their **Writing direction** property, else from their Unicode value or name. Kerning between glyphs of different directions isn't applied.
    - Vertical text runs top to bottom in columns from right to left. It uses each glyph's vertical metrics (see [Glyph properties](#glyphs-tab)), and the spacing fields become **TSB**, **Height** and **BSB**. Kerning works here too: it moves the lower glyph up or down, Alt+← / Alt+→ tighten and loosen it, and **Spacing of** also has **Origin** (the height of the vertical origin), **Top group** and **Bottom group**.
    - With **Shape preview** on, the text is shaped in its direction, run by run, so Arabic joins and reads right to left. Vertical text uses the font's vertical metrics and `vert` features.
    - By default a tab switches to right to left when its text starts with Arabic or Hebrew letters, and back for other letters. Turn this off under **Settings › Look › Text direction follows the language**.
- **Kerning** (**Pairs**, or Window › Kerning, Ctrl+Shift+K): the kerning pairs of the current master, in three separate lists: **Left to right**, **Right to left** (Right (first) · Value · Left (second)) and **Vertical** (Top (first) · Value · Bottom (second)). Each has a filter box and a row for adding pairs. Click a pair to preview it on the right, where the group members are listed too. **Search options** narrow the filter: group pairs or exceptions, left or right side, or only pairs touching the glyphs selected in the Glyphs tab. The **−** button deletes the selected pair.
- **Kerning groups:** a glyph has a **left group** (used when it's on the right side of a pair) and a **right group** (used when it's on the left side). Group pairs are written as `@group`. A pair between two specific glyphs is an **exception**, and it overrides the group pair. Right-to-left kerning uses the same two groups, mirrored: the first glyph is on the right, so its **left group** counts, and the second glyph's **right group**. Vertical kerning has its own groups: the upper glyph's **bottom group** and the lower glyph's **top group**.
- **Vertical info:** on the **Vertical** tab, the glyphs of the selected pair have their **TSB**, **BSB**, **Origin** and **Height** under the list.
- **Export and Glyphs files:** right-to-left kerning goes into GPOS with the rest, and vertical kerning into a `vkrn` feature (left out if your feature code already has one). Save As .glyphs keeps all three lists and the four groups. A font that uses right-to-left or vertical kerning, or top and bottom groups, saves at format version 41. Opening an older font moves the right-to-left pairs it kept in the left-to-right list to the **Right to left** list, writing a group out as single glyphs where no group on the other edge matches.

### Kerning tools

In Pairs (the Kerning window), **Rename group** (in the panel on the right, for a pair that uses a group) renames it in every glyph and pair. With **All masters** ticked, deleting a pair removes it from every master. **Pair side starts with** is a third way to match the filter.

In the pairs table, click **Left**, **Value** or **Right** to sort. The **↑** and **↓** keys walk the pairs. **Ctrl+click** and **Shift+click** mark several, which **Delete** removes and **Copy** copies.

The buttons under the table tidy the pairs of the current master, or of every master with **All masters** ticked. Each is one undo step.

- **Merge into groups** moves glyph pairs one step up to their groups, the left side first: `T–m` becomes `@T–m`, and the next Compress makes it `@T–@n`. A pair whose value the group kerning already gives is removed. One that differs from it, such as `T–ö` at −40 where `@T–@o` is −70, stays: it's a real exception.
- **Remove unused** removes pairs that do nothing: zero values, pairs naming a glyph or group that doesn't exist, and exceptions equal to the group pair they fall under.
- **Copy** takes every pair of the master; **Paste (Overwrite)** puts them into another master (or another font), replacing values already there, and **Paste (Keep)** only adds the pairs that are missing.
- **Show All Glyphs** lists the glyphs of each group under its name.
- In hand-written feature code, `@MMK_L_T` stands for the glyphs whose right group is T (used on the left of a pair) and `@MMK_R_o` for those whose left group is o (used on the right), as in Glyphs: `pos @MMK_L_T' -50 @MMK_R_o;`.
- A `kern` feature you write yourself doesn't replace the kerning from the pairs table. Export applies your rules first, then the kerning pairs, so a pair kerned by both gets both values added up. Glyphs' `# Automatic Code` line isn't needed. Feature code without `languagesystem` lines gets `DFLT` and `latn` added, so your rules reach Latin text.

## Managing the glyph set

- **Window › Glyph Info…** (also in the Glyph menu) searches the glyph database by name, character, code point, category or script, and **Add to Font** adds what is missing.
- **Add Glyphs** also takes ranges such as `uni01FC:uni01FF` and recipes such as `a+acutecomb=aacute`; it asks before replacing a glyph that is already drawn.
- **Glyph › Update Glyph Info** makes the category, script, production name and code point follow the name again. Renaming moves a code point that came from the old name.
- Pasting a glyph whose name is taken by a drawn glyph adds it as `A.001`. **Paste Special** can paste only some data, in the active master or all: outlines, anchors or spacing, and under **More** the width, each sidebearing, metrics keys, kerning groups, or the copied glyphs as components.
- **Alternates next to base** in Font View shows `a.sc` right after `a`.

## Vector apps and metrics

- **Ctrl+V** in Edit View adds outlines copied in Illustrator, Affinity or Figma (SVG, EPS or the PDF Illustrator copies). Another app's SVG sits on the baseline at its own size. If the outlines would land outside the glyph, Kernest offers to move them. **Copy as SVG and PDF** in the canvas menu copies the layer for a vector app.
- **Import Outlines** offers to add glyphs for files named after ones the font lacks. A stroked path in a PDF becomes a stroked path with the same width.
- **File › Export Metrics…** writes one master's widths, sidebearings, kerning and groups to a `.kmetrics` file (Kernest's own format). **Import Metrics** reads it, an AFM file or a font, in four sidebearing modes, for all or the selected glyphs, optionally leaving aligned components alone.
- UFO export can name glyphs by their **production names**.

## Masters, axes and instances

**Masters** in the top bar shows the glyph in its masters side by side, when the font has two or more. The master with the coloured border is the one you edit; click another to edit that one. The list on the left shows every master, its eye shows or hides that column (the one you're editing stays), and the grid under it opens another glyph. They zoom and pan together, and up to three are shown at once, around the one you're editing. A side master with more than 300 points shows its outline without them. The **Edit / Map / Compare** switch at the top of the left panel goes to the other two Masters screens. **Map** shows where the masters (circles) and styles (diamonds) sit on the axes: click or drag anywhere, or select the dot and use the arrow keys (Shift for bigger steps), to see a line of text at that place beside the same line in each master. The panel on the right changes the axis picked on the left: its range, a curve from the values people choose to the design values drawn, its named steps and whether apps list it. **+** beside Masters or Axes opens the font settings, and **Bring in** adds masters from another font, or a helper master used by one part only. **Compare** is one list of every glyph whose masters don't match: those that can't be blended, and those that only look odd in between. Click a card's title or a letter to see it on the right: the two masters laid over each other, a slider for any weight between them, which shape answers to which, and buttons that give one master the other's shapes (one Undo step; its width and anchors stay). The two lists above the counts choose which masters. **Fix what's safe** sorts out shape order, direction and start points everywhere it can, as one Undo step. Each letter has its own button too: **Match the order** puts the other masters' shapes in the default master's order, **Show the point** picks the point one master has too many, **Move start point**, **Fix** and **Line up handles** repair that letter, and **Open both** takes you to it in **Edit**; and the **Spacing**, **Kerning** and **Font details** counts open the comparison of the two chosen masters at that part, and **Another font…** compares this font with a file. **Move** in the panel on the right sets whether moving points (dragging, the arrow keys or typing X and Y) changes every master (**Together**, the usual choice) or only the one you're editing (**One at a time**). Together, each master's points move the same distance as the ones you moved; a master whose outlines are built differently stays as it is, and one Undo takes the whole change back. Resizing, rotating and other reshaping change only the master you're editing. Select one point to see where it is in each master, and type new numbers to place it in that master alone. **Stem and width** lists, for each master, **S**, the glyph's usual upright stem measured from its outlines (a dash when none can be told), and **W**, its advance width; type either to change it in that master. **Do the masters match?** in the panel on the right says whether the glyph's masters line up, and lists other glyphs that don't. **Fix** sorts out shape order, direction, start points and kinks; **Show** opens a glyph that needs drawing work, such as a missing point. A fix belongs to the glyph it changes: undo it there, or from **Glyphs**. **Master settings**, under **More**, opens the page where masters and axes are set up, and **Draw** goes back to one large canvas. Under the columns, **Between masters** sets a word at any weight: drag the slider, or press **Play** to run from one end to the other. **Save as style** keeps the place you stopped at as an instance; to take it back, switch to **Glyphs** and press Ctrl+Z.

### The Font pages

The **Font** workspace (Ctrl+I, **Font settings**) lists its pages under **About** and **For experts**. **Find a setting** searches every page.

**Details** has cards for the name, the people, the license, the description and the sample text, with your notes below. On the right, **In a font menu** shows the family name set in your font, and **Ready to export** lists what is still missing.

**Heights and lines** draws the master's ascender, cap height, x-height, baseline and descender with your H, h and n between them. Drag a line's handle, or focus it and use the arrow keys (Shift for 10 at a time); each change is one undo step. **Line of my own** adds a named metric line. Below are the same numbers to type, the italic angle, line spacing (**Automatic** or **By hand**), stem widths, units per em and the underline. Zones, TrueType hints and master parameters stay on **Masters and axes**.

**Colour palettes** is its own page. Each palette is a row with its colours and your colour letters drawn in them; the first is **Normal** on white and the second **Dark** on dark, and its **⋯** switches **On white** or **On dark** (only for looking, not saved in the font) or removes it. Pick a colour to change it or how much it is faded in the panel on the right, and see which letters use it. **Contrast** says which colours are hard to read on their palette's background. **+ Colour**, **+ Palette** and **Different colour in each master** add to them, and **Expert** holds the COLR and SVG export switches and **Remove colour**.

The pages **For experts** are **Font tech** (cards for small-size sharpness, smoothing by size, zones and stems, the drawing grid, large character sets, parts and names, old apps, the file format and custom parameters; the rarer settings fold open inside their card), **Glyph order**, and **Masters and axes**, which holds both on one page. Search still finds them by their old names, such as **Other** and **Axes**.

**Find a setting** also matches a field's tooltip and a page's name, and shows the code view under **Features** when only the code holds what you typed. **Ctrl+K** lists the fields too: choosing one opens **Font** filtered to it.

**Styles** lists every style with a sample drawn from your font, its weight and width, and whether you **drew** it (a master sits there) or it is **made for you** by interpolation. **Suggest a full set** adds the standard weights your weight axis reaches, and italics with an italic axis; one **Undo** takes them back. Pick a style to move it along the axes, rename it, link it as a bold or italic and choose what export does with it; the less common settings are under **Expert**. **Add for each master**, **Generate as New Font**, **Instance as master** and reordering work as before.

In **Font settings**:

- **Name in other languages** on **Details** holds the family name in other languages, and **Expert names** holds the other names' (**Copyright in other languages** and so on); export writes them into the font's name table.
- **Scale the font to** a new units per em scales outlines, metrics and kerning.
- **Named metrics** add lines such as small cap or shoulder, or another script's ascender, with a position and overshoot per master. A metric or a stem can be limited to a category, a case or a script; Edit View draws only the lines that apply to the glyph.
- Under **Masters and axes**, drag ⠿ to reorder them, copy from **Nothing** to add an empty master, and tick **A metric typed here changes every master** to edit them together.
- An axis can be **Hidden** from apps' sliders. **Copy** and **Paste** on **Custom parameters** move them between fonts.


**Instance as master** (Font settings › Styles) adds a master at the chosen instance, with the outlines the font interpolates there. Drag styles in the list to reorder them.

In Font settings › Styles, **Add for each master** adds an instance at every master that has none, and **Move up** / **Move down** reorder them. In a text tab, **‹** and **›** step through the sample strings.

**Ctrl+1** to **Ctrl+9** switch to the first to ninth master.

In **Font settings › Styles**, click a style in the list to edit it. Everything about a master, including its zones, stems, line spacing and parameters, is on its card under **Masters and axes** (line spacing also on **Heights and lines**).

Open **Font settings** (Ctrl+I) to set:

- **Family:** the family name, units per em and version.
- **Date:** when the font was made, in UTC. Pick a date and time, or click **Now**; **×** clears it. Export writes it into the `head` table as the creation date, while the modified date is always the export time. Left empty, both are the export time. Fonts can't store dates before 1904. Glyphs files keep it as `date` (a Glyphs date with a time zone is turned into UTC) and UFOs as `openTypeHeadCreated`; opening a compiled font reads its creation date. A font with a date saves at format version 29.
- **Small-size sharpness** (on **Font tech**): **Automatic** autohints on export, **By hand** uses only the hints set on letters, and **Off** adds none. The choice is saved in the font (format version 51) and **Sharpen small sizes** on Export shows the same one (off and on again there keeps **By hand**); until you choose, each export follows that tick. **Open small sizes** shows a letter hinted. The card's settings (see [Export](#export)):
  - **From** and **To:** the range of text sizes, in pixels per em, that gets hinting instructions (8 to 50 by default).
  - **Increase x-height up to** (folded, with the rest below): at sizes up to this one, the x-height is rounded up so lowercase letters stay legible (14 by default; 0 turns it off).
  - **Hint composites as whole glyphs:** hints accented letters and other composites as one shape, instead of through their components.
  - The fold also holds the rest of ttfautohint's settings; the **Limit** box on the card is the hinting limit. They are: **Hinting limit** (above this size no instructions run; 0 means no limit), **Fallback stem width** (empty uses the default master's first horizontal stem), **Default script** and **Fallback script** (script tags such as `latn`), **X-height snapping exceptions** (sizes such as `8-12, 15`; empty lets Kernest pick them from the x-height zone), **Windows compatibility**, **Symbol font**, **Adjust components**, **Fallback scaling**, **TTFA table** and **No version info**. **Stem width mode** is kept for Glyphs files, but Kernest's autohinter always uses `qsq` and the export says so. Glyphs' TTFAutohint options parameter fills these in; options Kernest can't use (such as `--family-suffix`) are named when the file opens.
  - **Add a kern table** (on **Old apps**) adds a legacy `kern` table to static fonts, as Glyphs' Export kern Table does: the kerning as glyph pairs (group kerning expanded, a glyph's own pair winning over its group's), for older apps that don't read kerning from GPOS. One table holds at most 10920 pairs; when the expanded group kerning has more, the strongest kerns are kept and the export says how many were left out. Variable fonts never get one. Other table switches from Glyphs files, such as Export morx Table, are kept but not written; the export says so.
  - **Smoothing by size** (the gasp table): how TrueType exports are rendered at each range of sizes, with Gridfit, Grayscale, Symmetric gridfit and Symmetric smoothing for each. **+ Range** starts with the usual two ranges (8 px grayscale, then everything up to 65535 with every flag); ranges must rise and the last must end at 65535. The table goes into every TTF, WOFF2 and WOFF export, hinted or not, in place of the autohinter's own. Empty leaves it to the autohinter (Glyphs' gasp Table).
  - **PostScript hints:** **Blue scale**, **Blue shift** and **Blue fuzz** control how OTF exports keep overshoots near zones; the defaults are the usual PostScript values.
  - **Family blues** and **Family other blues** give the family's zones as bottom, top pairs (such as `-10, 0, 700, 710`), so every style rounds them alike at small sizes. **Stem snap H** and **Stem snap V** replace the stem widths that otherwise come from the masters' stems. They go into the OTF's Private DICT.
  - **Flex hints** (off by default) write pairs of shallow curves in OTF exports, at most 20 units deep such as cupped serifs, as flex hints, so they print flat at small sizes and keep their shape when large.
  - **Control instructions:** TTFAutohint control instructions applied when exporting TrueType, one per line (for example `H point 0 yshift 0.5 @ 12`).
  - Zones and stems under **Masters and axes** guide PostScript hinting. For TrueType, ttfautohint ignores manual zones it can't use.
  - **Manual TrueType hints** (Glyphs' TT Instructor hints: anchors, stems, align, interpolate, diagonals and deltas) are kept on each layer: a `.glyphs` file's hints come in, are saved in the `.kernest` font, and go back out with Save As .glyphs, with their point numbers adjusted for components. A delta's sizes and shifts are read and can be edited; settings Kernest doesn't read are kept as they are. Hints are attached to point numbers, so an edit that renumbers a path's points (adding or deleting points, reversing a contour, a path added in front) removes the hints on that path and says how many; Undo brings them back. Moving points keeps them. A font with them saves at format version 36. TTF, WOFF2 and WOFF exports compile them into each glyph's TrueType instructions (see **Manual hints in exports** below).
  - **TrueType Instructor (Shift+I)** places and edits these hints in the glyph editor:
    - **Y** and **X** in its panel choose the direction: Y hints move points up and down, X hints move them sideways. Only that direction's hints are shown.
    - Click a point to pick it, Shift+click to pick more (they're numbered in the order picked; click empty space to start over). Then add a hint: **Anchor** (1 point, snapped to the pixel grid), **Stem** (2 points, kept an even distance apart), **Align** (2 points: the second moves with the first), **Interpolate** (3 points: the first keeps its place between the other two) or **Diagonal** (4 points: two of one edge, then two of the other).
    - Each hint shows as a letter on the canvas (A, S, L, I, D, and Δ for a delta). Click it to select it, then choose its **Rounding** or remove it with the × or Delete. Every change is one undo step.
    - **Delta** (1 point) moves that point at chosen sizes only, after every other hint, to fix a pixel the hints leave out of place. It starts with a shift of an eighth of a pixel (up for Y, right for X) at the preview size, or 12 px. Select it to change each size's shift (an eighth of a pixel up to 2 pixels either way), remove a size with its ×, or **Add** another size. One delta per point and direction holds all its sizes.
    - **Preview size** (**Size** in the Small sizes view; pixels per em, 1–255; empty turns it off) draws the glyph on the canvas as a TTF export hints it at that size: its pixels on a pixel grid, with the hinted outline. It updates after every change, so you can see a hint or delta take effect.
  - **Manual hints in exports:** TTF, WOFF2 and WOFF files get each hinted glyph's own TrueType program, with or without **Autohint**. With autohinting on, the glyphs you hinted by hand use your hints and every other glyph keeps the autohinter's. Per direction (Y first, then X):
    - **Anchor** rounds the point to the pixel grid (up or down if its rounding says so). A Y anchor on a point inside an alignment zone snaps to the zone's edge, so overshoots line up with flat tops and bottoms at small sizes.
    - **Stem** keeps the two points at least a pixel apart, with the distance rounded. If no earlier hint placed its first point, that point is rounded first. A stem tied to one of the master's stems uses that width at sizes where the glyph's own width is within about a pixel of it, so stems of slightly different widths come out the same.
    - **Align** keeps the second point's distance to the first, rounded as the hint says. **Interpolate** keeps the point's place between its two reference points. **Diagonal** keeps a slanted stem at least a pixel wide across its edges.
    - Points no hint moved follow the ones that did. Glyphs are found in the font by name, and each point by its position in the compiled outline.
    - **Delta** moves its point by its shift at each of its sizes only, after the other hints (DELTAP1).
    - The zones and stems the hints use become control values. A static font gets the master's (an instance between masters gets them interpolated). A variable font gets the default master's, with a `cvar` table that changes them for the other masters, so each weight keeps its own stem widths; any `cvar` the autohinter wrote is kept alongside. If the masters don't all have the same number of zones and stems (stems on the same axes), the variable font measures every stem instead.
    - Some hints can't be compiled; the export report names the glyphs and why, and leaves those glyphs as they were (autohinted or unhinted). That happens when a hint is on a handle of a cubic curve (TrueType outlines keep only the on-curve points of converted curves), on a point the style's outline doesn't have, or in a glyph exported as components.
    - A font without its own **gasp table** or the autohinter's gets the usual one, and a font without the autohinter's settings turns hinting off above the **Hinting limit** (200 pixels unless set).
    - The editor's **Pixel preview** shows the manual hints on its Hinted side too.
  - OTF exports hint every glyph's stems automatically. A master without stems (and no **Stem snap** values) still gets them: Kernest measures the typical stems from glyphs such as I, H, n and o (or, in a font without them, from all its glyphs), uses them for the hints and the stem snaps, and the export log lists the widths it measured.
- **Axes:** for example Weight (`wght`) from 100 to 900, with a default value.
  - **Mapping** (avar): apps use *user* values (the numbers in a font menu or CSS), masters use *design* values. Add points to map one to the other, for example a Weight axis whose user 400–700 covers design 400–900. User values must rise strictly and design values never fall; points stay inside the axis range. With no points, user and design values are the same.
  - **Values** (STAT): names for the styles at each position on the axis, such as Regular at 400 or Bold at 700. Apps show these names. Each value can carry a range (from–to) it covers and link to another axis's value; instances take their style name from these names.
  - **Elidable** (under each instance, once an axis has values): tick an axis to mark the value name at the instance's position as one apps may leave out of style names, like Regular on the weight axis (Glyphs' Elidable STAT Axis Value Name). It does the same as ticking that value's own elidable box.
  - **Style name as STAT entry** (under each instance, once an axis has values): pick the axis for an instance that differs from the origin on that one axis only, such as Semibold. Its style name then becomes the STAT entry of that axis: it replaces the value's label at that position, or adds a value there when there is none (Glyphs' Style Name as STAT entry).
  - Removing an axis takes masters and instances off it (their positions on that axis are dropped) and deletes intermediate and alternate layers that use it. Kernest asks first, and Ctrl+Z undoes it.
- **Axis mappings of a variable font:** under **Variable fonts**, each axis has a mapping field. Write `user=design` pairs such as `300=40, 700=120` to give that variable font its own user values (Glyphs' **Axis Mappings** on a variable font setting); leave it empty to use the font's mapping. The pairs must rise and reach both ends of the axis. Its ranges and value names follow the new user values.
- **Masters:** each master is a full set of outlines at a location on the axes. Add a master by copying an existing one, then edit its outlines. **Add from font…** brings a master in from another font (a compiled font, or a Kernest, Glyphs, UFO or designspace source): pick the source master and its location, and Kernest reports which glyphs are compatible and which differ before anything is added. Each master has **Zones** and **Stems** editors: zones keep edges like the baseline and x-height on one pixel row at small sizes (a positive size marks a top edge, a negative size a bottom edge); stems are the common stroke widths — PostScript exports use them for hints, and TrueType uses the first horizontal stem as its guide width. An instance between masters gets their zones and stems interpolated, as long as every master has the same number of zones and stems in the same order; otherwise it uses the default master's.
- **Instances:** named styles such as SemiBold at a location between masters. They become static fonts on export; untick **Export** on an instance to leave it out. An instance outside the masters (say weight 900 when the boldest master is 700) is **extrapolated**: its static font carries the masters' differences on in a straight line, and variable fonts leave it out. Extrapolated shapes often need a look; a master at each end avoids them. Static instances are interpolated the same way variable fonts are (Glyphs' **Variable interpolation** font type).
  - **Family name** exports the instance as part of another family, so one source can make several families (for example Lexend, Lexend Deca and Lexend Exa). Leave it empty to use the font's family name. Instance names only need to be unique within a family, so each family can have its own Bold. Family names in other languages, from Glyphs files, are kept and written to the font's name table.
  - **Autohint:** untick it to export that instance's TrueType fonts without hinting when the export turns autohinting on (Glyphs' Autohint parameter).
  - **Weight class** and **Width class** set the numbers apps use to sort and match styles (weight 1–1000, width 1–9). Leave them empty (**Automatic**) to take them from the instance's position on the Weight or Width axis, or from its name.
  - **Style link** marks an instance as the Bold, Italic or Bold Italic of another instance (or of the family). Exported fonts then carry the right style-map names, so apps group Regular and Bold as one family.
  - **Naming** (folded under each instance) overrides the names export derives, as Glyphs' naming parameters do: **PostScript name** (nameID 6 and the CFF font name; ASCII, no spaces), **Full name** (nameID 4), **Compatible full name** (nameID 18), **Style map family** (nameID 1, for style linking) and **File name** (the exported file, without extension; characters Windows forbids become `_`). **Name table entries** add records one per line, in Glyphs' syntax: `0; © 2026 Me` writes a Windows record, `9 1; Ada` a Mac one, and `16 3 1 0x407; Familie` gives the platform, encoding and language IDs (decimal, octal with a leading 0, or hexadecimal). IDs 1, 2, 3, 5 and 6 come from the names above, so they can't be entries. Entries in the font's custom parameters apply to every export; an instance's entry with the same IDs replaces them. Glyphs files keep all of these in both directions.
  - **Generate as New Font** turns the instances into masters of a brand-new font, opened in its own window: one master per instance at its location, with the outlines interpolated. Handy for turning a variable design into a static family you can then edit per style.
- **Variable fonts:** by default export builds one variable font covering every axis. **Add variable font** defines extra variable fonts from the same family: each keeps a name, a file name, a range of each axis (empty ends use the axis range) and a set of glyphs (empty keeps every glyph). Export writes one variable file per entry, so a family can ship e.g. a full Weight×Width font plus a lighter Text-only cut.
  - **Family name** gives the variable font a family of its own (Glyphs' Variable Font Family Name), so it can be installed next to the static fonts; empty uses the font's family name. **Name table entries** work as they do for instances. Glyphs 2 files that name the variable font with the font's Variable Font Family Name and Variable Font File Name parameters get one variable font entry with those names.
  - **Disable masters** leaves the ticked masters out of that variable font (Glyphs' Disable Masters). Each axis then spans only the masters that remain: without a Thin master at the light end, the weight axis starts at the next master. Named instances the remaining masters can't reach are left out, and the export says which. If the default master is left out, the nearest remaining master becomes the default. Instances can carry the same setting in Glyphs files, and they're then interpolated without those masters.
  - **Origin** picks the master this variable font uses as its default (Glyphs' Variable Font Origin). Its location becomes the default value of every axis, so apps show that master when no axis is set; **Default master** keeps the font's own. A master left out by Disable masters, or outside the variable font's axis ranges, can't be the origin: the export says so and keeps the default.
  - **STAT table** writes the axis value names into that variable font (Glyphs' Export STAT Table). Untick it to leave the STAT table out.

- **Virtual masters** (Font settings › Masters and axes): a named location that only glyphs with intermediate layers there use. Use it for an axis that changes only a few glyphs, such as a Crossbar axis that raises the bar of A, E, F and H: add the axis, add a virtual master at its far end, then give those glyphs an intermediate layer at that location. Every other glyph stays as drawn along that axis. Locations must lie inside each axis' range. Save As .glyphs writes them as Glyphs' Virtual Master parameter.
- **Glyph swaps:** each instance and each variable font can swap glyph drawings when it's exported. Use this, for example, for a style whose default `g` is the single-storey form.
  - **Rename Glyphs** takes pairs such as `dollar=dollar.alt`. The exported `dollar` gets the drawing of `dollar.alt`, and the other way round. Unicode values stay with the names. Kerning groups, kerning and the rules in your feature code follow the drawings. If the second glyph doesn't exist, the first one is simply renamed.
  - **Remove Glyphs** lists glyphs to leave out of that export, such as the alternates you swapped in. `*` and `?` work as wildcards, so `*.ss01` removes every `.ss01` glyph.
  - Removing a glyph decomposes the components that use it and drops its kerning. Rules in your feature code that need it are removed too, along with classes, lookups and features left empty. Generated features are built from the glyphs that remain.
  - Save As .glyphs writes both as Glyphs parameters.
- **Glyph processing:** each instance has a **Glyph processing** fold with more of Glyphs' parameters:
  - **Keep Glyphs** exports only the glyphs it lists, plus `.notdef`. Wildcards work, such as `A*, a*`.
  - **Decompose Glyphs** turns the components of the listed glyphs into outlines.
  - **PreFilter** and **Filter** run filters on that instance's outlines, one per line, written as in Glyphs:
    - `RoundCorner;20` rounds corners.
    - `OffsetCurve;10;10` offsets outlines horizontally and vertically; add `;1` to make a stroke instead.
    - `Transformations;Slant:8` slants outlines. It also takes `OffsetX`, `OffsetY`, `Scale`, `ScaleX` and `ScaleY`, joined with `;`.
    - `RemoveOverlap` removes overlaps.
    - `Extrude;30;45` extrudes 30 units at 45°; `HatchOutline;20;8;45` hatches with 8-unit bars every 20 units at 45°; `Roughen;20;5;5` roughens with 20-unit segments moving up to 5 units each way; `RoundedFont;20` rounds every corner by 20; `TransformMetrics;110;10;10` makes the width 110% and adds 10 units to each sidebearing; `InterpolateWithBackground;50` blends halfway to the background. Glyphs doesn't document names for these, so they are Kernest's own.
    - End a line with `;include:A,B` or `;exclude:A,B` to choose the glyphs a filter works on.
    - PreFilter runs before overlaps are removed, Filter after.
  - Untick **Remove overlaps** to keep that instance's overlaps even when the export removes them.
  - A variable font's fold has **Decompose Glyphs** and **Decompose all components** (Glyphs' Decompose Components in Variable Font). Its **Glyphs** list takes wildcards too.
  - Under the fields, a note lists anything an export would warn about: patterns that match no glyph, filters Kernest doesn't have, and numbers it can't read. The export goes on without them.
  - Glyphs files bring these parameters in and Save As .glyphs writes them back. A font that uses them saves at format version 24.
- **Export-specific feature code:** each instance and each variable font has a **Feature code** fold with Glyphs' feature parameters. They change the feature code for that export only. They apply in order, to the generated features and to your own code:
  - **Replace Feature** gives a feature new code: write its tag, a semicolon, then the code, such as `liga; sub f i by f_i.alt;`. If the font has no such feature, it's added.
  - **Remove Features** leaves features out, such as `liga, dlig`. A removed feature is also taken out of `aalt`.
  - **Replace Prefix** and **Remove Prefixes** work on the prefixes that Glyphs files bring in. A prefix is the code under a `# Prefix: name` line. Write the name, a semicolon and the new code.
  - **Replace Class** gives a class new glyphs, such as `Uppercase; A B C`. **Remove Classes** removes class definitions.
  - Untick **On** to keep a parameter without applying it. When a parameter names something the code doesn't have, a note appears under the parameters and in the export report. The export goes on without that parameter.
  - These parameters come from Glyphs files and go back to them. A font that uses them saves at format version 23.

- **Compiler parameters** (custom parameters on the font or an instance):
  - **TrueType Curve Error** is how far, in units, a TrueType curve may stray from the curve you drew. A larger number makes smaller files. It isn't applied to a font with manual TrueType hints.
  - **InterpolationWeightY** takes an instance's heights from another weight than its widths.
  - **Local Interpolation** interpolates some glyphs elsewhere: `120; include: a, g, s` gives one value per axis, then the glyphs.
  - **Keep Transformed Components**, set to 0, turns scaled, turned or slanted components into outlines. Overlapping components are always kept.
  - **Remove post names for webfonts** leaves glyph names out of WOFF and WOFF2 files.
  - **Feature for Feature Variations** set to `rclt` applies a variable font's glyph swaps after the other substitutions; `rvrn`, the default, applies them before. Other features aren't supported.
  - The curve, InterpolationWeightY and Local Interpolation settings change static fonts only.

A font with masks, annotations, images, interpolation curves, virtual masters or glyph swaps saves at format version 14.

**Number values** (Font settings › Masters and axes) are named numbers with a value per master, such as a `padding` of 24 in Regular and 48 in Bold. Feature code uses them as `$padding` or `${padding*2}` (see [Features](#features)). **Add number** adds one; rename it or remove it in its row. They come from and go back to Glyphs files.

**File › Compare with Font…** opens a report comparing the open font with another font file: Font settings, master metrics, glyphs, kerning and feature code, with only the differences listed. Use it to check what changed between two versions, or between family members such as Regular and Italic. **File › Compare Masters…** compares two masters of the open font the same way. **Use Left** and **Use Right** copy a value, a width or a kerning pair across, as one undoable edit. Another font is only read, so values can be taken from it but not written to it.

- **Glyphs** are compared on the default masters (or the two masters you picked): glyphs on one side only, different numbers of paths, points or components, the same structure with points or components moved (more than half a unit), and different widths. Click a glyph to see both versions side by side; **Open in the glyph tab** opens it in this font.
- **Kerning** is compared in every master the two fonts share by name; if no master names match, the two default masters are compared. **Features** are compared feature by feature and lookup by lookup (and the classes and language systems before them); click one to read both versions. Spacing inside a line doesn't count as a difference.
- When the two fonts have different units per em, the other font's metrics, widths, outlines and kerning are scaled to this font's size first, and the report says so.
- Type in the filter box to find a glyph, pair or field, switch sections on and off, and choose which kinds of glyph difference to list. Long sections show 200 rows at a time; **Show more** adds the next 200.

The report changes neither font.

**File › Compare Family…** lists the settings in which the open fonts differ, such as names, vertical metrics and missing glyphs.

Switch the master you're editing with **View › Master**; the status bar on the Glyphs screen names it, with its icon if it has one. Previews interpolate live.

- **View › Show Master Compatibility** (Ctrl+Alt+Shift+N) draws every master and intermediate layer of the glyph over the one you're editing. Each segment is green when it matches in every layer, amber when it turns more than 20° somewhere (usually a missing or misplaced point), and red when it can't be interpolated (a line in one master and a curve in another, or a point too few). The current layer's paths and components are numbered in their drawing order, and dotted lines link each path's start point, each component and each anchor across the layers, so a start point on the wrong point or shapes in a different order show at once. A component with another glyph, or an anchor some master lacks, is labelled in red. The legend says whether the glyph is compatible; click a layer in it to edit that layer.
- In that view, drag a start point onto another point of its path to start there, or onto another start point to swap the two shapes. **Filter › Shape Order…** shows every layer side by side. The font parameter **Enforce Compatibility Check** set to 0 hides the markers in Font View.
- **View › Show All Masters** draws the outline of every other master and intermediate layer in its own colour behind the one you're editing, with the same legend.
- **Edit › Keep Layer Selection in Sync** (on by default) keeps the selected points when you switch to another master or layer of the glyph, as long as its paths have the same points; turn it off to start with nothing selected. Kernest checks that every glyph can be interpolated, meaning the same number of paths, points and components in each master, and lists the glyphs that can't be in the **Incompatible** category of the Glyphs tab.

**Custom parameters** (Font settings › Font tech) lists the settings from a Glyphs source that Kernest doesn't use itself, with their values exactly as Glyphs writes them (`1`, `"text"`, `(a, b)`, `{key = value;}`). They're kept with the font and written back by Save As .glyphs. Kernest applies some of them when it exports (Export sbix Table, SBIX to SVG and Color Layers to SVG; see [Bitmaps and SVG](#bitmaps-and-svg), Color Layers to COLR; see [Layered colour fonts](#layered-colour-fonts), and the OS/2 and post ones below) and keeps the others without using them. Edit a value, switch one off with **On**, add one with **+ Parameter**, or remove it; a value Glyphs couldn't read is refused.

- **OS/2 and post parameters:** **Add OS/2 parameter…** adds one with a starting value. Kernest writes them into the exported fonts:
  - `fsType`: embedding permissions, shown as checkboxes (Restricted license, Preview & print and Editable exclude each other; No subsetting and Bitmap embedding only add to them). Empty means installable.
  - `panose`: the ten PANOSE classification digits, such as `(2, 11, 5, 2, 4, 5, 4, 2, 2, 4)`.
  - `unicodeRanges` (bit numbers) and `codePageRanges` (Windows code pages such as `1252`, or `"bit 29"`). Without them, export works the ranges out from the glyphs.
  - For a Chinese font, pick **Simplified Chinese (936)**, **Traditional Chinese (950)** or both under **Chinese code pages** in **Add OS/2 parameter…**. Worked out from the glyphs, a Simplified font can be marked Traditional, which Windows Explorer shows as 繁體字.
  - `isFixedPitch` (`1` for monospaced), and the strikeout, subscript and superscript sizes and offsets (`strikeoutSize`, `subscriptYOffset`…).
- **Per master:** each master in Font settings › Masters and axes has its own **Parameters**. A master's value wins over the font's; an instance between masters gets the numbers interpolated, and lists and switches from the default master. Line spacing and underline values are interpolated the same way.
- **Per instance:** each instance in Font settings › Styles has an **OS/2 parameters** fold with the same editor. Its values win over its master's and the font's in that instance's static fonts only, so `fsType` set on the Italic instance changes only the Italic files; variable fonts don't use them. They're kept when the file is saved as .glyphs and reopened. **Apply instances** saves them with the instance's other changes.
- A value Kernest can't use (a PANOSE without ten digits, two of fsType's first three bits) is listed under the parameters and in the export report, and left out of the font. A font with custom parameters, backup layers, strokes or corner, cap and segment components saves at format version 13.

**Line spacing** (Font settings › Heights and lines) sets how far apart lines of text sit and where the underline goes: typo, hhea and win ascender, descender and line gap, plus underline thickness and position. Leave a field empty and it's worked out from the ascender and descender on export. Win ascent, win descent, line gaps and underline thickness can't be negative. **Use Typo Metrics** applies to the whole font: apps then space lines by the typo values. A font that sets any of these saves at format version 12.

### Interpolation curves

Normally every point moves in a straight line from one master to the next. With the **Interpolation curves** tool (I), a point can follow a curve instead, so a turning stroke or a swinging tail doesn't shrink or kink halfway.

- Edit the lower master of the two (for example Light, when Light and Bold sit on the Weight axis). Each point shows where it is here (blue), in the next master up the axis (purple) and in the next master down (yellow), with a dotted line for its path.
- **Drag** the knob in the middle of a point's line to bend the path through that point.
- **Click** a point to choose its curve in the panel: **Linear** (the straight line), **Intermediate point** (through a point halfway), **Handles** (a curve with two handles), or **Rotation** (a turn around a centre; **Center** puts the centre halfway between the two positions, and the direction can be **Auto**, the shorter way, **Clockwise** or **Counterclockwise**).
- The small **timing graph** in the panel shows how far the chosen point has travelled at each step to the next master: steep parts move faster, flat parts slower. It is read-only; change the curve to change it.
- With more than one axis, pick the axis in the panel. A curve only works when there's a compatible master further up that axis with the same position on every other axis.

Curves don't change the masters. When you export, Kernest adds intermediate layers a quarter, half and three quarters of the way between the two masters, with each curved point on its curve and every other point interpolated as usual. Static instances and variable fonts both follow these layers. Places that already have an intermediate layer keep it. Save As .glyphs keeps curves in Kernest's own layer data.

### Interpolation warnings

A glyph can be compatible and still morph badly between masters. Kernest compares every master and intermediate layer with the default master and warns when:

- **a path runs the other way round:** it turns inside out halfway;
- **a closed path starts at a different point:** its points slide round the outline;
- **two similar paths are in a different order:** they swap places halfway;
- **a smooth point kinks:** its handles are straight in both masters but bend between them;
- **a stroke gets thinner:** halfway between the masters it is clearly narrower than in either, as a stroke that turns can be. Corner points aren't measured, and nothing wider than a third of the em counts as a stroke.

These glyphs get an amber dot and are listed in the **Interpolation warnings** category of the Glyphs tab; the smart filter rule **Interpolation** finds them too. In the glyph editor, a banner lists each warning. **Fix order, direction and start points** lines those up with the default master in one undoable step. **Line up handles** in Masters takes a kink out by giving the other masters the default master's handle proportions. A thinning stroke needs drawing by hand, often with an intermediate layer. Exporting a variable font lists the glyphs that still have warnings, without stopping the export.

## Display parameters

Custom parameters, as in Glyphs, on a master or the font (the master's wins). A value such as `kana: 5` applies to that script only.

- **CJK Grid**, **CJK Grid Horizontal** (columns), **CJK Grid Vertical** (rows) and **CJK Guide** (inset in percent) draw a dotted grid and a second square in Han, kana, Hangul and Bopomofo glyphs. **Design Grid** (`columns,rows`) draws a grid in any glyph. All show with the metrics.
- **shoulderHeight** (Arabic, Hebrew, Indic and Southeast Asian glyphs) and **smallCapHeight** (small caps) take the x-height line's place.
- **Master Background Color** and **Master Stroke Color** (each with a **Dark** version) colour the canvas, and the master's outlines behind another master's.
- **Preview Ascender** and **Preview Descender** set the room a line has in the preview; **EditView Line Height** sets the line spacing of a text tab, in font units. **Instance Preview**, on an instance, lists the glyphs **All instances** shows for it.
- **Default Layer Width** is the width of new glyphs; a suffixed glyph still copies its base glyph's.
- **Ignore custom GlyphData file** skips a GlyphData file next to the font. **Write lastChange** and **Write DisplayStrings** set to `0` leave those out of a saved `.glyphs` file, and **Use Line Breaks** keeps feature code's line breaks in it.
- **Import Font** (`{Path = "other.glyphs";}` or a plain path) adds the glyphs of another file that this font doesn't have. **Import Master** (`{Master = "Bold"; Path = "other.glyphs";}`) adds a master, with its layers and kerning. Both are read when the font opens, from a path next to it; what they bring is exported but not saved into this font, and is edited in its own file. A linked file's own links aren't followed.
- **Grid Spacing** below `1` keeps coordinates to hundredths of a unit in exported CFF (`.otf`) fonts.

## Names and notes

Font settings › **Details** holds the names that go into the exported font's name table: designer and designer URL, manufacturer and manufacturer URL, copyright, vendor ID, license and license URL, trademark, description and sample text. Leave a field empty to leave it out of the export. The family name is there too.

**Text tokens** in these fields, and in Name Table Entry parameters, are filled in for each exported font: `© {{{year}}} {{{familyName}}}` becomes "© 2026 My Font". The tokens are `{{{familyName}}}` (an instance's own family name, if it has one), `{{{styleName}}}`, `{{{year}}}` (the year of the export), `{{{version}}}` (such as 1.002), `{{{versionMajor}}}`, `{{{versionMinor}}}`, `{{{designer}}}`, `{{{manufacturer}}}` and `{{{vendorID}}}`. The **Text tokens** list under the fields shows them too. A token Kernest doesn't know stays as written, and the export says which. Instance names and feature code can use tokens too. `{{{numberName}}}` is a master number value, `{{{H:width}}}` a glyph value (`width`, `lsb`, `rsb`, `name` or `unicode`), and `{{{font.…}}}` or `{{{master.…}}}` a value by its path, such as `{{{master.ascender}}}`.

Font settings › **Notes** is a free text box for remarks to yourself about the font. Notes are saved in the `.kernest` file and undo with Ctrl+Z, but they are never exported into the font. Switch to **Preview** to read them as Markdown: `#` headings, `**bold**`, `_italic_`, `-` lists and `[links](https://…)`.

Font settings lists its pages on the left and shows one at a time. **Find a setting** searches every page at once.

## Features

Font settings › **Features** shows each feature as a card with a switch: on, Kernest writes it from your glyph names. Pick a card to see its code; **Edit by hand** turns it into your own code, which replaces the generated one once you press **Apply features**. **Try it** shapes a line of your text, with switches that change only the preview. Drag the list under **Order**, or press Alt with the arrow keys, to change the order the features are written in. **Update all**, **Import .fea…** and, under **Code**, the whole editor with snippets and errors are all there. Beside the feature code, an outline lists its prefixes, classes and features. Click one to go to it; an entry with a compile error is marked.

OpenType features are the substitutions and positioning rules that run when text is shaped: ligatures, stylistic alternates, mark placement and so on. That page is where they come from.

- **Automatic features:** Kernest reads your glyph names and offers a card with a switch for each feature it can build: `liga` from ligature names like `f_i`, `ss01`…`ss20` from suffixes like `a.ss01`, and `aalt` gathering the alternates and referring to your other features. Glyphs that are set not to export are left out of the rules. For joining scripts, positional forms build `init`, `medi`, `fina` and `isol` (`beh-ar.init`, `beh-ar.fina`…) and, for Syriac, `med2`, `fin2` and `fin3`, under the right script, so Arabic letters join without hand-written code. `ccmp` swaps `i` and `j` for `idotless` and `jdotless` before a top mark (any mark with a `_top` anchor). Turn a switch on and the feature is generated for you; its card shows exactly what will be compiled. More features come from Glyphs' naming conventions:
  - **Fractions:** `.numr` and `.dnom` figures (or `.numerator` and `.denominator`) make `numr` and `dnom`. With a `fraction` glyph too, `frac` turns `1/2` into a numerator, the fraction slash and a denominator. Fraction ligatures named like `one_fraction_two.afrc` make `afrc`.
  - **Figures:** `.tf` makes `tnum` and `.osf` makes `onum`. `.lf` makes `lnum`, and `.pf` makes `pnum`. `.tosf` is reached from both `.tf` and `.osf`, so `onum` and `tnum` together give tabular oldstyle figures. Each of these features also leads back to your default figures.
  - **Ordinals and zero:** `ordn` puts `ordfeminine` and `ordmasculine` after figures, makes `numero` from `N o period`, and uses `.ordn` alternates. `zero.zero` (or `zero.slash`) makes `zero`, and `.sinf` makes `sinf`. Figures and brackets named like `zeroinferior` make `subs` and `sinf`, and like `onesuperior` make `sups`.
  - **Ligatures:** `f_f_i.dlig`, `c_t.hlig` and `x_x.rlig` make `dlig`, `hlig` and `rlig` from their parts.
  - **Other suffixes:** `.titl`, `.swsh`, `.cswh`, `.ornm` and `.hist` make the features of the same name. `.pc` makes `pcap` (lowercase) and `c2pc` (capitals).
  - **Indic scripts** (Devanagari `-deva`, Bengali `-beng` or `-bengali`, Gujarati `-gujarati`, Gurmukhi `-gurmukhi`, Oriya `-oriya`, Kannada `-kannada`, Malayalam `-malayalam`, Tamil `-tamil`, Telugu `-telugu`), with Glyphs' names: the virama is `halant-deva`; `ra-deva` + virama makes `reph-deva` (`rphf`) and virama + `ra-deva` makes `rakar-deva` (`blwf`); a consonant + virama makes the form without its final `a`, such as `k-deva` (`half`; `haln` in Kannada, Malayalam, Tamil and Telugu); a consonant + `nukta-deva` makes the precomposed nukta letter, such as `qa-deva` (`nukt`). Ligatures join their parts with `_`: `k_ssa-deva` and `j_nya-deva` (`akhn`), conjuncts of half forms such as `t_ta-deva` (`cjct`; `akhn` when a part has no half form, as with `dda`), rakar conjuncts such as `pa_ra-deva` (`rkrf`) and their half forms such as `p_ra-deva`, and a consonant with a vowel sign such as `ba_aaMatra-kannada` (`pres`, `abvs`, `blws` or `psts`, by where the sign sits). These features are declared for both script tags (`dev2` and `deva`, and so on), and each needs every glyph it names, so with no virama only `nukt` is made. Below-base, post-base, pre-base and vattu forms make `blwf`, `pstf`, `pref` and `vatu` from suffixes of the same names. The i-matra width variants aren't generated.
  - **Variants and widths:** `.cv01`…`.cv99` make character variants; `.ital` and `.ruby` make those features, as do the width and kana suffixes (`.pwid`, `.fwid`, `.hwid`, `.twid`, `.qwid`, `.hkna`, `.vkna`, `.pkna`, `.hojo`).
  - **Ligatures without a suffix:** ones starting with `f` (and `fi`, `fl`) go to `liga`, other `_` names to `dlig`, and lam-alef to `rlig`. A script suffix belongs to every part: `beh_reh-ar.fina` joins the medial beh and the final reh. `rlig`, `liga` and `dlig` skip marks, so a vowel sign between two letters does not stop the ligature.
  - **Language forms:** `.urdu` for Urdu, the Romanian and Moldavian comma accent, the Catalan punt volat and the Dutch `j́`.
  - **CJK and vertical text:** `.vert` makes `vert` and `vrt2`, such as `parenleft.vert`. Language forms use Glyphs' `.locl` suffix with a language tag, such as `.loclJAN`, `.loclKOR`, `.loclZHS` or `.loclNLD`; they're filed under the base glyph's script (Han, Kana and Hangul included), so a Japanese form only appears in Japanese text.
  - **Capital spacing:** a number value named `cpsp` in Font settings › Masters and axes makes `cpsp`, which adds that much space on each side of every capital. In a variable font, the spacing varies with the value.
- **Update all** switches on every automatic feature your glyph names now allow, such as `smcp` after you add `a.sc`. Features you switched off stay off, and features you wrote by hand are left alone. The button shows how many features it would add. Generated code always follows the current glyphs, so Update never needs to rewrite it.
- **Order:** drag the automatic features (or press Alt with the arrow keys on one) to change the order they're written in; export uses that order. Features you write yourself keep the order of your code.
- **Snippets** inserts a piece of feature code at the cursor: language systems, substitutions, a named lookup, a glyph class and more. Add your own in a `FeatureSnippets.json` file (any name starting with `FeatureSnippets`) in the Kernest data folder (`%APPDATA%\Kernest`): a list such as `[{"title": "Alt a", "code": "sub a by a.alt;"}]`, or a dictionary of title to code. Glyphs' `FeatureSnippets.plist` files work too. A file that can't be read shows in the menu with the reason.
- **Your own code:** the editor under **Code** is for hand-written feature code, with line numbers. **Apply features** compiles it; errors are listed with their line and column, and clicking an error jumps to that line. When it compiles cleanly you'll see "Compiled with no errors." A hand-written feature replaces the generated one with the same tag; your code is used as-is. **File › Import Features…** merges a `.fea` file in, showing what's new and what it replaces first (see [Import](#features-1)).
- **In exported fonts:** generated and hand-written features are compiled together into GSUB/GPOS, alongside the mark and kerning features Kernest builds from anchors and kerning.
- **Tokens and conditions** (as in Glyphs). The **Tokens and conditions** disclosure under the editor lists them, and **Alt+click** on a token shows what it stands for:
  - `$padding` and `${padding*2}` use the **number values** in Font settings › Masters and axes (+, −, ×, ÷ and brackets work). A static font gets its master's value, interpolated for instances between masters; a variable font gets a value that varies, so `pos @Uppercase <$padding 0 ${padding*2} 0>;` spaces capitals more in bold.
  - `${period:LSB}` reads a glyph's own measurements: `width`, `LSB`, `RSB` or an anchor position such as `${b:anchors.top.x}` (components count towards the sidebearings). They work in expressions too, such as `${period:LSB*2}` or `${a.alt:width/2+10}`, and vary per master like number values, so `pos A <${period:LSB} 0 ${period:LSB*2} 0>;` follows period's spacing in every weight. `TSB` and `BSB` give the space above and below the drawing in vertical typesetting (see Vertical metrics).
  - `$[case == smallCaps]` is the list of glyphs that match, for example `@SmallCaps = [$[case == smallCaps]];`. Compare `name`, `category`, `subCategory`, `case` (upper, lower, smallCaps, minor, noCase), `script`, `direction` (LTR, RTL), `unicode`, `countOfUnicodes`, `tags`, `export`, `hasComponents`, `leftKerningGroup`, `rightKerningGroup`, `layer.width` and `layer.anchors.top.y` with `==`, `!=`, `<`, `>`, `<=`, `>=`, `BEGINSWITH`, `ENDSWITH`, `CONTAINS`, `LIKE` (with `*` and `?`) and `IN`, and combine with `AND`, `OR`, `NOT` and brackets.
  - `standalone lookup demo { … } demo;` inside a feature defines a lookup that only other rules call, such as `sub A acutecomb' lookup demo;`. The feature doesn't run it on its own, and it keeps its place in the lookup order. A lookup can also close with `} ;`, leaving out its name.
  - `#ifdef VARIABLE` … `#endif` keeps code for variable fonts only; `#ifndef VARIABLE` for static fonts; `#else` for the other kind.
  - `condition 600 < wght < 900;` inside a feature: the rules after it (up to the next `condition` or the end of the feature) apply only in that part of the design space. Variable fonts get a feature variation; static fonts keep or drop the rules at their location. Values are axis values as in Font settings › Masters and axes.
  - `pos @Uppercase 10 (wdth:80) 20;` gives a value that changes across the design space: 10 at the default and 20 at a width of 80 (master locations).
  - `language ENG DEU FRA;` gives several languages the same rules.
  - `sub @A by @B @C;` replaces each glyph of a class with the matching glyphs of others.
  - Conditions can also test for hints, anchors, corners, metrics keys and layers, count paths, components, anchors and guides (`paths.@count`), compare `LSB` and `RSB`, and take `class(Name)` as an operand.
  - `lookupflag;` resets the lookup flags, and `delete x;` is written as `sub x by NULL;`.
- **Preview in text tabs:** the **Features** button in a text tab lists every available feature with a checkbox, plus **Shape preview**. With Shape preview on, the sample text is shaped with the ticked features (using the same engine as browsers), so you can see `fi` become a ligature or `a` become its `ss01` alternate. Spacing edits are paused while Shape preview is on; turn it off to edit kerning again. `aalt` starts unticked, as in other apps, because it only lists alternates.

## Export

**Export** in the top bar, **File › Export › Font…** and Ctrl+E open a screen instead of a dialog.

- **Where will you use it?** Pick any of: **On my computer** (TTF), **On a website** (WOFF2), **For print and Adobe apps** (OTF), **As one variable font** (with no other format chosen, a variable TTF) and **To share with other font apps** (UFO and designspace). **Saved set** holds the export presets.
- **The file list** names every file that will be written, with its folder when the font sets an **Export Folder**. Untick one to leave it out; a file of that name already in the folder is left as it is. A size shows once the file has been exported. With **Also export all open fonts** on, the list shows every open font's files and nothing can be unticked.
- **Quick check** reads the font before the export and stops nothing. It says whether any path runs the wrong way or is left open (**Show** opens the first such glyph), whether linked spacing needs updating (**Update spacing** does it), how many glyphs are empty, and whether the designer's name is set (**Add** goes to the field). **Leave them out** keeps empty glyphs out of this export only: the font file keeps them. Spaces, joiners, direction marks and other characters that show nothing, .notdef and glyphs that others are built from always stay. With **Also export all open fonts** on, the choice applies to every one of them. **Install for me**, **Test first** and **Preview in browser** still include them.
- **Full check** (on the Quick check card) builds the chosen fonts aside, checks them and the source, and throws the built files away. Findings are sorted into **Must fix**, **Should fix**, **Good to know** and **Passed**; pick one to read why it matters, with the checker's own words under Technical details. A fix button appears only where no drawing can be damaged: **Add this box** for an empty, unlocked .notdef, **Fix all** for paths that run the wrong way, **Update spacing** for linked spacing. **Fix what's safe** adds the box and fixes the directions (it leaves linked spacing alone), and each can be undone. **Ignore** hides a finding until you leave the screen. **General quality** includes the OpenType rules. **Back to Export** returns.
- When an export has made every file, **Your font is ready** replaces the screen. It says how many files were written, their size and the folder, with **Show folder**, **Install for me** and **Check font**. **Install for testing** loads the font until Kernest quits, **Open test page** shows it in your browser, and **Website code** gives the `@font-face` rules for the web fonts you exported, ready to copy. The written font is shown at 12 to 72 pixels on a light or dark page. **Back to Export** returns. If something couldn't be built, you stay on the Export screen, which says why.
- **Kernest will** holds Remove overlaps, Apply metrics keys, Autohint and production names, under plainer names.
- **After export** can install the fonts it just wrote for your Windows account (on by default when a TTF or OTF is made; static fonts rather than the variable one when there are both, TTF rather than OTF), open the web fonts it wrote in the browser preview (this font’s, when all open fonts are exported), and show the folder.
- **More options** holds static fonts and instances, WOFF, AFM, the UFO options, a .glyphs copy and Install for me. **Send to Adobe apps** holds the quick destinations. **Test first** loads the fonts for this session.

**File › Export › Font…** (Ctrl+E) builds fonts with [fontc](https://github.com/googlefonts/fontc):

- **Variable font** (`Family-VF.ttf`): built from all the masters. It needs at least two masters, an axis, a master at the default location, and glyphs that can be interpolated. If **Variable fonts** (Font settings › Styles) defines extra cuts, export writes one variable file per entry, each with its own axis ranges and glyph set.
- **Static fonts** (`Family-Style.ttf`): one per exported instance, or one per master if there are no instances. An instance with its own **Family name** uses that family in its file name and names, and one with a **File name** under Naming uses that instead. If two fonts would be written to the same file (names are compared ignoring case, as Windows does), export stops before writing anything and names both, so no font silently replaces another. Instances between masters are interpolated by Kernest first. Each static font's weight class (used by apps to sort and match styles) comes from its **Weight class** in Font settings, or from its position on the Weight axis, or from its style name (Thin, Light, Bold…) if there's no Weight axis; its width class comes from **Width class** or a Width axis. Style-linked instances carry the style-map names that group them with their base family. File names drop spaces and ASCII punctuation other than hyphens, and keep every other character, such as the letters of any script, so a Chinese family exports as `青橙文艺黑-Regular.ttf`. The **PostScript name** inside the font can hold only Latin characters: a family or style name written wholly in another script is stored there as its Unicode code points (`uni97526A596587827A9ED1-Regular` for that family), and export says so. To choose that name, write the family name in Latin letters and add your own with the globe button beside **Family name**, or set an instance's **PostScript name** under **Naming**.

Choose the formats:

- **TTF:** TrueType outlines, for desktop apps.
- **OTF:** PostScript outlines: CFF for static fonts and CFF2 for the variable font (`Family-VF.otf`), with intermediate layers and alternates just as in the TrueType variable font. OTF exports carry the master's zones, stems and blue controls in the font's Private DICT, plus automatic stem hints and your manual glyph hints.
- **WOFF2:** compressed web fonts, for static and variable fonts.
- **WOFF:** WOFF 1.0 web fonts for older browsers and tools that don't read WOFF2. Each table is zlib-compressed (left as it is when that isn't smaller); the tables are the same as in the TTF.

**Custom parameters at export.** These parameters, on the font or on one instance, change what's built: Add Class, Add Prefix, Add Feature, Export Glyphs, Reencode Glyphs, Scale to UPM, Export Folder, Don't use Production Names, Save as TrueType, Webfont Formats, Webfont Only, Ignore out of bounds instances and DisableAllAutomaticBehaviour. A value Kernest can't use, or a parameter its compiler has no setting for, is listed in the export results.

**Naming and table parameters.** These are applied to every file written:

- **Names:** uniqueID (name ID 3), versionString (5), styleMapStyleNames (2), styleNames (17 where the font has one, else 2), preferredFamilyNames (16), preferredSubfamilyNames (17), WWSFamilyName (21), WWSSubfamilyName (22). Variable fonts only: variablePostscriptFontName (6), variationsPostScriptNamePrefix (25), Variable Font Style Name, variableStyleName and Variable SubfamilyName (the style name).
- **Name table:** Prevent Name ID leaves one ID out (add one parameter per ID). Export Mac Name Table Entries adds Mac copies of the ASCII English names when `1`, and removes Mac records when `0`; Kernest writes none unless asked.
- **Tables:** Has WWS Names (OS/2 fsSelection bit 8), Post Table Type (`3` drops glyph names), Export vmtx Table and Export SVG Table (`0` leaves the table out), Disable Subroutines (CFF and CFF2), Optical Size (`design size; subfamily ID; range start; range end; menu name`, sizes in decipoints, as the `size` feature).
- **Reported as not applied:** meta Table, Variation Font Origin, TTFAutohint binary path, and any setting of Export AAT, Export OpenType, Compatible name Table, Italic Style Linking, Keep Kerning in one Lookup, Use Extension Kerning, MakeOTF Compatibility Mode, Use Arabic Presentation Form Unicodes, Optimize Variable Deltas or Variable Font Optimize Deltas that differs from what Kernest already does.

A Glyphs 3 file can hold these names as font or instance *properties* (uniqueID, versionString, styleNames, styleMapStyleNames, preferredFamilyNames, preferredSubfamilyNames, WWSFamilyName, WWSSubfamilyName, variablePostscriptFontName, variationsPostScriptNamePrefix, variableStyleNames). Each shows as the custom parameter of the same meaning, is applied the same way and is saved back as a property. Where the file has both, the custom parameter wins. Only the default language is exported; the import report says so when a property has others. Properties on a variable font setting are not read.

And what happens before building:

- **Remove overlaps** merges overlapping contours in static fonts. Variable fonts keep them, because their masters must stay compatible.
- **Apply metrics keys** re-applies every metrics key, so sidebearings are up to date.
- **Autohint** (**Sharpen small sizes**) adds TrueType hinting instructions to TTF, WOFF2 and WOFF files, static and variable, using the settings in Font settings › Font tech, including any control instructions. Hinting makes text crisper at small sizes on Windows. OTF files aren't affected. Kernest hints with [tilvisan](https://github.com/simoncozens/tilvisan), a Rust port of ttfautohint.
- **Use production names** renames glyphs in compiled fonts to their production names (set per glyph in the Glyphs tab); without it, compiled fonts keep the working names. UFO sources always carry the working → production mapping.
- **Write AFM** writes an Adobe Font Metrics 4.1 (`.afm`) file next to each static font, for legacy workflows: the font's names and metrics, every glyph's character code, advance and bounding box, and the kerning flattened to glyph pairs. Glyphs without a Unicode value take character code `-1`. It needs static fonts.

Kerning and kerning groups are compiled into GPOS, and your feature code — generated and hand-written (see [Features](#features)) — is included. Glyphs that aren't set to export are left out. Line spacing values brought in from a Glyphs or UFO source are written to the OS/2, hhea and post tables; named instances in a variable font get PostScript names; hinted fonts are marked to round sizes to whole pixels.

Exporting the same source twice gives the same tables. To get byte-identical files, also set the `SOURCE_DATE_EPOCH` environment variable (seconds since 1970) before starting Kernest or `kernest-cli`; the creation and modification dates in the `head` table then use it instead of the current time.

When the export finishes, the window lists anything that went wrong (a format that couldn't be built, or a font exported without hinting or colour) and, separately, things worth a look in fonts that were built: metrics keys that couldn't be applied, and glyphs that may not interpolate cleanly.

### CID-keyed fonts

Large CJK fonts are often built as CID-keyed fonts: instead of glyph names, each glyph carries a number (a CID) in a character collection such as Adobe-Japan1, which apps and printing workflows know.

- In **Font settings › Font tech › Large character sets (CID)**, switch on **Export as a CID-keyed font** and pick a collection (Adobe-Japan1-7, Adobe-GB1-6, Adobe-CNS1-7, Adobe-Korea1-2, Adobe-KR-9 or Adobe-Identity-0), or type your own registry, ordering and supplement.
- **Import Mapping…** reads which CID each glyph gets: a text file with a CID and a glyph name on each line (either order), such as an AFDKO `mergefonts` map. Blank lines and `#` comments are skipped. **Clear Mapping** removes it.
- A glyph not in the mapping uses the number in a `cid01234` style name. In an Identity collection, the rest follow the glyph order; in other collections they're numbered after the highest CID in use, and the export lists them. So do glyphs that ask for a CID another glyph already has.

OTF exports then get a CFF table of CIDFontType 0 with the collection (ROS) in its Top DICT, one Font DICT for all glyphs, and a `post` table without glyph names. TTF, WOFF2, WOFF and variable fonts aren't affected. A CID-keyed font holds at most 65,535 glyphs. Glyphs' ROS parameter is read from `.glyphs` files and written back by Save As .glyphs.

### Trying fonts in other apps

The Export screen can also put the font where other apps see it. Each builds its own fonts, without changing the export settings:

- **Test first** (**Test in other apps** in the File menu) builds static TTFs and loads them for this Windows session only. Other apps see them once they refresh their font list, and they go away when Kernest quits, so an app never keeps an old copy. Using it again replaces them.
- **Install for me** builds static TTFs and installs them for your Windows account (no admin rights), where they stay. Restart apps that were already open.
- **Preview in browser** builds WOFF2 fonts and opens a page on `http://localhost:4123` with sample text, a waterfall and the CSS to use them. Use Preview in browser again after changes; an open page reloads the fonts by itself. Nothing leaves your computer.
- **Send to Adobe apps and other folders** fills in the destination folder: your own fonts folder, the Adobe Fonts folder that Adobe apps read (writing there needs admin rights) and the web preview folder.
- File › Export also has **Test in other apps**, **Preview in browser** and **Export All Presets** (every saved preset, each to its own folder).

### Presets

**Saved set** on the Export screen holds **presets**: named bundles of formats, options, chosen instances and destination folder. **Save preset** stores the current choices under a name; picking a preset restores them; **Remove preset** deletes it. Presets are saved inside the `.kernest` font (so they travel with it) and are shared with the [command line](#command-line) (`kernest-cli export … --preset name`). A font that uses presets saves at format version 11; older files without presets keep their own version.

### Check font

After exporting, **Check font** (on the **Your font is ready** screen) runs [Fontspector](https://github.com/fonttools/fontspector) over the files you just wrote and opens a report: **FAIL / WARN / PASS / SKIP / ERROR** per check, grouped by category (names, vertical metrics, outlines, features, hinting, variable font), with a plain explanation and the original checker output under *Technical details*. Filter by category or severity, switch between the *OpenType and general quality* and *OpenType specification* profiles, or check a single exported file. **Save report…** writes the report as JSON. Checks run entirely on your computer; no font data is sent anywhere, and network-dependent checks are skipped. **Open Font settings** / **Show glyph** jump to the place to fix a problem.

### Editable sources

- **File › Export › UFO…** writes editable sources instead of compiled fonts: one `.ufo` per chosen master, plus a `.designspace` tying them together, for editing in other font tools. Guides (per glyph and per master) and backgrounds (in the `public.background` layer) are included; strokes are written as the outlines they draw. Tick the masters to write (the default one is marked), and choose whether to **decompose smart components** (flatten smart glyphs to outlines; otherwise they stay plain components) and write **colour layers** as named UFO layers.
- **File › Save As .glyphs…** writes a Glyphs 3 `.glyphs` copy of the open font, including guides, backgrounds, glyph tags, notes and locks, line spacing values, colour palettes and colour layers, backup layers, strokes, custom parameters and variable font settings (their file names and glyph lists; axis ranges have no Glyphs equivalent). An opaque solid colour becomes a palette colour layer; see-through colours and gradients become full-colour layers. This is a copy out: the working document stays a `.kernest` font, since some things have no Glyphs equivalent (a radial gradient's separate focus point, smart filters, export presets).

### Projects

A **project** (`.glyphsproject`, as in Glyphs) keeps a list of instances and an export folder apart from the font they come from, so one font can have several projects — say one for a web family and one for print — without changing the font file.

- **File › New Project…** asks for the font (`.glyphs`, a file inside a `.glyphspackage` or `.ufo` folder, or `.designspace`) and starts with the font's own instances. Drag instances to reorder them, give one an **Export Folder** inside the export destination, and set up the variable fonts (name, file name, axis ranges) on the **Settings** tab. **File › Open Project…** opens a saved project; dropping a `.glyphsproject` on the window or opening it from Explorer does the same.
- The **Instances** tab lists the project's instances. **+** adds one at the default location, **−** removes the selected one, **Duplicate** copies it, **↑** and **↓** change the order, and **Use the font's instances** replaces the list with the font's own. On the right, edit the selected instance's name, family name, whether it exports, its axis location and its weight and width classes. Its other settings (naming, custom parameters, glyph changes) are kept as they are.
- The **Settings** tab shows the linked **Font** (**Choose…** links another one; the instances stay), the **Export destination** folder and the formats to export: OTF, TTF, WOFF2 and a variable font.
- **Save** writes the project. The font and the export folder are stored relative to the project file when they're on the same drive, so a folder with the font and its projects can be moved together. If the font has been moved, renamed or deleted, the project says so when it opens; choose it again in Settings.
- **Export** writes the project's instances, built from the font's masters, into the export destination. Save the project first. The font doesn't need to be open, and it is never changed.

The command line exports projects too: `kernest-cli export web.glyphsproject --format otf` writes into the project's export folder unless `--out` is given. Glyphs doesn't document the project file's keys; Kernest writes the font's path as `fontPath` and the folder as `exportPath`, and reads a few other likely names.

## Colour fonts

Kernest makes colour fonts in the **COLRv1** format: glyphs built from coloured layers, each filled with a palette colour or a gradient. Windows 11, current browsers and design apps show them in colour. The glyph's normal outline is the black-and-white fallback for apps that don't support colour.

1. **Palettes:** in Font settings › Colour palettes, choose **+ Palette**, then set its colours with the swatches or as `#rrggbb` / `#rrggbbaa` (the last two digits are the opacity). Extra palettes, for example one for dark backgrounds, have the same number of colours as palette 1, which is the default.
2. **Colour layers:** in the glyph editor, **+ Colour** in the **+** menu above the layer list adds a colour layer in every master (once a glyph has one, the **Colour layer** button under its colour layers does the same). The first one starts as a copy of the glyph's outline; later ones start empty. Pick a colour layer in the **Layer** list and draw it like any other layer. Layers stack from Colour 1 at the bottom upwards; **Move down** and **Move up** under **⋯** in the bar over the canvas change the order. A master's colour layers always share its width: change the width (or a sidebearing) on the master layer or on any of its colour layers, and the others follow, in one undo step.
3. The **Fill** section on the right, or **⋯ › Paint…**, chooses how the layer is filled:
   - **Solid colour:** a palette colour, with an opacity.
   - **Text colour (\*):** **Text colour** in the bar, or for a gradient stop **Text colour (\*)** under **More**, uses the colour of the surrounding text, as Glyphs' `*` does. Kernest previews it in the canvas's text colour. A Glyphs file keeps it on solid layers, without the opacity; a gradient stop set to it is written to Glyphs files as black.
   - **Linear gradient:** from a start point to an end point, in font units.
   - **Radial gradient:** outwards from a centre, up to a radius.
   - Gradients go through two or more colour stops, each with a palette colour, a position and an opacity.
   - **Stroke:** type a width to draw a line along the layer's paths, over the fill, in its own palette colour and opacity. **Left (inside)**, **Centred** and **Right (outside)** say which side of the path the line lies on; left and right follow the path's direction, so on an outline drawn the PostScript way left is inside. For a line only, set the fill's opacity to 0. Open paths can be stroked too.
4. **On the canvas:** with the select tool, the colour layer you're editing shows knobs for its gradient. Drag the two ends of a linear gradient, or a radial gradient's centre and radius. A layer that looks the same in every master changes in all of them; one whose masters already differ changes in the current master only.

Colour is edited beside the canvas:

- The **Layers** tab lists the colour layers, top of the stack first, each with its picture. Click one to draw it, double-click it (or press F2) to name it, drag it to another place in the stack, or hide it from the canvas with the eye. Names are kept in the Kernest font file only. **+ Colour layer** adds one; the first colour layer of a glyph comes from the **+** menu. Click the **Colour** row to open the list. While you draw a colour layer, **Regular** below lists the one-colour version's shapes; click one to go back to it.
- The right panel has **Fill** (Solid, Linear or Radial, the colour stops, the colour's value and **Fade**), **Font palette**, **Stroke**, **How it looks** (a short word on a light and a dark ground) and **Use on more glyphs**, with **Changes go to** (**This master** or **All masters**) at the top. Position, **Remove stop**, the gradient's exact points, Effects, Spacing and the rest of the glyph's settings are under **More**. While no shape is picked, the canvas shows the letter and its gradient only; click a shape to get its points.
- Changing a colour's value changes the palette colour, so every glyph using it follows.
- The bar over the canvas has **Solid**, **Gradient**, **Text colour**, **Copy colours to…** and **Duplicate layer**, which puts a copy of the layer just above it in every master. Its **⋯** has **Paint…**, **Move down**, **Move up** and **Remove**.
- **Copy colours to…** gives other glyphs the same paint and stroke, layer by layer from the bottom up. Layers a glyph doesn't have yet start as a copy of its own outline, extra layers are left alone, locked glyphs are skipped, and gradient points are scaled to each glyph's width. It is one undo step.

By default a colour layer's paint is the same in every master. With **Changes go to** (the **Master** list in the **Paint…** dialog) you can give one master its own paint — gradient points, stops and opacities — while the others keep theirs; **All masters** sets every master at once. Colour layers must match point for point across masters, like the outlines, and they interpolate in variable fonts.

For colour that changes between masters, **Different colour in each master** (Font settings › Colour palettes) gives every master its own palette: switch it on, then edit each master's colours under the cards. On export Kernest stacks the masters' colours as cross-fading layers, so a variable font shows each master's palette exactly at its location and blends between them.

On export, every colour layer becomes a glyph of its own, and a stroke becomes another over it (`O.color0`, `O.color1`, …), and Kernest writes the `COLR` and `CPAL` tables into TTF, OTF, WOFF2 and WOFF files, static and variable. Every palette goes into `CPAL` in order; apps show the first one unless you pick another. Glyphs whose layers are all solid, opaque colours also get a COLRv0 record, so Windows 10 and older apps can show them in colour too. In variable fonts, gradient points, stop positions and opacities that differ between masters are written as COLRv1 variation deltas, so they interpolate along with the outlines.

### Layered colour fonts

A layered colour font is several fonts typed on top of each other, one per colour. Set it up as Glyphs does:

1. In **Font settings › Masters and axes**, add an axis named `Color` with the tag `COLR`, and give every colour its own master with its own value on that axis (1, 2, 3…). The first master is the top layer.
2. Add the parameter `Enforce Compatibility Check` with the value `0` to the font: the layers don't have to match point for point, because they aren't interpolated.
3. On each master, add `Master Color` (such as `(230,57,70,255)`, or `"#e63946"` with the quotes). Kernest draws that master filled in this colour, also when you show it behind another layer with the eye; `Master Color Dark` is used in dark mode. The colour isn't written into the separate fonts.
4. On every master but the first, add `Link Metrics With First Master` (or `Link Metrics With Master` with a master's name, in quotes if it has spaces). Its glyph widths and kerning then follow that master's, after every edit and in exports, and its metrics keys are ignored. Changing the left sidebearing on the source (by typing, the batch spacing fields or metrics keys) moves the linked outlines by the same amount; drawing doesn't move them. A width typed on a linked master goes back to its source's.
5. Add one instance per master.

Export writes one static font per instance. An instance has to sit on a master's `Color` value; others are reported and left out, and no variable font is written.

To get the whole stack as one colour font, add another instance with `Color Layers to SVG` (`1`) or `Color Layers to COLR` (`1`). Every master with a `Master Color` becomes a colour layer in that colour, and the first master supplies the metrics, kerning and fallback outlines.

### Bitmaps and SVG

Some apps show colour glyphs from pictures instead of COLR layers. The **Bitmaps and SVG** section adds them; it is under **Font tech** at the bottom of the glyph editor's right panel:

- **Add Bitmap…** adds a PNG, JPEG or TIFF picture for one pixel size (an `sbix` strike, used by Apple apps and some emoji fonts). Set the **Pixel size** first; each image pixel covers units-per-em ÷ pixel-size font units. Add one picture per size you want.
- Select a bitmap and change its **Pixel size** (its iColor size) to scale it: a smaller size shows the same picture larger. TIFF pictures go into `sbix` as they are; the canvas and **SBIX to SVG** show them as PNG, because SVG glyphs can't hold TIFF. Few apps outside Apple's read TIFF or JPEG strikes, so use PNG unless you need otherwise.
- **Add SVG…** adds an SVG drawing (the `SVG ` table, used by Adobe apps and Firefox). It's scaled to the height of the em; X, Y and H place and size it.
- Click a picture in the list to show it on the canvas, and set its position there. Like placed images, pictures and SVG files are referenced by path, relative to the font file, so keep them in a folder next to the font.
- The outline stays the fallback wherever pictures aren't supported.

On export the switches are custom parameters (Font settings › Font tech › Custom parameters › **Add a known parameter** › **Add export switch…**), as in Glyphs:

- **Export sbix Table** — `0` leaves the bitmaps out.
- **SBIX to SVG** — a pixel size: glyphs without an SVG drawing get one made from their bitmap at that size (or the next larger one).
- **Color Layers to SVG** — `1` also writes SVG documents drawn from the colour layers, for apps that read SVG but not COLR.
- **Export COLR Table** — `0` leaves out the `COLR` and `CPAL` tables, so apps show the plain outline.
- **Color Palette for CPAL** — the number of the palette apps show, counting from 0. Kernest moves it to the front of `CPAL`; the others stay available.
- **Color Palette for SVG** — the number of the palette the SVG documents are drawn with.

Like the other parameters, these can go on the font or on one style (instance).

Glyphs files keep bitmaps as `iColor` layers and SVG drawings as `svg` layers, in both directions. A font with bitmaps, SVG drawings or number values saves at format version 15; a font whose instances have family names of their own saves at version 16, one with vertical metrics or writing directions at version 17, one with instance naming overrides or variable font family names at version 18, and one with super-smooth points at version 19.

## Import

**Import…** (from the menu or Home) is **one page**. Pick what you are bringing in, or drop files on the page: a whole font, **drawings** (SVG, PDF, EPS or pasted SVG), **pictures to trace**, **spacing and kerning**, **OpenType features**, or **a folder of files**. Drawings and pictures are listed first, matched by file name; change any match, and a name the font lacks is added. For drawings, **Fit to** scales each one to its letter's height (cap height, x-height, ascender or descender), keeps its size, or fills the em. A glyph that already has a drawing can have it replaced, moved to the background or skipped, with a backup layer; **Undo** takes the whole import back in one step.

**File › Import…** (Ctrl+Shift+O) opens a font from another editor as a new, unsaved Kernest font. Kernest never changes the original file.

- **Glyphs:** `.glyphs` (Glyphs 2 and 3) and `.glyphspackage`.
- **UFO:** a single `.ufo` (one master), or a `.designspace` with its UFO sources.
- **Compiled fonts:** `.otf`, `.ttf` and `.woff2`. Kernest draws the outlines back out of the built font and brings over metrics and kerning. A variable font gives the default master and each axis extreme; intermediate masters and named instances beyond these are approximations. Compiled fonts have no editable components or feature code, so outlines arrive as paths and features are left out.

`.glyphspackage` and `.ufo` sources are folders. Use **File › Import Folder…** to pick the folder, or pick any file inside it with Import….

Kernest brings over the axes, masters, outlines, components, anchors, kerning, instances and features, plus brace and bracket layers, guides (per master and per glyph, locked or not), background drawings, and line spacing values (typo, hhea and win ascender/descender/line gap, underline, and **Use Typo Metrics**). From Glyphs files it also brings metrics keys (glyph-wide and per layer), glyph tags, notes and locks, alignment zones and stems, the hinting settings in a **TTFAutohint options** custom parameter, and colour: **Color Palettes**, palette colour layers and full-colour layers with fills and gradients. From UFOs, backgrounds come from the `public.background` layer. From designspaces, sparse sources become intermediate layers and rules become alternates. If anything is left out, a dialog lists it.

Kerning pairs that point at a group with no glyphs in it are left out (they can't do anything). A pair with the value 0 is kept when one side is a glyph, because it cancels the group kerning for that glyph.

More from Glyphs files:

- **Right-to-left kerning** joins the font's kerning, as fontc and glyphsLib compile it; a right-to-left pair wins over a left-to-right pair with the same sides.
- **Variable Font Settings** become entries in Font settings › Variable fonts: the name, the `fileName` parameter and the glyphs kept by **Keep Glyphs** / **Remove Glyphs** (wildcards such as `*.sc` work). Other parameters of a setting are listed as left out.
- **Backup layers** (extra named layers of a master) are kept as backups (see [Editing a glyph](#intermediate-and-alternate-layers)).
- **Custom parameters** Kernest has no setting for (fsType, panose, isFixedPitch…) are kept in Font settings › Font tech › Custom parameters.

To see or change them, use **Line spacing** on **Heights and lines** in Font settings.

### SVG, PDF and EPS outlines

**File › Import Outlines (SVG, PDF, EPS)…** imports one file per glyph, matched by file name: `A.svg`, `A.pdf` or `A.eps` goes to glyph `A`, and files with no matching glyph are left out. You can also **drop** such files on the window: on a cell in the Glyphs tab (a single file goes to that glyph whatever its name, and the cell lights up while you drag), or on a glyph's tab, where a single file goes into that glyph. **Edit › Paste SVG…** (in a glyph tab) pastes SVG or EPS text copied from Figma, Illustrator or another vector editor into the current glyph. All of them offer three placements:

**Editing outlines in another app and bringing them back.** Select glyphs (or open one) and choose **File › Export › Selected Outlines as PDF…**, then pick a folder. Each glyph is one PDF named after it, with a `_` after each capital (`A_.pdf`) so `A` and `a` stay apart. Edit them in Illustrator or another vector app, save each as PDF under the same name without resizing the page, then choose **File › Import Edited PDFs…**.

- Only the glyphs you changed are touched. Their old outline is kept as a backup layer named **Before PDF import**, and the import is one undo step. Undo it from the Glyphs page: Undo inside an open glyph doesn't take back a step that covers the whole font.
- Filled paths travel. Components, strokes, masks and open paths stay in Kernest as they are, as do anchors, the width and other masters. A glyph made only of components is left out: edit its base glyphs.
- A changed glyph comes back with cubic curves, and without its hints and point names.
- The page is the glyph’s box with a quarter of the em around it. It has no guides. Strokes, text and images you add are not imported, and Kernest names the files that had them: convert them to outlines first (expand strokes) and save again.

- **Fit cap height:** scales the drawing to the master's cap height and sits it on the baseline.
- **Keep size at origin:** keeps the drawing's size and moves its bottom-left corner to the origin.
- **Keep as is:** only flips the vertical axis; the coordinates stay as they are.

Strokes, text and images are left out; convert them to filled outlines in your vector editor first. Outlines that enclose nothing (a filled line, say) are left out too. Compound paths filled even-odd, as Illustrator usually copies them, get their path directions corrected so their counters stay open in the font. Transforms, CSS classes, clip groups (as Figma copies frames) and sizes in mm, pt or in are taken into account. From a PDF, the first page is read (including drawings it places from elsewhere in the file), and clipping paths are left out too; from an EPS, the drawing after its prolog. The glyph gets symmetric sidebearings from the drawing's bounds, and each import is one undo step.

### Metrics

**File › Import Metrics…** brings widths, sidebearings and kerning from an AFM file or another font — a `.kernest`, Glyphs, UFO or compiled font, choosing which master to read. Tick what to import (widths and sidebearings, kerning, or both) and which sidebearing to keep: the outline slides so the source's left or right sidebearing stays fixed while the imported width is applied. Kerning pairs are merged over the current ones; pairs pointing at glyphs this font doesn't have are left out. Locked glyphs are skipped. One undo step.

### Features

**File › Import Features…** merges a `.fea` file into the hand-written feature code (see [Features](#features)). Before applying, a dialog lists what's new and what replaces existing features, plus any problems in the merged code. A feature block in the file replaces the current block with the same tag; new tags are appended; language systems, lookups and comments outside feature blocks are kept, and repeated `languagesystem` lines are dropped. One undo step.

## Scripting and plug-ins

Kernest can run Python scripts and plug-ins against the open font. Scripts run in a
separate process, so a slow or stuck one can be stopped and can never hang the editor.
Each run that changes the font is **one undo step**; a run that only reads (or prints)
leaves no undo entry. `print(...)` and errors appear in a console while the script runs.

Kernest comes with a Python interpreter bundled, so scripts work out of the box.
**Settings › Python** shows its version and path, and lets you point Kernest at another
Python if you prefer.

### The Script menu

- **Macro Panel…** (Ctrl+Shift+P) opens a code box and a console. Type Python and press
  **Ctrl+Enter** to run it against the open font. The code is remembered next time.
  With a font open it is the **Scripts** page: your scripts down the side (click one to edit it), **Open file…**, **Save** (Ctrl+S) and **Run** above the editor, and the output below. **⋯** beside one of your scripts gives it a shortcut. A file changed by another program is read again; if you have unsaved typing, **Save** asks before writing over that change. **Run on** gives a script the whole font or the glyphs you had selected. On the right are three **Examples**, which Python is used, Python modules and the log setting. With no font open, it is a window with the code box and console.
- **Run Last Script** repeats the previous run.
- **Run Script File…** runs any `.py` file from disk. Because a script can change your
  font and run any code on your computer, Kernest asks first if the file is outside your
  Scripts folder.
- Your scripts appear as menu items. **Open Scripts Folder** opens
  `%APPDATA%\Kernest\Scripts`, and **Reload Scripts** rescans it after you add or edit
  files. Folders become submenus. A `# MenuTitle: Name` comment at the top of a file sets
  its menu name. Kernest puts two sample scripts there the first time: *Report Metrics
  Keys* (prints the metrics keys in use) and *Set Sidebearings to Grid* (snaps
  sidebearings to the grid).

### Plug-ins

Plug-ins live in `%APPDATA%\Kernest\Plugins`, one folder each with a `plugin.json` and a
Python file. **Settings › Plug-ins** lists them, turns them on or off, and opens the
folder. Kernest seeds two samples, each once: a sample you remove stays removed. They are:

- **Filters** appear in the **Filter** menu and run on the selected glyphs (or every
  glyph if none are selected). A filter can ask for settings in a small dialog first —
  the sample *Round Widths* asks for a step and rounds each width to it. Like any script,
  a filter's changes are one undo step.
- **Reporters** draw over the canvas for the current glyph without changing the font.
  Turn them on and off under **View › Reporters**; Kernest redraws them as you edit.
  The sample *Show Bounds* draws the glyph's bounding box and its size.
- **Palettes** are sections in the editor's side panel, **tools** sit in the tool bar and
  run where you click, **general** plug-ins are commands in the Script menu and **file
  formats** add Import and Export commands to the File menu.

**Window › Plugin Manager** is a page in a tab of its own. Installed plug-ins are cards with an on/off switch, and **⋯** removes one or opens its website. **More**, under **Make your own**, writes script and plug-in output to the log file. Down the side are **Installed**, **Browse**, **Scripts**, **Modules** and a filter for each kind, with Install, Update and Remove for what the catalogues offer. **Install from file…** takes a `.zip` or a `plugin.json`, and you can also drag a plug-in's folder, `plugin.json` or `.zip` onto the window. Below are where each kind appears, your **Sources** (more repositories, one address each; add only ones you trust), and the plug-in **Templates**. Kernest goes to the network for the catalogue only while the Plugin Manager is open. With no font open, it is a window.

### Settings

**Window › Settings…** (Ctrl+,) opens a page in a tab of its own. Its pages are down the side: **Look**, **Glyph editor**, **Files and backups**, **Shortcuts**, **Sample texts**, **Plug-ins and scripts** and **Updates**, then **Python** and **Glyph data** under **For experts**. **Find a setting** lists the pages and settings that match what you type; click a setting to go to it. Changes apply straight away. Close the page like any tab.

- **Look** has pictures for the theme (**Follow Windows**, **Light**, **Dark**), then the interface size (**Everything**), the handle size (**Points**), the language, **Simple** or **Everything**, Unicode under letters, **Show tips while I work** (the guided tour), the main canvas colours, the dark-mode choices, your sample text groups, snapping and text width.
- **Glyph editor** has the handle size, snapping and text width again, with every canvas colour and **Restore standard appearance**.
- **Shortcuts** is a table of each action, where its key works and the key itself. **Start from** picks Figma, Glyphs or Kernest tool keys; keys you changed yourself are kept, and **Reset them** drops them. **Everyday** shows the common ones, **All** shows everything and **Changed** only what you have rebound. **Change** records a new shortcut, for tools and **Search** too (a tool key takes Shift, but not Ctrl or Alt); **⋯** removes or resets one, and **Reset all** restores every one. Type in the search box for a name, type one letter for the actions on that key, or press a combination such as Ctrl+E to find what it does. **Two actions, one key** counts keys given to more than one action; click the count to see them. **Print a sheet** prints every action that has a key, grouped by where it works. **Learn as you go** shows keys on the buttons and, after you click a command three times, reminds you of its key once.
- **Sample texts:** groups of texts for text tabs and the Preview page. Add or delete a group on the left, and write one string per line; `\n` breaks a line, `/glyphname` sets a glyph and `/Placeholder` the glyph being edited. **Reset All** restores the standard groups and deletes your own.
- **Plug-ins and scripts:** enable, disable and open plug-ins.
- **Files and backups** can turn automatic alignment off for imported files, and **Updates** can offer beta versions too.
- **Python:** the interpreter Kernest runs, its version and path.
- Your own feature snippets may be grouped (a `group` field, or a dictionary inside the dictionary); **Show snippet folder** in the Snippets menu opens where they live.

The full scripting reference — every object and field, the plug-in format and the sample
code — is in [docs/PYTHON_API.md](PYTHON_API.md).

## Theme and language

In a window narrower than 1200 pixels the left panel folds into a strip of buttons; press one to open it over the canvas, and Escape closes it. **View › Show Right Panel** opens the right panel on the Glyphs screen, and hides or shows it in Draw and Words.

- **Theme:** View › Theme follows Windows (System), or is always Light or Dark.
- **Language:** View › Language switches the interface between English, Español, العربية (Arabic) and 简体中文 (Simplified Chinese) straight away, with no restart. The first time, Kernest uses Windows' language if it has it. Windows set to Traditional Chinese starts in English.
  - In Arabic the interface reads right to left. The glyph canvas, text previews, coordinates and glyph names stay left to right.
  - Messages from the font engine, such as export problems, are translated too.
  - The Handbook is in English.
- The installer can also be run in English, Spanish, Arabic or Simplified Chinese.

### Appearance

**Window › Settings… › Look** and **Glyph editor** tune the editor beyond the theme. The names below are those on **Look**; where **Glyph editor** words one differently, that name follows in brackets.

- **Points** (**Handle size**; Small / Medium / Large) scales the point and anchor handles on the canvas.
- **Interface size** (90% to 150%) makes everything in the window larger or smaller.
- **Simple** or **Everything** (**Simple mode**): Simple hides advanced tools: the extra layer kinds, Stroke, Hints, Bitmaps and SVG, interpolation curves, the TrueType Instructor, custom parameters and CID settings. Anything a glyph or font already uses stays visible. Simple is on if you chose **New to type design** on Welcome; switch it here or with **View › Simple Mode**.
- **Text width** (**Text line width**, in 1/1000 em) sets how wide a line of text may run before it wraps in a text tab.
- **Text direction follows the language** (**Text tabs follow the writing direction of their text**) switches a text tab to right to left when its text starts with right-to-left letters, and back (on by default).
- **Views:**
  - **Show Unicode under letters** (**Show Unicode values in glyph cells**; on by default) shows each glyph's code point under its name.
  - **Keep the glyph editor light** and **Keep text light** (**Keep the glyph editor light in the dark theme**, **Keep text tabs light in the dark theme**) keep those canvases light while the rest of Kernest is dark, using the Light canvas colours.
- **Canvas colours** gives a Light and a Dark value for each drawing element — corner points, smooth points, hints and zones, foreground stroke, background layer, components, canvas, and negative/positive kerning. Changes apply immediately; **Restore standard appearance** resets them.

### User

**Window › Settings… › Files and backups** holds settings about your work rather than how Kernest looks:

- **Keep glyph names from imported files** (on by default) imports glyph names exactly as they are. Turn it off to give glyphs named by their code point standard names: `uni0041` becomes `A`, `uni0041.sc` becomes `A.sc`, and `glyph12` in a compiled font becomes the name of its character. The old name becomes the glyph's production name, and the import report says how many were renamed. A name that would clash with another glyph is kept.
- **Automatic backups:** while a font has unsaved changes, Kernest writes a backup copy every few minutes (**Back up every**, 5 by default; 0 turns backups off) to the Backups folder in the Kernest folder (`%APPDATA%\Kernest\Backups`), one folder per font: its file name plus a short tag, so fonts with the same name in different folders keep separate backups. **Backups kept per font** (10 by default) deletes older ones. Backup names carry the time in UTC. Open a backup with File › Open like any `.kernest` font. If the folder can't be written, Kernest says so once. **Open Backups Folder** shows it in Explorer.
- **Crash logs:** if Kernest stops unexpectedly or runs into an internal error, it writes a log to the Logs folder (`%APPDATA%\Kernest\Logs`) and, the next time it starts, offers to open that folder. Nothing is sent anywhere; attach a log to a problem report (Help › Report a Problem on GitHub…) if you like. **Open Logs Folder** shows the folder.

### Updates

**Window › Settings… › Updates** (also on the Help page) controls update checking. It is **off by default**: Kernest sends no update requests. When you turn it on, Kernest reads the latest stable release from GitHub at most once a day and shows a notice with what's new. **Help › Check for Updates…** checks once, right now, even with automatic checks off. **Check now** in Settings does the same.

The notice offers **Later** and **Download & install**. Download & install fetches the setup program for your PC from the GitHub release, checks it against the release's `SHA256SUMS.txt` (it refuses a file that doesn't match), asks about unsaved changes, then runs it and closes Kernest. Nothing is downloaded until you click it.

## Menus

Every command is in the menu bar: File, Edit, Glyph, Path, Filter, View, Script, Window and Help. **Help › Search Menus…** (Ctrl+K, Ctrl+/ or Alt+Q, or **Search** in the title bar) finds any command by name: type a few letters and press Enter. Results are grouped, with settings and Handbook pages under **Help**. A few worth knowing:

Search also goes by meaning, without a connection. Type what you want in everyday words, such as *bold*, *how do I make accents* or *trace a photo*, and **Best match** leads the list with the commands, screens and Handbook pages for it, each with a line saying what it does. When what you type is the start of a command's name, the commands come first, so Enter runs the one you named. It knows a fixed list of words in the app's language, so a word it doesn't know only finds names that contain it. A command that needs an open letter says so.

- **File:** Open Recent, Revert to Saved, Generate Instances, Exit.
- **Edit:** Select All, Deselect All and Invert Selection (points in the glyph editor, glyphs in the Glyphs tab); Find… jumps to the glyph search; Find and Replace… renames glyphs.
- **Glyph:** New Glyph…, Duplicate Glyph (a copy named `a.001` right after the glyph), Decompose Components.
- **View:** tabs (Next and Previous Tab with Ctrl+Tab and Ctrl+Shift+Tab, Reopen Closed Tab), Zoom In, Zoom Out, Zoom to Active Layer, Actual Size and Full Screen (F11).
- **Window:** the Glyphs tab, Plugin Manager. **Help:** Keyboard Shortcuts, What's New, Check for Updates…, Report a Problem on GitHub….

## Keyboard shortcuts

**Zoom** works the same way wherever glyphs or text have a size: **Ctrl+scroll**, **Ctrl+=** and **Ctrl+-**, and **Ctrl+0** for the default. It covers the glyph editor (Ctrl+0 fits the glyph), the Grid and Board of the Glyphs screen, text tabs, Preview, the preview window and the pair drawing in kerning. In the preview under the editor the keys apply while the pointer is in it, or the focus is and the pointer is off the drawing; otherwise they zoom the drawing.

Choose whose tool keys to follow on the first screen or in **Settings › Shortcuts**: **Figma** (rectangle R, ellipse O), **Glyphs** (rectangle F, ellipse Shift+F) or **Kernest** (rectangle F, ellipse Shift+E). The other keys are the same.

| Action | Shortcut |
|---|---|
| New / Open / Import | Ctrl+N / Ctrl+O / Ctrl+Shift+O |
| Save / Save As | Ctrl+S / Ctrl+Shift+S |
| Close tab (or font) | Ctrl+W |
| Undo / Redo | Ctrl+Z / Ctrl+Y (or Ctrl+Shift+Z) |
| Add Glyphs / Remove Glyph | Ctrl+Shift+G / Ctrl+Delete |
| Add Component | Ctrl+Shift+C |
| Set Anchors | Ctrl+U |
| Show Anchors | Ctrl+Shift+A |
| Correct Path Direction | Ctrl+Shift+R |
| Tidy up Paths | Ctrl+Shift+T |
| Repeat Last Filter | Ctrl+Shift+F |
| Knife / Ellipse tool | E / Shift+E |
| Pen / Pencil tool | P / Shift+P |
| Select / Lasso Select tool | V / Shift+V |
| Harmonize / Super-smooth points | Ctrl+Shift+H / Alt+Shift+Enter |
| Align Selection | Ctrl+Alt+Shift+A |
| Show Metrics | Ctrl+Shift+M |
| Show Guides / Show Background | Ctrl+Shift+L / Ctrl+Shift+B |
| Show Bounding Box | Ctrl+Alt+Shift+B |
| Edit Background | Ctrl+B |
| Selection to Background / Add to Background | Ctrl+J / Ctrl+Shift+J |
| New Text Tab / Kerning | Ctrl+T / Ctrl+Shift+K |
| Text tab: kern the pair at the cursor | Alt+← / Alt+→ (Shift: 10 units) |
| Text tab: right / left sidebearing | Ctrl+←/→ / Ctrl+Alt+←/→ (Shift: 10 units) |
| Text tab: move the outline inside its width | Ctrl+Alt+↑ / Ctrl+Alt+↓ |
| Text tab: make or remove a kerning exception | Ctrl+Alt+E |
| Text tab: left to right / right to left / vertical | Ctrl+Alt+Shift+L / R / V |
| Text tab: show the measurement line | Ctrl+Alt+M |
| Font settings / Export | Ctrl+I / Ctrl+E |
| Macro Panel / Settings | Ctrl+Shift+P / Ctrl+, |
| Show Preview / Preview Window | Ctrl+Alt+P / Ctrl+Alt+Shift+P |
| Handbook | F1 |
| Add anything | Shift+A |
| Next letter | PageDown |
| Preview while held (also the Hand tool) | Space |
| Search | Ctrl+K |

Most of these can be changed in **Settings › Shortcuts**; the menus then show your
shortcut. Undo and Redo also work as Ctrl+Z and Ctrl+Shift+Z.

## Command line

The installer puts `kernest-cli.exe` next to the app. It uses the same engine as the editor, so builds and checks match what you see in the app. Add the install folder to your `PATH`, or call it by full path.

- `kernest-cli export <font> [--format ttf,otf,woff2,woff,variable] [--production-names] [--afm] [--out dir] [--preset name]` — build fonts. `<font>` is a `.kernest` package or any importable source. Without `--preset`, `--format` picks the formats (default `ttf`); `variable` adds the variable font, `--production-names` writes production names (such as `uni0628`) into the fonts, and `--afm` writes an Adobe Font Metrics file next to each static font. `--preset` uses a preset saved in the font (see [Export › Presets](#presets)); `--out` overrides its folder. Problems print as `FAIL:` and set exit code `1`; notes about fonts that were built print as `WARN:` and don't.
- `kernest-cli check <dir|file> [--profile universal|opentype]` — run the same offline Fontspector checks as **Check font**. Exit code `0` = no failures, `1` = at least one FAIL, `2` = a check error or bad input. Warnings alone do not fail the build.
- `kernest-cli convert <in> --to kernest|glyphs|ufo [--out path]` — convert between formats without overwriting an existing output.
- `kernest-cli info <font>` — print the family, glyph count, masters, axes, instances (at their axis values, in the same units as the axes) and presets.

Add `--json` to any command for machine-readable output (handy in CI). The command line is English-only; the app interface is translated.
