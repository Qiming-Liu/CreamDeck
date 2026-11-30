import {
  afterPatch,
  type Export,
  fakeRenderComponent,
  findInReactTree,
  findInTree,
  findModuleByExport,
  MenuItem,
  moduleScopes,
  Navigation,
  type Patch,
} from "@decky/ui";
import type { FC } from "react";

declare module "@decky/ui" {
  /** Decky 4 only: each ES module's top-level variables, keyed by file. */
  export const moduleScopes: Map<string, Record<string, unknown>> | undefined;
}

const MENU_ITEM_KEY = "creamdeck";
const APP_PROPERTIES_ITEM = "AppProperties";

const hasOnSelected = (item: any, marker: string) => {
  const onSelected = item?.onSelected ?? item?.props?.onSelected;
  return typeof onSelected === "function" && onSelected.toString().includes(marker);
};

const containsMenuItem = (item: any, marker: string) =>
  !!findInReactTree(item, (x) => hasOnSelected(x, marker));

const asMenuItems = (items: any): any[] | undefined => {
  if (Array.isArray(items)) return items;
  if (!items || typeof items !== "object") return undefined;
  return findInReactTree(
    items,
    (node) => Array.isArray(node) && node.some((item) => containsMenuItem(item, APP_PROPERTIES_ITEM)),
  );
};

// Non-Steam shortcuts have no Steam DLC to unlock. Steam gives them App IDs in the
// upper half of the 32-bit range and the k_EAppType_Shortcut app type.
const SHORTCUT_APP_TYPE = 0x40000000;
export const isNonSteamShortcut = (appid: number) => {
  if (appid >= 0x80000000) return true;
  try {
    return (window as any).appStore?.GetAppOverviewByAppID?.(appid)?.app_type === SHORTCUT_APP_TYPE;
  } catch {
    return false;
  }
};

// Always add before "Properties..."
const spliceMenuItem = (children: any, appid: number) => {
  const menuItems = asMenuItems(children);
  if (!menuItems) return;
  if (isNonSteamShortcut(appid)) {
    handleItemDupes(menuItems);
    return;
  }
  // Search recursively to support Steam's grouped/wrapped items.
  // Shared menu components also render submenus, which have no Properties item.
  const propertiesMenuItemIdx = menuItems.findIndex((item) => containsMenuItem(item, APP_PROPERTIES_ITEM));
  if (propertiesMenuItemIdx < 0) return;
  const propertiesMenuItem = menuItems[propertiesMenuItemIdx];
  handleItemDupes(menuItems);
  menuItems.splice(
    menuItems.indexOf(propertiesMenuItem),
    0,
    <MenuItem
      key={MENU_ITEM_KEY}
      onSelected={() => {
        Navigation.Navigate(`/creamdeck/${appid}`);
      }}
    >
      CreamDeck
    </MenuItem>,
  );
};

// Check if correct menu by looking at the code of the onSelected function.
// Should be enough to ignore the screenshots and other menus.
const isOpeningAppContextMenu = (items: any) => {
  const menuItems = asMenuItems(items);
  if (!menuItems) {
    return false;
  }
  return !!findInReactTree(menuItems, (x) => hasOnSelected(x, "launchSource"));
};

const handleItemDupes = (items: any) => {
  const menuItems = asMenuItems(items);
  if (!menuItems) return;
  for (let i = menuItems.length - 1; i >= 0; i--) {
    if (menuItems[i]?.key === MENU_ITEM_KEY) menuItems.splice(i, 1);
  }
};

const patchMenuItems = (menuItems: any, appid: number) => {
  const items = asMenuItems(menuItems);
  if (!items) return;
  let updatedAppid: number = appid;
  // find the first menu component that has the correct appid, sometimes the one passed is cached from another context menu
  const parentOverview = items.find(
    (x: any) => x?._owner?.pendingProps?.overview?.appid && x._owner.pendingProps.overview.appid !== appid,
  );
  if (parentOverview) {
    updatedAppid = parentOverview._owner.pendingProps.overview.appid;
  }
  if (updatedAppid === appid) {
    const foundApp = findInTree(items, (x) => x?.app?.appid, { walkable: ["props", "children"] });
    if (foundApp) {
      updatedAppid = foundApp.app.appid;
    }
  }
  spliceMenuItem(items, updatedAppid);
};

/**
 * Patches the game library context menu to add a "CreamDeck" entry.
 * @param LibraryContextMenu The game context menu.
 * @returns A patch object; call `.unpatch()` to remove it when the plugin dismounts.
 */
