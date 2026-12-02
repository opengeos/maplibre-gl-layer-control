/**
 * User-facing strings of the layer control.
 *
 * Every text the control shows (button labels, tooltips, ARIA labels, messages)
 * is read from this object, so an app can translate the control by passing the
 * strings it wants to change in the `labels` option. Strings that contain a
 * value (a layer name, a percentage...) are functions.
 *
 * @example
 * ```ts
 * new LayerControl({
 *   labels: {
 *     panelTitle: 'Livelli',
 *     showAll: 'Mostra tutti',
 *     hideAll: 'Nascondi tutti',
 *     opacityTitle: (percent) => `Opacità: ${percent}%`,
 *   },
 * });
 * ```
 */
export interface LayerControlLabels {
  // Toggle button and panel header
  /** Tooltip and ARIA label of the button that opens the panel. */
  toggleButton: string;
  /** Tooltip of the handle that resizes the panel. */
  resizeHandle: string;
  /** Title at the top of the panel. */
  panelTitle: string;
  showAll: string;
  showAllTitle: string;
  hideAll: string;
  hideAllTitle: string;

  // Layer rows
  /**
   * Name shown for the row that groups the basemap layers. The row keeps the
   * ID "Background" in `layerStates`; only the displayed name changes.
   */
  background: string;
  /** Tooltip of an opacity slider. */
  opacityTitle: (percent: number) => string;
  /** Label of the box to type an exact opacity. */
  opacity: string;
  /** Tooltip of the symbol of a layer group. */
  layerGroup: string;
  expandGroup: string;
  collapseGroup: string;
  expandGroupAriaLabel: (groupName: string) => string;
  collapseGroupAriaLabel: (groupName: string) => string;
  /** Tooltip of a layer symbol. */
  layerType: (type: string) => string;
  /** Tooltip of the symbol of a categorized layer. */
  categorizedBy: (property: string, classCount: number) => string;
  showCategories: string;
  hideCategories: string;
  showCategoriesAriaLabel: (layerName: string) => string;
  hideCategoriesAriaLabel: (layerName: string) => string;
  /** Tooltip of the symbol of the Background row. */
  backgroundSymbol: string;
  /** Tooltip of the drag handle of a layer row. */
  dragToReorder: string;

  // Background layers panel
  backgroundDetails: string;
  backgroundDetailsAriaLabel: string;
  backgroundPanelTitle: string;
  close: string;
  onlyRendered: string;
  noRenderedLayers: string;
  noBackgroundLayers: string;
  savedConfigurations: string;
  selectConfiguration: string;
  noSavedConfigurations: string;
  apply: string;
  applyTitle: string;
  delete: string;
  deleteTitle: string;
  configurationNamePlaceholder: string;
  save: string;
  saveTitle: string;

  // Style editor
  /** Tooltip of the style button of a layer the editor cannot style. */
  layerInfoButton: string;
  layerInfoAriaLabel: (layerId: string) => string;
  editStyleButton: string;
  editStyleAriaLabel: (layerId: string) => string;
  layerInfoTitle: string;
  customLayerInfo: string;
  editStyleTitle: string;
  resetStyle: string;
  removeLayer: string;
  removeLayerTitle: string;
  /** Section headers when a group mixes layer types. */
  layerTypeNames: Record<
    "fill" | "line" | "circle" | "symbol" | "raster",
    string
  >;
  styleControlsNotImplemented: (layerType: string) => string;
  /**
   * Type badges in the Background Layers panel, keyed by MapLibre layer type
   * (for example `line: "Linea"`). Types left out show the type itself.
   */
  layerTypeBadges: Partial<Record<string, string>>;
  /**
   * Names of the style properties in the editor, keyed by MapLibre property
   * (for example `"fill-color": "Colore di riempimento"`). Properties left out
   * keep their English name.
   */
  styleProperties: Partial<Record<string, string>>;
  /** Tooltip of a numeric value that can be typed. */
  editExactValueTitle: (propertyLabel: string) => string;
  editValueAriaLabel: (propertyLabel: string) => string;
  expressionNotEditable: (propertyLabel: string) => string;
  inheritsExpression: (ownerLabel: string) => string;
  outlineNeedsAntialias: string;
  outlineWithFillPattern: string;
  lineColorWithLinePattern: string;
  needsTextField: string;
  needsIconImage: string;

