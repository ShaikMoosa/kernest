import { useEffect, useState, type ReactNode } from "react";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { backend, type UpdateInfo } from "../lib/backend";
import { baseName, editedText, openExternal, relativeDate, REPO_URL, setShowStartAtLaunch, showStartAtLaunch, type RecentFont } from "../lib/desktop";
import { loadHomeCard, type HomeCard } from "../lib/homeCards";
import { t } from "../lib/i18n";
import { ContextMenu } from "./ContextMenu";
import { AddIcon, SearchIcon } from "./Icons";

interface Props {
  recents: RecentFont[];
  onNew: () => void;
  onOpen: () => void;
  onOpenGlyphs: () => void;
  onOpenPackage: () => void;
  onOpenUfo: () => void;
  onOpenProject: () => void;
  onOpenRecent: (path: string) => void;
  /** Opens a font and then the glyph that was being drawn in it. */
  onContinue: (path: string, glyph?: string) => void;
  onForgetRecent: (path: string) => void;
  onSample: () => void;
  onTour: () => void;
  onImport: () => void;
  updateInfo: UpdateInfo | null;
  onHandbook: (section?: string) => void;
  onShortcuts: () => void;
  onWhatsNew: () => void;
  onSettings: () => void;
  onPlugins: () => void;
}

function Letters({ card }: { card?: HomeCard }) {
  if (!card?.letters.length) return <span className="home-letters" aria-hidden="true">Aa</span>;
  const height = Math.max(card.ascender - card.descender, 1);
  return (
    <span className="home-letters" aria-hidden="true">
      <svg viewBox={`0 ${-card.ascender} ${Math.max(card.width, 1)} ${height}`} preserveAspectRatio="xMinYMid meet">
        {card.letters.map((l, i) => <path key={i} d={l.d} transform={`translate(${l.x} 0) scale(1 -1)`} />)}
      </svg>
    </span>
  );
}

/** What is left to do, from what the font held when it was last open. */
function nextStep(card: HomeCard): string {
  const left = card.total - card.drawn;
  const parts: string[] = [];
  if (card.glyph) parts.push(t("You were drawing {name}", { name: card.glyph }));
  if (left > 0) {
    const names = card.empty.join(", ");
    parts.push(left > card.empty.length ? t("Still to draw: {names} and {n} more", { names, n: left - card.empty.length }) : t("Still to draw: {names}", { names }));
  }
  return parts.join(" · ") || t("Every glyph is drawn");
}

