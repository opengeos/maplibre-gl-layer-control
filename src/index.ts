// Import styles
import './lib/styles/layer-control.css';

// Main entry point
export { LayerControl } from './lib/core/LayerControl';
export { CustomLayerRegistry } from './lib/core/CustomLayerRegistry';
export type {
  LayerControlOptions,
  LayerState,
  LayerStates,
  PartialLayerState,
  PartialLayerStates,
  StyleableLayerType,
  PaintProperty,
  StyleControlConfig,
  CustomLayerAdapter,
  LayerGroupState,
  BackgroundLayerVisibility,
  BackgroundPresets,
} from './lib/core/types';
export { DEFAULT_LABELS } from './lib/core/labels';
export type {
  LayerControlLabels,
  LayerControlLabelOverrides,
} from './lib/core/labels';

// Re-export utilities for advanced use cases
export { normalizeColor, rgbToHex } from './lib/utils/colorUtils';
export { getLayerType, getLayerOpacity, setLayerOpacity, isStyleableLayerType } from './lib/utils/layerUtils';
export { formatNumericValue, clamp } from './lib/utils/formatters';
export {
  getLayerColor,
  getLayerColorCategories,
  getLayerColorFromSpec,
  getLayerSymbolStyle,
  getLayerSymbolStyleFromSpec,
  createLayerSymbolSVG,
  createBackgroundGroupSymbolSVG,
  createCategorizedSymbolSVG,
  darkenColor,
} from './lib/utils/symbolUtils';
export type {
  SymbolOptions,
  LayerSymbolStyle,
  FillPatternImage,
  ColorCategory,
  ColorCategories,
} from './lib/utils/symbolUtils';
