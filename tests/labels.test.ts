import { describe, it, expect, vi } from "vitest";
import { LayerControl } from "../src/lib/core/LayerControl";
import { DEFAULT_LABELS, resolveLabels } from "../src/lib/core/labels";

type Options = ConstructorParameters<typeof LayerControl>[0];

/**
 * Add a LayerControl to a minimal mock map through its real `onAdd`.
 *
 * @param layerIds Style layer IDs, bottom-most first.
 * @param options LayerControl options.
 * @returns The mounted control and its map container.
 */
function mount(layerIds: string[], options: Options = {}) {
  const root = document.createElement("div");
  const container = document.createElement("div");
  root.appendChild(container);
  document.body.appendChild(root);
  const map = {
    getContainer: () => container,
    getStyle: () => ({
      sources: Object.fromEntries(
        layerIds.map((id) => [id, { type: "geojson" }]),
      ),
      layers: layerIds.map((id) => ({ id, type: "fill", source: id })),
    }),
    getLayer: (id: string) =>
      layerIds.includes(id) ? { id, type: "fill", source: id } : undefined,
    getLayoutProperty: () => "visible",
    getPaintProperty: () => 1,
    setLayoutProperty: vi.fn(),
    setPaintProperty: vi.fn(),
    on: () => map,
    off: () => map,
    once: () => map,
  };
  const control = new LayerControl({
    showStyleEditor: false,
    enableDragAndDrop: false,
    showLayerSymbol: false,
    ...options,
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const controlEl = control.onAdd(map as any);
  // The toggle button lives in the control; the panel in the map container.
  root.appendChild(controlEl);
  return { control, container: root };
}

/** Text of the panel title and of the two action buttons. */
function header(container: HTMLElement) {
  return {
    toggle: container.querySelector<HTMLButtonElement>(
      ".maplibregl-ctrl-layer-control > button",
    )!.title,
    title: container.querySelector(".layer-control-panel-title")!.textContent,
    actions: Array.from(
      container.querySelectorAll<HTMLButtonElement>(
        ".layer-control-action-btn",
      ),
    ).map((b) => [b.textContent, b.title]),
  };
}

const italian = {
  toggleButton: "Controllo livelli",
  panelTitle: "Livelli",
  showAll: "Mostra tutti",
  showAllTitle: "Mostra tutti i livelli",
  hideAll: "Nascondi tutti",
  hideAllTitle: "Nascondi tutti i livelli",
  background: "Sfondo",
  opacityTitle: (percent: number) => `Opacità: ${percent}%`,
  rename: "Rinomina",
  removeLayerConfirm: "Rimuovere questo livello?",
  layerTypeNames: { fill: "Riempimento" },
  styleProperties: { "fill-color": "Colore di riempimento" },
} as const;

describe("resolveLabels", () => {
  it("returns the English defaults when no labels are given", () => {
    expect(resolveLabels()).toBe(DEFAULT_LABELS);
    expect(resolveLabels({}).panelTitle).toBe("Layers");
  });

  it("keeps defaults for the strings that are not overridden", () => {
    const labels = resolveLabels(italian);
    expect(labels.panelTitle).toBe("Livelli");
    expect(labels.close).toBe("Close");
    expect(labels.opacityTitle(40)).toBe("Opacità: 40%");
    expect(labels.layerTypeNames).toEqual({
      ...DEFAULT_LABELS.layerTypeNames,
      fill: "Riempimento",
    });
  });
});

describe("resolveLabels edge cases", () => {
  it("ignores undefined overrides instead of replacing the defaults", () => {
    const labels = resolveLabels({
      opacityTitle: undefined,
      panelTitle: undefined,
      styleProperties: { "fill-color": undefined },
      layerTypeNames: { line: undefined },
    });
    expect(labels.opacityTitle(40)).toBe("Opacity: 40%");
    expect(labels.panelTitle).toBe("Layers");
    expect(labels.layerTypeNames.line).toBe("Line");
    expect("fill-color" in labels.styleProperties).toBe(false);
  });

  it("translates the option for a pattern that is not loaded", () => {
    expect(DEFAULT_LABELS.patternOptionNotLoaded("dots")).toBe(
      "dots (not loaded)",
    );
    expect(
      resolveLabels({
        patternOptionNotLoaded: (name) => `${name} (non caricato)`,
      }).patternOptionNotLoaded("dots"),
    ).toBe("dots (non caricato)");
  });
});

describe("labels option", () => {
  it("renders the English strings by default", () => {
    const { container } = mount(["water", "user-a"], {
      basemapLayerIds: ["water"],
    });
    expect(header(container)).toEqual({
      toggle: "Layer Control",
      title: "Layers",
      actions: [
        ["Show All", "Show all layers"],
        ["Hide All", "Hide all layers"],
      ],
    });
    const background = container.querySelector(
      '.layer-control-item[data-layer-id="Background"] .layer-control-name',
    );
    expect(background?.textContent).toBe("Background");
    const opacity = container.querySelector<HTMLInputElement>(
      '.layer-control-item[data-layer-id="user-a"] .layer-control-opacity',
    );
    expect(opacity?.title).toBe("Opacity: 100%");
  });

  it("renders the strings passed in labels", () => {
    const { container, control } = mount(["water", "user-a"], {
      basemapLayerIds: ["water"],
      labels: italian,
    });
    expect(header(container)).toEqual({
      toggle: "Controllo livelli",
      title: "Livelli",
      actions: [
        ["Mostra tutti", "Mostra tutti i livelli"],
        ["Nascondi tutti", "Nascondi tutti i livelli"],
      ],
    });
    const opacity = container.querySelector<HTMLInputElement>(
      '.layer-control-item[data-layer-id="user-a"] .layer-control-opacity',
    );
    expect(opacity?.title).toBe("Opacità: 100%");
    // The Background row keeps its ID; only the displayed name changes.
    const background = container.querySelector(
      '.layer-control-item[data-layer-id="Background"] .layer-control-name',
    );
    expect(background?.textContent).toBe("Sfondo");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect((control as any).state.layerStates.Background.name).toBe("Sfondo");
  });

  it("translates the context menu and the remove confirmation", () => {
    const { control } = mount(["user-a"], { labels: italian });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const internal = control as any;
    const menu: HTMLElement = internal.createContextMenu();
    expect(menu.textContent).toContain("Rinomina");
    expect(menu.textContent).toContain("Zoom to Layer");
  });

  it("keeps a control disabled when its translated reason is empty", () => {
    const { control } = mount(["user-a"], { labels: italian });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const internal = control as any;
    const group = document.createElement("div");
    const input = document.createElement("input");
    group.appendChild(input);
    internal.setControlUnavailableReason(group, "");
    expect(group.dataset.unavailableReason).toBe("");
    expect(group.classList.contains("style-control-group-disabled")).toBe(true);
    expect(input.disabled).toBe(true);
    internal.setControlUnavailableReason(group, null);
    expect(group.dataset.unavailableReason).toBeUndefined();

    const confirmHost = document.createElement("div");
    // jsdom has no scrollIntoView, which the confirmation calls.
    Element.prototype.scrollIntoView ??= () => {};
    document.body.appendChild(confirmHost);
    internal.showRemoveConfirmation(confirmHost, () => {});
    const confirm = confirmHost.querySelector(".layer-control-remove-confirm")!;
    expect(
      confirm.querySelector(".layer-control-remove-confirm-message span")
        ?.textContent,
    ).toBe("Rimuovere questo livello?");
    expect(
      Array.from(confirm.querySelectorAll("button")).map((b) => b.textContent),
    ).toEqual(["Cancel", "Remove"]);
  });

  it("translates the type badges of the Background Layers panel", () => {
    const badges = (options: Options) => {
      const { control, container } = mount(["water", "user-a"], {
        basemapLayerIds: ["water"],
        ...options,
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (control as any).openBackgroundLegend();
      return Array.from(
        container.querySelectorAll(".background-legend-layer-type"),
      ).map((el) => el.textContent);
    };
    expect(badges({})).toEqual(["fill"]);
    expect(
      badges({ labels: { layerTypeBadges: { fill: "riempimento" } } }),
    ).toEqual(["riempimento"]);
  });

  it("uses translated style property names, falling back to English", () => {
    const { control } = mount(["user-a"], { labels: italian });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const internal = control as any;
    expect(internal.styleLabel("fill-color", "Fill Color")).toBe(
      "Colore di riempimento",
    );
    expect(internal.styleLabel("fill-opacity", "Fill Opacity")).toBe(
      "Fill Opacity",
    );
  });
});