/** The Home: font cards, where you stopped, and drop to open (SMO-542). */
export function HomePage({ recents, onNew, onOpen, onOpenGlyphs, onOpenPackage, onOpenUfo, onOpenProject, onOpenRecent, onContinue, onForgetRecent, onSample, onTour, onImport, updateInfo, onHandbook, onShortcuts, onWhatsNew, onSettings, onPlugins }: Props) {
  const [query, setQuery] = useState("");
  const [atLaunch, setAtLaunch] = useState(showStartAtLaunch);
  const [more, setMore] = useState(false);
  const [changed, setChanged] = useState<Record<string, number>>({});
  useEffect(() => {
    let live = true;
    const paths = recents.map((r) => r.path);
    backend.fontChangedTimes(paths).then((times) => {
      if (live) setChanged(Object.fromEntries(paths.flatMap((p, i) => (times[i] ? [[p, times[i]]] : []))));
    }, () => {});
    return () => { live = false; };
  }, [recents]);
  const [menu, setMenu] = useState<{ x: number; y: number; font: RecentFont } | null>(null);
  const [openMenu, setOpenMenu] = useState<{ x: number; y: number } | null>(null);
  const q = query.trim().toLowerCase();
  const fonts = recents
    .filter((r) => !q || r.familyName.toLowerCase().includes(q) || r.path.toLowerCase().includes(q))
    .map((r) => ({ ...r, card: loadHomeCard(r.path) }));
  const started = fonts.filter((f) => f.card);
  const link = (label: string, onClick: () => void) => <button type="button" className="list-item" onClick={onClick}>{label}</button>;
  const group = (title: string, children: ReactNode) => <><span className="k-caption muted home-group">{title}</span>{children}</>;

  return (
    <div className="home">
      <aside className="home-nav">
        <h2 className="k-subtitle">Kernest</h2>
        <label className="search">
          <SearchIcon size={14} />
          <input placeholder={t("Find a font")} aria-label={t("Find a font")} value={query} onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && q && fonts[0]) { e.preventDefault(); onOpenRecent(fonts[0].path); }
              if (e.key === "Escape") setQuery("");
            }} />
        </label>
        <nav aria-label={t("Help")}>
          <button type="button" className="list-item is-selected" aria-current="page" onClick={() => setQuery("")}>{t("Recent")}</button>
          {link(t("Projects"), onOpenProject)}
          {link(t("Sample font"), onSample)}
          {group(t("Learn"), <>
            {link(t("First font in 6 steps"), onTour)}
            {link(t("Handbook"), () => onHandbook())}
            {link(t("Shortcuts"), onShortcuts)}
            {link(t("What’s new"), onWhatsNew)}
          </>)}
          {group("Kernest", <>
            {link(t("Settings"), onSettings)}
            {link(t("Plug-ins and scripts"), onPlugins)}
          </>)}
        </nav>
        <button type="button" className="list-item home-more-toggle" aria-expanded={more} onClick={() => setMore(!more)}>{t("More")}</button>
        {more && (
          <div className="home-extra">
            {link(t("Getting started"), () => onHandbook("getting-started"))}
            {link(t("Project on GitHub"), () => { openExternal(REPO_URL).catch(() => {}); })}
            <label className="check-row" title={t("When this is off, Kernest reopens your most recent font when it starts.")}>
              <input type="checkbox" checked={atLaunch} onChange={(e) => { setAtLaunch(e.target.checked); setShowStartAtLaunch(e.target.checked); }} />
              <span className="k-caption">{t("Show Home when Kernest opens")}</span>
            </label>
          </div>
        )}
        <span className="spacer" />
        <p className="k-caption muted">{updateInfo && !updateInfo.error && !updateInfo.available
          ? t("Version {version} · up to date", { version: __APP_VERSION__ })
          : t("Version {version} · open source · offline", { version: __APP_VERSION__ })}</p>
        {updateInfo && !updateInfo.error && updateInfo.available && <span className="pill pill-group">{t("Kernest {version} is available", { version: updateInfo.latestVersion ?? "" })}</span>}
      </aside>

      <section className="home-main" aria-labelledby="home-title">
        <header>
          <div>
            <h1 id="home-title">{t("Recent fonts")}</h1>
            <span className="muted">{t("Open, continue or start something new")}</span>
          </div>
          <span className="spacer" />
          <button type="button" className="btn btn-secondary" onClick={onImport} title={t("Import a .glyphs, .glyphspackage, .ufo or .designspace source")}>{t("Import")}</button>
          <button type="button" className="btn btn-secondary" aria-haspopup="menu" onClick={(e) => { const box = e.currentTarget.getBoundingClientRect(); setOpenMenu({ x: box.left, y: box.bottom }); }}>{t("Open…")}</button>
          <button type="button" className="btn btn-primary" onClick={onNew}>{t("New font")}</button>
        </header>

        <ul className="home-cards">
          {!q && <li><button type="button" className="home-new" onClick={onNew}><AddIcon size={20} />{t("New font")}</button></li>}
          {fonts.map((f) => (
            <li key={f.path} className="home-card" onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, font: f }); }}>
              <button type="button" className="home-open" title={f.path} onClick={() => onOpenRecent(f.path)}>
                <Letters card={f.card} />
                <span className="k-body-strong"><bdi>{f.familyName}</bdi></span>
                <span className="k-caption muted"><bdi>{baseName(f.path)}</bdi></span>
                <span className="k-caption muted">{changed[f.path] ? editedText(changed[f.path]) : relativeDate(f.openedAt)}</span>
              </button>
              <button type="button" className="icon-btn home-more" aria-haspopup="menu" aria-label={t("More for {name}", { name: f.familyName })} title={t("More for {name}", { name: f.familyName })}
                onClick={(e) => { const box = e.currentTarget.getBoundingClientRect(); setMenu({ x: box.left, y: box.bottom, font: f }); }}>···</button>
            </li>
          ))}
        </ul>
        {recents.length === 0 && <p className="muted">{t("Create your first font or open an existing one.")}</p>}
        {recents.length > 0 && fonts.length === 0 && <p className="muted" role="status">{t("No recent fonts match “{query}”.", { query })}</p>}

        {started.length > 0 && (
          <>
            <h2 className="k-subtitle">{t("Continue where you stopped")}</h2>
            <table className="home-table">
              <thead><tr><th scope="col">{t("Font")}</th><th scope="col">{t("Next step")}</th><th scope="col">{t("Progress")}</th><th scope="col"><span className="sr-only">{t("Continue")}</span></th></tr></thead>
              <tbody>
                {started.map((f) => (
                  <tr key={f.path}>
                    <th scope="row"><bdi>{f.familyName}</bdi></th>
                    <td>{nextStep(f.card!)}</td>
                    <td><progress max={Math.max(1, f.card!.total)} value={f.card!.drawn} aria-label={t("{drawn} of {total} drawn", { drawn: f.card!.drawn, total: f.card!.total })} title={t("{drawn} of {total} drawn", { drawn: f.card!.drawn, total: f.card!.total })} /></td>
                    <td><button type="button" className="btn btn-secondary btn-sm" aria-label={`${t("Continue")} — ${f.familyName}`} onClick={() => onContinue(f.path, f.card!.glyph)}>{t("Continue")}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
        <p className="home-drop muted">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4" /></svg>
          {t("Drop a font, SVG or picture anywhere to open it")}
        </p>
        {recents.length > 0 && <p className="k-caption muted">{t("Show in Explorer and Remove from list are in each card's ··· menu.")}</p>}
      </section>

      {openMenu && (
        <ContextMenu x={openMenu.x} y={openMenu.y} label={t("Open…")} onClose={() => setOpenMenu(null)} items={[
          { label: t("Open .kernest Font…"), onSelect: onOpen },
          { label: t("Open .glyphs File…"), onSelect: onOpenGlyphs },
          { label: t("Open .glyphspackage…"), onSelect: onOpenPackage },
          { label: t("Open UFO…"), onSelect: onOpenUfo },
        ]} />
      )}
      {menu && (
        <ContextMenu x={menu.x} y={menu.y} label={menu.font.familyName} onClose={() => setMenu(null)} items={[
          { label: t("Open"), onSelect: () => onOpenRecent(menu.font.path) },
          { label: t("Show in Explorer"), onSelect: () => { revealItemInDir(menu.font.path).catch(() => {}); } },
          { label: t("Remove from list"), onSelect: () => onForgetRecent(menu.font.path), separatorBefore: true },
        ]} />
      )}
    </div>
  );
}
