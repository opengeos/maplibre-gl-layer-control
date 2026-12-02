# Examples

This folder contains examples for using `maplibre-gl-layer-control`.

Development examples use MapLibre GL JS 6.13.0 with named ESM imports and Vite's
bundled worker URL. Run them through Vite, not by opening the HTML as `file://`.

## Installation

```bash
npm install maplibre-gl-layer-control maplibre-gl
```

## Available Examples

| Example | Description |
|---------|-------------|
| [npm-example](./npm-example) | Standalone npm project - copy this to start your own project |
| [cdn](./cdn) | Browser-only example using CDN (no build step required) |
| [basic](./basic) | Simple development example |
| [full-demo](./full-demo) | Fill, line, circle and raster layers, regular and SDF-tinted fill patterns, and nested folders |
| [categorized-legend](./categorized-legend) | Match fill and case line legends with live category/plain-color switches |
| [dynamic-layers](./dynamic-layers) | Auto-detect layers added before or after control |
| [background-legend](./background-legend) | Control individual background layer visibility |
| [translated-labels](./translated-labels) | The whole interface in Italian with the `labels` option |
| [pattern-fill](./pattern-fill) | Raster and SDF fill patterns with the style-editor pattern picker and a tint button |
| [react](./react) | React integration example |

## Quick Start with npm

The easiest way to get started is to copy the [npm-example](./npm-example) folder:

```bash
cp -r examples/npm-example my-project
cd my-project
npm install
npm run dev
```

## Basic Usage (Vanilla JavaScript)

See [basic/](./basic) for a simple example.

```javascript
import * as maplibregl from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { LayerControl } from 'maplibre-gl-layer-control';
import 'maplibre-gl/dist/maplibre-gl.css';
import 'maplibre-gl-layer-control/style.css';

maplibregl.setWorkerUrl(workerUrl);

const map = new maplibregl.Map({
  container: 'map',
  style: 'https://demotiles.maplibre.org/style.json',
  center: [0, 0],
  zoom: 2
});

map.on('load', () => {
  // Option 1: Auto-detect all layers
  const layerControl = new LayerControl({
    collapsed: false
  });

  // Option 2: Control specific layers only
  // const layerControl = new LayerControl({
  //   layers: ['my-layer-1', 'my-layer-2']
  // });

  map.addControl(layerControl, 'top-right');
});
```

### Full Demo

See [full-demo/](./full-demo) for a comprehensive example with fill, line, circle and raster layers, regular and SDF-tinted `fill-pattern` previews, and populated nested folders (custom-layer adapter groups) whose visibility and opacity drive the map layers.

See [categorized-legend/](./categorized-legend) for a runnable match/case legend demo with live color switches.

### Categorized Legend

Open [categorized-legend/](./categorized-legend) for a runnable example with local GeoJSON and no external basemap or tile service. Expand **Land Use** for match categories (`park`, grouped `residential, commercial`, and `Other`), or **Roads** for case conditions (`kind = highway`, `lanes > 2`, and `Other`).

Use the selectors to change category colors or switch to plain colors. Open the **Landmarks** style editor first to see that it stays open during legend updates. Expanded legends stay expanded when their category colors change. Switching to a plain color removes the categorized icon and chevron; switching back restores the legend and its saved expansion state.

### React Integration

See [react/](./react) for React component usage.

```tsx
import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { Map as MapLibreMap } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { LayerControlReact } from 'maplibre-gl-layer-control/react';
import 'maplibre-gl/dist/maplibre-gl.css';
import 'maplibre-gl-layer-control/style.css';

maplibregl.setWorkerUrl(workerUrl);

export default function App() {
  const mapContainer = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapLibreMap | null>(null);

  useEffect(() => {
    if (!mapContainer.current) return;

    const newMap = new maplibregl.Map({
      container: mapContainer.current,
      style: 'https://demotiles.maplibre.org/style.json',
      center: [0, 0],
      zoom: 2
    });

    newMap.on('load', () => setMap(newMap));

    return () => newMap.remove();
  }, []);

  return (
    <div style={{ width: '100%', height: '100vh' }}>
      <div ref={mapContainer} style={{ width: '100%', height: '100%' }} />
      {map && (
        <LayerControlReact
          map={map}
          position="top-right"
          collapsed={false}
        />
      )}
    </div>
  );
}
```

### CDN Usage (No Build Step)

See [cdn/](./cdn) for using the library directly in the browser without a build step.

## Running Examples Locally

To run these examples in development mode:

```bash
# From the repository root
npm install
npm run dev

# Then open http://localhost:5173/examples/basic/
# or http://localhost:5173/examples/full-demo/
# or http://localhost:5173/examples/pattern-fill/
# or http://localhost:5173/examples/categorized-legend/
# or http://localhost:5173/examples/react/
```
