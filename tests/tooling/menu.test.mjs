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
  class Library { render() { return component; } }
  function find(tree, predicate) {
    if (!tree || typeof tree !== "object") return undefined;
    if (predicate(tree)) return tree;
    for (const child of Array.isArray(tree) ? tree : [tree.props, tree.children]) {
      const result = find(child, predicate);
      if (result) return result;
    }
  }
  const ui = {
    findModuleByExport: () => ({ factory: function () { /* navigator: */ } }),
    fakeRenderComponent: () => ({ type: Library }),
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
      if (name === "react/jsx-runtime") return { jsx: (type, props, key) => ({ type, props, key }) };
      return {};
    },
  });
  const cleanup = module.exports.default(Library).unpatch;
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

function loadLookup(ui) {
  const source = readFileSync(new URL("../../src/patch.tsx", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const module = { exports: {} };
  vm.runInNewContext(outputText, {
    module, exports: module.exports, window: {},
    require(name) { return name === "@decky/ui" ? { findModuleByExport: () => undefined, ...ui } : {}; },
  });
  return module.exports.findLibraryContextMenu;
}

class ScopedMenu { render() {} GetTargetApps() {} BuildManageSubmenu() {} }

test("ES-module Steam clients: the menu class is found in Decky's module scopes", () => {
  class Other { render() {} }
  const unreadable = { get broken() { throw new ReferenceError("not initialized"); } };
  const find = loadLookup({
    moduleScopes: new Map([["library.js", { a: Other, b: 1 }], ["bad.js", unreadable], ["chunk.js", { c: null, d: ScopedMenu }]]),
  });
  assert.equal(find(), ScopedMenu);
});

test("a failing webpack lookup falls back to the module scopes", () => {
  const find = loadLookup({
    findModuleByExport() { throw new Error("Steam changed"); },
    moduleScopes: new Map([["chunk.js", { d: ScopedMenu }]]),
  });
  assert.equal(find(), ScopedMenu);
});

test("the webpack menu is used when both lookups find one", () => {
  class WebpackMenu { render() {} }
  const find = loadLookup({
    findModuleByExport: () => ({ factory: function () { /* navigator: */ } }),
    fakeRenderComponent: () => ({ type: WebpackMenu }),
    moduleScopes: new Map([["chunk.js", { d: ScopedMenu }]]),
  });
  assert.equal(find(), WebpackMenu);
});

test("a subclass of the menu is not taken for the menu", () => {
  class Derived extends ScopedMenu {}
  const find = loadLookup({ moduleScopes: new Map([["chunk.js", { d: Derived }]]) });
  assert.equal(find(), undefined);
});