  // Fill patterns
  fillPattern: string;
  fillPatternAriaLabel: string;
  patternCurrentMultiple: string;
  patternCurrentNone: string;
  patternCurrentNotLoaded: (patternName: string) => string;
  patternCurrent: (patternName: string) => string;
  patternCurrentExpression: string;
  /** Option that removes the fill pattern. */
  patternNone: string;
  /** Option for a pattern the style references but has not loaded. */
  patternOptionNotLoaded: (patternName: string) => string;
  noImagesInStyle: string;
  patternMixedNonSdf: string;
  patternMixed: string;
  patternNotLoaded: string;
  patternSdf: string;
  patternOwnColors: string;

  // Context menu and remove confirmation
  rename: string;
  zoomToLayer: string;
  moveUp: string;
  moveToTop: string;
  moveDown: string;
  moveToBottom: string;
  removeLayerConfirm: string;
  cancel: string;
  remove: string;
}

/**
 * What the `labels` option accepts: any subset of `LayerControlLabels`, where
 * `layerTypeNames` may also give only some layer types.
 */
export type LayerControlLabelOverrides = Partial<
  Omit<LayerControlLabels, "layerTypeNames">
> & {
  layerTypeNames?: Partial<LayerControlLabels["layerTypeNames"]>;
};

/**
 * Copy of `obj` without its `undefined` entries, so that a missing key in a
 * locale object never replaces a default.
 */
function withoutUndefined<T extends object>(obj: T | undefined): Partial<T> {
  if (!obj) return {};
  return Object.fromEntries(
    Object.entries(obj).filter(([, value]) => value !== undefined),
  ) as Partial<T>;
}

