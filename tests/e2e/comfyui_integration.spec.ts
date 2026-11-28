import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

// The other half of the split: the harness covers what the UI does, this covers
// that the extension actually loads and mounts inside a real ComfyUI. It talks
// to the live server on :8188 and skips itself when that is not running, so it
// is safe to leave in a suite that mostly runs without ComfyUI.
//
// Deliberately few and stable assertions - breadth belongs in gallery.spec.ts.

const COMFY_URL = "http://127.0.0.1:8188";
const NODE_TYPE = "PresetGalleryNode";

// The frontend is served from a separate repo (ComfyUI_frontend), and this
// suite's assertions are only valid against the build it was written
// against. ComfyUI serves that build's manifest at its root; pin the commit
// so a frontend swap fails here, loudly, instead of failing later as a wall
// of LiteGraph errors (F15). The manifest carries no version, only a commit.
const FRONTEND_COMMIT = "f2aed2787bea2caa4d27b6882f38260f4b636f70";

test.beforeAll(async ({ request }) => {
  let reachable = false;
  try {
    const res = await request.get(`${COMFY_URL}/object_info/${NODE_TYPE}`, {
      timeout: 4000,
    });
    reachable = res.ok();
  } catch {
    reachable = false;
  }
  test.skip(!reachable, `ComfyUI is not running on ${COMFY_URL}`);

  const manifest = await request.get(`${COMFY_URL}/build-manifest.json`, {
    timeout: 4000,
  });
  const { commit } = (await manifest.json()) as { commit?: string };
  expect(
    commit,
    `the frontend build under test does not match the pin (expected ${FRONTEND_COMMIT})` +
      ` - re-validate this suite against the new frontend and update FRONTEND_COMMIT`,
  ).toBe(FRONTEND_COMMIT);
});

/**
 * Waits for the frontend to be genuinely ready: the app object alone appears
 * early, but the node type only exists once ComfyUI has fetched object_info.
 */
async function waitForComfy(page: Page) {
  await page.goto(COMFY_URL);
  await page.waitForFunction(
    (type) => {
      const w = window as unknown as {
        comfyAPI?: { app?: { app?: { graph?: unknown } } };
        LiteGraph?: { registered_node_types?: Record<string, unknown> };
      };
      return (
        !!w.comfyAPI?.app?.app?.graph &&
        !!w.LiteGraph?.registered_node_types?.[type]
      );
    },
    NODE_TYPE,
    { timeout: 30_000 },
  );
}

test("registers the extension with the frontend", async ({ page }) => {
  await waitForComfy(page);

  const names = await page.evaluate(() => {
    const w = window as unknown as {
      comfyAPI: { app: { app: { extensions: Array<{ name?: string }> } } };
    };
    return w.comfyAPI.app.app.extensions.map((e) => e.name).filter(Boolean);
  });

  expect(names).toContain("Comfy.PresetGallery");
});

test("mounts the gallery when the node is created", async ({ page }) => {
  await waitForComfy(page);

  const mount = await page.evaluate((type) => {
    const w = window as unknown as {
      LiteGraph: { createNode: (t: string) => unknown };
      comfyAPI: { app: { app: { graph: { add: (n: unknown) => void } } } };
    };
    const node = w.LiteGraph.createNode(type) as {
      widgets: Array<{ name: string; element?: HTMLElement; el?: HTMLElement }>;
    };
    w.comfyAPI.app.app.graph.add(node);
    // Hold the created node: the graph may already contain a gallery node from
    // a restored workflow, so searching by type could pick up the wrong one.
    (window as unknown as { __pgTestNode?: unknown }).__pgTestNode = node;

    const domWidget = node.widgets.find((x) => x.name === "preset_gallery_ui");
    const el = domWidget?.element ?? domWidget?.el;
    return {
      hasDomWidget: !!domWidget,
      hasGrid: !!el?.querySelector(".j0n4t-pg-grid"),
      hasSearch: !!el?.querySelector(".j0n4t-pg-search"),
      hasBasket: !!el?.querySelector(".j0n4t-pg-basket-container"),
      items: el?.querySelectorAll(".j0n4t-pg-item").length ?? 0,
    };
  }, NODE_TYPE);

  // Asserted on the registered DOM widget rather than on the document: ComfyUI
  // only attaches it once it draws the node, and where the graph places a
  // programmatically added node is incidental to what is being tested here.
  expect(mount.hasDomWidget).toBe(true);
  expect(mount.hasGrid).toBe(true);
  expect(mount.hasSearch).toBe(true);
  expect(mount.hasBasket).toBe(true);

  // The library arrives asynchronously, so poll for the rendered items.
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const node = (
            window as unknown as {
              __pgTestNode?: {
                widgets: Array<{
                  name: string;
                  element?: HTMLElement;
                  el?: HTMLElement;
                }>;
              };
            }
          ).__pgTestNode;
          const domWidget = node?.widgets.find(
            (x) => x.name === "preset_gallery_ui",
          );
          const el = domWidget?.element ?? domWidget?.el;
          return el?.querySelectorAll(".j0n4t-pg-item").length ?? 0;
        }),
      { timeout: 30_000 },
    )
    .toBeGreaterThan(0);
});

test("hides the widgets the UI drives", async ({ page }) => {
  await waitForComfy(page);

  const hidden = await page.evaluate((type) => {
    const w = window as unknown as {
      LiteGraph: { createNode: (t: string) => unknown };
      comfyAPI: { app: { app: { graph: { add: (n: unknown) => void } } } };
    };
    const node = w.LiteGraph.createNode(type) as {
      widgets: Array<{ name: string; hidden?: boolean }>;
    };
    w.comfyAPI.app.app.graph.add(node);
    const named = node.widgets.filter((x) =>
      ["preset_selection", "evaluated_preset"].includes(x.name),
    );
    return {
      count: named.length,
      allHidden: named.every((x) => x.hidden === true),
    };
  }, NODE_TYPE);

  expect(hidden.count).toBe(2);
  expect(hidden.allHidden).toBe(true);
});

test("the backend exposes the node with its declared sockets", async ({
  request,
}) => {
  const res = await request.get(`${COMFY_URL}/object_info/${NODE_TYPE}`);
  expect(res.ok()).toBe(true);

  const info = (await res.json())[NODE_TYPE];
  expect(info.input.required.preset_selection).toBeTruthy();
  expect(info.input.optional.base_preset[1].forceInput).toBe(true);
  expect(info.output_name).toContain("final_preset");
  expect(info.category).toBe("utils");
});

test("a restored node uses its saved id for basket state", async ({ page }) => {
  await waitForComfy(page);

  const workflow = JSON.parse(
    readFileSync("workflows/sample_preset_gallery.json", "utf8"),
  ) as {
    nodes: Array<{ type: string; properties: Record<string, string> }>;
  };
  const galleryNode = workflow.nodes.find((n) => n.type === NODE_TYPE);
  expect(galleryNode).toBeTruthy();
  galleryNode!.properties.pgInstanceId = "pg_e2e_fixed";

  await page.evaluate((data) => {
    const host = window as unknown as {
      comfyAPI: { app: { app: { loadGraphData: (graph: unknown) => void } } };
    };
    host.comfyAPI.app.app.loadGraphData(data);
  }, workflow);
  await page.waitForFunction(
    () => !!document.querySelector(".j0n4t-pg-wrap"),
  );

  const keys = await page.evaluate(() =>
    Object.keys(localStorage).filter((k) => k.startsWith("pg:v2:node:")),
  );
  expect(keys).toContain("pg:v2:node:pg_e2e_fixed");
});
