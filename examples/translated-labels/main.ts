import * as maplibregl from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { LayerControl } from '../../src/index';
import { labelsIt } from './labels-it';
import '../../src/index.css';
import 'maplibre-gl/dist/maplibre-gl.css';

maplibregl.setWorkerUrl(workerUrl);

const map = new maplibregl.Map({
  container: 'map',
  style: 'https://demotiles.maplibre.org/style.json',
  center: [12.5, 42],
  zoom: 4
});

map.on('load', () => {
  // One user layer, so the panel shows it next to the "Sfondo" (Background) row
  map.addSource('area', {
    type: 'geojson',
    data: {
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'Polygon',
        coordinates: [[[10, 41], [15, 41], [15, 44], [10, 44], [10, 41]]]
      }
    }
  });
  map.addLayer({
    id: 'area',
    type: 'fill',
    source: 'area',
    paint: { 'fill-color': '#3b82f6', 'fill-opacity': 0.4 }
  });

  const layerControl = new LayerControl({
    collapsed: false,
    layers: ['area'],
    layerStates: {
      area: { visible: true, opacity: 1, name: 'Area di esempio' }
    },
    // Every string of the control's interface in Italian
    labels: labelsIt
  });

  map.addControl(layerControl, 'top-right');
});