/** The English strings the control uses when `labels` is not given. */
export const DEFAULT_LABELS: LayerControlLabels = {
  toggleButton: "Layer Control",
  resizeHandle: "Drag to resize panel",
  panelTitle: "Layers",
  showAll: "Show All",
  showAllTitle: "Show all layers",
  hideAll: "Hide All",
  hideAllTitle: "Hide all layers",

  background: "Background",
  opacityTitle: (percent) => `Opacity: ${percent}%`,
  opacity: "Opacity",
  layerGroup: "Layer group",
  expandGroup: "Expand group",
  collapseGroup: "Collapse group",
  expandGroupAriaLabel: (groupName) => `Expand ${groupName}`,
  collapseGroupAriaLabel: (groupName) => `Collapse ${groupName}`,
  layerType: (type) => `Layer type: ${type}`,
  categorizedBy: (property, classCount) =>
    `Categorized by ${property} (${classCount} classes)`,
  showCategories: "Show categories",
  hideCategories: "Hide categories",
  showCategoriesAriaLabel: (layerName) => `Show categories for ${layerName}`,
  hideCategoriesAriaLabel: (layerName) => `Hide categories for ${layerName}`,
  backgroundSymbol: "Background layers",
  dragToReorder: "Drag to reorder",

  backgroundDetails: "Show background layer details",
  backgroundDetailsAriaLabel: "Show background layer visibility controls",
  backgroundPanelTitle: "Background Layers",
  close: "Close",
  onlyRendered: "Only rendered",
  noRenderedLayers: "No rendered layers in current view.",
  noBackgroundLayers: "No background layers found.",
  savedConfigurations: "Saved configurations",
  selectConfiguration: "Select a configuration…",
  noSavedConfigurations: "No saved configurations",
  apply: "Apply",
  applyTitle: "Apply the selected configuration",
  delete: "Delete",
  deleteTitle: "Delete the selected configuration",
  configurationNamePlaceholder: "Configuration name…",
  save: "Save",
  saveTitle: "Save the current visibility as a configuration",

  layerInfoButton: "Layer info (style editing not available)",
  layerInfoAriaLabel: (layerId) => `Layer info for ${layerId}`,
  editStyleButton: "Edit layer style",
  editStyleAriaLabel: (layerId) => `Edit style for ${layerId}`,
  layerInfoTitle: "Layer Info",
  customLayerInfo:
    "This is a custom layer. Style editing is not available for this layer type. Use the visibility toggle and opacity slider to control the layer.",
  editStyleTitle: "Edit Style",
  resetStyle: "Reset Style",
  removeLayer: "Remove Layer",
  removeLayerTitle: "Remove layer from map",
  layerTypeNames: {
    fill: "Fill",
    line: "Line",
    circle: "Circle",
    symbol: "Symbol",
    raster: "Raster",
  },
  styleControlsNotImplemented: (layerType) =>
    `Style controls for ${layerType} layers not yet implemented.`,
  layerTypeBadges: {},
  styleProperties: {},
  editExactValueTitle: (propertyLabel) =>
    `Click to enter an exact ${propertyLabel.toLowerCase()}`,
  editValueAriaLabel: (propertyLabel) => `Edit ${propertyLabel}`,
  expressionNotEditable: (propertyLabel) =>
    `${propertyLabel} uses a data-driven expression, which the editor cannot edit. The value shown is a placeholder.`,
  inheritsExpression: (ownerLabel) =>
    `Inherits ${ownerLabel}, which uses a data-driven expression the editor cannot edit. The value shown is a placeholder.`,
  outlineNeedsAntialias:
    "Outline color requires fill antialiasing, which is turned off for this layer.",
  outlineWithFillPattern:
    "Outline color has no effect while a fill pattern is set.",
  lineColorWithLinePattern:
    "Line color has no effect while a line pattern is set.",
  needsTextField: "Requires a text-field; this layer has no text to style.",
  needsIconImage: "Requires an icon-image; this layer has no icon to style.",

  fillPattern: "Fill Pattern",
  fillPatternAriaLabel: "Fill pattern",
  patternCurrentMultiple: "Current: Multiple patterns",
  patternCurrentNone: "Current: None (solid fill)",
  patternCurrentNotLoaded: (patternName) =>
    `Current: ${patternName} (image not loaded)`,
  patternCurrent: (patternName) => `Current: ${patternName}`,
  patternCurrentExpression:
    "Current: data-driven expression — select a pattern or None to replace it",
  patternNone: "None (solid fill)",
  patternOptionNotLoaded: (patternName) => `${patternName} (not loaded)`,
  noImagesInStyle: "No images loaded in the map style.",
  patternMixedNonSdf:
    "Grouped layers use different patterns. Fill Color is disabled because at least one uses a non-SDF pattern. Selecting an option applies it to all.",
  patternMixed:
    "Grouped layers use different patterns. Selecting an option applies it to all.",
  patternNotLoaded:
    "This image is not loaded in the map. The layer is unchanged until you choose another option.",
  patternSdf:
    "SDF pattern: Fill Color recolors this pattern for this layer only.",
  patternOwnColors:
    "This pattern keeps its own colors; Fill Color is disabled while it is selected.",

  rename: "Rename",
  zoomToLayer: "Zoom to Layer",
  moveUp: "Move Up",
  moveToTop: "Move to Top",
  moveDown: "Move Down",
  moveToBottom: "Move to Bottom",
  removeLayerConfirm: "Remove this layer?",
  cancel: "Cancel",
  remove: "Remove",
};

/**
 * Merge user labels over the English defaults. `layerTypeNames`,
 * `layerTypeBadges` and `styleProperties` are merged one level deeper, so an app can override a
 * single entry.
 */
export function resolveLabels(
  labels?: LayerControlLabelOverrides,
): LayerControlLabels {
  if (!labels) return DEFAULT_LABELS;
  return {
    ...DEFAULT_LABELS,
    ...withoutUndefined(labels),
    layerTypeNames: {
      ...DEFAULT_LABELS.layerTypeNames,
      ...withoutUndefined(labels.layerTypeNames),
    },
    layerTypeBadges: {
      ...DEFAULT_LABELS.layerTypeBadges,
      ...withoutUndefined(labels.layerTypeBadges),
    },
    styleProperties: {
      ...DEFAULT_LABELS.styleProperties,
      ...withoutUndefined(labels.styleProperties),
    },
  };
}
