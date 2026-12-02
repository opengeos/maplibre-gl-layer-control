# maplibre-gl-layer-control

[![npm version](https://img.shields.io/npm/v/maplibre-gl-layer-control.svg)](https://www.npmjs.com/package/maplibre-gl-layer-control)
[![npm downloads](https://img.shields.io/npm/dm/maplibre-gl-layer-control.svg)](https://www.npmjs.com/package/maplibre-gl-layer-control)
[![license](https://img.shields.io/npm/l/maplibre-gl-layer-control.svg)](https://github.com/opengeos/maplibre-gl-layer-control/blob/main/LICENSE)
[![Open in CodeSandbox](https://img.shields.io/badge/Open%20in-CodeSandbox-blue?logo=codesandbox)](https://codesandbox.io/p/github/opengeos/maplibre-gl-layer-control)
[![Open in StackBlitz](https://img.shields.io/badge/Open%20in-StackBlitz-blue?logo=stackblitz)](https://stackblitz.com/github/opengeos/maplibre-gl-layer-control)

**[Live demo / Showcase](https://opengeos.org/maplibre-gl-layer-control/)** — open the Full Demo for pattern fills, nested folders, and interactive layer styling.

A comprehensive layer control for MapLibre GL with advanced styling capabilities. Built with TypeScript and React, providing both vanilla JavaScript and React integration options.

## Features

- ✅ **Auto-detection** - Automatically detects layer properties (opacity, visibility) and generates friendly names
- ✅ **Layer visibility toggle** - Checkbox control for each layer
- ✅ **Layer opacity control** - Smooth opacity slider with type-aware property mapping; **double-click the slider to type an exact percentage (0-100%)**
- ✅ **Layer symbols** - Visual type indicators (colored shapes) next to layer names, auto-detected from layer paint properties
- ✅ **Resizable panel** - **Drag either edge of the panel to resize it**; double-click an edge to reset to the default width. The panel also grows to fill the available height so long layer lists only scroll once they exceed the map.
- ✅ **Advanced style editor** - Per-layer-type styling controls:
  - **Fill layers**: color, opacity, outline-color, [pattern picker](#fill-pattern-editor) (sprite/`addImage()` images, SDF-tinted by color)
  - **Line layers**: color, width, opacity, blur
  - **Circle layers**: color, radius, opacity, stroke color, stroke width
  - **Symbol layers**: text-color, text-opacity, icon-opacity
  - **Raster layers**: opacity, brightness, saturation, contrast, hue-rotate
  - **Exact numeric entry**: Click a displayed numeric value (or focus it and press Enter/Space) to enter an exact value without removing the slider. Enter or leaving the input applies; Escape cancels. Values are clamped to the control's range and rounded to its displayed decimal precision, rather than snapped to the slider's coarse increment.
- ✅ **Dynamic layer detection** - Automatically detect and manage new layers
- ✅ **Background layer grouping** - Control all basemap layers as one group
- ✅ **Background layer legend** - Gear icon to toggle individual background layer visibility
- ✅ **Saved configurations** - Save the current basemap element visibility as a named preset and re-apply it with one click; presets persist across sessions and projects via `localStorage`
- ✅ **Accessibility** - Full ARIA support and keyboard navigation
- ✅ **TypeScript** - Full type safety and IntelliSense support
- ✅ **React integration** - Optional React components and hooks
- ✅ **Custom layer adapters** - Integrate non-MapLibre layers (deck.gl, Zarr, etc.)
- ✅ **Layer groups** - Nest an adapter's layers in collapsible, nestable folders with their own visibility checkbox and opacity slider

### Pattern-fill previews

Fill-layer symbols and background-legend symbols display `fill-pattern` images
from the map's sprite or `map.addImage()`. Regular images retain their colours
and transparency. Images registered with `{ sdf: true }` are decoded from their
alpha distance field and tinted with the preview's `fill-color` (black when
unspecified), rather than shown as raw distance-field pixels.

The preview respects image `pixelRatio` and scales large tiles down to keep the
repeating motif visible. Paint changes and newly loaded images refresh existing
symbols. `map.updateImage()` changes appear on the next map `idle` event; call
`map.triggerRepaint()` if no render is pending. Missing images retain the solid
fill preview until the image becomes available.

For expressions, the preview uses the first available literal image output; it
does not evaluate feature-dependent image names. MapLibre GL JS 6.8.0 and later
colour SDF fill patterns on the map with `fill-color`; this package supports
`maplibre-gl >= 3`, and older renderers may show raw SDF pixels even when the
control displays a tinted preview.

#### Fill pattern editor

The fill style editor's **Fill Pattern** list shows each image from
`map.listImages()` (style sprite and `map.addImage()`) with its ID, a preview,
and an `SDF` badge when applicable. The current value is shown above the list.
**None (solid fill)** clears `fill-pattern`; selecting an image applies it
immediately and calls
`onLayerStyleChange(layerId, 'fill-pattern', idOrUndefined)`.

For grouped editors, differing pattern values appear as **Multiple patterns**;
choosing an option updates every layer in the group. Fill Color is disabled if
any grouped layer uses a loaded non-SDF image.

SDF images are recoloured through that layer's Fill Color; sprite pixels are
never modified, so layers sharing an image can use separate colours. MapLibre
GL JS 6.8.0 or later is required to render the tinted SDF pattern on the map.
Non-SDF images keep their own colours. Fill Color is disabled while one is
selected, and the existing `fill-color` value is left unchanged; it is
available again for SDF patterns and solid fills.
Data-driven `fill-pattern` expressions remain untouched until an option is
selected. An unavailable current image appears as `(not loaded)` and remains
unchanged until another option is selected.

The list reflects images loaded when the editor opens. Call
`refreshStyleEditor()` after loading images to refresh an open editor. **Reset
Style** restores the original pattern, including removing a pattern added to a
layer that had none.

## Installation

```bash
npm install maplibre-gl-layer-control
```

The development setup and examples use MapLibre GL JS 6.13.0. Version 6 uses
named ESM exports. Vite apps must configure the worker with `?worker&url`, as
shown below; direct CDN module imports auto-detect it. See the
[v5-to-v6 migration guide](https://maplibre.org/maplibre-gl-js/docs/guides/v5-to-v6-migration-guide/).

## Quick Start

### Vanilla JavaScript

```typescript
import * as maplibregl from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { LayerControl } from 'maplibre-gl-layer-control';
import 'maplibre-gl-layer-control/style.css';

maplibregl.setWorkerUrl(workerUrl);

const map = new maplibregl.Map({
  container: 'map',
  style: 'https://demotiles.maplibre.org/style.json',
  center: [0, 0],
  zoom: 2
});

map.on('load', () => {
  // Add your custom layers
  map.addLayer({
    id: 'my-layer',
    type: 'fill',
    source: 'my-source',
    paint: {
      'fill-color': '#088',
      'fill-opacity': 0.5
    }
  });

  // Create layer control with auto-detection
  // Option 1: Specify which layers to control (recommended for most use cases)
  // - Shows specified layers with auto-detected opacity, visibility, and friendly names
  // - Groups all other layers as "Background"
  const layerControl = new LayerControl({
    collapsed: false,
    layers: ['my-layer'], // LayerControl auto-detects opacity, visibility, and generates friendly names
    panelWidth: 340,
    panelMinWidth: 240,
    panelMaxWidth: 960
  });

  // Option 2: Auto-detect with basemapStyleUrl (recommended for reliable basemap detection)
  // - Fetches the basemap style to identify basemap layers
  // - All basemap layers are grouped under "Background"
  // - User-added layers are shown individually
  // const BASEMAP_STYLE = 'https://demotiles.maplibre.org/style.json';
  // const layerControl = new LayerControl({
  //   collapsed: false,
  //   basemapStyleUrl: BASEMAP_STYLE
  // });

  // Option 3: Show ALL layers individually (no layers parameter)
  // - Auto-detects ALL layers from the map
  // - Generates friendly names from layer IDs (e.g., 'countries-layer' → 'Countries Layer')
  // const layerControl = new LayerControl({
  //   collapsed: false,
  //   panelWidth: 340,
  //   panelMinWidth: 240,
  //   panelMaxWidth: 960
  // });

  // Option 4: Manually specify layer states (for full control over names)
  // const layerControl = new LayerControl({
  //   collapsed: false,
  //   layerStates: {
  //     'my-layer': {
  //       visible: true,
  //       opacity: 0.5,
  //       name: 'My Custom Layer Name'
  //     }
  //   }
  // });

  map.addControl(layerControl, 'top-right');
});
```

### React

```typescript
import { useState, useEffect } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { Map as MapLibreMap } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { LayerControlReact } from 'maplibre-gl-layer-control/react';
import 'maplibre-gl/dist/maplibre-gl.css';
import 'maplibre-gl-layer-control/style.css';

maplibregl.setWorkerUrl(workerUrl);

function MapComponent() {
  const [map, setMap] = useState<MapLibreMap | null>(null);

  useEffect(() => {
    const newMap = new maplibregl.Map({
      container: 'map',
      style: 'https://demotiles.maplibre.org/style.json',
      center: [0, 0],
      zoom: 2
    });

    newMap.on('load', () => {
      // Add your custom layers here
      setMap(newMap);
    });

    return () => newMap.remove();
  }, []);

  return (
    <div>
      <div id="map" style={{ width: '100%', height: '600px' }} />
      {map && (
        <LayerControlReact
          map={map}
          position="top-right"
          layers={['my-layer']}
          collapsed={false}
        />
      )}
    </div>
  );
}
```

## API

### LayerControl Options

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `collapsed` | `boolean` | `true` | Start with panel collapsed |
| `layers` | `string[]` | `undefined` | Layer IDs to control (auto-detects all if omitted) |
| `layerStates` | `Record<string, LayerState>` | `undefined` | Manual layer state configuration |
| `panelWidth` | `number` | `350` | Initial panel width in pixels |
| `panelMinWidth` | `number` | `240` | Minimum panel width |
| `panelMaxWidth` | `number` | `960` | Maximum panel width |
| `panelMaxHeight` | `number` | `undefined` | Maximum panel height in pixels. Omit to fill the available vertical space (scrollable only when the layer list is taller than the map) |
| `showStyleEditor` | `boolean` | `true` | Show gear icon for style editor |
| `showAllStyleProperties` | `boolean` | `false` | Show every style control the editor supports for a layer's type (e.g. fill opacity and outline color, line opacity/blur, circle stroke, symbol text/icon opacity), even when the layer style does not set that property. Unset properties show their effective value (style-spec default, or the inherited value: `fill-outline-color` follows `fill-color`). Opening the editor never writes to the map style; a property is set only when you edit its control, and Reset Style unsets it again. Controls that cannot take effect (outline color with `fill-antialias: false` or a fill pattern, line color with a line pattern, text properties without `text-field`, icon opacity without `icon-image`) or whose value is an expression stay visible but disabled with an explanation; expressions are never replaced. Applies to custom-layer adapters' native sublayers too. When `false`, controls for optional properties appear only once the layer sets them |
| `showOpacitySlider` | `boolean` | `true` | Show opacity slider for layers |
| `showLayerSymbol` | `boolean` | `true` | Show layer type symbols (colored icons) next to layer names |
| `excludeDrawnLayers` | `boolean` | `true` | Exclude layers from drawing libraries (Geoman, Mapbox GL Draw, etc.) |
| `excludeLayers` | `string[]` | `undefined` | Array of wildcard patterns to exclude layers by name (e.g., `['*-temp-*', 'debug-*']`) |
| `customLayerAdapters` | `CustomLayerAdapter[]` | `undefined` | Adapters for non-MapLibre layers (deck.gl, Zarr, etc.) |
| `basemapStyleUrl` | `string` | `undefined` | URL of basemap style JSON for reliable layer detection (see below) |
| `basemapLayerIds` | `string[]` | `undefined` | Basemap layer IDs, when you already know them; takes precedence over `basemapStyleUrl`, and an empty array means "no basemap layers" (see below) |
| `enableContextMenu` | `boolean` | `true` | Enable the right-click context menu on layers (Rename, Zoom to Layer, Move Up/Down/to Top/to Bottom, Remove Layer) |
| `enableDragAndDrop` | `boolean` | `true` | Enable drag-and-drop reordering of layers in the panel |
| `onLayerRename` | `(layerId: string, oldName: string, newName: string) => void` | `undefined` | Called when a layer is renamed through the context menu |
| `onLayerReorder` | `(layerOrder: string[]) => void` | `undefined` | Called when layers are reordered, via drag-and-drop or the context-menu move actions; receives the new layer ID order |
| `onLayerRemove` | `(layerId: string) => void` | `undefined` | Called when a layer is removed from the map through the context menu or the style editor's **Remove Layer** button |
| `enableBackgroundPresets` | `boolean` | `true` | Show the "Saved configurations" controls in the Background Layers panel |
| `backgroundPresetStorageKey` | `string` | `'maplibre-layer-control:background-presets'` | `localStorage` key under which background visibility presets are stored |
| `onBackgroundPresetsChange` | `(presets: BackgroundPresets) => void` | `undefined` | Called whenever the saved preset set changes (created or deleted); applying a preset does not change the set, so it does not fire |
| `onBackgroundVisibilityChange` | `(visible: boolean) => void` | `undefined` | Called when the Background (basemap) group is toggled via the checkbox; mirror it into your own store to keep external basemap UI in sync |
| `onBackgroundOpacityChange` | `(opacity: number) => void` | `undefined` | Called when the Background (basemap) group opacity slider changes; mirror it into your own store to keep external basemap UI in sync |
| `labels` | `Partial<LayerControlLabels>` | English strings | Replacement texts for the control's interface, to translate it. See [Translating the interface](#translating-the-interface) |

### LayerState

```typescript
interface LayerState {
  visible: boolean;    // Layer visibility
  opacity: number;     // Opacity (0-1)
  name?: string;       // Display name (auto-generated if omitted)
}
```

### Basemap Style URL Detection

When using auto-detection (without specifying `layers`), the control needs to distinguish between basemap layers and user-added layers. By default, it uses heuristics based on source detection, which may not always be reliable.

For **reliable detection**, provide the `basemapStyleUrl` option with the same URL used for the map's style:

```typescript
const BASEMAP_STYLE_URL = 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json';

const map = new maplibregl.Map({
  container: 'map',
  style: BASEMAP_STYLE_URL,
  center: [0, 0],
  zoom: 2
});

map.on('load', () => {
  // Add your custom layers
  map.addLayer({
    id: 'my-custom-layer',
    type: 'fill',
    source: 'my-source',
    paint: { 'fill-color': '#088' }
  });

  // Create layer control with basemapStyleUrl for reliable detection
  const layerControl = new LayerControl({
    collapsed: false,
    basemapStyleUrl: BASEMAP_STYLE_URL  // All layers from this URL go to "Background"
  });

  map.addControl(layerControl, 'top-right');
});
```

When `basemapStyleUrl` is provided:
- The control fetches the style JSON and extracts all layer IDs
- Layers that exist in the basemap style are grouped under "Background"
- All other layers (user-added) are shown individually in the control
- New layers added later are automatically detected as user layers

### Explicit basemap layer IDs

When the application already knows which layers are the basemap (for example, a style built in code with no URL to fetch), pass them directly. Nothing is fetched, and an empty array is honoured as "no basemap layers" instead of falling back to the heuristics below:

```javascript
const layerControl = new LayerControl({
  basemapLayerIds: map.getStyle().layers.map((layer) => layer.id),
});
```

### Automatic Detection Without basemapStyleUrl

Even without `basemapStyleUrl`, the control uses source-based heuristics to detect user-added layers. Custom MapLibre layers (using `map.addLayer()`) are automatically detected whether they are added **before** or **after** the layer control - no custom adapter is needed for standard MapLibre layer types!

```typescript
map.on('load', () => {
  // Add custom layers BEFORE the control - they will be detected
  map.addSource('my-source', { type: 'geojson', data: myGeoJson });
  map.addLayer({ id: 'my-layer', type: 'fill', source: 'my-source', ... });

  // Add the control - it detects existing custom layers
  const layerControl = new LayerControl({ collapsed: false });
  map.addControl(layerControl, 'top-right');

  // Add more layers AFTER the control - they will also be detected automatically
  map.addLayer({ id: 'another-layer', type: 'circle', source: 'another-source', ... });
});
```

## Examples

See the [examples](./examples) folder for complete working examples:

- **[basic](./examples/basic)** - Simple vanilla JavaScript example
- **[full-demo](./examples/full-demo)** - Full demo with fill, line, circle and raster layers, regular and SDF-tinted `fill-pattern` previews, nested layer folders through the custom-layer adapter, and `basemapStyleUrl` for reliable basemap detection
- **[categorized-legend](./examples/categorized-legend)** - Match fill and case line legends with live category/plain-color switching and local GeoJSON
- **[dynamic-layers](./examples/dynamic-layers)** - Auto-detect layers added before or after control
- **[background-legend](./examples/background-legend)** - Background layer visibility control
- **[translated-labels](./examples/translated-labels)** - The whole interface in Italian with the `labels` option
- **[react](./examples/react)** - React integration example
- **[cdn](./examples/cdn)** - Browser-only example using CDN (no build step required)

### Layer Symbols

The layer control displays visual symbols (colored icons) next to each layer name to indicate the layer type. Symbols are automatically generated based on the layer's type and paint properties:

| Layer Type | Symbol |
|------------|--------|
| `fill` | Colored rectangle with border |
| `line` | Horizontal line |
| `circle` | Colored circle |
| `symbol` | Marker/pin icon |
| `raster` | Gradient rectangle |
| `heatmap` | Orange-red gradient |
| `hillshade` | Gray gradient |
| `fill-extrusion` | 3D rectangle |
| `background` | Rectangle with inner border |
| Background group | Stacked layers icon |

The symbol color is automatically extracted from the layer's paint properties (e.g., `fill-color`, `line-color`, `circle-color`). Standard CSS color strings are supported, including names, hex, RGB(A), and HSL(A); previews use six-digit RGB and ignore alpha. For `case`, `match`, and `interpolate` expressions, only result/output literals are inspected. The public `normalizeColor()` utility returns `null` for invalid values; invalid candidates are skipped, and a neutral gray is used when no color can be determined.

Line previews reflect `line-dasharray`, scaled to fit the swatch. Circle previews use `circle-stroke-color` for the border; setting `circle-stroke-width` to `0` removes the border.

Top-level `match` and `case` color expressions on fill, line, circle, symbol, and fill-extrusion layers show a fixed four-color categorized icon instead of a single-color preview. The icon identifies the renderer, not the actual layer colors. Use the chevron beside the layer name to expand its initially collapsed category legend; each entry uses the layer's geometry swatch, and the fallback appears last as **Other**. Expansion is retained when layer rows are rebuilt.

Match labels list their values (grouped values are comma-separated). Case labels summarize simple comparisons and property-presence checks; complex conditions use JSON. Labels are limited to 40 characters, with full text in tooltips. Category colors accept hex and RGB(A) string literals; named colors, HSL(A), and nested output expressions use neutral gray. Only top-level `match`/`case` is categorized: `interpolate` and `step` retain their existing first-color behavior. Patterned fills, custom layers, and Background legends are unchanged. Setting `showLayerSymbol: false` also hides category toggles and legends.

Paint changes refresh category legends in place without closing an open style editor. Switching a categorized expression to a plain color removes its chevron and restores the normal geometry symbol.

For custom integrations, `getLayerColorCategories(map, layerId, layerType)` returns `{ property, categories }` or `null`, where each `ColorCategory` has `label`, normalized hex `color` (or `null`), and full `title`. `createCategorizedSymbolSVG(size = 16)` returns the fixed indicator SVG. Both helpers and the `ColorCategory` / `ColorCategories` types are exported from the package.

To disable layer symbols:

```typescript
const layerControl = new LayerControl({
  showLayerSymbol: false
});
```

### Background Layer Legend

When using the `layers` option to specify specific layers, all other layers are grouped under a "Background" entry. The Background layer includes a **gear icon** that opens a detailed legend panel showing:

- Individual visibility toggles for each background layer
- Layer type indicators (fill, line, symbol, etc.)
- Quick "Show All" / "Hide All" buttons
- **"Only rendered" filter** - Shows only layers that are currently rendered in the map viewport
- Indeterminate checkbox state when some layers are hidden
- **Saved configurations** - Save the current set of visibility toggles as a named preset and re-apply it later with one click

This allows fine-grained control over which basemap layers are visible while maintaining a simplified layer control interface.

#### Saved configurations (presets)

The Background Layers panel includes a **Saved configurations** section that lets users save the current basemap element visibility as a named preset and re-apply it with a single click. Presets are stored in `localStorage`, so they persist across page reloads and apply to any project that uses the same basemap layers. Toggle the UI off with `enableBackgroundPresets: false`, or change the storage location with `backgroundPresetStorageKey`.

The same functionality is available programmatically:

```javascript
// Capture the current basemap element visibility
const visibility = layerControl.getBackgroundLayerVisibility();
// → { 'water': true, 'road-primary': false, ... }

// Apply a configuration (only layers present in the style are affected)
layerControl.applyBackgroundLayerVisibility(visibility);

// Named presets (persisted to localStorage)
layerControl.saveBackgroundPreset('Minimal');   // save current visibility
layerControl.getBackgroundPresets();            // → { Minimal: { ... } }
layerControl.applyBackgroundPreset('Minimal');  // → true if it existed
layerControl.deleteBackgroundPreset('Minimal');
```

### Translating the interface

Every text the control shows (buttons, tooltips, ARIA labels, messages, the style editor and the context menu) can be replaced with the `labels` option. Pass only the strings you want to change; the rest keep their English defaults, so existing apps see no difference.

```javascript
const layerControl = new LayerControl({
  labels: {
    panelTitle: 'Livelli',
    showAll: 'Mostra tutti',
    hideAll: 'Nascondi tutti',
    background: 'Sfondo',
    // Strings that contain a value are functions
    opacityTitle: (percent) => `Opacità: ${percent}%`,
    // Style editor property names, keyed by MapLibre paint property
    styleProperties: { 'fill-color': 'Colore di riempimento' },
  },
});
```

- The full list of keys, with their English text, is the `LayerControlLabels` type; `DEFAULT_LABELS` is exported too.
- `background` changes only the displayed name of the Background row: its ID in `layerStates` stays `"Background"`.
- `layerTypeNames`, `layerTypeBadges` (the type tags in the Background Layers panel) and `styleProperties` are merged entry by entry, so you can override a single layer type or property.
- The [translated-labels](./examples/translated-labels) example has a complete Italian translation (`labels-it.ts`).

### Custom Layer Adapters

The layer control supports non-MapLibre layers (such as deck.gl or Zarr layers) through the Custom Layer Adapter interface. This allows you to integrate any custom layer type with the layer control's visibility toggle, opacity slider, and layer list.

#### CustomLayerAdapter Interface

```typescript
interface CustomLayerAdapter {
  /** Unique type identifier for this adapter (e.g., 'cog', 'zarr', 'deck') */
  type: string;

  /** Get all layer IDs managed by this adapter */
  getLayerIds(): string[];

  /** Get the current state of a layer */
  getLayerState(layerId: string): LayerState | null;

  /** Set layer visibility */
  setVisibility(layerId: string, visible: boolean): void;

  /** Set layer opacity (0-1) */
  setOpacity(layerId: string, opacity: number): void;

  /** Get display name for a layer */
  getName(layerId: string): string;

  /** Get layer symbol type for UI display (optional) */
  getSymbolType?(layerId: string): string;

  /**
   * Subscribe to layer changes (add/remove).
   * Returns an unsubscribe function.
   */
  onLayerChange?(callback: (event: 'add' | 'remove', layerId: string) => void): () => void;
}
```

#### Implementing a Custom Adapter

Here's an example of implementing an adapter for deck.gl layers:

```typescript
import type { CustomLayerAdapter, LayerState } from 'maplibre-gl-layer-control';
import type { MapboxOverlay } from '@deck.gl/mapbox';

class DeckLayerAdapter implements CustomLayerAdapter {
  readonly type = 'deck';

  private deckOverlay: MapboxOverlay;
  private deckLayers: Map<string, any>;
  private changeCallbacks: Array<(event: 'add' | 'remove', layerId: string) => void> = [];

  constructor(deckOverlay: MapboxOverlay, deckLayers: Map<string, any>) {
    this.deckOverlay = deckOverlay;
    this.deckLayers = deckLayers;
  }

  getLayerIds(): string[] {
    return Array.from(this.deckLayers.keys());
  }

  getLayerState(layerId: string): LayerState | null {
    const layer = this.deckLayers.get(layerId);
    if (!layer?.props) return null;

    return {
      visible: layer.props.visible !== false,
      opacity: layer.props.opacity ?? 1,
      name: this.getName(layerId),
    };
  }

  setVisibility(layerId: string, visible: boolean): void {
    const layer = this.deckLayers.get(layerId);
    if (!layer?.clone) return;

    // deck.gl layers are immutable; clone with new props
    const updatedLayer = layer.clone({ visible });
    this.deckLayers.set(layerId, updatedLayer);
    this.updateOverlay();
  }

  setOpacity(layerId: string, opacity: number): void {
    const layer = this.deckLayers.get(layerId);
    if (!layer?.clone) return;

    const updatedLayer = layer.clone({ opacity });
    this.deckLayers.set(layerId, updatedLayer);
    this.updateOverlay();
  }

  getName(layerId: string): string {
    return layerId.replace(/[-_]/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
  }

  getSymbolType(): string {
    return 'raster'; // Use raster symbol for deck.gl layers
  }

  onLayerChange(callback: (event: 'add' | 'remove', layerId: string) => void): () => void {
    this.changeCallbacks.push(callback);
    return () => {
      const idx = this.changeCallbacks.indexOf(callback);
      if (idx >= 0) this.changeCallbacks.splice(idx, 1);
    };
  }

  // Call this when layers are added/removed
  notifyLayerAdded(layerId: string): void {
    this.changeCallbacks.forEach(cb => cb('add', layerId));
  }

  notifyLayerRemoved(layerId: string): void {
    this.changeCallbacks.forEach(cb => cb('remove', layerId));
  }

  private updateOverlay(): void {
    this.deckOverlay.setProps({ layers: Array.from(this.deckLayers.values()) });
  }
}
```

#### Using Custom Adapters

Pass your custom adapters to the `customLayerAdapters` option:

```typescript
import { LayerControl } from 'maplibre-gl-layer-control';

// Create your custom adapter
const deckAdapter = new DeckLayerAdapter(deckOverlay, deckLayers);

// Create the layer control with the adapter
const layerControl = new LayerControl({
  collapsed: false,
  customLayerAdapters: [deckAdapter]
});

map.addControl(layerControl, 'top-right');

// When you add a new deck.gl layer, notify the adapter
deckLayers.set('my-deck-layer', myDeckLayer);
deckAdapter.notifyLayerAdded('my-deck-layer');
```

#### Layer Groups

See the [Full Demo](https://opengeos.org/maplibre-gl-layer-control/examples/full-demo/index.html) (`examples/full-demo/main.ts`) for a working adapter with two-level folders whose visibility and opacity are combined with each layer's own and applied to the map.

An adapter can organize its layers into collapsible folders by implementing the optional group methods. The panel then nests each layer under its group, nested groups included, and gives every group a collapse toggle, a visibility checkbox, and an opacity slider.

```typescript
interface LayerGroupState {
  id: string;
  name: string;
  parentId?: string; // enclosing group; omit for a top-level group
  visible: boolean;
  opacity: number; // 0-1
  collapsed: boolean;
}

interface CustomLayerAdapter {
  // ...the methods above, plus:
  getGroups?(): LayerGroupState[];
  getLayerGroupId?(layerId: string): string | undefined;
  setGroupVisibility?(groupId: string, visible: boolean): void;
  setGroupOpacity?(groupId: string, opacity: number): void;
  setGroupCollapsed?(groupId: string, collapsed: boolean): void;
}
```

- A group's `visible` and `opacity` are its own settings. The control shows and edits them, but it never folds them into the layer rows or applies them to the map: hiding or fading a group's layers is the adapter's job (for example, by ANDing the group's visibility into each child's).
- A group renders at the position of its top-most layer. Groups with no layers, directly or through a nested group, are not shown.
- Drag-and-drop and the context-menu moves keep a layer inside its own group, where a nested group counts as one block (a layer moves past it whole). Groups themselves cannot be dragged.
- **Show All** / **Hide All** also show or hide every group.
- When groups change outside the control, call `layerControl.refreshGroups()`. It rebuilds the panel when a group was added, removed, or re-parented, or a layer changed group, and otherwise updates the group rows in place.

### Driving the panel from outside

Applications that keep layer state in their own store (and drive the map from it) can mirror that state into the panel without rebuilding it:

| Method | Description |
|--------|-------------|
| `setLayerState(layerId, { visible?, opacity?, name? })` | Update a row's checkbox, opacity slider and name in place, without touching the map or firing callbacks. Only listed layers are updated, except that `"Background"` adds the Background row when there is none (a style whose basemap lives in style imports). Calls made before the control has listed the map's layers (while a `basemapStyleUrl` fetch is in flight) are queued and applied once it has. Returns `false` before the control is added to a map or for a layer it does not list. |
| `setLayerOrder(layerIds)` | Set the panel order (top first) for layers with nothing on the map to sort them by, then redraw the rows. Use it to put the panel back after refusing a drag or context-menu move reported through `onLayerReorder`. A hidden custom layer whose adapter has other layers on the map keeps its slot beside them in the adapter's list. |
| `isCollapsed()` / `expand()` / `collapse()` | Read or change whether the panel is open, for example to remount a control in the state the user left it. |

#### Limitations

- **Style Editor**: The style editor (gear icon) is not available for custom layers since they don't use MapLibre's paint properties. Clicking the gear icon will show an info panel explaining this.
- **Opacity Support**: Some layer types (like deck.gl's COGLayer) may not support dynamic opacity changes due to underlying library limitations. In these cases, the opacity slider will have no effect.

## Development

```bash
# Install dependencies
npm install

# Run development server
npm run dev

# Run tests
npm test

# Build for production
npm run build
```

## Docker

The examples can be run using Docker. The image is automatically built and published to GitHub Container Registry.

### Pull and Run

```bash
# Pull the latest image
docker pull ghcr.io/opengeos/maplibre-gl-layer-control:latest

# Run the container
docker run -p 8080:80 ghcr.io/opengeos/maplibre-gl-layer-control:latest
```

Then open http://localhost:8080/maplibre-gl-layer-control/ in your browser to view the examples.

### Build Locally

```bash
# Build the image
docker build -t maplibre-gl-layer-control .

# Run the container
docker run -p 8080:80 maplibre-gl-layer-control
```

### Available Tags

| Tag | Description |
|-----|-------------|
| `latest` | Latest release |
| `x.y.z` | Specific version (e.g., `1.0.0`) |
| `x.y` | Minor version (e.g., `1.0`) |


## License

MIT © Qiusheng Wu

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.
