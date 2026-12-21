import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

// Exercise the actual patched render/update callbacks without Steam or Decky.
function menuHarness(appid = 123, window = {}) {
  let items = [];
  let navigated;
  class Inner {
    render() { return { props: { children: [items] } }; }
    shouldComponentUpdate() { return true; }
  }
  const component = {
    _owner: { pendingProps: { overview: { appid } } },
    props: { children: items }, type: () => ({ type: Inner }),
  };
  class Library {
    render() { return component; }
    AddToNewCollection() {}
    AddToFavorites() {}
    BuildManageSubmenu() {}
  }
  function find(tree, predicate) {
    if (!tree || typeof tree !== "object") return undefined;
    if (predicate(tree)) return tree;
    for (const child of Array.isArray(tree) ? tree : [tree.props, tree.children]) {
      const result = find(child, predicate);
      if (result) return result;
    }
  }
  const ui = {
    findVar: (filter) => [Library].find((variable) => filter(variable)),
    findInReactTree: find, findInTree: find,
    Navigation: { Navigate: (route) => { navigated = route; } },
    afterPatch(target, key, callback) {
      const original = target[key];
      target[key] = function (...args) { return callback(args, original.apply(this, args)); };
      return { unpatch() { target[key] = original; } };
    },
  };
  const source = readFileSync(new URL("../../src/patch.tsx", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const module = { exports: {} };
  vm.runInNewContext(outputText, {
    module, exports: module.exports, window,
    require(name) {
      if (name === "@decky/ui") return ui;
      if (name === "react/jsx-runtime") { const jsx = (type, props, key) => ({ type, props, key }); return { jsx, jsxs: jsx }; }
      return { logFrontend: () => {} };
    },
  });
  const cleanup = module.exports.default();
  new Library().render();
  component.type();
  return {
    cleanup,
    route: () => navigated,
    render(next) { items = next; new Inner().render(); },
    refresh(next) { new Inner().shouldComponentUpdate({ children: next }); },
    outer(next) { component.props.children = next; new Library().render(); },
    renderType() { component.type(); },
  };
}

const launch = () => ({ props: { onSelected: function () { return "launchSource"; } } });
const properties = () => ({ props: { onSelected: function () { return "AppProperties"; } } });
const isPlugin = (item) => item?.key === "creamdeck";

test("cleanup removes nested hooks after repeated menu renders", () => {
  const h = menuHarness();
  h.renderType();
  h.renderType();
  h.cleanup();
  for (const path of ["render", "refresh", "outer"]) {
    const items = [launch(), properties()];
    h[path](items);
    assert.equal(items.filter(isPlugin).length, 0, path);
  }
});

for (const path of ["render", "refresh", "outer"]) {
  test(`${path}: main menu keeps one working entry before Properties`, () => {
    const h = menuHarness();
    try {
      const props = properties();
      const items = [launch(), props];
      h[path](items);
      h[path](items);
      const entries = items.filter(isPlugin);
      assert.equal(entries.length, 1);
      assert.equal(items.indexOf(entries[0]), items.indexOf(props) - 1);
      entries[0].props.onSelected();
      assert.match(h.route(), /\/creamdeck\/123$/);
    } finally { h.cleanup(); }
  });

  test(`${path}: a menu without a launch entry (the game page's gear menu) gets one entry`, () => {
    const h = menuHarness();
    try {
      const props = properties();
      const items = [{ props: { children: "Add to Favorites" } }, props];
      h[path](items);
      h[path](items);
      const entries = items.filter(isPlugin);
      assert.equal(entries.length, 1);
      assert.equal(items.indexOf(entries[0]), items.indexOf(props) - 1);
      entries[0].props.onSelected();
      assert.match(h.route(), /\/creamdeck\/123$/);
    } finally { h.cleanup(); }
  });

  test(`${path}: a copy Game Glance drew under another key is replaced, not doubled`, () => {
    const h = menuHarness();
    try {
      const props = properties();
      const items = [launch(), props];
      h[path](items);
      const [entry] = items.filter(isPlugin);
      const copy = { ...entry, key: "after-0", props: { ...entry.props, className: "gg-gm-row" } };
      items.splice(items.indexOf(entry), 1, copy);
      h[path](items);
      const own = items.filter((item) => isPlugin(item) || item === copy);
      assert.equal(own.length, 1);
      assert.ok(isPlugin(own[0]));
    } finally { h.cleanup(); }
  });

  test(`${path}: Manage and other submenus never receive an entry`, () => {
    const h = menuHarness();
    try {
      for (const items of [
        [{ props: { children: "Hide" } }, { props: { children: "Uninstall" } }],
        [],
      ]) {
        const before = items.slice();
        h[path](items);
        assert.deepEqual(items, before);
      }
    } finally { h.cleanup(); }
  });

  test(`${path}: Steam's nested item groups keep the main-menu entry`, () => {
    const h = menuHarness();
    try {
      const propertiesGroup = [properties()];
      const items = [[launch()], [{ props: { children: "Manage" } }], propertiesGroup];
      h[path](items);
      h[path](items);
      const entries = items.filter(isPlugin);
      assert.equal(entries.length, 1);
      assert.equal(items.indexOf(entries[0]), items.indexOf(propertiesGroup) - 1);
    } finally { h.cleanup(); }
  });

  test(`${path}: recursive lookup supports wrapped Properties items`, () => {
    const h = menuHarness();
    try {
      const wrapped = { props: { children: [properties()] } };
      const items = [launch(), wrapped];
      h[path](items);
      h[path](items);
      const entries = items.filter(isPlugin);
      assert.equal(entries.length, 1);
      assert.equal(items.indexOf(entries[0]), items.indexOf(wrapped) - 1);
    } finally { h.cleanup(); }
  });

  test(`${path}: a wrapped item list still receives one working entry`, () => {
    const h = menuHarness();
    try {
      const props = properties();
      const items = [launch(), props];
      const wrapped = { props: { children: items } };
      h[path](wrapped);
      h[path](wrapped);
      const entries = items.filter(isPlugin);
      assert.equal(entries.length, 1);
      assert.equal(items.indexOf(entries[0]), items.indexOf(props) - 1);
      entries[0].props.onSelected();
      assert.match(h.route(), /\/creamdeck\/123$/);
    } finally { h.cleanup(); }
  });

  test(`${path}: a deeply wrapped item list still receives one entry`, () => {
    const h = menuHarness();
    try {
      const props = properties();
      const items = [launch(), props];
      const wrapped = { props: { children: { props: { children: items } } } };
      h[path](wrapped);
      h[path](wrapped);
      const entries = items.filter(isPlugin);
      assert.equal(entries.length, 1);
      assert.equal(items.indexOf(entries[0]), items.indexOf(props) - 1);
    } finally { h.cleanup(); }
  });

  test(`${path}: unrelated non-array children are ignored`, () => {
    const h = menuHarness();
    try {
      assert.doesNotThrow(() => h[path]({ props: { children: "Hide" } }));
    } finally { h.cleanup(); }
  });
}

test("non-Steam shortcuts get no entry", () => {
  const shortcutType = { appStore: { GetAppOverviewByAppID: () => ({ app_type: 0x40000000 }) } };
  for (const h of [menuHarness(3000000000), menuHarness(456, shortcutType)]) {
    try {
      const items = [launch(), properties()];
      h.render(items);
      assert.equal(items.filter(isPlugin).length, 0);
    } finally { h.cleanup(); }
  }
});

function loadMenu(ui, logs = []) {
  const source = readFileSync(new URL("../../src/patch.tsx", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const module = { exports: {} };
  vm.runInNewContext(outputText, {
    module, exports: module.exports, window: {},
    require(name) {
      if (name === "@decky/ui") return ui;
      if (name === "react/jsx-runtime") return { jsx: () => ({}) };
      return { logFrontend: (level, message) => logs.push([level, message]) };
    },
  });
  return module.exports.default;
}

class LibraryMenu {
  render() { return undefined; }
  AddToNewCollection() {}
  AddToFavorites() {}
  BuildManageSubmenu() {}
}

test("the menu is the variable with the collection, favorite and manage methods", () => {
  class Other { render() {} AddToFavorites() {} }
  const patched = [];
  const install = loadMenu({
    findVar: (filter) => [undefined, 1, Other, LibraryMenu].find((variable) => filter(variable)),
    afterPatch(target) { patched.push(target); return { unpatch() {} }; },
  });
  install();
  assert.deepEqual(patched, [LibraryMenu.prototype]);
});

test("a missing Steam menu leaves plugin initialization available", () => {
  const logs = [];
  assert.doesNotThrow(() => loadMenu({ findVar: () => undefined }, logs)()());
  assert.deepEqual(logs, [["warning", "Game context menu not found; the CreamDeck menu entry is unavailable"]]);
  assert.doesNotThrow(() => loadMenu({ findVar() { throw new Error("Steam changed"); } })()());
});

test("a menu the patch cannot read still renders as Steam built it", () => {
  const logs = [];
  const component = { get props() { throw new Error("new menu layout"); } };
  class Library extends LibraryMenu { render() { return component; } }
  const install = loadMenu({
    findVar: (filter) => [Library].find((variable) => filter(variable)),
    afterPatch(target, key, callback) {
      const original = target[key];
      target[key] = function (...args) { return callback(args, original.apply(this, args)); };
      return { unpatch() { target[key] = original; } };
    },
  }, logs);
  install();
  assert.equal(new Library().render(), component);
  assert.deepEqual(logs, [["warning", "Skip an incompatible game context menu"]]);
});

test("one patch that fails to come off does not keep the others on", () => {
  const logs = [];
  const install = loadMenu({
    findVar: (filter) => [LibraryMenu].find((variable) => filter(variable)),
    afterPatch() { return { unpatch() { throw new Error("already gone"); } }; },
  }, logs);
  assert.doesNotThrow(() => install()());
  assert.deepEqual(logs, [["warning", "Remove a game context menu patch"]]);
});
