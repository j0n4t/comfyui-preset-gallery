import { test } from "node:test";
import assert from "node:assert/strict";
import "./dom-harness.ts";
import pickTabs from "../../web/TabPicker.js";

type Config = {
  title: string;
  expand: boolean;
  content: string;
  buttons: Array<{ text: string; isDefault: boolean; callback: () => unknown }>;
  onOpen: (modal: HTMLElement) => void;
};

function makeModalUtils() {
  let captured: Config | null = null;
  let finish: ((confirmed: boolean) => void) | null = null;
  const ModalUtils = {
    show: (options: Config) =>
      new Promise((resolve) => {
        captured = options;
        finish = resolve as (confirmed: boolean) => void;
      }),
  } as unknown as typeof import("../../web/ModalUtils.js").default;
  return {
    ModalUtils,
    config: () => captured as Config,
    finish: (confirmed: boolean) => finish!(confirmed),
    confirm: () => finish!(captured!.buttons[1].callback() as boolean),
  };
}

function makeModal(checked: number[]): HTMLElement {
  const modal = document.createElement("div");
  modal.innerHTML = [0, 1, 2]
    .map(
      (index) =>
        `<label><input type="checkbox" data-tab-index="${index}"${
          checked.includes(index) ? " checked" : ""
        }></label>`,
    )
    .join("");
  const stray = document.createElement("input");
  stray.type = "checkbox";
  stray.dataset.tabIndex = "99";
  stray.checked = true;
  modal.appendChild(stray);
  return modal;
}

const TABS = [{ title: "One" }, { title: "Two" }, { title: "Three" }];

test("the shared picker returns checked indexes in DOM order and validates bounds", async () => {
  const { ModalUtils, config, confirm } = makeModalUtils();
  const pending = pickTabs(ModalUtils, TABS, {
    title: "Export Tabs",
    action: "Export",
  });

  assert.equal(config().title, "Export Tabs");
  assert.equal(config().buttons[1].text, "Export");
  assert.ok(config().content.includes("One"), "the tab rows are rendered");
  config().onOpen(makeModal([0, 2]));
  confirm();

  assert.deepEqual(await pending, [0, 2]);
});

test("cancelling returns null rather than an empty selection", async () => {
  const { ModalUtils, config, finish } = makeModalUtils();
  const pending = pickTabs(ModalUtils, TABS, {
    title: "Import Tabs",
    action: "Import",
  });
  config().onOpen(makeModal([]));
  finish(false);
  assert.equal(await pending, null);
});

test("tab titles are escaped and missing titles fall back to Tab N", async () => {
  const { ModalUtils, config, confirm } = makeModalUtils();
  const pending = pickTabs(
    ModalUtils,
    [{ title: "<b>x</b>" }, {}],
    { title: "Export Tabs", action: "Export" },
  );
  assert.ok(config().content.includes("&lt;b&gt;x&lt;/b&gt;"));
  assert.ok(!config().content.includes("<b>x</b>"));
  assert.ok(config().content.includes("Tab 2"));
  config().onOpen(makeModal([]));
  confirm();
  await pending;
});
