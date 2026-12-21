import { useLayoutEffect, useRef, type ReactNode } from "react";

/*
 * Game Glance (another Decky plugin) can redraw Steam's game menu with an icon in front of
 * every row, but it has none for the rows other plugins add. This puts CreamDeck's own icon
 * in that column. It shows only inside Game Glance's menu (whose rows sit next to its
 * .gg-gm header); Steam's own menu has no icons and stays as it is. Sizes follow Game
 * Glance's menu unit, so the icon lines up with its own.
 *
 * The rules go into the menu's document once, not into the row: Game Glance copies a row's
 * children into other places (a placeholder row), where a <style> would show as text.
 */
const CLASS = "creamdeck-gg-menu-icon";
const u = (n: number) => `calc(${n}px * var(--gg-ctx-u, 1))`;
const ROW = ":has(> .gg-gm) > .contextMenuItem";
const CSS = [
  `${ROW} .${CLASS}{display:flex!important;align-items:center;justify-content:center;position:absolute;left:${u(20)};top:50%;`
    + `transform:translateY(-50%);width:${u(22)};height:${u(22)};font-size:${u(22)};opacity:.9;pointer-events:none}`,
  // A row Game Glance draws itself leaves no room for an icon: give it the room its own rows have.
  `${ROW}.gg-gm-row:has(.${CLASS}){position:relative!important;padding-left:${u(58)}!important}`,
  // Game Glance puts a picture icon on whichever row sits right above Properties (meant for
  // SteamGridDB); this row draws its own instead.
  `${ROW}${".contextMenuItem".repeat(6)}:has(.${CLASS})::before{display:none!important}`,
].join("");

/** CreamDeck's icon for Game Glance's game menu; hidden anywhere else. */
export function GameGlanceMenuIcon({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const doc = ref.current?.ownerDocument;
    if (!doc?.head || doc.getElementById(CLASS)) return;
    const style = doc.createElement("style");
    style.id = CLASS;
    style.textContent = CSS;
    doc.head.append(style);
  }, []);
  return <span ref={ref} className={CLASS} aria-hidden="true" style={{ display: "none" }}>{children}</span>;
}