const contextMenuPatch = (LibraryContextMenu: any) => {
  const nested: Patch[] = [];
  const patchedTypes = new Set<any>();
  const patches: {
    outer?: Patch;
    inner?: Patch;
    unpatch: () => void;
  } = {
    unpatch: () => {
      return null;
    },
  };
  patches.outer = afterPatch(LibraryContextMenu.prototype, "render", (_: Record<string, unknown>[], component: any) => {
    let appid: number | undefined;
    if (component._owner) {
      appid = component._owner.pendingProps.overview.appid;
    } else {
      const foundApp = findInTree(component.props.children, (x) => x?.app?.appid, { walkable: ["props", "children"] });
      if (foundApp) {
        appid = foundApp.app.appid;
      }
    }
    if (appid === undefined) {
      return component;
    }

    if (!patches.inner) {
      patches.inner = afterPatch(component, "type", (_: any, ret: any) => {
        // Patch each menu type once, even if Steam renders it repeatedly.
        const prototype = ret.type.prototype;
        if (patchedTypes.has(prototype)) return ret;
        patchedTypes.add(prototype);
        nested.push(afterPatch(prototype, "render", (_: any, ret2: any) => {
          const menuItems = ret2.props.children[0]; // always the first child
          if (!isOpeningAppContextMenu(menuItems)) return ret2;
          try {
            handleItemDupes(menuItems);
          } catch (error) {
            return ret2;
          }
          patchMenuItems(menuItems, appid!);
          return ret2;
        }));

        // when Steam decides to refresh the app overview
        nested.push(afterPatch(prototype, "shouldComponentUpdate", ([nextProps]: any, shouldUpdate: any) => {
          try {
            handleItemDupes(nextProps.children);
          } catch (error) {
            // wrong context menu (probably)
            return shouldUpdate;
          }

          if (shouldUpdate === true) {
            patchMenuItems(nextProps.children, appid!);
          }

          return shouldUpdate;
        }));
        return ret;
      });
    } else {
      spliceMenuItem(component.props.children, appid);
    }
    return component;
  });
  patches.unpatch = () => {
    for (const patch of nested.splice(0).reverse()) patch.unpatch();
    patchedTypes.clear();
    patches.outer?.unpatch();
    patches.inner?.unpatch();
  };
  return patches;
};

const MENU_METHODS = ["render", "GetTargetApps", "BuildManageSubmenu"];
const hasOwn = (target: object, key: string) => Object.prototype.hasOwnProperty.call(target, key);

/** The menu class declares these methods itself; a subclass would only inherit them. */
const isLibraryContextMenu = (value: unknown) => {
  const proto = typeof value === "function" ? value.prototype : undefined;
  return !!proto && MENU_METHODS.every((key) => hasOwn(proto, key) && typeof proto[key] === "function");
};

/** Webpack Steam clients export the menu factory from a module that names its class. */
const findWebpackMenu = () => {
  try {
    const module = findModuleByExport((e: Export) => e?.toString?.().includes("().LibraryContextMenu"));
    const factory = Object.values(module || {}).find((sibling) => sibling?.toString().includes("navigator:"));
    const menu = factory && fakeRenderComponent(factory as FC)?.type;
    return menu?.prototype?.render ? menu : undefined;
  } catch {
    // An ES-module client has no such module; its menu is looked up next.
    return undefined;
  }
};

/**
 * Newer Steam clients load ES modules; Decky 4 lists their top-level variables in
 * `moduleScopes`. The menu class is no longer exported or named there, so it is
 * recognized by its own methods. A variable that cannot be read is skipped.
 */
const findScopedMenu = () => {
  if (typeof moduleScopes?.values !== "function") return undefined;
  for (const scope of Array.from(moduleScopes.values())) {
    if (!scope || typeof scope !== "object") continue;
    let names: string[];
    try { names = Object.keys(scope); } catch { continue; }
    for (const name of names) {
      try {
        const value = scope[name];
        if (isLibraryContextMenu(value)) return value as any;
      } catch {
        // Unreadable, e.g. not initialized yet.
      }
    }
  }
  return undefined;
};

/**
 * Game context menu component. There is no public API for it, so it is located
 * through Steam's internals; undefined when neither lookup finds it.
 */
export const findLibraryContextMenu = () => findWebpackMenu() ?? findScopedMenu();

export default contextMenuPatch;
